// 介面：生命、螢光、小地圖（探索器）、大地圖、提示與橫幅
import { CHUNK, BIOMES, chunkOf } from './world.js';

const $ = id => document.getElementById(id);
const HEART = '<svg viewBox="0 0 24 22" aria-hidden="true"><defs><clipPath id="hh"><rect x="0" y="0" width="12" height="22"/></clipPath></defs><path class="bg" d="M12 21C5 15.5 1 12 1 7.2 1 3.8 3.6 1.2 6.8 1.2c2.1 0 3.9 1.1 5.2 2.9 1.3-1.8 3.1-2.9 5.2-2.9 3.2 0 5.8 2.6 5.8 6 0 4.8-4 8.3-11 13.8z"/><path class="fg" d="M12 21C5 15.5 1 12 1 7.2 1 3.8 3.6 1.2 6.8 1.2c2.1 0 3.9 1.1 5.2 2.9 1.3-1.8 3.1-2.9 5.2-2.9 3.2 0 5.8 2.6 5.8 6 0 4.8-4 8.3-11 13.8z"/><path class="half" clip-path="url(#hh)" d="M12 21C5 15.5 1 12 1 7.2 1 3.8 3.6 1.2 6.8 1.2c2.1 0 3.9 1.1 5.2 2.9 1.3-1.8 3.1-2.9 5.2-2.9 3.2 0 5.8 2.6 5.8 6 0 4.8-4 8.3-11 13.8z"/></svg>';

export class UI {
  constructor() {
    this.el = { hearts: $('hearts'), energy: $('energyN'), next: $('nextCost'), prompt: $('prompt'), banner: $('banner'), bT: $('bannerT'), bS: $('bannerS'), toast: $('toast'), place: $('place'), gain: $('gain'), mini: $('mini'), big: $('bigmap'), bigWrap: $('mapView') };
    this.mctx = this.el.mini.getContext('2d');
    this._hp = -1; this._max = -1; this._en = -1; this._prompt = '';
    this.bannerT = null; this.toastT = null; this.gainT = null; this.gainSum = 0;
  }

  hearts(hp, max) {
    if (hp === this._hp && max === this._max) return;
    const n = Math.ceil(max / 2);
    if (max !== this._max) this.el.hearts.innerHTML = Array.from({ length: n }, () => `<span class="heart">${HEART}</span>`).join('');
    const hs = this.el.hearts.children;
    for (let i = 0; i < n; i++) {
      const v = hp - i * 2;
      hs[i].className = 'heart ' + (v >= 2 ? 'full' : v === 1 ? 'halfh' : 'empty');
    }
    if (hp < this._hp) { this.el.hearts.classList.remove('hit'); void this.el.hearts.offsetWidth; this.el.hearts.classList.add('hit'); }
    this.el.hearts.classList.toggle('low', hp <= 2);
    this._hp = hp; this._max = max;
  }

  energy(v) {
    if (v === this._en) return;
    this.el.energy.textContent = v; this._en = v;
  }
  nextCost(text) { if (this.el.next.textContent !== text) this.el.next.textContent = text; }

  gain(n) {
    this.gainSum += n;
    this.el.gain.textContent = '+' + this.gainSum;
    this.el.gain.classList.remove('show'); void this.el.gain.offsetWidth; this.el.gain.classList.add('show');
    clearTimeout(this.gainT); this.gainT = setTimeout(() => { this.gainSum = 0; }, 1100);
  }

  prompt(html, cls = '') {
    const key = html ? cls + html : '';
    if (key === this._prompt) return;
    this._prompt = key;
    this.el.prompt.className = html ? 'show ' + cls : '';
    if (html) this.el.prompt.innerHTML = html;
  }

  banner(title, sub) {
    this.el.bT.textContent = title; this.el.bS.textContent = sub || '';
    this.el.banner.classList.remove('show'); void this.el.banner.offsetWidth; this.el.banner.classList.add('show');
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => this.el.banner.classList.remove('show'), 3200);
  }

  toast(text, ms = 2600) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastT); this.toastT = setTimeout(() => this.el.toast.classList.remove('show'), ms);
  }

  place(text) { if (this.el.place.textContent !== text) this.el.place.textContent = text; }

  // 共用的地圖繪製：以世界座標 (cx0, cz0) 為中心、每單位 s 像素
  drawMap(ctx, W, H, world, P, enemies, cx0, cz0, s, opts = {}) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#07060b'; ctx.fillRect(0, 0, W, H);
    const toX = x => W / 2 + (x - cx0) * s, toY = z => H / 2 + (z - cz0) * s;
    const span = Math.ceil(Math.max(W, H) / (CHUNK * s)) + 1;
    const ccx = chunkOf(cx0), ccz = chunkOf(cz0);
    const cell = CHUNK * s;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) {
      const cx = ccx + i, cz = ccz + j, x = toX(cx * CHUNK - CHUNK / 2), y = toY(cz * CHUNK - CHUNK / 2);
      if (x > W || y > H || x + cell < 0 || y + cell < 0) continue;
      const ch = world.chunks.get(cx + ',' + cz);
      if (ch) {
        ctx.fillStyle = BIOMES[ch.biome].color; ctx.fillRect(x, y, cell + 0.5, cell + 0.5);
      } else if (world.isOpen(cx + 1, cz) || world.isOpen(cx - 1, cz) || world.isOpen(cx, cz + 1) || world.isOpen(cx, cz - 1)) {
        // 暗霧邊境：探索器能隱約看出裡面是什麼
        ctx.fillStyle = '#17102a'; ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        ctx.strokeStyle = 'rgba(176,140,255,0.35)'; ctx.setLineDash([3, 3]); ctx.strokeRect(x + 2, y + 2, cell - 4, cell - 4); ctx.setLineDash([]);
        if (cell > 34) {
          const b = world.biomeOf(cx, cz), cost = world.costOf(cx, cz);
          ctx.fillStyle = 'rgba(205,190,255,0.8)';
          ctx.font = `600 ${Math.max(10, Math.min(13, cell / 6))}px "Noto Sans TC", sans-serif`;
          if (opts.labels) ctx.fillText('？' + BIOMES[b].label, x + cell / 2, y + cell / 2 - 9);
          ctx.fillStyle = P.energy >= cost ? '#c8ff7a' : 'rgba(255,255,255,0.55)';
          ctx.fillText('✦ ' + cost, x + cell / 2, y + cell / 2 + (opts.labels ? 9 : 0));
        }
      }
    }
    // 區塊之間細細的格線
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
    for (const ch of world.chunks.values()) { const x = toX(ch.cx * CHUNK - CHUNK / 2), y = toY(ch.cz * CHUNK - CHUNK / 2); ctx.strokeRect(x + 0.5, y + 0.5, cell, cell); }
    if (opts.labels) {
      ctx.font = `700 ${Math.max(10, Math.min(14, cell / 6))}px "Noto Sans TC", sans-serif`;
      for (const ch of world.chunks.values()) {
        const x = toX(ch.cx * CHUNK), y = toY(ch.cz * CHUNK);
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(ch.name.split('・')[0], x + 1, y - cell * 0.3 + 1);
        ctx.fillStyle = 'rgba(240,236,220,0.92)'; ctx.fillText(ch.name.split('・')[0], x, y - cell * 0.3);
      }
    }
    const dot = (x, z, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(toX(x), toY(z), r, 0, 6.283); ctx.fill(); };
    for (const sw of world.swarms) if (sw.alive) dot(sw.x, sw.z, 2.2, '#d8ff7a');
    for (const cr of world.crystals) if (cr.alive) { const x = toX(cr.x), y = toY(cr.z); ctx.fillStyle = '#6fe6ff'; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 3, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 3, y); ctx.fill(); }
    for (const lt of world.lightTrees) { const x = toX(lt.x), y = toY(lt.z); const g = ctx.createRadialGradient(x, y, 0, x, y, 9); g.addColorStop(0, 'rgba(255,214,120,0.9)'); g.addColorStop(1, 'rgba(255,214,120,0)'); ctx.fillStyle = g; ctx.fillRect(x - 9, y - 9, 18, 18); dot(lt.x, lt.z, 2.6, '#fff1c0'); }
    if (enemies) for (const e of enemies.list) if (!e.dead && Math.hypot(e.x - P.pos.x, e.z - P.pos.z) < 45) dot(e.x, e.z, e.type === 'brute' ? 3.2 : 2.2, '#ff5a6a');
    // 玩家箭頭
    const px = toX(P.pos.x), py = toY(P.pos.z);
    ctx.save(); ctx.translate(px, py); ctx.rotate(-P.facing + Math.PI);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.restore();
  }

  minimap(world, P, enemies) {
    const c = this.el.mini, dpr = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    this.mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawMap(this.mctx, W, H, world, P, enemies, P.pos.x, P.pos.z, W / 105, {});
  }

  bigMap(world, P, enemies) {
    const c = this.el.big, dpr = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight;
    if (!W) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const ch of world.chunks.values()) { x0 = Math.min(x0, ch.cx); x1 = Math.max(x1, ch.cx); z0 = Math.min(z0, ch.cz); z1 = Math.max(z1, ch.cz); }
    const nx = x1 - x0 + 3, nz = z1 - z0 + 3;
    const s = Math.min(W / (nx * CHUNK), H / (nz * CHUNK), 2.4);
    this.drawMap(ctx, W, H, world, P, null, ((x0 + x1) / 2) * CHUNK, ((z0 + z1) / 2) * CHUNK, s, { labels: true });
  }
}
