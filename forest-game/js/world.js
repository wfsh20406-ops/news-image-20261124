// 世界：以「區塊」為單位隨機生成。地形高度來自整個世界共用的連續雜訊，
// 所以任何時候新生成的區塊，邊界都會和旁邊既有的區塊完美接合。
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoise, fbm, hash2, mulberry32, smoothstep, lerp, rand, pick, clamp } from './util.js';
import { timeU, glowSprite, fireflyMaterial, fireflyGeometry } from './fx.js';
import { groundTextures, barkTextures, rockTextures, foliageAtlas } from './textures.js';
import { broadleaf, conifer, bush, fern, grassClump, log, stump, rock, planarUV, mushroom, lightTree } from './trees.js';

export const CHUNK = 48;
const SEG = 36;
export const MOON_DIR = new THREE.Vector3(-0.42, 1, -0.3).normalize();
export const chunkOf = v => Math.floor((v + CHUNK / 2) / CHUNK);
export const keyOf = (cx, cz) => cx + ',' + cz;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const BIOMES = {
  heart: { label: '光之心', color: '#6f6436' },
  woods: { label: '幽暗林地', color: '#2f4d33', suffix: ['林地', '密林', '樹海'] },
  grove: { label: '古木參天', color: '#3f5a2a', suffix: ['古木林', '巨木森', '老樹庭'] },
  firs: { label: '杉林深處', color: '#1f4038', suffix: ['杉林', '針葉林', '松谷'] },
  glade: { label: '螢蕈谷地', color: '#23535c', suffix: ['蕈谷', '菇原', '光苔谷'] },
  ruins: { label: '古代遺跡', color: '#54524a', suffix: ['遺跡', '古壘', '石庭'] },
};
const PREFIX = ['低語', '蒼苔', '月影', '腐根', '螢火', '霧隱', '古藤', '靜默', '星露', '幽藍', '灰燼', '夜鶯', '沉眠', '荊棘', '銀霜', '迴音', '鴉羽', '深根'];

// 各生態域裡要擺放的東西數量
const PLAN = {
  heart: { giant: 8, oak: 6, fir: 3, sap: 5, dead: 0, bush: 14, fern: 50, grass: 360, rock: 7, log: 2, stump: 2, mush: 22, big: 0, pillar: 0, block: 0, crystal: 2, swarm: 2, shaft: 3, enemies: 3 },
  woods: { giant: 6, oak: 9, fir: 7, sap: 10, dead: 2, bush: 18, fern: 75, grass: 230, rock: 6, log: 3, stump: 3, mush: 14, big: 0, pillar: 0, block: 0, crystal: 1, swarm: 2, shaft: 3, enemies: 4 },
  grove: { giant: 11, oak: 3, fir: 2, sap: 6, dead: 2, bush: 10, fern: 100, grass: 110, rock: 8, log: 5, stump: 4, mush: 20, big: 0, pillar: 0, block: 0, crystal: 1, swarm: 4, shaft: 4, enemies: 5 },
  firs: { giant: 2, oak: 3, fir: 22, sap: 8, dead: 4, bush: 8, fern: 50, grass: 160, rock: 9, log: 4, stump: 3, mush: 10, big: 0, pillar: 0, block: 0, crystal: 2, swarm: 2, shaft: 3, enemies: 4 },
  glade: { giant: 4, oak: 8, fir: 3, sap: 6, dead: 0, bush: 12, fern: 40, grass: 420, rock: 5, log: 2, stump: 1, mush: 70, big: 12, pillar: 0, block: 0, crystal: 3, swarm: 3, shaft: 2, enemies: 4 },
  ruins: { giant: 4, oak: 8, fir: 4, sap: 6, dead: 3, bush: 12, fern: 55, grass: 240, rock: 10, log: 2, stump: 2, mush: 10, big: 0, pillar: 12, block: 16, crystal: 3, swarm: 1, shaft: 3, enemies: 5 },
};
const TINT = { heart: [1.06, 1.0, 0.86], woods: [1, 1, 1], grove: [0.95, 1.03, 0.92], firs: [0.94, 0.86, 0.8], glade: [0.86, 0.98, 1.1], ruins: [0.97, 0.96, 0.92] };
const MOSSB = { heart: -0.05, woods: 0.05, grove: 0.3, firs: -0.2, glade: 0.15, ruins: 0.05 };

/* ---------- 樹木參數 ---------- */
const GIANT = { trunkH: 9.5, trunkR: 1.0, flare: 0.75, flareH: 3.2, roots: 6, surfRoots: 6, limbs: 6, limbFrom: 0.62, limbUp: 0.35, limbLen: 7, limbR: 0.42, subs: 3, leaf: 3.4, cards: 5, fill: 22, moss: 0.45, radial: 14, lean: 0.25, sway: 0.22 };
const OAK = { trunkH: 4.2, trunkR: 0.42, flare: 0.55, flareH: 2.0, roots: 5, limbs: 5, limbFrom: 0.55, limbUp: 0.45, limbLen: 3.4, limbR: 0.45, subs: 2, leaf: 2.1, cards: 5, fill: 12, moss: 0.35, radial: 10, lean: 0.35 };
const SAP = { trunkH: 1.8, trunkR: 0.11, flare: 0.3, flareH: 0.8, limbs: 3, limbFrom: 0.55, limbUp: 0.6, limbLen: 1.3, limbR: 0.5, subs: 1, leaf: 1.15, cards: 4, fill: 4, moss: 0.1, radial: 6, lean: 0.4, sway: 0.45 };
const DEAD = { trunkH: 6.5, trunkR: 0.38, flare: 0.5, flareH: 1.6, limbs: 4, limbFrom: 0.45, limbUp: 0.4, limbLen: 2.6, limbR: 0.4, subs: 2, leaf: 0, moss: 0.75, radial: 9, lean: 0.5, hang: 4 };
const FIR = { height: 17, trunkR: 0.42, base: 2.6, step: 0.72, maxL: 3.6, moss: 0.2 };

/* ---------- 共用的材質補丁 ---------- */

// 被擋住時淡出：片段離「相機→主角」線段太近、或離相機太近，就用抖動丟棄
export const focusU = { value: new THREE.Vector3() };
function addFade(s) {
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
      float fade = (1.0 - smoothstep(1.2, 2.7, d)) * (1.0 - smoothstep(0.8, 0.94, t)) * 0.8;
      fade = max(fade, 1.0 - smoothstep(0.7, 2.0, length(vFW - cameraPosition)));
      float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (fade > ign) discard;
    }`);
}
function patch(m, key, fn) { m.onBeforeCompile = fn; m.customProgramCacheKey = () => key; return m; }

// 葉片：隨風擺動、雙面都用朝外的法線、遠處不會因為縮圖而變稀疏、帶一點透光感
export function foliageMaterial(atlas, gold = false) {
  const m = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  const glow = { value: gold ? 0.5 : 0.1 };
  m.userData.glow = glow;
  return patch(m, gold ? 'leafGold' : 'leaf', s => {
    s.uniforms.uTime = timeU; s.uniforms.uGlow = glow;
    s.vertexShader = 'attribute float sway;\nuniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xyz;
        #endif
        float ph = uTime * 1.7 + ip.x * 0.35 + ip.z * 0.27 + position.y * 0.2;
        vec2 w = vec2(sin(ph) + 0.35 * sin(ph * 2.7 + position.x * 1.3), cos(ph * 0.83) * 0.7 + 0.3 * sin(ph * 3.1 + position.z));
        transformed.xz += w * sway * 0.13;
        transformed.y -= abs(w.x) * sway * 0.03;
      }`);
    addFade(s);
    s.fragmentShader = 'uniform float uGlow;\n' + s.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (gold ? '{ float L = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = vec3(1.0, 0.6, 0.16) * (0.22 + L * 1.25); }' : ''))
      .replace('#include <alphatest_fragment>', `
        #ifdef USE_MAP
        { vec2 tc = vMapUv * 1024.0; vec2 dx = dFdx(tc), dy = dFdy(tc);
          float lod = 0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6));
          diffuseColor.a *= 1.0 + max(lod, 0.0) * 0.25; }
        #endif
        #include <alphatest_fragment>`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uGlow;');
  });
}

/* ---------- 共用幾何與材質（只建立一次） ---------- */
function hashv(x, y, z, k) { const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 4.581) * 43758.5453; return n - Math.floor(n) - 0.5; }
// 石塊：抖動頂點（同一位置抖動量相同，接縫不會裂開），再做平面投影 UV
function stone(g, c0, c1, { jit = 0, smooth = false, tx = 0, ty = 0, tz = 0, sx = 1, sy = 1, sz = 1, moss = 0.6 } = {}) {
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  if (smooth) g = mergeVertices(g);
  g.scale(sx, sy, sz); g.translate(tx, ty, tz);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, x + hashv(x, y, z, 1) * jit, y + hashv(x, y, z, 2) * jit, z + hashv(x, y, z, 3) * jit); }
  if (!smooth && g.index) g = g.toNonIndexed();
  g.computeVertexNormals();
  if (smooth) g = g.toNonIndexed();
  const n = g.attributes.normal, P = g.attributes.position, a = new Float32Array(P.count * 3), A = new THREE.Color(c0), B = new THREE.Color(c1), M = new THREE.Color(0.62, 0.95, 0.34), c = new THREE.Color();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < P.count; i++) { lo = Math.min(lo, P.getY(i)); hi = Math.max(hi, P.getY(i)); }
  for (let i = 0; i < P.count; i++) {
    c.copy(A).lerp(B, (P.getY(i) - lo) / Math.max(hi - lo, 1e-4)).lerp(M, smoothstep(0.45, 0.9, n.getY(i)) * moss);
    a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return planarUV(g, 0.5);
}

let A = null;
export function assets() {
  if (A) return A;
  const geo = {}, mat = {};
  const G = groundTextures(), Bk = barkTextures(), Rk = rockTextures(), atlas = foliageAtlas();
  const T = (o, t) => Object.assign({}, o, { tint: new THREE.Color(...t) });
  // 每種樹只做一個模型（靠旋轉、縮放、色調做出變化），繪製次數才不會太多
  geo.giant = [broadleaf(11, T(GIANT, [0.95, 1, 0.9]))];
  geo.giantMoss = [broadleaf(14, T({ ...GIANT, moss: 0.85, hang: 12, limbs: 7 }, [0.92, 1.02, 0.86]))];
  geo.oak = [broadleaf(21, T(OAK, [1, 1, 0.95]))];
  geo.fir = [conifer(31, T(FIR, [0.85, 0.95, 0.92]))];
  geo.sap = [broadleaf(41, T(SAP, [1, 1.05, 0.9]))];
  geo.dead = [broadleaf(51, DEAD)];
  geo.bush = bush(61); geo.fern = fern(71); geo.grass = grassClump();
  geo.log = log(81); geo.stump = stump(91); geo.rock = rock(101);
  Object.assign(geo, mushroom());
  geo.pillar = mergeGeometries([
    stone(new THREE.BoxGeometry(1.7, 0.5, 1.7, 2, 1, 2), '#77746a', '#8e8b80', { ty: 0.25, jit: 0.05, moss: 0.4 }),
    stone(new THREE.CylinderGeometry(0.62, 0.7, 4.2, 12, 5), '#8a877c', '#7c8870', { ty: 2.6, jit: 0.07, smooth: true, moss: 0.25 }),
    stone(new THREE.BoxGeometry(1.6, 0.4, 1.6, 2, 1, 2), '#8e8b80', '#7c8870', { ty: 4.9, jit: 0.06, moss: 0.9 }),
  ]);
  geo.block = stone(new THREE.BoxGeometry(1.6, 1.0, 1.2, 3, 2, 2), '#7a776d', '#8a8a7c', { ty: 0.45, jit: 0.08, moss: 0.8 });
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
  geo.shaft = new THREE.CylinderGeometry(1.2, 3.2, 34, 20, 1, true);

  mat.bark = patch(new THREE.MeshStandardMaterial({ map: Bk.map, normalMap: Bk.normal, normalScale: new THREE.Vector2(1.3, 1.3), vertexColors: true, roughness: 0.93 }), 'bark', addFade);
  mat.leaf = foliageMaterial(atlas);
  mat.rock = patch(new THREE.MeshStandardMaterial({ map: Rk.map, normalMap: Rk.normal, normalScale: new THREE.Vector2(1.2, 1.2), vertexColors: true, roughness: 0.9 }), 'rock', addFade);
  mat.wood = new THREE.MeshStandardMaterial({ map: Bk.map, normalMap: Bk.normal, vertexColors: true, roughness: 0.95 });
  // 地面：落葉與苔蘚兩種貼圖依頂點屬性混合，再各取兩種尺度混合來打散重複感
  mat.ground = patch(new THREE.MeshStandardMaterial({ map: G.litter, normalMap: G.normal, normalScale: new THREE.Vector2(1.15, 1.15), vertexColors: true, roughness: 0.96 }), 'ground', s => {
    s.uniforms.tMoss = { value: G.moss };
    s.vertexShader = 'attribute float moss;\nvarying float vMoss;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMoss = moss;');
    s.fragmentShader = 'uniform sampler2D tMoss;\nvarying float vMoss;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 la = texture2D(map, vMapUv).rgb, lb = texture2D(map, vMapUv * 0.37 + vec2(0.31, 0.58)).rgb;
        vec3 ma = texture2D(tMoss, vMapUv * 0.7).rgb, mb = texture2D(tMoss, vMapUv * 0.23 + vec2(0.5, 0.1)).rgb;
        diffuseColor.rgb *= mix(mix(la, lb, 0.3), mix(ma, mb, 0.35), vMoss);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (1.0 - vMoss);'));
  });
  mat.stem = patch(new THREE.MeshStandardMaterial({ color: '#e8e0cc', vertexColors: true, roughness: 0.7 }), 'stem', addFade);
  // 發光蕈傘：讓每個實例的顏色也影響自發光，傘下的菌褶比較暗
  mat.cap = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.5, vertexColors: true }), 'cap', s => {
    addFade(s);
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_COLOR
        totalEmissiveRadiance *= vColor;
      #endif`);
  });
  mat.crystal = new THREE.MeshStandardMaterial({ color: '#1b4b6a', emissive: '#5fd8ff', emissiveIntensity: 1.1, roughness: 0.15, metalness: 0.1, flatShading: true });
  mat.shaft = new THREE.ShaderMaterial({
    uniforms: { uTime: timeU },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float edge=pow(abs(dot(vN,vV)),2.2); float len=smoothstep(0.0,0.3,vUv.y)*smoothstep(1.0,0.55,vUv.y);
        float fl=0.75+0.25*sin(uTime*0.7+vUv.y*6.0);
        gl_FragColor=vec4(vec3(0.55,0.72,1.0), edge*len*fl*0.12); }`,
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
    const lt = lightTree(5);
    geo.ltTrunk = lt.bark; geo.ltLeaves = lt.leaves;
    geo.ltRing = new THREE.RingGeometry(3.6, 4.0, 48).rotateX(-Math.PI / 2);
    mat.ltTrunk = new THREE.MeshStandardMaterial({ map: Bk.map, normalMap: Bk.normal, color: '#fff1cc', emissive: '#b8782a', emissiveIntensity: 0.32, emissiveMap: Bk.map, roughness: 0.55, vertexColors: true });
    mat.ltLeaves = foliageMaterial(atlas, true);
    mat.ltRing = new THREE.MeshBasicMaterial({ color: '#ffcf6a', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  }
  mat.swarm = fireflyMaterial('#d8ff7a', 0.26);
  mat.sparkle = fireflyMaterial('#ffd77a', 0.22);
  A = { geo, mat, tex: { G, Bk, Rk, atlas } };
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
  old(x, z) { return smoothstep(0.12, 0.5, this.wN(x * 0.0062 + 3.1, z * 0.0062 - 7.7)); }
  fir(x, z) { return smoothstep(0.1, 0.45, -this.wN(x * 0.0062 + 3.1, z * 0.0062 - 7.7)); }
  ruin(x, z) { return smoothstep(0.2, 0.55, this.rN(x * 0.0072 - 11, z * 0.0072 + 5)); }
  glow(x, z) { return smoothstep(0.12, 0.5, this.cN(x * 0.008, z * 0.008) * 0.8 - this.wN(x * 0.0062 + 3.1, z * 0.0062 - 7.7) * 0.4); }
  height(x, z) {
    let h = fbm(this.hN, x * 0.014, z * 0.014, 4) * 7 + this.dN(x * 0.06, z * 0.06) * 0.6;
    const d = Math.hypot(x, z);
    if (d < 18) h = lerp(h, 0.35 + this.dN(x * 0.1, z * 0.1) * 0.15, smoothstep(18, 7, d));
    return h;
  }
  floor(x, z) { return this.height(x, z); }
  normal(x, z, out) {
    const e = 0.6;
    return out.set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e)).normalize();
  }
  biomeOf(cx, cz) {
    if (cx === 0 && cz === 0) return 'heart';
    let o = 0, f = 0, r = 0, g = 0;
    for (const [ox, oz] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) {
      const x = (cx + ox) * CHUNK, z = (cz + oz) * CHUNK; o += this.old(x, z); f += this.fir(x, z); r += this.ruin(x, z); g += this.glow(x, z);
    }
    if (o / 5 > 0.45) return 'grove';
    if (r / 5 > 0.42) return 'ruins';
    if (g / 5 > 0.38) return 'glade';
    if (f / 5 > 0.45) return 'firs';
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

  // 畫質改變時：葉子要不要投影
  setQuality(q) {
    this.q = q;
    for (const ch of this.chunks.values()) ch.group.traverse(o => { if (o.userData.leaf) o.castShadow = q >= 1; });
  }

  /* 生成一個區塊 */
  generate(cx, cz, animate = false) {
    const key = keyOf(cx, cz);
    if (this.chunks.has(key)) return this.chunks.get(key);
    const biome = this.biomeOf(cx, cz), plan = PLAN[biome], { geo, mat } = this.A;
    const rng = mulberry32(hash2(this.seed, cx, cz));
    const ch = { cx, cz, key, biome, name: this.nameOf(cx, cz), ring: this.ring(cx, cz), group: new THREE.Group(), colliders: [], spawns: [], enemyTarget: 0, rise: animate ? 0 : 1, crystals: [], swarms: [] };
    const x0 = cx * CHUNK - CHUNK / 2, z0 = cz * CHUNK - CHUNK / 2;

    // 擺放（先決定位置，地面才能在樹根附近畫上陰影與苔蘚）
    const occ = [], trunks = [];
    const clear = biome === 'heart' ? 10 : 0;
    const place = (r, o = {}) => {
      for (let k = 0; k < 14; k++) {
        const x = x0 + rand(rng, 1, CHUNK - 1), z = z0 + rand(rng, 1, CHUNK - 1), h = this.height(x, z);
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
    const tree = (name, n, r, s0, s1, col, o = {}) => {
      for (let i = 0; i < n; i++) {
        const p = place(r, o); if (!p) continue;
        const s = rand(rng, s0, s1), v = (rng() * (o.variants || 1)) | 0;
        add(name + v, { x: p.x, y: p.h - (o.sink ?? 0.2), z: p.z, ry: rng() * 6.28, rz: o.tilt ? rand(rng, -o.tilt, o.tilt) : 0, sx: s, sy: s * rand(rng, 0.92, 1.12), sz: s, c: tint(0.22, o.hue || 0) });
        if (col) { ch.colliders.push({ x: p.x, z: p.z, r: col * s }); trunks.push({ x: p.x, z: p.z, r: col * s, big: name === 'giant' || name === 'giantMoss' }); }
      }
    };
    const giantName = biome === 'grove' ? 'giantMoss' : 'giant';
    tree(giantName, plan.giant, 4.2, 0.85, 1.2, 1.25, { pad: 5 });
    tree('oak', plan.oak, 2.4, 0.85, 1.35, 0.5, { pad: 2 });
    tree('fir', plan.fir, 2.0, 0.8, 1.25, 0.45, { pad: 2 });
    tree('sap', plan.sap, 1.0, 0.8, 1.4, 0.16, { variants: 1, pad: 1, sink: 0.05 });
    tree('dead', plan.dead, 1.4, 0.8, 1.3, 0.42, { variants: 1, tilt: 0.06 });
    for (let i = 0; i < plan.log; i++) {
      const p = place(2.8); if (!p) continue;
      const s = rand(rng, 0.8, 1.15), ry = rng() * 6.28;
      add('log', { x: p.x, y: p.h - 0.12, z: p.z, ry, sx: s, c: tint(0.2) });
      for (const k of [-1.7, 0, 1.7]) ch.colliders.push({ x: p.x + Math.cos(ry) * k * s, z: p.z - Math.sin(ry) * k * s, r: 0.45 * s });
    }
    for (let i = 0; i < plan.stump; i++) { const p = place(1.0); if (!p) continue; const s = rand(rng, 0.7, 1.3); add('stump', { x: p.x, y: p.h - 0.1, z: p.z, ry: rng() * 6.28, sx: s, c: tint(0.2) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.55 * s }); trunks.push({ x: p.x, z: p.z, r: 0.5 * s }); }
    for (let i = 0; i < plan.rock; i++) { const p = place(1.6); if (!p) continue; const s = rand(rng, 0.5, 1.9); add('rock', { x: p.x, y: p.h - 0.08 * s, z: p.z, ry: rng() * 6.28, rx: rand(rng, -0.15, 0.15), sx: s, sy: s * rand(rng, 0.6, 1.0), sz: s * rand(rng, 0.8, 1.2), c: tint(0.25) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.85 * s }); trunks.push({ x: p.x, z: p.z, r: 0.7 * s }); }
    for (let i = 0; i < plan.pillar; i++) { const p = place(1.6); if (!p) continue; const broken = rng() < 0.45; add('pillar', { x: p.x, y: p.h - 0.2, z: p.z, ry: rng() * 6.28, rz: rand(rng, -0.06, 0.06), sx: 1, sy: broken ? rand(rng, 0.3, 0.6) : rand(rng, 0.85, 1.1), sz: 1, c: tint(0.2) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.85 }); trunks.push({ x: p.x, z: p.z, r: 0.8 }); }
    for (let i = 0; i < plan.block; i++) { const p = place(1.2); if (!p) continue; const s = rand(rng, 0.6, 1.3); add('block', { x: p.x, y: p.h - 0.2, z: p.z, ry: rng() * 6.28, rx: rand(rng, -0.15, 0.15), rz: rand(rng, -0.2, 0.2), sx: s, c: tint(0.25) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.75 * s }); }
    for (let i = 0; i < plan.big; i++) { const p = place(1.8); if (!p) continue; const s = rand(rng, 5.5, 10); const ry = rng() * 6.28, lean = rand(rng, -0.12, 0.12); const hue = pick(rng, ['#4ff0e0', '#6fb8ff', '#b98cff']); add('stem', { x: p.x, y: p.h - 0.1, z: p.z, ry, rz: lean, sx: s, c: tint(0.2) }); add('cap', { x: p.x, y: p.h - 0.1, z: p.z, ry, rz: lean, sx: s, c: new THREE.Color(hue) }); ch.colliders.push({ x: p.x, z: p.z, r: 0.07 * s + 0.2 }); }
    for (let i = 0; i < plan.bush; i++) { const p = place(0.9, { pad: -3 }); if (!p) continue; const s = rand(rng, 0.7, 1.4); add('bush', { x: p.x, y: p.h - 0.15, z: p.z, ry: rng() * 6.28, sx: s, sy: s * rand(rng, 0.8, 1.1), c: tint(0.3) }); }
    for (let i = 0; i < plan.mush; i++) {
      // 小蘑菇成群出現
      const p = place(0.5, { pad: -6 }); if (!p) continue;
      const hue = biome === 'glade' ? pick(rng, ['#4ff0e0', '#6fb8ff', '#b98cff', '#6fffb0']) : pick(rng, ['#4ff0e0', '#ffb36b', '#6fb8ff']);
      const n = 1 + Math.floor(rng() * 4);
      for (let k = 0; k < n; k++) {
        const x = p.x + rand(rng, -0.6, 0.6), z = p.z + rand(rng, -0.6, 0.6), y = this.height(x, z), s = rand(rng, 0.8, 2.1), ry = rng() * 6.28, rz = rand(rng, -0.25, 0.25);
        add('stem', { x, y, z, ry, rz, sx: s, c: tint(0.2) }); add('cap', { x, y, z, ry, rz, sx: s, c: new THREE.Color(hue) });
      }
    }
    // 蕨類喜歡長在樹根旁
    for (let i = 0; i < plan.fern; i++) {
      let x, z;
      if (trunks.length && rng() < 0.55) { const t = pick(rng, trunks), a = rng() * 6.28, d = t.r + rand(rng, 0.5, 2.2); x = t.x + Math.cos(a) * d; z = t.z + Math.sin(a) * d; }
      else { x = x0 + rng() * CHUNK; z = z0 + rng() * CHUNK; }
      if (x < x0 || x > x0 + CHUNK || z < z0 || z > z0 + CHUNK || (clear && Math.hypot(x, z) < clear - 2)) continue;
      const s = rand(rng, 0.7, 1.5);
      add('fern', { x, y: this.height(x, z) - 0.05, z, ry: rng() * 6.28, sx: s, sy: s * rand(rng, 0.8, 1.15), c: tint(0.3, -0.03) });
    }
    const grassN = Math.floor(plan.grass * (this.q ? 1 : 0.6));
    const gt = TINT[biome];
    for (let i = 0; i < grassN; i++) {
      const x = x0 + rng() * CHUNK, z = z0 + rng() * CHUNK;
      let near = false; for (const t of trunks) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (t.r + 0.3) ** 2) { near = true; break; }
      if (near) continue;
      const s = rand(rng, 0.6, 1.3), v = 0.72 + rng() * 0.45;
      add('grass', { x, y: this.height(x, z) - 0.04, z, ry: rng() * 6.28, sx: s, sy: s * rand(rng, 0.8, 1.3), c: new THREE.Color(gt[0] * v, gt[1] * v, gt[2] * v * 0.9) });
    }

    // 地形網格：頂點直接用世界座標，法線由解析高度求得，所以接縫無光照斷層
    const tg = new THREE.PlaneGeometry(CHUNK, CHUNK, SEG, SEG); tg.rotateX(-Math.PI / 2);
    const P = tg.attributes.position, N = tg.attributes.normal, UV = tg.attributes.uv;
    const col = new Float32Array(P.count * 3), moss = new Float32Array(P.count);
    const nrm = new THREE.Vector3(), c = new THREE.Color(), gold = new THREE.Color(1.25, 1.1, 0.7), blue = new THREE.Color(0.75, 1.0, 1.2);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) + cx * CHUNK, z = P.getZ(i) + cz * CHUNK, h = this.height(x, z);
      P.setXYZ(i, x, h, z); UV.setXY(i, x / 4, z / 4);
      this.normal(x, z, nrm); N.setXYZ(i, nrm.x, nrm.y, nrm.z);
      let ao = 1, mb = 0;
      for (const t of trunks) {
        const d2 = (t.x - x) ** 2 + (t.z - z) ** 2, rr = (t.r * 2.3) ** 2;
        if (d2 < rr * 5) { ao *= 1 - 0.5 * Math.exp(-d2 / rr); mb = Math.max(mb, 0.55 * Math.exp(-d2 / (rr * 1.6))); }
        if (t.big) ao *= 1 - 0.18 * Math.exp(-d2 / 49);
      }
      let m = 0.32 + 0.45 * this.dN(x * 0.045, z * 0.045) + 0.2 * this.cN(x * 0.21, z * 0.21) + MOSSB[biome] + mb - smoothstep(0.08, 0.3, 1 - nrm.y);
      if (clear) m -= smoothstep(13, 6, Math.hypot(x, z)) * 0.3;
      moss[i] = clamp(m, 0, 1);
      c.setRGB(gt[0], gt[1], gt[2]).lerp(blue, this.glow(x, z) * 0.4).multiplyScalar(ao);
      const d = Math.hypot(x, z); if (d < 12) c.lerp(gold, smoothstep(12, 3, d) * 0.4);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    tg.setAttribute('moss', new THREE.BufferAttribute(moss, 1));
    tg.computeBoundingSphere();
    const terrain = new THREE.Mesh(tg, mat.ground); terrain.receiveShadow = true; ch.group.add(terrain);

    const dummy = new THREE.Object3D();
    const build = (name, g, m, o = {}) => {
      const L = lists[name]; if (!L || !L.length || !g) return;
      const im = new THREE.InstancedMesh(g, m, L.length);
      L.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z); dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
        dummy.scale.set(it.sx, it.sy ?? it.sx, it.sz ?? it.sx); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix); if (it.c) im.setColorAt(i, it.c);
      });
      im.castShadow = o.cast ?? true; im.receiveShadow = true;
      if (o.leaf) { im.userData.leaf = true; im.castShadow = this.q >= 1; }
      im.computeBoundingSphere();
      ch.group.add(im);
    };
    for (const name of ['giant', 'giantMoss', 'oak', 'fir', 'sap', 'dead']) geo[name].forEach((v, i) => {
      build(name + i, v.bark, mat.bark);
      build(name + i, v.leaves, mat.leaf, { leaf: true });
    });
    build('log', geo.log, mat.bark, { cast: false }); build('stump', geo.stump, mat.bark, { cast: false });
    build('rock', geo.rock, mat.rock); build('pillar', geo.pillar, mat.rock); build('block', geo.block, mat.rock);
    build('bush', geo.bush, mat.leaf, { cast: false }); build('fern', geo.fern, mat.leaf, { cast: false }); build('grass', geo.grass, mat.leaf, { cast: false });
    build('stem', geo.stem, mat.stem, { cast: false }); build('cap', geo.cap, mat.cap, { cast: false });

    // 月光光柱（同一區塊的合併成一個網格）
    const up = new THREE.Vector3(0, 1, 0), shafts = [], q = new THREE.Quaternion().setFromUnitVectors(up, MOON_DIR);
    for (let i = 0; i < plan.shaft; i++) {
      const p = place(2.5); if (!p) continue;
      const v = new THREE.Vector3(p.x, p.h, p.z).addScaledVector(MOON_DIR, 15);
      shafts.push(geo.shaft.clone().applyMatrix4(new THREE.Matrix4().compose(v, q, new THREE.Vector3(1, 1, 1))));
    }
    if (shafts.length) { const m = new THREE.Mesh(mergeGeometries(shafts), mat.shaft); m.renderOrder = 2; ch.group.add(m); shafts.forEach(g => g.dispose()); }

    // 可收集螢光的東西：水晶、螢火蟲群
    for (let i = 0; i < plan.crystal; i++) {
      let p = place(1.4, { pad: 2 });
      if (!p && biome === 'heart') { const a = rng() * 6.28; p = { x: Math.cos(a) * 13, z: Math.sin(a) * 13 }; p.h = this.height(p.x, p.z); occ.push({ x: p.x, z: p.z, r: 1.4 }); }
      if (!p) continue;
      const g = new THREE.Group(); g.position.set(p.x, p.h - 0.1, p.z); g.rotation.y = rng() * 6.28;
      const m = new THREE.Mesh(geo.crystal, mat.crystal); m.castShadow = true; g.add(m);
      const glow = glowSprite('#6fe6ff', 3.2, 0.28); glow.position.y = 0.8; g.add(glow);
      const cl = { x: p.x, z: p.z, r: 0.7 };
      const cr = { x: p.x, z: p.z, y: p.h, group: g, mesh: m, hp: 3, alive: true, regrow: 0, shake: 0, col: cl, chunk: ch };
      ch.colliders.push(cl); ch.crystals.push(cr); this.crystals.push(cr); ch.group.add(g);
    }
    for (let i = 0; i < plan.swarm; i++) {
      const p = place(1.0, { pad: 1 }); if (!p) continue;
      const pts = new THREE.Points(fireflyGeometry(26, 1.3, 0.4, 2.4, rng), mat.swarm);
      pts.position.set(p.x, p.h, p.z);
      const sw = { x: p.x, z: p.z, y: p.h, points: pts, alive: true, regrow: 0, chunk: ch };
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
      const p = new THREE.Mesh(new THREE.PlaneGeometry(CHUNK + 0.4, 40, 1, 1), m);
      p.position.set(dx * l * 1.6, 14, dz * l * 1.6);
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
      ch.group.visible = ex * ex + ez * ez < 66 * 66;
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
