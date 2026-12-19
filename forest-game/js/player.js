// 主角「小燈」：大頭、短手短腳的比例，提著會真的照亮森林的螢燈
// 角色用骨架綁定：膝蓋、手肘會彎，披風、圍巾、帽尖、提燈會跟著動作甩動，臉上有眨眼和表情
import * as THREE from 'three';
import { damp, dampAngle, clamp, angleDiff } from './util.js';
import { fabricNormal } from './textures.js';
import { Rig, Pose, T, lathe, chainW, smooth, spring } from './rig.js';

let FAB = null;
const M = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75 }, o));
// 布料：加上細細的織紋法線
const C = (color, o = {}) => {
  if (!FAB) { FAB = fabricNormal(); FAB.repeat.set(5, 5); }
  return M(color, Object.assign({ roughness: 0.92, normalMap: FAB, normalScale: new THREE.Vector2(0.55, 0.55) }, o));
};
const ns = m => { m.userData.noShadow = true; return m; };

// 燈就提在手上，距離太近會把角色照到過曝：限制點光源照在角色身上的最大強度
// 另外加一道冷色輪廓光，讓角色在黑暗中也看得清楚
export function softPointLights(s) {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>',
    THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
      'getPointLightInfo( pointLight, geometryPosition, directLight ); { float mx = max(max(directLight.color.r, directLight.color.g), directLight.color.b); if (mx > 2.0) directLight.color *= 2.0 / mx; }'))
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse += vec3(0.32, 0.45, 0.7) * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * 0.55;
      reflectedLight.indirectDiffuse += material.diffuseColor * vec3(0.3, 0.22, 0.15) * (0.3 + 0.7 * saturate(dot(geometryNormal, geometryViewDir)));`);
}

const SIDES = [[-1, 'R'], [1, 'L']]; // 角色面向 +z，右手在 -x

function buildModel() {
  const mat = {
    skin: M('#f2c6a0', { roughness: 0.5 }), cloak: C('#2d6b64', { side: THREE.DoubleSide }), tunic: C('#7d5634', { side: THREE.DoubleSide }),
    pants: C('#2c2c3a'), boot: M('#4a2e1a', { roughness: 0.55 }), scarf: C('#c4462f', { side: THREE.DoubleSide }), hair: M('#4a2b19', { roughness: 0.55 }),
    sclera: ns(M('#fbf6ee', { roughness: 0.3 })), iris: ns(M('#21495a', { roughness: 0.25 })), dark: ns(M('#120a0a', { roughness: 0.2 })),
    white: ns(new THREE.MeshBasicMaterial({ color: '#ffffff' })), cheek: ns(M('#f29a8a', { roughness: 0.6 })), mouth: ns(M('#6a2420', { roughness: 0.5 })),
    belt: M('#3e2714', { roughness: 0.6 }), leather: M('#5c3b22', { roughness: 0.62 }), gold: ns(M('#d9a94a', { metalness: 0.85, roughness: 0.3 })),
    blade: M('#d5dde6', { metalness: 0.9, roughness: 0.18, emissive: '#6fb8ff', emissiveIntensity: 0.18 }),
    gem: ns(M('#2f7fd8', { roughness: 0.15, emissive: '#3aa0ff', emissiveIntensity: 0.8 })),
    glass: ns(new THREE.MeshStandardMaterial({ color: '#ffd28a', emissive: '#ffa53a', emissiveIntensity: 1.2, roughness: 0.3 })),
    iron: M('#2b2b2e', { metalness: 0.75, roughness: 0.4 }),
  };
  const R = new Rig();
  // 骨架（靜止姿勢，單位公尺，腳底在 0）
  R.bone('hips', null, 0, 0.5, 0);
  R.bone('spine', 'hips', 0, 0.1, 0);
  R.bone('chest', 'spine', 0, 0.2, 0);
  R.bone('neck', 'chest', 0, 0.12, 0);
  R.bone('head', 'neck', 0, 0.06, 0);
  const H = 0.22; // 頭的中心在 head 骨頭上方 0.22
  R.bone('hood1', 'head', 0, 0.05 + H, -0.3);
  R.bone('mouth', 'head', 0, -0.115 + H, 0.3);
  R.bone('mouthO', 'head', 0, -0.118 + H, 0.302);
  for (const [s, S] of SIDES) {
    R.bone('eye' + S, 'head', s * 0.112, -0.012 + H, 0.31);
    R.bone('lid' + S, 'head', s * 0.115, -0.005 + H + 0.08, 0.292);
    R.bone('brow' + S, 'head', s * 0.118, 0.098 + H, 0.3);
    R.bone('sh' + S, 'chest', s * 0.3, 0.06, 0).rotation.order = 'YXZ';
    R.bone('el' + S, 'sh' + S, 0, -0.16, 0);
    R.bone('ha' + S, 'el' + S, 0, -0.15, 0);
    R.bone('th' + S, 'hips', s * 0.13, -0.04, 0);
    R.bone('kn' + S, 'th' + S, 0, -0.17, 0);
    R.bone('ft' + S, 'kn' + S, 0, -0.17, 0);
  }
  R.bone('swd', 'haR', -0.03, -0.02, 0);
  R.bone('lant', 'haL', 0.03, -0.05, 0.02);
  R.bone('cp0', 'chest', 0, 0.18, -0.24);
  for (let i = 1; i < 4; i++) R.bone('cp' + i, 'cp' + (i - 1), 0, -0.18, 0);
  R.bone('tl0', 'chest', 0.08, 0.04, -0.22);
  for (let i = 1; i < 3; i++) R.bone('tl' + i, 'tl' + (i - 1), 0, -0.12, 0);

  /* ---- 頭 ---- */
  R.add(new THREE.SphereGeometry(0.34, 34, 24), mat.skin, 'head', T(0, H, 0, 0, 0, 0, 1, 0.96, 0.95));
  for (const [s, S] of SIDES) {
    R.add(new THREE.SphereGeometry(0.068, 18, 14), mat.sclera, 'head', T(s * 0.115, -0.005 + H, 0.292, 0, 0, 0, 0.85, 1.18, 0.5));
    R.add(new THREE.SphereGeometry(0.052, 16, 12), mat.iris, 'eye' + S, T(0, 0, 0, 0, 0, 0, 0.85, 1.15, 0.45));
    R.add(new THREE.SphereGeometry(0.03, 12, 10), mat.dark, 'eye' + S, T(0, -0.002, 0.012, 0, 0, 0, 0.85, 1.15, 0.4));
    R.add(new THREE.SphereGeometry(0.015, 8, 6), mat.white, 'eye' + S, T(0.018, 0.034, 0.023));
    R.add(new THREE.SphereGeometry(0.007, 6, 5), mat.white, 'eye' + S, T(-0.012, -0.023, 0.02));
    // 眼皮：以眼睛頂端為支點縮放，平常只露出一條，眨眼時整個蓋下來
    R.add(new THREE.SphereGeometry(0.0748, 18, 12), mat.skin, 'lid' + S, T(0, -0.0883, 0.004, 0, 0, 0, 0.87, 1.18, 0.53));
    R.add(new THREE.CapsuleGeometry(0.011, 0.06, 3, 6), mat.hair, 'brow' + S, T(0, 0, 0, -0.35, 0, Math.PI / 2 + s * 0.18));
    R.add(new THREE.SphereGeometry(0.055, 12, 8), mat.cheek, 'head', T(s * 0.195, -0.085 + H, 0.25, 0, 0, 0, 1, 0.6, 0.4));
  }
  R.add(new THREE.SphereGeometry(0.04, 12, 10), mat.skin, 'head', T(0, -0.04 + H, 0.33, 0, 0, 0, 1, 0.8, 0.9));
  R.add(new THREE.TorusGeometry(0.032, 0.008, 6, 14, Math.PI), mat.mouth, 'mouth', T(0, 0, 0, -0.3, 0, Math.PI));
  R.add(new THREE.SphereGeometry(0.042, 14, 10), mat.mouth, 'mouthO', T(0, 0, 0, 0, 0, 0, 1, 0.8, 0.32));
  R.add(new THREE.SphereGeometry(0.026, 10, 8), mat.cheek, 'mouthO', T(0, -0.016, 0.006, 0, 0, 0, 1.1, 0.5, 0.4));
  // 瀏海：幾撮尖尖的髮束
  [[-0.2, 0.17, 0.25, 0.5, 0.2], [-0.11, 0.2, 0.28, 0.25, 0.24], [-0.02, 0.21, 0.29, 0.05, 0.25], [0.08, 0.2, 0.285, -0.2, 0.24], [0.17, 0.18, 0.26, -0.45, 0.21], [-0.27, 0.05, 0.2, 0.25, 0.26], [0.27, 0.05, 0.2, -0.25, 0.26]].forEach(([x, y, z, rz, h]) => {
    R.add(new THREE.ConeGeometry(0.075, h, 12), mat.hair, 'head', T(x, y - h * 0.3 + H, z, Math.PI + 0.45, 0, rz, 1, 1, 0.6));
  });
  R.add(new THREE.SphereGeometry(0.3, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), mat.hair, 'head', T(0, 0.06 + H, 0.02));
  // 兜帽：前方開口的球殼、加厚的帽緣、垂在腦後的尖角（尖角有自己的骨頭，會晃）
  const ph0 = Math.PI / 2 + 0.82, tl = Math.PI * 0.66;
  R.add(new THREE.SphereGeometry(0.385, 32, 20, ph0, Math.PI * 2 - 1.64, 0, tl), mat.cloak, 'head', T(0, 0.02 + H, -0.01));
  {
    const Rr = 0.385, pts = [];
    const at = (phi, th) => new THREE.Vector3(-Rr * Math.cos(phi) * Math.sin(th), Rr * Math.cos(th) + 0.02 + H, Rr * Math.sin(phi) * Math.sin(th) - 0.01);
    for (let i = 0; i <= 10; i++) pts.push(at(Math.PI / 2 - 0.82, tl * (1 - i / 10) + 0.02));
    for (let i = 1; i <= 10; i++) pts.push(at(Math.PI / 2 + 0.82, tl * (i / 10) + 0.02));
    R.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.032, 8, false), mat.cloak, 'head');
  }
  const tipG = new THREE.ConeGeometry(0.16, 0.55, 16, 4); tipG.translate(0, 0.275, 0);
  { const p = tipG.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) - y * y * 0.35); } tipG.computeVertexNormals(); }
  R.add(tipG, mat.cloak, 'hood1', T(0, 0, 0, -1.75));
  R.add(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 14), mat.skin, 'neck', T(0, 0.03, 0));

  /* ---- 身體 ---- */
  // 軀幹跨過臀、腰、胸三根骨頭，彎腰時會平滑變形
  const torsoW = p => { const wh = smooth(-0.02, -0.16, p.y), wc = smooth(0.06, 0.22, p.y); return [['hips', wh], ['chest', wc], ['spine', Math.max(0, 1 - wh - wc)]]; };
  R.add(new THREE.SphereGeometry(0.3, 26, 18), mat.tunic, 'spine', T(0, 0.1, 0, 0, 0, 0, 1, 1.12, 0.86), torsoW);
  // 上衣下擺：靠近大腿的部分跟著腿擺
  const skirtW = p => {
    const low = smooth(0.04, -0.09, p.y) * 0.55, f = low * Math.exp(-(((Math.abs(p.x) - 0.13) / 0.13) ** 2));
    return [['hips', 1 - f], [p.x < 0 ? 'thR' : 'thL', f]];
  };
  R.add(lathe([[0.34, -0.09], [0.335, -0.06], [0.3, 0.02], [0.27, 0.1]], 28), mat.tunic, 'hips', T(0, 0, 0, 0, 0, 0, 1, 1, 0.88), skirtW);
  R.add(new THREE.TorusGeometry(0.286, 0.04, 10, 32), mat.belt, 'hips', T(0, 0.08, 0, Math.PI / 2, 0, 0, 1, 0.88, 1));
  R.add(new THREE.BoxGeometry(0.1, 0.08, 0.035), mat.gold, 'hips', T(0, 0.08, 0.262));
  R.add(new THREE.TorusGeometry(0.31, 0.017, 6, 40), mat.leather, 'spine', T(0, 0.12, 0, Math.PI / 2, 0.62, 0, 1, 0.86, 1), torsoW);
  R.add(new THREE.BoxGeometry(0.15, 0.13, 0.08, 2, 2, 2), mat.leather, 'hips', T(0.29, 0, 0.06, 0, 0.9, 0));
  R.add(new THREE.BoxGeometry(0.155, 0.05, 0.085), mat.belt, 'hips', T(0.29, 0.055, 0.06, 0, 0.9, 0));
  // 圍巾、圍巾結與尾端
  R.add(new THREE.TorusGeometry(0.2, 0.075, 12, 26), mat.scarf, 'chest', T(0, 0.16, 0, Math.PI / 2));
  R.add(new THREE.SphereGeometry(0.06, 12, 10), mat.scarf, 'chest', T(0.1, 0.12, 0.17, 0, 0, 0, 1, 0.8, 0.8));
  const tailG = new THREE.PlaneGeometry(0.13, 0.36, 2, 8); tailG.translate(0, -0.15, 0);
  { const p = tailG.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getY(i) * 14) * 0.015); tailG.computeVertexNormals(); }
  R.add(tailG, mat.scarf, 'tl0', null, chainW(['tl0', 'tl1', 'tl2'], 0.12));
  // 斗篷：四節骨頭，有垂墜皺褶；領口兩顆金扣
  const capeG = new THREE.PlaneGeometry(0.6, 0.66, 10, 12); capeG.translate(0, -0.33, 0);
  { const p = capeG.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), t = -y / 0.66; p.setX(i, x * (1 + t * 0.25)); p.setZ(i, -Math.cos(x * 22) * 0.018 * t - Math.abs(x) * 0.12); if (t > 0.95) p.setY(i, y + Math.cos(x * 9) * 0.02); } capeG.computeVertexNormals(); }
  R.add(capeG, mat.cloak, 'cp0', null, chainW(['cp0', 'cp1', 'cp2', 'cp3'], 0.18));
  for (const s of [-1, 1]) R.add(new THREE.SphereGeometry(0.03, 10, 8), mat.gold, 'chest', T(s * 0.17, 0.12, 0.13));

  /* ---- 手臂 ---- */
  for (const [s, S] of SIDES) {
    const armW = p => { const k = smooth(-0.11, -0.2, p.y); return [['sh' + S, 1 - k], ['el' + S, k]]; };
    R.add(lathe([[0, -0.26], [0.06, -0.25], [0.064, -0.2], [0.068, -0.14], [0.074, -0.06], [0.076, 0.02], [0.06, 0.06], [0, 0.075]], 16), mat.tunic, 'sh' + S, null, armW);
    R.add(new THREE.CylinderGeometry(0.072, 0.064, 0.09, 14), mat.leather, 'el' + S, T(0, -0.085, 0));
    R.add(new THREE.TorusGeometry(0.073, 0.016, 6, 16), mat.leather, 'el' + S, T(0, -0.04, 0, Math.PI / 2));
    // 手套：手掌、彎起的手指、拇指
    R.add(new THREE.SphereGeometry(0.08, 16, 12), mat.leather, 'ha' + S, T(0, 0, 0.005, 0, 0, 0, 1, 1.05, 0.92));
    R.add(new THREE.CapsuleGeometry(0.03, 0.07, 4, 8), mat.leather, 'ha' + S, T(0, -0.045, 0.045, 0, 0, Math.PI / 2));
    R.add(new THREE.CapsuleGeometry(0.026, 0.04, 3, 8), mat.leather, 'ha' + S, T(s * -0.04, 0, 0.05, 0, 0, 0.6 * s));
  }
  // 右肩皮革護肩與鉚釘
  R.add(new THREE.SphereGeometry(0.115, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat.leather, 'shR', T(-0.025, 0.02, 0, 0, 0, -0.35, 1, 0.75, 1.05));
  for (const a of [-0.6, 0, 0.6]) R.add(new THREE.SphereGeometry(0.012, 6, 5), mat.gold, 'shR', T(-0.07 + Math.sin(a) * 0.0, 0.06, Math.sin(a) * 0.08));

  /* ---- 劍 ---- */
  R.add(new THREE.CylinderGeometry(0.024, 0.026, 0.16, 10), mat.leather, 'swd');
  for (const y of [-0.05, 0, 0.05]) R.add(new THREE.TorusGeometry(0.026, 0.006, 5, 12), mat.belt, 'swd', T(0, y, 0, Math.PI / 2));
  R.add(new THREE.SphereGeometry(0.036, 12, 10), mat.gold, 'swd', T(0, 0.1, 0));
  R.add(new THREE.SphereGeometry(0.02, 10, 8), mat.gem, 'swd', T(0, 0.1, 0.022));
  R.add(new THREE.BoxGeometry(0.24, 0.036, 0.06), mat.gold, 'swd', T(0, -0.09, 0));
  for (const s of [-1, 1]) R.add(new THREE.SphereGeometry(0.03, 10, 8), mat.gold, 'swd', T(s * 0.125, -0.08, 0));
  R.add(new THREE.SphereGeometry(0.022, 10, 8), mat.gem, 'swd', T(0, -0.09, 0.03));
  const bs = new THREE.Shape(); bs.moveTo(-0.032, 0); bs.lineTo(-0.03, 0.6); bs.lineTo(0, 0.71); bs.lineTo(0.03, 0.6); bs.lineTo(0.032, 0); bs.closePath();
  const bladeG = new THREE.ExtrudeGeometry(bs, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1 });
  bladeG.translate(0, 0, -0.004); bladeG.rotateZ(Math.PI); bladeG.translate(0, -0.11, 0);
  R.add(bladeG, mat.blade, 'swd');
  // 劍身中央的血槽
  for (const z of [-0.0102, 0.0102]) R.add(new THREE.BoxGeometry(0.012, 0.46, 0.002), mat.iron, 'swd', T(0, -0.38, z));

  /* ---- 左手的螢燈：六角燈籠，提把就是擺動的支點 ---- */
  const L = (g, m, x = 0, y = 0, z = 0, rx = 0) => R.add(g, m, 'lant', T(x, y - 0.12, z, rx));
  L(new THREE.TorusGeometry(0.035, 0.007, 6, 14, Math.PI), mat.iron, 0, 0.07, 0);
  L(new THREE.ConeGeometry(0.095, 0.07, 6), mat.iron, 0, 0.03, 0);
  L(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 6), mat.iron, 0, 0.075, 0);
  L(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 12), mat.glass, 0, -0.07, 0);
  L(new THREE.CylinderGeometry(0.088, 0.075, 0.032, 6), mat.iron, 0, -0.15, 0);
  L(new THREE.CylinderGeometry(0.082, 0.082, 0.014, 6), mat.iron, 0, -0.004, 0);
  for (let i = 0; i < 6; i++) L(new THREE.BoxGeometry(0.01, 0.14, 0.01), mat.iron, Math.cos(i * 1.047) * 0.077, -0.075, Math.sin(i * 1.047) * 0.077);

  /* ---- 腿 ---- */
  for (const [s, S] of SIDES) {
    const legW = p => { const k = smooth(-0.12, -0.21, p.y); return [['th' + S, 1 - k], ['kn' + S, k]]; };
    R.add(lathe([[0, -0.26], [0.066, -0.25], [0.07, -0.2], [0.074, -0.15], [0.082, -0.08], [0.088, -0.02], [0.082, 0.03], [0, 0.06]], 16), mat.pants, 'th' + S, null, legW);
    R.add(new THREE.CylinderGeometry(0.098, 0.092, 0.16, 16), mat.boot, 'kn' + S, T(0, -0.12, 0.01));
    R.add(new THREE.TorusGeometry(0.098, 0.022, 8, 20), mat.boot, 'kn' + S, T(0, -0.045, 0.01, Math.PI / 2));
    R.add(new THREE.TorusGeometry(0.096, 0.011, 6, 20), mat.belt, 'kn' + S, T(0, -0.11, 0.01, Math.PI / 2));
    R.add(new THREE.BoxGeometry(0.018, 0.03, 0.03), mat.gold, 'kn' + S, T(s * 0.1, -0.11, 0.02));
    R.add(new THREE.SphereGeometry(0.115, 18, 12), mat.boot, 'ft' + S, T(0, -0.03, 0.05, 0, 0, 0, 0.95, 0.72, 1.4));
    R.add(new THREE.CylinderGeometry(0.105, 0.105, 0.03, 18), mat.belt, 'ft' + S, T(0, -0.09, 0.05, 0, 0, 0, 1, 1, 1.45));
  }

  R.build();
  for (const m of R.meshes) { m.frustumCulled = false; m.receiveShadow = false; }
  for (const k in mat) { const m = mat[k]; if (m.isMeshStandardMaterial && m !== mat.glass) { m.onBeforeCompile = softPointLights; m.customProgramCacheKey = () => 'soft'; } }
  const light = new THREE.PointLight('#ffc27a', 22, 24, 1.4); light.position.y = -0.2; R.b.lant.add(light);
  return { root: R.root, R, b: R.b, mat, light, glass: mat.glass, blade: mat.blade };
}

/* ---------- 動作用的關鍵姿勢 ---------- */
// 角色面向 +z：x 正＝往前彎（膝蓋例外是往後彎），手肘負值＝往前彎；手臂 z 往外：右手負、左手正
const ATK = {
  1: { // 正手橫斬：由右往左
    wind: { shR: [-1.3, -1.9, -0.15], elR: [-0.95], swd: [-0.1], chest: [0.05, -0.5, 0], spine: [0.1, -0.25, 0], hips: [0, -0.12, 0], neck: [0, 0, 0],
      thR: [0.25, 0, 0], knR: [0.35], ftR: [-0.25], thL: [-0.35, 0, 0], knL: [0.5], ftL: [-0.1], shL: [-0.3, 0, 0.6], elL: [-0.5], off: [0, -0.05, 0] },
    hit: { shR: [-1.45, 1.35, -0.1], elR: [-0.1], swd: [-0.2], chest: [0.12, 0.55, 0], spine: [0.18, 0.3, 0], hips: [0, 0.2, 0], neck: [0, 0, 0],
      thR: [0.5, 0, 0], knR: [0.2], ftR: [-0.25], thL: [-0.6, 0, 0], knL: [0.7], ftL: [-0.1], shL: [-0.15, 0, 1.0], elL: [-0.3], off: [0, -0.1, 0.04] },
  },
  2: { // 反手斜劈：由左上往右下
    wind: { shR: [-2.3, 1.1, 0], elR: [-1.1], swd: [-0.25], chest: [-0.05, 0.55, 0], spine: [0.05, 0.25, 0], hips: [0, 0.15, 0], neck: [0, 0, 0],
      thR: [-0.35, 0, 0], knR: [0.5], ftR: [-0.1], thL: [0.25, 0, 0], knL: [0.35], ftL: [-0.25], shL: [-0.2, 0, 0.9], elL: [-0.4], off: [0, -0.04, 0] },
    hit: { shR: [-1.0, -1.55, -0.25], elR: [-0.12], swd: [-0.15], chest: [0.2, -0.6, 0], spine: [0.22, -0.3, 0], hips: [0, -0.2, 0], neck: [0, 0, 0],
      thR: [-0.65, 0, 0], knR: [0.75], ftR: [-0.1], thL: [0.5, 0, 0], knL: [0.2], ftL: [-0.25], shL: [-0.5, 0, 0.55], elL: [-0.45], off: [0, -0.1, 0.04] },
  },
};
const SPIN = { // 迴旋斬：蓄力、躍起轉一圈、落地
  coil: { shR: [-1.45, -2.2, 0], elR: [-0.5], swd: [-0.1], chest: [0.15, -0.6, 0], spine: [0.15, -0.2, 0], hips: [0, -0.3, 0], neck: [0, 0, 0],
    thR: [-0.4, 0, -0.1], knR: [0.9], ftR: [-0.5], thL: [-0.4, 0, 0.1], knL: [0.9], ftL: [-0.5], shL: [-0.6, 0, 0.5], elL: [-0.9], off: [0, -0.14, 0] },
  go: { shR: [-1.5, -1.4, 0], elR: [-0.05], swd: [-0.12], chest: [0.05, 0.1, 0], spine: [0.05, 0, 0], hips: [0, -0.3, 0],
    thR: [-0.55, 0, -0.15], knR: [1.1], ftR: [0.2], thL: [-0.2, 0, 0.15], knL: [0.7], ftL: [0.2], shL: [-0.2, 0, 1.3], elL: [-0.2], off: [0, 0, 0] },
  land: { shR: [-1.2, -0.9, -0.2], elR: [-0.3], swd: [0], chest: [0.2, 0.2, 0], spine: [0.2, 0, 0],
    thR: [-0.5, 0, -0.1], knR: [0.9], ftR: [-0.4], thL: [-0.3, 0, 0.1], knL: [0.7], ftL: [-0.4], shL: [-0.4, 0, 0.8], elL: [-0.5], off: [0, -0.12, 0] },
};
const RISE = { thR: [-1.1, 0, 0], knR: [1.6], ftR: [0.3], thL: [0.35, 0, 0], knL: [0.55], ftL: [0.25], shR: [-0.5, 0, -0.75], elR: [-0.6], swd: [0.5],
  shL: [-1.75, 0, 0.3], elL: [-0.4], spine: [-0.08, 0, 0], chest: [0, 0, 0], head: [-0.18, 0, 0] };
const FALL = { thR: [-0.45, 0, -0.12], knR: [0.75], ftR: [0.1], thL: [-0.15, 0, 0.12], knL: [0.4], ftL: [0.1], shR: [-0.2, 0, -1.1], elR: [-0.4], swd: [0.6],
  shL: [-0.6, 0, 1.0], elL: [-0.5], spine: [0.05, 0, 0], chest: [0, 0, 0], head: [0.12, 0, 0] };
const ROLL = { thR: [-1.8, 0, 0], knR: [2.3], ftR: [0.5], thL: [-1.8, 0, 0], knL: [2.3], ftL: [0.5], spine: [0.55, 0, 0], chest: [0.35, 0, 0], neck: [0.3, 0, 0], head: [0.4, 0, 0],
  shR: [-1.1, 0, -0.3], elR: [-1.4], swd: [1.2], shL: [-1.2, 0, 0.3], elL: [-1.3] };
const DEATH = { off: [0, -0.24, 0], hips: [0, 0, 0], thR: [-0.1, 0, -0.05], knR: [1.6], ftR: [0.55], thL: [-0.15, 0, 0.05], knL: [1.6], ftL: [0.55],
  spine: [0.45, 0, 0], chest: [0.25, 0, 0], neck: [0.2, 0, 0], head: [0.45, 0, 0.15], shR: [-0.35, 0, -0.15], elR: [-0.4], swd: [0.9], shL: [-0.2, 0, 0.1], elL: [-0.3] };
const PLANT = { off: [0, -0.17, 0], thL: [-1.2, 0, 0.05], knL: [1.3], ftL: [-0.1], thR: [0.3, 0, -0.05], knR: [1.75], ftR: [0.6], spine: [0.35, 0, 0], chest: [0.1, 0, 0],
  head: [0.3, 0, 0], shL: [-1.3, 0, 0.05], elL: [-0.25], shR: [0.1, 0, -0.3], elR: [-0.3], swd: [0.6] };
// 由姿勢驅動的骨頭（臉、披風、提燈另外處理）
const BODY = ['hips', 'spine', 'chest', 'neck', 'head', 'shR', 'elR', 'haR', 'shL', 'elL', 'haL', 'swd', 'thR', 'knR', 'ftR', 'thL', 'knL', 'ftL'];
const easeOut = (x, p = 2.4) => 1 - Math.pow(1 - clamp(x, 0, 1), p);
const easeInOut = x => { x = clamp(x, 0, 1); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };

/* ---------- 劍光：記錄劍身的軌跡，畫成漸淡的光帶 ---------- */
class Trail {
  constructor(scene) {
    this.max = 48; this.life = 0.16; this.s = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.max * 2 * 3); this.aA = new Float32Array(this.max * 2); this.aS = new Float32Array(this.max * 2);
    for (let i = 0; i < this.max; i++) { this.aS[i * 2] = 0; this.aS[i * 2 + 1] = 1; }
    const idx = []; for (let i = 0; i < this.max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.aA, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aS', new THREE.BufferAttribute(this.aS, 1));
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color('#8fd6ff') } },
      vertexShader: 'attribute float aA; attribute float aS; varying float vA; varying float vS; void main(){ vA = aA; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uC; varying float vA; varying float vS; void main(){ float a = vA * smoothstep(0.0, 1.0, vS); vec3 c = mix(uC, vec3(1.0), vS * vS * vA); gl_FragColor = vec4(c * a * 1.5, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }
  push(a, b) { this.s.unshift({ a: a.clone(), b: b.clone(), age: 0 }); if (this.s.length > 14) this.s.pop(); }
  update(dt) {
    for (const p of this.s) p.age += dt;
    while (this.s.length && this.s[this.s.length - 1].age > this.life) this.s.pop();
    const S = this.s, n = S.length;
    if (n < 2) { this.mesh.geometry.setDrawRange(0, 0); return; }
    // 用 Catmull-Rom 在取樣點之間補點，畫面掉格時光帶也是圓滑的
    let k = 0;
    const cr = (p0, p1, p2, p3, t, out, o) => {
      const t2 = t * t, t3 = t2 * t;
      for (let c = 0; c < 3; c++) {
        const a0 = p0.getComponent(c), a1 = p1.getComponent(c), a2 = p2.getComponent(c), a3 = p3.getComponent(c);
        out[o + c] = 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t2 + (-a0 + 3 * a1 - 3 * a2 + a3) * t3);
      }
    };
    for (let i = 0; i < n - 1 && k < this.max - 1; i++) {
      const i0 = Math.max(0, i - 1), i2 = i + 1, i3 = Math.min(n - 1, i + 2);
      for (let j = 0; j < 3 && k < this.max - 1; j++) {
        const t = j / 3;
        cr(S[i0].a, S[i].a, S[i2].a, S[i3].a, t, this.pos, k * 6);
        cr(S[i0].b, S[i].b, S[i2].b, S[i3].b, t, this.pos, k * 6 + 3);
        const age = S[i].age + (S[i2].age - S[i].age) * t, f = 1 - (i + t) / (n - 1);
        const al = clamp(1 - age / this.life, 0, 1) * Math.pow(f, 0.6) * 0.85;
        this.aA[k * 2] = al; this.aA[k * 2 + 1] = al; k++;
      }
    }
    const last = S[n - 1];
    this.pos.set([last.a.x, last.a.y, last.a.z, last.b.x, last.b.y, last.b.z], k * 6);
    this.aA[k * 2] = 0; this.aA[k * 2 + 1] = 0; k++;
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aA.needsUpdate = true;
    g.setDrawRange(0, (k - 1) * 6);
  }
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export class Player {
  constructor(scene) {
    this.m = buildModel();
    scene.add(this.m.root);
    this.pos = new THREE.Vector3(0, 0, 5);
    this.vel = new THREE.Vector3();
    this.facing = Math.PI; this.maxHp = 10; this.hp = 10; this.energy = 0;
    this.grounded = true; this.coyote = 0; this.jumpBuf = 0;
    this.atk = null; this.combo = 0; this.comboWindow = 0; this.atkQueued = false;
    this.dashT = 0; this.dashCd = 0; this.dashDir = new THREE.Vector3();
    this.invuln = 0; this.hurtT = 0; this.dead = false;
    this.walk = 0; this.squash = 1;
    this.knock = new THREE.Vector3();
    // 動作狀態
    this.rollT = 0; this.landT = 0; this.landK = 0; this.plantT = 0; this.deadT = 0; this.idleT = 0; this.airW = 0;
    this.blinkT = 1.5; this.blink = 0; this.turn = 0; this.prevFacing = this.facing; this.lastStep = 0;
    this.prevVel = new THREE.Vector3(); this.accF = 0; this.accL = 0;
    this.face = { lid: 0.1, tilt: 0, brY: 0, brZ: 0, smile: 1, open: 0, frown: 0, gx: 0, gy: 0 };
    this.spr = {};
    for (const k of ['cp0', 'cp1', 'cp2', 'cp3', 'cpz', 'tl0', 'tl1', 'tl2', 'tlz', 'hood', 'lx', 'lz']) this.spr[k] = { x: 0, v: 0 };
    this.tgt = new Pose(BODY); this.cur = new Pose(BODY); this.tmp = new Pose(BODY);
    this.trail = new Trail(scene);
  }

  get alive() { return !this.dead; }

  // 種下光種時的跪地動作
  plant() { this.plantT = 0.9; }

  // ctx: { world, sfx, fx, onAttack(hitInfo) }
  update(dt, inp, camYaw, ctx) {
    const { world } = ctx;
    this.ctx = ctx;
    this.invuln = Math.max(0, this.invuln - dt); this.hurtT = Math.max(0, this.hurtT - dt);
    this.dashCd = Math.max(0, this.dashCd - dt); this.comboWindow = Math.max(0, this.comboWindow - dt);
    this.jumpBuf = Math.max(0, this.jumpBuf - dt); this.coyote = Math.max(0, this.coyote - dt);

    if (this.dead) { this.deadT += dt; this.animate(dt, 0); return; }

    // 依相機方向換算移動
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    let mx = rx * inp.x + fx * inp.y, mz = rz * inp.x + fz * inp.y;
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    const moving = ml > 0.08;
    this.idleT = moving || this.atk ? 0 : this.idleT + dt;

    if (inp.jump) this.jumpBuf = 0.15;
    if (inp.attack) this.atkQueued = true;

    // 衝刺翻滾
    if (inp.dash && this.dashCd <= 0 && !this.atk) {
      this.dashT = 0.26; this.dashCd = 0.75; this.invuln = Math.max(this.invuln, 0.3); this.rollT = 0.42; this.plantT = 0;
      if (moving) this.dashDir.set(mx, 0, mz).normalize(); else this.dashDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
      this.facing = Math.atan2(this.dashDir.x, this.dashDir.z);
      ctx.sfx.dash();
    }

    // 攻擊（三段連擊，第三段是迴旋斬）
    if (this.atkQueued && !this.atk && this.dashT <= 0) {
      this.atkQueued = false;
      this.combo = this.comboWindow > 0 ? (this.combo % 3) + 1 : 1;
      const spin = this.combo === 3;
      // 自動轉向附近的敵人
      const tgt = ctx.nearestTarget && ctx.nearestTarget(this.pos, 4.5);
      if (tgt) this.facing = Math.atan2(tgt.x - this.pos.x, tgt.z - this.pos.z);
      else if (moving) this.facing = Math.atan2(mx, mz);
      this.atk = { t: 0, dur: spin ? 0.5 : 0.3, step: this.combo, hit: false, spin };
      this.rollT = 0; this.plantT = 0;
      ctx.sfx.swing(this.combo);
    }

    let speed = 6.4;
    let tx = mx * speed, tz = mz * speed;
    if (this.atk) { tx *= 0.25; tz *= 0.25; }
    if (this.plantT > 0.25) { tx *= 0.15; tz *= 0.15; }
    if (this.dashT > 0) {
      this.dashT -= dt; tx = this.dashDir.x * 15; tz = this.dashDir.z * 15;
      if (Math.random() < 0.6) ctx.fx.emit(this.pos.x, this.pos.y + 0.4, this.pos.z, { count: 2, color: '#9fe8ff', speed: 1, up: 0.5, life: 0.4, size: 0.3, gravity: 0 });
    }
    const acc = this.grounded ? 14 : 5;
    this.vel.x = damp(this.vel.x, tx, this.dashT > 0 ? 30 : acc, dt);
    this.vel.z = damp(this.vel.z, tz, this.dashT > 0 ? 30 : acc, dt);
    if (moving && !this.atk && this.dashT <= 0) this.facing = dampAngle(this.facing, Math.atan2(mx, mz), 14, dt);

    // 揮劍時向前小踏步
    if (this.atk) {
      const a = this.atk; const prev = a.t; a.t += dt;
      if (prev < 0.08 && a.t >= 0.08 && !a.spin) { this.vel.x += Math.sin(this.facing) * 4.5; this.vel.z += Math.cos(this.facing) * 4.5; }
      const hitAt = a.spin ? 0.22 : 0.1;
      if (!a.hit && a.t >= hitAt) {
        a.hit = true;
        ctx.onAttack({ x: this.pos.x, y: this.pos.y + 0.8, z: this.pos.z, facing: this.facing, arc: a.spin ? Math.PI : 1.35, range: a.spin ? 2.9 : 2.6, dmg: a.spin ? 2 : 1, knock: a.spin ? 11 : 7 });
      }
      if (a.t >= a.dur) { this.atk = null; this.comboWindow = 0.38; }
    }

    // 跳躍與重力
    if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0)) {
      this.vel.y = 10.5; this.grounded = false; this.coyote = 0; this.jumpBuf = 0; this.squash = 1.25; this.plantT = 0; ctx.sfx.jump();
    }
    this.vel.y -= (this.vel.y > 0 && inp.jumpHeld ? 24 : 34) * dt;
    this.knock.multiplyScalar(Math.exp(-8 * dt));
    world.move(this.pos, (this.vel.x + this.knock.x) * dt, (this.vel.z + this.knock.z) * dt, 0.34);
    this.pos.y += this.vel.y * dt;
    const g = world.floor(this.pos.x, this.pos.z);
    if (this.pos.y <= g) {
      if (!this.grounded && this.vel.y < -3) { this.landT = 0.24; this.landK = clamp((-this.vel.y - 3) / 10, 0.3, 1); }
      if (!this.grounded && this.vel.y < -6) { this.squash = 0.78; ctx.fx.emit(this.pos.x, g + 0.1, this.pos.z, { count: 6, color: '#7f8a70', speed: 2, up: 0.5, life: 0.5, size: 0.22, gravity: 1 }); }
      this.pos.y = g; this.vel.y = 0; this.grounded = true; this.coyote = 0.1;
    } else if (this.pos.y > g + 0.05) {
      if (this.grounded) this.coyote = 0.1;
      this.grounded = false;
    }

    this.animate(dt, moving ? ml : 0);
  }

  animate(dt, moveAmt) {
    dt = Math.min(dt, 0.05);
    const m = this.m, b = m.b, t = performance.now() / 1000, Q = this.tgt.clear(), A = this.tmp, F = this.face;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const sf = Math.sin(this.facing), cf = Math.cos(this.facing);
    const vf = this.vel.x * sf + this.vel.z * cf, vl = this.vel.x * cf - this.vel.z * sf;
    if (dt > 0) {
      this.turn = damp(this.turn, angleDiff(this.prevFacing, this.facing) / dt, 10, dt);
      const ax = (this.vel.x - this.prevVel.x) / dt, az = (this.vel.z - this.prevVel.z) / dt;
      this.accF = damp(this.accF, clamp(ax * sf + az * cf, -60, 60), 12, dt);
      this.accL = damp(this.accL, clamp(ax * cf - az * sf, -60, 60), 12, dt);
    }
    this.prevFacing = this.facing; this.prevVel.copy(this.vel);
    this.rollT = Math.max(0, this.rollT - dt); this.landT = Math.max(0, this.landT - dt); this.plantT = Math.max(0, this.plantT - dt);
    const rolling = this.rollT > 0 && !this.atk && !this.dead;
    const flinch = this.dead ? 0 : smooth(0.62, 0.92, this.hurtT);

    /* 待機：呼吸、重心左右換、站久了會四處張望 */
    const br = Math.sin(t * 2.1), ws = Math.sin(t * 0.85), look = smooth(1.5, 3.5, this.idleT);
    Q.key({
      spine: [0.03 + 0.012 * br, 0, 0], chest: [0.02 * br, 0, 0], hips: [0, 0, 0.03 * ws],
      thR: [-0.05, 0, -0.03 * ws], thL: [-0.05, 0, -0.03 * ws], knR: [0.1], knL: [0.1], ftR: [-0.05], ftL: [-0.05],
      shR: [0.06, 0, -0.15 - 0.02 * br], elR: [-0.3], swd: [0.35], shL: [-0.42, 0, 0.14 + 0.02 * br], elL: [-0.62],
      neck: [0, Math.sin(t * 0.45) * 0.15 * look, 0],
      head: [-0.04 + Math.sin(t * 0.31) * 0.07 * look, Math.sin(t * 0.45) * 0.35 * look, Math.sin(t * 0.27) * 0.05 * look],
      off: [0.012 * ws, -0.006 * br, 0],
    });

    /* 走、跑：膝蓋在擺盪期彎起、腳掌落地、骨盆和肩膀反向扭轉、手臂和腳交叉擺 */
    this.walk += dt * (3 + hs * 2.8) * (hs > 0.25 ? 1 : 0);
    if (hs > 0.05 && this.grounded) {
      const w = smooth(0.2, 2.2, hs), r = smooth(3.4, 6.2, hs), ph = this.walk, sp = Math.sin(ph), cp = Math.cos(ph);
      A.clear();
      const Al = 0.55 + 0.3 * r;
      for (const [sg, S] of [[1, 'R'], [-1, 'L']]) {
        const sj = sp * sg, cj = cp * sg;
        const th = -sj * Al - 0.06 * r, kn = 0.14 + (0.85 + 0.65 * r) * Math.pow(Math.max(0, cj), 1.2) + 0.12 * r;
        A.r['th' + S].set(th, 0, 0); A.r['kn' + S].set(kn, 0, 0); A.r['ft' + S].set(-(th + kn) * 0.65 + 0.3 * Math.max(0, -sj) * r, 0, 0);
      }
      const B = 0.5 + 0.35 * r;
      A.r.hips.set(0, 0.16 * sp, 0.03 * cp + clamp(-this.turn * hs * 0.012, -0.25, 0.25));
      A.r.spine.set(0.08 + 0.2 * r, 0, 0); A.r.chest.set(0.03 + 0.05 * r, -0.3 * sp, 0);
      A.r.head.set(-(0.11 + 0.25 * r) * 0.7, 0.13 * sp, 0);
      A.r.shR.set(sp * B + 0.08 * r, 0, -0.14); A.r.elR.set(-(0.35 + 0.85 * r) - 0.25 * Math.max(0, -sp), 0, 0); A.r.swd.set(0.35 + 0.45 * r, 0, 0);
      A.r.shL.set(-sp * B * 0.4 - 0.38, 0, 0.15); A.r.elL.set(-0.7 - 0.35 * r, 0, 0);
      A.off.set(0, -(0.03 + 0.04 * r) * Math.abs(sp) + 0.01 * r, 0);
      Q.lerp(A, w);
      // 腳步揚起的塵土
      const st = Math.floor((this.walk + Math.PI / 2) / Math.PI);
      if (st !== this.lastStep) {
        this.lastStep = st;
        if (hs > 4 && this.ctx && !this.atk) {
          (st % 2 ? b.ftL : b.ftR).getWorldPosition(_v);
          this.ctx.fx.emit(_v.x, _v.y, _v.z, { count: 3, color: '#8a8270', speed: 0.8, up: 0.6, life: 0.45, size: 0.22, gravity: 0.5 });
        }
      }
    }

    /* 空中：上升時抬腿舉燈，下降時張開手腳 */
    this.airW = damp(this.airW, !this.grounded && !rolling && !this.dead ? 1 : 0, 12, dt);
    if (this.airW > 0.01) { const f = smooth(3, -5, this.vel.y); Q.key(RISE, this.airW * (1 - f)); Q.key(FALL, this.airW * f); }

    /* 落地：屈膝緩衝 */
    if (this.landT > 0 && !this.atk) {
      const c = this.landK * (this.landT / 0.24);
      Q.off.y -= 0.12 * c; Q.r.thR.x -= 0.6 * c; Q.r.thL.x -= 0.6 * c; Q.r.knR.x += 1.1 * c; Q.r.knL.x += 1.1 * c;
      Q.r.ftR.x -= 0.5 * c; Q.r.ftL.x -= 0.5 * c; Q.r.spine.x += 0.3 * c; Q.r.head.x -= 0.15 * c; Q.r.shR.z -= 0.35 * c; Q.r.shL.z += 0.35 * c;
    }

    /* 種光種：單膝跪下，把燈舉到地面上方 */
    if (this.plantT > 0) Q.key(PLANT, smooth(0, 0.15, this.plantT) * smooth(0.9, 0.72, this.plantT));

    /* 攻擊：蓄力 → 揮出 → 收勢，身體跟著扭轉、前腳踏出 */
    let spinA = 0, record = false;
    if (this.atk && !this.dead) {
      const a = this.atk, k = Math.min(1, a.t / a.dur);
      if (!a.spin) {
        const K = ATK[a.step], kw = 0.2, ks = 0.58;
        Q.key(K.wind, easeOut(k / kw, 2));
        if (k > kw) Q.key(K.hit, easeOut((k - kw) / (ks - kw), 2.2));
        record = k > 0.16 && k < 0.66;
      } else {
        const kw = 0.18, ke = 0.78;
        Q.key(SPIN.coil, easeOut(k / kw, 2));
        if (k > kw) Q.key(SPIN.go, smooth(kw, kw + 0.12, k));
        if (k > ke) Q.key(SPIN.land, smooth(ke, 0.92, k));
        spinA = Math.PI * 2 * easeInOut((k - kw) / (ke - kw));
        Q.off.y += 0.22 * Math.sin(Math.PI * clamp((k - kw) / (ke - kw), 0, 1));
        record = k > kw && k < 0.86;
      }
      // 頭維持看著前方
      Q.r.head.y = -(Q.r.hips.y + Q.r.spine.y + Q.r.chest.y) * 0.8;
      Q.r.hips.y += spinA;
    }

    /* 翻滾：縮成一團往前滾一圈 */
    let rollA = 0;
    if (rolling) {
      const k = 1 - this.rollT / 0.42;
      Q.key(ROLL, smooth(0, 0.2, k) * smooth(1, 0.78, k));
      rollA = Math.PI * 2 * easeInOut(k);
      Q.off.y += 0.1 * Math.sin(k * Math.PI);
    }

    /* 受傷：往後一縮 */
    if (flinch > 0) {
      Q.r.spine.x -= 0.45 * flinch; Q.r.head.x -= 0.3 * flinch; Q.r.shR.z -= 0.7 * flinch; Q.r.shL.z += 0.7 * flinch;
      Q.r.knR.x += 0.3 * flinch; Q.r.knL.x += 0.3 * flinch; Q.off.y -= 0.04 * flinch;
    }

    /* 倒下：跪地垂頭 */
    if (this.dead) Q.key(DEATH, smooth(0, 0.5, this.deadT));

    /* 看向附近的敵人 */
    let gaze = 0;
    if (this.ctx && !this.dead && !this.atk && !rolling && this.ctx.nearestTarget) {
      const e = this.ctx.nearestTarget(this.pos, 9);
      if (e) { gaze = clamp(angleDiff(this.facing, Math.atan2(e.x - this.pos.x, e.z - this.pos.z)), -1.2, 1.2); Q.r.head.y += gaze * 0.5; Q.r.neck.y += gaze * 0.2; }
    }

    /* 套用到骨頭：平滑追上目標姿勢，攻擊與翻滾時追得快 */
    const C = this.cur, rate = this.atk ? 30 : rolling ? 26 : this.dead ? 6 : 13;
    C.r.hips.x = Q.r.hips.x + angleDiff(Q.r.hips.x, C.r.hips.x);
    C.r.hips.y = Q.r.hips.y + angleDiff(Q.r.hips.y, C.r.hips.y);
    for (const n of BODY) { const c = C.r[n], q = Q.r[n]; c.x = damp(c.x, q.x, rate, dt); c.y = damp(c.y, q.y, rate, dt); c.z = damp(c.z, q.z, rate, dt); }
    C.off.x = damp(C.off.x, Q.off.x, rate, dt); C.off.y = damp(C.off.y, Q.off.y, rate, dt); C.off.z = damp(C.off.z, Q.off.z, rate, dt);
    if (this.atk && this.atk.spin) C.r.hips.y = Q.r.hips.y;
    if (rolling) C.r.hips.x = rollA;
    for (const n of BODY) { const c = C.r[n]; b[n].rotation.set(c.x, c.y, c.z); }
    b.hips.position.copy(b.hips.userData.rest).add(C.off);

    /* 披風、圍巾、帽尖、提燈：彈簧跟隨 */
    const S = this.spr, pitch = (rolling ? 0 : C.r.hips.x) + C.r.spine.x + C.r.chest.x;
    const wind = Math.sin(t * 2.3) * 0.04 + Math.sin(t * 5.1) * 0.025 * (1 + hs * 0.2);
    const fallLift = this.grounded ? 0 : clamp(-this.vel.y * 0.05, -0.4, 0.9);
    b.cp0.rotation.x = spring(S.cp0, clamp(-pitch * 0.9 + 0.1 + Math.max(0, vf) * 0.075 + fallLift + wind, -0.6, 1.5), 70, 11, dt);
    b.cp1.rotation.x = spring(S.cp1, 0.06 + Math.max(0, vf) * 0.03 + wind * 1.4 - this.accF * 0.004 + fallLift * 0.3, 110, 10, dt);
    b.cp2.rotation.x = spring(S.cp2, 0.05 + Math.max(0, vf) * 0.03 + wind * 1.8, 120, 9, dt);
    b.cp3.rotation.x = spring(S.cp3, 0.04 + Math.max(0, vf) * 0.03 + wind * 2.2, 130, 8, dt);
    b.cp0.rotation.z = spring(S.cpz, clamp(-this.turn * 0.08 - vl * 0.05, -0.5, 0.5), 60, 9, dt);
    b.tl0.rotation.x = spring(S.tl0, clamp(-pitch * 0.8 + 0.15 + Math.max(0, vf) * 0.11 + fallLift + wind * 1.5, -0.5, 1.6), 80, 8, dt);
    b.tl1.rotation.x = spring(S.tl1, 0.1 + Math.max(0, vf) * 0.04 + Math.sin(t * 6 + 1) * 0.1, 120, 7, dt);
    b.tl2.rotation.x = spring(S.tl2, 0.1 + Math.max(0, vf) * 0.04 + Math.sin(t * 7 + 2) * 0.12, 140, 6, dt);
    b.tl0.rotation.z = spring(S.tlz, clamp(-this.turn * 0.1 - vl * 0.06, -0.6, 0.6) + 0.15, 60, 7, dt);
    b.hood1.rotation.x = spring(S.hood, clamp(-this.vel.y * 0.03, -0.35, 0.45) + Math.max(0, vf) * 0.02 - C.r.head.x * 0.5, 150, 9, dt);
    const armP = pitch + C.r.shL.x + C.r.elL.x;
    b.lant.rotation.x = spring(S.lx, -armP - this.accF * 0.012, 55, 4.5, dt);
    b.lant.rotation.z = spring(S.lz, -(C.r.shL.z + C.r.hips.z) - this.accL * 0.012, 55, 4.5, dt);

    /* 臉：眨眼、表情、看向敵人 */
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinkT = 2 + Math.random() * 3.5; this.blink = 0.13; }
    this.blink = Math.max(0, this.blink - dt);
    let lid = 0.1, tilt = 0, brY = 0, brZ = 0, smile = 1, open = 0, frown = 0;
    if (this.dead) { lid = 1; smile = 0.8; frown = 1; }
    else if (this.atk) { lid = 0.4; tilt = 0.35; brY = -0.012; brZ = 0.4; smile = 0; open = 0.9; }
    else if (flinch > 0.1) { lid = 0.75; brZ = -0.35; brY = 0.01; smile = 0; open = 0.5; }
    else if (rolling) { lid = 0.55; smile = 0.6; open = 0.2; }
    else if (!this.grounded) { open = this.vel.y > 0 ? 0.55 : 0.3; smile = 0.3; brY = 0.01; }
    else if (this.plantT > 0) { lid = 0.3; }
    if (this.blink > 0 && !this.dead) lid = 1;
    const fr = 30;
    F.lid = damp(F.lid, lid, fr, dt); F.tilt = damp(F.tilt, tilt, fr, dt); F.brY = damp(F.brY, brY, fr, dt); F.brZ = damp(F.brZ, brZ, fr, dt);
    F.smile = damp(F.smile, smile, 18, dt); F.open = damp(F.open, open, 22, dt); F.frown = damp(F.frown, frown, 8, dt);
    if (Math.random() < dt * 0.6) F.gy = (Math.random() - 0.5) * 0.008;
    F.gx = damp(F.gx, clamp(gaze * 0.03, -0.012, 0.012) + Math.sin(t * 0.37) * 0.004 * look, 10, dt);
    for (const [s, S2] of SIDES) {
      b['lid' + S2].scale.set(1, Math.max(0.02, F.lid), 1); b['lid' + S2].rotation.z = s * F.tilt;
      b['brow' + S2].position.y = b['brow' + S2].userData.rest.y + F.brY; b['brow' + S2].rotation.z = s * F.brZ;
      b['eye' + S2].position.set(b['eye' + S2].userData.rest.x + F.gx, b['eye' + S2].userData.rest.y + F.gy, b['eye' + S2].userData.rest.z);
    }
    b.mouth.scale.setScalar(Math.max(0.001, F.smile)); b.mouth.rotation.z = F.frown * Math.PI;
    b.mouthO.scale.set(Math.max(0.001, 0.4 + F.open * 0.6) * (F.open > 0.02 ? 1 : 0.001), Math.max(0.001, F.open), Math.max(0.001, F.open));

    /* 整體：位置、朝向、跳躍時的壓扁拉長 */
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.facing;
    this.squash = damp(this.squash, 1, 10, dt);
    m.root.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
    m.light.intensity = this.dead ? damp(m.light.intensity, 4, 3, dt) : 22 + Math.sin(t * 9) * 1.1 + Math.sin(t * 23) * 0.6;
    m.blade.emissiveIntensity = this.atk ? 1.4 : 0.18;

    /* 劍光 */
    if (record) {
      m.root.updateMatrixWorld(true);
      b.swd.localToWorld(_v.set(0, -0.3, 0)); b.swd.localToWorld(_v2.set(0, -0.84, 0));
      this.trail.push(_v, _v2);
    }
    this.trail.update(dt);

    // 受傷閃爍
    const blink = this.invuln > 0 && this.hurtT > 0 && Math.floor(this.invuln * 18) % 2 === 0;
    m.root.visible = !blink;
  }

  damage(n, fromX, fromZ, ctx) {
    if (this.dead || this.invuln > 0) return false;
    this.hp = Math.max(0, this.hp - n); this.invuln = 1.0; this.hurtT = 1.0;
    const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, d = Math.hypot(dx, dz) || 1;
    this.knock.set(dx / d * 9, 0, dz / d * 9); this.vel.y = Math.max(this.vel.y, 4);
    this.atk = null; this.plantT = 0;
    ctx.sfx.hurt(); ctx.shake(0.35);
    ctx.fx.emit(this.pos.x, this.pos.y + 1, this.pos.z, { count: 14, color: '#ff6a5a', speed: 4, life: 0.5, size: 0.25 });
    if (this.hp <= 0) { this.dead = true; this.deadT = 0; this.atk = null; ctx.onDeath(); }
    return true;
  }

  respawn(x, z, world) {
    this.dead = false; this.deadT = 0; this.hp = this.maxHp; this.invuln = 2; this.hurtT = 0;
    this.rollT = 0; this.plantT = 0; this.landT = 0; this.atk = null;
    this.pos.set(x, world.floor(x, z) + 0.5, z); this.vel.set(0, 0, 0); this.knock.set(0, 0, 0);
  }
}
