// The AI court: runs conversations with the OpenAI Responses API, executes the
// model's tool calls against the asking crown's fog-of-war view, enforces the
// monthly budget before every call, records usage, keeps private conversation
// threads and character memories in the database, and falls back to the
// simulation's own reports whenever the AI is off, out of budget or failing.

import { createHash } from 'node:crypto';
import type { GameState, Seat } from '../../sim/types';
import { buildView, type PlayerView } from '../../sim/view';
import { normalizeAr } from '../../sim/command';
import { PORTFOLIO_AR } from '../../client/format';
import type { Store, AiThread } from '../store';
import { AiBudget, MODELS, costMicro, type TokenUsage } from './budget';
import { CORE, resolvePersona, summitPersona, type PersonaSpec } from './personas';
import { TOOL_DEFS, runTool, type Proposal, type ToolContext } from './tools';
import { characterDetail, fallbackReport, realmSection } from './digest';
import type { Chapter } from '../../sim/story';

export interface AiReply {
  persona: string;
  title: string;
  text: string;
  proposals: Proposal[];
  via: 'ai' | 'rules';
  note?: string;
  council?: { portfolio: string; speaker: string; stance: string; text: string }[];
  costUsd?: number;
}

export interface RoomHandle {
  code: string;
  state: () => GameState;
}

interface Compat {
  rejectedEfforts: string[];
  noVerbosity: boolean;
  noInclude: boolean;
  noParallel: boolean;
}
/** The cheapest reasoning effort the model accepts; undefined = send none (model default). */
export function pickEffort(wanted: 'minimal' | 'low', c: Compat, model?: string): string | undefined {
  const preferred = model && MODELS[model] ? (wanted === 'minimal' ? MODELS[model].efforts.fast : MODELS[model].efforts.plan) : undefined;
  const order = [...(preferred ? [preferred] : []), ...(wanted === 'minimal' ? ['none', 'minimal', 'low'] : ['low', 'none', 'minimal'])];
  return order.find((e) => !c.rejectedEfforts.includes(e));
}
export function parseUsage(u: any): TokenUsage {
  if (!u) return { input_tokens: 0, cached_tokens: 0, cache_write_tokens: 0, cache_write_12h_tokens: 0, output_tokens: 0, reasoning_tokens: 0 };
  return {
    input_tokens: u.input_tokens ?? 0,
    cached_tokens: u.input_tokens_details?.cached_tokens ?? 0,
    cache_write_tokens: u.input_tokens_details?.cache_write_tokens ?? 0,
    cache_write_12h_tokens: u.input_tokens_details?.cache_write_tokens_details?.ttl_12h_tokens ?? 0,
    output_tokens: u.output_tokens ?? 0,
    reasoning_tokens: u.output_tokens_details?.reasoning_tokens ?? 0,
  };
}

const HISTORY = 6; // previous messages sent to the model (older ones live in memory notes)
const MSG_CHARS = 700; // each previous message is trimmed to this many characters
const THREAD_KEEP = 30; // messages kept in the database per thread
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export class AiService {
  budget: AiBudget;
  private inflight = new Map<string, { at: number; p: Promise<AiReply> }>();
  private rate = new Map<string, number[]>();

  constructor(private store: Store) {
    this.budget = new AiBudget(store);
  }
  async init() {
    await this.budget.init();
  }
  available() {
    return this.budget.available();
  }

  /** Optional request parameters this model turned out not to accept (learned per process). */
  private compat = new Map<string, Compat>();
  compatOf(model: string): Compat {
    let c = this.compat.get(model);
    if (!c) this.compat.set(model, (c = { rejectedEfforts: [], noVerbosity: false, noInclude: false, noParallel: false }));
    return c;
  }
  private adapt(model: string, e: unknown, effort: string | undefined): boolean {
    const err = e as { status?: number; message?: string; param?: string; error?: { param?: string } };
    if (err.status !== 400) return false;
    const what = `${err.param ?? err.error?.param ?? ''} ${err.message ?? ''}`;
    const c = this.compatOf(model);
    if (/reasoning|effort/i.test(what) && effort && !c.rejectedEfforts.includes(effort)) c.rejectedEfforts.push(effort);
    else if (/verbosity/i.test(what) && !c.noVerbosity) c.noVerbosity = true;
    else if (/include|encrypted_content/i.test(what) && !c.noInclude) c.noInclude = true;
    else if (/parallel_tool_calls/i.test(what) && !c.noParallel) c.noParallel = true;
    else return false;
    console.warn(`[ai] ${model} rejected a parameter; adapting: ${what.slice(0, 160)}`);
    return true;
  }

  /** Per-seat limits so that one player (or a stranger with a room) cannot drain the budget in a burst. */
  private limited(key: string): boolean {
    const now = Date.now();
    const list = (this.rate.get(key) ?? []).filter((t) => now - t < 24 * 3600_000);
    const lastMin = list.filter((t) => now - t < 60_000).length;
    if (lastMin >= Number(process.env.AI_RATE_PER_MIN ?? 6) || list.length >= Number(process.env.AI_RATE_PER_DAY ?? 150)) return true;
    list.push(now);
    this.rate.set(key, list);
    return false;
  }

  async thread(code: string, seat: Seat | 'both', persona: string): Promise<AiThread> {
    return (await this.store.aiGetThread(code, seat, persona).catch(() => null)) ?? { messages: [], memory: [] };
  }

  /** A conversation turn with one persona. Never changes the game state. */
  async chat(room: RoomHandle, seat: Seat, persona: string, text: string): Promise<AiReply> {
    const st = room.state();
    const view = buildView(st, seat, { chronicleLimit: 40 });
    const spec = resolvePersona(st, seat, persona, view);
    if ('error' in spec) return { persona, title: '', text: spec.error, proposals: [], via: 'rules', note: 'invalid' };
    const thread = await this.thread(room.code, seat, spec.key);
    // the same question again on the same game day (a double tap, a repeat): reuse the answer, no API call
    const [q, a] = thread.messages.slice(-2);
    if (q?.role === 'user' && a?.role === 'assistant' && a.day === st.day && normalizeAr(q.text) === normalizeAr(text)) {
      return { persona: spec.key, title: spec.title, text: a.text, proposals: (a.proposals as Proposal[]) ?? [], via: 'ai', note: 'deduplicated', costUsd: 0 };
    }
    const key = sha([room.code, seat, spec.key, normalizeAr(text), st.turn, st.day, thread.messages.length].join('|'));
    return this.dedupe(key, async () => {
      const reply = await this.converse(room, seat, spec, view, thread, text);
      await this.saveTurn(room.code, seat, spec.key, thread, text, reply, st.day);
      return reply;
    });
  }

  /** Emergency council: structured minutes, one statement per minister. */
  async council(room: RoomHandle, seat: Seat, topic: string): Promise<AiReply> {
    const st = room.state();
    const view = buildView(st, seat, { chronicleLimit: 40 });
    const spec = resolvePersona(st, seat, 'council', view) as PersonaSpec;
    const thread = await this.thread(room.code, seat, 'council');
    const key = sha([room.code, seat, 'council', normalizeAr(topic), st.turn, st.day].join('|'));
    return this.dedupe(key, async () => {
      const reply = await this.converse(room, seat, spec, view, { messages: [], memory: thread.memory }, topic || 'اجتماع طارئ: ما أخطر ما يواجه المملكة الآن وماذا نفعل؟');
      if (reply.via === 'ai') {
        try {
          const j = JSON.parse(reply.text);
          reply.council = (j.statements ?? []).map((s: any) => {
            const m = view.council.find((c) => c.portfolio === s.portfolio);
            const ch = view.court.find((c) => c.id === m?.minister);
            return { portfolio: s.portfolio, speaker: `${PORTFOLIO_AR[s.portfolio] ?? s.portfolio}${ch ? ` — ${ch.name}` : ''}`, stance: s.stance, text: String(s.text).slice(0, 900) };
          });
          reply.text = String(j.summary ?? '').slice(0, 1500);
        } catch {
          // keep raw text if the model did not return JSON
        }
      }
      await this.saveTurn(room.code, seat, 'council', thread, topic || 'اجتماع طارئ', reply, st.day);
      return reply;
    });
  }

  /** Historian's chapter for the latest period; cached per turn so re-reading is free. */
  async narrate(room: RoomHandle, seat: Seat): Promise<AiReply> {
    const st = room.state();
    const view = buildView(st, seat, { chronicleLimit: 40 });
    const spec = resolvePersona(st, seat, 'historian', view) as PersonaSpec;
    const thread = await this.thread(room.code, seat, 'historian');
    const last = thread.messages[thread.messages.length - 1];
    if (last && last.role === 'assistant' && last.day === st.day) return { persona: 'historian', title: spec.title, text: last.text, proposals: [], via: 'ai', note: 'cached' };
    const key = sha([room.code, seat, 'historian', st.turn, st.day].join('|'));
    return this.dedupe(key, async () => {
      const reply = await this.converse(room, seat, spec, view, { messages: [], memory: [] }, 'اكتب فصل هذه الفترة من الحوليات.');
      if (reply.via === 'ai') await this.saveTurn(room.code, seat, 'historian', thread, `حوليات ${view.meta.date}`, reply, st.day);
      return reply;
    });
  }

  /**
   * A month of the story written as prose, from the chapter's real events only.
   * On demand (never in the background); the caller caches the result.
   */
  async chapterProse(room: RoomHandle, seat: Seat, ch: Chapter): Promise<AiReply> {
    const st = room.state();
    const view = buildView(st, seat, { chronicleLimit: 20 });
    const ruler = seat === 'saud' ? 'الملك سعود' : 'الملكة لينا';
    const facts = ch.sections.map((s) => `【${s.heading}】\n${s.items.map((i) => `• ${i.date}: ${i.text}${i.because ? ` (يعود إلى ${i.because.date}: ${i.because.text})` : ''}`).join('\n')}`).join('\n\n');
    const spec: PersonaSpec = {
      kind: 'historian', key: `chapter:${ch.turn}`, title: `الفصل ${ch.number}: ${ch.title}`,
      context: [
        `أنت مؤرخ يكتب فصلًا من سيرة ${ruler} بأسلوب رواية تاريخية رصينة: جمل متنوعة الطول، صور حسية من المكان والفصل، بلا مبالغة ولا عبارات جاهزة مكررة ("في خضم"، "لم يكن يعلم"، "وهكذا"...).`,
        'اكتب 180–320 كلمة. الفصل الهادئ يُكتب هادئًا، والأزمة متوترة، والحرب قاتمة. ابدأ بما يهم الحاكم أكثر.',
        'استعمل الوقائع أدناه فقط. لا تخترع حدثًا أو رقمًا أو نتيجة أو حوارًا لم يحدث. إن ذكرت شخصًا فبما فعله في الوقائع. اذكر الأسباب حين تُذكر ("يعود إلى").',
        `الفصل ${ch.number} — ${ch.date} — «${ch.title}» — الشدة: ${ch.intensity}.`,
        `الوقائع:\n${facts || 'شهر بلا وقائع مدونة تُذكر.'}`,
        `أرقام الشهر: الخزينة ${ch.figures.treasury}، صافي الشهر ${ch.figures.net}، الجيش ${ch.figures.army}، الاستقرار ${ch.figures.stability}، الطعام ${ch.figures.foodMonths} شهر.`,
      ].join('\n\n'),
      tools: [], allow: null, maxOut: 1300, effort: 'minimal', rounds: 1,
    };
    const key = sha([room.code, seat, 'chapter', ch.turn].join('|'));
    return this.dedupe(key, () => this.converse(room, seat, spec, view, { messages: [], memory: [] }, 'اكتب الفصل.'));
  }

  /** The shared Saud–Lina meeting: one thread both crowns can read. */
  async summit(room: RoomHandle, seat: Seat, text: string): Promise<AiReply> {
    const st = room.state();
    const spec = summitPersona(st);
    const thread = await this.thread(room.code, 'both', 'summit');
    const view = buildView(st, seat, { chronicleLimit: 20 });
    const speaker = seat === 'saud' ? 'الملك سعود' : 'الملكة لينا';
    const key = sha([room.code, 'summit', seat, normalizeAr(text), st.day, thread.messages.length].join('|'));
    return this.dedupe(key, async () => {
      const reply = await this.converse(room, seat, spec, view, thread, `${speaker}: ${text}`, true);
      await this.saveTurn(room.code, 'both', 'summit', thread, text, reply, st.day, seat);
      return reply;
    });
  }

  private dedupe(key: string, run: () => Promise<AiReply>): Promise<AiReply> {
    const now = Date.now();
    for (const [k, v] of this.inflight) if (now - v.at > 10 * 60_000) this.inflight.delete(k);
    const hit = this.inflight.get(key);
    if (hit) return hit.p.then((r) => ({ ...r, note: r.note ?? 'deduplicated', costUsd: 0 }));
    const p = run();
    this.inflight.set(key, { at: now, p });
    p.catch(() => this.inflight.delete(key));
    return p;
  }

  private async saveTurn(code: string, seat: Seat | 'both', persona: string, thread: AiThread, text: string, reply: AiReply, day: number, speaker?: Seat) {
    if (reply.note === 'invalid' || reply.note === 'rate') return;
    thread.messages.push({ role: 'user', text: text.slice(0, 2000), at: Date.now(), day, seat: speaker });
    const shown = reply.council ? [reply.text, ...reply.council.map((c) => `${c.speaker}: ${c.text}`)].join('\n') : reply.text;
    thread.messages.push({ role: 'assistant', text: shown.slice(0, 4000), at: Date.now(), day, ...(reply.proposals.length && reply.via === 'ai' ? { proposals: reply.proposals.slice(0, 10) } : {}) });
    thread.messages.splice(0, Math.max(0, thread.messages.length - THREAD_KEEP));
    thread.updated = Date.now();
    await this.store.aiSaveThread(code, seat, persona, thread).catch((e) => console.warn('[ai] thread save failed', (e as Error).message));
  }

  /** The tool-using conversation loop, with the budget checked before every API call. */
  private async converse(room: RoomHandle, seat: Seat, spec: PersonaSpec, view: PlayerView, thread: AiThread, text: string, shared = false): Promise<AiReply> {
    const base: AiReply = { persona: spec.key, title: spec.title, text: '', proposals: [], via: 'rules' };
    const rateKey = shared ? `${room.code}:summit` : `${room.code}:${seat}`;
    if (!this.available()) return this.fallback(spec, view, text, base, this.budget.configured() ? 'disabled' : 'not_configured');
    if (this.limited(rateKey)) return { ...this.fallback(spec, view, text, base, 'rate'), note: 'rate' };

    const ctx: ToolContext = { state: room.state, seat, view: () => buildView(room.state(), seat, { chronicleLimit: 40 }), allow: spec.allow, designFields: spec.designFields ?? null, proposals: [], memory: [...thread.memory] };
    const tools = spec.tools.map((t) => TOOL_DEFS[t]);
    const history = thread.messages.slice(-HISTORY).map((m) => ({ role: m.role, content: (m.seat ? `${m.seat === 'saud' ? 'الملك سعود' : 'الملكة لينا'}: ` : '') + m.text.slice(0, MSG_CHARS) }));
    const memory = ctx.memory.length ? `\n\nذاكرتك الدائمة عن هذا العاهل:\n- ${ctx.memory.join('\n- ')}` : '';
    const input: any[] = [
      { role: 'developer', content: `${spec.context}${memory}\n\nالتاريخ في اللعبة: ${view.meta.date}.` },
      ...history,
      { role: 'user', content: text.slice(0, 2000) },
    ];
    const model = this.budget.settings.model;
    let cost = 0;
    let finalText = '';
    let adaptations = 0;
    for (let round = 0; round < Math.max(1, spec.rounds); round++) {
      const last = round === spec.rounds - 1;
      // last round: no more reading, but the ruler's orders can still be prepared
      // (structured answers such as council minutes must end with their JSON: no tools then)
      const roundTools = last ? (spec.format ? [] : tools.filter((t) => t.name === 'propose_orders' || t.name === 'design_project')) : tools;
      const payloadChars = CORE.length + JSON.stringify(input).length + JSON.stringify(roundTools).length;
      const hold = await this.budget.reserve(payloadChars, spec.maxOut);
      if (!hold) return { ...this.fallback(spec, view, text, base, 'budget'), proposals: ctx.proposals.filter((p) => p.ok).length ? ctx.proposals : [] };
      let usage: TokenUsage | null = null;
      const compat = this.compatOf(model);
      const effort = pickEffort(spec.effort, compat, model);
      try {
        const resp: any = await this.budget.api().responses.create({
          model,
          instructions: CORE,
          input,
          ...(roundTools.length ? { tools: roundTools as any, tool_choice: 'auto', ...(compat.noParallel ? {} : { parallel_tool_calls: true }) } : tools.length ? { tools: tools as any, tool_choice: 'none' } : {}),
          max_output_tokens: spec.maxOut,
          ...(effort ? { reasoning: { effort } } : {}),
          text: { ...(compat.noVerbosity ? {} : { verbosity: 'low' }), ...(spec.format ? { format: spec.format as any } : {}) },
          store: false,
          ...(compat.noInclude ? {} : { include: ['reasoning.encrypted_content'] }),
          prompt_cache_key: `two-crowns-${spec.kind}`,
          safety_identifier: sha(`${room.code}:${seat}`).slice(0, 32),
        } as any);
        usage = parseUsage(resp.usage);
        await this.budget.settle(hold, model, usage);
        cost += costMicro(model, usage) / 1e6;
        this.budget.noteOk();
        const calls = (resp.output ?? []).filter((o: any) => o.type === 'function_call');
        finalText = String(resp.output_text ?? '').trim();
        if (!calls.length) break;
        const outputs = calls.map((c: any) => ({ type: 'function_call_output', call_id: c.call_id, output: runTool(ctx, c.name, c.arguments) }));
        if (last) break; // tools ran (orders validated); no further call is paid for
        input.push(...resp.output, ...outputs);
      } catch (e) {
        // A model may reject an optional parameter (e.g. a reasoning effort it does not offer).
        // Such a request is refused before any work and is not billed: learn, then retry the same round.
        if (!usage && adaptations < 4 && this.adapt(model, e, effort)) {
          adaptations++;
          this.budget.release(hold);
          round--;
          continue;
        }
        if (!usage) await this.budget.settle(hold, model, null);
        this.budget.noteError(e);
        console.warn('[ai] request failed:', (e as any)?.status ?? '', (e as Error).message);
        return { ...this.fallback(spec, view, text, base, 'error'), proposals: ctx.proposals };
      }
    }
    if (spec.kind !== 'summit' && spec.kind !== 'historian' && spec.kind !== 'council') thread.memory = ctx.memory;
    if (!finalText) finalText = ctx.proposals.some(p=>p.ok) ? 'أعددتُ الأوامر القابلة للاعتماد أدناه.' : ctx.proposals.length ? 'فهمت مقصدك، لكن لم يكتمل إعداد أمر صالح بعد. نستطيع تعديل الخطة.' : 'لم يكتمل الجواب؛ أستطيع المحاولة مجددًا بتفصيل مختلف.';
    return { ...base, text: finalText.slice(0, 6000), proposals: ctx.proposals, via: 'ai', costUsd: Math.round(cost * 1e6) / 1e6 };
  }

  /** What the court can say without the AI: the simulation's own figures and counsel. */
  fallback(spec: PersonaSpec, view: PlayerView, text: string, base: AiReply, why: 'disabled' | 'not_configured' | 'budget' | 'error' | 'rate'): AiReply {
    const note = {
      disabled: 'الكاتب الذكي معطّل من الإعدادات؛ هذا جواب الديوان من سجلاته.',
      not_configured: 'الكاتب الذكي غير مفعّل على الخادم؛ هذا جواب الديوان من سجلاته.',
      budget: 'بلغت ميزانية الذكاء الاصطناعي حدّها الشهري؛ توقفت طلباته حتى الشهر القادم أو رفع الحد. هذا جواب الديوان من سجلاته.',
      error: 'تعذّر الوصول إلى الكاتب الذكي الآن؛ هذا جواب الديوان من سجلاته.',
      rate: 'طلبات كثيرة في وقت قصير؛ تمهّل قليلًا. هذا جواب الديوان من سجلاته.',
    }[why];
    let body = '';
    switch (spec.kind) {
      case 'scribe':
        body = fallbackReport(view, text);
        break;
      case 'char': {
        const id = Number(spec.key.split(':')[1]);
        const cv = view.court.find((c) => c.id === id);
        const adv = view.advice.find((a) => a.minister === id);
        body = [cv ? characterDetail(view, cv) : '', adv ? `رأيه في ديوانه: ${adv.title} — ${adv.text}` : ''].filter(Boolean).join('\n\n');
        break;
      }
      case 'monarch': {
        const id = Number(spec.key.split(':')[1]);
        const f = view.factions.find((x) => x.id === id);
        body = f ? `يستقبل الرسول ببرود رسمي ولا يزيد على عبارات المجاملة. ما نعرفه عنه: ${f.name} — رأيهم فينا ${f.theirOpinion}، الثقة ${f.trust}.` : '';
        break;
      }
      case 'council':
        body = realmSection(view, 'advice');
        break;
      case 'historian':
        // a chapter request carries its facts in the context; without AI they are shown as recorded
        body = spec.key.startsWith('chapter:') ? spec.context.split('الوقائع:\n')[1]?.split('\n\nأرقام الشهر')[0] ?? realmSection(view, 'events') : realmSection(view, 'events');
        break;
      case 'summit':
        body = 'دوّن الأمين ما قيل، ولا تعليق لديه الآن.';
        break;
    }
    return { ...base, text: body || '—', note: why, via: 'rules' };
  }
}
