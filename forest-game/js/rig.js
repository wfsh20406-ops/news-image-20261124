// 程式骨架：先用骨頭搭出角色，再把零件綁到骨頭上。
// 同一種材質的零件會合併成一個蒙皮網格，所以關節可以平滑彎曲，繪製次數也少。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
// 零件的擺放：位置、旋轉（XYZ）、縮放
export function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

// 繞 y 軸旋轉的輪廓：[[半徑, 高度], ...]
export function lathe(profile, seg = 16) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

// 沿曲線、半徑漸變的管子（尾端半徑 0 就是尖的）
export function taper(pts, radii, radial = 8, segs = 0) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const n = segs || Math.max(4, (pts.length - 1) * 5);
  const fr = curve.computeFrenetFrames(n, false);
  const pos = [], nor = [], uv = [], idx = [];
  const rAt = t => { const f = t * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)); return radii[i] + (radii[i + 1] - radii[i]) * (f - i); };
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = curve.getPointAt(t), r = rAt(t), N = fr.normals[i], B = fr.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const nx = c * N.x + s * B.x, ny = c * N.y + s * B.y, nz = c * N.z + s * B.z;
      pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r); nor.push(nx, ny, nz); uv.push(j / radial, t * 2);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  // 起點封口
  const c0 = pos.length / 3, p0 = curve.getPointAt(0), t0 = fr.tangents[0];
  pos.push(p0.x, p0.y, p0.z); nor.push(-t0.x, -t0.y, -t0.z); uv.push(0.5, 0);
  for (let j = 0; j < radial; j++) idx.push(c0, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// 鏈狀骨頭的權重（披風、圍巾、尾巴）：沿 -y 每 step 一節
export const chainW = (names, step) => p => {
  const f = Math.max(0, -p.y / step), i = Math.floor(f), fr = f - i;
  if (i >= names.length - 1) return [[names[names.length - 1], 1]];
  return [[names[i], 1 - fr], [names[i + 1], fr]];
};

export class Rig {
  constructor() { this.root = new THREE.Group(); this.bones = []; this.b = {}; this.parts = []; }
  bone(name, parent, x = 0, y = 0, z = 0) {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z);
    (parent ? this.b[parent] : this.root).add(b);
    b.userData.rest = b.position.clone();
    this.bones.push(b); this.b[name] = b;
    return b;
  }
  // geo：零件幾何；t：在骨頭座標系裡的擺放；w(p)：回傳 [[骨頭名, 權重], ...]，用來讓零件跨關節平滑彎曲
  // model：幾何直接以角色座標給定（w 收到的也是角色座標）
  add(geo, mat, bone, t = null, w = null, model = false) { this.parts.push({ geo, mat, bone, t, w, model }); return this; }

  build({ cull = 1.5 } = {}) {
    this.root.updateMatrixWorld(true);
    const index = new Map(this.bones.map((b, i) => [b.name, i]));
    const skeleton = new THREE.Skeleton(this.bones);
    const by = new Map(), p = new THREE.Vector3();
    for (const P of this.parts) {
      const g = P.geo.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      g.morphAttributes = {};
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.index) { const n = g.attributes.position.count, ia = []; for (let i = 0; i < n; i++) ia.push(i); g.setIndex(ia); }
      if (P.t) g.applyMatrix4(P.t);
      const pos = g.attributes.position, n = pos.count;
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), bi = index.get(P.bone);
      for (let i = 0; i < n; i++) {
        if (!P.w) { si[i * 4] = bi; sw[i * 4] = 1; continue; }
        const ws = P.w(p.fromBufferAttribute(pos, i));
        let tot = 0;
        for (let j = 0; j < Math.min(4, ws.length); j++) { si[i * 4 + j] = index.get(ws[j][0]); sw[i * 4 + j] = ws[j][1]; tot += ws[j][1]; }
        if (tot > 0) for (let j = 0; j < 4; j++) sw[i * 4 + j] /= tot; else { si[i * 4] = bi; sw[i * 4] = 1; }
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      if (!P.model) g.applyMatrix4(this.b[P.bone].matrixWorld);
      if (!by.has(P.mat)) by.set(P.mat, []);
      by.get(P.mat).push(g);
    }
    this.meshes = [];
    for (const [mat, gs] of by) {
      const geo = mergeGeometries(gs); gs.forEach(g => g.dispose());
      const m = new THREE.SkinnedMesh(geo, mat);
      m.bind(skeleton, new THREE.Matrix4());
      m.castShadow = !mat.userData.noShadow;
      geo.computeBoundingSphere();
      m.boundingSphere = geo.boundingSphere.clone(); m.boundingSphere.radius *= cull;
      this.root.add(m); this.meshes.push(m);
    }
    this.skeleton = skeleton;
    this.parts = null;
    return this;
  }

  // 回到靜止姿勢
  rest() { for (const b of this.bones) { b.position.copy(b.userData.rest); b.rotation.set(0, 0, 0); b.scale.set(1, 1, 1); } }
}

// 骨頭姿勢：每根骨頭一組旋轉（x, y, z），外加身體位移；可以互相混合
export class Pose {
  constructor(names) { this.names = names; this.r = {}; for (const n of names) this.r[n] = new THREE.Vector3(); this.off = new THREE.Vector3(); }
  clear() { for (const n of this.names) this.r[n].set(0, 0, 0); this.off.set(0, 0, 0); return this; }
  copy(o) { for (const n of this.names) this.r[n].copy(o.r[n]); this.off.copy(o.off); return this; }
  lerp(o, k) { if (k <= 0) return this; for (const n of this.names) this.r[n].lerp(o.r[n], k); this.off.lerp(o.off, k); return this; }
  // 用關鍵姿勢覆寫部分骨頭：K = { 骨頭: [x, y, z], off: [x, y, z] }
  key(K, k = 1) {
    if (k <= 0) return this;
    for (const n in K) {
      const v = K[n], d = n === 'off' ? this.off : this.r[n];
      if (!d) continue;
      d.x += ((v[0] ?? d.x) - d.x) * k; d.y += ((v[1] ?? d.y) - d.y) * k; d.z += ((v[2] ?? d.z) - d.z) * k;
    }
    return this;
  }
}

// 兩個關鍵姿勢之間插值，寫進 pose
export function keyBlend(pose, A, B, u, k = 1) {
  if (k <= 0) return;
  const tmp = {};
  const names = new Set([...Object.keys(A), ...Object.keys(B)]);
  for (const n of names) {
    const a = A[n], b = B[n];
    if (!a) { tmp[n] = b; continue; }
    if (!b) { tmp[n] = a; continue; }
    tmp[n] = [lerpN(a[0], b[0], u), lerpN(a[1], b[1], u), lerpN(a[2], b[2], u)];
  }
  pose.key(tmp, k);
}
const lerpN = (a, b, u) => a === undefined ? b : b === undefined ? a : a + (b - a) * u;

// 阻尼彈簧（給披風、提燈、耳朵這類跟著動的部位）
export function spring(s, target, k, c, dt) {
  const n = Math.max(1, Math.ceil(dt / (1 / 90))), h = dt / n;
  for (let i = 0; i < n; i++) { const a = k * (target - s.x) - c * s.v; s.v += a * h; s.x += s.v * h; }
  return s.x;
}
