// 植物、岩石、倒木的程序化模型。
// 樹幹與枝條是沿著彎曲路徑長出來的管子（貼樹皮貼圖），樹葉是一片片貼了葉叢圖集的卡片，
// 卡片的法線朝樹冠外側，所以整個樹冠會像一團有體積的葉子一樣受光。
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, clamp } from './util.js';
import { REGION, regionUV } from './textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const _c = new THREE.Color(), _n = V(), _t = V(), _q = new THREE.Quaternion();
const MOSS = new THREE.Color(0.62, 0.95, 0.34);

class Buf {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.s = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(p, n, u, v, c, s = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(c.r, c.g, c.b); this.s.push(s); return this.count - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}

function randUnit(r, out = V()) { const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z); return out.set(Math.cos(a) * s, z, Math.sin(a) * s); }

// 沿路徑生成管子（平行移動標架，避免扭曲）
function tube(M, pts, rad, o = {}) {
  const radial = o.radial || 8, n = pts.length, T = V(), N = V(), B = V(), pT = V(), d = V(), p = V();
  T.subVectors(pts[1], pts[0]).normalize();
  N.copy(Math.abs(T.y) < 0.95 ? UP : V(1, 0, 0)).cross(T).normalize();
  const uRep = Math.max(1, Math.round(2 * Math.PI * rad[0] / (o.texW || 1.1)));
  const base = M.count; let len = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      pT.copy(T); T.subVectors(pts[Math.min(i + 1, n - 1)], pts[i - 1]).normalize();
      _q.setFromUnitVectors(pT, T); N.applyQuaternion(_q).normalize();
      len += pts[i].distanceTo(pts[i - 1]);
    }
    B.crossVectors(T, N);
    const t = i / (n - 1);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2;
      d.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      p.copy(pts[i]).addScaledVector(d, rad[i] * (o.flare ? o.flare(t, a, pts[i]) : 1));
      M.vert(p, d, j / radial * uRep, len / (o.texH || 2.2), o.color ? o.color(p, d, t) : _c.setRGB(1, 1, 1), o.sway ? o.sway(t) : 0);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = base + i * (radial + 1) + j, b = a + radial + 1;
    M.tri(a, a + 1, b); M.tri(a + 1, b + 1, b);
  }
  // 截面（倒木、樹樁的切口）
  const cap = (i, dir, col) => {
    const ring = base + i * (radial + 1), c0 = M.count;
    _t.subVectors(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)]).normalize().multiplyScalar(dir);
    M.vert(pts[i], _t, 0.5, 0.5, col);
    for (let j = 0; j <= radial; j++) {
      const k = ring + j, a = j / radial * Math.PI * 2;
      M.vert(V(M.p[k * 3], M.p[k * 3 + 1], M.p[k * 3 + 2]), _t, 0.5 + Math.cos(a) * 0.12, 0.5 + Math.sin(a) * 0.12, col);
    }
    for (let j = 0; j < radial; j++) dir > 0 ? M.tri(c0, c0 + 1 + j, c0 + 2 + j) : M.tri(c0, c0 + 2 + j, c0 + 1 + j);
  };
  if (o.capEnd) cap(n - 1, 1, o.capEnd);
  if (o.capStart) cap(0, -1, o.capStart);
}

function limbPath(r, start, dir, len, n, bendUp, wob = 0.25) {
  const pts = [start.clone()], d = dir.clone(), p = start.clone();
  for (let i = 0; i < n; i++) { d.addScaledVector(randUnit(r, _t), wob).addScaledVector(UP, bendUp).normalize(); p.addScaledVector(d, len / n); pts.push(p.clone()); }
  return pts;
}
const taper = (n, r0, r1) => Array.from({ length: n }, (_, i) => r0 + (r1 - r0) * i / (n - 1));

// 一片卡片：c 中心，ax 寬方向，ay 高方向（貼圖往上），法線、顏色由函式決定
function card(M, c, ax, ay, w, h, R, nrm, col, s0 = 0, s1 = 0) {
  const b = M.count;
  for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const p = c.clone().addScaledVector(ax, (s - 0.5) * w).addScaledVector(ay, (t - 0.5) * h);
    const [u, v] = regionUV(R, s, t);
    M.vert(p, nrm(p), u, v, col(p), s0 + (s1 - s0) * t);
  }
  M.tri(b, b + 1, b + 2); M.tri(b, b + 2, b + 3);
}

// 把一堆葉卡做成一個「樹冠」：越靠內、越靠下越暗（假的環境光遮蔽）
function crown(M, cards, R, o = {}) {
  if (!cards.length) return null;
  const ctr = V(); for (const k of cards) ctr.add(k.c); ctr.multiplyScalar(1 / cards.length);
  if (o.center) ctr.copy(o.center);
  let ext = 0.01, lo = Infinity, hi = -Infinity;
  for (const k of cards) { ext = Math.max(ext, Math.hypot(k.c.x - ctr.x, (k.c.y - ctr.y) * 0.8, k.c.z - ctr.z) + k.w * 0.4); lo = Math.min(lo, k.c.y); hi = Math.max(hi, k.c.y); }
  const tint = o.tint || new THREE.Color(1, 1, 1);
  const nrm = o.nrm || (p => _n.set(p.x - ctr.x, (p.y - ctr.y) * 1.2, p.z - ctr.z).normalize().addScaledVector(UP, 0.4).normalize());
  for (const k of cards) {
    const jit = 0.88 + ((k.c.x * 7.3 + k.c.z * 3.1) % 1 + 1) % 1 * 0.24;
    const col = p => {
      const q = clamp(Math.hypot(p.x - ctr.x, (p.y - ctr.y) * 0.8, p.z - ctr.z) / ext, 0, 1);
      let ao = (o.aoMin ?? 0.34) + (1 - (o.aoMin ?? 0.34)) * Math.pow(q, 0.75);
      ao *= 0.68 + 0.32 * clamp((p.y - lo) / (hi - lo + 0.01), 0, 1);
      return _c.copy(tint).multiplyScalar(ao * jit * (k.k || 1));
    };
    card(M, k.c, k.ax, k.ay, k.w, k.h, R, nrm, col, o.sway ?? 0.35, o.sway ?? 0.35);
  }
  return { ctr, ext };
}
function randCard(r, c, size, out, ctr) {
  const nn = randUnit(r).multiplyScalar(0.8).add(_t.subVectors(c, ctr).normalize().multiplyScalar(0.7)).addScaledVector(UP, 0.45).normalize();
  const ax = V().crossVectors(nn, randUnit(r, V())).normalize(), ay = V().crossVectors(nn, ax);
  out.push({ c, ax, ay, w: size, h: size });
}
// 樹皮顏色：根部較暗、朝上和靠近地面的地方長苔
function barkColor(moss, ph) {
  return (p, d) => {
    const ao = 0.5 + 0.5 * smoothstep(-0.6, 1.6, p.y);
    const m = moss * Math.min(1, smoothstep(0.25, 0.85, d.y) * 0.9 + smoothstep(3.2, 0.2, p.y) * (0.45 + 0.45 * Math.sin(Math.atan2(d.z, d.x) * 2 + ph)));
    return _c.setRGB(1, 1, 1).lerp(MOSS, m).multiplyScalar(ao);
  };
}
// 垂掛的松蘿
function hangMoss(M, r, at, n) {
  for (let i = 0; i < n; i++) {
    const e = at[(r() * at.length) | 0], h = 1.2 + r() * 2.2, a = r() * Math.PI, top = e.clone().add(V((r() - 0.5) * 0.6, -0.15, (r() - 0.5) * 0.6));
    for (const off of [0, Math.PI / 2]) {
      const ax = V(Math.cos(a + off), 0, Math.sin(a + off)), c = top.clone().addScaledVector(UP, -h / 2);
      card(M, c, ax, UP, 0.75, h, REGION.moss, () => _n.set(Math.cos(a), 0.3, Math.sin(a)).normalize(), p => _c.setRGB(0.85, 0.9, 0.8).multiplyScalar(0.6 + 0.4 * smoothstep(top.y - h, top.y, p.y)), 0.9, 0.05);
    }
  }
}

/* ---------- 闊葉樹（古木、橡樹、小樹、枯樹） ---------- */
export function broadleaf(seed, o) {
  const r = mulberry32(seed), bark = new Buf(), leaf = new Buf(), ph = r() * 6.28;
  const lean = V((r() - 0.5) * (o.lean || 0.3), 0, (r() - 0.5) * (o.lean || 0.3));
  const H = o.trunkH, R0 = o.trunkR;
  const axis = y => { const k = Math.max(0, y) / H; return V(lean.x * k * k * H + Math.sin(y * 0.6 + ph) * R0 * 0.16, y, lean.z * k * k * H + Math.cos(y * 0.5 + ph) * R0 * 0.16); };
  const ys = [-1.2, -0.5, 0, 0.3, 0.7, 1.2]; for (let y = 1.9; y < H - 0.3; y += 1.0) ys.push(y); ys.push(H);
  const roots = o.roots || 5, col = barkColor(o.moss || 0.3, ph);
  tube(bark, ys.map(axis), ys.map(y => R0 * (1 - 0.42 * Math.max(0, y) / H)), {
    radial: o.radial || 12, color: col,
    flare: (t, a, p) => 1 + (o.flare || 0.5) * Math.pow(Math.max(0, 1 - (p.y + 0.7) / (o.flareH || 2.8)), 2.2) * (0.4 + 0.6 * Math.pow(Math.abs(Math.sin(a * roots / 2 + ph)), 3)),
  });
  // 地表根
  for (let i = 0; i < (o.surfRoots || 0); i++) {
    const a = i / o.surfRoots * Math.PI * 2 + ph + (r() - 0.5) * 0.5, L = R0 + 1.1 + r() * 1.3, bend = (r() - 0.5) * 0.9;
    const pts = [[R0 * 0.35, 0.75], [R0 * 0.85, 0.32], [R0 + (L - R0) * 0.4, 0.08], [R0 + (L - R0) * 0.75, -0.08], [L, -0.45]].map(([d, y], k) => {
      const aa = a + bend * k / 4 * (d / L); return V(Math.cos(aa) * d, y, Math.sin(aa) * d);
    });
    tube(bark, pts, [R0 * 0.36, R0 * 0.3, R0 * 0.2, R0 * 0.12, 0.03], { radial: 8, color: col });
  }
  // 主枝與次枝
  const ends = [], mids = [];
  for (let i = 0; i < o.limbs; i++) {
    const a = i / o.limbs * Math.PI * 2 + r() * 0.9, y = H * (o.limbFrom + r() * (1 - o.limbFrom));
    const el = o.limbUp + r() * 0.35, dir = V(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const len = o.limbLen * (0.8 + r() * 0.4), r0 = R0 * o.limbR * (1 - 0.3 * (y / H - o.limbFrom));
    const pts = limbPath(r, axis(y), dir, len, 5, o.bendUp ?? 0.05);
    tube(bark, pts, taper(6, r0, r0 * 0.22), { radial: r0 > 0.25 ? 8 : 6, color: col, texW: 0.8 });
    ends.push(pts[5]); mids.push(pts[3]);
    for (let k = 0; k < o.subs; k++) {
      const at = pts[2 + ((r() * 3) | 0)], d2 = dir.clone().add(randUnit(r, V()).multiplyScalar(0.9)).addScaledVector(UP, 0.35).normalize();
      const sp = limbPath(r, at, d2, len * (0.4 + r() * 0.25), 3, 0.06);
      tube(bark, sp, taper(4, r0 * 0.45, 0.03), { radial: 5, color: col, texW: 0.6 });
      ends.push(sp[3]); mids.push(sp[2]);
    }
  }
  if (o.leaf) {
    const top = axis(H); ends.push(top.clone().add(V(0, o.limbLen * 0.35, 0)));
    const ctr = V(); for (const e of ends) ctr.add(e); ctr.multiplyScalar(1 / ends.length);
    const cards = [];
    for (const e of ends) for (let k = 0; k < o.cards; k++) randCard(r, e.clone().add(randUnit(r, V()).multiplyScalar(o.leaf * 0.5)), o.leaf * (0.8 + r() * 0.45), cards, ctr);
    for (const e of mids) for (let k = 0; k < 2; k++) randCard(r, e.clone().add(randUnit(r, V()).multiplyScalar(o.leaf * 0.4)), o.leaf * (0.75 + r() * 0.3), cards, ctr);
    // 內層填充，讓樹冠不會透光透得太誇張
    for (let k = 0; k < (o.fill || 0); k++) {
      const e = ends[(r() * ends.length) | 0], c = ctr.clone().lerp(e, 0.45 + r() * 0.3).add(randUnit(r, V()).multiplyScalar(o.leaf * 0.3));
      const cd = []; randCard(r, c, o.leaf * (1.1 + r() * 0.4), cd, ctr); cd[0].k = 0.8; cards.push(cd[0]);
    }
    crown(leaf, cards, REGION.leaf, { tint: o.tint, sway: o.sway ?? 0.3 });
  }
  if (o.hang) hangMoss(leaf, r, mids.concat(ends), o.hang);
  return { bark: bark.geometry(), leaves: leaf.count ? leaf.geometry() : null };
}

/* ---------- 針葉樹 ---------- */
export function conifer(seed, o) {
  const r = mulberry32(seed), bark = new Buf(), leaf = new Buf(), ph = r() * 6.28, H = o.height, R0 = o.trunkR;
  const axis = y => V(Math.sin(y * 0.35 + ph) * 0.08, y, Math.cos(y * 0.3 + ph) * 0.08);
  const ys = [-1, -0.4, 0, 0.5]; for (let y = 1.4; y < H; y += 1.3) ys.push(y); ys.push(H);
  const col = barkColor(o.moss || 0.15, ph);
  tube(bark, ys.map(axis), ys.map(y => R0 * Math.pow(Math.max(0.02, 1 - Math.max(0, y) / H), 0.85) + 0.03), {
    radial: 9, color: col, flare: (t, a, p) => 1 + 0.45 * Math.pow(Math.max(0, 1 - (p.y + 0.6) / 1.8), 2) * (0.5 + 0.5 * Math.abs(Math.sin(a * 2 + ph))),
  });
  const cards = [];
  for (let y = o.base; y < H - 0.6; y += o.step * (0.85 + r() * 0.3)) {
    const f = (y - o.base) / (H - o.base), L = o.maxL * Math.pow(1 - f, 0.85) + 0.55, n = f > 0.8 ? 3 : 4 + (r() < 0.5 ? 1 : 0), a0 = r() * 6.28;
    const st = axis(y);
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * Math.PI * 2 + (r() - 0.5) * 0.5;
      const dir = V(Math.cos(a), -(0.1 + 0.3 * (1 - f)) + (r() - 0.5) * 0.12, Math.sin(a)).normalize();
      const perp = V(-Math.sin(a), 0, Math.cos(a)), pt = perp.clone().addScaledVector(UP, (r() - 0.5) * 0.5).normalize();
      const c = st.clone().addScaledVector(dir, L * 0.52);
      cards.push({ c, ax: pt, ay: dir, w: L * 0.82, h: L * 1.04 });
      const p2 = perp.clone().multiplyScalar(0.4).addScaledVector(UP, 0.92).normalize();
      cards.push({ c: c.clone().addScaledVector(UP, -0.06), ax: p2, ay: dir, w: L * 0.5, h: L * 0.9, k: 0.9 });
      if (f < 0.75) tube(bark, [st.clone().addScaledVector(dir, R0 * 0.3), st.clone().addScaledVector(dir, L * 0.6)], [0.07 * (1 - f) + 0.03, 0.02], { radial: 4, color: col, texW: 0.5 });
    }
  }
  const tp = axis(H);
  for (let i = 0; i < 3; i++) { const a = i * 1.05 + ph; cards.push({ c: tp.clone().add(V(0, -0.5, 0)), ax: V(Math.cos(a), 0, Math.sin(a)), ay: UP.clone(), w: 1.1, h: 1.9 }); }
  const ctrY = (o.base + H) / 2;
  crown(leaf, cards, REGION.sprig, {
    tint: o.tint, sway: 0.25, aoMin: 0.3, center: V(0, ctrY, 0),
    nrm: p => _n.set(p.x, 0, p.z).normalize().addScaledVector(UP, 0.55).normalize(),
  });
  return { bark: bark.geometry(), leaves: leaf.geometry() };
}

/* ---------- 地被：灌木、蕨類、草叢 ---------- */
export function bush(seed) {
  const r = mulberry32(seed), M = new Buf(), cards = [], ctr = V(0, 0.35, 0);
  for (let i = 0; i < 18; i++) {
    const c = V((r() - 0.5) * 1.5, 0.3 + r() * 0.85, (r() - 0.5) * 1.5);
    randCard(r, c, 0.95 + r() * 0.5, cards, ctr);
  }
  crown(M, cards, REGION.leaf, { center: ctr, sway: 0.35, aoMin: 0.4, tint: new THREE.Color(0.9, 1, 0.9) });
  return M.geometry();
}
export function fern(seed) {
  const r = mulberry32(seed), M = new Buf(), N = 8;
  for (let i = 0; i < N; i++) {
    const th = i / N * Math.PI * 2 + r() * 0.5, L = 0.85 + r() * 0.45, rise = 0.55 + r() * 0.3, W = L * 0.44, roll = (r() - 0.5) * 0.5;
    const out = V(Math.cos(th), 0, Math.sin(th)), side = V(-Math.sin(th), roll, Math.cos(th)).normalize().multiplyScalar(W / 2);
    const b = M.count, rows = 5;
    for (let k = 0; k < rows; k++) {
      const t = k / (rows - 1), d = L * t * 0.9, y = 0.03 + L * rise * 1.4 * (1.15 * t - t * t);
      const c = out.clone().multiplyScalar(d).setY(y), nn = UP.clone().addScaledVector(out, 0.35).normalize();
      const sh = _c.setRGB(1, 1, 1).multiplyScalar(0.5 + 0.5 * t);
      for (const s of [0, 1]) { const [u, v] = regionUV(REGION.fern, s, t); M.vert(c.clone().addScaledVector(side, s ? 1 : -1), nn, u, v, sh, t * 0.9); }
    }
    for (let k = 0; k < rows - 1; k++) { const a = b + k * 2; M.tri(a, a + 1, a + 3); M.tri(a, a + 3, a + 2); }
  }
  return M.geometry();
}
export function grassClump() {
  const M = new Buf(), h = 0.72;
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3 + 0.3, ax = V(Math.cos(a), 0, Math.sin(a));
    card(M, V(0, h / 2, 0), ax, UP, 0.95, h, REGION.grass, () => UP, p => _c.setRGB(1, 1, 1).multiplyScalar(0.55 + 0.45 * p.y / h), 0, 1);
  }
  return M.geometry();
}

/* ---------- 倒木、樹樁 ---------- */
export function log(seed) {
  const r = mulberry32(seed), M = new Buf(), ph = r() * 6;
  const pts = taper(7, -2.6, 2.6).map((x, i) => V(x, 0.28 + Math.sin(i * 0.9 + ph) * 0.05, Math.sin(i * 0.6 + ph) * 0.12));
  const wood = new THREE.Color(0.95, 0.72, 0.5);
  tube(M, pts, taper(7, 0.46, 0.36), {
    radial: 11, capStart: wood, capEnd: wood,
    color: (p, d) => _c.setRGB(1, 1, 1).lerp(MOSS, smoothstep(0.15, 0.75, d.y) * 0.95).multiplyScalar(0.55 + 0.45 * smoothstep(-0.4, 0.4, d.y)),
  });
  for (let i = 0; i < 2; i++) {
    const x = -1.4 + i * 2.2 + r() * 0.4, a = r() * 2 + 0.4, st = V(x, 0.45, 0), d = V(0.3, Math.cos(a), Math.sin(a) * (i ? 1 : -1)).normalize();
    tube(M, [st, st.clone().addScaledVector(d, 0.6 + r() * 0.5)], [0.11, 0.05], { radial: 5, capEnd: wood });
  }
  return M.geometry();
}
export function stump(seed) {
  const r = mulberry32(seed), M = new Buf(), ph = r() * 6;
  const pts = [V(0, -0.8, 0), V(0, -0.2, 0), V(0, 0.3, 0), V(0.03, 0.75, 0.02)];
  tube(M, pts, [0.58, 0.55, 0.5, 0.48], {
    radial: 12, capEnd: new THREE.Color(0.9, 0.68, 0.48), color: barkColor(0.6, ph),
    flare: (t, a, p) => 1 + 0.7 * Math.pow(Math.max(0, 1 - (p.y + 0.7) / 1.2), 2) * (0.4 + 0.6 * Math.pow(Math.abs(Math.sin(a * 2.5 + ph)), 3)),
  });
  return M.geometry();
}

/* ---------- 岩石：每個三角形依朝向做平面投影的 UV ---------- */
export function rock(seed) {
  const r = mulberry32(seed), p1 = r() * 6, p2 = r() * 6, p3 = r() * 6;
  let g = new THREE.IcosahedronGeometry(1, 2); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const f = 1 + 0.22 * Math.sin(3.1 * x + p1) * Math.sin(2.6 * y + p2) * Math.sin(2.9 * z + p3) + 0.09 * Math.sin(7.3 * x + p2) * Math.sin(6.1 * z + p1) + 0.05 * Math.sin(13 * y + p3);
    x *= f; y *= f * 0.82; z *= f;
    if (y < -0.3) y = -0.3 + (y + 0.3) * 0.25;
    P.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  const Nn = g.attributes.normal, col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const m = smoothstep(0.42, 0.85, Nn.getY(i)) * 0.9;
    _c.setRGB(1, 1, 1).lerp(MOSS, m).multiplyScalar(0.62 + 0.38 * smoothstep(-0.3, 0.5, P.getY(i)));
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g = g.toNonIndexed();
  return planarUV(g, 0.55);
}
// 依每個三角形最接近的座標軸做平面投影
export function planarUV(g, k = 0.5) {
  const P = g.attributes.position, uv = new Float32Array(P.count * 2), a = V(), b = V(), c = V(), n = V();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
    n.subVectors(b, a).cross(_t.subVectors(c, a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let j = 0; j < 3; j++) {
      const x = P.getX(i + j), y = P.getY(i + j), z = P.getZ(i + j);
      const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
      uv[(i + j) * 2] = u * k; uv[(i + j) * 2 + 1] = v * k;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/* ---------- 螢光蘑菇（傘下的菌褶比較暗） ---------- */
export function mushroom() {
  const stem = new THREE.LatheGeometry([[0.07, 0], [0.062, 0.06], [0.05, 0.16], [0.048, 0.26], [0.055, 0.3], [0, 0.31]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
  const sc = new Float32Array(stem.attributes.position.count * 3);
  for (let i = 0; i < sc.length / 3; i++) { const t = 0.62 + 0.38 * stem.attributes.position.getY(i) / 0.31; sc[i * 3] = t; sc[i * 3 + 1] = t * 0.97; sc[i * 3 + 2] = t * 0.9; }
  stem.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  const prof = [[0.0, 0.24], [0.06, 0.255], [0.15, 0.262], [0.205, 0.27], [0.215, 0.285], [0.2, 0.32], [0.16, 0.355], [0.1, 0.38], [0.04, 0.39], [0, 0.392]];
  const cap = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 16);
  const cc = new Float32Array(cap.attributes.position.count * 3), cp = cap.attributes.position;
  for (let i = 0; i < cp.count; i++) { const under = cp.getY(i) < 0.268 ? 0.3 : 1; cc[i * 3] = cc[i * 3 + 1] = cc[i * 3 + 2] = under; }
  cap.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  return { stem, cap };
}

/* ---------- 光樹：三股纏繞的發光樹幹＋金色葉冠 ---------- */
export function lightTree(seed) {
  const r = mulberry32(seed), bark = new Buf(), leaf = new Buf(), ends = [];
  for (let k = 0; k < 3; k++) {
    const pts = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12, a = t * 3.2 + k * 2.094, rr = 0.22 + t * t * 0.9; pts.push(V(Math.cos(a) * rr, t * 4.2 - 0.3, Math.sin(a) * rr)); }
    tube(bark, pts, taper(13, 0.22 - k * 0.02, 0.1), { radial: 8, texW: 0.7 });
    const tip = pts[12];
    for (let j = 0; j < 2; j++) { const d = V(tip.x, 0.9, tip.z).normalize().add(randUnit(r, V()).multiplyScalar(0.5)).normalize(); const sp = limbPath(r, tip, d, 1.4, 3, 0.05); tube(bark, sp, taper(4, 0.09, 0.03), { radial: 5, texW: 0.5 }); ends.push(sp[3], sp[2]); }
  }
  ends.push(V(0, 5.6, 0));
  const ctr = V(0, 4.8, 0), cards = [];
  for (const e of ends) for (let k = 0; k < 4; k++) randCard(r, e.clone().add(randUnit(r, V()).multiplyScalar(0.55)), 1.4 + r() * 0.5, cards, ctr);
  crown(leaf, cards, REGION.leaf, { center: ctr, sway: 0.25, aoMin: 0.55 });
  return { bark: bark.geometry(), leaves: leaf.geometry() };
}
