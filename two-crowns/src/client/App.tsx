import { useEffect, useState } from 'react';
import { setState, useApp, toast } from './store';
import { createCampaign, joinCampaign, savedCampaigns, resume, forgetCampaign, lobbySetup, lobbySettings, lobbyReady, disconnect, warmUp, type Saved } from './net';
import { Crowns, Emblem } from './ui/art';
import { Toasts, Switch, Seg } from './ui/common';
import { GameShell } from './screens/GameShell';
import { DIFF_AR, GOV_AR, seatTitle } from './format';
import { unlockAudio } from './audio';
import type { Seat, Settings } from '../sim/types';

export function App() {
  const route = useApp((s) => s.route);
  const conn = useApp((s) => s.conn);
  useEffect(() => {
    // invitation links: /join/CODE/KEY
    const m = location.pathname.match(/^\/join\/([A-Za-z0-9]{6})\/([A-Za-z0-9]{6,20})/);
    if (m) setState({ route: 'join' });
    warmUp();
  }, []);
  return (
    <>
      {route === 'menu' && <Menu />}
      {route === 'create' && <Create />}
      {route === 'join' && <Join />}
      {route === 'about' && <About />}
      {route === 'lobby' && <Lobby />}
      {route === 'game' && <GameShell />}
      <ConnBanner conn={conn} />
      <Toasts />
    </>
  );
}

/** Shown while the socket is down. Free hosting puts the server to sleep after
 *  inactivity, so a long wait usually means it is starting up again. */
function ConnBanner({ conn }: { conn: string }) {
  const [since, setSince] = useState<number | null>(null);
  const [, tick] = useState(0);
  const down = conn === 'closed' || conn === 'connecting';
  useEffect(() => {
    if (!down) return setSince(null);
    setSince((s) => s ?? Date.now());
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [down]);
  if (!down || since === null) return null;
  const waited = Date.now() - since;
  if (conn === 'connecting' && waited < 2500) return null;
  const msg = waited > 6000 ? 'الخادم يستيقظ من السكون… قد يستغرق ذلك دقيقة، وحملتكما محفوظة' : conn === 'closed' ? 'انقطع الاتصال بالخادم… نعيد المحاولة تلقائيًا' : 'جارٍ الاتصال بالخادم…';
  return (
    <div className="toasts" role="status" aria-live="polite">
      <div className={`toast ${conn === 'closed' ? 'bad' : 'info'}`}>{msg}</div>
    </div>
  );
}

function Menu() {
  const [saved, setSaved] = useState<Saved[]>(savedCampaigns());
  return (
    <div className="menu" onPointerDown={() => unlockAudio()}>
      <Crowns className="crowns" />
      <h1 className="game-title">تاجان ومصير واحد</h1>
      <p className="subtitle">مملكتان متجاورتان، وعرشان حديثا العهد، وعالم لا يحمي أحدًا. ما تبنيانه معًا، وما تخسرانه، يكتبه التاريخ.</p>
      <div className="actions">
        <button className="btn primary block" onClick={() => setState({ route: 'create' })}>حملة جديدة</button>
        <button className="btn block" onClick={() => setState({ route: 'join' })}>الانضمام بدعوة</button>
        <button className="btn ghost block" onClick={() => setState({ route: 'about' })}>عن اللعبة وطريقة الحكم</button>
      </div>
      {saved.length > 0 && (
        <div className="panel" style={{ width: 'min(420px, 100%)', textAlign: 'start' }}>
          <div className="ornament" style={{ marginBottom: 8 }}>حملاتك المحفوظة</div>
          <div className="list">
            {saved.map((s) => (
              <div key={s.code + s.seat} className="item click" onClick={() => resume(s)} role="button">
                <div className="grow">
                  <div style={{ fontWeight: 700 }}>{s.name || `حملة ${s.code}`}</div>
                  <div className="faint">{seatTitle(s.seat)} · الرمز {s.code}</div>
                </div>
                <button
                  className="btn small ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm('إزالة هذه الحملة من هذا الجهاز؟ (لا تُحذف من الخادم)')) {
                      forgetCampaign(s.code, s.seat);
                      setSaved(savedCampaigns());
                    }
                  }}
                >
                  إزالة
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Create() {
  const [seat, setSeat] = useState<Seat>('saud');
  const [settings, setSettings] = useState<Settings>({ difficulty: 'sovereign', solo: false, autoAdvanceMinutes: 0, maxYears: 30, turnLength: 'month' });
  const [busy, setBusy] = useState(false);
  return (
    <div className="main" style={{ maxWidth: 720, paddingBottom: 40 }}>
      <div className="screen-title">
        <h1 className="h1">حملة جديدة</h1>
        <button className="btn ghost small" onClick={() => setState({ route: 'menu' })}>رجوع</button>
      </div>
      <div className="panel gilded col">
        <div className="h3">بأي تاج تبدأ؟</div>
        <div className="grid2">
          {(['saud', 'lina'] as Seat[]).map((s) => (
            <div key={s} className={`card selectable ${seat === s ? 'selected' : ''}`} onClick={() => setSeat(s)} role="button">
              <div className="title" style={{ fontSize: '1.3rem' }}>{seatTitle(s)}</div>
              <div className="faint">{s === 'saud' ? 'عرش السُّهى' : 'عرش الزُّهرة'} (يمكن تغيير الأسماء في الردهة)</div>
            </div>
          ))}
        </div>
        <div className="h3" style={{ marginTop: 10 }}>مستوى الصعوبة</div>
        <div className="list">
          {(['story', 'sovereign', 'merciless', 'iron'] as const).map((d) => (
            <div key={d} className={`card selectable ${settings.difficulty === d ? 'selected' : ''}`} onClick={() => setSettings({ ...settings, difficulty: d })} role="button">
              <div className="row between"><b>{DIFF_AR[d].ar}</b>{d === 'iron' && <span className="tag grave">لا رجعة</span>}</div>
              <div className="faint">{DIFF_AR[d].desc}</div>
            </div>
          ))}
        </div>
        <label className="field" style={{ marginTop: 6 }}>
          مدة الحملة: {settings.maxYears} سنة
          <input className="range" type="range" min={5} max={60} step={5} value={settings.maxYears} onChange={(e) => setSettings({ ...settings, maxYears: Number(e.target.value) })} />
        </label>
        <Switch label="اللعب منفردًا حتى ينضم التاج الآخر" desc="يحكم الحاسوب المملكة الأخرى؛ إن انضم اللاعب الثاني لاحقًا تسلّم عرشه" checked={settings.solo} onChange={(v) => setSettings({ ...settings, solo: v })} />
        <label className="field">
          التقدم التلقائي للزمن (بالدقائق، ٠ = معطّل)
          <input className="input" type="number" min={0} max={1440} value={settings.autoAdvanceMinutes} onChange={(e) => setSettings({ ...settings, autoAdvanceMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)) })} />
          <span className="faint">لا يتقدم الزمن تلقائيًا إلا إذا فعّل التاجان هذا الخيار كلاهما من الإعدادات.</span>
        </label>
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            unlockAudio();
            try {
              await createCampaign(seat, settings);
            } catch (e) {
              toast((e as Error).message, 'bad');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'جارٍ الإنشاء…' : 'إنشاء الحملة'}
        </button>
      </div>
    </div>
  );
}

function Join() {
  const m = location.pathname.match(/^\/join\/([A-Za-z0-9]{6})\/([A-Za-z0-9]{6,20})/);
  const [code, setCode] = useState(m?.[1] ?? '');
  const [invite, setInvite] = useState(m?.[2] ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <div className="main" style={{ maxWidth: 560 }}>
      <div className="screen-title">
        <h1 className="h1">الانضمام إلى حملة</h1>
        <button className="btn ghost small" onClick={() => { history.replaceState(null, '', '/'); setState({ route: 'menu' }); }}>رجوع</button>
      </div>
      <div className="panel gilded col">
        <p className="muted" style={{ margin: 0 }}>أدخل رمز الحملة ورمز الدعوة كما وصلاك من التاج الآخر، أو افتح رابط الدعوة مباشرة.</p>
        <label className="field">رمز الحملة<input className="input num" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} inputMode="text" autoCapitalize="characters" dir="ltr" /></label>
        <label className="field">رمز الدعوة<input className="input num" value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} maxLength={20} dir="ltr" /></label>
        <button
          className="btn primary block"
          disabled={busy || code.length !== 6 || invite.length < 6}
          onClick={async () => {
            setBusy(true);
            unlockAudio();
            try {
              await joinCampaign(code, invite);
              history.replaceState(null, '', '/');
            } catch (e) {
              toast((e as Error).message, 'bad');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'جارٍ الانضمام…' : 'الانضمام'}
        </button>
      </div>
    </div>
  );
}

function About() {
  return (
    <div className="main" style={{ maxWidth: 760, paddingBottom: 40 }}>
      <div className="screen-title">
        <h1 className="h1">عن الحكم في هذه الحكاية</h1>
        <button className="btn ghost small" onClick={() => setState({ route: 'menu' })}>رجوع</button>
      </div>
      <div className="parchment prose">
        <p>يحكم كلٌّ منكما مملكة مستقلة: خزينة وجيشًا وديوانًا وشعبًا. لا أحد منكما تابع للآخر، ولا يحمي العالمُ أحدًا لأنه بطل الحكاية.</p>
        <p>كل دور يساوي شهرًا (أو نصف شهر إن طلبتما ذلك وقت الأزمات). تكتبان أوامركما، ثم يعلن كلٌّ منكما جاهزيته، فيتقدم العالم: تتحرك الجيوش، تُحصد الغلال أو تجف، تتآمر الحاشية، وتقرر الممالك الأخرى ما تريد.</p>
        <p>المعلومات ناقصة: تقديرات الجيوش قد تخطئ، والتقارير قد تتناقض، والوزراء قد يخطئون أو يخدعون. النصر يُكسب بالقرار والاستعداد والتحالف — وأحيانًا بالحظ.</p>
        <p>يمكنكما التراسل سرًا، وتبادل المال والمعلومات والجيوش، وعقد الأحلاف، وإقامة مشاريع مشتركة، والاتحاد إن شئتما. ويمكن أيضًا أن تختلفا.</p>
        <p>قد يسقط العرش: بانقلاب أو ثورة أو غزو أو إفلاس. وقد يعود — إن بقي من يؤمن به، ومن يدفع ثمن عودته.</p>
      </div>
    </div>
  );
}

const SHAPES = ['crescent', 'star', 'falcon', 'palm', 'sword', 'lion', 'tower', 'rose', 'sun', 'horse', 'ship', 'key'] as const;
const SHAPE_AR: Record<string, string> = { crescent: 'هلال', star: 'نجمة', falcon: 'صقر', palm: 'نخلة', sword: 'سيف', lion: 'أسد', tower: 'برج', rose: 'وردة', sun: 'شمس', horse: 'جواد', ship: 'سفينة', key: 'مفتاح' };
const FIELDS = ['#1f4e5f', '#7b2d43', '#2e5a3a', '#5c3a6e', '#7a2e2e', '#2f4f7a', '#8a6a1f', '#2c6d6a', '#3d4f5e', '#1b1b1b'];
const ACCENTS = ['#d8b45a', '#e8dcc0', '#c9a24a', '#f0e6cf', '#b8c4cc'];
const DIVS = ['plain', 'bend', 'chief', 'pale', 'border', 'chevron'] as const;
const DIV_AR: Record<string, string> = { plain: 'سادة', bend: 'شريط مائل', chief: 'رأس', pale: 'عمود', border: 'إطار', chevron: 'جناحان' };

function Lobby() {
  const lobby = useApp((s) => s.lobby);
  const seat = useApp((s) => s.seat)!;
  const [setup, setSetup] = useState<any>(() => ({ kingdomName: seat === 'saud' ? 'مملكة السُّهى' : 'مملكة الزُّهرة', capitalName: '', dynastyName: '', government: 'shura', emblem: { shape: seat === 'saud' ? 'falcon' : 'rose', field: seat === 'saud' ? '#1f4e5f' : '#7b2d43', accent: '#d8b45a', division: 'chief' } }));
  if (!lobby) return <div className="menu"><div className="spinner" /></div>;
  const other: Seat = seat === 'saud' ? 'lina' : 'saud';
  const inviteKey = localStorage.getItem(`tc.invite.${lobby.code}`);
  const link = inviteKey ? `${location.origin}/join/${lobby.code}/${inviteKey}` : null;
  const settings: Settings = lobby.settings;
  const isCreator = lobby.creator === seat;
  const save = (s: any) => {
    setSetup(s);
  };
  return (
    <div className="main" style={{ maxWidth: 860, paddingBottom: 40 }}>
      <div className="screen-title">
        <div>
          <h1 className="h1">ردهة الحملة</h1>
          <div className="faint">الرمز <b className="num" dir="ltr">{lobby.code}</b> · أنت {seatTitle(seat)}</div>
        </div>
        <button className="btn ghost small" onClick={() => { disconnect(); setState({ route: 'menu' }); }}>الخروج</button>
      </div>
      <div className="grid2-lg">
        <div className="col">
          <div className="panel col">
            <div className="h3">التاج الآخر: {seatTitle(other)}</div>
            {lobby.joined[other] ? (
              <div className="row"><span className={`tag ${lobby.online[other] ? 'good' : ''}`}>{lobby.online[other] ? 'متصل' : 'غير متصل'}</span><span className={`tag ${lobby.ready[other] ? 'gold' : ''}`}>{lobby.ready[other] ? 'جاهز' : 'لم يعلن جاهزيته'}</span></div>
            ) : link ? (
              <>
                <div className="hint">أرسل هذا الرابط إلى {seatTitle(other)} لينضم إلى الحملة نفسها. الرابط يعمل مرة واحدة.</div>
                <input className="input num" readOnly value={link} dir="ltr" onFocus={(e) => e.target.select()} />
                <div className="row">
                  <button className="btn small" onClick={() => { navigator.clipboard?.writeText(link); toast('نُسخ الرابط', 'good'); }}>نسخ الرابط</button>
                  {typeof navigator.share === 'function' && <button className="btn small" onClick={() => navigator.share({ title: 'تاجان ومصير واحد', text: 'دعوة إلى حملتنا', url: link })}>مشاركة</button>}
                </div>
                <div className="faint">أو أعطه الرمزين: الحملة <b dir="ltr">{lobby.code}</b> والدعوة <b dir="ltr">{inviteKey}</b></div>
              </>
            ) : (
              <div className="faint">لم ينضم بعد. رابط الدعوة محفوظ على الجهاز الذي أنشأ الحملة.</div>
            )}
          </div>
          <div className="panel col">
            <div className="h3">إعدادات الحملة</div>
            <div className="faint">{isCreator ? 'يمكنك تعديلها قبل البدء.' : 'يحددها منشئ الحملة.'}</div>
            <Seg value={settings.difficulty} options={(['story', 'sovereign', 'merciless', 'iron'] as const).map((d) => [d, DIFF_AR[d].ar])} onChange={(d) => isCreator && lobbySettings({ ...settings, difficulty: d })} />
            <div className="faint">{DIFF_AR[settings.difficulty].desc}</div>
            <div className="row between"><span>مدة الحملة</span><b>{settings.maxYears} سنة</b></div>
            {isCreator && <input className="range" type="range" min={5} max={60} step={5} value={settings.maxYears} onChange={(e) => lobbySettings({ ...settings, maxYears: Number(e.target.value) })} />}
            {isCreator && !lobby.joined[other] && <Switch label="البدء منفردًا (الحاسوب يحكم التاج الآخر)" checked={settings.solo} onChange={(v) => lobbySettings({ ...settings, solo: v })} />}
          </div>
        </div>
        <div className="panel gilded col">
          <div className="h3">مملكتك</div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Emblem emblem={{ shape: setup.emblem.shape, field: setup.emblem.field, accent: setup.emblem.accent, division: setup.emblem.division }} size={70} />
            <div className="col grow">
              <label className="field">اسم المملكة<input className="input" value={setup.kingdomName} maxLength={40} onChange={(e) => save({ ...setup, kingdomName: e.target.value })} /></label>
              <label className="field">اسم العاصمة (اختياري)<input className="input" value={setup.capitalName} maxLength={30} placeholder="يُختار تلقائيًا إن تُرك فارغًا" onChange={(e) => save({ ...setup, capitalName: e.target.value })} /></label>
              <label className="field">اسم البيت الحاكم (اختياري)<input className="input" value={setup.dynastyName} maxLength={30} placeholder="مثلًا: آل الريّان" onChange={(e) => save({ ...setup, dynastyName: e.target.value })} /></label>
            </div>
          </div>
          <div className="h3">فلسفة الحكم</div>
          <div className="list">
            {Object.entries(GOV_AR).map(([k, g]) => (
              <div key={k} className={`card selectable ${setup.government === k ? 'selected' : ''}`} onClick={() => save({ ...setup, government: k })} role="button">
                <b>{g.ar}</b>
                <div className="faint">{g.desc}</div>
              </div>
            ))}
          </div>
          <div className="h3">الراية</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {SHAPES.map((s) => <button key={s} className={`btn small ${setup.emblem.shape === s ? 'primary' : ''}`} onClick={() => save({ ...setup, emblem: { ...setup.emblem, shape: s } })}>{SHAPE_AR[s]}</button>)}
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {FIELDS.map((c) => <button key={c} aria-label="لون الراية" onClick={() => save({ ...setup, emblem: { ...setup.emblem, field: c } })} style={{ width: 34, height: 34, borderRadius: 8, background: c, border: setup.emblem.field === c ? '2px solid #f6e2a0' : '1px solid #4e3d29', cursor: 'pointer' }} />)}
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {ACCENTS.map((c) => <button key={c} aria-label="لون الرمز" onClick={() => save({ ...setup, emblem: { ...setup.emblem, accent: c } })} style={{ width: 34, height: 34, borderRadius: '50%', background: c, border: setup.emblem.accent === c ? '2px solid #fff' : '1px solid #4e3d29', cursor: 'pointer' }} />)}
            {DIVS.map((d) => <button key={d} className={`btn small ${setup.emblem.division === d ? 'primary' : ''}`} onClick={() => save({ ...setup, emblem: { ...setup.emblem, division: d } })}>{DIV_AR[d]}</button>)}
          </div>
          <button
            className={`btn block ${lobby.ready[seat] ? '' : 'primary'}`}
            onClick={() => {
              unlockAudio();
              if (!lobby.ready[seat]) {
                lobbySetup({ ...setup, capitalName: setup.capitalName || undefined, dynastyName: setup.dynastyName || undefined });
                setTimeout(() => lobbyReady(true), 150);
              } else lobbyReady(false);
            }}
          >
            {lobby.ready[seat] ? 'إلغاء الجاهزية' : settings.solo && !lobby.joined[other] ? 'ابدأ الحملة' : 'جاهز للتتويج'}
          </button>
          {lobby.ready[seat] && !lobby.ready[other] && !settings.solo && <div className="faint center">بانتظار {seatTitle(other)}…</div>}
        </div>
      </div>
    </div>
  );
}
