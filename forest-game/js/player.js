// 主角「小燈」：大頭、短手短腳的比例，提著會真的照亮森林的螢燈
import * as THREE from 'three';
import { damp, dampAngle, clamp } from './util.js';

import { fabricNormal } from './textures.js';
import { compactGroup } from './fx.js';

let FAB = null;
const M = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75 }, o));
// 布料：加上細細的織紋法線
const C = (color, o = {}) => {
  if (!FAB) { FAB = fabricNormal(); FAB.repeat.set(5, 5); }
  return M(color, Object.assign({ roughness: 0.92, normalMap: FAB, normalScale: new THREE.Vector2(0.55, 0.55) }, o));
};

// 燈就提在手上，距離太近會把角色照到過曝：限制點光源照在角色身上的最大強度
// 另外加一道冷色輪廓光，讓角色在黑暗中也看得清楚
export function softPointLights(s) {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>',
    THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
      'getPointLightInfo( pointLight, geometryPosition, directLight ); { float mx = max(max(directLight.color.r, directLight.color.g), directLight.color.b); if (mx > 2.0) directLight.color *= 2.0 / mx; }'))
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse += vec3(0.32, 0.45, 0.7) * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * 0.55;`);
}

function buildModel() {
  const mat = {
    skin: M('#f2c6a0', { roughness: 0.5 }), cloak: C('#2d6b64'), tunic: C('#7d5634'), pants: C('#2c2c3a'),
    boot: M('#4a2e1a', { roughness: 0.55 }), sole: M('#1d140c', { roughness: 0.8 }), scarf: C('#c4462f'), hair: M('#4a2b19', { roughness: 0.55 }),
    sclera: M('#fbf6ee', { roughness: 0.3 }), iris: M('#21495a', { roughness: 0.25 }), pupil: M('#0a0a0c', { roughness: 0.2 }),
    white: new THREE.MeshBasicMaterial({ color: '#ffffff' }), cheek: M('#f29a8a', { roughness: 0.6 }), brow: M('#3a2214'), mouth: M('#8a3a2c', { roughness: 0.5 }),
    belt: M('#3e2714', { roughness: 0.6 }), leather: M('#5c3b22', { roughness: 0.62 }), gold: M('#d9a94a', { metalness: 0.85, roughness: 0.3 }),
    blade: M('#d5dde6', { metalness: 0.9, roughness: 0.18, emissive: '#6fb8ff', emissiveIntensity: 0.18 }),
    gem: M('#2f7fd8', { roughness: 0.15, emissive: '#3aa0ff', emissiveIntensity: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: '#ffd28a', emissive: '#ffa53a', emissiveIntensity: 1.2, roughness: 0.3 }),
    iron: M('#2b2b2e', { metalness: 0.75, roughness: 0.4 }),
  };
  const mesh = (g, m, x = 0, y = 0, z = 0, parent) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; if (parent) parent.add(o); return o; };
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);

  // 軀幹與上衣下擺
  const torso = mesh(new THREE.SphereGeometry(0.3, 26, 18), mat.tunic, 0, 0.7, 0, body); torso.scale.set(1, 1.12, 0.86);
  const skirt = mesh(new THREE.LatheGeometry([[0.27, 0.6], [0.3, 0.52], [0.335, 0.44], [0.34, 0.41]].map(([x, y]) => new THREE.Vector2(x, y)), 26), mat.tunic, 0, 0, 0, body);
  skirt.scale.z = 0.88; skirt.material = mat.tunic.clone(); skirt.material.side = THREE.DoubleSide;
  const belt = mesh(new THREE.TorusGeometry(0.286, 0.04, 10, 32), mat.belt, 0, 0.58, 0, body); belt.rotation.x = Math.PI / 2; belt.scale.y = 0.88;
  mesh(new THREE.BoxGeometry(0.1, 0.08, 0.035), mat.gold, 0, 0.58, 0.262, body);
  // 斜背帶與腰包
  const strap = mesh(new THREE.TorusGeometry(0.31, 0.017, 6, 40), mat.leather, 0, 0.72, 0, body); strap.rotation.set(Math.PI / 2, 0.62, 0); strap.scale.set(1, 0.86, 1);
  const bag = mesh(new THREE.BoxGeometry(0.15, 0.13, 0.08, 2, 2, 2), mat.leather, 0.29, 0.5, 0.06, body); bag.rotation.y = 0.9;
  mesh(new THREE.BoxGeometry(0.155, 0.05, 0.085), mat.belt, 0.29, 0.555, 0.06, body).rotation.y = 0.9;
  // 圍巾
  const scarf = mesh(new THREE.TorusGeometry(0.2, 0.075, 12, 26), mat.scarf, 0, 0.96, 0, body); scarf.rotation.x = Math.PI / 2;
  const tailG = new THREE.PlaneGeometry(0.13, 0.36, 2, 6); tailG.translate(0, -0.15, 0);
  { const p = tailG.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getY(i) * 14) * 0.015); tailG.computeVertexNormals(); }
  const tail = mesh(tailG, mat.scarf.clone(), 0.08, 0.84, -0.22, body); tail.material.side = THREE.DoubleSide;
  // 斗篷：有垂墜皺褶
  const capeG = new THREE.PlaneGeometry(0.6, 0.66, 10, 8); capeG.translate(0, -0.33, 0);
  { const p = capeG.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), t = -y / 0.66; p.setX(i, x * (1 + t * 0.25)); p.setZ(i, -Math.cos(x * 22) * 0.018 * t - Math.abs(x) * 0.12); if (t > 0.95) p.setY(i, y + Math.cos(x * 9) * 0.02); } capeG.computeVertexNormals(); }
  const cape = mesh(capeG, mat.cloak.clone(), 0, 0.98, -0.24, body); cape.material.side = THREE.DoubleSide;

  // 頭（佔身高約四成）
  const head = new THREE.Group(); head.position.set(0, 1.2, 0); body.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.34, 34, 24), mat.skin, 0, 0, 0, head); skull.scale.set(1, 0.96, 0.95);
  for (const s of [-1, 1]) {
    const sc = mesh(new THREE.SphereGeometry(0.068, 18, 14), mat.sclera, s * 0.115, -0.005, 0.292, head); sc.scale.set(0.85, 1.18, 0.5);
    const ir = mesh(new THREE.SphereGeometry(0.052, 16, 12), mat.iris, s * 0.112, -0.012, 0.31, head); ir.scale.set(0.85, 1.15, 0.45);
    const pu = mesh(new THREE.SphereGeometry(0.03, 12, 10), mat.pupil, s * 0.112, -0.014, 0.322, head); pu.scale.set(0.85, 1.15, 0.4);
    mesh(new THREE.SphereGeometry(0.015, 8, 6), mat.white, s * 0.112 + 0.018, 0.022, 0.333, head);
    mesh(new THREE.SphereGeometry(0.007, 6, 5), mat.white, s * 0.112 - 0.012, -0.035, 0.33, head);
    const br = mesh(new THREE.CapsuleGeometry(0.011, 0.06, 3, 6), mat.brow, s * 0.118, 0.098, 0.3, head); br.rotation.set(-0.35, 0, Math.PI / 2 + s * 0.18);
    const ck = mesh(new THREE.SphereGeometry(0.055, 12, 8), mat.cheek, s * 0.195, -0.085, 0.25, head); ck.scale.set(1, 0.6, 0.4);
  }
  mesh(new THREE.SphereGeometry(0.04, 12, 10), mat.skin, 0, -0.04, 0.33, head).scale.set(1, 0.8, 0.9);
  const mouth = mesh(new THREE.TorusGeometry(0.032, 0.008, 6, 14, Math.PI), mat.mouth, 0, -0.115, 0.3, head); mouth.rotation.set(-0.3, 0, Math.PI);
  // 瀏海：幾撮尖尖的髮束
  [[-0.2, 0.17, 0.25, 0.5, 0.2], [-0.11, 0.2, 0.28, 0.25, 0.24], [-0.02, 0.21, 0.29, 0.05, 0.25], [0.08, 0.2, 0.285, -0.2, 0.24], [0.17, 0.18, 0.26, -0.45, 0.21], [-0.27, 0.05, 0.2, 0.25, 0.26], [0.27, 0.05, 0.2, -0.25, 0.26]].forEach(([x, y, z, rz, h]) => {
    const lock = mesh(new THREE.ConeGeometry(0.075, h, 12), mat.hair, x, y - h * 0.3, z, head);
    lock.rotation.set(Math.PI + 0.45, 0, rz); lock.scale.z = 0.6;
  });
  mesh(new THREE.SphereGeometry(0.3, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), mat.hair, 0, 0.06, 0.02, head);
  // 兜帽：前方開口的球殼、加厚的帽緣、垂在腦後的尖角
  const ph0 = Math.PI / 2 + 0.82, tl = Math.PI * 0.66;
  const hoodG = new THREE.SphereGeometry(0.385, 32, 20, ph0, Math.PI * 2 - 1.64, 0, tl);
  const hoodM = mat.cloak.clone(); hoodM.side = THREE.DoubleSide;
  mesh(hoodG, hoodM, 0, 0.02, -0.01, head);
  {
    const R = 0.385, pts = [];
    const at = (phi, th) => new THREE.Vector3(-R * Math.cos(phi) * Math.sin(th), R * Math.cos(th) + 0.02, R * Math.sin(phi) * Math.sin(th) - 0.01);
    for (let i = 0; i <= 10; i++) pts.push(at(Math.PI / 2 - 0.82, tl * (1 - i / 10) + 0.02));
    for (let i = 1; i <= 10; i++) pts.push(at(Math.PI / 2 + 0.82, tl * (i / 10) + 0.02));
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.032, 8, false), mat.cloak, 0, 0, 0, head);
  }
  const tipG = new THREE.ConeGeometry(0.16, 0.55, 16, 4); tipG.translate(0, 0.275, 0);
  { const p = tipG.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) - y * y * 0.35); } tipG.computeVertexNormals(); }
  const tip = mesh(tipG, mat.cloak, 0, 0.05, -0.3, head); tip.rotation.x = -1.75;

  // 四肢
  const limb = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 14);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.13, 0.46, 0); body.add(hip);
    mesh(limb(0.085, 0.16), mat.pants, 0, -0.13, 0, hip);
    mesh(new THREE.CylinderGeometry(0.098, 0.092, 0.16, 16), mat.boot, 0, -0.29, 0.01, hip);
    const cuff = mesh(new THREE.TorusGeometry(0.098, 0.022, 8, 20), mat.boot, 0, -0.215, 0.01, hip); cuff.rotation.x = Math.PI / 2;
    const foot = mesh(new THREE.SphereGeometry(0.115, 18, 12), mat.boot, 0, -0.37, 0.05, hip); foot.scale.set(0.95, 0.72, 1.4);
    const sole = mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.03, 18), mat.sole, 0, -0.43, 0.05, hip); sole.scale.z = 1.45;
    legs.push(hip);
    const sh = new THREE.Group(); sh.position.set(s * 0.3, 0.86, 0); sh.rotation.order = 'YXZ'; body.add(sh);
    const arm = mesh(limb(0.07, 0.15), mat.tunic, 0, -0.12, 0, sh); arm.rotation.z = s * 0.12;
    const glove = mesh(new THREE.CylinderGeometry(0.072, 0.064, 0.08, 14), mat.leather, s * 0.025, -0.245, 0, sh); glove.rotation.z = s * 0.12;
    const hand = mesh(new THREE.SphereGeometry(0.082, 16, 12), mat.skin, s * 0.03, -0.31, 0, sh);
    mesh(new THREE.CapsuleGeometry(0.026, 0.04, 3, 8), mat.skin, s * -0.03, -0.3, 0.05, sh).rotation.z = 0.6 * s;
    arms.push({ sh, hand });
  }
  // 右手的劍
  const sword = new THREE.Group(); sword.position.set(-0.03, -0.33, 0); arms[0].sh.add(sword);
  mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.16, 10), mat.leather, 0, 0, 0, sword);
  for (const y of [-0.05, 0, 0.05]) { const w = mesh(new THREE.TorusGeometry(0.026, 0.006, 5, 12), mat.belt, 0, y, 0, sword); w.rotation.x = Math.PI / 2; }
  mesh(new THREE.SphereGeometry(0.036, 12, 10), mat.gold, 0, 0.1, 0, sword);
  mesh(new THREE.SphereGeometry(0.02, 10, 8), mat.gem, 0, 0.1, 0.022, sword);
  mesh(new THREE.BoxGeometry(0.24, 0.036, 0.06), mat.gold, 0, -0.09, 0, sword);
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.03, 10, 8), mat.gold, s * 0.125, -0.08, 0, sword);
  mesh(new THREE.SphereGeometry(0.022, 10, 8), mat.gem, 0, -0.09, 0.03, sword);
  const bs = new THREE.Shape(); bs.moveTo(-0.032, 0); bs.lineTo(-0.03, 0.6); bs.lineTo(0, 0.71); bs.lineTo(0.03, 0.6); bs.lineTo(0.032, 0); bs.closePath();
  const bladeG = new THREE.ExtrudeGeometry(bs, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1 });
  bladeG.translate(0, 0, -0.004); bladeG.rotateZ(Math.PI); bladeG.translate(0, -0.11, 0);
  const blade = mesh(bladeG, mat.blade, 0, 0, 0, sword);
  sword.rotation.x = 0.35;
  // 左手的螢燈：六角燈籠
  const lantern = new THREE.Group(); lantern.position.set(0.03, -0.36, 0.02); arms[1].sh.add(lantern);
  const lbody = new THREE.Group(); lbody.position.y = -0.12; lantern.add(lbody);
  const handle = mesh(new THREE.TorusGeometry(0.035, 0.007, 6, 14, Math.PI), mat.iron, 0, 0.07, 0, lbody);
  mesh(new THREE.ConeGeometry(0.095, 0.07, 6), mat.iron, 0, 0.03, 0, lbody);
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 6), mat.iron, 0, 0.075, 0, lbody);
  mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 12), mat.glass, 0, -0.07, 0, lbody);
  mesh(new THREE.CylinderGeometry(0.088, 0.075, 0.032, 6), mat.iron, 0, -0.15, 0, lbody);
  mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.014, 6), mat.iron, 0, -0.004, 0, lbody);
  for (let i = 0; i < 6; i++) mesh(new THREE.BoxGeometry(0.01, 0.14, 0.01), mat.iron, Math.cos(i * 1.047) * 0.077, -0.075, Math.sin(i * 1.047) * 0.077, lbody);
  const light = new THREE.PointLight('#ffc27a', 22, 24, 1.4); light.position.y = -0.08; lbody.add(light);

  // 把同一個骨架群組裡、材質相同、不會各自動的零件合併成一個網格，減少繪製次數
  const keep = new Set([cape, tail, blade, skirt]);
  // 眼睛、眉毛、扣環這類小零件不投影
  root.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingSphere(); if (o.geometry.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z) < 0.07) o.castShadow = false; } });
  [body, head, sword, lbody, ...legs, ...arms.map(a => a.sh)].forEach(g => compactGroup(g, keep));
  root.traverse(o => { if (o.isMesh) { o.receiveShadow = false; if (o.material.isMeshStandardMaterial && o.material !== mat.glass) { o.material.onBeforeCompile = softPointLights; o.material.customProgramCacheKey = () => 'soft'; } } });
  return { root, body, head, legs, arms, sword, blade, cape, tail, lantern, lbody, light, mat, glass: mat.glass };
}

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
    // 揮劍軌跡
    const arcLen = Math.PI * 0.95;
    const slashG = new THREE.RingGeometry(0.7, 2.35, 40, 1, 0, arcLen);
    slashG.rotateX(-Math.PI / 2);
    // 圓弧中心在本地座標的方位角，用來把開口對準面向
    this.slashYaw = Math.atan2(Math.cos(arcLen / 2), -Math.sin(arcLen / 2));
    this.slash = new THREE.Mesh(slashG, new THREE.MeshBasicMaterial({ color: '#cfefff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(this.slash);
  }

  get alive() { return !this.dead; }

  // ctx: { world, sfx, fx, onAttack(hitInfo) }
  update(dt, inp, camYaw, ctx) {
    const { world } = ctx;
    const m = this.m;
    this.invuln = Math.max(0, this.invuln - dt); this.hurtT = Math.max(0, this.hurtT - dt);
    this.dashCd = Math.max(0, this.dashCd - dt); this.comboWindow = Math.max(0, this.comboWindow - dt);
    this.jumpBuf = Math.max(0, this.jumpBuf - dt); this.coyote = Math.max(0, this.coyote - dt);

    if (this.dead) { m.body.rotation.z = damp(m.body.rotation.z, 1.4, 6, dt); m.light.intensity = damp(m.light.intensity, 4, 3, dt); return; }

    // 依相機方向換算移動
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    let mx = rx * inp.x + fx * inp.y, mz = rz * inp.x + fz * inp.y;
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    const moving = ml > 0.08;

    if (inp.jump) this.jumpBuf = 0.15;
    if (inp.attack) this.atkQueued = true;

    // 衝刺翻滾
    if (inp.dash && this.dashCd <= 0 && !this.atk) {
      this.dashT = 0.26; this.dashCd = 0.75; this.invuln = Math.max(this.invuln, 0.3);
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
      ctx.sfx.swing(this.combo);
    }

    let speed = 6.4;
    let tx = mx * speed, tz = mz * speed;
    if (this.atk) { tx *= 0.25; tz *= 0.25; }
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
      this.vel.y = 10.5; this.grounded = false; this.coyote = 0; this.jumpBuf = 0; this.squash = 1.25; ctx.sfx.jump();
    }
    this.vel.y -= (this.vel.y > 0 && inp.jumpHeld ? 24 : 34) * dt;
    this.knock.multiplyScalar(Math.exp(-8 * dt));
    world.move(this.pos, (this.vel.x + this.knock.x) * dt, (this.vel.z + this.knock.z) * dt, 0.34);
    this.pos.y += this.vel.y * dt;
    const g = world.floor(this.pos.x, this.pos.z);
    if (this.pos.y <= g) {
      if (!this.grounded && this.vel.y < -6) { this.squash = 0.72; ctx.fx.emit(this.pos.x, g + 0.1, this.pos.z, { count: 6, color: '#7f8a70', speed: 2, up: 0.5, life: 0.5, size: 0.22, gravity: 1 }); }
      this.pos.y = g; this.vel.y = 0; this.grounded = true; this.coyote = 0.1;
    } else if (this.pos.y > g + 0.05) {
      if (this.grounded) this.coyote = 0.1;
      this.grounded = false;
    }

    this.animate(dt, moving ? ml : 0);
  }

  animate(dt, moveAmt) {
    const m = this.m, t = performance.now() / 1000;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.walk += dt * (4 + hs * 1.6) * (moveAmt > 0 ? 1 : 0);
    const sw = Math.sin(this.walk * 1.0) * Math.min(1, hs / 5);
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.facing;
    this.squash = damp(this.squash, 1, 10, dt);
    m.body.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
    m.body.position.y = this.grounded ? Math.abs(Math.sin(this.walk)) * 0.07 * Math.min(1, hs / 4) : 0;

    const air = !this.grounded;
    m.legs[0].rotation.x = air ? -0.6 : sw * 0.85;
    m.legs[1].rotation.x = air ? 0.35 : -sw * 0.85;
    m.body.rotation.x = damp(m.body.rotation.x, this.dashT > 0 ? 0.5 : hs * 0.025, 10, dt);
    m.body.rotation.z = damp(m.body.rotation.z, 0, 8, dt);
    m.head.rotation.z = Math.sin(t * 1.3) * 0.04;
    m.head.rotation.x = -sw * 0.05;
    // 左手：提燈，自然擺動
    const L = m.arms[1].sh;
    L.rotation.x = damp(L.rotation.x, air ? -1.1 : -sw * 0.6 - 0.15, 12, dt);
    L.rotation.z = damp(L.rotation.z, air ? 0.5 : 0.12, 10, dt);
    m.lbody.rotation.x = damp(m.lbody.rotation.x, -L.rotation.x - this.vel.z * 0.01, 6, dt);
    m.lbody.rotation.z = Math.sin(t * 2.1) * 0.08 + sw * 0.1;
    m.light.intensity = 22 + Math.sin(t * 9) * 1.1 + Math.sin(t * 23) * 0.6;
    // 右手：持劍
    const R = m.arms[0].sh;
    let spinY = 0;
    if (this.atk) {
      const a = this.atk, k = Math.min(1, a.t / a.dur), e = 1 - Math.pow(1 - k, 3);
      if (a.spin) {
        R.rotation.set(-1.45, -1.2, 0); spinY = -e * Math.PI * 2;
        m.body.rotation.y = spinY;
      } else {
        const from = a.step === 1 ? -1.5 : 1.3, to = a.step === 1 ? 1.3 : -1.5;
        R.rotation.x = -1.45; R.rotation.y = from + (to - from) * e; R.rotation.z = 0;
        m.body.rotation.y = (from + (to - from) * e) * 0.3;
      }
      m.sword.rotation.x = damp(m.sword.rotation.x, 1.45, 30, dt);
      this.updateSlash(a, e);
    } else {
      R.rotation.x = damp(R.rotation.x, air ? -1.0 : sw * 0.6 - 0.1, 12, dt);
      R.rotation.y = damp(R.rotation.y, 0, 12, dt);
      R.rotation.z = damp(R.rotation.z, air ? -0.5 : -0.12, 10, dt);
      m.body.rotation.y = damp(m.body.rotation.y, 0, 12, dt);
      m.sword.rotation.x = damp(m.sword.rotation.x, 0.35, 12, dt);
      this.slash.material.opacity = damp(this.slash.material.opacity, 0, 18, dt);
    }
    m.cape.rotation.x = damp(m.cape.rotation.x, 0.15 + hs * 0.08 + (air ? 0.6 : 0) + Math.sin(t * 3) * 0.04, 6, dt);
    m.tail.rotation.x = m.cape.rotation.x * 0.8 + Math.sin(t * 5) * 0.1;
    // 受傷閃爍
    const blink = this.invuln > 0 && this.hurtT > 0 && Math.floor(this.invuln * 18) % 2 === 0;
    m.root.visible = !blink;
    m.blade.material.emissiveIntensity = this.atk ? 1.4 : 0.18;
  }

  updateSlash(a, e) {
    const s = this.slash;
    s.position.set(this.pos.x, this.pos.y + 0.85, this.pos.z);
    const spin = a.spin ? -e * Math.PI * 2 : 0;
    s.rotation.set(0, this.facing + spin - this.slashYaw, 0);
    s.scale.setScalar(a.spin ? 1.15 : 1);
    s.material.opacity = Math.sin(Math.min(1, e) * Math.PI) * 0.55;
  }

  damage(n, fromX, fromZ, ctx) {
    if (this.dead || this.invuln > 0) return false;
    this.hp = Math.max(0, this.hp - n); this.invuln = 1.0; this.hurtT = 1.0;
    const dx = this.pos.x - fromX, dz = this.pos.z - fromZ, d = Math.hypot(dx, dz) || 1;
    this.knock.set(dx / d * 9, 0, dz / d * 9); this.vel.y = Math.max(this.vel.y, 4);
    this.atk = null;
    ctx.sfx.hurt(); ctx.shake(0.35);
    ctx.fx.emit(this.pos.x, this.pos.y + 1, this.pos.z, { count: 14, color: '#ff6a5a', speed: 4, life: 0.5, size: 0.25 });
    if (this.hp <= 0) { this.dead = true; this.atk = null; ctx.onDeath(); }
    return true;
  }

  respawn(x, z, world) {
    this.dead = false; this.hp = this.maxHp; this.invuln = 2; this.hurtT = 0;
    this.pos.set(x, world.floor(x, z) + 0.5, z); this.vel.set(0, 0, 0); this.knock.set(0, 0, 0);
    this.m.body.rotation.z = 0;
  }
}
