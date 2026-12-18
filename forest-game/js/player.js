// 主角「小燈」：大頭、短手短腳的比例，提著會真的照亮森林的螢燈
import * as THREE from 'three';
import { damp, dampAngle, clamp } from './util.js';
import { WATER } from './world.js';

const M = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75 }, o));

// 燈就提在手上，距離太近會把角色照到過曝：限制點光源照在角色身上的最大強度
// 另外加一道冷色輪廓光，讓角色在黑暗中也看得清楚
export function softPointLights(s) {
  s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>',
    THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
      'getPointLightInfo( pointLight, geometryPosition, directLight ); { float mx = max(max(directLight.color.r, directLight.color.g), directLight.color.b); if (mx > 2.0) directLight.color *= 2.0 / mx; }'))
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse += vec3(0.32, 0.45, 0.7) * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * 0.5;`);
}

function buildModel() {
  const mat = {
    skin: M('#f0c4a0', { roughness: 0.55 }), cloak: M('#2c6a63', { roughness: 0.85 }), tunic: M('#7a5432', { roughness: 0.8 }),
    pants: M('#2a2a36'), boot: M('#3a2416', { roughness: 0.6 }), scarf: M('#c2452f', { roughness: 0.8 }), hair: M('#3a2418', { roughness: 0.7 }),
    eye: M('#14110f', { roughness: 0.2 }), white: new THREE.MeshBasicMaterial({ color: '#ffffff' }), cheek: M('#f29a8a', { roughness: 0.6 }),
    belt: M('#4a2f1a'), gold: M('#d9a94a', { metalness: 0.8, roughness: 0.35 }),
    blade: M('#cfd8e0', { metalness: 0.85, roughness: 0.22, emissive: '#6fb8ff', emissiveIntensity: 0.18 }),
    glass: new THREE.MeshStandardMaterial({ color: '#ffd28a', emissive: '#ffa53a', emissiveIntensity: 1.15, roughness: 0.3 }),
    iron: M('#2b2b2e', { metalness: 0.7, roughness: 0.45 }),
  };
  const mesh = (g, m, x = 0, y = 0, z = 0, parent) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; if (parent) parent.add(o); return o; };
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);

  // 軀幹
  const torso = mesh(new THREE.SphereGeometry(0.3, 22, 16), mat.tunic, 0, 0.7, 0, body); torso.scale.set(1, 1.12, 0.86);
  const belt = mesh(new THREE.TorusGeometry(0.285, 0.045, 8, 24), mat.belt, 0, 0.56, 0, body); belt.rotation.x = Math.PI / 2;
  mesh(new THREE.BoxGeometry(0.1, 0.08, 0.04), mat.gold, 0, 0.56, 0.28, body);
  const scarf = mesh(new THREE.TorusGeometry(0.2, 0.075, 10, 22), mat.scarf, 0, 0.96, 0, body); scarf.rotation.x = Math.PI / 2;
  const tail = mesh(new THREE.BoxGeometry(0.13, 0.34, 0.05), mat.scarf, 0.08, 0.82, -0.22, body); tail.geometry.translate(0, -0.12, 0);
  // 斗篷
  const capeG = new THREE.PlaneGeometry(0.58, 0.62, 2, 5); capeG.translate(0, -0.31, 0);
  const cape = mesh(capeG, mat.cloak, 0, 0.98, -0.24, body); cape.material = mat.cloak.clone(); cape.material.side = THREE.DoubleSide;

  // 頭（佔身高約四成）
  const head = new THREE.Group(); head.position.set(0, 1.2, 0); body.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.34, 28, 20), mat.skin, 0, 0, 0, head); skull.scale.set(1, 0.96, 0.95);
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.058, 14, 10), mat.eye, s * 0.12, 0.02, 0.3, head); e.scale.set(0.82, 1.3, 0.5);
    mesh(new THREE.SphereGeometry(0.018, 8, 6), mat.white, s * 0.12 + 0.016, 0.055, 0.325, head);
    const ck = mesh(new THREE.SphereGeometry(0.055, 10, 8), mat.cheek, s * 0.2, -0.08, 0.255, head); ck.scale.set(1, 0.6, 0.4);
  }
  mesh(new THREE.SphereGeometry(0.055, 12, 10), mat.skin, 0, -0.04, 0.335, head);
  for (let i = 0; i < 5; i++) { const h = mesh(new THREE.SphereGeometry(0.1, 10, 8), mat.hair, -0.2 + i * 0.1, 0.2 - Math.abs(i - 2) * 0.02, 0.24, head); h.scale.set(1, 0.7, 0.6); }
  // 兜帽：前方開口的球殼＋垂在腦後的尖角
  const hoodG = new THREE.SphereGeometry(0.385, 28, 18, Math.PI / 2 + 0.82, Math.PI * 2 - 1.64, 0, Math.PI * 0.66);
  const hoodM = mat.cloak.clone(); hoodM.side = THREE.DoubleSide;
  mesh(hoodG, hoodM, 0, 0.02, -0.01, head);
  const tip = mesh(new THREE.ConeGeometry(0.15, 0.5, 12), mat.cloak, 0, 0.2, -0.36, head); tip.rotation.x = -2.1;

  // 四肢
  const limb = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.13, 0.46, 0); body.add(hip);
    mesh(limb(0.085, 0.2), mat.pants, 0, -0.17, 0, hip);
    const boot = mesh(new THREE.SphereGeometry(0.12, 14, 10), mat.boot, 0, -0.38, 0.04, hip); boot.scale.set(0.95, 0.8, 1.35);
    legs.push(hip);
    const sh = new THREE.Group(); sh.position.set(s * 0.3, 0.86, 0); sh.rotation.order = 'YXZ'; body.add(sh);
    const arm = mesh(limb(0.068, 0.18), mat.tunic, 0, -0.14, 0, sh); arm.rotation.z = s * 0.12;
    const hand = mesh(new THREE.SphereGeometry(0.085, 12, 10), mat.skin, s * 0.03, -0.31, 0, sh);
    arms.push({ sh, hand });
  }
  // 右手的劍
  const sword = new THREE.Group(); sword.position.set(-0.03, -0.33, 0); arms[0].sh.add(sword);
  mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.16, 8), mat.belt, 0, 0, 0, sword);
  mesh(new THREE.BoxGeometry(0.22, 0.035, 0.06), mat.gold, 0, -0.09, 0, sword);
  const blade = mesh(new THREE.BoxGeometry(0.06, 0.66, 0.018), mat.blade, 0, -0.43, 0, sword);
  const bladeTip = mesh(new THREE.ConeGeometry(0.042, 0.1, 4), mat.blade, 0, -0.81, 0, sword); bladeTip.rotation.x = Math.PI; bladeTip.scale.z = 0.3;
  sword.rotation.x = 0.35;
  // 左手的螢燈
  const lantern = new THREE.Group(); lantern.position.set(0.03, -0.36, 0.02); arms[1].sh.add(lantern);
  const lbody = new THREE.Group(); lbody.position.y = -0.12; lantern.add(lbody);
  mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.1, 4), mat.iron, 0, 0.06, 0, lbody);
  mesh(new THREE.ConeGeometry(0.09, 0.07, 6), mat.iron, 0, 0.0, 0, lbody);
  mesh(new THREE.SphereGeometry(0.065, 14, 10), mat.glass, 0, -0.08, 0, lbody);
  mesh(new THREE.CylinderGeometry(0.085, 0.07, 0.03, 6), mat.iron, 0, -0.15, 0, lbody);
  for (let i = 0; i < 4; i++) { const b = mesh(new THREE.BoxGeometry(0.012, 0.14, 0.012), mat.iron, Math.cos(i * 1.57) * 0.075, -0.075, Math.sin(i * 1.57) * 0.075, lbody); }
  const light = new THREE.PointLight('#ffc27a', 16, 18, 1.5); light.position.y = -0.08; lbody.add(light);

  root.traverse(o => { if (o.isMesh) { o.receiveShadow = false; if (o.material.isMeshStandardMaterial && o.material !== mat.glass) o.material.onBeforeCompile = softPointLights; } });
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
    this.walk = 0; this.squash = 1; this.inWater = false;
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
    if (this.inWater) speed *= 0.62;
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
    this.inWater = world.height(this.pos.x, this.pos.z) < WATER - 0.05 && this.pos.y < WATER + 0.1;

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
    m.light.intensity = 16 + Math.sin(t * 9) * 0.9 + Math.sin(t * 23) * 0.5;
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
