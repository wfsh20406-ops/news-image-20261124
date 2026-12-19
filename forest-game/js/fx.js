// 特效：粒子、螢火蟲著色器、發光貼圖、合成音效
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 把群組裡材質相同、不會各自動的零件合併成一個網格，減少繪製次數（keep 裡的保持獨立）
export function compactGroup(grp, keep = new Set()) {
  const by = new Map();
  for (const o of [...grp.children]) {
    if (!o.isMesh || keep.has(o)) continue;
    o.updateMatrix();
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(o.matrix);
    if (!by.has(o.material)) by.set(o.material, { gs: [], cast: false, ro: o.renderOrder });
    const e = by.get(o.material); e.gs.push(g); e.cast = e.cast || o.castShadow;
    grp.remove(o);
  }
  for (const [m, e] of by) { const mm = new THREE.Mesh(mergeGeometries(e.gs), m); mm.castShadow = e.cast; mm.renderOrder = e.ro; grp.add(mm); e.gs.forEach(g => g.dispose()); }
}

// 所有點精靈共用的尺寸比例（畫面高度 / (2·tan(fov/2))），在 resize 時更新
export const pointScale = { value: 600 };
export const timeU = { value: 0 };

let _glow = null;
export function glowTexture() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c);
  _glow.colorSpace = THREE.SRGBColorSpace;
  return _glow;
}

let _mist = null;
export function mistTexture() {
  if (_mist) return _mist;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 22; i++) {
    const x = 30 + Math.random() * 68, y = 34 + Math.random() * 60, r = 14 + Math.random() * 26;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  _mist = new THREE.CanvasTexture(c);
  return _mist;
}

export function glowSprite(color, scale, opacity = 0.6) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const s = new THREE.Sprite(m); s.scale.setScalar(scale);
  return s;
}

// 螢火蟲：每顆點在著色器裡自己繞圈飛、閃爍
const FF_VERT = /* glsl */`
attribute vec4 aP;
uniform float uTime, uScale, uSize;
uniform vec3 uCenter; uniform float uWrap;
varying float vA;
void main(){
  float t = uTime * aP.z + aP.x;
  vec3 off = vec3(sin(t)*aP.y + sin(t*2.3+aP.x)*0.35, sin(t*1.7+aP.x*2.0)*aP.w, cos(t*0.8)*aP.y + cos(t*1.9)*0.35);
  vec3 p = position + off;
  if (uWrap > 0.0) { p.xz = mod(p.xz - uCenter.xz + uWrap*0.5, uWrap) - uWrap*0.5 + uCenter.xz; p.y += uCenter.y; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vA = (0.5 + 0.5 * sin(uTime * 2.6 + aP.x * 7.0)) * smoothstep(1.5, 4.0, -mv.z);
  gl_PointSize = min(uSize * uScale / -mv.z * (0.55 + 0.45 * vA), 40.0);
  gl_Position = projectionMatrix * mv;
}`;
const FF_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uOpacity;
varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float core = smoothstep(0.5, 0.0, d);
  float a = core * core * (0.35 + 0.65 * vA) * uOpacity;
  gl_FragColor = vec4(uColor * (1.0 + core * 1.5), a);
}`;

export function fireflyMaterial(color, size = 0.22, opts = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeU, uScale: pointScale, uSize: { value: size }, uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 1 }, uCenter: { value: new THREE.Vector3() }, uWrap: { value: opts.wrap || 0 },
    },
    vertexShader: FF_VERT, fragmentShader: FF_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// 產生一群螢火蟲的幾何（中心在原點）
export function fireflyGeometry(n, spread, yMin, yMax, rnd = Math.random) {
  const pos = new Float32Array(n * 3), p = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * spread;
    pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = yMin + rnd() * (yMax - yMin); pos[i * 3 + 2] = Math.sin(a) * r;
    p[i * 4] = rnd() * 100; p[i * 4 + 1] = 0.2 + rnd() * 0.9; p[i * 4 + 2] = 0.3 + rnd() * 0.7; p[i * 4 + 3] = 0.2 + rnd() * 0.5;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aP', new THREE.BufferAttribute(p, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (yMin + yMax) / 2, 0), spread + yMax + 2);
  return g;
}

// 通用粒子池（加法混色）
export class Particles {
  constructor(scene, max = 900) {
    this.max = max; this.cursor = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.size0 = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uScale: pointScale },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; uniform float uScale;
        varying vec3 vC; varying float vA;
        void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0); vA=alpha*smoothstep(0.8, 2.5, -mv.z);
          gl_PointSize = min(size*uScale/-mv.z, 64.0); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(vC*(1.0+a), a*a*vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._c = new THREE.Color();
  }
  emit(x, y, z, o = {}) {
    const n = o.count || 10, sp = o.speed ?? 4, up = o.up ?? 2, c = this._c.set(o.color || '#ffffff');
    for (let k = 0; k < n; k++) {
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      const a = Math.random() * Math.PI * 2, e = (Math.random() * 2 - 1);
      const s = sp * (0.35 + Math.random() * 0.65);
      const h = Math.sqrt(1 - e * e);
      this.pos[i * 3] = x + (Math.random() - 0.5) * (o.spread || 0.2);
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * (o.spread || 0.2);
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * (o.spread || 0.2);
      this.vel[i * 3] = Math.cos(a) * h * s + (o.vx || 0);
      this.vel[i * 3 + 1] = e * s * 0.6 + up * Math.random() + (o.vy || 0);
      this.vel[i * 3 + 2] = Math.sin(a) * h * s + (o.vz || 0);
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.maxLife[i] = this.life[i] = (o.life || 0.8) * (0.6 + Math.random() * 0.6);
      this.size0[i] = (o.size || 0.25) * (0.6 + Math.random() * 0.7);
      this.grav[i] = o.gravity ?? 4; this.drag[i] = o.drag ?? 2;
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      this.life[i] -= dt;
      const t = Math.max(this.life[i] / this.maxLife[i], 0);
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= dr; this.vel[i * 3 + 2] *= dr;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.alpha[i] = Math.min(1, t * 2.2);
      this.size[i] = this.size0[i] * (0.4 + 0.6 * t);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
}

// 合成音效：全部用 Web Audio 現場產生，不需要音檔
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.ambient();
    } catch (e) { this.ctx = null; }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05); }
  tone(f, dur, type = 'sine', vol = 0.15, f2 = 0, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, vol, freq, type = 'bandpass', f2 = 0, q = 1.2, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
    if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  swing(step) { this.noise(0.2, 0.22, step === 3 ? 900 : 2200, 'bandpass', step === 3 ? 2400 : 700, 0.9); }
  hit() { this.tone(160, 0.14, 'square', 0.09, 55); this.noise(0.09, 0.28, 3200, 'highpass'); }
  clink() { this.tone(1500, 0.25, 'triangle', 0.1, 1900); this.tone(2250, 0.3, 'sine', 0.06); }
  shatter() { [1320, 1760, 2093, 2637].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.07, 0, i * 0.03)); this.noise(0.3, 0.15, 5000, 'highpass'); }
  collect() { const f = 900 + Math.random() * 300; this.tone(f, 0.12, 'sine', 0.07, f * 1.5); }
  swarm() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.22, 'sine', 0.06, 0, i * 0.05)); }
  hurt() { this.tone(240, 0.28, 'sawtooth', 0.1, 80); this.noise(0.15, 0.2, 600, 'lowpass'); }
  jump() { this.tone(300, 0.14, 'triangle', 0.07, 560); }
  dash() { this.noise(0.25, 0.2, 400, 'bandpass', 2600, 0.7); }
  enemyDie() { this.tone(420, 0.35, 'sine', 0.08, 90); this.noise(0.35, 0.18, 1200, 'bandpass', 200); }
  cast() { this.tone(200, 0.4, 'sine', 0.06, 420); }
  slam() { this.tone(70, 0.5, 'sine', 0.25, 35); this.noise(0.4, 0.3, 300, 'lowpass', 80); }
  deny() { this.tone(200, 0.12, 'square', 0.05); this.tone(150, 0.16, 'square', 0.05, 0, 0.1); }
  unlock() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 1.2, 'sine', 0.07, 0, i * 0.09));
    this.noise(1.6, 0.12, 300, 'lowpass', 4000, 0.5);
  }
  die() { [440, 370, 311, 262].forEach((f, i) => this.tone(f, 0.6, 'triangle', 0.08, 0, i * 0.18)); }
  ambient() {
    const c = this.ctx;
    // 風聲：低通濾波的雜訊，頻率被緩慢的 LFO 推動
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 0.6;
    const g = c.createGain(); g.gain.value = 0.05;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 220;
    lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    s.connect(f); f.connect(g); g.connect(this.master); s.start();
    // 偶爾響起的森林風鈴
    const notes = [392, 440, 523, 587, 659, 784, 880];
    const chime = () => {
      if (!this.ctx) return;
      if (!this.muted && document.visibilityState === 'visible') {
        const n = notes[Math.floor(Math.random() * notes.length)];
        this.tone(n, 2.5, 'sine', 0.025); this.tone(n * 2, 1.6, 'sine', 0.01, 0, 0.02);
      }
      setTimeout(chime, 3500 + Math.random() * 6000);
    };
    setTimeout(chime, 2500);
  }
}

// 從樹冠飄落的葉子：跟著相機循環出現，在著色器裡自己旋轉、翻飛
const LF_VERT = /* glsl */`
attribute vec4 aP; attribute vec3 aC;
uniform float uTime, uScale, uSize, uWrap, uHeight; uniform vec3 uCenter;
varying float vA, vRot; varying vec3 vCol;
void main(){
  float t = uTime;
  vec3 p = position;
  p.y = mod(p.y - t * aP.y, uHeight);
  float fy = p.y;
  p.x += sin(t * 0.7 + aP.x) * aP.z + sin(t * 1.9 + aP.x * 3.0) * 0.25;
  p.z += cos(t * 0.6 + aP.x * 1.3) * aP.z;
  p.xz = mod(p.xz - uCenter.xz + uWrap * 0.5, uWrap) - uWrap * 0.5 + uCenter.xz;
  p.y += uCenter.y - 2.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = -mv.z;
  vA = smoothstep(0.8, 2.6, dist) * (1.0 - smoothstep(16.0, 26.0, dist)) * smoothstep(0.0, 1.2, fy) * smoothstep(uHeight, uHeight - 2.0, fy);
  vRot = t * aP.w + aP.x;
  vCol = aC;
  gl_PointSize = min(uSize * uScale / max(dist, 0.1), 46.0);
  gl_Position = projectionMatrix * mv;
}`;
const LF_FRAG = /* glsl */`
uniform float uLight;
varying float vA, vRot; varying vec3 vCol;
void main(){
  vec2 q = gl_PointCoord - 0.5;
  float c = cos(vRot), s = sin(vRot);
  q = mat2(c, -s, s, c) * q;
  q.x *= 1.0 + 1.4 * abs(sin(vRot * 0.7));
  float m = smoothstep(0.5, 0.4, length(q * vec2(1.0, 2.2)));
  if (m * vA < 0.04) discard;
  float shade = 0.7 + 0.6 * (0.5 + 0.5 * sin(vRot * 1.3));
  gl_FragColor = vec4(vCol * uLight * shade, m * vA * 0.95);
}`;
export function leafFall(n, wrap = 36, height = 16) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), aP = new Float32Array(n * 4), aC = new Float32Array(n * 3);
  const pal = [[0.22, 0.2, 0.08], [0.3, 0.22, 0.1], [0.16, 0.22, 0.09], [0.34, 0.26, 0.12], [0.2, 0.15, 0.08]];
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() - 0.5) * wrap; pos[i * 3 + 1] = Math.random() * height; pos[i * 3 + 2] = (Math.random() - 0.5) * wrap;
    aP.set([Math.random() * 6.28, 0.5 + Math.random() * 0.7, 0.4 + Math.random() * 0.9, (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5)], i * 4);
    aC.set(pal[(Math.random() * pal.length) | 0], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aP', new THREE.BufferAttribute(aP, 4));
  g.setAttribute('aC', new THREE.BufferAttribute(aC, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: timeU, uScale: pointScale, uSize: { value: 0.16 }, uWrap: { value: wrap }, uHeight: { value: height }, uCenter: { value: new THREE.Vector3() }, uLight: { value: 1 } },
    vertexShader: LF_VERT, fragmentShader: LF_FRAG, transparent: true, depthWrite: false,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false;
  return p;
}
