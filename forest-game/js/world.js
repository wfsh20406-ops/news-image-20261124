// 世界：以「區塊」為單位隨機生成。地形高度來自整個世界共用的連續雜訊，
// 所以任何時候新生成的區塊，邊界都會和旁邊既有的區塊完美接合。
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoise, fbm, hash2, mulberry32, smoothstep, lerp, rand, pick } from './util.js';
import { timeU, glowSprite, fireflyMaterial, fireflyGeometry } from './fx.js';

export const CHUNK = 48;
const SEG = 32;
export const WATER = -0.7;
export const MOON_DIR = new THREE.Vector3(-0.42, 1, -0.3).normalize();
export const chunkOf = v => Math.floor((v + CHUNK / 2) / CHUNK);
export const keyOf = (cx, cz) => cx + ',' + cz;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const BIOMES = {
  heart: { label: '光之心', color: '#6f6436' },
  woods: { label: '幽暗林地', color: '#2f4d33', suffix: ['林地', '密林', '樹海'] },
  glade: { label: '螢蕈谷地', color: '#23535c', suffix: ['蕈谷', '菇原', '光苔谷'] },
  swamp: { label: '迷霧沼澤', color: '#3a4630', suffix: ['沼澤', '泥沼', '濕地'] },
  ruins: { label: '古代遺跡', color: '#54524a', suffix: ['遺跡', '古壘', '石庭'] },
};
const PREFIX = ['低語', '蒼苔', '月影', '腐根', '螢火', '霧隱', '古藤', '靜默', '星露', '幽藍', '灰燼', '夜鶯', '沉眠', '荊棘', '銀霜', '迴音', '鴉羽', '深根'];

// 各生態域裡要擺放的東西數量
const PLAN = {
  heart: { pine: 8, oak: 20, dead: 0, rock: 8, bush: 16, grass: 1300, mush: 22, big: 0, pillar: 0, block: 0, crystal: 2, swarm: 2, shaft: 3, enemies: 3 },
  woods: { pine: 38, oak: 16, dead: 2, rock: 7, bush: 22, grass: 1100, mush: 14, big: 0, pillar: 0, block: 0, crystal: 1, swarm: 2, shaft: 3, enemies: 4 },
  glade: { pine: 6, oak: 12, dead: 0, rock: 5, bush: 12, grass: 1400, mush: 70, big: 12, pillar: 0, block: 0, crystal: 3, swarm: 3, shaft: 2, enemies: 4 },
  swamp: { pine: 8, oak: 3, dead: 16, rock: 4, bush: 10, grass: 1000, mush: 14, big: 2, pillar: 0, block: 3, crystal: 1, swarm: 5, shaft: 2, enemies: 5 },
  ruins: { pine: 10, oak: 14, dead: 3, rock: 10, bush: 12, grass: 1000, mush: 10, big: 0, pillar: 12, block: 16, crystal: 3, swarm: 1, shaft: 3, enemies: 5 },
};

/* ---------- 共用幾何與材質（只建立一次） ---------- */

function prep(g) { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return mergeVertices(g); }
function hashv(x, y, z, k) { const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 4.581) * 43758.5453; return n - Math.floor(n) - 0.5; }
function jitter(g, amt, f = 1) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x + hashv(x * f, y * f, z * f, 1) * amt, y + hashv(x * f, y * f, z * f, 2) * amt, z + hashv(x * f, y * f, z * f, 3) * amt);
  }
}
function paint(g, c0, c1, k = 1) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3), A = new THREE.Color(c0), B = new THREE.Color(c1), c = new THREE.Color();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)); }
  for (let i = 0; i < p.count; i++) {
    const t = Math.pow((p.getY(i) - lo) / Math.max(hi - lo, 1e-4), k);
    c.copy(A).lerp(B, t); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function part(g, c0, c1, { jit = 0, f = 1, k = 1, tx = 0, ty = 0, tz = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  g = prep(g);
  g.scale(sx, sy, sz); g.rotateX(rx); g.rotateZ(rz); g.translate(tx, ty, tz);
  if (jit) jitter(g, jit, f);
  g.computeVertexNormals();
  return paint(g, c0, c1, k);
}

// 被擋住時淡出：片段離「相機→主角」線段太近就用抖動丟棄
export const focusU = { value: new THREE.Vector3() };
function occlusionFade(m) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uFocus = focusU;
    s.vertexShader = 'varying vec3 vFW;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 fw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        fw = instanceMatrix * fw;
      #endif
      vFW = (modelMatrix * fw).xyz;`);
    s.fragmentShader = 'uniform vec3 uFocus; varying vec3 vFW;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      {
        vec3 ab = uFocus - cameraPosition;
        float t = clamp(dot(vFW - cameraPosition, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
        float d = length(vFW - (cameraPosition + ab * t));
        float fade = (1.0 - smoothstep(1.2, 2.7, d)) * (1.0 - smoothstep(0.8, 0.94, t)) * 0.78;
        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (fade > ign) discard;
      }`);
  };
}

// 給水面反射用的夜空環境貼圖（畫在 canvas 上，不需要外部圖檔）
function nightEnv() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#0a1830'); gr.addColorStop(0.45, '#1d3640'); gr.addColorStop(0.5, '#16262a'); gr.addColorStop(1, '#050807');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(220,230,255,${Math.random() * 0.6})`; g.fillRect(Math.random() * 256, Math.random() * 56, 1, 1); }
  // 樹梢剪影
  g.fillStyle = '#040706';
  for (let x = 0; x < 256; x += 3) { const h = 10 + Math.abs(Math.sin(x * 0.21) * 9 + Math.sin(x * 0.057) * 12); g.fillRect(x, 64 - h, 3, h); }
  const m = g.createRadialGradient(100, 22, 0, 100, 22, 22); m.addColorStop(0, 'rgba(235,240,255,1)'); m.addColorStop(0.15, 'rgba(200,215,255,.8)'); m.addColorStop(1, 'rgba(120,150,220,0)');
  g.fillStyle = m; g.fillRect(70, 0, 60, 50);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let A = null;
export function assets() {
  if (A) return A;
  const geo = {}, mat = {};
  // 針葉樹
  {
    const parts = [part(new THREE.CylinderGeometry(0.16, 0.36, 3.6, 7, 3), '#21170f', '#43301f', { ty: 1.8, jit: 0.06 })];
    for (let i = 0; i < 5; i++) {
      const r = 2.4 - i * 0.4, h = 2.1 - i * 0.12;
      parts.push(part(new THREE.ConeGeometry(r, h, 10, 3), '#10251c', '#355840', { ty: 2.1 + i * 1.05 + h / 2, jit: 0.28, f: 1.3, k: 0.8 }));
    }
    geo.pine = mergeGeometries(parts);
  }
  // 闊葉老樹
  {
    const parts = [
      part(new THREE.CylinderGeometry(0.36, 0.66, 3.3, 9, 4), '#1d140d', '#3a2b1f', { ty: 1.65, jit: 0.1 }),
      part(new THREE.CylinderGeometry(0.1, 0.22, 2.0, 6, 2), '#2a1e14', '#3a2b1f', { rz: 0.8, tx: -0.72, ty: 3.4 }),
      part(new THREE.CylinderGeometry(0.1, 0.2, 1.8, 6, 2), '#2a1e14', '#3a2b1f', { rz: -0.75, tx: 0.61, ty: 3.3 }),
    ];
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7;
      parts.push(part(new THREE.CylinderGeometry(0.05, 0.22, 1.3, 5, 1), '#1b130c', '#2c2016', { rz: -1.9, tx: 0.75, ty: 0.25 }).rotateY(a));
    }
    const blobs = [[0, 4.8, 0, 2.0], [1.4, 4.1, 0.4, 1.5], [-1.3, 4.2, -0.5, 1.6], [0.3, 4.0, -1.4, 1.4], [-0.4, 5.6, 0.6, 1.4], [0.8, 3.9, 1.3, 1.3], [-1.0, 3.8, 1.0, 1.1]];
    for (const [x, y, z, r] of blobs) parts.push(part(new THREE.IcosahedronGeometry(r, 2), '#12261a', '#3c6238', { tx: x, ty: y, tz: z, jit: r * 0.28, f: 0.9, k: 0.7 }));
    geo.oak = mergeGeometries(parts);
  }
  // 枯樹
  {
    const parts = [part(new THREE.CylinderGeometry(0.16, 0.38, 4.8, 7, 5), '#1c1916', '#4a443c', { ty: 2.4, jit: 0.12 })];
    const br = [[0.9, 3.4, 0.9], [-0.8, 2.6, 0.7], [0.6, 4.3, -0.6], [-0.5, 3.9, 0.5]];
    br.forEach(([rz, y, l], i) => { const len = 1.6 * l + 0.6; parts.push(part(new THREE.CylinderGeometry(0.04, 0.12, len, 5, 2), '#2a2622', '#4a443c', { rz, tx: -Math.sin(rz) * len / 2, ty: y, jit: 0.05 }).rotateY(i * 1.3)); });
    geo.dead = mergeGeometries(parts);
  }
  // 岩石（頂部長苔）
  {
    let g = prep(new THREE.IcosahedronGeometry(1, 2)); jitter(g, 0.38, 1.1); g.computeVertexNormals();
    const n = g.attributes.normal, a = new Float32Array(n.count * 3), s = new THREE.Color('#3c403b'), m = new THREE.Color('#2c4a28'), c = new THREE.Color();
    for (let i = 0; i < n.count; i++) { c.copy(s).lerp(m, smoothstep(0.35, 0.8, n.getY(i))); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    geo.rock = g;
  }
  geo.bush = mergeGeometries([[0, 0.5, 0, 0.75], [0.6, 0.4, 0.2, 0.55], [-0.5, 0.35, 0.3, 0.5], [0.1, 0.4, -0.55, 0.55]]
    .map(([x, y, z, r]) => part(new THREE.IcosahedronGeometry(r, 1), '#0b190e', '#2c4b2b', { tx: x, ty: y, tz: z, jit: 0.15, f: 2 })));
  // 草叢：每叢 5 片葉
  {
    const pos = [], col = [], nor = [], b = new THREE.Color('#13261a'), t = new THREE.Color('#6b9a48');
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257 + (i % 2) * 0.4, r = i % 2 ? 0.14 : 0.06, w = 0.065, h = 0.5 + (i * 37 % 5) * 0.09;
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r, dx = Math.cos(a + 1.57) * w, dz = Math.sin(a + 1.57) * w;
      pos.push(cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx + Math.cos(a) * 0.2, h, cz + Math.sin(a) * 0.2);
      col.push(b.r, b.g, b.b, b.r, b.g, b.b, t.r, t.g, t.b);
      nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.grass = g;
  }
  // 蘑菇（小的和巨大的共用，用實例縮放）
  geo.stem = part(new THREE.CylinderGeometry(0.045, 0.07, 0.32, 7, 2), '#8d8574', '#d8d0bc', { ty: 0.16, jit: 0.01 });
  {
    let g = new THREE.SphereGeometry(0.19, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
    g = part(g, '#ffffff', '#ffffff', { sy: 0.62, ty: 0.29 });
    geo.cap = g;
  }
  // 石柱與石塊
  geo.pillar = mergeGeometries([
    part(new THREE.BoxGeometry(1.7, 0.5, 1.7, 2, 1, 2), '#3a3d38', '#5a5d55', { ty: 0.25, jit: 0.05 }),
    part(new THREE.CylinderGeometry(0.62, 0.7, 4.2, 10, 4), '#4a4d47', '#3f5a39', { ty: 2.6, jit: 0.07, k: 2.5 }),
    part(new THREE.BoxGeometry(1.6, 0.4, 1.6, 2, 1, 2), '#4c4f48', '#3e5838', { ty: 4.9, jit: 0.06 }),
  ]);
  geo.block = part(new THREE.BoxGeometry(1.6, 1.0, 1.2, 3, 2, 2), '#3d403a', '#4f6146', { ty: 0.45, jit: 0.08, k: 1.5 });
  // 螢光水晶簇
  {
    const parts = [];
    [[0, 0, 0, 1.3, 0], [0.35, 0, 0.1, 0.8, 0.35], [-0.3, 0, 0.2, 0.9, -0.4], [0.1, 0, -0.35, 0.7, 0.3], [-0.15, 0, -0.2, 0.6, -0.25]].forEach(([x, , z, h, t]) => {
      const g = new THREE.OctahedronGeometry(0.28, 0); g.scale(1, h * 2.4, 1); g.rotateZ(t); g.rotateX(t * 0.6); g.translate(x, h * 0.55, z);
      g.deleteAttribute('uv'); parts.push(g);
    });
    geo.crystal = mergeGeometries(parts);
  }
  // 從樹冠縫隙灑落的月光
  geo.shaft = new THREE.CylinderGeometry(1.1, 2.8, 30, 20, 1, true);

  const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.92, metalness: 0 }, o));
  mat.tree = std({});
  mat.rock = std({ roughness: 0.96 });
  occlusionFade(mat.tree); occlusionFade(mat.rock);
  mat.terrain = std({ roughness: 0.97 });
  mat.stem = std({ roughness: 0.7 });
  mat.water = new THREE.MeshStandardMaterial({ color: '#07110f', roughness: 0.07, metalness: 0, transparent: true, opacity: 0.88, envMap: nightEnv(), envMapIntensity: 2.2 });
  mat.grass = std({ side: THREE.DoubleSide, roughness: 0.85 });
  // 草隨風擺動
  mat.grass.onBeforeCompile = (s) => {
    s.uniforms.uTime = timeU;
    s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec4 gw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = sin(uTime * 1.7 + gw.x * 0.31 + gw.z * 0.23) * 0.16 + sin(uTime * 3.3 + gw.x * 1.3) * 0.05;
        transformed.x += sway * position.y; transformed.z += sway * 0.6 * position.y;
      #endif`);
  };
  // 發光蕈傘：讓每個實例的顏色也影響自發光
  mat.cap = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.55 });
  mat.cap.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_COLOR
        totalEmissiveRadiance *= vColor;
      #endif`);
  };
  mat.crystal = new THREE.MeshStandardMaterial({ color: '#1b4b6a', emissive: '#5fd8ff', emissiveIntensity: 1.1, roughness: 0.15, metalness: 0.1, flatShading: true });
  mat.shaft = new THREE.ShaderMaterial({
    uniforms: { uTime: timeU },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float edge=pow(abs(dot(vN,vV)),2.2); float len=smoothstep(0.0,0.35,vUv.y)*smoothstep(1.0,0.6,vUv.y);
        float fl=0.75+0.25*sin(uTime*0.7+vUv.y*6.0);
        gl_FragColor=vec4(vec3(0.55,0.72,1.0), edge*len*fl*0.11); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  mat.wall = {
    vertexShader: `varying vec3 vW; varying vec2 vUv;
      void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uTime, uAlpha, uSeed; varying vec3 vW; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
      float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        float along = vW.x + vW.z;
        vec2 p = vec2(along*0.085 + uSeed, vW.y*0.1 - uTime*0.11);
        float n = fbm(p + vec2(fbm(p*1.6 + vec2(uTime*0.04, 0.0)), 0.0)*1.3);
        float dens = smoothstep(1.0, 0.18, vUv.y);
        float wisp = smoothstep(0.35, 0.75, n);
        float a = clamp(dens*(0.3 + 1.1*wisp) + smoothstep(0.35, 0.0, vUv.y)*0.6, 0.0, 0.97) * uAlpha;
        vec3 col = mix(vec3(0.003,0.002,0.008), vec3(0.055,0.028,0.095), wisp*wisp);
        col += vec3(0.07,0.025,0.12) * smoothstep(0.32, 0.18, vUv.y) * (0.5 + 0.5*sin(uTime*0.8 + along*0.2));
        float sp = smoothstep(0.88, 0.98, vn(vec2(along*0.7, vW.y*0.7 + uTime*0.5)));
        col += vec3(0.45,0.3,0.9) * sp * 0.3 * dens;
        gl_FragColor = vec4(col, a);
      }`,
  };
  // 光樹
  {
    const parts = [];
    for (let k = 0; k < 3; k++) {
      const pts = [];
      for (let i = 0; i <= 12; i++) { const t = i / 12, a = t * 3.2 + k * 2.094; const r = 0.22 + t * t * 0.9; pts.push(new THREE.Vector3(Math.cos(a) * r, t * 4.2, Math.sin(a) * r)); }
      let g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.2 - k * 0.02, 7, false);
      g.deleteAttribute('uv'); parts.push(g);
    }
    geo.ltTrunk = mergeGeometries(parts);
    geo.ltLeaves = mergeGeometries([[0, 5.0, 0, 1.6], [1.2, 4.5, 0.3, 1.1], [-1.1, 4.6, -0.4, 1.2], [0.2, 4.4, -1.2, 1.0], [-0.3, 5.9, 0.4, 1.0], [0.6, 4.3, 1.1, 0.95]]
      .map(([x, y, z, r]) => { let g = prep(new THREE.IcosahedronGeometry(r, 1)); g.translate(x, y, z); jitter(g, r * 0.2, 1.3); g.computeVertexNormals(); return g; }));
    geo.ltRing = new THREE.RingGeometry(3.6, 4.0, 48).rotateX(-Math.PI / 2);
    mat.ltTrunk = new THREE.MeshStandardMaterial({ color: '#e8d9b0', emissive: '#c08a2e', emissiveIntensity: 0.55, roughness: 0.6 });
    mat.ltLeaves = new THREE.MeshStandardMaterial({ color: '#fff0c0', emissive: '#ffb53a', emissiveIntensity: 0.85, roughness: 0.8, flatShading: true });
    mat.ltRing = new THREE.MeshBasicMaterial({ color: '#ffcf6a', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  }
  mat.swarm = fireflyMaterial('#d8ff7a', 0.26);
  mat.sparkle = fireflyMaterial('#ffd77a', 0.22);
  A = { geo, mat };
  return A;
}

/* ---------- 世界 ---------- */

export class World {
  constructor(scene, seed, quality = 1) {
    this.scene = scene; this.seed = seed >>> 0; this.q = quality;
    this.hN = makeNoise(this.seed); this.dN = makeNoise(this.seed + 11); this.wN = makeNoise(this.seed + 23);
    this.rN = makeNoise(this.seed + 37); this.cN = makeNoise(this.seed + 51);
    this.chunks = new Map(); this.walls = new Map(); this.lightTrees = []; this.crystals = []; this.swarms = [];
    this.root = new THREE.Group(); scene.add(this.root);
    this.A = assets();
  }

  /* 連續的生態場（決定地形起伏與外觀） */
  wet(x, z) { return smoothstep(0.12, 0.5, this.wN(x * 0.0062 + 3.1, z * 0.0062 - 7.7)); }
  ruin(x, z) { return smoothstep(0.2, 0.55, this.rN(x * 0.0072 - 11, z * 0.0072 + 5)); }
  glow(x, z) { return smoothstep(0.12, 0.5, this.cN(x * 0.008, z * 0.008) * 0.8 - this.wN(x * 0.0062 + 3.1, z * 0.0062 - 7.7) * 0.4); }
  height(x, z) {
    let h = fbm(this.hN, x * 0.014, z * 0.014, 4) * 7.5 + this.dN(x * 0.06, z * 0.06) * 0.6;
    h = lerp(h, h * 0.25 - 1.5, this.wet(x, z));
    const d = Math.hypot(x, z);
    if (d < 18) h = lerp(h, 0.35 + this.dN(x * 0.1, z * 0.1) * 0.15, smoothstep(18, 7, d));
    return h;
  }
  // 腳下的支撐高度：深水處以水面下 0.9 為底，角色能涉水而不會淹沒
  floor(x, z) { return Math.max(this.height(x, z), WATER - 0.9); }
  normal(x, z, out) {
    const e = 0.6;
    return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize();
  }
  biomeOf(cx, cz) {
    if (cx === 0 && cz === 0) return 'heart';
    let w = 0, r = 0, g = 0;
    for (const [ox, oz] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) {
      const x = (cx + ox) * CHUNK, z = (cz + oz) * CHUNK; w += this.wet(x, z); r += this.ruin(x, z); g += this.glow(x, z);
    }
    if (w / 5 > 0.45) return 'swamp';
    if (r / 5 > 0.42) return 'ruins';
    if (g / 5 > 0.38) return 'glade';
    return 'woods';
  }
  nameOf(cx, cz) {
    const b = this.biomeOf(cx, cz);
    if (b === 'heart') return '光之心・古樹空地';
    const r = mulberry32(hash2(this.seed, cx * 7 + 3, cz * 13 - 5));
    return pick(r, PREFIX) + pick(r, BIOMES[b].suffix);
  }
  ring(cx, cz) { return Math.max(Math.abs(cx), Math.abs(cz)); }
  costOf(cx, cz) { return 10 + this.ring(cx, cz) * 10 + this.chunks.size * 3; }
  isOpen(cx, cz) { return this.chunks.has(keyOf(cx, cz)); }
  openAt(x, z) { return this.chunks.has(keyOf(chunkOf(x), chunkOf(z))); }
  walkable(x, z, r) { return this.openAt(x + r, z) && this.openAt(x - r, z) && this.openAt(x, z + r) && this.openAt(x, z - r); }

  // 角色移動：不能走進暗霧中的區塊，並把角色推出樹幹、岩石
  move(pos, dx, dz, r) {
    const ox = pos.x, oz = pos.z;
    let nx = pos.x + dx, nz = pos.z + dz;
    if (!this.walkable(nx, pos.z, r)) nx = pos.x;
    if (!this.walkable(nx, nz, r)) nz = pos.z;
    pos.x = nx; pos.z = nz;
    const cx = chunkOf(pos.x), cz = chunkOf(pos.z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const ch = this.chunks.get(keyOf(cx + i, cz + j)); if (!ch) continue;
      for (const c of ch.colliders) {
        if (c.off) continue;
        const ex = pos.x - c.x, ez = pos.z - c.z, rr = c.r + r, d2 = ex * ex + ez * ez;
        if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2), k = (rr - d) / d; pos.x += ex * k; pos.z += ez * k; }
      }
    }
    if (!this.walkable(pos.x, pos.z, r)) { pos.x = ox; pos.z = oz; }
  }

  // 站在哪一道暗霧邊緣附近？
  frontierNear(x, z, reach = 3.6) {
    const cx = chunkOf(x), cz = chunkOf(z);
    if (!this.isOpen(cx, cz)) return null;
    let best = null;
    for (const [dx, dz] of DIRS) {
      const nx = cx + dx, nz = cz + dz;
      if (this.isOpen(nx, nz)) continue;
      const d = dx ? (dx > 0 ? (cx * CHUNK + CHUNK / 2) - x : x - (cx * CHUNK - CHUNK / 2))
        : (dz > 0 ? (cz * CHUNK + CHUNK / 2) - z : z - (cz * CHUNK - CHUNK / 2));
      if (d < reach && (!best || d < best.d)) best = { d, cx: nx, cz: nz, dx, dz };
    }
    if (best) { best.cost = this.costOf(best.cx, best.cz); best.name = this.nameOf(best.cx, best.cz); best.biome = this.biomeOf(best.cx, best.cz); }
    return best;
  }

  /* 生成一個區塊 */
  generate(cx, cz, animate = false) {
    const key = keyOf(cx, cz);
    if (this.chunks.has(key)) return this.chunks.get(key);
    const biome = this.biomeOf(cx, cz), plan = PLAN[biome], { geo, mat } = this.A;
    const rng = mulberry32(hash2(this.seed, cx, cz));
    const ch = { cx, cz, key, biome, name: this.nameOf(cx, cz), ring: this.ring(cx, cz), group: new THREE.Group(), colliders: [], spawns: [], enemyTarget: 0, rise: animate ? 0 : 1, crystals: [], swarms: [] };
    const x0 = cx * CHUNK - CHUNK / 2, z0 = cz * CHUNK - CHUNK / 2;

    // 地形網格：頂點直接用世界座標，法線由解析高度求得，所以接縫無光照斷層
    const tg = new THREE.PlaneGeometry(CHUNK, CHUNK, SEG, SEG); tg.rotateX(-Math.PI / 2); tg.deleteAttribute('uv');
    const P = tg.attributes.position, N = tg.attributes.normal, col = new Float32Array(P.count * 3);
    const nrm = new THREE.Vector3(), c = new THREE.Color();
    const moss = new THREE.Color('#2a4724'), moss2 = new THREE.Color('#466a33'), soil = new THREE.Color('#47372a'), mud = new THREE.Color('#29261f');
    const blue = new THREE.Color('#285860'), stone = new THREE.Color('#5c5e57'), gold = new THREE.Color('#6e6a36');
    let minH = Infinity;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) + cx * CHUNK, z = P.getZ(i) + cz * CHUNK, h = this.height(x, z);
      P.setXYZ(i, x, h, z); minH = Math.min(minH, h);
      this.normal(x, z, nrm); N.setXYZ(i, nrm.x, nrm.y, nrm.z);
      const n1 = this.dN(x * 0.09, z * 0.09) * 0.5 + 0.5, n2 = this.cN(x * 0.21, z * 0.21);
      c.copy(moss).lerp(moss2, n1 * 0.8);
      c.lerp(soil, smoothstep(0.1, 0.35, 1 - nrm.y) * 0.9 + Math.max(0, n2) * 0.25);
      c.lerp(blue, this.glow(x, z) * 0.55);
      c.lerp(stone, this.ruin(x, z) * smoothstep(0.1, 0.5, n2) * 0.8);
      c.lerp(mud, smoothstep(WATER + 0.6, WATER - 0.1, h) * 0.85);
      const d = Math.hypot(x, z); if (d < 12) c.lerp(gold, smoothstep(12, 3, d) * 0.35);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    tg.computeBoundingSphere();
    const terrain = new THREE.Mesh(tg, mat.terrain); terrain.receiveShadow = true; ch.group.add(terrain);
    if (minH < WATER) {
      const wg = new THREE.PlaneGeometry(CHUNK, CHUNK).rotateX(-Math.PI / 2);
      const w = new THREE.Mesh(wg, mat.water); w.position.set(cx * CHUNK, WATER, cz * CHUNK); w.receiveShadow = true; ch.group.add(w);
    }

    // 擺放
    const occ = [];
    const clear = biome === 'heart' ? 10 : 0;
    const place = (r, o = {}) => {
      for (let k = 0; k < 14; k++) {
        const x = x0 + rand(rng, 1, CHUNK - 1), z = z0 + rand(rng, 1, CHUNK - 1), h = this.height(x, z);
        if (o.dry !== false && h < WATER + 0.15) continue;
        if (o.wet && h > WATER + 0.25) continue;
        if (clear && Math.hypot(x, z) < clear + (o.pad || 0)) continue;
        let ok = true;
        for (const q of occ) { const ex = q.x - x, ez = q.z - z; if (ex * ex + ez * ez < (q.r + r) * (q.r + r)) { ok = false; break; } }
        if (!ok) continue;
        occ.push({ x, z, r }); return { x, z, h };
      }
      return null;
    };
    const tint = (v = 0.25, hue = 0) => new THREE.Color(1 + hue, 1, 1 - hue).multiplyScalar(1 - v / 2 + rng() * v);
    const lists = {};
    const add = (name, it) => (lists[name] || (lists[name] = [])).push(it);
    const dummy = new THREE.Object3D();
    const build = (name, g, m, cast = true) => {
      const L = lists[name]; if (!L || !L.length) return;
      const im = new THREE.InstancedMesh(g, m, L.length);
      L.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z); dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
        dummy.scale.set(it.sx, it.sy ?? it.sx, it.sz ?? it.sx); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix); if (it.c) im.setColorAt(i, it.c);
      });
      im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere();
      ch.group.add(im);
    };
    const sink = 0.25;
    for (let i = 0; i < plan.pine; i++) { const p = place(1.6); if (!p) continue; const s = rand(rng, 0.8, 1.55); add('pine', { x: p.x, y: p.h - sink, z: p.z, ry: rng() * 6.28, sx: s, sy: s * rand(rng, 0.9, 1.2), c: tint(0.3) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.38 * s }); }
    for (let i = 0; i < plan.oak; i++) { const p = place(2.4); if (!p) continue; const s = rand(rng, 0.85, 1.5); add('oak', { x: p.x, y: p.h - sink, z: p.z, ry: rng() * 6.28, sx: s, c: tint(0.35, biome === 'glade' ? -0.08 : 0) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.62 * s }); }
    for (let i = 0; i < plan.dead; i++) { const p = place(1.3, { dry: false }); if (!p) continue; const s = rand(rng, 0.8, 1.4); add('dead', { x: p.x, y: p.h - sink, z: p.z, ry: rng() * 6.28, rz: rand(rng, -0.08, 0.08), sx: s, c: tint(0.3) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.36 * s }); }
    for (let i = 0; i < plan.rock; i++) { const p = place(1.6, { dry: false }); if (!p) continue; const s = rand(rng, 0.5, 1.9); add('rock', { x: p.x, y: p.h - 0.2 * s, z: p.z, ry: rng() * 6.28, rx: rand(rng, -0.3, 0.3), sx: s, sy: s * rand(rng, 0.5, 0.9), sz: s * rand(rng, 0.8, 1.2), c: tint(0.3) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.85 * s }); }
    for (let i = 0; i < plan.bush; i++) { const p = place(0.9, { pad: -3 }); if (!p) continue; add('bush', { x: p.x, y: p.h - 0.15, z: p.z, ry: rng() * 6.28, sx: rand(rng, 0.7, 1.4), c: tint(0.3) }); }
    for (let i = 0; i < plan.pillar; i++) { const p = place(1.6); if (!p) continue; const broken = rng() < 0.45; add('pillar', { x: p.x, y: p.h - 0.2, z: p.z, ry: rng() * 6.28, rz: rand(rng, -0.06, 0.06), sx: 1, sy: broken ? rand(rng, 0.3, 0.6) : rand(rng, 0.85, 1.1), sz: 1, c: tint(0.2) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.85 }); }
    for (let i = 0; i < plan.block; i++) { const p = place(1.2, { dry: false }); if (!p) continue; const s = rand(rng, 0.6, 1.3); add('block', { x: p.x, y: p.h - 0.2, z: p.z, ry: rng() * 6.28, rx: rand(rng, -0.15, 0.15), rz: rand(rng, -0.2, 0.2), sx: s, c: tint(0.25) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.75 * s }); }
    for (let i = 0; i < plan.big; i++) { const p = place(1.8); if (!p) continue; const s = rand(rng, 5.5, 10); const ry = rng() * 6.28, lean = rand(rng, -0.12, 0.12); const hue = pick(rng, ['#4ff0e0', '#6fb8ff', '#b98cff']); add('stem', { x: p.x, y: p.h - 0.1, z: p.z, ry, rz: lean, sx: s, c: tint(0.2) }); add('cap', { x: p.x, y: p.h - 0.1, z: p.z, ry, rz: lean, sx: s, c: new THREE.Color(hue) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.07 * s + 0.2 }); }
    for (let i = 0; i < plan.mush; i++) {
      // 小蘑菇成群出現
      const p = place(0.5, { pad: -6 }); if (!p) continue;
      const hue = biome === 'glade' ? pick(rng, ['#4ff0e0', '#6fb8ff', '#b98cff', '#6fffb0']) : pick(rng, ['#4ff0e0', '#ffb36b', '#6fb8ff']);
      const n = 1 + Math.floor(rng() * 4);
      for (let k = 0; k < n; k++) {
        const x = p.x + rand(rng, -0.6, 0.6), z = p.z + rand(rng, -0.6, 0.6), y = this.height(x, z), s = rand(rng, 0.8, 2.1), ry = rng() * 6.28;
        add('stem', { x, y, z, ry, rz: rand(rng, -0.25, 0.25), sx: s, c: tint(0.2) }); add('cap', { x, y, z, ry, rz: rand(rng, -0.25, 0.25), sx: s, c: new THREE.Color(hue) });
      }
    }
    const grassN = Math.floor(plan.grass * (this.q ? 1 : 0.45));
    const gtint = { heart: [1.05, 1.05, 0.8], woods: [1, 1, 1], glade: [0.75, 1, 1.15], swamp: [1.05, 0.95, 0.65], ruins: [0.95, 1, 0.85] }[biome];
    for (let i = 0; i < grassN; i++) {
      const x = x0 + rng() * CHUNK, z = z0 + rng() * CHUNK, h = this.height(x, z);
      if (h < WATER - 0.35) continue;
      const reed = h < WATER + 0.4 && biome === 'swamp';
      const s = reed ? rand(rng, 1.6, 2.8) : rand(rng, 0.7, 1.5);
      const v = 0.75 + rng() * 0.45;
      add('grass', { x, y: h - 0.05, z, ry: rng() * 6.28, sx: s * 0.9, sy: s, sz: s * 0.9, c: new THREE.Color(gtint[0] * v, gtint[1] * v, gtint[2] * v) });
    }
    build('pine', geo.pine, mat.tree); build('oak', geo.oak, mat.tree); build('dead', geo.dead, mat.tree);
    build('rock', geo.rock, mat.rock); build('bush', geo.bush, mat.tree); build('pillar', geo.pillar, mat.rock); build('block', geo.block, mat.rock);
    build('stem', geo.stem, mat.stem); build('cap', geo.cap, mat.cap, false); build('grass', geo.grass, mat.grass, false);

    // 月光光柱
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < plan.shaft; i++) {
      const p = place(2.5, { dry: false }); if (!p) continue;
      const m = new THREE.Mesh(geo.shaft, mat.shaft);
      m.quaternion.setFromUnitVectors(up, MOON_DIR);
      m.position.set(p.x, p.h, p.z).addScaledVector(MOON_DIR, 14);
      m.renderOrder = 2; ch.group.add(m);
    }

    // 可收集螢光的東西：水晶、螢火蟲群
    for (let i = 0; i < plan.crystal; i++) {
      let p = place(1.4, { pad: 2 });
      if (!p && biome === 'heart') { const a = rng() * 6.28; p = { x: Math.cos(a) * 13, z: Math.sin(a) * 13 }; p.h = this.height(p.x, p.z); occ.push({ x: p.x, z: p.z, r: 1.4 }); }
      if (!p) continue;
      const g = new THREE.Group(); g.position.set(p.x, p.h - 0.1, p.z); g.rotation.y = rng() * 6.28;
      const m = new THREE.Mesh(geo.crystal, mat.crystal); m.castShadow = true; g.add(m);
      const glow = glowSprite('#6fe6ff', 3.2, 0.28); glow.position.y = 0.8; g.add(glow);
      const col = { x: p.x, z: p.z, r: 0.7 };
      const cr = { x: p.x, z: p.z, y: p.h, group: g, mesh: m, hp: 3, alive: true, regrow: 0, shake: 0, col, chunk: ch };
      ch.colliders.push(col); ch.crystals.push(cr); this.crystals.push(cr); ch.group.add(g);
    }
    for (let i = 0; i < plan.swarm; i++) {
      const p = place(1.0, { dry: false, pad: 1 }); if (!p) continue;
      const pts = new THREE.Points(fireflyGeometry(26, 1.3, 0.4, 2.4, rng), mat.swarm);
      pts.position.set(p.x, Math.max(p.h, WATER), p.z);
      const sw = { x: p.x, z: p.z, y: pts.position.y, points: pts, alive: true, regrow: 0, chunk: ch };
      ch.swarms.push(sw); this.swarms.push(sw); ch.group.add(pts);
    }

    // 怪物出生點
    for (let i = 0; i < 10; i++) { const p = place(0.6, { pad: 6 }); if (p) ch.spawns.push({ x: p.x, z: p.z }); }
    ch.enemyTarget = biome === 'heart' ? plan.enemies : plan.enemies + Math.min(ch.ring - 1, 4);

    if (biome === 'heart') {
      this.addLightTree(0, 0, 1.7, false, ch);
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * Math.PI * 2 + 0.2, r = 8.5, x = Math.cos(a) * r, z = Math.sin(a) * r;
        add('stone', { x, y: this.height(x, z) - 0.3, z, ry: -a, sx: 0.55, sy: rand(rng, 1.3, 2.0), sz: 0.4, c: tint(0.2) });
        ch.colliders.push({ x, z, r: 0.45 });
      }
      build('stone', geo.block, mat.rock);
    }

    if (animate) ch.group.position.y = -9;
    this.root.add(ch.group);
    this.chunks.set(key, ch);
    return ch;
  }

  addLightTree(x, z, scale = 1, grow = true, chunk = null) {
    const { geo, mat } = this.A;
    const y = this.floor(x, z);
    const g = new THREE.Group(); g.position.set(x, y - 0.1, z);
    const inner = new THREE.Group(); g.add(inner);
    const trunk = new THREE.Mesh(geo.ltTrunk, mat.ltTrunk); trunk.castShadow = true; inner.add(trunk);
    const leaves = new THREE.Mesh(geo.ltLeaves, mat.ltLeaves); inner.add(leaves);
    const glow = glowSprite('#ffcf6a', 10, 0.16); glow.position.y = 4.8; inner.add(glow);
    const ring = new THREE.Mesh(geo.ltRing, mat.ltRing); ring.position.y = 0.15; g.add(ring);
    const sp = new THREE.Points(fireflyGeometry(40, 3.2, 0.5, 6.5), mat.sparkle); inner.add(sp);
    inner.scale.setScalar(scale); ring.scale.setScalar(scale * 0.9);
    const lt = { x, z, y, scale, group: g, inner, ring, grow: grow ? 0 : 1, elder: !grow && scale > 1.2 };
    if (grow) inner.scale.setScalar(0.001);
    const ch = chunk || this.chunks.get(keyOf(chunkOf(x), chunkOf(z)));
    if (ch) ch.colliders.push({ x, z, r: 0.75 * scale });
    this.root.add(g);
    this.lightTrees.push(lt);
    return lt;
  }

  /* 暗霧牆 */
  wallKey(cx, cz, d) { return keyOf(cx, cz) + '>' + d; }
  addWall(cx, cz, d, instant = false) {
    const k = this.wallKey(cx, cz, d); if (this.walls.has(k)) return;
    const [dx, dz] = DIRS[d];
    const g = new THREE.Group();
    const mats = [];
    for (let l = 0; l < 3; l++) {
      const m = new THREE.ShaderMaterial({
        uniforms: { uTime: timeU, uAlpha: { value: 0 }, uSeed: { value: l * 17.3 + 4 } },
        vertexShader: this.A.mat.wall.vertexShader, fragmentShader: this.A.mat.wall.fragmentShader,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(CHUNK + 0.4, 34, 1, 1), m);
      p.position.set(dx * l * 1.6, 11, dz * l * 1.6);
      if (dx) p.rotation.y = Math.PI / 2;
      p.renderOrder = 3 - l;
      g.add(p); mats.push(m);
    }
    g.position.set(cx * CHUNK + dx * CHUNK / 2, 0, cz * CHUNK + dz * CHUNK / 2);
    this.root.add(g);
    this.walls.set(k, { g, mats, a: instant ? 1 : 0, target: 1, cx: cx + dx, cz: cz + dz });
  }
  // 重新整理所有邊界的暗霧牆
  syncWalls(instant = false) {
    for (const ch of this.chunks.values()) DIRS.forEach(([dx, dz], d) => {
      const k = this.wallKey(ch.cx, ch.cz, d);
      if (this.isOpen(ch.cx + dx, ch.cz + dz)) { const w = this.walls.get(k); if (w) w.target = 0; }
      else this.addWall(ch.cx, ch.cz, d, instant);
    });
  }

  unlock(cx, cz, animate = true) {
    const ch = this.generate(cx, cz, animate);
    this.syncWalls(!animate);
    return ch;
  }

  update(dt, px, pz) {
    // 新區塊從暗霧中升起
    for (const ch of this.chunks.values()) {
      if (ch.rise < 1) { ch.rise = Math.min(1, ch.rise + dt / 1.6); const e = 1 - Math.pow(1 - ch.rise, 3); ch.group.position.y = -9 * (1 - e); }
      const ex = Math.max(Math.abs(px - ch.cx * CHUNK) - CHUNK / 2, 0), ez = Math.max(Math.abs(pz - ch.cz * CHUNK) - CHUNK / 2, 0);
      ch.group.visible = ex * ex + ez * ez < 82 * 82;
    }
    for (const [k, w] of this.walls) {
      w.a += Math.sign(w.target - w.a) * Math.min(Math.abs(w.target - w.a), dt / (w.target ? 1.4 : 1.8));
      for (const m of w.mats) m.uniforms.uAlpha.value = w.a;
      w.g.visible = Math.hypot(px - w.g.position.x, pz - w.g.position.z) < 110;
      if (w.target === 0 && w.a <= 0) { this.root.remove(w.g); w.g.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); this.walls.delete(k); }
    }
    for (const lt of this.lightTrees) {
      if (lt.grow < 1) { lt.grow = Math.min(1, lt.grow + dt / 1.4); const e = 1 - Math.pow(1 - lt.grow, 3); lt.inner.scale.setScalar(Math.max(0.001, e * lt.scale * (1 + Math.sin(lt.grow * Math.PI) * 0.15))); }
      lt.inner.rotation.y += dt * 0.05;
      lt.ring.material.opacity = 0.25 + 0.12 * Math.sin(timeU.value * 2);
    }
    for (const cr of this.crystals) {
      if (!cr.alive) {
        cr.regrow -= dt;
        if (cr.regrow <= 0) { cr.alive = true; cr.hp = 3; cr.group.visible = true; cr.col.off = false; cr.group.scale.setScalar(0.01); }
        continue;
      }
      const s = cr.group.scale.x; if (s < 1) cr.group.scale.setScalar(Math.min(1, s + dt * 0.8));
      if (cr.shake > 0) { cr.shake -= dt; cr.mesh.position.x = Math.sin(cr.shake * 80) * cr.shake * 0.4; } else cr.mesh.position.x = 0;
    }
    for (const sw of this.swarms) if (!sw.alive) { sw.regrow -= dt; if (sw.regrow <= 0) { sw.alive = true; sw.points.visible = true; } }
  }

  // 存檔時只需要種子＋已點亮區塊＋光樹位置，整個世界就能重建
  snapshot() {
    return { unlocked: [...this.chunks.keys()], trees: this.lightTrees.filter(t => !t.elder).map(t => [+t.x.toFixed(2), +t.z.toFixed(2)]) };
  }
}
