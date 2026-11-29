// Five materials, all drawn here: lime plaster, limestone, teak, palm weave, paper.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000003) / 1000003; };
}
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// value noise, tileable
function noiseField(n, cells, seed) {
  const r = rng(seed);
  const g = [];
  for (let i = 0; i < cells * cells; i++) g.push(r());
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = (x / n) * cells, fy = (y / n) * cells;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const G = (i, j) => g[((j % cells) + cells) % cells * cells + ((i % cells) + cells) % cells];
    const a = G(x0, y0), b = G(x0 + 1, y0), c = G(x0, y0 + 1), d = G(x0 + 1, y0 + 1);
    out[y * n + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  return out;
}
function fbm(n, seed, octaves = [[4, 0.5], [8, 0.25], [16, 0.15], [32, 0.1]]) {
  const out = new Float32Array(n * n);
  octaves.forEach(([cells, amp], i) => { const f = noiseField(n, cells, seed + i * 17); for (let k = 0; k < out.length; k++) out[k] += f[k] * amp; });
  return out;
}

function normalFrom(height, n, strength) {
  const c = cv(n, n), x = c.getContext('2d'), img = x.createImageData(n, n);
  const H = (i, j) => height[((j + n) % n) * n + ((i + n) % n)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = (H(i + 1, j) - H(i - 1, j)) * strength, dy = (H(i, j + 1) - H(i, j - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const o = (j * n + i) * 4;
    img.data[o] = (-dx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

function tex(canvas, srgb = true, rep = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function shade(base, field, n, amt, seed, extra) {
  const c = cv(n, n), x = c.getContext('2d'), img = x.createImageData(n, n);
  const r = rng(seed);
  for (let i = 0; i < n * n; i++) {
    const v = (field[i] - 0.5) * amt + (r() - 0.5) * amt * 0.18;
    const o = i * 4;
    img.data[o] = base[0] + v * 255; img.data[o + 1] = base[1] + v * 245; img.data[o + 2] = base[2] + v * 225; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  if (extra) extra(x, n, r);
  return c;
}

export function makeMaterials(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const M = {};
  // lime plaster (nūrah), interior
  {
    const n = 512;
    const f = fbm(n, 11);
    const col = shade([242, 233, 216], f, n, 0.07, 3, (x, n, r) => {
      x.globalAlpha = 0.022;
      for (let i = 0; i < 60; i++) {
        x.strokeStyle = r() > 0.5 ? '#fff8ea' : '#b8a685';
        x.lineWidth = 6 + r() * 14;
        x.beginPath(); const cx = r() * n, cy = r() * n, rad = 30 + r() * 90, a = r() * 6;
        x.arc(cx, cy, rad, a, a + 0.6 + r()); x.stroke();
      }
      x.globalAlpha = 1;
    });
    const nrm = normalFrom(f, n, 2.2);
    M.plaster = new THREE.MeshStandardMaterial({ map: tex(col), normalMap: tex(nrm, false), roughness: 0.93, metalness: 0, normalScale: new THREE.Vector2(0.32, 0.32) });
    const col2 = shade([218, 196, 160], f, n, 0.16, 5, (x, n, r) => {
      x.globalAlpha = 0.07;
      for (let i = 0; i < 40; i++) { x.fillStyle = '#8a6c48'; x.fillRect(r() * n, r() * n * 0.2, 2 + r() * 5, 40 + r() * 160); }
      x.globalAlpha = 1;
    });
    M.plasterOut = new THREE.MeshStandardMaterial({ map: tex(col2), normalMap: M.plaster.normalMap, roughness: 0.96, metalness: 0 });
  }
  // limestone floor, 60 cm tiles; the texture is 2.4 m square
  {
    const n = 1024, f = fbm(n, 21, [[8, 0.4], [24, 0.25], [64, 0.2]]);
    const r = rng(9);
    const c = cv(n, n), x = c.getContext('2d'), img = x.createImageData(n, n);
    const height = new Float32Array(n * n);
    const tile = n / 4, grout = 3;
    const tones = []; for (let i = 0; i < 16; i++) tones.push((r() - 0.5) * 0.09);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const ti = Math.floor(i / tile), tj = Math.floor(j / tile);
      const gi = i % tile, gj = j % tile;
      const inG = gi < grout || gj < grout;
      const edge = Math.min(gi, gj, tile - gi, tile - gj);
      const k = j * n + i;
      let v = tones[tj * 4 + ti] + (f[k] - 0.5) * 0.12 - (edge < 10 ? (10 - edge) * 0.002 : 0);
      if (r() < 0.002) v -= 0.12;
      const o = k * 4;
      if (inG) { img.data[o] = 168; img.data[o + 1] = 150; img.data[o + 2] = 122; height[k] = 0; }
      else { img.data[o] = 226 + v * 255; img.data[o + 1] = 208 + v * 240; img.data[o + 2] = 174 + v * 210; height[k] = 0.6 + f[k] * 0.12; }
      img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const rough = cv(n, n), rx = rough.getContext('2d');
    rx.fillStyle = '#9a9a9a'; rx.fillRect(0, 0, n, n);
    rx.fillStyle = '#e8e8e8';
    for (let a = 0; a <= 4; a++) { rx.fillRect(a * tile - 3, 0, 6, n); rx.fillRect(0, a * tile - 3, n, 6); }
    M.floor = new THREE.MeshStandardMaterial({ map: tex(c), normalMap: tex(normalFrom(height, n, 3.5), false), roughnessMap: tex(rough, false), roughness: 0.78, metalness: 0 });
  }
  // teak
  {
    const w = 256, h = 1024;
    const c = cv(w, h), x = c.getContext('2d');
    const r = rng(31);
    const img = x.createImageData(w, h);
    const ph = []; for (let i = 0; i < 8; i++) ph.push(r() * 6.28);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = i / w, v = j / h;
      const warp = Math.sin(v * 9 + ph[0]) * 0.03 + Math.sin(v * 23 + ph[1]) * 0.012;
      const g = Math.sin((u + warp) * 22 + Math.sin(v * 3 + ph[2]) * 1.4) * 0.5 + 0.5;
      const g2 = Math.sin((u + warp * 2) * 61 + ph[3]) * 0.5 + 0.5;
      const ring = Math.pow(g, 4) * 0.7 + Math.pow(g2, 6) * 0.3;
      const nn = (r() - 0.5) * 0.035;
      const o = (j * w + i) * 4;
      img.data[o] = 112 - ring * 22 + nn * 255; img.data[o + 1] = 74 - ring * 16 + nn * 200; img.data[o + 2] = 44 - ring * 10 + nn * 150; img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    M.wood = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.62, metalness: 0 });
    M.woodDark = new THREE.MeshStandardMaterial({ map: M.wood.map, color: 0x8a6e58, roughness: 0.7 });
  }
  // palm-frond weave (hasīr), a plaited strip pattern
  {
    const n = 256, c = cv(n, n), x = c.getContext('2d');
    const r = rng(41);
    x.fillStyle = '#a88a58'; x.fillRect(0, 0, n, n);
    const s = 8;
    for (let j = 0; j < n / s; j++) for (let i = 0; i < n / s; i++) {
      const horiz = (i + j) % 2 === 0;
      const t = 0.86 + r() * 0.2 + (Math.floor(j / 8) % 2 ? 0.05 : -0.03);
      x.fillStyle = `rgb(${182 * t},${152 * t},${100 * t})`;
      x.fillRect(i * s + 0.5, j * s + 0.5, s - 1, s - 1);
      x.strokeStyle = 'rgba(80,58,30,0.28)'; x.lineWidth = 0.8;
      for (let k = 2; k < s; k += 3) {
        x.beginPath();
        if (horiz) { x.moveTo(i * s, j * s + k); x.lineTo(i * s + s, j * s + k); }
        else { x.moveTo(i * s + k, j * s); x.lineTo(i * s + k, j * s + s); }
        x.stroke();
      }
    }
    // a darker band near each edge, as woven mats have
    x.fillStyle = 'rgba(70,40,24,0.35)';
    x.fillRect(0, 0, 10, n); x.fillRect(n - 10, 0, 10, n);
    M.mat = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.95 });
  }
  // cotton
  {
    const n = 128, f = fbm(n, 51, [[16, 0.3], [64, 0.3]]);
    const c = shade([236, 231, 220], f, n, 0.06, 7);
    M.cloth = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.92 });
    M.skin = new THREE.MeshStandardMaterial({ color: 0x8c5b3c, roughness: 0.7 });
    M.cap = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.9 });
  }
  // clay
  {
    const n = 128, f = fbm(n, 61);
    M.clay = new THREE.MeshStandardMaterial({ map: tex(shade([176, 104, 66], f, n, 0.12, 9)), roughness: 0.82 });
  }
  // book pages
  {
    const w = 512, h = 384, c = cv(w, h), x = c.getContext('2d');
    x.fillStyle = '#efe6d0'; x.fillRect(0, 0, w, h);
    const r = rng(71);
    x.fillStyle = 'rgba(40,36,30,0.55)';
    for (const side of [0, 1]) {
      for (let l = 0; l < 16; l++) {
        let xx = side * w / 2 + w / 2 - 34;
        const y = 40 + l * 19;
        while (xx > side * w / 2 + 34) {
          const ww = 6 + r() * 22;
          x.fillRect(xx - ww, y, ww, 3 + (r() < 0.2 ? 2 : 0));
          xx -= ww + 4 + r() * 3;
        }
      }
    }
    const g = x.createLinearGradient(w / 2 - 30, 0, w / 2 + 30, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(60,40,20,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(w / 2 - 30, 0, 60, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
    M.pages = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
    M.leather = new THREE.MeshStandardMaterial({ color: 0x5b2a22, roughness: 0.6 });
  }
  // ceiling: palm ribs laid over teak beams
  {
    const n = 512, c = cv(n, n), x = c.getContext('2d');
    const r = rng(81);
    x.fillStyle = '#a98a5c'; x.fillRect(0, 0, n, n);
    for (let i = 0; i < n; i += 5) { x.fillStyle = `rgba(${90 + r() * 40},${66 + r() * 30},${36 + r() * 20},0.5)`; x.fillRect(0, i, n, 2 + r() * 2); }
    for (let b = 0; b < 2; b++) {
      const y0 = b * n / 2 + n / 4 - 22;
      const g = x.createLinearGradient(0, y0, 0, y0 + 44);
      g.addColorStop(0, '#3b2616'); g.addColorStop(0.5, '#5a3a22'); g.addColorStop(1, '#2c1c10');
      x.fillStyle = g; x.fillRect(0, y0, n, 44);
    }
    M.ceiling = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.85, side: THREE.FrontSide });
  }
  // sand outside
  {
    const n = 256, f = fbm(n, 91);
    M.ground = new THREE.MeshStandardMaterial({ map: tex(shade([206, 180, 140], f, n, 0.12, 3), true, 60), roughness: 1 });
  }
  M.brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.85 });
  M.poche = new THREE.MeshBasicMaterial({ color: 0x1c2134 });
  M.graphite = new THREE.MeshBasicMaterial({ color: 0x4a4740, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  // walls are closed solids for the sun: every face casts, so corners cannot leak
  for (const k of ['plaster', 'plasterOut', 'poche', 'wood', 'woodDark']) M[k].shadowSide = THREE.DoubleSide;
  for (const k of Object.keys(M)) {
    const m = M[k];
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = aniso;
  }
  return M;
}
