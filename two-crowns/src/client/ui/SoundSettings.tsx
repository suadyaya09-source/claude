// Independent sound channels: master, music, ambience, announcements, interface.
import { setPrefs, useApp } from '../store';
import { startMusic, stopMusic, unlockAudio, sfx } from '../audio';
import { Switch } from './common';

function Slider({ id, label, value, disabled, onChange }: { id: string; label: string; value: number; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="row between"><span>{label}</span><span className="faint num">{Math.round(value * 100)}٪</span></span>
      <input id={id} className="range" type="range" min={0} max={1} step={0.05} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function SoundSettings() {
  const p = useApp((s) => s.prefs);
  return (
    <div className="col" style={{ gap: 6 }}>
      <Switch
        label="الموسيقى والأجواء"
        desc="ألحان أصلية تُولَّد في المتصفح، تتبدل مع مزاج اللحظة"
        checked={p.music}
        onChange={(m) => {
          setPrefs({ music: m });
          if (m) {
            unlockAudio();
            startMusic();
          } else stopMusic();
        }}
      />
      <Slider id="vol-music" label="الموسيقى" value={p.musicVol} disabled={!p.music} onChange={(v) => setPrefs({ musicVol: v })} />
      <Slider id="vol-amb" label="الأجواء (ريح، سوق، نار)" value={p.ambVol ?? 0.45} disabled={!p.music} onChange={(v) => setPrefs({ ambVol: v })} />
      <Slider id="vol-notify" label="الإعلانات (المشاهد والرسائل)" value={p.notifyVol ?? 0.8} onChange={(v) => { setPrefs({ notifyVol: v }); unlockAudio(); sfx('chime'); }} />
      <Switch label="أصوات الواجهة" desc="نقرات خفيفة عند الأوامر" checked={p.sfx} onChange={(x) => setPrefs({ sfx: x })} />
      <Slider id="vol-ui" label="الواجهة" value={p.sfxVol} disabled={!p.sfx} onChange={(v) => setPrefs({ sfxVol: v })} />
      <Slider id="vol-master" label="الصوت العام" value={p.volume} onChange={(v) => setPrefs({ volume: v })} />
    </div>
  );
}
