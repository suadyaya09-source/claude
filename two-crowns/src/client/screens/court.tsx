import { useState } from 'react';
import { useApp, toast } from '../store';
import { order, decideCustom } from '../net';
import { Act, Section, Sheet, Seg, useView } from '../ui/common';
import { Portrait } from '../ui/art';
import { num, pct, gold, PORTFOLIO_AR, ROLE_AR, PLOT_AR } from '../format';
import type { CharView } from '../../sim/view';
import { AiChat, CouncilMeeting } from '../ui/ai';

export function CharacterSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const v = useView();
  const c = id === null ? undefined : v.court.find((x) => x.id === id) ?? v.foreignRulers.find((x) => x.id === id);
  if (!c) return null;
  const own = c.faction === v.me.faction;
  const isRuler = c.id === v.realm.ruler?.id;
  const offices = Object.keys(PORTFOLIO_AR);
  return (
    <Sheet open onClose={onClose} title={c.name}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
        <Portrait seed={c.portrait} gender={c.gender} role={c.role} size={84} age={c.age} dead={!c.alive} />
        <div className="grow">
          <div className="muted">{c.full}</div>
          <div className="faint">{c.family} · {num(c.age)} سنة · {ROLE_AR[c.role] ?? c.role}{c.office ? ` · ${PORTFOLIO_AR[c.office]}` : ''}</div>
          <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
            {c.traits.map((t) => <span key={t} className="tag">{t}</span>)}
            {c.imprisoned && <span className="tag grave">في السجن</span>}
            {c.exiled && <span className="tag bad">منفي</span>}
            {!c.alive && <span className="tag">توفي {c.died}</span>}
            {c.secret && <span className="tag grave">{c.secret}</span>}
          </div>
        </div>
      </div>
      {(own || isRuler || c.stats.int > 0) && (
        <div className="grid3" style={{ marginTop: 10 }}>
          <div className="stat"><span className="k">الذكاء والعلم</span><span className="v">{num(c.stats.int)}</span></div>
          <div className="stat"><span className="k">الفروسية والحرب</span><span className="v">{num(c.stats.mar)}</span></div>
          <div className="stat"><span className="k">الدبلوماسية</span><span className="v">{num(c.stats.dip)}</span></div>
          <div className="stat"><span className="k">التدبير والمال</span><span className="v">{num(c.stats.ste)}</span></div>
          <div className="stat"><span className="k">الدهاء</span><span className="v">{num(c.stats.itg)}</span></div>
          <div className="stat"><span className="k">السمعة</span><span className="v">{num(c.reputation)}</span></div>
        </div>
      )}
      {own && !isRuler && (
        <div className="kv" style={{ marginTop: 10 }}>
          <span>الولاء (تقدير صاحب الخبر)</span><span>{c.loyaltyEst}{c.loyaltyNum !== undefined ? ` (~${num(c.loyaltyNum)})` : ''}</span>
          <span>الحال</span><span>{c.wealthEst}</span>
          <span>الصحة</span><span>{c.health}</span>
          {c.beliefs && <><span>في الحرب والسلم</span><span>{c.beliefs.hawk}</span><span>في الإصلاح</span><span>{c.beliefs.reform}</span><span>في السلطة</span><span>{c.beliefs.central}</span></>}
          {c.spouse && <><span>الزوج</span><span>{c.spouse}</span></>}
        </div>
      )}
      {own && !isRuler && c.alive && (
        <>
          <hr className="sep" />
          <div className="row wrap">
            {!c.imprisoned && (
              <select className="select" style={{ maxWidth: 240 }} defaultValue="" onChange={(e) => { if (e.target.value) { order({ t: 'appoint', office: e.target.value as any, char: c.id }); toast('أُضيف أمر التعيين', 'good'); } }}>
                <option value="">تعيين في منصب…</option>
                {offices.map((o) => <option key={o} value={o}>{PORTFOLIO_AR[o]}</option>)}
              </select>
            )}
            {c.office && <Act action={{ t: 'dismiss', office: c.office as any }}>عزل من المنصب</Act>}
            <Act action={{ t: 'reward', char: c.id, amount: Math.round(Math.max(100, v.realm.treasury * 0.03)) }}>عطية ({gold(Math.max(100, v.realm.treasury * 0.03))})</Act>
            <Act action={{ t: 'investigate', char: c.id }}>تحقيق سري</Act>
            <Act action={{ t: 'concede', char: c.id, promise: 'office' }}>وعده بمنصب</Act>
            <Act action={{ t: 'concede', char: c.id, promise: 'land' }}>وعده بإقطاع</Act>
            {!c.imprisoned ? <Act action={{ t: 'imprison', char: c.id }} className="btn small danger" confirm={c.secret ? 'سجنه بناءً على ما ثبت عليه؟' : 'سجنه دون بيّنة معلنة؟ ستغضب أسرته ويخاف البلاط.'}>سجن</Act> : <Act action={{ t: 'release', char: c.id }}>إطلاق سراحه</Act>}
            {c.imprisoned && <Act action={{ t: 'execute', char: c.id }} className="btn small danger" confirm="الإعدام لا رجعة فيه. هل أنت متيقن؟">إعدام</Act>}
            {!c.imprisoned && <Act action={{ t: 'exile', char: c.id }} className="btn small danger" confirm="نفيه من المملكة؟">نفي</Act>}
          </div>
        </>
      )}
      <TalkTo persona={own && !isRuler && c.alive ? `char:${c.id}` : !own && c.alive && c.role === 'ruler' && c.faction !== v.partner.faction ? `monarch:${c.faction}` : null} name={c.name} gender={c.gender} />
    </Sheet>
  );
}

/** A private conversation with a character (own court) or a foreign monarch. */
export function TalkTo({ persona, name, gender }: { persona: string | null; name: string; gender: 'm' | 'f' }) {
  const [open, setOpen] = useState(false);
  if (!persona) return null;
  const monarch = persona.startsWith('monarch:');
  return (
    <>
      <hr className="sep" />
      {!open ? (
        <button className="btn small" onClick={() => setOpen(true)}>{monarch ? `مخاطبة ${name} عبر السفير` : `${gender === 'f' ? 'تحدّث معها' : 'تحدّث معه'}`}</button>
      ) : (
        <div>
          <div className="h3">{monarch ? `حديث مع ${name}` : `مجلس خاص مع ${name}`}</div>
          <AiChat
            persona={persona}
            intro={monarch ? 'عاهل مستقل له مصالحه: قد يساوم أو يرفض أو يخفي نيته. لا اتفاق إلا بعرض رسمي يقبله ديوانه عند نهاية الشهر.' : 'له طبعه وولاؤه ومصالحه: قد يوافق أو يعترض أو يجامل. الحديث لا يستهلك الشهر ولا يغيّر شيئًا إلا بأمر تعتمده.'}
            presets={monarch ? ['ما موقفكم من مملكتنا؟', 'هل تقبلون اتفاقًا تجاريًا؟'] : ['ما رأيك في أحوال المملكة؟', 'ماذا تنصحني أن أفعل هذا الشهر؟']}
          />
        </div>
      )}
    </>
  );
}

export function Council() {
  const v = useView();
  const [sel, setSel] = useState<number | null>(null);
  const [tab, setTab] = useState<'advice' | 'court'>('advice');
  const minister = (id: number) => v.court.find((c) => c.id === id);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">المجلس الملكي</h1></div>
      <Seg value={tab} options={[['advice', 'المشورة'], ['court', 'رجال البلاط']]} onChange={setTab} />
      <div style={{ height: 10 }} />
      {tab === 'advice' && (
        <div className="list">
          <div className="hint">لكل وزير علمه وهواه ومصالحه. قد تكون النصيحة صائبة أو خاطئة أو مغرضة، وقد يختلف الوزراء فيما بينهم. القرار للعرش وحده.</div>
          {v.advice.length > 0 && <CouncilMeeting />}
          {v.advice.map((a) => {
            const m = minister(a.minister);
            const slot = v.council.find((c) => c.portfolio === a.portfolio)!;
            return (
              <div key={a.portfolio} className="panel">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  {m ? <span onClick={() => setSel(m.id)} style={{ cursor: 'pointer' }}><Portrait seed={m.portrait} gender={m.gender} role={m.role} size={52} age={m.age} /></span> : <div className="portrait" style={{ width: 52, height: 52, background: '#1a140e' }} />}
                  <div className="grow">
                    <div className="faint">{PORTFOLIO_AR[a.portfolio]}{m ? ` · ${m.name} · ${m.loyaltyEst}` : ''}</div>
                    <div className="h3" style={{ margin: 0 }}>
                      {a.title} {a.stance === 'urgent' && <span className="tag grave">عاجل</span>}{a.stance === 'opportunity' && <span className="tag good">فرصة</span>}
                    </div>
                    <p className="prose" style={{ margin: '4px 0', fontSize: '1.02rem' }}>{a.text}</p>
                    {a.minister >= 0 && <div className="faint">ثقة الوزير برأيه: {pct(a.confidence)}</div>}
                    <div className="row wrap" style={{ marginTop: 6 }}>
                      {a.actions.map((x, i) => <Act key={i} action={x.action}>{x.label}</Act>)}
                      {m && <button className="btn small ghost" onClick={() => setSel(m.id)}>حادِثه</button>}
                      {a.minister < 0 && slot.candidates.length > 0 && (
                        <select className="select" style={{ maxWidth: 280 }} defaultValue="" onChange={(e) => { if (e.target.value) { order({ t: 'appoint', office: a.portfolio, char: Number(e.target.value) }); toast('أُضيف أمر التعيين', 'good'); } }}>
                          <option value="">اختر من يتولى المنصب…</option>
                          {slot.candidates.map((id) => { const c = minister(id); return c ? <option key={id} value={id}>{c.name} — {c.loyaltyEst}</option> : null; })}
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {!v.advice.length && <div className="empty">لا مجلس يُستشار في المنفى.</div>}
        </div>
      )}
      {tab === 'court' && <CourtList onSelect={setSel} />}
      <CharacterSheet id={sel} onClose={() => setSel(null)} />
    </div>
  );
}

function CourtList({ onSelect }: { onSelect: (id: number) => void }) {
  const v = useView();
  const alive = v.court.filter((c) => c.alive);
  const groups: [string, CharView[]][] = [
    ['الأسرة الحاكمة', alive.filter((c) => ['ruler', 'heir', 'consort', 'family'].includes(c.role))],
    ['الوزراء', alive.filter((c) => c.office)],
    ['القادة', alive.filter((c) => c.role === 'commander' && !c.office)],
    ['الأعيان والتجار والعلماء', alive.filter((c) => ['noble', 'merchant', 'cleric', 'scholar', 'courtier'].includes(c.role) && !c.office)],
  ];
  return (
    <div>
      {groups.map(([title, list]) => list.length > 0 && (
        <Section key={title} title={title}>
          <div className="grid2-lg">
            {list.map((c) => (
              <div key={c.id} className="item click" onClick={() => onSelect(c.id)} role="button">
                <Portrait seed={c.portrait} gender={c.gender} role={c.role} size={44} age={c.age} />
                <div className="grow">
                  <b>{c.name}</b> <span className="faint">{num(c.age)}</span>
                  <div className="faint">{c.office ? PORTFOLIO_AR[c.office] : ROLE_AR[c.role]} · {c.family}</div>
                  <div className="row wrap" style={{ gap: 4 }}>
                    {c.loyaltyEst !== '—' && <span className={`tag ${c.loyaltyEst === 'ساخط' || c.loyaltyEst === 'متذمّر' ? 'bad' : c.loyaltyEst === 'مخلص' ? 'good' : ''}`}>{c.loyaltyEst}</span>}
                    {c.imprisoned && <span className="tag grave">مسجون</span>}
                    {c.secret && <span className="tag grave">سرّ مكشوف</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}
      {v.court.some((c) => !c.alive) && (
        <Section title="رحلوا مؤخرًا">
          {v.court.filter((c) => !c.alive).map((c) => <div key={c.id} className="small muted">{c.name} — {c.died}</div>)}
        </Section>
      )}
    </div>
  );
}

export function Intel() {
  const v = useView();
  const [filter, setFilter] = useState<'all' | 'military' | 'intent' | 'plot' | 'rumor' | 'shared'>('all');
  const [mission, setMission] = useState({ target: -1, kind: 'network', agents: 2 });
  const reports = v.intel.filter((r) => filter === 'all' || r.kind === filter || (filter === 'shared' && r.sharedBy)).slice().reverse();
  const rivals = v.factions.filter((f) => f.alive && f.id !== v.me.faction);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">ديوان الخبر</h1></div>
      {v.plots.length > 0 && (
        <Section title="مؤامرات مكشوفة" className="panel gilded">
          {v.plots.map((p: any) => {
            const leader = v.court.find((c) => c.id === p.leader);
            return (
              <div key={p.id} className="item">
                <div className="grow">
                  <b className="grave">{PLOT_AR[p.kind]}</b> يقودها {leader?.name ?? '؟'}{p.members.length ? ` ومعه ${num(p.members.length)}` : ''} — الاستعداد نحو {num(p.progress)}٪
                  {p.backer >= 0 && <div className="faint">الخيوط تقود إلى {v.factions[p.backer]?.name}</div>}
                </div>
                {leader && <Act action={{ t: 'imprison', char: leader.id }} className="btn small danger">القبض عليه</Act>}
              </div>
            );
          })}
        </Section>
      )}
      <Section title="تقديرات القوى المجاورة">
        <div className="scroll-x">
          <table className="table">
            <thead><tr><th>المملكة</th><th>الجيش المقدّر</th><th>هامش الخطأ</th><th>الخزائن</th><th>الاستقرار</th><th>شبكتنا</th></tr></thead>
            <tbody>
              {v.factions.filter((f) => f.neighbor || f.atWar || f.id === v.partner.faction).map((f) => (
                <tr key={f.id}><td>{f.short}</td><td className="num">{num(f.armyEst)}</td><td>±{num(f.armyErr)}٪</td><td>{f.treasuryEst}</td><td>{f.stabilityEst}</td><td>{pct(f.intel)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="faint">التقديرات تتقادم وتخطئ؛ كلما قويت شبكة العيون قلّ الخطأ.</div>
      </Section>
      <Section title="مهام العملاء">
        <div className="list">
          {v.realm.spyMissions.map((m: any) => (
            <div key={m.id} className="item" style={{ alignItems: 'center' }}>
              <span className="grow">{v.factions[m.target]?.short}: {m.kind === 'network' ? 'شبكة أخبار' : m.kind === 'sabotage' ? 'تخريب' : m.kind === 'incite' ? 'إثارة اضطراب' : m.kind === 'steal' ? 'سرقة وثائق' : 'مكافحة الجواسيس'} — {num(m.agents)} عملاء</span>
              <Act action={{ t: 'recallSpies', missionId: m.id }} className="btn small ghost">استدعاء</Act>
            </div>
          ))}
        </div>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <select className="select" style={{ maxWidth: 200 }} value={mission.target} onChange={(e) => setMission({ ...mission, target: Number(e.target.value) })}>
            <option value={-1}>الهدف…</option>
            <option value={v.me.faction}>مملكتنا (مكافحة)</option>
            {rivals.map((f) => <option key={f.id} value={f.id}>{f.short}</option>)}
          </select>
          <select className="select" style={{ maxWidth: 180 }} value={mission.kind} onChange={(e) => setMission({ ...mission, kind: e.target.value })}>
            <option value="network">شبكة أخبار</option>
            <option value="steal">سرقة وثائق</option>
            <option value="sabotage">تخريب</option>
            <option value="incite">إثارة اضطراب</option>
            <option value="counter">مكافحة الجواسيس</option>
          </select>
          <input className="input" type="number" min={1} max={10} style={{ width: 80 }} value={mission.agents} onChange={(e) => setMission({ ...mission, agents: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} />
          <Act action={{ t: 'spy', target: mission.target === -1 ? 0 : mission.target, kind: mission.kind as any, agents: mission.agents }} disabled={mission.target === -1}>إرسال ({gold(mission.agents * 40 * v.realm.priceLevel)})</Act>
        </div>
      </Section>
      <Section title="التقارير">
        <Seg value={filter} options={[['all', 'الكل'], ['military', 'عسكرية'], ['intent', 'نوايا'], ['plot', 'مؤامرات'], ['rumor', 'شائعات'], ['shared', 'من الحليف']]} onChange={setFilter} />
        <div className="list" style={{ marginTop: 10 }}>
          {reports.slice(0, 60).map((r) => (
            <div key={r.id} className="item">
              <div className="grow">
                <div className="small">{r.text}</div>
                <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                  <span className="faint">{r.date} · منذ {num(r.age)} يومًا</span>
                  <span className={`tag ${r.reliability > 0.65 ? 'good' : r.reliability < 0.4 ? 'bad' : ''}`}>موثوقية {pct(r.reliability)}</span>
                  {r.sharedBy && <span className="tag info">شاركه {r.sharedBy === 'saud' ? 'الملك سعود' : 'الملكة لينا'}</span>}
                </div>
              </div>
              {!r.sharedBy && !v.partner.defeated && <Act action={{ t: 'shareIntel', reportId: r.id }} className="btn small ghost">مشاركة مع الحليف</Act>}
            </div>
          ))}
          {!reports.length && <div className="empty">لا تقارير.</div>}
        </div>
      </Section>
    </div>
  );
}

export function Crises() {
  const v = useView();
  const [custom, setCustom] = useState<Record<number, string>>({});
  const [rid, setRid] = useState<Record<number, string>>({});
  const interps = useApp((s) => s.interps);
  return (
    <div>
      <div className="screen-title"><h1 className="h1">إدارة الأزمات</h1></div>
      {v.decisions.length === 0 && <div className="empty">لا مسائل معلّقة. الهدوء قد يكون نعمة، وقد يكون ما قبل العاصفة.</div>}
      {v.decisions.map((d) => {
        const r = rid[d.id] ? interps[rid[d.id]] : undefined;
        const queued = v.me.orders.find((o) => o.action.t === 'decide' && (o.action as any).decisionId === d.id);
        return (
          <section key={d.id} className="parchment" style={{ marginBottom: 14 }}>
            <div className="row between">
              <div className="title" style={{ fontSize: '1.35rem' }}>{d.title}</div>
              {d.urgent && <span className="tag grave">عاجل</span>}
            </div>
            <p className="prose" style={{ margin: '6px 0 10px' }}>{d.body || (d.template === 'callToArms' ? 'حليف لنا دخل حربًا ويطلب نصرتنا بموجب العهد.' : '')}</p>
            {queued && <div className="hint" style={{ marginBottom: 8 }}>اخترت: «{d.options.find((o) => o.id === (queued.action as any).option)?.label}» — يُنفَّذ عند انتهاء الشهر</div>}
            <div className="list">
              {d.options.map((o, i) => (
                <button key={o.id} className="card selectable" style={{ textAlign: 'start', background: 'rgba(255,250,235,.5)', color: 'var(--parch-ink)', borderColor: '#b99b6b' }} disabled={!!queued} onClick={() => { order({ t: 'decide', decisionId: d.id, option: o.id }); toast('سُجّل القرار', 'good'); }}>
                  <b>{['أ', 'ب', 'ج', 'د', 'هـ'][i]}. {o.label}</b>
                  <div className="small muted">{o.desc}</div>
                </button>
              ))}
            </div>
            {!queued && (
              <div className="col" style={{ marginTop: 10 }}>
                <div className="small muted">أو اكتب ردًا خاصًا بك (يفسّره الديوان ضمن الممكن):</div>
                <textarea className="textarea" style={{ minHeight: 80 }} value={custom[d.id] ?? ''} onChange={(e) => setCustom({ ...custom, [d.id]: e.target.value })} placeholder="مثلًا: نرفض المطلب، ونطلب وساطة سلطنة الزمرد، ونرسل ٣٠٠٠ دينار للملكة لينا لتعزيز حدودها" />
                <button className="btn small" disabled={!(custom[d.id] ?? '').trim()} onClick={() => setRid({ ...rid, [d.id]: decideCustom(d.id, custom[d.id]) })}>عرض على الديوان</button>
                {r && (
                  <div className="col" style={{ gap: 6 }}>
                    {r.understood.map((u, i) => <div key={i} className="small">✦ {u}</div>)}
                    {r.rejected.map((u, i) => <div key={i} className="small" style={{ color: '#8a2a1a' }}>✕ {u}</div>)}
                    {r.previews.some((p) => p.ok) && (
                      <button className="btn primary small" onClick={() => {
                        for (const p of r.previews) if (p.ok) order(p.action);
                        toast('سُجّل الرد', 'good');
                      }}>اعتماد هذا الرد</button>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="faint" style={{ marginTop: 8 }}>إن لم يُتخذ قرار قبل انقضاء الأجل، تمضي الأمور على حالها.</div>
          </section>
        );
      })}
      {v.decisionsDone.length > 0 && (
        <Section title="قرارات سابقة">
          {v.decisionsDone.slice().reverse().map((d) => <div key={d.id} className="small">{d.day}: {d.title} — <span className="muted">{d.option}</span></div>)}
        </Section>
      )}
    </div>
  );
}
