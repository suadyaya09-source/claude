// 12 — The Hidden Moon: a ray-traced procedural moon in a fragment shader.
import * as R from './core.js';

const C = R.SITE.content;
const S = R.makeCanvas(document.body, { ctx: 'webgl', dpr: Math.min(2, devicePixelRatio), glOptions: { antialias: false } });
const gl = S.ctx;
const vs = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
const fs = `precision highp float;
uniform vec2 uRes; uniform float uTime, uSun, uSpin, uTilt;
// --- 3D simplex noise (Ashima / McEwan, MIT)
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);} vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){ const vec2 C=vec2(1./6.,1./3.); const vec4 D=vec4(0.,.5,1.,2.);
 vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx); vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
 vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy; i=mod289(i);
 vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
 float n_=.142857142857; vec3 ns=n_*D.wyz-D.xzx; vec4 j=p-49.*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.*x_);
 vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.-abs(x)-abs(y); vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
 vec4 s0=floor(b0)*2.+1.; vec4 s1=floor(b1)*2.+1.; vec4 sh=-step(h,vec4(0.)); vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
 vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
 vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3))); p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
 vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.); m=m*m;
 return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3))); }
float hash(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
// craters: distance to random centres on a jittered grid in 3D
float craters(vec3 p, float scale){ vec3 q=p*scale; vec3 c=floor(q); float h=0.;
 for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){ vec3 cell=c+vec3(x,y,z); vec3 o=vec3(hash(cell),hash(cell+3.1),hash(cell+7.7));
  float r=.18+.3*hash(cell+11.); float d=length(q-cell-o)/r; if(hash(cell+19.)<.55){ h+= (d<1.? (d*d-1.)*.6 : 0.) + smoothstep(1.25,1.,d)*smoothstep(.8,1.,d)*.35; } }
 return h; }
float height(vec3 n){ return craters(n,4.)*.6 + craters(n,9.)*.3 + craters(n,19.)*.15 + snoise(n*12.)*.05; }
mat3 rotY(float a){ float c=cos(a),s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
mat3 rotX(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
void main(){
 vec2 uv=(gl_FragCoord.xy-.5*uRes)/min(uRes.x,uRes.y);
 uv.y-=.06;
 float R=.36; float d=length(uv);
 vec3 col=vec3(0.);
 // star field
 vec2 sp=gl_FragCoord.xy/3.; float st=hash(vec3(floor(sp),1.)); col+=vec3(step(.997,st))*(.4+.6*sin(uTime*2.+st*90.))*.8;
 vec3 sun=normalize(vec3(sin(uSun),0.,-cos(uSun)));
 if(d<R){
  vec3 n=vec3(uv/R, sqrt(1.-dot(uv/R,uv/R)));
  vec3 m=rotX(uTilt)*rotY(uSpin)*n;
  float e=.004; float h0=height(m);
  vec3 tx=normalize(cross(m,vec3(0.,1.,0.)+1e-3)), ty=cross(m,tx);
  float hx=height(normalize(m+tx*e)), hy=height(normalize(m+ty*e));
  vec3 bump=normalize(n - (inverse(rotX(uTilt)*rotY(uSpin))*(tx*(hx-h0)+ty*(hy-h0)))*1.8);
  float maria=smoothstep(-.1,.8,snoise(m*1.4)+.5*snoise(m*3.1)+.25*snoise(m*7.));
  float albedo=mix(.64,.42,maria)*(.9+.15*snoise(m*30.))+h0*.05;
  float lam=max(dot(bump,sun),0.);
  float limb=pow(max(n.z,0.),.25);
  col=vec3(1.,.98,.94)*albedo*lam*1.35*limb + vec3(.008,.009,.014)*(1.-lam)*n.z;
  col+= vec3(.006,.007,.012)*smoothstep(.0,.3,-dot(n,sun)); // earthshine
 }
 col+=vec3(.03,.035,.06)*(0.5-0.5*cos(uSun))*smoothstep(1.4,0.2,length(uv));
 float halo=smoothstep(R*1.5,R,d)*(1.-step(d,R))*.004*max(dot(normalize(vec3(uv,0.)),vec3(sun.x,0.,0.))*.5+.5,0.);
 col+=vec3(.75,.8,1.)*halo;
 gl_FragColor=vec4(pow(col,vec3(.4545)),1.);
}`;
function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
let prog = null, ok = true;
try {
  // WebGL1 has no inverse(): supply one for a rotation matrix (its transpose)
  const src = fs.replace('vec3 bump=normalize(n - (inverse(rotX(uTilt)*rotY(uSpin))', 'vec3 bump=normalize(n - (transpose3(rotX(uTilt)*rotY(uSpin))')
    .replace('mat3 rotY(float a)', 'mat3 transpose3(mat3 m){ return mat3(m[0][0],m[1][0],m[2][0], m[0][1],m[1][1],m[2][1], m[0][2],m[1][2],m[2][2]); }\nmat3 rotY(float a)');
  prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, src)); gl.linkProgram(prog); gl.useProgram(prog);
} catch (e) { ok = false; console.warn(e); }
const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
const U = (n) => gl.getUniformLocation(prog, n);
let sunA = 0.02, phaseTarget = 0.02, spin = 0, tilt = 0.1, vSun = 0, vSpin = 0.02, seen = new Set(), current = -1, finished = false;
const phaseAt = (a) => { const k = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); const f = 1 - Math.abs(Math.PI - k) / Math.PI; return f < 0.12 ? 0 : f < 0.4 ? 1 : f < 0.62 ? 2 : f < 0.88 ? 3 : 4; };
let drag = null;
S.canvas.addEventListener('pointerdown', (e) => {
  drag = [e.clientX, e.clientY];
  // a touch on the moon itself brings the next phase and its prayer
  const cx = S.w / 2, cy = S.h / 2 + Math.min(S.w, S.h) * 0.06, r = Math.min(S.w, S.h) * 0.36;
  if (Math.hypot(e.clientX - cx, e.clientY - cy) < r) { const ph = Math.min(4, phaseAt(sunA) + 1); phaseTarget = [0.02, 0.65, 1.57, 2.4, Math.PI][ph]; R.sound.bell(330 + ph * 40, { gain: 0.05 }); }
});
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', (e) => { if (!drag) return; vSun = (e.clientX - drag[0]) * 0.0009; vSpin = (e.clientY - drag[1]) * 0.0012; drag = [e.clientX, e.clientY]; });
const box = R.$('#phase');
function paintPhase(i) {
  const p = C.phases[i];
  box.querySelector('.name').textContent = p.name;
  box.querySelector('.text').textContent = p.text;
}
function setPhase(i) {
  if (i === current) return;
  current = i;
  const tx = box.querySelector('.text'); tx.style.opacity = 0;
  setTimeout(() => { paintPhase(i); tx.style.opacity = finished ? 0.45 : 1; }, 450);
  if (!seen.has(i)) { seen.add(i); R.sound.bell([261.63, 293.66, 329.63, 392, 440][i], { gain: 0.06 }); R.$('#dots').children[i].classList.add('seen'); }
  if (seen.size === 5 && !finished) setTimeout(finale, 2500);
}
async function finale() {
  finished = true;
  R.sound.pad([196, 261.63, 329.63, 392], 9, 0.04);
  await R.reveal(R.$('#final p'), C.final, 'blur', { stagger: 90, duration: 1400 });
  R.signoff(R.$('#final p'), C.signature);
}
R.sound.toggle();
const P = R.pointer(S.canvas);
R.loop((dt, t) => {
  if (!drag) { vSun *= 0.95; vSpin = R.lerp(vSpin, 0.0004, 0.02); if (P.idle() > 7 && t - (window.__g || 0) > 5) { window.__g = t; phaseTarget = [0.02, 0.65, 1.57, 2.4, Math.PI][Math.min(4, phaseAt(sunA) + 1)]; } }
  if (!drag) sunA += (phaseTarget - sunA) * Math.min(1, dt * 1.2); else phaseTarget = sunA;
  sunA += vSun; spin += vSpin; tilt = 0.12 + Math.sin(t * 0.07) * 0.05;
  setPhase(phaseAt(sunA));
  if (!ok) return;
  gl.viewport(0, 0, S.canvas.width, S.canvas.height);
  gl.uniform2f(U('uRes'), S.canvas.width, S.canvas.height); gl.uniform1f(U('uTime'), t); gl.uniform1f(U('uSun'), sunA); gl.uniform1f(U('uSpin'), spin); gl.uniform1f(U('uTilt'), tilt);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
});
const QA = new URLSearchParams(location.search).get('qa');
R.intro('iris', { title: R.SITE.title.ar, min: QA ? 300 : 2000 }).then(() => {
  const h = R.hint(C.hint);
  S.canvas.addEventListener('pointerdown', () => h.hide(), { once: true });
  if (QA) { [0, 1, 2, 3].forEach((i) => seen.add(i)); sunA = phaseTarget = Math.PI; }
});
