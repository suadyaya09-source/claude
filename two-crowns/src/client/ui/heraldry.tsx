import { useId, useState } from 'react';
import type { Emblem as EmblemT } from '../../sim/types';
import { Emblem, RoyalFlag, Symbol } from './art';
import '../styles/heraldry.css';

const SYMBOLS: [EmblemT['shape'], string][] = [
  ['falcon','صقر'], ['rose','وردة'], ['crown','تاج'], ['crescent','هلال'], ['star','نجمة'], ['palm','نخلة'],
  ['sword','سيف'], ['crossedSwords','سيفان'], ['lion','أسد'], ['tower','برج'], ['sun','شمس'], ['horse','جواد'],
  ['ship','سفينة'], ['key','مفتاح'], ['scales','ميزان'], ['book','كتاب'], ['mountain','جبال'], ['wheat','سنابل'],
];
const PATTERNS: [EmblemT['division'], string][] = [
  ['plain','سادة'], ['bend','قطري'], ['chief','رأس'], ['pale','عمودي'], ['border','إطار'], ['chevron','مثلث'], ['quartered','أرباع'], ['saltire','متقاطع'], ['fess','أفقي'],
];
const PALETTES: [string,string,string][] = [
  ['الزمرد الملكي','#123b32','#e6c475'], ['ياقوت القصر','#691e37','#f0d5a1'],
  ['ليل الصحراء','#171e37','#d6b675'], ['بحر العرب','#124b60','#f4e6cb'],
  ['عقيق','#71352b','#f4d58e'], ['عاج وذهب','#e9dbc1','#75532a'],
  ['أرجوان','#47285b','#e6cd9b'], ['فحم وفضة','#24272b','#d7e1e5'],
];
const PRESETS: [string,EmblemT][] = [
  ['صقر العهد',{shape:'falcon',field:'#123b32',accent:'#e6c475',division:'border'}],
  ['وردة العرش',{shape:'rose',field:'#691e37',accent:'#f0d5a1',division:'chief'}],
  ['تاج الشمس',{shape:'crown',field:'#171e37',accent:'#d6b675',division:'saltire'}],
  ['مملكة العلم',{shape:'book',field:'#124b60',accent:'#f4e6cb',division:'fess'}],
  ['ميزان العدل',{shape:'scales',field:'#e9dbc1',accent:'#75532a',division:'quartered'}],
  ['سيوف العز',{shape:'crossedSwords',field:'#24272b',accent:'#d7e1e5',division:'bend'}],
];
function luminance(hex: string) {
  const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
export function HeraldryEditor({ value, onChange, disabled = false }: {value: EmblemT; onChange: (value: EmblemT)=>void; disabled?: boolean}) {
  const id = useId();
  const [advanced,setAdvanced] = useState(false);
  const [a,b] = [luminance(value.field),luminance(value.accent)].sort((x,y)=>y-x);
  const weak = (a+.05)/(b+.05)<2.5;
  return <div className="heraldry-editor" dir="rtl">
    <div className="heraldry-preview">
      <div><RoyalFlag emblem={value} size={184}/><span>الراية الملكية</span></div>
      <div><Emblem emblem={value} size={76}/><span>شعار المملكة</span></div>
    </div>
    <div className="h3">تصاميم ملكية جاهزة</div>
    <div className="heraldry-presets">
      {PRESETS.map(([name,e])=><button type="button" key={name} disabled={disabled} className="btn heraldry-preset" aria-pressed={JSON.stringify(e)===JSON.stringify(value)} onClick={()=>onChange({...e})}><RoyalFlag emblem={e} size={82}/><span>{name}</span></button>)}
    </div>
    <button type="button" className="btn block" aria-expanded={advanced} onClick={()=>setAdvanced(!advanced)}>{advanced?'إخفاء التخصيص':'صمّم رايتك وشعارك بنفسك'}</button>
    {advanced && <>
      <div className="h3">الرمز الملكي</div>
      <div className="heraldry-symbols">{SYMBOLS.map(([shape,name])=><button type="button" key={shape} disabled={disabled} className={'btn heraldry-symbol '+(value.shape===shape?'primary':'')} aria-pressed={value.shape===shape} onClick={()=>onChange({...value,shape})}><svg viewBox="16 24 68 70" aria-hidden="true"><Symbol shape={shape} color={value.accent}/></svg><span>{name}</span></button>)}</div>
      <div className="h3">نقش الراية</div>
      <div className="heraldry-patterns">{PATTERNS.map(([division,name])=><button type="button" key={division} disabled={disabled} className="btn small" aria-pressed={value.division===division} onClick={()=>onChange({...value,division})}>{name}</button>)}</div>
      <div className="h3">الألوان الملكية</div>
      <div className="heraldry-palettes">{PALETTES.map(([name,field,accent])=><button type="button" key={name} disabled={disabled} className="btn heraldry-swatch" title={name} aria-label={name} aria-pressed={value.field===field && value.accent===accent} onClick={()=>onChange({...value,field,accent})}><span style={{background:field}}/><span style={{background:accent}}/></button>)}</div>
      <div className="heraldry-colors">
        <label htmlFor={id+'-field'}>لون الراية<input id={id+'-field'} type="color" value={value.field} disabled={disabled} onChange={e=>onChange({...value,field:e.target.value})}/></label>
        <label htmlFor={id+'-accent'}>لون الرمز<input id={id+'-accent'} type="color" value={value.accent} disabled={disabled} onChange={e=>onChange({...value,accent:e.target.value})}/></label>
      </div>
      {weak && <p className="small muted" role="status">الرمز والراية متقاربان في السطوع؛ اختر لونًا أكثر تباينًا لتمييز شعارك من بعيد.</p>}
    </>}
  </div>;
}
