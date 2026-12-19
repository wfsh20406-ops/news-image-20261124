// 幽暗森林：主程式（渲染、相機、遊戲流程、存檔）
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { World, CHUNK, MOON_DIR, chunkOf, keyOf, BIOMES, focusU } from './world.js';
import { Player } from './player.js';
import { Enemies } from './enemies.js';
import { Particles, Sfx, timeU, pointScale, fireflyMaterial, fireflyGeometry, mistTexture, leafFall } from './fx.js';
import { TEX } from './textures.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { clamp, damp, dampAngle, lerp } from './util.js';

const $ = id => document.getElementById(id);
const SAVE_KEY = 'gloomwood-save-v1', PREF_KEY = 'gloomwood-prefs-v2';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const coarse = matchMedia('(pointer: coarse)').matches;
// 預設視角：距離、俯角
const VIEWS = [{ n: '近景', d: 4.2, p: 0.05 }, { n: '標準', d: 6.2, p: 0.15 }, { n: '遠景', d: 9.5, p: 0.36 }, { n: '俯瞰', d: 14, p: 0.95 }];
const QUAL = [{ n: '省電', pr: 1, msaa: 0, shadow: 1024 }, { n: '平衡', pr: 1.5, msaa: 4, shadow: 2048 }, { n: '精緻', pr: 2, msaa: 4, shadow: 2048 }];
const BRIGHT = [{ n: '昏暗', e: 1.1 }, { n: '標準', e: 1.5 }, { n: '明亮', e: 2.0 }];
const oldPrefs = store.get('gloomwood-prefs-v1') || {};
const prefs = Object.assign(
  { quality: coarse ? 1 : 2, muted: false, bright: 1, view: 1, dist: VIEWS[1].d, pitch: VIEWS[1].p, fov: 64, sens: 1, invert: false, follow: false },
  'muted' in oldPrefs ? { muted: oldPrefs.muted } : {}, 'bright' in oldPrefs ? { bright: oldPrefs.bright } : {},
  store.get(PREF_KEY) || {});
prefs.quality = clamp(prefs.quality | 0, 0, 2); prefs.bright = clamp(prefs.bright | 0, 0, 2);
const savePrefs = () => store.set(PREF_KEY, prefs);
// 動態解析度：太卡時自動降低一點解析度（網址加上 ?fixedres 可關閉）
const DYN = !/[?&]fixedres/.test(location.search);
const perf = { scale: 1, t: 0, n: 0, acc: 0, last: performance.now() };

/* ---------- 渲染器與場景 ---------- */
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = BRIGHT[prefs.bright].e;
TEX.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const FOG = new THREE.Color('#1b2c31');
const scene = new THREE.Scene();
scene.background = FOG.clone();
scene.fog = new THREE.FogExp2(FOG, 0.025);
const camera = new THREE.PerspectiveCamera(prefs.fov, 1, 0.1, 420);

// 夜空：漸層、月亮、星星
const sky = new THREE.Mesh(new THREE.SphereGeometry(380, 32, 16), new THREE.ShaderMaterial({
  uniforms: { uMoon: { value: MOON_DIR }, uFog: { value: FOG } },
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }`,
  fragmentShader: `uniform vec3 uMoon, uFog; varying vec3 vD;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
    void main(){ vec3 d = normalize(vD); float up = clamp(d.y, 0.0, 1.0);
      vec3 col = mix(uFog, vec3(0.012,0.02,0.05), smoothstep(0.0, 0.55, up));
      float m = dot(d, uMoon);
      col += vec3(0.55,0.68,1.0) * (pow(max(m,0.0), 18.0)*0.25 + pow(max(m,0.0), 300.0)*0.9);
      col += vec3(1.6,1.7,1.9) * smoothstep(0.99955, 0.99975, m);
      vec3 sp = floor(d*260.0); float st = step(0.996, h(sp)) * smoothstep(0.05, 0.4, up);
      col += vec3(0.8,0.85,1.0) * st * 0.9;
      gl_FragColor = vec4(col, 1.0); }`,
  side: THREE.BackSide, depthWrite: false, fog: false,
}));
sky.renderOrder = -1;
scene.add(sky);

const hemi = new THREE.HemisphereLight('#84a3cf', '#3a2f1e', 1.8); scene.add(hemi);
const moon = new THREE.DirectionalLight('#b8cbff', 2.3);
moon.castShadow = true;
moon.shadow.camera.left = moon.shadow.camera.bottom = -34; moon.shadow.camera.right = moon.shadow.camera.top = 34;
moon.shadow.camera.near = 1; moon.shadow.camera.far = 140;
moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.05;
scene.add(moon, moon.target);
// 光樹燈光池：固定數量，避免著色器重新編譯
const pool = [0, 1, 2].map(() => { const l = new THREE.PointLight('#ffcf7a', 0, 30, 1.4); scene.add(l); return l; });

// 環境螢火蟲與地面薄霧（跟著玩家）
const ambientFF = new THREE.Points(fireflyGeometry(240, 30, 0.6, 5.5), fireflyMaterial('#cfff8a', 0.15, { wrap: 64 }));
ambientFF.frustumCulled = false; scene.add(ambientFF);
const falling = leafFall(prefs.quality ? 170 : 90); scene.add(falling);
const mists = [];
for (let i = 0; i < 14; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTexture(), color: '#5d7884', transparent: true, opacity: 0.05 + Math.random() * 0.05, depthWrite: false }));
  s.scale.set(16 + Math.random() * 10, 6 + Math.random() * 3, 1);
  s.userData = { ox: (Math.random() - 0.5) * 80, oz: (Math.random() - 0.5) * 80, v: 0.3 + Math.random() * 0.5 };
  scene.add(s); mists.push(s);
}

const fx = new Particles(scene);
const sfx = new Sfx(); sfx.muted = prefs.muted;
const ui = new UI();
const input = new Input(canvas);
const enemies = new Enemies(scene);
const player = new Player(scene);

/* ---------- 後製：泛光＋調色暈影 ---------- */
let composer, bloom, grade;
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uHurt: { value: 0 }, uLow: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uHurt, uLow; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299,0.587,0.114));
      c += vec3(-0.006, 0.01, 0.018) * (1.0 - l);
      c = mix(c, c*vec3(1.05,1.0,0.92), smoothstep(0.45, 1.0, l));
      vec2 d = vUv - 0.5; float v = smoothstep(0.9, 0.22, length(d*vec2(1.15,1.0)));
      c += vec3(0.010, 0.014, 0.018) * (1.0 - smoothstep(0.0, 0.18, l));
      c *= mix(0.62, 1.0, v);
      c = mix(c, vec3(0.55,0.03,0.05), (uHurt*0.55 + uLow*0.25) * (1.0 - v));
      gl_FragColor = vec4(c, 1.0); }`,
};
function buildComposer() {
  const w = innerWidth, h = innerHeight;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: QUAL[prefs.quality].msaa });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.45, 0.85);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  grade = new ShaderPass(GradeShader); composer.addPass(grade);
}
const basePR = () => Math.min(devicePixelRatio || 1, QUAL[prefs.quality].pr);
function applyQuality() {
  const Q = QUAL[prefs.quality];
  perf.scale = 1;
  renderer.setPixelRatio(basePR());
  moon.shadow.mapSize.setScalar(Q.shadow);
  if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
  if (world) {
    world.setQuality(prefs.quality);
    for (const m of [world.A.mat.leaf, world.A.mat.ltLeaves]) { m.alphaToCoverage = Q.msaa > 0; m.needsUpdate = true; }
  }
  if (composer) composer.dispose?.();
  buildComposer(); resize();
  $('qBtn').textContent = '畫質：' + Q.n;
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = prefs.fov; camera.updateProjectionMatrix();
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
  pointScale.value = h * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
addEventListener('resize', () => resize());

/* ---------- 遊戲狀態 ---------- */
let world = null;
const G = { state: 'title', seed: 0, unlocks: 0, kills: 0, time: 0, hitstop: 0, shake: 0, hurt: 0, chunkKey: '', spawnT: 0, healT: 0, saveT: 0, lightT: 0, deadT: 0, pending: [] };
const cam = { yaw: Math.PI * 0.15, pitch: prefs.pitch, dist: prefs.dist, target: new THREE.Vector3(0, 1.4, 0), idle: 0, recenter: false };

const ctx = {
  get world() { return world; }, sfx, fx,
  shake: a => { G.shake = Math.max(G.shake, a); },
  hitstop: t => { G.hitstop = Math.max(G.hitstop, t); },
  nearestTarget: (p, r) => enemies.nearest(p.x, p.z, r),
  onAttack: a => attack(a),
  onKill: () => { G.kills++; },
  onOrb: (v, p) => { player.energy += v; ui.gain(v); sfx.collect(); fx.emit(p.x, p.y, p.z, { count: 6, color: '#d9ff8a', speed: 2, life: 0.4, size: 0.2, gravity: -1 }); },
  onDeath: () => died(),
};

function attack(a) {
  let hits = enemies.strike(a, ctx);
  for (const cr of world.crystals) {
    if (!cr.alive) continue;
    const dx = cr.x - a.x, dz = cr.z - a.z, d = Math.hypot(dx, dz);
    if (d > a.range + 0.9) continue;
    const ang = Math.atan2(dx, dz), diff = Math.abs(Math.atan2(Math.sin(ang - a.facing), Math.cos(ang - a.facing)));
    if (diff > a.arc + 0.25 && d > 1.2) continue;
    cr.hp -= a.dmg; cr.shake = 0.25; hits++;
    fx.emit(cr.x, cr.y + 0.8, cr.z, { count: 12, color: '#8ff3ff', speed: 5, life: 0.5, size: 0.2, gravity: 6 });
    G.hitstop = Math.max(G.hitstop, 0.05);
    if (cr.hp <= 0) {
      cr.alive = false; cr.group.visible = false; cr.col.off = true; cr.regrow = 90;
      sfx.shatter(); G.shake = Math.max(G.shake, 0.2);
      fx.emit(cr.x, cr.y + 0.8, cr.z, { count: 40, color: '#8ff3ff', speed: 7, life: 0.9, size: 0.3, gravity: 7 });
      enemies.dropOrbs(cr.x, cr.y + 1, cr.z, 6, 2);
    } else sfx.clink();
  }
  if (!hits) return;
}

/* ---------- 世界建立、存讀檔 ---------- */
function disposeWorld() {
  if (!world) return;
  const shared = new Set();
  const walk = v => { if (!v) return; if (v.isBufferGeometry) shared.add(v); else if (typeof v === 'object') Object.values(v).forEach(walk); };
  walk(world.A.geo);
  world.root.traverse(o => {
    if (o.isInstancedMesh) o.dispose();
    if ((o.isMesh || o.isPoints) && !shared.has(o.geometry)) o.geometry.dispose();
  });
  scene.remove(world.root);
  enemies.clear();
  world = null;
}

function setupWorld(seed, data) {
  disposeWorld();
  G.seed = seed >>> 0;
  world = new World(scene, G.seed, prefs.quality);
  for (const m of [world.A.mat.leaf, world.A.mat.ltLeaves]) { const a = QUAL[prefs.quality].msaa > 0; if (m.alphaToCoverage !== a) { m.alphaToCoverage = a; m.needsUpdate = true; } }
  world.generate(0, 0, false);
  if (data) {
    for (const k of data.world.unlocked) { const [cx, cz] = k.split(',').map(Number); world.generate(cx, cz, false); }
    for (const [x, z] of data.world.trees) world.addLightTree(x, z, 1, false);
  }
  world.syncWalls(true);
  G.unlocks = data ? data.unlocks : 0; G.kills = data ? data.kills : 0; G.time = data ? data.time : 0;
  player.maxHp = data ? data.maxHp : 10; player.hp = data ? Math.max(1, data.hp) : player.maxHp; player.energy = data ? data.energy : 0;
  const [px, pz] = data && data.pos ? data.pos : [0, 6.5];
  player.dead = false; player.invuln = 0; player.facing = Math.PI;
  player.pos.set(px, world.floor(px, pz), pz);
  if (!world.walkable(px, pz, 0.4)) player.pos.set(0, world.floor(0, 6.5), 6.5);
  for (const ch of world.chunks.values()) fillChunk(ch, true);
  G.chunkKey = ''; G.pending = [];
  cam.dist = prefs.dist; cam.pitch = prefs.pitch; cam.yaw = Math.PI * 0.15;
  cam.target.set(player.pos.x, player.pos.y + 1.4, player.pos.z);
  $('seedTxt').textContent = String(G.seed);
  enemies.prewarm(renderer, camera);
}

// 在區塊裡補足怪物
function fillChunk(ch, all) {
  if (!ch.spawns.length) return;
  let guard = all ? ch.enemyTarget : 1;
  while (guard-- > 0 && (ch.enemies || 0) < ch.enemyTarget) {
    const ok = ch.spawns.filter(s => Math.hypot(s.x - player.pos.x, s.z - player.pos.z) > 16);
    if (!ok.length) return;
    const s = ok[Math.floor(Math.random() * ok.length)];
    enemies.spawn(enemies.pickType(ch), s.x + (Math.random() - 0.5) * 2, s.z + (Math.random() - 0.5) * 2, ch, world, ch.ring);
  }
}

function snapshot() {
  if (!world) return null;
  return {
    v: 1, seed: G.seed, world: world.snapshot(), energy: player.energy, hp: player.hp, maxHp: player.maxHp,
    unlocks: G.unlocks, kills: G.kills, time: Math.round(G.time), pos: [+player.pos.x.toFixed(2), +player.pos.z.toFixed(2)], state: G.state,
  };
}
function save() {
  const s = snapshot(); if (s && G.state !== 'title') store.set(SAVE_KEY, s);
  if (world && G.state !== 'title') { prefs.dist = +cam.dist.toFixed(2); prefs.pitch = +cam.pitch.toFixed(3); savePrefs(); }
}

/* ---------- 點亮新區域 ---------- */
function tryUnlock(f) {
  if (player.energy < f.cost) {
    sfx.deny(); ui.toast(`螢光不足：還需要 ${f.cost - player.energy} 點。打倒暗影生物、擊碎水晶或穿過螢火蟲群來收集。`);
    return;
  }
  player.energy -= f.cost; G.unlocks++;
  player.plant();
  sfx.unlock(); G.shake = Math.max(G.shake, 0.25);
  const ch = world.unlock(f.cx, f.cz, true);
  // 在玩家正前方、新區塊內找一塊空地種下光樹
  let best = null;
  for (let k = 0; k < 24; k++) {
    const side = (k % 2 ? 1 : -1) * Math.floor(k / 2) * 1.5, depth = 4 + (k % 3);
    const x = player.pos.x + f.dx * depth + (f.dz ? side : 0), z = player.pos.z + f.dz * depth + (f.dx ? side : 0);
    if (!world.walkable(x, z, 1)) continue;
    const near = ch.colliders.some(c => Math.hypot(c.x - x, c.z - z) < c.r + 1.6);
    if (!near) { best = { x, z }; break; }
  }
  if (!best) best = { x: player.pos.x + f.dx * 4, z: player.pos.z + f.dz * 4 };
  world.addLightTree(best.x, best.z, 1, true);
  // 光種從燈裡飛出
  const from = new THREE.Vector3(player.pos.x, player.pos.y + 0.9, player.pos.z);
  for (let i = 0; i < 12; i++) G.pending.push({ t: i * 0.05, fn: () => fx.emit(lerp(from.x, best.x, i / 11), from.y + Math.sin(i / 11 * Math.PI) * 2.5, lerp(from.z, best.z, i / 11), { count: 8, color: '#ffd77a', speed: 1.5, life: 0.8, size: 0.35, gravity: -0.5 }) });
  G.pending.push({ t: 0.7, fn: () => fx.emit(best.x, world.floor(best.x, best.z) + 1, best.z, { count: 70, color: '#ffe3a0', speed: 9, up: 5, life: 1.3, size: 0.4, gravity: 1 }) });
  G.pending.push({ t: 1.5, fn: () => fillChunk(ch, true) });
  player.hp = player.maxHp;
  let sub = `${BIOMES[ch.biome].label}　·　第 ${G.unlocks} 個點亮的區域`;
  if (G.unlocks % 4 === 0 && player.maxHp < 20) { player.maxHp += 2; player.hp = player.maxHp; sub += '　·　生命上限提升！'; }
  ui.banner(ch.name, sub);
  G.chunkKey = '';
  save();
}

function died() {
  G.state = 'dead'; G.deadT = 0;
  sfx.die();
  input.exitLock();
}
function respawn() {
  let best = world.lightTrees[0], bd = Infinity;
  for (const lt of world.lightTrees) { const d = Math.hypot(lt.x - player.pos.x, lt.z - player.pos.z); if (d < bd && lt.grow >= 1) { bd = d; best = lt; } }
  const lost = Math.floor(player.energy * 0.25);
  player.energy -= lost;
  let x = best.x, z = best.z + 3.2 * best.scale;
  if (!world.walkable(x, z, 0.5)) { x = best.x + 3.2 * best.scale; z = best.z; }
  player.respawn(x, z, world);
  for (const e of enemies.list) if (!e.dead && Math.hypot(e.x - x, e.z - z) < 10) { e.x += (e.x - x) * 0.8; e.z += (e.z - z) * 0.8; }
  $('deathScr').classList.remove('show');
  G.state = 'play'; input.enabled = true;
  ui.toast(lost ? `你在光樹旁甦醒，失去了 ${lost} 點螢光。` : '你在光樹旁甦醒。');
  input.requestLock(true);
}

/* ---------- 畫面切換 ---------- */
function setState(s) {
  G.state = s; G.stateAt = performance.now();
  document.body.dataset.state = s;
  input.enabled = s === 'play';
  $('title').classList.toggle('show', s === 'title');
  $('pause').classList.toggle('show', s === 'pause');
  $('mapView').classList.toggle('show', s === 'map');
  if (s === 'map') ui.bigMap(world, player, enemies);
  if (s === 'pause') { save(); syncViewUI(); }
  $('pStats').textContent = world ? `已點亮 ${world.chunks.size} 個區域　·　打倒 ${G.kills} 隻暗影生物　·　旅程 ${Math.floor(G.time / 60)} 分鐘` : '';
}
function startGame(data, fromClick = true) {
  sfx.init();
  const seed = data ? data.seed : (Math.random() * 2 ** 32) >>> 0;
  setupWorld(seed, data);
  setState('play');
  if (fromClick) input.requestLock(true);
  if (!data) {
    ui.banner('光之心・古樹空地', '古樹還在發光，但四周已被暗霧吞沒');
    setTimeout(() => { if (G.state === 'play') ui.toast(`收集螢光，走到暗霧邊緣${input.touchMode ? '點「光種」' : '按 E '}種下光種，就能點亮新的森林。`, 6000); }, 3400);
  } else ui.banner(world.nameOf(chunkOf(player.pos.x), chunkOf(player.pos.z)), '旅程繼續');
  save();
}

$('newBtn').addEventListener('click', () => startGame(null));
$('contBtn').addEventListener('click', () => { const d = store.get(SAVE_KEY); startGame(d && d.v === 1 ? d : null); });
// 觸控時，開啟畫面的那一下點擊會落在新畫面上：剛打開的 0.4 秒內不理會
const fresh = () => performance.now() - (G.stateAt || 0) < 400;
$('resumeBtn').addEventListener('click', () => { if (fresh()) return; setState('play'); input.requestLock(true); });
$('mapClose').addEventListener('click', () => { if (fresh()) return; setState('play'); input.requestLock(true); });
$('mapView').addEventListener('click', e => { if (e.target.id === 'bigmap' && !fresh()) { setState('play'); input.requestLock(true); } });
$('titleBtn').addEventListener('click', () => { if (fresh()) return; save(); setState('title'); refreshTitle(); });
$('wakeBtn').addEventListener('click', () => respawn());
$('muteBtn').addEventListener('click', () => { prefs.muted = !prefs.muted; sfx.setMuted(prefs.muted); savePrefs(); $('muteBtn').textContent = prefs.muted ? '音效：關' : '音效：開'; });
$('qBtn').addEventListener('click', () => { prefs.quality = (prefs.quality + 1) % QUAL.length; savePrefs(); applyQuality(); });
// 暫停選單裡的視角設定
const rng = (id, get, set, fmt) => {
  const el = $(id), out = $(id.replace('R', 'O'));
  const show = () => { out.textContent = fmt(+el.value); };
  el.addEventListener('input', () => { set(+el.value); show(); });
  el.addEventListener('change', savePrefs);
  return () => { el.value = get(); show(); };
};
const syncers = [
  rng('distR', () => cam.dist, v => { cam.dist = prefs.dist = v; }, v => v.toFixed(1) + ' 公尺'),
  rng('pitchR', () => Math.round(cam.pitch * 57.3), v => { cam.pitch = prefs.pitch = v / 57.3; }, v => v + '°'),
  rng('fovR', () => prefs.fov, v => { prefs.fov = v; resize(); }, v => v + '°'),
  rng('sensR', () => prefs.sens, v => { prefs.sens = v; }, v => v.toFixed(1) + '×'),
];
function syncViewUI() {
  syncers.forEach(f => f());
  $('viewBtn').textContent = '預設視角：' + VIEWS[prefs.view].n;
  $('invBtn').textContent = '上下拖曳：' + (prefs.invert ? '反轉' : '一般');
  $('followBtn').textContent = '自動轉到背後：' + (prefs.follow ? '開' : '關');
}
$('viewBtn').addEventListener('click', () => cycleView());
$('invBtn').addEventListener('click', () => { prefs.invert = !prefs.invert; savePrefs(); syncViewUI(); });
$('followBtn').addEventListener('click', () => { prefs.follow = !prefs.follow; savePrefs(); syncViewUI(); });
function applyBright() { renderer.toneMappingExposure = BRIGHT[prefs.bright].e; $('brBtn').textContent = '亮度：' + BRIGHT[prefs.bright].n; }
$('brBtn').addEventListener('click', () => { prefs.bright = (prefs.bright + 1) % BRIGHT.length; savePrefs(); applyBright(); });
applyBright();
$('muteBtn').textContent = prefs.muted ? '音效：關' : '音效：開';
input.onUnlock = () => { if (G.state === 'play') setState('pause'); };
function refreshTitle() {
  const d = store.get(SAVE_KEY);
  const ok = d && d.v === 1 && d.world;
  $('contBtn').hidden = !ok;
  $('newBtn').classList.toggle('main', !ok);
  $('contInfo').textContent = ok ? `已點亮 ${d.world.unlocked.length} 個區域・螢光 ${d.energy}` : '';
}

/* ---------- 主迴圈 ---------- */
const clock = new THREE.Clock();
const tmpV = new THREE.Vector3();
let miniT = 0, lastFrontier = null, dashCdTxt = '';
const useBtn = document.querySelector('.tb.use'), useCost = $('useCost'), dashBtn = document.querySelector('.tb.dash');

function loop() {
  requestAnimationFrame(loop);
  let dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now(), ms = now - perf.last; perf.last = now;
  if (DYN && G.state === 'play' && ms < 200) {
    perf.acc += ms; perf.n++;
    if (perf.n >= 90) {
      const avg = perf.acc / perf.n; perf.acc = perf.n = 0;
      const s0 = perf.scale;
      if (avg > 26) perf.scale = Math.max(0.6, perf.scale - 0.1); else if (avg < 17.5) perf.scale = Math.min(1, perf.scale + 0.05);
      if (s0 !== perf.scale) { renderer.setPixelRatio(basePR() * perf.scale); resize(); }
    }
  }
  timeU.value += dt;
  const raw = dt;
  if (G.hitstop > 0) { G.hitstop -= dt; dt *= 0.08; }

  const inp = input.frame();
  if (G.state === 'play') {
    if (inp.pause) { input.exitLock(); setState('pause'); }
    else if (inp.map) setState('map');
  } else if (G.state === 'pause' && inp.pause) { setState('play'); input.requestLock(); }
  else if (G.state === 'map' && (inp.map || inp.pause)) { setState('play'); input.requestLock(); }

  if (world && (G.state === 'play' || G.state === 'dead')) step(dt, raw, inp);
  else if (world) idle(raw);
  render(raw);
}

function step(dt, raw, inp) {
  G.time += raw;
  // 相機：拖曳轉動、滾輪／雙指縮放、V 切換預設視角、點兩下轉回背後
  const looking = inp.lookX || inp.lookY;
  cam.yaw -= inp.lookX * 0.0028 * prefs.sens;
  cam.pitch = clamp(cam.pitch + inp.lookY * 0.0022 * prefs.sens * (prefs.invert ? -1 : 1), -0.6, 1.35);
  if (inp.zoom) cam.dist = clamp(cam.dist * Math.pow(1.12, inp.zoom), 2.6, 16);
  if (inp.view) cycleView();
  if (inp.recenter) cam.recenter = true;
  if (looking) { cam.idle = 0; cam.recenter = false; } else cam.idle += raw;
  const behind = player.facing + Math.PI;
  if (cam.recenter) { cam.yaw = dampAngle(cam.yaw, behind, 9, raw); if (Math.abs(Math.atan2(Math.sin(behind - cam.yaw), Math.cos(behind - cam.yaw))) < 0.02) cam.recenter = false; }
  else if (prefs.follow && cam.idle > 0.8 && Math.hypot(inp.x, inp.y) > 0.3 && !player.atk) cam.yaw = dampAngle(cam.yaw, behind, 1.6, raw);
  player.update(dt, G.state === 'play' ? inp : { x: 0, y: 0 }, cam.yaw, ctx);
  enemies.update(dt, player, world, ctx);
  world.update(dt, player.pos.x, player.pos.z);
  fx.update(dt);
  for (const p of G.pending) { p.t -= raw; if (p.t <= 0 && !p.done) { p.done = true; p.fn(); } }
  G.pending = G.pending.filter(p => !p.done);

  // 螢火蟲群
  for (const sw of world.swarms) {
    if (!sw.alive) continue;
    const d = Math.hypot(sw.x - player.pos.x, sw.z - player.pos.z);
    if (d < 2.2 && Math.abs(player.pos.y - sw.y) < 3 && player.alive) {
      sw.alive = false; sw.points.visible = false; sw.regrow = 60;
      player.energy += 6; ui.gain(6); sfx.swarm();
      for (let i = 0; i < 4; i++) fx.emit(sw.x, sw.y + 1, sw.z, { count: 8, color: '#d8ff7a', speed: 3, life: 0.6, size: 0.25, gravity: -1, vx: (player.pos.x - sw.x) * 2, vz: (player.pos.z - sw.z) * 2 });
    }
  }
  // 光樹附近慢慢回血
  G.healT -= dt;
  let nearTree = false;
  for (const lt of world.lightTrees) if (lt.grow >= 1 && Math.hypot(lt.x - player.pos.x, lt.z - player.pos.z) < 4.2 * lt.scale) nearTree = true;
  if (nearTree && player.alive && player.hp < player.maxHp && G.healT <= 0) {
    player.hp++; G.healT = 1.1;
    fx.emit(player.pos.x, player.pos.y + 0.5, player.pos.z, { count: 8, color: '#ffe08a', speed: 1, up: 3, life: 0.8, size: 0.22, gravity: -2 });
  }
  // 區塊補怪
  G.spawnT -= dt;
  if (G.spawnT <= 0) {
    G.spawnT = 9;
    const pk = keyOf(chunkOf(player.pos.x), chunkOf(player.pos.z));
    for (const ch of world.chunks.values()) {
      if (ch.key === pk || ch.rise < 1) continue;
      const dx = Math.abs(player.pos.x - ch.cx * CHUNK), dz = Math.abs(player.pos.z - ch.cz * CHUNK);
      if (Math.max(dx, dz) < 110) fillChunk(ch, false);
    }
  }
  // 進入新區域
  const ck = keyOf(chunkOf(player.pos.x), chunkOf(player.pos.z));
  if (ck !== G.chunkKey) {
    const ch = world.chunks.get(ck);
    if (ch) { if (G.chunkKey) ui.banner(ch.name, BIOMES[ch.biome].label); ui.place(ch.name); }
    G.chunkKey = ck;
  }
  // 暗霧邊緣的提示
  const f = G.state === 'play' && player.alive ? world.frontierNear(player.pos.x, player.pos.z) : null;
  document.body.classList.toggle('edge', !!f);
  if (f) {
    const can = player.energy >= f.cost;
    if (useBtn.classList.contains('poor') === can) useBtn.classList.toggle('poor', !can);
    const ct = '✦ ' + f.cost; if (useCost.textContent !== ct) useCost.textContent = ct;
    ui.prompt(`<kbd>${input.touchMode ? '光種' : 'E'}</kbd><span>種下光種，點亮<b>${f.name}</b><small>${BIOMES[f.biome].label}</small></span><em>✦ ${f.cost}</em>`, can ? 'ok' : 'no');
    if (inp.interact) tryUnlock(f);
  } else ui.prompt(null);
  if (!f && inp.interact && G.state === 'play') ui.toast('走到暗霧邊緣，就能用螢光種下光種。', 2000);

  // 介面
  const cd = (player.dashCd / 0.75).toFixed(2); if (cd !== dashCdTxt) { dashCdTxt = cd; dashBtn.style.setProperty('--cd', cd); }
  ui.hearts(player.hp, player.maxHp);
  ui.energy(player.energy);
  let cheapest = Infinity;
  for (const ch of world.chunks.values()) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!world.isOpen(ch.cx + dx, ch.cz + dz)) cheapest = Math.min(cheapest, world.costOf(ch.cx + dx, ch.cz + dz));
  ui.nextCost(cheapest < Infinity ? `點亮下一區需要 ${cheapest}` : '');
  miniT -= raw;
  if (miniT <= 0) { miniT = 0.1; ui.minimap(world, player, enemies); }
  G.hurt = Math.max(G.hurt - raw * 2, player.hurtT > 0.7 ? 1 : 0);
  grade.uniforms.uHurt.value = G.hurt;
  grade.uniforms.uLow.value = player.hp <= 2 && player.alive ? 0.5 + 0.5 * Math.sin(timeU.value * 5) : 0;

  if (G.state === 'dead') { G.deadT += raw; if (G.deadT > 1.3) $('deathScr').classList.add('show'); }
  G.saveT -= raw; if (G.saveT <= 0) { G.saveT = 12; save(); }
  followCamera(raw);
}

// 標題畫面：鏡頭繞著古樹慢慢轉
function idle(raw) {
  world.update(raw, cam.target.x, cam.target.z);
  fx.update(raw);
  if (G.state === 'title') {
    cam.yaw += raw * 0.05;
    cam.target.set(0, 3.4, 0); cam.pitch = 0.1; cam.dist = 15;
    placeCamera();
    player.animate(raw, 0);
  }
}

function followCamera(raw) {
  const ty = player.pos.y + 1.35;
  cam.target.x = damp(cam.target.x, player.pos.x, 12, raw);
  cam.target.y = damp(cam.target.y, ty, 6, raw);
  cam.target.z = damp(cam.target.z, player.pos.z, 12, raw);
  placeCamera();
  if (G.shake > 0) { G.shake = Math.max(0, G.shake - raw * 1.6); const s = G.shake * G.shake * 0.6; camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s; }
}
function placeCamera() {
  const cp = Math.cos(cam.pitch), t = cam.target, d = cam.dist;
  const ox = Math.sin(cam.yaw) * cp * d, oy = Math.sin(cam.pitch) * d, oz = Math.cos(cam.yaw) * cp * d;
  camera.position.set(t.x + ox, t.y + oy, t.z + oz);
  if (world) {
    // 不讓相機鑽進地面；被地面頂住時仍照原本的角度看出去（往上仰），才看得到頭頂的樹冠
    const g = world.height(camera.position.x, camera.position.z) + 0.45;
    if (camera.position.y < g) camera.position.y = g;
  }
  camera.lookAt(camera.position.x - ox, camera.position.y - oy, camera.position.z - oz);
  focusU.value.set(t.x, t.y - 0.2, t.z);
}
function cycleView() {
  prefs.view = (prefs.view + 1) % VIEWS.length;
  const v = VIEWS[prefs.view];
  cam.dist = prefs.dist = v.d; cam.pitch = prefs.pitch = v.p;
  savePrefs(); syncViewUI();
  if (G.state === 'play') ui.toast('視角：' + v.n, 1200);
}

function render(raw) {
  const t = cam.target;
  sky.position.copy(camera.position);
  moon.position.set(t.x, t.y, t.z).addScaledVector(MOON_DIR, 70);
  moon.target.position.copy(t);
  ambientFF.material.uniforms.uCenter.value.set(t.x, t.y - 1.2, t.z);
  falling.material.uniforms.uCenter.value.set(t.x, t.y, t.z);
  for (const s of mists) {
    const u = s.userData; u.ox += raw * u.v;
    const x = t.x + ((u.ox - t.x) % 80 + 120) % 80 - 40, z = t.z + ((u.oz - t.z) % 80 + 120) % 80 - 40;
    s.position.set(x, (world ? world.floor(x, z) : 0) + 1.6, z);
  }
  // 把燈光池分配給最近的光樹
  if (world) {
    G.lightT -= raw;
    if (G.lightT <= 0) {
      G.lightT = 0.3;
      const near = world.lightTrees.map(lt => ({ lt, d: Math.hypot(lt.x - t.x, lt.z - t.z) })).sort((a, b) => a.d - b.d);
      pool.forEach((l, i) => { const n = near[i]; l.userData.lt = n && n.d < 70 ? n.lt : null; });
    }
    for (const l of pool) {
      const lt = l.userData.lt;
      if (!lt) { l.intensity = 0; continue; }
      l.position.set(lt.x, lt.y + 4.6 * lt.scale, lt.z);
      l.intensity = (lt.elder ? 110 : 70) * lt.grow * (0.92 + 0.08 * Math.sin(timeU.value * 2 + lt.x));
      l.distance = 30 * lt.scale;
    }
  }
  composer.render(raw);
}

/* ---------- 啟動 ---------- */
function boot(hot) {
  applyQuality();
  const saved = store.get(SAVE_KEY);
  const seed = saved && saved.v === 1 ? saved.seed : (Math.random() * 2 ** 32) >>> 0;
  setupWorld(seed, saved && saved.v === 1 ? saved : null);
  refreshTitle();
  setState('title');
  // 更新版本時（頁面重新載入）直接回到遊戲
  if (hot && hot.v === 1 && hot.world && (hot.state === 'play' || hot.state === 'pause' || hot.state === 'map')) { startGame(hot, false); setState('pause'); }
  $('loading').classList.add('done');
  loop();
}
window.claude?.hot?.snapshot?.(() => snapshot() || {});
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data ?? null);

// 除錯／自動測試用
window.__game = { G, player, enemies, get world() { return world; }, cam, startGame, setState, tryUnlock, ctx, prefs, perf, renderer, camera };
