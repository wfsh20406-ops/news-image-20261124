// 暗影生物、暗球彈幕、掉落的螢光球
import * as THREE from 'three';
import { damp, dampAngle, clamp, rand } from './util.js';
import { glowSprite, compactGroup } from './fx.js';

const TYPES = {
  slime: { hp: 3, r: 0.55, speed: 4.6, aggro: 13, drop: [2, 2], dmg: 1, name: '暗影史萊姆' },
  wraith: { hp: 4, r: 0.5, speed: 3.2, aggro: 18, drop: [3, 2], dmg: 2, name: '暗靈' },
  brute: { hp: 12, r: 1.1, speed: 2.4, aggro: 15, drop: [5, 3], dmg: 3, name: '腐根獸' },
};

function eyes(parent, color, y, z, sep, size) {
  const m = new THREE.MeshBasicMaterial({ color });
  const out = [];
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), m); e.position.set(s * sep, y, z); e.scale.set(1, 1.3, 0.6); parent.add(e); out.push(e); }
  return { mat: m, list: out };
}

function buildSlime() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const mat = new THREE.MeshStandardMaterial({ color: '#1a1027', roughness: 0.18, metalness: 0.05, emissive: '#240b3a', emissiveIntensity: 0.6, transparent: true, opacity: 0.9 });
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.58, 26, 18), mat); b.scale.set(1, 0.82, 1); b.position.y = 0.46; b.castShadow = true; body.add(b);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshBasicMaterial({ color: '#8a3bd8' })); core.position.y = 0.42; body.add(core);
  for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 8), mat); ear.position.set(s * 0.26, 0.92, -0.05); ear.rotation.z = -s * 0.5; body.add(ear); }
  const e = eyes(body, '#ffb347', 0.55, 0.47, 0.17, 0.07);
  return { g, body, mats: [mat], eyes: e };
}

function buildWraith() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const mat = new THREE.MeshStandardMaterial({ color: '#120e1c', roughness: 0.9, emissive: '#1b0f2e', emissiveIntensity: 0.5, side: THREE.DoubleSide });
  const robeG = new THREE.CylinderGeometry(0.2, 0.6, 1.45, 14, 5, true);
  const p = robeG.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < -0.5) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, y - Math.abs(Math.sin(a * 4)) * 0.28); } }
  robeG.computeVertexNormals();
  const robe = new THREE.Mesh(robeG, mat); robe.position.y = 0.2; robe.castShadow = true; body.add(robe);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 14, Math.PI / 2 + 0.8, Math.PI * 2 - 1.6), mat); hood.position.y = 1.02; body.add(hood);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), new THREE.MeshBasicMaterial({ color: '#000000' })); face.position.y = 1.0; body.add(face);
  const e = eyes(body, '#7ff0ff', 1.03, 0.24, 0.1, 0.05);
  const hands = [];
  for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mat); h.position.set(s * 0.55, 0.55, 0.15); body.add(h); hands.push(h); }
  const aura = glowSprite('#8a5cff', 2.6, 0.35); aura.position.y = 0.7; body.add(aura);
  return { g, body, mats: [mat], eyes: e, hands };
}

function buildBrute() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const mat = new THREE.MeshStandardMaterial({ color: '#2d2117', roughness: 0.95, emissive: '#1a0a04', emissiveIntensity: 0.4 });
  const moss = new THREE.MeshStandardMaterial({ color: '#24401f', roughness: 1 });
  const torsoG = new THREE.SphereGeometry(1, 22, 16);
  const p = torsoG.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const n = Math.sin(x * 9 + y * 4) * 0.05 + Math.sin(z * 11 - y * 7) * 0.04; p.setXYZ(i, x * (1 + n), y * (1 + n), z * (1 + n)); }
  torsoG.computeVertexNormals();
  const torso = new THREE.Mesh(torsoG, mat); torso.scale.set(1.05, 0.78, 1.25); torso.position.y = 1.1; torso.castShadow = true; body.add(torso);
  [[0, 1.75, -0.2, 0.55], [0.5, 1.6, 0.3, 0.4], [-0.5, 1.62, 0.1, 0.42], [0.1, 1.55, -0.8, 0.45]].forEach(([x, y, z, r]) => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), moss); m.position.set(x, y, z); m.scale.y = 0.6; m.castShadow = true; body.add(m); });
  const capM = new THREE.MeshStandardMaterial({ color: '#4a2a10', emissive: '#ff9a3a', emissiveIntensity: 1.3 });
  [[0.3, 1.95, -0.3], [-0.2, 1.9, 0.2], [0.55, 1.8, 0.5]].forEach(([x, y, z]) => { const c = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), capM); c.position.set(x, y, z); body.add(c); });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), mat); head.position.set(0, 1.0, 1.05); head.scale.set(1.1, 0.85, 0.9); body.add(head);
  const tuskM = new THREE.MeshStandardMaterial({ color: '#d8cdb0', roughness: 0.5 });
  for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.45, 8), tuskM); t.position.set(s * 0.3, 0.85, 1.45); t.rotation.x = 1.1; t.rotation.z = -s * 0.3; body.add(t); }
  const e = eyes(body, '#ff6a2a', 1.12, 1.45, 0.2, 0.075);
  const legs = [];
  for (const [x, z] of [[-0.6, 0.6], [0.6, 0.6], [-0.6, -0.6], [0.6, -0.6]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.7, 8), mat); l.position.set(x, 0.35, z); l.castShadow = true; body.add(l); legs.push(l); }
  return { g, body, mats: [mat], eyes: e, legs };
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
  }

  spawn(type, x, z, chunk, world, level = 0) {
    const T = TYPES[type], v = BUILD[type]();
    compactGroup(v.body, new Set([...(v.eyes ? v.eyes.list : []), ...(v.hands || []), ...(v.legs || [])]));
    const scale = type === 'brute' ? 1.25 : 1 + level * 0.04;
    v.g.scale.setScalar(scale);
    const e = {
      type, T, v, chunk, hp: T.hp + Math.floor(level / 2) * (type === 'brute' ? 3 : 1), maxHp: 0, x, z, y: world.floor(x, z), vy: 0,
      vx: 0, vz: 0, kx: 0, kz: 0, facing: Math.random() * 6.28, state: 'idle', t: rand(Math.random, 0.5, 2), flash: 0, dead: false,
      homeX: x, homeZ: z, wanderX: x, wanderZ: z, grounded: true, cd: rand(Math.random, 1, 2.5), squash: 1, spawnT: 0, scale,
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
    e.hp -= dmg; e.flash = 0.14;
    const kb = e.type === 'brute' ? knock * 0.3 : knock;
    e.kx = nx * kb; e.kz = nz * kb;
    if (e.type === 'slime') { e.vy = 4; e.grounded = false; }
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

  update(dt, P, world, ctx) {
    const px = P.pos.x, pz = P.pos.z;
    for (const e of this.list) {
      if (e.dead) {
        e.deathT += dt;
        e.v.g.scale.setScalar(Math.max(0.01, e.scale * (1 - e.deathT * 3)));
        e.v.g.position.y += dt * 2;
        if (e.deathT > 0.4) { this.scene.remove(e.v.g); e.gone = true; }
        continue;
      }
      if (e.spawnT < 1) { e.spawnT = Math.min(1, e.spawnT + dt * 1.5); e.v.g.scale.setScalar(e.scale * e.spawnT); }
      const dx = px - e.x, dz = pz - e.z, dist = Math.hypot(dx, dz);
      // 遠處的怪物不畫（被霧遮住了），近處的才投影
      e.v.g.visible = dist < 52;
      const cast = dist < 26; if (e.cast !== cast) { e.cast = cast; e.v.g.traverse(o => { if (o.isMesh) o.castShadow = cast && o.userData.big !== false; }); }
      const sees = P.alive && dist < e.T.aggro;
      e.t -= dt; e.cd -= dt;
      const T = e.T;
      let mvx = 0, mvz = 0, faceTo = null;

      if (e.type === 'slime') {
        if (e.grounded) {
          e.vx = damp(e.vx, 0, 10, dt); e.vz = damp(e.vz, 0, 10, dt);
          e.squash = damp(e.squash, e.t < 0.25 ? 0.72 : 1, 14, dt);
          if (e.t <= 0) {
            let hx, hz, sp;
            if (sees) { hx = dx / (dist || 1); hz = dz / (dist || 1); sp = T.speed; e.t = rand(Math.random, 0.55, 0.95); }
            else { const a = Math.random() * 6.28; hx = Math.cos(a); hz = Math.sin(a); sp = 1.6; e.t = rand(Math.random, 1.5, 3.5); if (Math.hypot(e.x - e.homeX, e.z - e.homeZ) > 8) { const l = Math.hypot(e.homeX - e.x, e.homeZ - e.z); hx = (e.homeX - e.x) / l; hz = (e.homeZ - e.z) / l; } }
            e.vx = hx * sp; e.vz = hz * sp; e.vy = sees ? 7 : 5; e.grounded = false; e.squash = 1.3; faceTo = Math.atan2(hx, hz);
          }
        }
        if (faceTo !== null) e.facing = faceTo;
        mvx = e.vx; mvz = e.vz;
      } else if (e.type === 'wraith') {
        if (e.state === 'cast') {
          faceTo = Math.atan2(dx, dz);
          e.v.eyes.mat.color.setRGB(1, 1, 1);
          e.v.hands.forEach((h, i) => { h.position.y = damp(h.position.y, 1.3, 8, dt); });
          if (e.t <= 0) { this.fire(e, P); ctx.sfx.cast(); e.state = 'chase'; e.cd = rand(Math.random, 2.2, 3.2); }
        } else {
          e.v.eyes.mat.color.set('#7ff0ff');
          e.v.hands.forEach(h => { h.position.y = damp(h.position.y, 0.55, 6, dt); });
          if (sees) {
            faceTo = Math.atan2(dx, dz);
            const want = 7.5, radial = dist > want + 1 ? 1 : dist < want - 1.5 ? -1 : 0;
            const tx = -dz / (dist || 1), tz = dx / (dist || 1), strafe = Math.sin(performance.now() / 1300 + e.homeX) > 0 ? 1 : -1;
            mvx = (dx / (dist || 1) * radial + tx * strafe * 0.6) * T.speed; mvz = (dz / (dist || 1) * radial + tz * strafe * 0.6) * T.speed;
            if (e.cd <= 0 && dist < 15) { e.state = 'cast'; e.t = 0.6; }
          } else {
            if (e.t <= 0) { e.wanderX = e.homeX + rand(Math.random, -6, 6); e.wanderZ = e.homeZ + rand(Math.random, -6, 6); e.t = rand(Math.random, 2, 4); }
            const wx = e.wanderX - e.x, wz = e.wanderZ - e.z, wl = Math.hypot(wx, wz);
            if (wl > 0.5) { mvx = wx / wl * 1.2; mvz = wz / wl * 1.2; faceTo = Math.atan2(wx, wz); }
          }
        }
        e.vx = damp(e.vx, mvx, 4, dt); e.vz = damp(e.vz, mvz, 4, dt); mvx = e.vx; mvz = e.vz;
      } else if (e.type === 'brute') {
        const legs = e.v.legs;
        if (e.state === 'windup') {
          faceTo = Math.atan2(dx, dz);
          e.v.body.rotation.x = damp(e.v.body.rotation.x, -0.45, 6, dt);
          e.v.body.position.x = Math.sin(performance.now() / 20) * 0.05;
          if (e.t <= 0) {
            e.state = 'stunned'; e.t = 1.4; e.v.body.rotation.x = 0.25; e.v.body.position.x = 0;
            const fx = e.x + Math.sin(e.facing) * 1.6, fz = e.z + Math.cos(e.facing) * 1.6;
            this.shockwave(fx, world.floor(fx, fz) + 0.1, fz);
            ctx.sfx.slam(); ctx.shake(0.5);
            ctx.fx.emit(fx, e.y + 0.3, fz, { count: 30, color: '#ff9a4a', speed: 8, up: 3, life: 0.6, size: 0.3, gravity: 8 });
            if (Math.hypot(px - fx, pz - fz) < 3.6 && P.pos.y - e.y < 1.6) P.damage(T.dmg, fx, fz, ctx);
          }
        } else if (e.state === 'stunned') {
          e.v.body.rotation.x = damp(e.v.body.rotation.x, 0.2, 4, dt);
          e.v.eyes.mat.color.set('#6a3a20');
          if (e.t <= 0) { e.state = 'chase'; e.cd = 0.8; e.v.eyes.mat.color.set('#ff6a2a'); }
        } else {
          e.v.body.rotation.x = damp(e.v.body.rotation.x, 0, 6, dt);
          if (sees) {
            faceTo = Math.atan2(dx, dz);
            if (dist < 3.4 && e.cd <= 0) { e.state = 'windup'; e.t = 0.85; }
            else if (dist > 2.2) { mvx = dx / dist * T.speed; mvz = dz / dist * T.speed; }
          } else {
            if (e.t <= 0) { e.wanderX = e.homeX + rand(Math.random, -5, 5); e.wanderZ = e.homeZ + rand(Math.random, -5, 5); e.t = rand(Math.random, 3, 6); }
            const wx = e.wanderX - e.x, wz = e.wanderZ - e.z, wl = Math.hypot(wx, wz);
            if (wl > 0.6) { mvx = wx / wl * 1.1; mvz = wz / wl * 1.1; faceTo = Math.atan2(wx, wz); }
          }
        }
        const sp = Math.hypot(mvx, mvz), ph = performance.now() / 1000 * (3 + sp * 2);
        legs.forEach((l, i) => { l.position.y = 0.35 + (sp > 0.1 ? Math.max(0, Math.sin(ph + i * 1.57 * (i % 2 ? 1 : 2))) * 0.18 : 0); });
        e.vx = damp(e.vx, mvx, 6, dt); e.vz = damp(e.vz, mvz, 6, dt); mvx = e.vx; mvz = e.vz;
      }

      if (faceTo !== null) e.facing = dampAngle(e.facing, faceTo, 8, dt);
      e.kx *= Math.exp(-7 * dt); e.kz *= Math.exp(-7 * dt);
      const pos = { x: e.x, z: e.z };
      world.move(pos, (mvx + e.kx) * dt, (mvz + e.kz) * dt, T.r * 0.8 * e.scale);
      e.x = pos.x; e.z = pos.z;
      const gfloor = world.floor(e.x, e.z);
      if (e.type === 'wraith') {
        e.y = damp(e.y, gfloor + 0.9 + Math.sin(performance.now() / 600 + e.homeX) * 0.2, 4, dt);
      } else {
        e.vy -= 26 * dt; e.y += e.vy * dt;
        if (e.y <= gfloor) { if (!e.grounded && e.type === 'slime') e.squash = 0.65; e.y = gfloor; e.vy = 0; e.grounded = true; }
      }
      // 身體碰到玩家
      if (P.alive && e.type !== 'wraith' && dist < T.r * e.scale + 0.45 && Math.abs(P.pos.y - e.y) < 1.2 && e.state !== 'stunned' && e.spawnT >= 1) P.damage(T.dmg, e.x, e.z, ctx);

      // 外觀
      const g = e.v.g;
      g.position.set(e.x, e.y, e.z); g.rotation.y = e.facing;
      if (e.type === 'slime') { e.squash = damp(e.squash, e.grounded ? e.squash : 1.12, 8, dt); e.v.body.scale.set(1 / Math.sqrt(e.squash), e.squash, 1 / Math.sqrt(e.squash)); }
      e.flash = Math.max(0, e.flash - dt);
      for (const m of e.v.mats) m.emissive.setRGB(e.flash > 0 ? 1 : 0, e.flash > 0 ? 1 : 0, e.flash > 0 ? 1 : 0), m.emissiveIntensity = e.flash > 0 ? 1.2 : 0.5;
      if (e.flash <= 0) for (const m of e.v.mats) m.emissive.set(e.type === 'brute' ? '#1a0a04' : e.type === 'wraith' ? '#1b0f2e' : '#240b3a');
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
        if (P.alive && s.m.position.distanceTo(new THREE.Vector3(P.pos.x, P.pos.y + 0.9, P.pos.z)) < 0.75) { if (P.damage(2, s.m.position.x, s.m.position.z, ctx)) s.life = 0; else if (P.invuln > 0 && P.dashT > 0) {} }
      } else {
        for (const e of this.list) {
          if (e.dead) continue;
          if (Math.hypot(e.x - s.m.position.x, e.z - s.m.position.z) < e.T.r * e.scale + 0.5 && Math.abs(e.y + 0.8 - s.m.position.y) < 1.6) {
            this.hurt(e, 4, s.vel.x / 17, s.vel.z / 17, 6, ctx); s.life = 0; break;
          }
        }
      }
      if (s.m.position.y < world.height(s.m.position.x, s.m.position.z) || !world.openAt(s.m.position.x, s.m.position.z)) s.life = 0;
      if (s.life <= 0) { s.dead = true; this.scene.remove(s.m); ctx.fx.emit(s.m.position.x, s.m.position.y, s.m.position.z, { count: 10, color: s.friendly ? '#9ff3ff' : '#8a3bd8', speed: 3, life: 0.4, size: 0.25, gravity: 0 }); }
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
    }
    this.orbs = this.orbs.filter(o => !o.done);
  }

  shockwave(x, y, z) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: '#ffb36a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, y, z); this.scene.add(m); this.shock.push({ m, t: 0 });
  }

  clear() {
    for (const e of this.list) this.scene.remove(e.v.g);
    for (const s of this.shots) this.scene.remove(s.m);
    for (const o of this.orbs) this.scene.remove(o.g);
    this.list = []; this.shots = []; this.orbs = [];
  }
}
