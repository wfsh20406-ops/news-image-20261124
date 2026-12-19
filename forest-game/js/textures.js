// 程序化貼圖：落葉地面、苔蘚、樹皮、岩石、葉叢圖集……全部在瀏覽器裡現場畫出來，
// 不需要任何外部圖檔。每張都是可以無縫平鋪的。
import * as THREE from 'three';
import { mulberry32, smoothstep } from './util.js';

export const TEX = { aniso: 4 };

// 葉叢圖集裡各區塊的位置（以畫布左上為原點、0~1）
export const REGION = {
  leaf: { x: 0, y: 0, w: 0.5, h: 0.5 },
  sprig: { x: 0.5, y: 0, w: 0.5, h: 0.5 },
  fern: { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  grass: { x: 0.5, y: 0.5, w: 0.25, h: 0.5 },
  moss: { x: 0.75, y: 0.5, w: 0.25, h: 0.5 },
};
// s：0 左 → 1 右；t：0 下 → 1 上（貼圖資料第 0 列是畫布最上面那一列）
export const regionUV = (R, s, t) => [R.x + s * R.w, R.y + (1 - t) * R.h];

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hex = s => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const rgb = (c, k = 1, a = 1) => `rgba(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0},${a})`;
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// 週期性值雜訊：在週期邊界自動接回去，畫出來的貼圖可以無縫平鋪
function pnoise(seed) {
  const r = mulberry32(seed), T = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) T[i] = r();
  const h = (x, y) => T[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) & 4095];
  return (x, y, px, py) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
// u、v 在 0~1，px、py 是第一層在兩個方向各重複幾次
function pfbm(n, u, v, px, py, oct) {
  let s = 0, a = 1, t = 0;
  for (let i = 0; i < oct; i++) { s += a * n(u * px, v * py, px, py); t += a; a *= 0.5; px *= 2; py *= 2; }
  return s / t;
}

function tex(data, w, h, srgb, repeat = true) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = TEX.aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
// 由高度圖算法線貼圖（資料列往下＝v 往上）
function normalTex(H, w, h, s) {
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = H[y * w + (x - 1 + w) % w], r = H[y * w + (x + 1) % w];
    const d = H[((y - 1 + h) % h) * w + x], u = H[((y + 1) % h) * w + x];
    let nx = (l - r) * s, ny = (d - u) * s, nz = 1; const k = 1 / Math.hypot(nx, ny, nz);
    const i = (y * w + x) * 4;
    o[i] = (nx * k * 0.5 + 0.5) * 255; o[i + 1] = (ny * k * 0.5 + 0.5) * 255; o[i + 2] = (nz * k * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  return tex(o, w, h, false);
}
// 跨越邊界的圖形在另一側也畫一次，才能無縫平鋪
function wrapDraw(S, x, y, rad, fn) {
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    const X = x + ox, Y = y + oy;
    if (X > -rad && X < S + rad && Y > -rad && Y < S + rad) fn(X, Y);
  }
}
// 葉形：葉柄在 (0,0)，葉尖在 (len,0)
function leafPath(g, len, wid) {
  g.beginPath(); g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.22, -wid * 0.95, len * 0.68, -wid * 0.78, len, 0);
  g.bezierCurveTo(len * 0.68, wid * 0.78, len * 0.22, wid * 0.95, 0, 0);
  g.closePath();
}

/* ---------- 地面：落葉＋苔蘚 ---------- */
export function groundTextures() {
  const S = 512, r = mulberry32(101), n = pnoise(5);
  const c = cv(S, S), g = c.getContext('2d'), hc = cv(S, S), hg = hc.getContext('2d');
  g.fillStyle = '#2a2017'; g.fillRect(0, 0, S, S);
  hg.fillStyle = '#161616'; hg.fillRect(0, 0, S, S);
  // 細枝
  for (let i = 0; i < 70; i++) {
    const x = r() * S, y = r() * S, a = r() * 6.283, l = 30 + r() * 70, w = 1.2 + r() * 2.2, bend = (r() - 0.5) * 20;
    wrapDraw(S, x, y, l, (X, Y) => {
      for (const [ctx, style] of [[g, '#20160d'], [hg, '#7a7a7a']]) {
        ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X, Y); ctx.quadraticCurveTo(X + Math.cos(a) * l / 2 - Math.sin(a) * bend, Y + Math.sin(a) * l / 2 + Math.cos(a) * bend, X + Math.cos(a) * l, Y + Math.sin(a) * l); ctx.stroke();
      }
    });
  }
  // 落葉
  const pal = ['#5a3d24', '#6e4b2a', '#7d5a32', '#4a3320', '#8a6638', '#5e2e1c', '#6b5a2e', '#3f3a24', '#836a44', '#4e4a2c', '#734026'].map(hex);
  const N = 1500;
  for (let i = 0; i < N; i++) {
    const x = r() * S, y = r() * S, len = 9 + r() * 17, wid = len * (0.26 + r() * 0.2), rot = r() * 6.283;
    const col = pal[(r() * pal.length) | 0], k = 0.6 + r() * 0.55, hv = (50 + 170 * (i / N) + r() * 30) | 0;
    wrapDraw(S, x, y, len, (X, Y) => {
      g.save(); g.translate(X, Y); g.rotate(rot); g.translate(-len / 2, 0);
      leafPath(g, len, wid); g.fillStyle = rgb(col, k); g.fill();
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.22, wid * 0.95, len * 0.68, wid * 0.78, len, 0); g.closePath();
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fill();
      g.strokeStyle = rgb(col, k * 0.55, 0.8); g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(len, 0); g.stroke();
      g.restore();
      hg.save(); hg.translate(X, Y); hg.rotate(rot); hg.translate(-len / 2, 0);
      leafPath(hg, len, wid); hg.fillStyle = `rgb(${hv},${hv},${hv})`; hg.fill();
      hg.restore();
    });
  }
  // 小石子
  for (let i = 0; i < 40; i++) {
    const x = r() * S, y = r() * S, rr = 2 + r() * 4, k = 0.7 + r() * 0.5;
    wrapDraw(S, x, y, rr, (X, Y) => {
      g.fillStyle = rgb([98, 94, 86], k); g.beginPath(); g.ellipse(X, Y, rr, rr * 0.75, r() * 3, 0, 6.283); g.fill();
      hg.fillStyle = '#f0f0f0'; hg.beginPath(); hg.ellipse(X, Y, rr, rr * 0.75, 0, 0, 6.283); hg.fill();
    });
  }
  const d = g.getImageData(0, 0, S, S).data, hd = hg.getImageData(0, 0, S, S).data;
  const out = new Uint8Array(S * S * 4), H = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, u = x / S, v = y / S;
    const m = 0.8 + 0.4 * pfbm(n, u, v, 5, 5, 3);
    out[i * 4] = Math.min(255, d[i * 4] * m); out[i * 4 + 1] = Math.min(255, d[i * 4 + 1] * m); out[i * 4 + 2] = Math.min(255, d[i * 4 + 2] * m); out[i * 4 + 3] = 255;
    H[i] = hd[i * 4] / 255 + pfbm(n, u, v, 64, 64, 1) * 0.05;
  }
  // 苔蘚
  const M = 512, mo = new Uint8Array(M * M * 4), n2 = pnoise(9);
  const c0 = hex('#141f0c'), c1 = hex('#365220'), c2 = hex('#7a9440'), rr = mulberry32(3);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    const u = x / M, v = y / M;
    const a = pfbm(n2, u, v, 6, 6, 4), b = pfbm(n2, u + 0.31, v + 0.77, 48, 48, 2);
    const cl = smoothstep(0.28, 0.72, a);
    let col = mixc(c0, c1, cl * 0.8 + b * 0.25);
    col = mixc(col, c2, Math.pow(b, 3) * cl * 1.2);
    if (rr() > 0.985) col = mixc(col, c2, 0.6);
    const i = (y * M + x) * 4;
    mo[i] = col[0]; mo[i + 1] = col[1]; mo[i + 2] = col[2]; mo[i + 3] = 255;
  }
  return { litter: tex(out, S, S, true), normal: normalTex(H, S, S, 3.2), moss: tex(mo, M, M, true) };
}

/* ---------- 樹皮 ---------- */
export function barkTextures() {
  const W = 256, Hh = 512, n = pnoise(21);
  const out = new Uint8Array(W * Hh * 4), H = new Float32Array(W * Hh);
  const dark = hex('#16100b'), lite = hex('#6f604d'), lich = hex('#7d8a6c');
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / Hh;
    const a = pfbm(n, u, v, 7, 3, 5);
    const ridge = 1 - Math.abs(a * 2 - 1);
    const fine = pfbm(n, u + 0.5, v + 0.2, 28, 56, 2);
    const h = Math.pow(ridge, 1.6) * 0.8 + fine * 0.2;
    let col = mixc(dark, lite, smoothstep(0.12, 0.62, h));
    const k = 0.82 + 0.36 * fine;
    col = [col[0] * k, col[1] * k, col[2] * k];
    const l = pfbm(n, u + 0.13, v + 0.71, 10, 20, 3);
    col = mixc(col, lich, smoothstep(0.66, 0.76, l) * 0.55 * smoothstep(0.3, 0.6, h));
    const i = y * W + x;
    out[i * 4] = col[0]; out[i * 4 + 1] = col[1]; out[i * 4 + 2] = col[2]; out[i * 4 + 3] = 255;
    H[i] = h;
  }
  return { map: tex(out, W, Hh, true), normal: normalTex(H, W, Hh, 6) };
}

/* ---------- 岩石 ---------- */
export function rockTextures() {
  const S = 256, n = pnoise(33);
  const out = new Uint8Array(S * S * 4), H = new Float32Array(S * S);
  const c0 = hex('#55544f'), c1 = hex('#8e8b82'), c2 = hex('#6d6a5f');
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const a = pfbm(n, u, v, 4, 4, 6), f = pfbm(n, u + 0.4, v + 0.1, 40, 40, 2);
    const cr = pfbm(n, u + 0.7, v + 0.3, 5, 5, 3), crack = smoothstep(0.03, 0.0, Math.abs(cr - 0.5));
    let col = mixc(c0, c1, smoothstep(0.3, 0.75, a));
    col = mixc(col, c2, smoothstep(0.55, 0.8, f) * 0.5);
    const k = (0.86 + 0.28 * f) * (1 - crack * 0.55);
    const i = y * S + x;
    out[i * 4] = col[0] * k; out[i * 4 + 1] = col[1] * k; out[i * 4 + 2] = col[2] * k; out[i * 4 + 3] = 255;
    H[i] = a * 0.6 + f * 0.4 - crack * 0.25;
  }
  return { map: tex(out, S, S, true), normal: normalTex(H, S, S, 4) };
}

/* ---------- 布料織紋（角色衣物用的法線） ---------- */
export function fabricNormal() {
  const S = 128, H = new Float32Array(S * S), n = pnoise(44);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const wx = Math.sin(x / S * Math.PI * 2 * 32), wy = Math.sin(y / S * Math.PI * 2 * 32);
    H[y * S + x] = (wx > 0 ? wy : -wy) * 0.25 + pfbm(n, x / S, y / S, 16, 16, 2) * 0.5;
  }
  return normalTex(H, S, S, 2.2);
}

/* ---------- 葉叢圖集：闊葉叢、針葉枝、蕨葉、草、垂掛的松蘿 ---------- */
export function foliageAtlas() {
  const S = 1024, r = mulberry32(7);
  const c = cv(S, S), g = c.getContext('2d');
  const clip = (R, fn) => { g.save(); g.beginPath(); g.rect(R.x * S, R.y * S, R.w * S, R.h * S); g.clip(); fn(R.x * S, R.y * S, R.w * S, R.h * S); g.restore(); };

  // 闊葉叢
  clip(REGION.leaf, (ox, oy, W) => {
    const cx = ox + W / 2, cy = oy + W / 2, R = W * 0.4;
    g.strokeStyle = '#3a2a1c'; g.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = r() * 6.283, l = R * (0.5 + r() * 0.35);
      g.lineWidth = 3 + r() * 3; g.beginPath(); g.moveTo(cx, cy);
      g.quadraticCurveTo(cx + Math.cos(a + 0.4) * l * 0.5, cy + Math.sin(a + 0.4) * l * 0.5, cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke();
    }
    const pal = ['#22421d', '#2c5125', '#386330', '#477535', '#57853b', '#689544', '#78a34c'].map(hex);
    const L = [];
    for (let i = 0; i < 175; i++) L.push({ a: r() * 6.283, d: R * Math.sqrt(r()) * 0.92 });
    L.sort((p, q) => q.d - p.d);
    for (const { a, d } of L) {
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.92;
      const len = 36 + r() * 28, wid = len * (0.36 + r() * 0.12), rot = a + (r() - 0.5) * 1.3;
      let k = 0.72 + r() * 0.45; k *= 1 - 0.28 * Math.max(0, (y - cy) / R);
      const col = pal[(r() * pal.length) | 0];
      g.save(); g.translate(x, y); g.rotate(rot);
      const gr = g.createLinearGradient(0, 0, len, 0);
      gr.addColorStop(0, rgb(col, k * 0.62)); gr.addColorStop(0.45, rgb(col, k * 1.05)); gr.addColorStop(1, rgb(col, k * 0.88));
      leafPath(g, len, wid); g.fillStyle = gr; g.fill();
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.22, wid * 0.95, len * 0.68, wid * 0.78, len, 0); g.closePath();
      g.fillStyle = 'rgba(0,10,0,0.16)'; g.fill();
      g.strokeStyle = 'rgba(230,255,190,0.2)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(2, 0); g.lineTo(len * 0.92, 0); g.stroke();
      g.restore();
    }
  });

  // 針葉枝（貼圖往上＝枝條末端）
  clip(REGION.sprig, (ox, oy, W, Hh) => {
    const pal = ['#132a1f', '#1b3528', '#234233', '#2d4f3c', '#386048', '#466f55'].map(hex);
    const x0 = ox + W / 2, y0 = oy + Hh - 6, x1 = ox + W / 2 + 12, y1 = oy + 14;
    const P = t => [x0 + (x1 - x0) * t + Math.sin(t * 3) * 8, y0 + (y1 - y0) * t];
    const needles = (ax, ay, dx, dy, len, n, scale) => {
      const l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
      for (let i = 0; i < n; i++) {
        const s = i / n, px = ax + dx * s, py = ay + dy * s, nl = (12 + r() * 9) * scale * (1 - s * 0.45);
        for (const side of [-1, 1]) {
          const ang = side * (0.75 + r() * 0.35), ca = Math.cos(ang), sa = Math.sin(ang);
          const vx = ux * ca - uy * sa, vy = ux * sa + uy * ca;
          g.strokeStyle = rgb(pal[(r() * pal.length) | 0], 0.75 + r() * 0.5); g.lineWidth = 2.4 + r() * 1.2;
          g.beginPath(); g.moveTo(px, py); g.lineTo(px + vx * nl, py + vy * nl); g.stroke();
        }
      }
    };
    g.lineCap = 'round';
    for (let t = 0.04; t < 0.94; t += 0.075) {
      const [bx, by] = P(t);
      for (const side of [-1, 1]) {
        const bl = W * 0.42 * (1 - t * 0.72) * (0.8 + r() * 0.3), ang = 0.85 + r() * 0.25;
        const dx = side * Math.sin(ang) * bl, dy = -Math.cos(ang) * bl;
        g.strokeStyle = '#2b2116'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + dx, by + dy); g.stroke();
        needles(bx, by, dx, dy, bl, Math.round(bl / 6), 1);
      }
    }
    g.strokeStyle = '#33261a'; g.lineWidth = 5; g.beginPath(); g.moveTo(x0, y0);
    for (let t = 0; t <= 1; t += 0.1) { const [x, y] = P(t); g.lineTo(x, y); } g.stroke();
    needles(x0, y0, x1 - x0, y1 - y0, Hh, 70, 0.9);
  });

  // 蕨葉（貼圖往上＝葉尖）
  clip(REGION.fern, (ox, oy, W, Hh) => {
    const pal = ['#2a5426', '#336230', '#3f7034', '#4d7f3a', '#5b8e42'].map(hex);
    const x0 = ox + W / 2, y0 = oy + Hh - 4, y1 = oy + 10;
    const P = t => [x0 + Math.sin(t * 2.2) * 10, y0 + (y1 - y0) * t];
    const N = 26;
    for (let i = 0; i < N; i++) {
      const t = i / N, [px, py] = P(t);
      const L = W * 0.45 * Math.pow(Math.sin(Math.PI * (0.1 + 0.9 * t)), 0.7) * (1 - 0.3 * t);
      for (const side of [-1, 1]) {
        const ang = 1.0 + t * 0.25, ux = side * Math.sin(ang), uy = -Math.cos(ang);
        const col = pal[(r() * pal.length) | 0], k = 0.8 + r() * 0.35;
        g.fillStyle = rgb(col, k);
        const n = 9;
        for (let j = 0; j < n; j++) {
          const s = j / n, qx = px + ux * L * s, qy = py + uy * L * s, rr = Math.max(2, L * 0.085 * (1 - s * 0.7));
          g.beginPath(); g.ellipse(qx + uy * side * 0.3, qy, rr * 1.25, rr, Math.atan2(uy, ux) + 0.6 * side, 0, 6.283); g.fill();
        }
        g.strokeStyle = rgb(col, k * 0.55); g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, py); g.lineTo(px + ux * L * 0.95, py + uy * L * 0.95); g.stroke();
      }
    }
    g.strokeStyle = '#3c4a22'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0);
    for (let t = 0; t <= 1; t += 0.05) { const [x, y] = P(t); g.lineTo(x, y); } g.stroke();
  });

  // 草叢
  clip(REGION.grass, (ox, oy, W, Hh) => {
    const lo = hex('#1f3a1b'), hi = hex('#86a64e'), dry = hex('#a39a5a');
    for (let i = 0; i < 80; i++) {
      const bx = ox + 16 + r() * (W - 32), base = oy + Hh - 2, h = Hh * (0.4 + r() * 0.55);
      const lean = (r() - 0.5) * W * 0.35 + (bx - ox - W / 2) * 0.5, w = 4 + r() * 5;
      const top = r() < 0.12 ? dry : mixc(hi, lo, r() * 0.35), k = 0.8 + r() * 0.35;
      const gr = g.createLinearGradient(0, base, 0, base - h);
      gr.addColorStop(0, rgb(lo, 0.7)); gr.addColorStop(1, rgb(top, k));
      g.fillStyle = gr; g.beginPath(); g.moveTo(bx - w / 2, base);
      g.quadraticCurveTo(bx - w / 4 + lean * 0.35, base - h * 0.6, bx + lean, base - h);
      g.quadraticCurveTo(bx + w / 4 + lean * 0.35, base - h * 0.6, bx + w / 2, base); g.fill();
    }
  });

  // 垂掛的松蘿（貼圖往上＝掛點）
  clip(REGION.moss, (ox, oy, W, Hh) => {
    const pal = ['#6c7a58', '#58684a', '#8a9670', '#4d5c40'].map(hex);
    g.lineCap = 'round';
    for (let i = 0; i < 30; i++) {
      const x0 = ox + 14 + r() * (W - 28), len = Hh * (0.35 + r() * 0.6), ph = r() * 6, col = pal[(r() * pal.length) | 0];
      g.strokeStyle = rgb(col, 0.85); g.lineWidth = 2;
      g.beginPath(); g.moveTo(x0, oy + 3);
      for (let y = 0; y < len; y += 6) g.lineTo(x0 + Math.sin(y * 0.045 + ph) * 7, oy + 3 + y);
      g.stroke();
      for (let y = 4; y < len; y += 4) {
        const x = x0 + Math.sin(y * 0.045 + ph) * 7, tl = (6 + r() * 8) * (1 - y / len * 0.5), a = (r() - 0.5) * 1.6;
        g.strokeStyle = rgb(col, 0.7 + r() * 0.5); g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(x, oy + 3 + y); g.lineTo(x + Math.sin(a) * tl, oy + 3 + y + Math.cos(a) * tl); g.stroke();
      }
    }
  });

  // 透明處填入該區塊的平均色，縮小取樣時葉緣才不會出現黑邊
  const d = g.getImageData(0, 0, S, S).data, out = new Uint8Array(S * S * 4);
  for (const R of Object.values(REGION)) {
    const x0 = R.x * S, y0 = R.y * S, x1 = x0 + R.w * S, y1 = y0 + R.h * S;
    let sr = 0, sg = 0, sb = 0, sn = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * S + x) * 4; if (d[i + 3] > 128) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; sn++; } }
    sn = Math.max(sn, 1);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * S + x) * 4, a = d[i + 3];
      if (a < 8) { out[i] = sr / sn; out[i + 1] = sg / sn; out[i + 2] = sb / sn; out[i + 3] = 0; }
      else { out[i] = d[i]; out[i + 1] = d[i + 1]; out[i + 2] = d[i + 2]; out[i + 3] = a; }
    }
  }
  const t = tex(out, S, S, true, false);
  return t;
}
