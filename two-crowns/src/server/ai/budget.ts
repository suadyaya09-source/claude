// OpenAI model choice, prices and the monthly spending guard.
//
// The budget is enforced on the server before EVERY request: the worst case of
// the next call (estimated input + the full output allowance) is reserved, and
// the call is refused if what was already spent this month plus everything
// still in flight plus this reservation would pass the limit. Afterwards the
// real token counts reported by the API are priced and recorded in the
// database. The model is never changed automatically.

import OpenAI from 'openai';
import type { Store, AiUsage } from '../store';
import { emptyUsage } from '../store';

/** USD per 1M tokens (OpenAI standard tier). Only these models may be used. */
export const MODELS: Record<string, { label: string; in: number; cached: number; out: number }> = {
  'gpt-5-mini': { label: 'GPT-5 mini', in: 0.25, cached: 0.025, out: 2.0 },
  'gpt-5-nano': { label: 'GPT-5 nano', in: 0.05, cached: 0.005, out: 0.4 },
};
export const DEFAULT_MODEL = 'gpt-5-mini';

export interface AiSettings {
  limitUsd: number;
  model: string;
  enabled: boolean;
}

export interface TokenUsage {
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
}

/** Cost in millionths of a dollar. */
export function costMicro(model: string, u: TokenUsage): number {
  const p = MODELS[model];
  if (!p) return Infinity;
  const fresh = Math.max(0, u.input_tokens - u.cached_tokens);
  return fresh * p.in + u.cached_tokens * p.cached + u.output_tokens * p.out;
}

/** Conservative token estimate for text sent to the model (Arabic-heavy JSON). */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 2.4) + 16;
}

export const monthKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 7);
const envNumber = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && v >= 0 ? v : d;
};

export class AiBudget {
  settings: AiSettings = {
    limitUsd: envNumber('AI_MONTHLY_BUDGET_USD', 1),
    model: process.env.OPENAI_MODEL && MODELS[process.env.OPENAI_MODEL] ? process.env.OPENAI_MODEL : DEFAULT_MODEL,
    enabled: process.env.TWO_CROWNS_AI !== 'off',
  };
  /** money promised to requests that are still running (micro-dollars) */
  reserved = 0;
  private usageCache: { month: string; u: AiUsage } | null = null;
  private client: OpenAI | null = null;
  conn: { state: 'unknown' | 'ok' | 'error'; at: number; error?: string; lastOkAt?: number } = { state: 'unknown', at: 0 };
  /** An OPENAI_MODEL that is not on the price list disables the AI instead of guessing a price. */
  readonly envModelRejected = !!process.env.OPENAI_MODEL && !MODELS[process.env.OPENAI_MODEL];

  constructor(private store: Store) {}

  async init() {
    const saved = await this.store.aiGetSettings().catch(() => null);
    if (saved) {
      if (typeof saved.limitUsd === 'number' && saved.limitUsd >= 0) this.settings.limitUsd = saved.limitUsd;
      if (typeof saved.model === 'string' && MODELS[saved.model]) this.settings.model = saved.model;
      if (typeof saved.enabled === 'boolean') this.settings.enabled = saved.enabled;
    }
  }

  configured(): boolean {
    return !!process.env.OPENAI_API_KEY && !this.envModelRejected;
  }
  available(): boolean {
    return this.configured() && this.settings.enabled;
  }
  api(): OpenAI {
    // maxRetries 1: a retried request is paid twice, keep it bounded
    this.client ??= new OpenAI({ maxRetries: 1, timeout: 60_000 });
    return this.client;
  }

  async usage(): Promise<AiUsage> {
    const m = monthKey();
    if (this.usageCache?.month !== m) this.usageCache = { month: m, u: await this.store.aiGetUsage(m).catch(() => emptyUsage()) };
    return this.usageCache.u;
  }
  limitMicro() {
    return Math.round(this.settings.limitUsd * 1e6);
  }

  /** Reserve the worst case of one call. Returns null when the budget would be exceeded. */
  async reserve(inputChars: number, maxOutputTokens: number): Promise<{ micro: number } | null> {
    const p = MODELS[this.settings.model];
    const micro = Math.ceil(estimateTokens(inputChars) * p.in + maxOutputTokens * p.out);
    const u = await this.usage();
    if (u.cost_micro + this.reserved + micro > this.limitMicro()) {
      await this.add({ refused: 1 });
      return null;
    }
    this.reserved += micro;
    return { micro };
  }
  async settle(res: { micro: number }, model: string, t: TokenUsage | null) {
    this.reserved = Math.max(0, this.reserved - res.micro);
    if (!t) {
      // the call failed before any usage was reported: nothing billed for it
      await this.add({ errors: 1 });
      return;
    }
    const cost = costMicro(model, t);
    await this.add({ requests: 1, input_tokens: t.input_tokens, cached_tokens: t.cached_tokens, output_tokens: t.output_tokens, reasoning_tokens: t.reasoning_tokens, cost_micro: cost, est_micro: res.micro });
  }
  private async add(d: Partial<AiUsage>) {
    const u = await this.usage();
    for (const [k, v] of Object.entries(d)) (u as any)[k] += v as number;
    await this.store.aiAddUsage(monthKey(), d).catch((e) => console.warn('[ai] could not record usage:', (e as Error).message));
  }

  async updateSettings(patch: Partial<AiSettings>) {
    if (patch.limitUsd !== undefined) this.settings.limitUsd = Math.max(0, Math.min(envNumber('AI_BUDGET_CEILING_USD', 20), patch.limitUsd));
    if (patch.model !== undefined && MODELS[patch.model]) this.settings.model = patch.model;
    if (patch.enabled !== undefined) this.settings.enabled = patch.enabled;
    await this.store.aiSetSettings({ ...this.settings });
  }

  /** Checks the key and the model without spending tokens (model metadata call). */
  async checkConnection(force = false) {
    if (!this.configured()) return;
    if (!force && Date.now() - this.conn.at < 10 * 60_000) return;
    try {
      await this.api().models.retrieve(this.settings.model);
      this.conn = { state: 'ok', at: Date.now(), lastOkAt: Date.now() };
    } catch (e) {
      this.noteError(e);
    }
  }
  noteOk() {
    this.conn = { state: 'ok', at: Date.now(), lastOkAt: Date.now() };
  }
  noteError(e: unknown) {
    const err = e as { status?: number; message?: string; code?: string };
    const msg = err.status === 401 ? 'مفتاح OpenAI غير صالح (401)' : err.status === 404 ? `النموذج ${this.settings.model} غير متاح لهذا الحساب (404)` : err.status === 429 ? 'تجاوز حدود OpenAI أو نفد الرصيد (429)' : `تعذّر الاتصال بـ OpenAI${err.status ? ` (${err.status})` : ''}`;
    this.conn = { state: 'error', at: Date.now(), error: msg, lastOkAt: this.conn.lastOkAt };
  }

  async status() {
    const u = await this.usage();
    const p = MODELS[this.settings.model];
    return {
      provider: 'OpenAI (Responses API)',
      configured: this.configured(),
      enabled: this.settings.enabled,
      available: this.available(),
      envModelRejected: this.envModelRejected ? process.env.OPENAI_MODEL : undefined,
      model: this.settings.model,
      modelLabel: p.label,
      prices: { inputPerM: p.in, cachedPerM: p.cached, outputPerM: p.out },
      allowedModels: Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, inputPerM: m.in, outputPerM: m.out })),
      connection: this.conn,
      month: monthKey(),
      usage: {
        requests: u.requests,
        inputTokens: u.input_tokens,
        cachedTokens: u.cached_tokens,
        outputTokens: u.output_tokens,
        reasoningTokens: u.reasoning_tokens,
        costUsd: u.cost_micro / 1e6,
        reservedEstimateUsd: u.est_micro / 1e6,
        refused: u.refused,
        errors: u.errors,
      },
      limitUsd: this.settings.limitUsd,
      remainingUsd: Math.max(0, (this.limitMicro() - u.cost_micro - this.reserved) / 1e6),
      ceilingUsd: envNumber('AI_BUDGET_CEILING_USD', 20),
      adminConfigurable: !!process.env.AI_ADMIN_CODE,
    };
  }
}
