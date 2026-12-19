// 暗影生物、暗球彈幕、掉落的螢光球
// 三種怪物都用骨架綁定：史萊姆會晃、暗靈的衣襬會飄、腐根獸是有關節的四腳獸；倒下時會從邊緣化成光點消散
import * as THREE from 'three';
import { damp, dampAngle, clamp, rand, angleDiff } from './util.js';
import { glowSprite, timeU } from './fx.js';
import { barkTextures } from './textures.js';
import { Rig, T, lathe, taper, smooth, spring } from './rig.js';

const TYPES = {
  slime: { hp: 3, r: 0.55, speed: 4.6, aggro: 13, drop: [2, 2], dmg: 1, name: '暗影史萊姆' },
  wraith: { hp: 4, r: 0.5, speed: 3.2, aggro: 18, drop: [3, 2], dmg: 2, name: '暗靈' },
  brute: { hp: 12, r: 1.1, speed: 2.4, aggro: 15, drop: [5, 3], dmg: 3, name: '腐根獸' },
};
const SIDES = [[-1, 'R'], [1, 'L']];
const ns = m => { m.userData.noShadow = true; return m; };

/* ---------- 材質：每隻怪物共用一組消散參數 ---------- */
const NOISE = `
float eh3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float evn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(eh3(i), eh3(i + vec3(1,0,0)), f.x), mix(eh3(i + vec3(0,1,0)), eh3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(eh3(i + vec3(0,0,1)), eh3(i + vec3(1,0,1)), f.x), mix(eh3(i + vec3(0,1,1)), eh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
function emat(o, key, U, hook = {}) {
  const m = new THREE.MeshStandardMaterial(o);
  m.userData.baseEm = m.emissive.clone(); m.userData.baseEI = m.emissiveIntensity;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uDis: U.dis, uTime: timeU, uSeed: U.seed, uWob: U.wob });
    s.vertexShader = 'varying vec3 vDW;\nuniform float uTime; uniform float uSeed; uniform float uWob;\n' + (hook.vhead || '') + s.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (hook.vert || ''))
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = 'varying vec3 vDW;\nuniform float uDis; uniform float uTime; uniform float uSeed;\n' + NOISE + (hook.fhead || '') + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float dn = evn(vDW * 5.0) * 0.65 + evn(vDW * 13.0) * 0.35, dcut = uDis * 1.15 - 0.05;
        if (dn < dcut) discard;
        ${hook.frag0 || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.75, 0.45, 1.0) * 3.0 * (1.0 - smoothstep(0.0, 0.06, dn - dcut)) * step(0.001, uDis);
        ${hook.frag || ''}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
// 史萊姆：表面會像果凍一樣晃，邊緣透出紫光
const SLIME_HOOK = {
  vert: `{ float w = sin(uTime * 7.0 + position.y * 9.0 + uSeed) * 0.6 + sin(uTime * 11.0 + position.x * 8.0 + position.z * 6.0 + uSeed) * 0.4;
    transformed += normal * w * uWob * 0.05 * smoothstep(0.05, 0.3, position.y); }`,
  frag: 'totalEmissiveRadiance += vec3(0.55, 0.22, 1.0) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5) * 0.7;',
};
// 暗靈的長袍：越往下擺動越大，下襬化成煙
const ROBE_HOOK = {
  vhead: 'varying float vHem;\n', fhead: 'varying float vHem;\n',
  vert: `{ float k = clamp((0.25 - position.y) / 1.0, 0.0, 1.0); vHem = clamp((-0.2 - position.y) / 0.55, 0.0, 1.0);
    float ph = uTime * 3.0 + uSeed;
    transformed.x += sin(ph + position.y * 6.0 + position.z * 5.0) * 0.07 * k * k;
    transformed.z += cos(ph * 0.9 + position.y * 5.0 + position.x * 5.0) * 0.09 * k * k; }`,
  frag0: 'if (vHem > 0.0) { float hn = evn(vec3(vDW.x * 7.0, vDW.y * 2.5 + uTime * 1.2, vDW.z * 7.0)); if (hn < vHem * 0.95 - 0.12) discard; }',
  frag: 'totalEmissiveRadiance += vec3(0.28, 0.1, 0.5) * vHem * 0.9;',
};

let BARK = null;
function barkTex() { if (!BARK) { BARK = barkTextures(); BARK.map.repeat.set(3, 2); BARK.normal.repeat.set(3, 2); } return BARK; }

function eyeLid(R, mat, bone, r, sc) {
  // 眼皮：以眼睛頂端為支點，縮放 y 就能開闔
  R.add(new THREE.SphereGeometry(r, 16, 10), mat, bone, T(0, -r * sc[1], 0, 0, 0, 0, sc[0], sc[1], sc[2]));
}

/* ---------- 暗影史萊姆 ---------- */
function buildSlime(U) {
  const R = new Rig();
  const body = emat({ color: '#221034', roughness: 0.12, metalness: 0, emissive: '#2a0d45', emissiveIntensity: 0.4, transparent: true, opacity: 0.9 }, 'slime', U, SLIME_HOOK);
  const core = ns(emat({ color: '#000000', emissive: '#a050ff', emissiveIntensity: 2.4, roughness: 0.4 }, 'en', U));
  const eyeM = ns(emat({ color: '#07040c', roughness: 0.08, metalness: 0.3 }, 'en', U));
  const iris = ns(emat({ color: '#000000', emissive: '#ffa040', emissiveIntensity: 2.6 }, 'en', U));
  const hi = ns(emat({ color: '#000000', emissive: '#ffffff', emissiveIntensity: 1.4 }, 'en', U));
  const mouthM = ns(emat({ color: '#12030f', roughness: 0.9 }, 'en', U));
  const tooth = ns(emat({ color: '#e9dcc4', roughness: 0.5 }, 'en', U));

  R.bone('body', null, 0, 0, 0);
  R.bone('face', 'body', 0, 0.52, 0.5);
  R.bone('mouth', 'face', 0, -0.17, 0.035);
  R.bone('core', 'body', 0, 0.36, -0.08);
  for (let i = 0; i < 3; i++) R.bone('bub' + i, 'body', 0, 0.3, 0);
  for (const [s, S] of SIDES) {
    R.bone('ear' + S, 'body', s * 0.25, 0.8, -0.06);
    R.bone('eye' + S, 'face', s * 0.17, 0.04, 0);
    R.bone('lid' + S, 'face', s * 0.17, 0.04 + 0.115, -0.002);
  }
  // 身體：底部壓平、稍微外擴的水滴形
  const g = new THREE.SphereGeometry(0.58, 40, 28), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i) * 0.82, z = p.getZ(i);
    const k = 1 + 0.1 * smooth(0.2, -0.4, y);
    if (y < -0.3) y = -0.3 + (y + 0.3) * 0.3;
    p.setXYZ(i, x * k, y + 0.46, z * k);
  }
  g.computeVertexNormals();
  R.add(g, body, 'body');
  R.add(new THREE.SphereGeometry(0.14, 18, 14), core, 'core');
  for (let i = 0; i < 3; i++) R.add(new THREE.SphereGeometry(0.04, 8, 6), core, 'bub' + i);
  for (const [s, S] of SIDES) {
    const eg = new THREE.ConeGeometry(0.1, 0.32, 12, 4); eg.translate(0, 0.16, 0);
    { const q = eg.attributes.position; for (let i = 0; i < q.count; i++) { const y = q.getY(i); q.setZ(i, q.getZ(i) - y * y * 0.9); } eg.computeVertexNormals(); }
    R.add(eg, body, 'ear' + S, T(0, 0, 0, -0.15, 0, -s * 0.5));
    R.add(new THREE.SphereGeometry(0.1, 16, 12), eyeM, 'eye' + S, T(0, 0, 0, 0, 0, 0, 0.9, 1.15, 0.5));
    R.add(new THREE.SphereGeometry(0.06, 14, 10), iris, 'eye' + S, T(0, -0.005, 0.028, 0, 0, 0, 0.85, 1.1, 0.4));
    R.add(new THREE.CapsuleGeometry(0.012, 0.05, 3, 6), eyeM, 'eye' + S, T(0, -0.005, 0.05));
    R.add(new THREE.SphereGeometry(0.018, 8, 6), hi, 'eye' + S, T(0.03, 0.04, 0.05));
    eyeLid(R, body, 'lid' + S, 0.105, [0.92, 1.18, 0.56]);
  }
  R.add(new THREE.SphereGeometry(0.12, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mouthM, 'mouth', T(0, 0, 0, 0, 0, 0, 1, 0.6, 0.35));
  for (const s of [-1, 1]) R.add(new THREE.ConeGeometry(0.018, 0.05, 6), tooth, 'mouth', T(s * 0.05, -0.02, 0.03, Math.PI));
  R.build({ cull: 1.6 });
  const glow = glowSprite('#9b4bff', 1.2, 0.25); R.b.core.add(glow);
  return { g: R.root, R, b: R.b, mats: [body], eyeMat: iris, glow };
}

/* ---------- 暗靈 ---------- */
function buildWraith(U) {
  const R = new Rig();
  const robe = emat({ color: '#17121f', roughness: 0.95, emissive: '#1b0f2e', emissiveIntensity: 0.5, side: THREE.DoubleSide }, 'robe', U, ROBE_HOOK);
  const voidM = ns(emat({ color: '#000000', roughness: 1 }, 'en', U));
  const eyeM = ns(emat({ color: '#000000', emissive: '#7ff0ff', emissiveIntensity: 3 }, 'en', U));
  const boneM = emat({ color: '#b9b0c8', roughness: 0.55, emissive: '#1a0f2a', emissiveIntensity: 0.5 }, 'en', U);
  const orbM = ns(emat({ color: '#000000', emissive: '#c58bff', emissiveIntensity: 3.2 }, 'en', U));

  R.bone('torso', null, 0, 0.3, 0);
  R.bone('chest', 'torso', 0, 0.5, 0);
  R.bone('head', 'chest', 0, 0.22, 0.03);
  R.bone('tip', 'head', 0, 0.2, -0.22);
  R.bone('orb', 'chest', 0, -0.05, 0.5);
  for (const [s, S] of SIDES) {
    R.bone('sh' + S, 'chest', s * 0.3, 0.03, 0).rotation.order = 'YXZ';
    R.bone('el' + S, 'sh' + S, 0, -0.3, 0);
    R.bone('ha' + S, 'el' + S, 0, -0.28, 0);
    for (let i = 0; i < 3; i++) R.bone('f' + S + i, 'ha' + S, (i - 1) * 0.035, -0.06, 0.02);
    R.bone('f' + S + '3', 'ha' + S, -s * 0.045, -0.02, 0.03);
  }
  // 長袍：下襬參差不齊
  const rg = lathe([[0.66, -0.95], [0.6, -0.75], [0.5, -0.45], [0.4, -0.15], [0.33, 0.15], [0.3, 0.4], [0.24, 0.58], [0.14, 0.68]], 30);
  { const q = rg.attributes.position; for (let i = 0; i < q.count; i++) { const y = q.getY(i); if (y < -0.9) { const a = Math.atan2(q.getZ(i), q.getX(i)); q.setY(i, y - Math.abs(Math.sin(a * 5 + 1.3)) * 0.22 - Math.abs(Math.sin(a * 11)) * 0.08); } } rg.computeVertexNormals(); }
  R.add(rg, robe, 'torso', null, p => { const k = smooth(0.15, 0.5, p.y); return [['torso', 1 - k], ['chest', k]]; });
  // 披肩
  const mg = lathe([[0.45, -0.2], [0.43, -0.1], [0.34, 0.04], [0.2, 0.14], [0.1, 0.18]], 30);
  { const q = mg.attributes.position; for (let i = 0; i < q.count; i++) { const y = q.getY(i); if (y < -0.15) { const a = Math.atan2(q.getZ(i), q.getX(i)); q.setY(i, y - Math.abs(Math.sin(a * 6)) * 0.1); } } mg.computeVertexNormals(); }
  R.add(mg, robe, 'chest', T(0, 0.02, 0));
  // 背後垂下的布條
  [[2.4, 0.75], [3.1, 0.9], [3.9, 0.7], [0.6, 0.6], [5.5, 0.65]].forEach(([a, l]) => {
    const sg = new THREE.PlaneGeometry(0.12, l, 1, 6); sg.translate(0, -l / 2, 0);
    R.add(sg, robe, 'torso', T(Math.sin(a) * 0.5, -0.55, Math.cos(a) * 0.5, 0, a, 0));
  });
  // 兜帽、尖角、黑洞般的臉、斜吊的眼睛
  R.add(new THREE.SphereGeometry(0.33, 24, 16, Math.PI / 2 + 0.75, Math.PI * 2 - 1.5, 0, Math.PI * 0.72), robe, 'head', T(0, 0.02, -0.02));
  const tg = new THREE.ConeGeometry(0.14, 0.45, 12, 4); tg.translate(0, 0.225, 0);
  { const q = tg.attributes.position; for (let i = 0; i < q.count; i++) { const y = q.getY(i); q.setZ(i, q.getZ(i) - y * y * 0.5); } tg.computeVertexNormals(); }
  R.add(tg, robe, 'tip', T(0, 0, 0, -1.9));
  R.add(new THREE.SphereGeometry(0.27, 18, 14), voidM, 'head', T(0, -0.01, 0.02, 0, 0, 0, 1, 1.05, 0.95));
  for (const s of [-1, 1]) R.add(new THREE.SphereGeometry(0.045, 12, 8), eyeM, 'head', T(s * 0.1, 0.02, 0.26, 0, 0, s * 0.35, 1.5, 0.55, 0.5));
  // 袖子跨過手肘
  for (const [s, S] of SIDES) {
    R.add(lathe([[0.2, -0.62], [0.16, -0.55], [0.12, -0.4], [0.1, -0.25], [0.09, -0.1], [0.085, 0.02], [0.05, 0.07], [0, 0.08]], 14), robe, 'sh' + S, null,
      p => { const k = smooth(-0.22, -0.38, p.y); return [['sh' + S, 1 - k], ['el' + S, k]]; });
    // 骨爪
    R.add(new THREE.SphereGeometry(0.06, 12, 8), boneM, 'ha' + S, T(0, -0.03, 0.01, 0, 0, 0, 1, 0.7, 1.1));
    const fg = taper([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.09, 0.02), new THREE.Vector3(0, -0.17, 0.07)], [0.016, 0.012, 0.002], 6);
    for (let i = 0; i < 3; i++) R.add(fg, boneM, 'f' + S + i);
    R.add(fg, boneM, 'f' + S + '3', T(0, 0, 0, 0, 0, 0, 0.8, 0.7, 0.8));
  }
  R.add(new THREE.SphereGeometry(0.16, 16, 12), orbM, 'orb');
  R.build({ cull: 1.6 });
  for (const s of [-1, 1]) { const gs = glowSprite('#7ff0ff', 0.4, 0.7); gs.position.set(s * 0.1, 0.02, 0.28); R.b.head.add(gs); }
  const orbGlow = glowSprite('#b066ff', 1.6, 0.9); R.b.orb.add(orbGlow);
  const aura = glowSprite('#8a5cff', 2.6, 0.3); aura.position.y = 0.1; R.b.torso.add(aura);
  return { g: R.root, R, b: R.b, mats: [robe, boneM], eyeMat: eyeM, orbM };
}

/* ---------- 腐根獸 ---------- */
// 軀幹表面高度（放苔蘚、蘑菇、枝條用）
function bruteShape(x, y, z) {
  const f = smooth(-0.7, 0.45, z);
  const rx = 0.5 + 0.28 * f, ry = 0.4 + 0.22 * f;
  let yy = y * ry; if (y > 0) yy *= 1 + 0.28 * Math.exp(-(((z - 0.25) / 0.4) ** 2)); else yy *= 0.85;
  const cy = 0.98 + 0.14 * smooth(-0.8, 0.6, z);
  const n = Math.sin(x * 7.1 + z * 3.3) * 0.035 + Math.sin(z * 9.7 - y * 5.1) * 0.03 + Math.sin(x * 13 + y * 11) * 0.015;
  return [x * rx * (1 + n), cy + yy * (1 + n), -0.12 + z * 0.88];
}
function bruteTop(mx, mz) {
  const z = (mz + 0.12) / 0.88, f = smooth(-0.7, 0.45, z), rx = 0.5 + 0.28 * f, x = clamp(mx / rx, -0.95, 0.95);
  const y = Math.sqrt(Math.max(0, 1 - x * x - z * z));
  return bruteShape(x, y, z)[1];
}
function bruteBelly(mx, mz) {
  const z = (mz + 0.12) / 0.88, f = smooth(-0.7, 0.45, z), rx = 0.5 + 0.28 * f, x = clamp(mx / rx, -0.95, 0.95);
  const y = -Math.sqrt(Math.max(0, 1 - x * x - z * z));
  return bruteShape(x, y, z)[1];
}

function buildBrute(U) {
  const R = new Rig();
  const bk = barkTex();
  const bark = emat({ color: '#6f5d4c', map: bk.map, normalMap: bk.normal, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.95, emissive: '#1a0a04', emissiveIntensity: 0.4 }, 'en', U);
  const moss = emat({ color: '#3b5a2a', roughness: 1, emissive: '#0a1404', emissiveIntensity: 0.3 }, 'en', U);
  const capM = ns(emat({ color: '#4a2a10', emissive: '#ff9a3a', emissiveIntensity: 1.6, roughness: 0.6 }, 'en', U));
  const stem = ns(emat({ color: '#d8c9a8', roughness: 0.6 }, 'en', U));
  const eyeM = ns(emat({ color: '#000000', emissive: '#ff6a2a', emissiveIntensity: 3 }, 'en', U));
  const ember = ns(emat({ color: '#2a0a02', emissive: '#ff5a1a', emissiveIntensity: 0.6, roughness: 1 }, 'en', U));
  const dark = ns(emat({ color: '#0b0705', roughness: 1 }, 'en', U));
  const horn = ns(emat({ color: '#2a1d14', roughness: 0.6 }, 'en', U));

  R.bone('hips', null, 0, 0.95, -0.5);
  R.bone('chest', 'hips', 0, 0.22, 0.72);
  R.bone('neck', 'chest', 0, -0.02, 0.5);
  R.bone('head', 'neck', 0, -0.12, 0.28);
  R.bone('jaw', 'head', 0, -0.1, -0.05);
  R.bone('halo', 'head', 0, 0.62, -0.1);
  for (const [s, S] of SIDES) {
    R.bone('fs' + S, 'chest', s * 0.6, -0.12, 0.12);
    R.bone('fe' + S, 'fs' + S, s * 0.05, -0.45, -0.05);
    R.bone('fw' + S, 'fe' + S, 0, -0.42, 0.06);
    R.bone('hh' + S, 'hips', s * 0.42, -0.08, -0.05);
    R.bone('hk' + S, 'hh' + S, 0, -0.36, 0.14);
    R.bone('ha' + S, 'hk' + S, 0, -0.33, -0.14);
  }
  R.bone('t0', 'hips', 0, 0.02, -0.42); R.bone('t1', 't0', 0, -0.1, -0.22); R.bone('t2', 't1', 0, -0.12, -0.2);
  const TN = [[0.26, -0.05], [-0.24, 0.12], [0.1, 0.3], [-0.12, -0.25]];
  TN.forEach(([x, z], i) => R.bone('tn' + i, 'chest', x, bruteBelly(x, z) - 1.17 + 0.04, z - 0.22));
  // 角色座標下的剛性零件
  const M = (geo, mat, bone, m) => R.add(geo, mat, bone, m, () => [[bone, 1]], true);
  const onBack = z => z > -0.2 ? 'chest' : 'hips';

  // 軀幹：前高後低、肩上隆起，跨胸臀兩根骨頭
  const tg = new THREE.SphereGeometry(1, 40, 26); tg.rotateX(Math.PI / 2);
  { const q = tg.attributes.position; for (let i = 0; i < q.count; i++) { const [x, y, z] = bruteShape(q.getX(i), q.getY(i), q.getZ(i)); q.setXYZ(i, x, y, z); } tg.computeVertexNormals(); }
  R.add(tg, bark, 'hips', null, p => { const k = smooth(-0.45, 0.15, p.z); return [['hips', 1 - k], ['chest', k]]; }, true);
  R.add(new THREE.SphereGeometry(0.34, 18, 14), bark, 'neck', T(0, 0.02, -0.05, 0, 0, 0, 1.1, 0.9, 1));

  // 頭：粗眉骨、長吻、深陷發光的眼睛、鹿角般的枝條
  R.add(new THREE.SphereGeometry(0.4, 24, 16), bark, 'head', T(0, 0.05, 0.08, 0, 0, 0, 1.05, 0.8, 1.1));
  R.add(new THREE.CapsuleGeometry(0.1, 0.42, 4, 10), bark, 'head', T(0, 0.2, 0.33, 0, 0, Math.PI / 2));
  R.add(new THREE.SphereGeometry(0.27, 20, 14), bark, 'head', T(0, -0.05, 0.42, 0, 0, 0, 1.05, 0.72, 1.05));
  for (const s of [-1, 1]) {
    R.add(new THREE.SphereGeometry(0.045, 8, 6), dark, 'head', T(s * 0.09, 0.0, 0.69));
    R.add(new THREE.SphereGeometry(0.1, 12, 8), dark, 'head', T(s * 0.2, 0.12, 0.36, 0, 0, 0, 1.1, 0.8, 0.7));
    R.add(new THREE.SphereGeometry(0.055, 12, 8), eyeM, 'head', T(s * 0.2, 0.12, 0.42, 0, 0, s * 0.25, 1.25, 0.75, 0.6));
    for (const [x, z] of [[0.12, 0.55], [0.05, 0.63]]) R.add(new THREE.ConeGeometry(0.025, 0.08, 6), stem, 'head', T(s * x, -0.2, z, Math.PI));
    R.add(taper([new THREE.Vector3(s * 0.22, 0.28, 0.1), new THREE.Vector3(s * 0.38, 0.5, -0.05), new THREE.Vector3(s * 0.42, 0.7, -0.25), new THREE.Vector3(s * 0.36, 0.82, -0.45)], [0.08, 0.06, 0.04, 0.01], 8), bark, 'head');
    R.add(taper([new THREE.Vector3(s * 0.4, 0.6, -0.15), new THREE.Vector3(s * 0.55, 0.75, -0.1), new THREE.Vector3(s * 0.6, 0.86, 0.02)], [0.035, 0.02, 0.005], 6), bark, 'head');
    // 下顎：牙齒、往上彎的獠牙
    for (const [x, z] of [[0.12, 0.62], [0.2, 0.45]]) R.add(new THREE.ConeGeometry(0.022, 0.07, 6), stem, 'jaw', T(s * x, 0.04, z));
    R.add(taper([new THREE.Vector3(s * 0.22, 0.0, 0.6), new THREE.Vector3(s * 0.33, 0.14, 0.76), new THREE.Vector3(s * 0.38, 0.32, 0.74), new THREE.Vector3(s * 0.33, 0.42, 0.66)], [0.065, 0.05, 0.03, 0.006], 10), stem, 'jaw');
  }
  R.add(new THREE.IcosahedronGeometry(0.2, 1), moss, 'head', T(0.05, 0.3, 0.05, 0, 0, 0, 1.2, 0.4, 1));
  R.add(new THREE.SphereGeometry(0.3, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), bark, 'jaw', T(0, 0, 0.42, 0, 0, 0, 1, 0.5, 1.15));
  R.add(new THREE.SphereGeometry(0.27, 18, 8), ember, 'jaw', T(0, 0, 0.42, 0, 0, 0, 0.95, 0.12, 1.1));

  // 四條腿：跨肩、肘、腕三根骨頭的樹根腿，前腳有樹根爪
  for (const [s, S] of SIDES) {
    const fl = taper([new THREE.Vector3(s * 0.58, 1.28, 0.32), new THREE.Vector3(s * 0.6, 1.05, 0.34), new THREE.Vector3(s * 0.65, 0.6, 0.29), new THREE.Vector3(s * 0.65, 0.2, 0.35)], [0.3, 0.3, 0.21, 0.17], 12, 20);
    R.add(fl, bark, 'fs' + S, null, p => { const kw = smooth(0.3, 0.16, p.y), ke = smooth(0.72, 0.52, p.y) * (1 - kw); return [['fs' + S, Math.max(0, 1 - ke - kw)], ['fe' + S, ke], ['fw' + S, kw]]; }, true);
    R.add(new THREE.SphereGeometry(0.21, 16, 10), bark, 'fw' + S, T(0, -0.06, 0.08, 0, 0, 0, 1.15, 0.62, 1.3));
    for (const x of [-0.12, 0, 0.12]) R.add(taper([new THREE.Vector3(x, -0.06, 0.28), new THREE.Vector3(x * 1.2, -0.1, 0.42), new THREE.Vector3(x * 1.3, -0.19, 0.5)], [0.05, 0.035, 0.005], 6), horn, 'fw' + S);
    const hl = taper([new THREE.Vector3(s * 0.42, 1.0, -0.52), new THREE.Vector3(s * 0.42, 0.87, -0.55), new THREE.Vector3(s * 0.42, 0.51, -0.41), new THREE.Vector3(s * 0.42, 0.18, -0.55)], [0.27, 0.26, 0.18, 0.14], 12, 20);
    R.add(hl, bark, 'hh' + S, null, p => { const kw = smooth(0.28, 0.16, p.y), kk = smooth(0.62, 0.44, p.y) * (1 - kw); return [['hh' + S, Math.max(0, 1 - kk - kw)], ['hk' + S, kk], ['ha' + S, kw]]; }, true);
    R.add(new THREE.SphereGeometry(0.16, 14, 10), bark, 'ha' + S, T(0, -0.07, 0.07, 0, 0, 0, 1.1, 0.6, 1.3));
    for (const x of [-0.06, 0.06]) R.add(taper([new THREE.Vector3(x, -0.07, 0.24), new THREE.Vector3(x, -0.1, 0.33), new THREE.Vector3(x, -0.16, 0.38)], [0.035, 0.025, 0.004], 6), horn, 'ha' + S);
  }

  // 背上：苔蘚、發光蘑菇、枝條；肚子下垂著根鬚和苔絲
  [[0, 0.1, 0.42], [0.3, 0.35, 0.3], [-0.32, 0.25, 0.32], [0.05, -0.45, 0.33], [-0.2, -0.7, 0.22], [0.25, -0.2, 0.25]].forEach(([x, z, r]) => {
    M(new THREE.IcosahedronGeometry(r, 1), moss, onBack(z), T(x, bruteTop(x, z) - 0.04, z, 0, x * 2, 0, 1, 0.42, 1));
  });
  [[0.32, -0.35, 0.13], [-0.1, -0.15, 0.1], [0.12, 0.45, 0.11], [-0.38, 0.05, 0.12], [-0.05, -0.85, 0.09]].forEach(([x, z, r]) => {
    const y = bruteTop(x, z), b = onBack(z), tilt = -x * 0.5;
    M(new THREE.CylinderGeometry(r * 0.3, r * 0.4, r * 1.1, 8), stem, b, T(x, y + r * 0.4, z, 0, 0, tilt));
    M(new THREE.SphereGeometry(r, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), capM, b, T(x - Math.sin(tilt) * r, y + r * 0.95, z, 0, 0, tilt, 1, 0.6, 1));
  });
  [[0.22, 0.28, 1, 0.65], [-0.25, 0.2, -1, 0.6], [0.04, -0.3, 1, 0.45]].forEach(([x, z, d, h]) => {
    const y = bruteTop(x, z) - 0.06, b = onBack(z);
    M(taper([new THREE.Vector3(x, y, z), new THREE.Vector3(x + d * 0.1, y + h * 0.5, z - 0.1), new THREE.Vector3(x + d * 0.25, y + h * 0.85, z - 0.25), new THREE.Vector3(x + d * 0.35, y + h, z - 0.42)], [0.07, 0.05, 0.03, 0.006], 8), bark, b, null);
    M(taper([new THREE.Vector3(x + d * 0.12, y + h * 0.55, z - 0.12), new THREE.Vector3(x + d * 0.3, y + h * 0.7, z), new THREE.Vector3(x + d * 0.36, y + h * 0.82, z + 0.12)], [0.03, 0.018, 0.004], 6), bark, b, null);
  });
  for (let i = 0; i < 9; i++) {
    const x = (i % 3 - 1) * 0.3 + Math.sin(i * 3.1) * 0.08, z = -0.6 + Math.floor(i / 3) * 0.45 + Math.cos(i * 1.7) * 0.1, l = 0.16 + (i * 0.37 % 1) * 0.2;
    M(new THREE.ConeGeometry(0.035, l, 5), moss, onBack(z), T(x, bruteBelly(x, z) - l / 2 + 0.03, z, Math.PI));
  }
  TN.forEach((_, i) => R.add(taper([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.03, -0.18, 0.02), new THREE.Vector3(-0.02, -0.32, 0.06), new THREE.Vector3(0.02, -0.42, 0.12)], [0.045, 0.03, 0.018, 0.004], 6), bark, 'tn' + i));
  // 尾巴是一束樹根
  for (const [dx, sc] of [[0, 1], [0.1, 0.6], [-0.1, 0.65]]) {
    const pts = [new THREE.Vector3(dx * 0.5, 0.97, -0.85), new THREE.Vector3(dx, 0.87, -1.1), new THREE.Vector3(dx * 1.4, 0.72, -1.32), new THREE.Vector3(dx * 1.6, 0.56, -1.45)];
    R.add(taper(pts, [0.12 * sc, 0.08 * sc, 0.05 * sc, 0.008], 8), bark, 't0', null, p => {
      const f = clamp((-0.92 - p.z) / 0.21, 0, 2), i = Math.min(1, Math.floor(f)), fr = Math.min(1, f - i);
      return i === 0 ? [['t0', 1 - fr], ['t1', fr]] : [['t1', 1 - fr], ['t2', fr]];
    }, true);
  }
  R.build({ cull: 1.4 });
  for (const s of [-1, 1]) { const gs = glowSprite('#ff6a2a', 0.55, 0.65); gs.position.set(s * 0.2, 0.12, 0.45); R.b.head.add(gs); }
  const stars = [];
  for (let i = 0; i < 3; i++) { const st = glowSprite('#ffe27a', 0.3, 0.95); const a = i / 3 * Math.PI * 2; st.position.set(Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32); st.visible = false; R.b.halo.add(st); stars.push(st); }
  return { g: R.root, R, b: R.b, mats: [bark, moss], eyeMat: eyeM, ember, stars };
}

const BUILD = { slime: buildSlime, wraith: buildWraith, brute: buildBrute };

export class Enemies {
  constructor(scene) {
    this.scene = scene; this.list = []; this.shots = []; this.orbs = [];
    this.shotGeo = new THREE.SphereGeometry(0.26, 14, 10);
    this.shotMat = new THREE.MeshBasicMaterial({ color: '#b066ff' });
    this.shotMatF = new THREE.MeshBasicMaterial({ color: '#9ff3ff' });
    this.orbGeo = new THREE.IcosahedronGeometry(0.16, 1);
    this.orbMat = new THREE.MeshBasicMaterial({ color: '#d9ff8a' });
    this.ringGeo = new THREE.RingGeometry(0.2, 0.6, 32).rotateX(-Math.PI / 2);
    this.shock = [];
    this.proto = null;
  }

  // 先把三種怪物的著色器編譯好，第一次遇到時才不會卡一下（樣本留著，讓著色器不被釋放）
  prewarm(renderer, camera) {
    if (this.proto) return;
    const s = new THREE.Scene();
    this.proto = Object.keys(BUILD).map(k => { const v = BUILD[k](this.uniforms()); v.g.position.set(camera.position.x, camera.position.y - 50, camera.position.z); s.add(v.g); return v; });
    s.updateMatrixWorld(true);
    try { renderer.compile(s, camera, this.scene); } catch (err) { /* 舊瀏覽器上就讓它照常即時編譯 */ }
  }

  uniforms() { return { dis: { value: 0 }, seed: { value: Math.random() * 100 }, wob: { value: 0.25 } }; }

  spawn(type, x, z, chunk, world, level = 0) {
    const T0 = TYPES[type], U = this.uniforms(), v = BUILD[type](U);
    const scale = type === 'brute' ? 1.25 : 1 + level * 0.04;
    const e = {
      type, T: T0, v, U, chunk, hp: T0.hp + Math.floor(level / 2) * (type === 'brute' ? 3 : 1), maxHp: 0, x, z, y: world.floor(x, z), vy: 0,
      vx: 0, vz: 0, kx: 0, kz: 0, facing: Math.random() * 6.28, state: 'idle', t: rand(Math.random, 0.5, 2), flash: 0, dead: false,
      homeX: x, homeZ: z, wanderX: x, wanderZ: z, grounded: true, cd: rand(Math.random, 1, 2.5), squash: 1, spawnT: 0, scale,
      ph: Math.random() * 6, blinkT: rand(Math.random, 1, 4), blink: 0, recoil: 0, slamT: 0, hurtK: 0, deathT: 0, sp: 0,
      spr: { a: { x: 0, v: 0 }, b: { x: 0, v: 0 }, c: { x: 0, v: 0 } }, look: 0,
    };
    e.maxHp = e.hp;
    e.v.g.position.set(x, e.y, z);
    e.v.g.scale.setScalar(0.01);
    this.scene.add(v.g);
    this.list.push(e);
    if (chunk) chunk.enemies = (chunk.enemies || 0) + 1;
    return e;
  }

  // 依區塊深度挑選怪物種類
  pickType(chunk, r = Math.random) {
    const ring = chunk.ring, roll = r();
    if (chunk.biome === 'heart') return 'slime';
    if (ring >= 2 && roll < 0.18 + Math.min(ring, 6) * 0.03) return 'brute';
    if (roll < (chunk.biome === 'grove' || chunk.biome === 'ruins' ? 0.55 : 0.42)) return 'wraith';
    return 'slime';
  }

  nearest(px, pz, maxD) {
    let best = null, bd = maxD * maxD;
    for (const e of this.list) { if (e.dead) continue; const d = (e.x - px) ** 2 + (e.z - pz) ** 2; if (d < bd) { bd = d; best = e; } }
    return best;
  }

  // 玩家揮劍的判定：回傳命中數
  strike(a, ctx) {
    let hits = 0;
    for (const e of this.list) {
      if (e.dead) continue;
      const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz);
      if (d > a.range + e.T.r * e.scale) continue;
      if (Math.abs((e.y + 0.6) - a.y) > 2.2 + (e.type === 'brute' ? 1 : 0)) continue;
      const ang = Math.atan2(dx, dz), diff = Math.abs(Math.atan2(Math.sin(ang - a.facing), Math.cos(ang - a.facing)));
      if (diff > a.arc && d > 0.9) continue;
      this.hurt(e, a.dmg * (e.state === 'stunned' ? 2 : 1), dx / (d || 1), dz / (d || 1), a.knock, ctx);
      hits++;
    }
    // 把暗球打回去
    for (const s of this.shots) {
      if (s.friendly || s.dead) continue;
      const dx = s.m.position.x - a.x, dz = s.m.position.z - a.z, d = Math.hypot(dx, dz);
      if (d > a.range + 0.6) continue;
      const ang = Math.atan2(dx, dz), diff = Math.abs(Math.atan2(Math.sin(ang - a.facing), Math.cos(ang - a.facing)));
      if (diff > a.arc + 0.3) continue;
      s.friendly = true; s.m.material = this.shotMatF; s.life = 3;
      const src = s.src && !s.src.dead ? s.src : null;
      const tx = src ? src.x - s.m.position.x : Math.sin(a.facing), tz = src ? src.z - s.m.position.z : Math.cos(a.facing);
      const ty = src ? (src.y + 1) - s.m.position.y : 0, l = Math.hypot(tx, ty, tz) || 1;
      s.vel.set(tx / l * 17, ty / l * 17, tz / l * 17);
      ctx.sfx.clink(); ctx.fx.emit(s.m.position.x, s.m.position.y, s.m.position.z, { count: 14, color: '#9ff3ff', speed: 5, life: 0.4, size: 0.2, gravity: 0 });
      ctx.hitstop(0.07); hits++;
    }
    return hits;
  }

  hurt(e, dmg, nx, nz, knock, ctx) {
    e.hp -= dmg; e.flash = 0.14; e.hurtK = 1;
    const kb = e.type === 'brute' ? knock * 0.3 : knock;
    e.kx = nx * kb; e.kz = nz * kb;
    if (e.type === 'slime') { e.vy = 4; e.grounded = false; e.U.wob.value = 1.5; }
    if (e.type === 'wraith' && e.state === 'cast') { e.state = 'chase'; e.cd = 1.5; }
    ctx.sfx.hit(); ctx.hitstop(0.06); ctx.shake(0.12);
    ctx.fx.emit(e.x, e.y + 0.7 * e.scale, e.z, { count: 12, color: '#c58bff', speed: 5, life: 0.45, size: 0.22, gravity: 3 });
    if (e.hp <= 0) this.kill(e, ctx);
  }

  kill(e, ctx) {
    e.dead = true; e.deathT = 0;
    if (e.chunk) e.chunk.enemies--;
    ctx.sfx.enemyDie();
    ctx.fx.emit(e.x, e.y + 0.6 * e.scale, e.z, { count: 34, color: '#6b3bb0', speed: 6, life: 0.9, size: 0.45, gravity: -1 });
    ctx.fx.emit(e.x, e.y + 0.6 * e.scale, e.z, { count: 14, color: '#e8ffb0', speed: 3, life: 0.7, size: 0.25, gravity: -2 });
    const [n, v] = e.T.drop; this.dropOrbs(e.x, e.y + 0.8, e.z, n, v);
    e.v.g.traverse(o => { if (o.isMesh) o.castShadow = false; });
    ctx.onKill(e);
  }

  dropOrbs(x, y, z, n, value) {
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(this.orbGeo, this.orbMat); g.add(m);
      const s = glowSprite('#c8ff7a', 1.3, 0.7); g.add(s);
      g.position.set(x, y, z); this.scene.add(g);
      const a = Math.random() * 6.28, sp = 2 + Math.random() * 2.5;
      this.orbs.push({ g, vel: new THREE.Vector3(Math.cos(a) * sp, 5 + Math.random() * 3, Math.sin(a) * sp), value, t: 0, rest: false });
    }
  }

  fire(e, P) {
    const m = new THREE.Mesh(this.shotGeo, this.shotMat);
    const glow = glowSprite('#a05cff', 1.8, 0.8); m.add(glow);
    m.position.set(e.x + Math.sin(e.facing) * 0.6, e.y + 1.0, e.z + Math.cos(e.facing) * 0.6);
    const tx = P.pos.x - m.position.x, ty = (P.pos.y + 0.9) - m.position.y, tz = P.pos.z - m.position.z, l = Math.hypot(tx, ty, tz) || 1;
    this.scene.add(m);
    this.shots.push({ m, vel: new THREE.Vector3(tx / l * 8.5, ty / l * 8.5, tz / l * 8.5), life: 4.5, friendly: false, src: e, dead: false });
  }

  // 移除時釋放這隻怪物自己的幾何與材質（著色器有樣本留著，不會被釋放）
  dispose(e) {
    this.scene.remove(e.v.g);
    const mats = new Set();
    e.v.g.traverse(o => { if (o.isSkinnedMesh) { o.geometry.dispose(); mats.add(o.material); } else if (o.isSprite) o.material.dispose(); });
    mats.forEach(m => m.dispose());
    e.v.R.skeleton.dispose();
  }

  update(dt, P, world, ctx) {
    const px = P.pos.x, pz = P.pos.z, now = performance.now() / 1000;
    for (const e of this.list) {
      if (e.dead) {
        e.deathT += dt;
        e.U.dis.value = Math.min(1, e.deathT / 0.7);
        this.animate(e, dt, now, 0, 0, false);
        if (e.type === 'wraith') e.v.g.position.y += dt * 1.2;
        if (e.deathT > 0.75) { this.dispose(e); e.gone = true; }
        continue;
      }
      if (e.spawnT < 1) { e.spawnT = Math.min(1, e.spawnT + dt * 1.5); e.v.g.scale.setScalar(e.scale * (1 - Math.pow(1 - e.spawnT, 3))); }
      const dx = px - e.x, dz = pz - e.z, dist = Math.hypot(dx, dz);
      // 遠處的怪物不畫（被霧遮住了），近處的才投影
      e.v.g.visible = dist < 52;
      const cast = dist < 26; if (e.cast !== cast) { e.cast = cast; e.v.g.traverse(o => { if (o.isMesh) o.castShadow = cast && !o.material.userData.noShadow; }); }
      const sees = P.alive && dist < e.T.aggro;
      e.t -= dt; e.cd -= dt;
      const T0 = e.T;
      let mvx = 0, mvz = 0, faceTo = null;

      if (e.type === 'slime') {
        if (e.grounded) {
          e.vx = damp(e.vx, 0, 10, dt); e.vz = damp(e.vz, 0, 10, dt);
          e.squash = damp(e.squash, e.t < 0.25 ? 0.7 : 1, 14, dt);
          if (e.t <= 0) {
            let hx, hz, sp;
            if (sees) { hx = dx / (dist || 1); hz = dz / (dist || 1); sp = T0.speed; e.t = rand(Math.random, 0.55, 0.95); }
            else { const a = Math.random() * 6.28; hx = Math.cos(a); hz = Math.sin(a); sp = 1.6; e.t = rand(Math.random, 1.5, 3.5); if (Math.hypot(e.x - e.homeX, e.z - e.homeZ) > 8) { const l = Math.hypot(e.homeX - e.x, e.homeZ - e.z); hx = (e.homeX - e.x) / l; hz = (e.homeZ - e.z) / l; } }
            e.vx = hx * sp; e.vz = hz * sp; e.vy = sees ? 7 : 5; e.grounded = false; e.squash = 1.35; faceTo = Math.atan2(hx, hz);
          }
        }
        if (faceTo !== null) e.facing = faceTo;
        mvx = e.vx; mvz = e.vz;
      } else if (e.type === 'wraith') {
        if (e.state === 'cast') {
          faceTo = Math.atan2(dx, dz);
          if (e.t <= 0) { this.fire(e, P); ctx.sfx.cast(); e.state = 'chase'; e.cd = rand(Math.random, 2.2, 3.2); e.recoil = 0.4; }
        } else {
          if (sees) {
            faceTo = Math.atan2(dx, dz);
            const want = 7.5, radial = dist > want + 1 ? 1 : dist < want - 1.5 ? -1 : 0;
            const tx = -dz / (dist || 1), tz = dx / (dist || 1), strafe = Math.sin(now / 1.3 + e.homeX) > 0 ? 1 : -1;
            mvx = (dx / (dist || 1) * radial + tx * strafe * 0.6) * T0.speed; mvz = (dz / (dist || 1) * radial + tz * strafe * 0.6) * T0.speed;
            if (e.cd <= 0 && dist < 15) { e.state = 'cast'; e.t = 0.6; }
          } else {
            if (e.t <= 0) { e.wanderX = e.homeX + rand(Math.random, -6, 6); e.wanderZ = e.homeZ + rand(Math.random, -6, 6); e.t = rand(Math.random, 2, 4); }
            const wx = e.wanderX - e.x, wz = e.wanderZ - e.z, wl = Math.hypot(wx, wz);
            if (wl > 0.5) { mvx = wx / wl * 1.2; mvz = wz / wl * 1.2; faceTo = Math.atan2(wx, wz); }
          }
        }
        e.vx = damp(e.vx, mvx, 4, dt); e.vz = damp(e.vz, mvz, 4, dt); mvx = e.vx; mvz = e.vz;
      } else if (e.type === 'brute') {
        if (e.state === 'windup') {
          faceTo = Math.atan2(dx, dz);
          if (e.t <= 0) {
            e.state = 'stunned'; e.t = 1.4; e.slamT = 0.3;
            const fx = e.x + Math.sin(e.facing) * 1.6, fz = e.z + Math.cos(e.facing) * 1.6;
            this.shockwave(fx, world.floor(fx, fz) + 0.1, fz);
            ctx.sfx.slam(); ctx.shake(0.5);
            ctx.fx.emit(fx, e.y + 0.3, fz, { count: 30, color: '#ff9a4a', speed: 8, up: 3, life: 0.6, size: 0.3, gravity: 8 });
            ctx.fx.emit(fx, e.y + 0.2, fz, { count: 16, color: '#7a6a55', speed: 4, up: 2, life: 0.8, size: 0.4, gravity: 3 });
            if (Math.hypot(px - fx, pz - fz) < 3.6 && P.pos.y - e.y < 1.6) P.damage(T0.dmg, fx, fz, ctx);
          }
        } else if (e.state === 'stunned') {
          if (e.t <= 0) { e.state = 'chase'; e.cd = 0.8; }
        } else {
          if (sees) {
            faceTo = Math.atan2(dx, dz);
            if (dist < 3.4 && e.cd <= 0) { e.state = 'windup'; e.t = 0.85; }
            else if (dist > 2.2) { mvx = dx / dist * T0.speed; mvz = dz / dist * T0.speed; }
          } else {
            if (e.t <= 0) { e.wanderX = e.homeX + rand(Math.random, -5, 5); e.wanderZ = e.homeZ + rand(Math.random, -5, 5); e.t = rand(Math.random, 3, 6); }
            const wx = e.wanderX - e.x, wz = e.wanderZ - e.z, wl = Math.hypot(wx, wz);
            if (wl > 0.6) { mvx = wx / wl * 1.1; mvz = wz / wl * 1.1; faceTo = Math.atan2(wx, wz); }
          }
        }
        e.vx = damp(e.vx, mvx, 6, dt); e.vz = damp(e.vz, mvz, 6, dt); mvx = e.vx; mvz = e.vz;
      }

      if (faceTo !== null) e.facing = dampAngle(e.facing, faceTo, 8, dt);
      e.kx *= Math.exp(-7 * dt); e.kz *= Math.exp(-7 * dt);
      const pos = { x: e.x, z: e.z };
      world.move(pos, (mvx + e.kx) * dt, (mvz + e.kz) * dt, T0.r * 0.8 * e.scale);
      e.x = pos.x; e.z = pos.z;
      const gfloor = world.floor(e.x, e.z);
      if (e.type === 'wraith') {
        e.y = damp(e.y, gfloor + 0.9 + Math.sin(now / 0.6 + e.homeX) * 0.2, 4, dt);
      } else {
        e.vy -= 26 * dt; e.y += e.vy * dt;
        if (e.y <= gfloor) {
          if (!e.grounded && e.type === 'slime') { e.squash = 0.62; e.U.wob.value = 1.1; }
          e.y = gfloor; e.vy = 0; e.grounded = true;
        }
      }
      // 身體碰到玩家
      if (P.alive && e.type !== 'wraith' && dist < T0.r * e.scale + 0.45 && Math.abs(P.pos.y - e.y) < 1.2 && e.state !== 'stunned' && e.spawnT >= 1) P.damage(T0.dmg, e.x, e.z, ctx);

      // 外觀
      const g = e.v.g;
      g.position.set(e.x, e.y, e.z); g.rotation.y = e.facing;
      e.flash = Math.max(0, e.flash - dt);
      for (const m of e.v.mats) {
        if (e.flash > 0) { m.emissive.setRGB(1, 0.92, 0.85); m.emissiveIntensity = e.type === 'slime' ? 0.8 : 0.42; }
        else { m.emissive.copy(m.userData.baseEm); m.emissiveIntensity = m.userData.baseEI; }
      }
      if (g.visible) {
        const sf = Math.sin(e.facing), cf = Math.cos(e.facing);
        const vf = mvx * sf + mvz * cf, vl = mvx * cf - mvz * sf;
        this.animate(e, dt, now, vf, vl, sees, angleDiff(e.facing, Math.atan2(dx, dz)), ctx);
      }
    }
    this.list = this.list.filter(e => !e.gone);

    // 暗球
    for (const s of this.shots) {
      s.life -= dt;
      if (!s.friendly && P.alive) {
        const tx = P.pos.x - s.m.position.x, ty = (P.pos.y + 0.9) - s.m.position.y, tz = P.pos.z - s.m.position.z, l = Math.hypot(tx, ty, tz) || 1;
        const sp = s.vel.length(); s.vel.lerp(new THREE.Vector3(tx / l * sp, ty / l * sp, tz / l * sp), Math.min(1, dt * 0.9)).setLength(sp);
      }
      s.m.position.addScaledVector(s.vel, dt);
      s.m.rotation.y += dt * 8;
      if (Math.random() < 0.7) ctx.fx.emit(s.m.position.x, s.m.position.y, s.m.position.z, { count: 1, color: s.friendly ? '#9ff3ff' : '#8a3bd8', speed: 0.5, up: 0, life: 0.35, size: 0.35, gravity: 0 });
      if (!s.friendly) {
        if (P.alive && s.m.position.distanceTo(new THREE.Vector3(P.pos.x, P.pos.y + 0.9, P.pos.z)) < 0.75) { if (P.damage(2, s.m.position.x, s.m.position.z, ctx)) s.life = 0; }
      } else {
        for (const e of this.list) {
          if (e.dead) continue;
          if (Math.hypot(e.x - s.m.position.x, e.z - s.m.position.z) < e.T.r * e.scale + 0.5 && Math.abs(e.y + 0.8 - s.m.position.y) < 1.6) {
            this.hurt(e, 4, s.vel.x / 17, s.vel.z / 17, 6, ctx); s.life = 0; break;
          }
        }
      }
      if (s.m.position.y < world.height(s.m.position.x, s.m.position.z) || !world.openAt(s.m.position.x, s.m.position.z)) s.life = 0;
      if (s.life <= 0) { s.dead = true; this.scene.remove(s.m); s.m.children.forEach(c => c.material && c.material.dispose()); ctx.fx.emit(s.m.position.x, s.m.position.y, s.m.position.z, { count: 10, color: s.friendly ? '#9ff3ff' : '#8a3bd8', speed: 3, life: 0.4, size: 0.25, gravity: 0 }); }
    }
    this.shots = this.shots.filter(s => !s.dead);

    // 衝擊波
    for (const w of this.shock) { w.t += dt; const k = w.t / 0.45; w.m.scale.setScalar(1 + k * 7); w.m.material.opacity = (1 - k) * 0.8; if (k >= 1) { this.scene.remove(w.m); w.m.material.dispose(); w.done = true; } }
    this.shock = this.shock.filter(w => !w.done);

    // 螢光球：先彈出，再被燈吸過來
    for (const o of this.orbs) {
      o.t += dt;
      const g = o.g, d = Math.hypot(px - g.position.x, (P.pos.y + 0.8) - g.position.y, pz - g.position.z);
      if (o.t > 0.45 && d < 5.5 && P.alive) {
        const k = Math.min(1, dt * (6 + (5.5 - d) * 2));
        g.position.lerp(new THREE.Vector3(px, P.pos.y + 0.8, pz), k);
        if (d < 0.7) { o.done = true; this.scene.remove(g); ctx.onOrb(o.value, g.position); }
      } else {
        o.vel.y -= 14 * dt; o.vel.x *= Math.exp(-2 * dt); o.vel.z *= Math.exp(-2 * dt);
        g.position.addScaledVector(o.vel, dt);
        const f = world.floor(g.position.x, g.position.z) + 0.45 + Math.sin(o.t * 3) * 0.08;
        if (g.position.y < f) { g.position.y = f; o.vel.y = Math.abs(o.vel.y) * 0.3; }
      }
      g.rotation.y += dt * 2;
      if (o.t > 40) { o.done = true; this.scene.remove(g); }
      if (o.done) g.children.forEach(c => c.isSprite && c.material.dispose());
    }
    this.orbs = this.orbs.filter(o => !o.done);
  }

  /* ---------- 動作 ---------- */
  animate(e, dt, now, vf, vl, sees, rel = 0, ctx = null) {
    const b = e.v.b;
    e.hurtK = Math.max(0, e.hurtK - dt * 4);
    e.blinkT -= dt; if (e.blinkT <= 0) { e.blinkT = rand(Math.random, 2, 5); e.blink = 0.14; }
    e.blink = Math.max(0, e.blink - dt);
    const D = (o, k, v, r = 10) => { o[k] = damp(o[k], v, r, dt); };
    rel = clamp(rel, -1, 1);

    if (e.type === 'slime') {
      /* 史萊姆：起跳前壓扁、空中拉長並往前傾、落地攤開再彈回、表面一直在晃 */
      const air = !e.grounded;
      e.squash = damp(e.squash, air ? 1.12 : e.squash, 8, dt);
      let sq = e.squash, breathe = air ? 0 : Math.sin(now * 3 + e.U.seed.value) * 0.03;
      if (e.dead) sq = Math.max(0.08, 1 - e.deathT * 1.6);
      const flat = e.dead ? 1 + e.deathT * 1.2 : 1;
      b.body.scale.set(flat / Math.sqrt(sq), sq + breathe, flat / Math.sqrt(sq));
      D(b.body.rotation, 'x', air ? clamp(e.vy * -0.04, -0.35, 0.3) + 0.12 : 0, 8);
      e.U.wob.value = damp(e.U.wob.value, 0.22 + (sees ? 0.1 : 0), 3, dt);
      // 耳朵跟著上下晃
      const ear = spring(e.spr.a, clamp(-e.vy * 0.06, -0.5, 0.6) + (1 - sq) * 0.8, 90, 6, dt);
      for (const [s, S] of SIDES) { b['ear' + S].rotation.x = ear; b['ear' + S].rotation.z = -s * ear * 0.4; }
      // 嘴：跳起來張大、看到玩家時咧嘴
      D(b.mouth.scale, 'y', air && sees ? 1.7 : sees ? 0.9 : 0.55, 12);
      D(b.mouth.scale, 'x', air ? 1.15 : 1, 12);
      // 眼皮：看到玩家時瞇眼、眨眼
      const lid = e.blink > 0 ? 1 : e.hurtK > 0.3 ? 0.8 : sees ? 0.48 : 0.3;
      for (const [s, S] of SIDES) { D(b['lid' + S].scale, 'y', lid, 25); D(b['lid' + S].rotation, 'z', sees ? s * 0.45 : s * 0.15, 10); }
      b.face.rotation.y = clamp(rel * 0.5, -0.3, 0.3);
      // 核心發光、氣泡往上冒
      b.core.scale.setScalar(1 + Math.sin(now * 4 + e.U.seed.value) * 0.08);
      b.core.position.y = 0.36 + Math.sin(now * 2.3) * 0.03;
      for (let i = 0; i < 3; i++) {
        const k = (now * 0.35 + i / 3 + e.U.seed.value) % 1;
        b['bub' + i].position.set(Math.sin(i * 2.1 + now) * 0.18, 0.15 + k * 0.55, Math.cos(i * 2.1 + now * 0.8) * 0.15);
        b['bub' + i].scale.setScalar(Math.sin(k * Math.PI) * 1.1 + 0.01);
      }
      e.v.glow.material.opacity = 0.22 + Math.sin(now * 4) * 0.06;
    } else if (e.type === 'wraith') {
      /* 暗靈：往移動方向傾斜、歪頭、手指抽動；施法時雙手舉起凝聚暗球，射出後被反衝往後仰 */
      const casting = e.state === 'cast' && !e.dead, ck = casting ? clamp(1 - e.t / 0.6, 0, 1) : 0;
      e.recoil = Math.max(0, e.recoil - dt);
      const rc = e.recoil / 0.4;
      D(b.torso.rotation, 'x', clamp(vf * 0.1, -0.3, 0.4) - rc * 0.5 - e.hurtK * 0.45 + (e.dead ? -0.4 : 0), 6);
      D(b.torso.rotation, 'z', clamp(-vl * 0.08, -0.3, 0.3), 6);
      D(b.head.rotation, 'z', casting ? 0 : Math.sin(now * 0.7 + e.U.seed.value) * 0.28, 4);
      D(b.head.rotation, 'x', casting ? -0.2 : Math.sin(now * 1.1 + e.U.seed.value) * 0.1 - e.hurtK * 0.4, 6);
      D(b.head.rotation, 'y', casting ? 0 : clamp(rel * 0.6, -0.5, 0.5), 5);
      b.tip.rotation.x = spring(e.spr.a, -0.1 + clamp(vf * 0.06, -0.2, 0.4) + Math.sin(now * 2.1) * 0.08, 80, 6, dt);
      for (const [s, S] of SIDES) {
        const sh = b['sh' + S], el = b['el' + S];
        if (casting || rc > 0) {
          D(sh.rotation, 'x', rc > 0 ? -1.55 : -0.5 - ck * 1.2, 14); D(sh.rotation, 'y', -s * 0.35 * (1 - rc), 14); D(sh.rotation, 'z', s * 0.15, 14);
          D(el.rotation, 'x', rc > 0 ? -0.05 : -0.6, 14);
        } else {
          D(sh.rotation, 'x', -0.45 + Math.sin(now * 1.3 + s) * 0.12 - e.hurtK * 0.5, 5); D(sh.rotation, 'y', 0, 5); D(sh.rotation, 'z', s * (0.38 + e.hurtK * 0.5), 5);
          D(el.rotation, 'x', -0.65 + Math.sin(now * 1.7 + s * 2) * 0.15, 5);
        }
        for (let i = 0; i < 4; i++) {
          const curl = casting ? -0.35 + Math.sin(now * 30 + i) * 0.05 : 0.45 + Math.sin(now * 3 + i * 1.3 + s) * 0.25;
          D(b['f' + S + i].rotation, 'x', curl, 12);
        }
      }
      // 暗球在雙手之間長大
      const orb = casting ? ck * (1 + Math.sin(now * 40) * 0.08) : 0.001;
      b.orb.scale.setScalar(Math.max(0.001, orb));
      e.v.eyeMat.emissive.set(casting ? '#ffffff' : '#7ff0ff');
      // 飄散的暗影
      if (ctx && Math.random() < dt * 6 && !e.dead) ctx.fx.emit(e.x + (Math.random() - 0.5) * 0.6, e.y - 0.3, e.z + (Math.random() - 0.5) * 0.6, { count: 1, color: '#3a2060', speed: 0.3, up: 0.3, life: 1.0, size: 0.5, gravity: -0.4 });
    } else {
      /* 腐根獸：對角步態、肩膀起伏、甩頭；蓄力時用後腳站起張嘴怒吼，砸地後暈眩垂頭、頭上冒星星 */
      const spd = clamp(Math.hypot(vf, vl) / e.T.speed, 0, 1);
      e.sp = damp(e.sp, spd, 6, dt);
      const w = e.sp;
      e.ph += dt * (2.2 + w * 3.2);
      const p = e.ph, sp = Math.sin(p);
      const wind = e.state === 'windup' && !e.dead ? clamp(1 - e.t / 0.85, 0, 1) : 0;
      const stun = e.state === 'stunned' && !e.dead;
      e.slamT = Math.max(0, e.slamT - dt);
      const r = e.slamT > 0 ? 28 : wind > 0 ? 7 : 8;
      const rise = smooth(0, 0.55, wind);
      const tr = Math.sin(now * 45) * 0.025 * wind;
      const die = e.dead ? smooth(0, 0.4, e.deathT) : 0;
      // 身體
      D(b.hips.rotation, 'x', -0.5 * rise + (stun ? 0.18 : 0) + die * 0.15, r);
      D(b.hips.rotation, 'z', -0.05 * sp * w + tr, r);
      D(b.hips.position, 'y', b.hips.userData.rest.y + Math.abs(Math.cos(p)) * 0.04 * w + 0.15 * rise - die * 0.45, r);
      D(b.chest.rotation, 'z', 0.06 * sp * w + (stun ? Math.sin(now * 3) * 0.12 : 0), r);
      D(b.chest.rotation, 'y', 0.08 * sp * w, r);
      b.chest.position.y = b.chest.userData.rest.y + Math.sin(now * 1.7) * 0.015 * (1 - w);
      // 頭：看向玩家、蓄力時抬頭、暈眩時垂頭
      const lookY = sees && !stun ? clamp(rel * 0.7, -0.5, 0.5) : Math.sin(now * 0.4 + e.U.seed.value) * 0.3 * (1 - w);
      D(b.neck.rotation, 'y', lookY, 5);
      D(b.neck.rotation, 'x', -0.4 * rise + (stun ? 0.5 : 0) + 0.05 * Math.sin(p * 2) * w - e.hurtK * 0.25 + die * 0.4, r);
      D(b.head.rotation, 'z', stun ? Math.sin(now * 2.3) * 0.2 : 0, 6);
      D(b.jaw.rotation, 'x', e.dead ? 0.35 : wind > 0 ? 0.15 + 0.5 * rise : stun ? 0.28 : e.slamT > 0 ? 0 : 0.06 + Math.sin(now * 1.7) * 0.04, 14);
      e.v.ember.emissiveIntensity = 0.6 + rise * 3.5;
      e.v.eyeMat.emissive.set(stun || e.dead ? '#5a2a14' : '#ff6a2a');
      // 前腳：走路擺動；蓄力時高舉；砸地時往前拍下
      for (const [s, S] of SIDES) {
        const pf = p + (s > 0 ? 0 : Math.PI), ph = p + (s > 0 ? Math.PI : 0);
        let fs = -Math.sin(pf) * 0.4 * w, fe = 0.6 * Math.max(0, Math.cos(pf)) * w;
        let hh = -Math.sin(ph) * 0.35 * w, hk = 0.5 * Math.max(0, Math.cos(ph)) * w;
        if (wind > 0) { fs = -1.3 * rise; fe = -0.7 * rise; hh = 0.5 * rise; hk = 0.15 * rise; }
        if (e.slamT > 0 || stun) { fs = -0.45; fe = 0.05; hh = -0.18; hk = 0.1; }
        if (e.dead) { fs = -0.6 * die; fe = 1.0 * die; hh = 0.7 * die; hk = 0.9 * die; }
        D(b['fs' + S].rotation, 'x', fs, r); D(b['fe' + S].rotation, 'x', fe, r);
        D(b['fw' + S].rotation, 'x', -(b['fs' + S].rotation.x + b['fe' + S].rotation.x + b.hips.rotation.x) * 0.8, r);
        D(b['hh' + S].rotation, 'x', hh - b.hips.rotation.x * 0.9, r); D(b['hk' + S].rotation, 'x', hk, r);
        D(b['ha' + S].rotation, 'x', -(b['hh' + S].rotation.x + b['hk' + S].rotation.x + b.hips.rotation.x) * 0.8, r);
        D(b['fs' + S].rotation, 'z', s * (0.06 * rise + 0.04 * die), r);
      }
      // 尾巴、肚子下的根鬚跟著晃
      const tw = spring(e.spr.a, Math.sin(p) * 0.25 * w + Math.sin(now * 0.9) * 0.1, 40, 5, dt);
      b.t0.rotation.y = tw; b.t1.rotation.y = tw * 0.8; b.t2.rotation.y = tw * 0.6;
      b.t0.rotation.x = -0.1 + 0.1 * rise;
      const sw = spring(e.spr.b, clamp(-vf * 0.08, -0.4, 0.4) + Math.sin(p * 2) * 0.1 * w, 50, 4, dt);
      for (let i = 0; i < 4; i++) { b['tn' + i].rotation.x = sw + Math.sin(now * 1.3 + i) * 0.05; b['tn' + i].rotation.z = Math.sin(now * 1.1 + i * 2) * 0.08; }
      // 暈眩的星星
      for (const st of e.v.stars) st.visible = stun;
      if (stun) b.halo.rotation.y += dt * 4;
      // 腳步揚塵與鼻息
      if (ctx && w > 0.4 && Math.floor(p / Math.PI) !== e.lastStep) {
        e.lastStep = Math.floor(p / Math.PI);
        ctx.fx.emit(e.x + Math.sin(e.facing) * 0.6, e.y + 0.05, e.z + Math.cos(e.facing) * 0.6, { count: 3, color: '#6f6555', speed: 1, up: 0.6, life: 0.5, size: 0.35, gravity: 0.5 });
      }
      if (ctx && !e.dead && !stun && Math.random() < dt * 0.35) {
        b.head.updateWorldMatrix(true, false);
        const n = b.head.localToWorld(new THREE.Vector3(0, 0, 0.75));
        ctx.fx.emit(n.x, n.y, n.z, { count: 4, color: '#8a8070', speed: 0.8, up: 0.2, life: 0.6, size: 0.25, gravity: -0.3 });
      }
    }
  }

  shockwave(x, y, z) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: '#ffb36a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, y, z); this.scene.add(m); this.shock.push({ m, t: 0 });
  }

  clear() {
    for (const e of this.list) this.dispose(e);
    for (const s of this.shots) this.scene.remove(s.m);
    for (const o of this.orbs) this.scene.remove(o.g);
    this.list = []; this.shots = []; this.orbs = [];
  }
}
