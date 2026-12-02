import { useEffect, useRef, useState } from 'react';
import { order, sendLetterMsg, markRead } from '../net';
import { toast } from '../store';
import { Act, Meter, Section, Seg, Sheet, useView } from '../ui/common';
import { Emblem, Portrait, RoyalFlag } from '../ui/art';
import { num, gold, pct, TREATY_AR, PROPOSAL_AR, STATUS_AR } from '../format';
import type { FactionView } from '../../sim/view';
import { AiChat, HistorianPanel } from '../ui/ai';
import { TalkTo } from './court';

export function Diplomacy() {
  const v = useView();
  const [tab, setTab] = useState<'realms' | 'inbox'>(v.inbox.some((i: any) => i.status === 'pending') ? 'inbox' : 'realms');
  const [sel, setSel] = useState<FactionView | null>(null);
  const [sort, setSort] = useState<'relevance' | 'power' | 'opinion'>('relevance');
  const list = v.factions
    .filter((f) => f.id !== v.me.faction)
    .sort((a, b) => {
      if (sort === 'power') return b.armyEst - a.armyEst;
      if (sort === 'opinion') return b.opinionOfThem - a.opinionOfThem;
      const score = (f: FactionView) => (f.alive ? 0 : -1000) + (f.id === v.partner.faction ? 500 : 0) + (f.atWar ? 300 : 0) + (f.neighbor ? 200 : 0) + f.treaties.length * 10 + f.claimsOnUs.length * 40;
      return score(b) - score(a);
    });
  const pending = v.inbox.filter((i: any) => i.status === 'pending');
  return (
    <div>
      <div className="screen-title"><h1 className="h1">ديوان الرسائل والسفارات</h1></div>
      <Seg value={tab} options={[['realms', 'الممالك'], ['inbox', `الوارد${pending.length ? ` (${num(pending.length)})` : ''}`]]} onChange={setTab} />
      <div style={{ height: 10 }} />
      {tab === 'realms' && (
        <>
          <Seg value={sort} options={[['relevance', 'الأقرب شأنًا'], ['power', 'الأقوى'], ['opinion', 'الأودّ']]} onChange={setSort} />
          <div className="list" style={{ marginTop: 10 }}>
            {list.map((f) => (
              <div key={f.id} className="item click" onClick={() => setSel(f)} role="button" style={{ opacity: f.alive ? 1 : 0.5 }}>
                <RoyalFlag emblem={f.emblem} size={60} title={'راية '+f.name} />
                <div className="grow">
                  <div className="row between"><b>{f.name}</b>{f.atWar && <span className="tag grave">حرب</span>}</div>
                  <div className="faint">{f.ruler} · {f.kindAr}{f.seat ? ' · التاج الآخر' : ''}{!f.alive ? ' · سقطت' : ''}</div>
                  <div className="row wrap" style={{ gap: 4, marginTop: 3 }}>
                    <span className={`tag ${f.opinionOfThem > 20 ? 'good' : f.opinionOfThem < -20 ? 'bad' : ''}`}>رأينا {num(f.opinionOfThem)}</span>
                    <span className="tag">هم: {f.theirOpinion}</span>
                    {f.treaties.filter((t: any) => t.a === v.me.faction || t.b === v.me.faction).map((t: any) => <span key={t.id} className="tag gold">{TREATY_AR[t.type]}</span>)}
                    {f.claimsOnUs.length > 0 && <span className="tag bad">يطالبون بأرضنا</span>}
                    {f.ourClaims.length > 0 && <span className="tag gold">لنا حق عندهم</span>}
                    {f.neighbor && <span className="tag">جار</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {tab === 'inbox' && <Inbox />}
      <RealmSheet f={sel} onClose={() => setSel(null)} />
    </div>
  );
}

function Inbox() {
  const v = useView();
  useEffect(() => {
    const unread = v.inbox.filter((i: any) => !i.read).map((i: any) => i.id);
    if (unread.length) markRead([], unread);
  }, [v.meta.turn]);
  const items = v.inbox.slice().reverse();
  if (!items.length) return <div className="empty">لا رسائل دبلوماسية بعد.</div>;
  return (
    <div className="list">
      {items.map((i: any) => {
        const from = v.factions[i.from];
        const p = i.proposal;
        const queued = v.me.orders.some((o) => o.action.t === 'respond' && (o.action as any).proposalId === p?.id);
        return (
          <div key={i.id} className="parchment">
            <div className="row between">
              <div className="row"><Emblem emblem={from.emblem} size={24} /> <b>{from.name}</b></div>
              <span className="faint">{i.date}</span>
            </div>
            {p && (
              <div className="title" style={{ fontSize: '1.15rem', margin: '6px 0' }}>
                {i.kind === 'demand' ? 'مطلب: ' : i.kind === 'response' ? 'رد: ' : 'مقترح: '}
                {PROPOSAL_AR[p.type]}
              </div>
            )}
            {p?.terms && (
              <div className="small muted">
                {p.terms.white ? 'صلح بلا شروط. ' : ''}
                {p.terms.cede?.length ? `تنازل عن: ${p.terms.cede.map((id: number) => v.provinces.find((x) => x.id === id)?.town).join('، ')}. ` : ''}
                {p.terms.reparations ? `تعويض ${gold(p.terms.reparations)}. ` : ''}
                {p.terms.tribute ? `جزية ${gold(p.terms.tribute)} شهريًا. ` : ''}
                {p.concedes === 'to' ? '(نحن من يدفع)' : p.concedes === 'from' ? '(هم من يدفع)' : ''}
              </div>
            )}
            {p?.province !== undefined && <div className="small muted">الإقليم: {v.provinces.find((x) => x.id === p.province)?.town}</div>}
            {p?.amount ? <div className="small muted">المبلغ: {gold(p.amount)}{p.months ? ` لمدة ${num(p.months)} شهرًا` : ''}</div> : null}
            {i.body && <p className="prose" style={{ whiteSpace: 'pre-line', margin: '6px 0' }}>{i.body}</p>}
            {i.status === 'pending' && p && p.to === v.me.faction ? (
              queued ? <div className="hint">سُجّل ردك؛ يُنفَّذ عند انتهاء الشهر.</div> : (
                <div className="row">
                  <Act action={{ t: 'respond', proposalId: p.id, accept: true }} className="btn primary small">قبول</Act>
                  <Act action={{ t: 'respond', proposalId: p.id, accept: false }} className="btn small">رفض</Act>
                </div>
              )
            ) : (
              <span className={`tag ${i.status === 'accepted' ? 'good' : i.status === 'rejected' ? 'bad' : ''}`}>{i.status === 'accepted' ? 'مقبول' : i.status === 'rejected' ? 'مرفوض' : i.status === 'expired' ? 'انقضى' : ''}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function RealmSheet({ f, onClose }: { f: FactionView | null; onClose: () => void }) {
  const v = useView();
  const [gift, setGift] = useState(300);
  if (!f) return null;
  const myTreaties = f.treaties.filter((t: any) => t.a === v.me.faction || t.b === v.me.faction);
  const has = (type: string) => myTreaties.some((t: any) => t.type === type);
  const ruler = v.foreignRulers.find((c) => c.id === f.rulerId);
  const partner = f.id === v.partner.faction;
  const war = v.wars.find((w: any) => w.mySide && (w.attackers.includes(f.id) || w.defenders.includes(f.id)));
  return (
    <Sheet open onClose={onClose} title={<span className="row"><Emblem emblem={f.emblem} size={30} /> {f.name}</span>}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {ruler && <Portrait seed={ruler.portrait} gender={ruler.gender} role="ruler" size={64} age={ruler.age} />}
        <div className="grow">
          <div><b>{f.ruler}</b> <span className="faint">({num(f.rulerAge)} سنة)</span></div>
          <div className="faint">{f.kindAr} · {f.government} · {STATUS_AR[f.status]}{f.heir ? ` · الوريث: ${f.heir}` : ' · بلا وريث معروف'}</div>
          {ruler && <div className="row wrap" style={{ gap: 4 }}>{ruler.traits.map((t) => <span key={t} className="tag">{t}</span>)}</div>}
        </div>
      </div>
      <div className="kv" style={{ marginTop: 10 }}>
        <span>رأينا فيهم</span><span>{num(f.opinionOfThem)}</span>
        <span>رأيهم فينا (تقدير السفراء)</span><span>{f.theirOpinion}</span>
        <span>ثقتهم بنا</span><span>{f.trust}</span>
        <span>جيوشهم (تقدير)</span><span>{num(f.armyEst)} ±{num(f.armyErr)}٪</span>
        <span>الخزائن</span><span>{f.treasuryEst}</span>
        <span>الاستقرار</span><span>{f.stabilityEst}</span>
        <span>السكان (تقدير)</span><span>{num(f.popEst)}</span>
        <span>الأقاليم</span><span>{num(f.provinces)}</span>
        <span>نزعة التوسع</span><span>{f.aggressiveExpansion}</span>
        <span>شبكة عيوننا</span><span>{pct(f.intel)}</span>
        {f.truceUntil && <><span>هدنة حتى</span><span>{f.truceUntil}</span></>}
        {f.overlord >= 0 && <><span>تابعة لـ</span><span>{v.factions[f.overlord]?.short}</span></>}
      </div>
      {myTreaties.length > 0 && (
        <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
          {myTreaties.map((t: any) => (
            <span key={t.id} className="tag gold">{TREATY_AR[t.type]}{t.secret ? ' (سري)' : ''} <button className="btn small ghost" style={{ minHeight: 24, padding: '0 6px' }} onClick={() => { if (confirm('نقض هذا العهد؟ سيتذكر الطرف الآخر والعالم.')) order({ t: 'breakTreaty', treatyId: t.id }); }}>نقض</button></span>
          ))}
        </div>
      )}
      {f.alive && (
        <>
          <hr className="sep" />
          <div className="h3">التصرف</div>
          {war ? (
            <div className="hint">بيننا حرب. افتح ديوان الجند لعرض الصلح أو قبوله.</div>
          ) : (
            <div className="row wrap">
              {!has('trade') && <Act action={{ t: 'propose', to: f.id, ptype: 'trade' }}>اتفاق تجاري</Act>}
              {!has('alliance') && <Act action={{ t: 'propose', to: f.id, ptype: 'alliance' }}>حلف عسكري</Act>}
              {!has('defensive') && !has('alliance') && <Act action={{ t: 'propose', to: f.id, ptype: 'defensive' }}>حلف دفاعي</Act>}
              {!has('nonaggression') && <Act action={{ t: 'propose', to: f.id, ptype: 'nonaggression' }}>عدم اعتداء</Act>}
              <Act action={{ t: 'propose', to: f.id, ptype: 'secretPact', secret: true }}>عهد سري</Act>
              <Act action={{ t: 'propose', to: f.id, ptype: 'marriage' }}>مصاهرة</Act>
              <Act action={{ t: 'propose', to: f.id, ptype: 'loan', amount: 2000, months: 24, rate: 0.08 }}>طلب قرض (٢٠٠٠)</Act>
              <Act action={{ t: 'envoy', target: f.id }}>سفير مقيم</Act>
              <Act action={{ t: 'embargo', target: f.id, on: !f.embargo }}>{f.embargo ? 'رفع الحظر' : 'حظر تجاري'}</Act>
              {!partner && <Act action={{ t: 'denounce', target: f.id }}>شجب علني</Act>}
              {f.ourClaims.length > 0 && <Act action={{ t: 'demand', target: f.id, province: f.ourClaims[0] }}>المطالبة بـ{v.provinces.find((p) => p.id === f.ourClaims[0])?.town}</Act>}
              {f.overlord === v.me.faction ? null : <Act action={{ t: 'demand', target: f.id, tribute: 50 }}>المطالبة بالخضوع</Act>}
              <Act action={{ t: 'declareWar', target: f.id, goal: f.ourClaims.length ? 'conquest' : 'humiliate', provinces: f.ourClaims.slice(0, 2) }} className="btn small danger" confirm={`إعلان الحرب على ${f.name}؟${f.truceUntil ? ' بيننا هدنة؛ خرقها يضر بشرعيتنا.' : ''}${myTreaties.length ? ' ستُنقض عهودنا معهم.' : ''}`}>إعلان الحرب</Act>
            </div>
          )}
          <div className="row" style={{ marginTop: 8 }}>
            <input className="range grow" type="range" min={50} max={Math.max(100, Math.round(v.realm.treasury * 0.5))} step={50} value={gift} onChange={(e) => setGift(Number(e.target.value))} />
            <Act action={{ t: 'gift', to: f.id, amount: gift }}>هدية {gold(gift)}</Act>
          </div>
          {ruler && !partner && <TalkTo persona={`monarch:${f.id}`} name={ruler.name} gender={ruler.gender} />}
          {f.overlord === v.me.faction || myTreaties.some((t: any) => t.type === 'tributary' && t.b === v.me.faction) ? (
            <Act action={{ t: 'breakTreaty', treatyId: myTreaties.find((t: any) => t.type === 'tributary')?.id ?? -1 }} className="btn small danger" confirm="التوقف عن دفع الجزية إعلان تمرد. متيقن؟">التوقف عن دفع الجزية</Act>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

export function Letters() {
  const v = useView();
  const B = v.bilateral;
  const [text, setText] = useState('');
  const [tab, setTab] = useState<'letters' | 'pact' | 'moments' | 'summit'>('letters');
  const [give, setGive] = useState({ gold: 1000, food: 20000 });
  const end = useRef<HTMLDivElement>(null);
  const partnerF = v.factions[v.partner.faction];
  useEffect(() => {
    const unread = B.letters.filter((l: any) => l.to === v.me.seat && !l.read).map((l: any) => l.id);
    if (unread.length) markRead(unread, []);
    end.current?.scrollIntoView({ block: 'end' });
  }, [B.letters.length, tab]);
  const has = (t: string) => B.treaties.includes(t);
  const projects: [string, string][] = [['tradeRoad', 'طريق التاجين التجاري'], ['borderFortress', 'حصن الحدود المشترك'], ['granaryNetwork', 'شبكة الأهراء المشتركة'], ['academy', 'دار الحكمة المشتركة'], ['canal', 'القناة الكبرى'], ['navalYard', 'دار صناعة السفن']];
  return (
    <div>
      <div className="screen-title"><h1 className="h1">بين التاجين</h1></div>
      <div className="panel gilded" style={{ marginBottom: 12 }}>
        <div className="row" style={{ gap: 12 }}>
          {B.partnerRuler && <Portrait seed={B.partnerRuler.portrait} gender={B.partnerRuler.gender} role="ruler" size={60} age={B.partnerRuler.age} />}
          <div className="grow">
            <div className="title" style={{ fontSize: '1.2rem' }}>{v.partner.title}</div>
            <div className="faint">{partnerF.name}{v.partner.ai ? ' · يحكمها الحاسوب' : ''}{v.partner.defeated ? ' · سقط العرش' : ''}</div>
          </div>
        </div>
        <div className="grid2" style={{ marginTop: 10 }}>
          <div><div className="row between small"><span>المودّة</span><b>{num(B.bond)}</b></div><Meter value={B.bond} /></div>
          <div><div className="row between small"><span>الثقة السياسية</span><b>{num(B.trust)}</b></div><Meter value={B.trust} /></div>
          <div><div className="row between small"><span>الترابط الاقتصادي</span><b>{num(B.interdependence)}</b></div><Meter value={B.interdependence} /></div>
          <div><div className="row between small"><span>المكانة الدبلوماسية</span><b>{num(B.standing)}</b></div><Meter value={B.standing + 100} max={200} /></div>
        </div>
      </div>
      <Seg value={tab} options={[['letters', 'الرسائل'], ['summit', 'المجلس المشترك'], ['pact', 'العهود والعون'], ['moments', 'لحظات']]} onChange={setTab} />
      <div style={{ height: 12 }} />
      {tab === 'letters' && (
        <>
          {B.summit && (
            <div className="hint" style={{ marginBottom: 10 }}>
              اجتماع طارئ دعا إليه {B.summit.calledBy === 'saud' ? 'الملك سعود' : 'الملكة لينا'}: {B.summit.agenda || 'شؤون عاجلة'} · الحاضرون: {B.summit.attending.map((s: string) => (s === 'saud' ? 'سعود' : 'لينا')).join(' و')}
            </div>
          )}
          <div className="letters">
            {B.letters.length === 0 && <div className="empty">لم تُكتب بين العرشين رسالة بعد.</div>}
            {B.letters.map((l: any) => (
              <div key={l.id} className={`letter ${l.from === v.me.seat ? 'mine' : 'theirs'}`}>
                <div className="parchment">
                  <div className="row between small" style={{ marginBottom: 4 }}>
                    <span className="row" style={{ gap: 6 }}><span className={`seal-mark ${l.from}`}>{l.from === 'saud' ? 'س' : 'ل'}</span><b>{l.from === 'saud' ? 'من الملك سعود' : 'من الملكة لينا'}</b>{l.kind === 'meeting' && <span className="tag">في الاجتماع</span>}</span>
                    <span className="muted">{l.day !== undefined ? '' : ''}</span>
                  </div>
                  <div className="prose" style={{ whiteSpace: 'pre-wrap' }}>{l.text}</div>
                </div>
              </div>
            ))}
            <div ref={end} />
          </div>
          <div className="parchment" style={{ marginTop: 12 }}>
            <textarea className="textarea" placeholder={`رسالة خاصة إلى ${v.partner.title}… لا يقرؤها أحد سواكما.`} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
            <div className="row between" style={{ marginTop: 8 }}>
              <span className="muted small">تصل فورًا مختومة بختمك</span>
              <div className="row">
                {B.summit && <button className="btn small" disabled={!text.trim()} onClick={() => { sendLetterMsg(text.trim(), 'meeting'); setText(''); }}>كلمة في الاجتماع</button>}
                <button className="btn primary small" disabled={!text.trim()} onClick={() => { sendLetterMsg(text.trim()); setText(''); toast('أُرسلت الرسالة', 'good'); }}>إرسال</button>
              </div>
            </div>
          </div>
          {!B.summit && <div className="row" style={{ marginTop: 10 }}><Act action={{ t: 'summit', agenda: 'شؤون عاجلة تخص المملكتين' }}>الدعوة إلى اجتماع طارئ</Act><span className="faint">ولطلب أدوار نصف شهرية وقت الأزمات: الإعدادات</span></div>}
        </>
      )}
      {tab === 'summit' && (
        <Section title="المجلس المشترك للتاجين">
          <AiChat
            persona="summit"
            summit
            intro="يقرأ التاجان كل ما يُكتب هنا. أمين المجلس محايد: يلخّص المواقف ويقترح حلولًا مشتركة، ولا يذكر عن أي مملكة إلا ما يعرفه الطرف الآخر عنها أصلًا أو ما يقوله صاحبها هنا."
            presets={['لخّص لنا موقفنا المشترك', 'ما أخطر ما يهدد التاجين معًا؟']}
            placeholder="اكتب للمجلس المشترك…"
          />
        </Section>
      )}
      {tab === 'pact' && (
        <>
          <Section title="العهود بين التاجين">
            <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
              {B.treaties.length ? B.treaties.map((t: string) => <span key={t} className="tag gold">{TREATY_AR[t] ?? t}</span>) : <span className="faint">لا عهود قائمة.</span>}
            </div>
            <div className="hint" style={{ marginBottom: 8 }}>كل عهد بين التاجين يحتاج موافقة الطرفين. لا أحد يحكم مملكة الآخر دون إذنه.</div>
            {!v.partner.defeated && (
              <div className="row wrap">
                {!has('trade') && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'trade' }}>اتفاق تجاري</Act>}
                {!has('alliance') && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'alliance' }}>حلف عسكري</Act>}
                {(has('alliance') || has('federation')) && !has('jointCommand') && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'jointCommand' }}>قيادة عسكرية مشتركة</Act>}
                {!has('federation') && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'federation' }}>حلف التاجين (فدرالية)</Act>}
                {has('federation') && !has('union') && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'union' }} confirm="الاتحاد الملكي: حرب أحدكما حرب الآخر، وراية واحدة أمام العالم. لكل عرش أرضه وديوانه. متيقن؟">الاتحاد الملكي</Act>}
                {(has('union') || has('federation')) && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'breakUnion' }} className="btn small danger">فضّ الاتحاد بالتراضي</Act>}
                {!has('marriage') && B.bond >= 60 && <Act action={{ t: 'propose', to: partnerF.id, ptype: 'marriage' }} confirm={`عرض الزواج على ${v.partner.title}؟`}>عرض الزواج</Act>}
                <Act action={{ t: 'propose', to: partnerF.id, ptype: 'loan', amount: 2000, months: 24, rate: 0.05 }}>طلب قرض (٢٠٠٠)</Act>
              </div>
            )}
          </Section>
          <Section title="عون ونقل موارد">
            <label className="field">ذهب: {gold(give.gold)}<input className="range" type="range" min={0} max={Math.max(100, Math.round(v.realm.treasury))} step={100} value={give.gold} onChange={(e) => setGive({ ...give, gold: Number(e.target.value) })} /></label>
            <label className="field">حبوب من الأهراء: {num(give.food)}<input className="range" type="range" min={0} max={Math.max(1000, Math.round(v.realm.granary))} step={1000} value={give.food} onChange={(e) => setGive({ ...give, food: Number(e.target.value) })} /></label>
            <div className="row wrap">
              <Act action={{ t: 'aid', to: v.partner.seat, gold: give.gold, food: give.food }} className="btn primary small">إرسال معونة</Act>
              <Act action={{ t: 'transfer', to: v.partner.seat, gold: give.gold, food: give.food }}>تحويل (دون صفة الإغاثة)</Act>
            </div>
          </Section>
          <Section title="مشاريع مشتركة">
            <div className="list">
              {B.projects.map((p: any) => (
                <div key={p.id} className="item" style={{ alignItems: 'center' }}>
                  <div className="grow">
                    <b>{p.ar}</b> {p.done ? <span className="tag good">اكتمل</span> : null}
                    <div className="faint">{p.desc}</div>
                    {!p.done && <><Meter value={p.progress * 100} /><div className="faint">دفع سعود {gold(p.paid.saud)} · دفعت لينا {gold(p.paid.lina)} · الكلفة {gold(p.cost)}</div></>}
                  </div>
                  {!p.done && <Act action={{ t: 'fundProject', projectId: p.id, amount: Math.round(Math.min(v.realm.treasury, (p.cost - p.paid.saud - p.paid.lina) / 2 + 1)) }}>تمويل حصتنا</Act>}
                </div>
              ))}
            </div>
            <select className="select" style={{ marginTop: 8 }} defaultValue="" onChange={(e) => { if (e.target.value) { order({ t: 'propose', to: partnerF.id, ptype: 'jointProject', project: e.target.value as any }); toast('أُرسل المقترح', 'good'); e.target.value = ''; } }}>
              <option value="">اقتراح مشروع مشترك…</option>
              {projects.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Section>
        </>
      )}
      {tab === 'moments' && (
        <div className="col">
          {B.moments.slice().reverse().map((m: any, i: number) => (
            <div key={i} className="parchment">
              <div className="faint">{m.date}</div>
              <p className="prose" style={{ margin: 0 }}>{m.text}</p>
            </div>
          ))}
          {!B.moments.length && <div className="empty">لم تُكتب بعد لحظات بين العرشين. الحكاية في أولها.</div>}
          <div className="faint center">انتصارات مشتركة: {num(B.sharedVictories)}</div>
        </div>
      )}
    </div>
  );
}

export function Chronicle() {
  const v = useView();
  const [tab, setTab] = useState<'news' | 'all' | 'mine' | 'war'>('news');
  const list = v.chronicle.filter((c) => (tab === 'mine' ? c.factions.includes(v.me.faction) : tab === 'war' ? ['battle', 'war.declared', 'peace', 'occupation', 'capital.fallen', 'siege.start', 'war.ended', 'coalition'].includes(c.type) : c.type !== 'order.result')).slice().reverse();
  return (
    <div>
      <div className="screen-title"><h1 className="h1">الحوليات</h1></div>
      <HistorianPanel />
      <Seg value={tab} options={[['news', 'أخبار الأمصار'], ['all', 'كل الحوادث'], ['mine', 'مملكتنا'], ['war', 'الحروب']]} onChange={setTab} />
      <div style={{ height: 12 }} />
      {tab === 'news' ? (
        <div className="parchment">
          <div className="center title" style={{ fontSize: '1.8rem' }}>أخبار الأمصار</div>
          <div className="center muted small">{v.meta.date} · تُكتب مما جرى حقًا</div>
          <hr className="sep" />
          {v.news.slice().reverse().map((n, i) => (
            <article key={n.id} style={{ marginBottom: 12 }}>
              <div className="title" style={{ fontSize: i === 0 ? '1.5rem' : '1.15rem', color: n.tone === 'grave' ? '#7a1a12' : '#6d4614' }}>{n.headline}</div>
              <div className="muted small">{n.date}</div>
              <p className="prose" style={{ margin: '4px 0' }}>{n.text}</p>
            </article>
          ))}
          {!v.news.length && <div className="center muted">لم يحدث بعد ما يستحق الحبر.</div>}
        </div>
      ) : (
        <div className="col">
          {list.slice(0, 250).map((c) => (
            <div key={c.id} className={`chronicle-entry ${c.tone}`}>
              <div className="when">{c.date}</div>
              <div className={c.important ? '' : 'small'}>{c.text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
