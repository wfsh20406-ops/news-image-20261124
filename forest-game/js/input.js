// 輸入：鍵盤、滑鼠（可鎖定游標，被拒絕時改用拖曳）、觸控搖桿與按鈕
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set(); this.hits = new Set();
    this.look = { x: 0, y: 0 }; this.zoom = 0;
    this.locked = false; this.lockFailed = false; this.enabled = false;
    this.joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    this.held = new Set();
    this.touchMode = matchMedia('(pointer: coarse)').matches;

    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code); this.hits.add(e.code);
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && this.enabled) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.held.clear(); });

    // 滑鼠
    let down = null;
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || !this.enabled) return;
      if (this.locked) { if (e.button === 0) this.hits.add('Mouse0'); if (e.button === 2) this.hits.add('Mouse2'); return; }
      down = { x: e.clientX, y: e.clientY, t: performance.now(), drag: false, b: e.button };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || !this.enabled) return;
      if (this.locked) { this.look.x += e.movementX; this.look.y += e.movementY; return; }
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (!down.drag && Math.hypot(dx, dy) > 6) down.drag = true;
        if (down.drag) { this.look.x += e.movementX * 1.2; this.look.y += e.movementY * 1.2; }
      }
    });
    canvas.addEventListener('pointerup', e => {
      if (e.pointerType === 'touch' || !down) return;
      const d = down; down = null;
      if (d.drag || !this.enabled) return;
      if (d.b === 2) { this.hits.add('Mouse2'); return; }
      // 點一下：揮劍，同時嘗試鎖定游標（不行的話就用拖曳轉視角）
      this.hits.add('Mouse0');
      this.requestLock(true);
    });
    canvas.addEventListener('wheel', e => { if (this.enabled) { this.zoom += Math.sign(e.deltaY) * Math.min(3, Math.max(1, Math.abs(e.deltaY) / 100)); e.preventDefault(); } }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (was && !this.locked && this.onUnlock) this.onUnlock();
    });
    document.addEventListener('pointerlockerror', () => this.lockError());

    this.setupTouch();
  }

  // 只有在點擊時失敗才算數；連續失敗三次就改用拖曳模式
  requestLock(fromClick = false) {
    if (this.lockFailed || this.touchMode || this.locked) return;
    this._click = fromClick;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.then) p.then(() => { this.fails = 0; }, () => this.lockError());
    } catch (e) { this.lockError(); }
  }
  lockError() { if (this._click) { this.fails = (this.fails || 0) + 1; if (this.fails >= 3) this.lockFailed = true; } }
  exitLock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {} }

  setupTouch() {
    const L = document.getElementById('tzL'), R = document.getElementById('tzR'), stick = document.getElementById('stick'), knob = document.getElementById('knob');
    if (!L) return;
    const showTouch = () => { if (!this.touchMode) { this.touchMode = true; document.body.classList.add('touch'); } };
    if (this.touchMode) document.body.classList.add('touch');
    addEventListener('touchstart', showTouch, { passive: true, once: true });
    L.addEventListener('pointerdown', e => {
      this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY;
      L.setPointerCapture(e.pointerId);
      stick.style.left = e.clientX + 'px'; stick.style.top = e.clientY + 'px'; stick.classList.add('on');
    });
    L.addEventListener('pointermove', e => {
      if (e.pointerId !== this.joy.id) return;
      let dx = e.clientX - this.joy.ox, dy = e.clientY - this.joy.oy; const l = Math.hypot(dx, dy), max = 46;
      if (l > max) { dx *= max / l; dy *= max / l; }
      this.joy.x = dx / max; this.joy.y = -dy / max;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    const end = e => { if (e.pointerId !== this.joy.id) return; this.joy.id = null; this.joy.x = this.joy.y = 0; knob.style.transform = ''; stick.style.left = stick.style.top = ''; stick.classList.remove('on'); };
    L.addEventListener('pointerup', end); L.addEventListener('pointercancel', end);
    // 右半邊：一根手指拖曳轉視角；兩根手指捏合縮放；快速點兩下把鏡頭轉回角色背後
    const ptr = new Map(); let pinch = 0, lastTap = 0;
    const spread = () => { const [a, b] = [...ptr.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    R.addEventListener('pointerdown', e => {
      R.setPointerCapture(e.pointerId);
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
      if (ptr.size === 2) pinch = spread();
    });
    R.addEventListener('pointermove', e => {
      const p = ptr.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (ptr.size >= 2) { const d = spread(); this.zoom += (pinch - d) / 70; pinch = d; return; }
      this.look.x += dx * 1.6; this.look.y += dy * 1.6;
    });
    const rend = e => {
      const p = ptr.get(e.pointerId); if (!p) return;
      ptr.delete(e.pointerId);
      const now = performance.now();
      if (e.type === 'pointerup' && ptr.size === 0 && now - p.t < 250 && Math.hypot(p.x - p.sx, p.y - p.sy) < 12) {
        if (now - lastTap < 320) { this.hits.add('tRecenter'); lastTap = 0; } else lastTap = now;
      }
      if (ptr.size === 2) pinch = spread();
    };
    R.addEventListener('pointerup', rend); R.addEventListener('pointercancel', rend);
    for (const b of document.querySelectorAll('[data-btn]')) {
      const code = b.dataset.btn;
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.hits.add(code); this.held.add(code); b.classList.add('on'); });
      const up = () => { this.held.delete(code); b.classList.remove('on'); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    }
  }

  // 每幀讀取一次，回傳這一幀的輸入，並清掉單次觸發的按鍵
  frame() {
    const k = this.keys, h = this.hits, any = (...c) => c.some(x => h.has(x));
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (this.joy.id !== null) { x = this.joy.x; y = this.joy.y; }
    const out = {
      x, y,
      jump: any('Space', 'tJump'), jumpHeld: k.has('Space') || this.held.has('tJump'),
      attack: any('KeyJ', 'Mouse0', 'tAtk'), dash: any('ShiftLeft', 'ShiftRight', 'KeyK', 'Mouse2', 'tDash'),
      interact: any('KeyE', 'KeyF', 'tUse'), map: any('KeyM', 'Tab', 'tMap'), pause: any('Escape', 'KeyP', 'tPause'),
      view: any('KeyV', 'tView'), recenter: any('KeyC', 'tRecenter'),
      lookX: this.look.x, lookY: this.look.y, zoom: this.zoom,
    };
    h.clear(); this.look.x = this.look.y = 0; this.zoom = 0;
    return out;
  }
}
