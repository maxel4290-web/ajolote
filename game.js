// Ajolote — juego original de «toca para nadar».
// Todo se dibuja con código (sin imágenes ni sonidos de terceros).
(() => {
  'use strict';
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  const stage = document.getElementById('stage');
  const $ = id => document.getElementById(id);

  // ---------- Imágenes y pantalla de carga (si falta alguna, se usa el dibujo de respaldo) ----------
  const IMG = {};
  const ASSETS = { fondo: 'assets/fondo.jpg', arena: 'assets/arena.jpg',
    columna: 'assets/columna.png', ajolote: 'assets/ajolote.png', festejo: 'assets/festejo.png' };
  const loadTotal = Object.keys(ASSETS).length;
  let loadDone = 0, loading = true;
  const loaderEl = $('loader'), loadBar = $('loadBar'), loadTxt = $('loadTxt');
  function updateLoader() {
    if (loadBar) loadBar.style.width = (loadDone / loadTotal * 100) + '%';
    if (loadTxt) loadTxt.textContent = 'Cargando ' + loadDone + ' de ' + loadTotal;
  }
  function finishLoading() {
    if (!loading) return;
    loading = false;
    clearTimeout(loadTimer);
    if (loaderEl) {
      loaderEl.classList.add('done');
      setTimeout(() => { loaderEl.style.display = 'none'; }, 450);
    }
    const d = $('diag');
    if (d && !d.style.background) { d.textContent = ''; d.style.display = 'none'; }
  }
  if (loaderEl) loaderEl.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
  updateLoader();
  const loadTimer = setTimeout(finishLoading, 8000);
  for (const [k, src] of Object.entries(ASSETS)) {
    const im = new Image();
    let settled = false;
    const onSettle = ok => {
      if (settled) return;
      settled = true;
      // Si llega tarde (después de los 8 s), sólo se usa si no hay partida en curso:
      // cambiar el dibujo a media partida movería lo que el jugador ve contra el choque.
      if (ok && (loading || stage.dataset.state === 'ready')) IMG[k] = im;
      loadDone++;
      updateLoader();
      if (loadDone >= loadTotal) finishLoading();
    };
    im.onload = () => onSettle(true);
    im.onerror = () => onSettle(false);
    im.src = src;
  }

  // ---------- Medidas (unidades lógicas: 360 de ancho) ----------
  const W = 360;
  let H = 640, scale = 1;
  const FLOOR = 64;          // alto de la arena
  const PX = 92;             // posición horizontal del ajolote
  const R = 12;              // radio de choque
  const PILLAR_W = 60;
  const SPACING = 205;       // distancia entre columnas
  const TIP = 9;             // la punta redonda perdona un poco
  const STEP = 1 / 120;      // física a paso fijo: igual en todos los celulares

  // ---------- Ajustes de dificultad ----------
  const GRAVITY = 1300, FLAP = -385, MAX_FALL = 540;
  const speedAt = s => Math.min(270, 158 + s * 2.7);
  const gapAt = s => Math.max(128, 177 - s * 1.4);
  // Niveles: cada uno agrega una trampa nueva
  const TH = [8, 16, 24, 32];
  const LEVELS = ['', 'Nivel 2 · Rocas vivas', 'Nivel 3 · Corrientes', 'Nivel 4 · Cueva oscura', 'Nivel 5 · Sin piedad'];
  const levelOf = s => s >= TH[3] ? 4 : s >= TH[2] ? 3 : s >= TH[1] ? 2 : s >= TH[0] ? 1 : 0;

  // ---------- Modo reto (calle): ?meta=30&intentos=3&premio=100 ----------
  const Q = new URLSearchParams(location.search);
  const META = Math.max(0, parseInt(Q.get('meta') || '0', 10) || 0);
  const TRIES = Math.max(1, parseInt(Q.get('intentos') || '3', 10) || 3);
  const PREMIO = Q.get('premio') || '';
  // Doble o nada: al ganar puede plantarse o jugar otra ronda de una sola vida por más premio
  const PNUM = parseInt(PREMIO, 10) || 0;
  const DOBLE = META && PNUM ? Math.max(0, Q.has('doble') ? parseInt(Q.get('doble'), 10) || 0 : PNUM) : 0;
  const META2 = Math.max(META + 1, parseInt(Q.get('meta2') || '0', 10) || META * 2);
  let bonus = false, offer = false;
  const goalNow = () => bonus ? META2 : META;
  const START = META ? 0 : Math.max(0, parseInt(Q.get('inicio') || '0', 10) || 0); // para ensayar un nivel
  let practice = false, pracUsed = Q.get('practica') === '0', fresh = true, pracCount = 0; // práctica de corrientes y pantalla de explicación
  const curSpeed = () => practice ? 150 : speedAt(score);
  const WARN = 1.5; // segundos de aviso antes de cada corriente
  let attempt = 1, winT = 0, dark = 0, curDir = 0, curT = 0, curWait = 3, curEnv = 0, curWarn = 0, curTick = 0, sway = 0;
  const parts = [];

  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    let cw = vw;
    if (vw / vh > 0.62) cw = Math.round(vh * 0.5625); // en pantallas anchas, columna vertical
    H = Math.round(W * vh / cw);
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // más de 2 no se nota y pesa
    cv.style.width = cw + 'px';
    cv.style.height = vh + 'px';
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(vh * dpr);
    scale = cv.width / W;
    stage.style.width = cw + 'px'; stage.style.height = vh + 'px';
    stage.style.setProperty('--u', (cw / W) + 'px');
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- Estado ----------
  let state = 'ready';       // ready | play | dead
  let y, vy, score, best, pillars, t = 0, deadT = 0, flash = 0, shake = 0, scroll = 0, newBest = false;
  try { best = parseInt(localStorage.getItem('ajolote.best') || '0', 10) || 0; } catch (e) { best = 0; }

  const bubbles = Array.from({ length: 16 }, () => ({
    x: Math.random() * W, y: Math.random() * 800, r: 1.5 + Math.random() * 3.5, s: 18 + Math.random() * 30
  }));

  function reset() {
    y = H * (fresh ? 0.27 : 0.45); vy = 0; score = START; pillars = []; newBest = false; dark = 0; parts.length = 0;
    curDir = 0; curEnv = 0; curWarn = 0; curWait = 2.5;
    state = 'ready';
  }
  reset();

  function spawn(x) {
    if (practice) { // práctica: huecos anchos y quietos, sólo para sentir la corriente
      const mid = (H - FLOOR) / 2;
      pillars.push({ x, gy: mid, base: mid + (Math.random() - 0.5) * 90, amp: 0, w: 0, ph: 0, trap: 0, trapK: 0, gap: 225, gap0: 225, gapAmp: 0, next: 280, passed: false, seed: 1 });
      pillars[pillars.length - 1].gy = pillars[pillars.length - 1].base; return;
    }
    const lv = levelOf(score + 1), gap = gapAt(score), sp = speedAt(score);
    const amp = lv === 0 ? 0 : lv === 1 ? 18 + Math.random() * 12 : 26 + Math.random() * 18;   // sube y baja
    const trap = lv >= 2 && Math.random() < (lv >= 4 ? 0.4 : 0.22) ? (Math.random() < 0.5 ? -1 : 1) * (32 + Math.random() * 14) : 0; // brinca al acercarse
    const gapAmp = lv >= 2 ? 8 + Math.random() * 8 : 0;                                         // el hueco respira
    const ext = amp + Math.abs(trap);
    const min = 56 + gap / 2 + ext, max = H - FLOOR - 56 - gap / 2 - ext;
    let base = min + Math.random() * Math.max(1, max - min);
    const prev = pillars[pillars.length - 1];
    if (prev) { // que siempre se pueda llegar de un hueco al siguiente
      const lim = Math.max(55, prev.next / sp * 300 - ext - 20);
      base = Math.max(prev.base - lim, Math.min(prev.base + lim, base));
      base = Math.max(min, Math.min(max, base));
    }
    const jit = lv >= 1 ? 60 : 30;                                                              // ritmo irregular
    const next = Math.max(152, 205 - Math.min(30, score) + (Math.random() - 0.5) * jit);
    pillars.push({ x, gy: base, base, amp, w: lv >= 2 ? 2.8 : 2.0, ph: Math.random() * 6.28, trap, trapK: 0,
      gap, gap0: gap, gapAmp, next, passed: false, seed: Math.random() * 1000 });
  }

  // Decorado que se mueve y distrae (no choca)
  const petals = Array.from({ length: 22 }, () => ({ x: Math.random() * 400, y: Math.random() * 800, s: 0.6 + Math.random() * 1.2, ph: Math.random() * 6 }));
  const fish = Array.from({ length: 4 }, (_, i) => ({ x: Math.random() * 500, y: 120 + i * 130 + Math.random() * 60, v: 30 + Math.random() * 45, sz: 14 + Math.random() * 14, dir: i % 2 ? 1 : -1 }));
  const leaves = Array.from({ length: 5 }, (_, i) => ({ x: i * 190 + Math.random() * 80, top: i % 2 === 0, h: 70 + Math.random() * 70, w: 60 + Math.random() * 50 }));

  // ---------- Sonido (sintetizado) ----------
  let ac = null;
  function audio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume();
  }
  function beep(f1, f2, dur, type, vol) {
    if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain(), n = ac.currentTime;
    o.type = type; o.frequency.setValueAtTime(f1, n); o.frequency.exponentialRampToValueAtTime(f2, n + dur);
    g.gain.setValueAtTime(vol, n); g.gain.exponentialRampToValueAtTime(0.001, n + dur);
    o.connect(g); g.connect(ac.destination); o.start(n); o.stop(n + dur);
  }
  const sfx = {
    swim: () => beep(320, 620, 0.12, 'sine', 0.18),
    point: () => { beep(880, 880, 0.07, 'triangle', 0.16); setTimeout(() => beep(1320, 1320, 0.1, 'triangle', 0.16), 70); },
    fanfare: () => [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach((f, i) => setTimeout(() => beep(f, f, i > 5 ? 0.3 : 0.12, 'triangle', 0.18), i * 125)),
    ten: () => [660, 880, 1100, 1320].forEach((f, i) => setTimeout(() => beep(f, f, 0.1, 'triangle', 0.16), i * 70)),
    hit: () => { beep(220, 60, 0.3, 'sawtooth', 0.22); }
  };

  // ---------- Entrada ----------
  function startPlay() {
    if (loading) return;
    audio(); if (state !== 'ready' || (fresh && !pracUsed)) return; // primero la práctica
    fresh = false; practice = false; state = 'play'; pillars = []; spawn(W + 120); vy = FLAP; sfx.swim(); puff();
  }
  const PRAC_N = 6; // corrientes de la práctica: sube, baja, sube, baja…
  function pracLabel() { $('pracHud').firstElementChild.textContent = 'Práctica · corriente ' + (pracCount + 1) + ' de ' + PRAC_N; }
  function startPractice() {
    if (loading) return;
    audio(); if (state !== 'ready' || pracUsed) return;
    practice = true; pracCount = 0; pracLabel(); state = 'play'; pillars = []; spawn(W + 160); vy = FLAP; curWait = 1.2; sfx.swim(); puff();
  }
  function endPractice() {
    practice = false; pracUsed = true; flash = 0.5; reset(); banner('¡Listo! Ya puedes jugar');
  }
  function newPlayer() { attempt = 1; pracUsed = Q.get('practica') === '0'; fresh = true; bonus = false; offer = false; }
  function keepPrize() { if (state !== 'win' || !offer || winT < 1.2) return; audio(); offer = false; winT = 1.6; sfx.point(); }
  function goDouble() { // misma dificultad, pero arranca limpio y con calma: sin columna encima
    if (state !== 'win' || !offer || winT < 1.2) return;
    audio(); offer = false; bonus = true; reset(); score = META; flash = 0.4; sfx.ten();
  }
  function tap() {
    if (loading) return;
    audio();
    if (state === 'ready') { if (!fresh) startPlay(); }   // en la primera pantalla se empieza con los botones
    else if (state === 'play') { vy = FLAP; sfx.swim(); puff(); }
    else if (state === 'dead' && deadT > 0.6) { if (META) { if (bonus || attempt >= TRIES) newPlayer(); else attempt++; } reset(); }
    else if (state === 'win' && winT > 2.5 && !offer) { newPlayer(); reset(); }
  }
  for (const [id, fn] of [['btnPlay', startPlay], ['btnPrac', startPractice], ['btnGo', goDouble], ['btnKeep', keepPrize]])
    $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
  cv.addEventListener('pointerdown', e => { e.preventDefault(); tap(); });
  window.addEventListener('keydown', e => {
    if (loading) return;
    if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); if (!e.repeat) { if (state === 'ready' && fresh) startPlay(); else tap(); } }
  });
  document.addEventListener('contextmenu', e => e.preventDefault());

  function puff() {
    for (let i = 0; i < 4; i++) parts.push({ x: PX - 22, y: y + (Math.random() - 0.5) * 10, vx: -40 - Math.random() * 50,
      vy: -20 - Math.random() * 40, life: 0.7, max: 0.7, r: 2 + Math.random() * 3, col: '' });
  }
  const CONF = ['#e8323c', '#ffd166', '#2fbf71', '#fff', '#ff8fc0'];
  function win() {
    state = 'win'; winT = 0; sfx.fanfare(); offer = !bonus && DOBLE > 0;
    if (navigator.vibrate) navigator.vibrate([60, 40, 60, 40, 160]);
    const cols = CONF;
    for (let i = 0; i < 140; i++) parts.push({ x: Math.random() * W, y: -10 - Math.random() * 200, vx: (Math.random() - 0.5) * 80,
      vy: 120 + Math.random() * 160, life: 5, max: 5, r: 3 + Math.random() * 4, col: cols[i % 5], rot: Math.random() * 6 });
    if (score > best) { best = score; try { localStorage.setItem('ajolote.best', String(best)); } catch (e) {} }
  }
  function die() {
    if (practice) { // en la práctica no se pierde: se acomoda y sigue hasta sentir las 3 corrientes
      sfx.hit(); flash = 0.4; y = H * 0.45; vy = 0; pillars = []; spawn(W + 160); banner('Otra vez'); return; }
    state = 'dead'; deadT = 0; flash = 1; shake = 0.35; vy = -220;
    sfx.hit();
    if (navigator.vibrate) navigator.vibrate(80);
    if (score > best) { best = score; newBest = true; try { localStorage.setItem('ajolote.best', String(best)); } catch (e) {} }
  }

  // ---------- Física ----------
  function step(dt) {
    t += dt;
    for (const b of bubbles) { b.y -= b.s * dt; if (b.y < -10) { b.y = H + 10; b.x = Math.random() * W; } }
    if (flash > 0) flash = Math.max(0, flash - dt * 4);
    if (shake > 0) shake = Math.max(0, shake - dt);
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i]; q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.life <= 0 || q.y > H + 20) parts.splice(i, 1);
    }
    const lvNow = levelOf(score), moving = state === 'play' ? curSpeed() : state === 'ready' ? 60 : 0;
    for (const q of petals) { q.x -= (moving * 1.35 * q.s + 12) * dt; q.y += Math.sin(t * 1.7 + q.ph) * 18 * dt + 9 * dt; if (q.x < -20) { q.x = W + 20 + Math.random() * 60; q.y = Math.random() * H; } if (q.y > H) q.y = 0; }
    for (const f of fish) { f.x += (f.dir * f.v - moving * 0.35) * dt; if (f.x < -60) { f.x = W + 60; f.y = 80 + Math.random() * (H - 260); } if (f.x > W + 80) f.x = -50; }
    for (const l of leaves) { l.x -= moving * 1.75 * dt; if (l.x < -140) { l.x = W + 60 + Math.random() * 260; l.top = Math.random() < 0.5; l.h = 70 + Math.random() * 80; } }
    sway += ((state === 'play' && !practice && lvNow >= 1 ? (lvNow >= 3 ? 0.032 : 0.02) : 0) - sway) * Math.min(1, dt * 2);
    const dk = state !== 'ready' && state !== 'win' && score >= TH[2] ? 1 : 0;
    dark += (dk - dark) * Math.min(1, dt * 1.5);
    if (state === 'win') { winT += dt;
      if (Math.random() < 0.3) parts.push({ x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 80, vy: 120 + Math.random() * 160, life: 5, max: 5, r: 3 + Math.random() * 4, col: CONF[Math.floor(Math.random() * 5)], rot: Math.random() * 6 }); y += (H * 0.42 + Math.sin(t * 3) * 8 - y) * Math.min(1, dt * 4); vy = 0; return; }

    if (state === 'ready') { y = H * (fresh ? 0.27 : 0.45) + Math.sin(t * 3) * 8; scroll += 60 * dt; return; }

    // corrientes: empujones hacia arriba o abajo desde el nivel 3
    if (state === 'play' && (practice || levelOf(score) >= 2)) {
      if (curDir === 0) { curWait -= dt; if (curWait <= 0) { curDir = practice ? (pracCount % 2 ? 1 : -1) : Math.random() < 0.5 ? -1 : 1; curT = 0; curWarn = WARN; curTick = 4; } }
      else if (curWarn > 0) { // aviso con cuenta 3-2-1 antes de que empuje
        curWarn -= dt; const n = Math.ceil(curWarn / (WARN / 3));
        if (n !== curTick && n > 0) { curTick = n; beep(curDir < 0 ? 700 : 420, curDir < 0 ? 700 : 420, 0.06, 'square', 0.08); }
      }
      else { curT += dt; curEnv = Math.sin(Math.PI * Math.min(1, curT / 1.1)); vy += curDir * 520 * curEnv * dt;
        if (curT >= 1.1) { curDir = 0; curEnv = 0; curWait = practice ? 1.2 : 1.8 + Math.random() * 2.4;
          if (practice) { if (++pracCount >= PRAC_N) { endPractice(); return; } pracLabel(); } } }
    } else { curDir = 0; curEnv = 0; curWarn = 0; }
    vy = Math.max(-520, Math.min(MAX_FALL, vy + GRAVITY * dt));
    y += vy * dt;
    const ground = H - FLOOR - R;

    if (state === 'dead') { deadT += dt; if (y > ground) { y = ground; vy = 0; } return; }

    const sp = curSpeed();
    scroll += sp * dt;
    for (const p of pillars) {
      p.x -= sp * dt;
      if (p.trap && p.x < 222 && p.trapK < 1) p.trapK = Math.min(1, p.trapK + dt / 0.38);
      const e = p.trapK * p.trapK * (3 - 2 * p.trapK);
      p.gy = p.base + (p.amp ? Math.sin(t * p.w + p.ph) * p.amp : 0) + p.trap * e;
      if (p.gapAmp) p.gap = p.gap0 + Math.sin(t * 2.4 + p.ph * 1.7) * p.gapAmp;
    }
    if (pillars.length && pillars[0].x < -PILLAR_W - 20) pillars.shift();
    const last = pillars[pillars.length - 1];
    if (last.x < W + PILLAR_W - last.next) spawn(last.x + last.next);

    if (y < R) { y = R; vy = 0; }
    if (y >= ground) { y = ground; die(); return; }

    const cx = PX + 4;
    for (const p of pillars) {
      if (!p.passed && p.x + PILLAR_W < cx - R) {
        p.passed = true; if (practice) continue; score++;
        (score % 10 === 0 ? sfx.ten : sfx.point)();
        const lv = levelOf(score);
        if (META && score >= goalNow()) { win(); return; }
      }
      const top = p.gy - p.gap / 2, bot = p.gy + p.gap / 2;
      if (hitRect(cx, y, p.x + 3, -50, PILLAR_W - 6, top + 50 - TIP) || hitRect(cx, y, p.x + 3, bot + TIP, PILLAR_W - 6, H)) { die(); return; }
    }
  }
  function hitRect(cx, cy, rx, ry, rw, rh) {
    const nx = Math.max(rx, Math.min(cx, rx + rw)), ny = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy < R * R;
  }

  // ---------- Dibujo ----------
  const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill(); };
  const oval = (x, y, rx, ry) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.2832); ctx.fill(); };
  const line = (a, b, c, d) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); };
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function mirrorStrip(im, off, y0, h) {
    const w = im.width * h / im.height;
    let i = Math.floor(off / w), x = -(off - i * w);
    for (; x < W; x += w, i++) {
      if (i % 2) { ctx.save(); ctx.translate(x + w, 0); ctx.scale(-1, 1); ctx.drawImage(im, -0.5, y0, w + 1, h); ctx.restore(); }
      else ctx.drawImage(im, x - 0.5, y0, w + 1, h);
    }
  }

  function drawBackground() {
    if (IMG.fondo) {
      mirrorStrip(IMG.fondo, scroll * 0.3 + Math.sin(t * 0.7) * 14, Math.sin(t * 0.9) * 6 - 8, H + 16);
      ctx.fillStyle = 'rgba(220,200,255,0.035)';
      for (let i = 0; i < 4; i++) {
        const x = 30 + i * 95 + Math.sin(t * 0.4 + i) * 14;
        ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x + 46, -10);
        ctx.lineTo(x - 60, H * 0.8); ctx.lineTo(x - 130, H * 0.8); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1;
      for (const b of bubbles) { ctx.beginPath(); ctx.arc(b.x + Math.sin(t * 2 + b.y * 0.05) * 3, b.y, b.r, 0, 6.2832); ctx.stroke(); }
      return;
    }
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#16a3b8'); g.addColorStop(0.45, '#0a5f86'); g.addColorStop(1, '#062a4a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // rayos de luz
    ctx.fillStyle = 'rgba(255,255,220,0.07)';
    for (let i = 0; i < 4; i++) {
      const x = 30 + i * 95 + Math.sin(t * 0.4 + i) * 14;
      ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x + 46, -10);
      ctx.lineTo(x - 60, H * 0.8); ctx.lineTo(x - 130, H * 0.8); ctx.fill();
    }

    // rocas lejanas (dos capas con paralaje)
    const base = H - FLOOR;
    for (let k = 0; k < 2; k++) {
      const off = scroll * (0.15 + k * 0.15) + k * 300;
      ctx.fillStyle = k ? 'rgba(5,36,66,0.85)' : 'rgba(8,62,96,0.6)';
      ctx.beginPath(); ctx.moveTo(0, base);
      for (let x = 0; x <= W; x += 6) {
        const q = x + off;
        const h = (k ? 34 : 70) + Math.sin(q * 0.021) * 22 + Math.sin(q * 0.057) * 12 + Math.sin(q * 0.13) * 4;
        ctx.lineTo(x, base - h);
      }
      ctx.lineTo(W, base); ctx.fill();
    }

    // burbujas
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
    for (const b of bubbles) { ctx.beginPath(); ctx.arc(b.x + Math.sin(t * 2 + b.y * 0.05) * 3, b.y, b.r, 0, 6.2832); ctx.stroke(); }
  }

  // columna.png: estalagmita con la punta arriba. La punta (CAP) no se estira; el cuerpo se repite en espejo.
  const COL_W = 90, CAP = 0.17, COL_LEN = 1000;
  let colCv = null; // la columna completa se arma una sola vez
  function buildColumn(im) {
    const c = document.createElement('canvas'), q = 2; c.width = COL_W * q; c.height = COL_LEN * q;
    const x = c.getContext('2d'); x.scale(q, q);
    const k = COL_W / im.width, capS = im.height * CAP, capH = capS * k, bodyS = im.height - capS, bodyH = bodyS * k;
    x.drawImage(im, 0, 0, im.width, capS, 0, 0, COL_W, capH + 0.5);
    for (let yy = capH, i = 0; yy < COL_LEN; yy += bodyH, i++) {
      if (i % 2) { x.save(); x.translate(0, yy + bodyH); x.scale(1, -1); x.drawImage(im, 0, capS, im.width, bodyS, 0, -0.5, COL_W, bodyH + 1); x.restore(); }
      else x.drawImage(im, 0, capS, im.width, bodyS, 0, yy - 0.5, COL_W, bodyH + 1);
    }
    colCv = c;
  }
  function drawColumnImg(im, x, tipY, len) {
    if (!colCv) buildColumn(im);
    const l = Math.min(COL_LEN, Math.max(1, len));
    ctx.drawImage(colCv, 0, 0, colCv.width, l * 2, x + (PILLAR_W - COL_W) / 2, tipY, COL_W, l);
  }

  function drawPillar(p) {
    const top = p.gy - p.gap / 2, bot = p.gy + p.gap / 2, x = p.x - lead, w = PILLAR_W;
    if (IMG.columna) {
      drawColumnImg(IMG.columna, x, bot, H - FLOOR - bot + 10);
      ctx.save(); ctx.translate(0, top); ctx.scale(1, -1); drawColumnImg(IMG.columna, x, 0, top + 10); ctx.restore();
      return;
    }
    for (const part of [0, 1]) {
      const y0 = part ? bot : -30, h = part ? H - FLOOR - bot + 30 : top + 30;
      // roca
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, '#6b5a9c'); g.addColorStop(0.35, '#4a3d7a'); g.addColorStop(1, '#2a2150');
      ctx.fillStyle = g; rrect(x, y0, w, h, 20); ctx.fill();
      ctx.strokeStyle = '#1b1438'; ctx.lineWidth = 2.5; ctx.stroke();
      // grietas
      ctx.strokeStyle = 'rgba(20,14,48,0.45)'; ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const yy = y0 + 30 + ((p.seed * (i + 3) * 37) % Math.max(40, h - 60));
        const xx = x + 10 + ((p.seed * (i + 1) * 13) % (w - 28));
        line(xx, yy, xx + 9, yy + 5);
      }
      // coral en la punta
      const tip = part ? bot : top;
      const cols = ['#ff7a59', '#ffd166', '#3ddbb4', '#ff5d8f'];
      for (let i = 0; i < 5; i++) {
        const cx = x + 8 + i * 11, rr = 5 + ((p.seed * (i + 2)) % 5);
        ctx.fillStyle = cols[(i + Math.floor(p.seed)) % 4];
        circle(cx, tip + (part ? 2 : -2), rr);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      rrect(x + 6, part ? y0 + 16 : y0, 7, Math.max(0, h - 34), 3.5); ctx.fill();
    }
  }

  function drawFish() {
    for (const f of fish) {
      ctx.save(); ctx.translate(f.x, f.y + Math.sin(t * 1.3 + f.sz) * 6); ctx.scale(f.dir, 1);
      ctx.fillStyle = 'rgba(3,22,42,0.5)'; oval(0, 0, f.sz, f.sz * 0.42);
      ctx.beginPath(); ctx.moveTo(-f.sz * 0.8, 0); ctx.lineTo(-f.sz * 1.5, -f.sz * 0.45 + Math.sin(t * 8 + f.sz) * 2); ctx.lineTo(-f.sz * 1.5, f.sz * 0.45); ctx.fill();
      ctx.fillStyle = 'rgba(120,255,240,0.8)'; circle(f.sz * 0.55, -f.sz * 0.08, 1.6);
      ctx.restore();
    }
  }
  const petalCv = document.createElement('canvas'); petalCv.width = petalCv.height = 48;
  { const x = petalCv.getContext('2d'), g = x.createRadialGradient(24, 24, 2, 24, 24, 24);
    g.addColorStop(0, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(210,235,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 48, 48); x.strokeStyle = '#fff'; x.lineWidth = 2.4; x.lineCap = 'round'; // copo de nieve
    for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; x.beginPath(); x.moveTo(24 - Math.cos(a) * 10, 24 - Math.sin(a) * 10); x.lineTo(24 + Math.cos(a) * 10, 24 + Math.sin(a) * 10); x.stroke(); } }
  function drawFront() {
    // pétalos que cruzan rápido por delante
    for (const q of petals) {
      const a = 0.55 + Math.sin(t * 3 + q.ph) * 0.3;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(t * 2 * q.s + q.ph);
      ctx.globalAlpha = a; ctx.drawImage(petalCv, -12 * q.s, -12 * q.s, 24 * q.s, 24 * q.s); ctx.restore();
    }
    // hojas oscuras en primer plano (tapan un instante)
    if ((levelOf(score) >= 1 && !practice) || (state === 'ready' && !fresh)) {
      ctx.fillStyle = 'rgba(3,20,38,0.62)';
      for (const l of leaves) {
        const y0 = l.top ? -6 : H - FLOOR + 6, d = l.top ? 1 : -1, sw = Math.sin(t * 1.5 + l.w) * 10;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath(); ctx.moveTo(l.x + k * l.w * 0.25 - 9, y0);
          ctx.quadraticCurveTo(l.x + k * l.w * 0.5 + sw, y0 + d * l.h * 0.6, l.x + k * l.w * 0.55 + sw * 1.6, y0 + d * l.h * (1 - Math.abs(k) * 0.25));
          ctx.quadraticCurveTo(l.x + k * l.w * 0.35 + sw, y0 + d * l.h * 0.5, l.x + k * l.w * 0.25 + 9, y0); ctx.fill();
        }
      }
    }
    // rayas de la corriente
    const env = curWarn > 0 ? 0.16 : curEnv;
    if (curDir && env > 0.02) {
      ctx.strokeStyle = `rgba(160,255,245,${0.5 * env})`; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (let i = 0; i < 18; i++) {
        const x = (i * 53 + 17) % W, yy = (((i * 97 + curDir * t * (curWarn > 0 ? 160 : 620)) % H) + H) % H;
        line(x, yy, x, yy + curDir * 34);
      }
    }
  }

  // Letrero de corriente: hacia dónde va y en cuánto empieza
  function drawCurrentSign() {
    if (!curDir || state !== 'play') return;
    const warn = curWarn > 0, cx = W / 2, cy = 158, w = 178, h = 50, up = curDir < 0;
    const col = up ? '120,255,225' : '255,190,90';
    ctx.fillStyle = 'rgba(6,24,50,0.84)'; rrect(cx - w / 2, cy - h / 2, w, h, 25); ctx.fill();
    ctx.strokeStyle = `rgba(${col},0.95)`; ctx.lineWidth = 2; ctx.stroke();
    // flecha
    const ax = cx - w / 2 + 28, bob = Math.sin(t * 12) * 3 * (up ? -1 : 1), d = up ? -1 : 1;
    ctx.fillStyle = `rgb(${col})`; ctx.beginPath();
    ctx.moveTo(ax, cy + bob + d * 13); ctx.lineTo(ax - 12, cy + bob - d * 3); ctx.lineTo(ax - 5, cy + bob - d * 3);
    ctx.lineTo(ax - 5, cy + bob - d * 13); ctx.lineTo(ax + 5, cy + bob - d * 13); ctx.lineTo(ax + 5, cy + bob - d * 3); ctx.lineTo(ax + 12, cy + bob - d * 3); ctx.fill();
    ctx.font = '800 14px ui-rounded, "SF Pro Rounded", system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff'; ctx.fillText(up ? 'TE SUBE' : 'TE BAJA', cx - w / 2 + 50, cy - 7);
    // cuenta o «ya»
    ctx.textAlign = 'center'; ctx.font = '800 26px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
    ctx.fillStyle = `rgb(${col})`;
    if (warn) { ctx.fillText(String(Math.max(1, Math.ceil(curWarn / (WARN / 3)))), cx + w / 2 - 24, cy + 1);
      ctx.font = '700 13px ui-rounded, "SF Pro Rounded", system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText('en', cx + w / 2 - 47, cy + 3); }
    else ctx.fillText('¡YA!', cx + w / 2 - 34, cy + 1);
    // barra: se vacía hasta que empieza; luego muestra lo que dura
    const k = warn ? curWarn / WARN : 1 - Math.min(1, curT / 1.1), bw = 78;
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; rrect(cx - w / 2 + 50, cy + 7, bw, 5, 2.5); ctx.fill();
    ctx.fillStyle = `rgb(${col})`; rrect(cx - w / 2 + 50, cy + 7, Math.max(5, bw * k), 5, 2.5); ctx.fill();
  }

  function drawFloor() {
    const y0 = H - FLOOR;
    if (IMG.arena) {
      mirrorStrip(IMG.arena, scroll + lead, y0 - 6, FLOOR + 6);
      const g = ctx.createLinearGradient(0, y0 - 6, 0, y0 + 12);
      g.addColorStop(0, 'rgba(4,20,40,0.7)'); g.addColorStop(1, 'rgba(4,20,40,0)');
      ctx.fillStyle = g; ctx.fillRect(0, y0 - 6, W, 18);
      return;
    }
    ctx.fillStyle = '#e2c583'; ctx.fillRect(0, y0, W, FLOOR);
    ctx.fillStyle = '#f4e2b0'; ctx.fillRect(0, y0, W, 7);
    ctx.fillStyle = '#b99a58'; ctx.fillRect(0, y0 + 7, W, 2.5);
    ctx.fillStyle = 'rgba(160,125,60,0.55)';
    const off = scroll % 48;
    for (let x = -off; x < W + 48; x += 48) { oval(x + 10, y0 + 24, 9, 2.4); oval(x + 34, y0 + 44, 7, 2); }
  }

  const AXO_W = 86;
  function drawAxolotl(x, yy, rot, dead) {
    ctx.save(); ctx.translate(x, yy); ctx.rotate(rot);
    if (IMG.ajolote) {
      const im = IMG.ajolote, w = AXO_W, h = w * im.height / im.width;
      if (dead) ctx.scale(1, -1);
      // nado: la imagen se dibuja en tiras que ondulan más hacia la cola
      const n = 20, sw = im.width / n, dw = w / n;
      for (let i = 0; i < n; i++) {
        const k = 1 - i / (n - 1);
        const oy = dead ? 0 : Math.sin(t * 9 - i * 0.42) * 5.5 * k * k;
        ctx.drawImage(im, i * sw, 0, sw, im.height, -w / 2 - 4 + i * dw, -h / 2 + oy, dw + 0.6, h);
      }
      ctx.restore(); return;
    }
    const sw = dead ? 0 : Math.sin(t * 11);
    // cola
    ctx.save(); ctx.translate(-12, 0); ctx.rotate(sw * 0.22);
    ctx.fillStyle = '#ff8fc0';
    ctx.beginPath(); ctx.moveTo(3, -8); ctx.quadraticCurveTo(-16, -13, -30, 0); ctx.quadraticCurveTo(-16, 11, 3, 8); ctx.fill();
    ctx.fillStyle = '#ffc2de';
    ctx.beginPath(); ctx.moveTo(0, -3); ctx.quadraticCurveTo(-12, -4, -22, 0); ctx.quadraticCurveTo(-12, 4, 0, 3); ctx.fill();
    ctx.restore();
    // patitas
    ctx.strokeStyle = '#ff8fc0'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    line(-6, 7, -10 + sw * 3, 14); line(6, 8, 9 - sw * 3, 15);
    // cuerpo
    ctx.fillStyle = '#ffa6d0'; oval(0, 0, 16, 10);
    ctx.fillStyle = '#ffd9ea'; oval(1, 4, 11, 5);
    // branquias
    ctx.strokeStyle = '#e8478f'; ctx.lineWidth = 3.5;
    for (let i = 0; i < 3; i++) {
      const a = -2.5 + i * 0.48 + Math.sin(t * 6 + i) * 0.09;
      const bx = 7, by = -7, ex = bx + Math.cos(a) * 14, ey = by + Math.sin(a) * 14;
      line(bx, by, ex, ey);
      ctx.fillStyle = '#ff6fa8'; circle(ex, ey, 2.6);
    }
    // cabeza
    ctx.fillStyle = '#ffa6d0'; circle(13, -1, 12);
    ctx.fillStyle = 'rgba(255,80,140,0.45)'; circle(15, 5, 3.2);
    // ojo
    if (dead) {
      ctx.strokeStyle = '#2a1030'; ctx.lineWidth = 1.8;
      line(16, -6.5, 20.5, -2); line(20.5, -6.5, 16, -2);
    } else {
      ctx.fillStyle = '#2a1030'; circle(18.5, -4, 2.8);
      ctx.fillStyle = '#fff'; circle(19.4, -5, 1);
    }
    // sonrisa
    ctx.strokeStyle = '#c23a78'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (dead) ctx.arc(20, 4.5, 3, 3.6, 5.6); else ctx.arc(20, 0.5, 4, 0.3, 1.7);
    ctx.stroke();
    ctx.restore();
  }

  // ---------- Interfaz (HTML, estilo liquid glass) ----------
  let uiState = '', uiScore = -1, bannerTimer = 0;
  function banner(txt) {
    const b = $('banner'); b.firstElementChild.textContent = txt; b.classList.add('on');
    clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('on'), 1800);
  }
  function syncUI() {
    if (uiScore !== score) {
      uiScore = score; const el = $('score'); el.textContent = score;
      el.classList.toggle('pop'); el.classList.toggle('pop2');
      if (META) $('bar').style.width = Math.min(100, (bonus ? (score - META) / (META2 - META) : score / META) * 100) + '%';
    }
    const key = state + (fresh ? 'f' : '') + (practice ? 'p' : '') + (pracUsed ? 'u' : '') + attempt + (bonus ? 'b' : '') + (offer ? 'o' : '');
    if (uiState === key) return;
    uiState = key; stage.dataset.state = state;
    stage.classList.toggle('fresh', fresh); stage.classList.toggle('practice', practice); stage.classList.toggle('pracUsed', pracUsed);
    $('pracNote').textContent = pracUsed ? 'Práctica hecha' : 'Obligatoria · no gasta intentos';
    $('playNote').textContent = pracUsed ? '' : 'Primero haz la práctica';
    $('goal').textContent = META ? 'Llega a ' + META + ' en ' + TRIES + ' intentos' + (PREMIO ? ' y gana $' + PREMIO : '') : '';
    stage.classList.toggle('reto', META > 0);
    stage.classList.toggle('offer', offer);
    if (META) $('retoTxt').textContent = bonus ? 'Doble o nada · Meta ' + META2 : 'Intento ' + attempt + ' de ' + TRIES + ' · Meta ' + META;
    if (state === 'ready') $('bestHint').textContent = bonus ? 'Una sola vida · llega a ' + META2 + ' y gana $' + (PNUM + DOBLE) : META ? 'Llega a ' + META + (PREMIO ? ' y gana $' + PREMIO : '') : (best > 0 ? 'Mejor: ' + best : '');
    if (state === 'win') { $('winTxt').textContent = '¡Felicidades!'; $('winPrize').textContent = bonus ? 'Ganaste $' + (PNUM + DOBLE) : PREMIO ? 'Ganaste $' + PREMIO : '¡Lo lograste!';
      $('winSmall').textContent = offer ? '¿Te plantas o vas por más?' : 'Toca: siguiente jugador';
      $('btnGo').firstChild.textContent = 'Voy por $' + (PNUM + DOBLE); $('btnKeep').textContent = 'Me quedo con $' + PNUM;
      $('goNote').textContent = 'Llega a ' + META2 + ' · una sola vida · si chocas pierdes los $' + PNUM; }
    if (state === 'dead') {
      $('oScore').textContent = score;
      stage.classList.toggle('record', newBest && !META);
      const left = TRIES - attempt;
      $('oTitle').textContent = !META ? '¡Ay, ajolote!' : bonus ? 'Perdiste los $' + PNUM : left > 0 ? (left === 1 ? 'Te queda 1 intento' : 'Te quedan ' + left + ' intentos') : 'Se acabaron los intentos';
      $('oBestLbl').textContent = META ? 'Meta' : 'Mejor'; $('oBest').textContent = META ? goalNow() : best;
      $('again').textContent = META && (bonus || left <= 0) ? 'Toca: siguiente jugador' : 'Toca para reintentar';
    }
  }

  // Festejo al ganar: ajolote brincando, rayos de luz y estrellas
  function star(x, yy, r, a) {
    ctx.save(); ctx.translate(x, yy); ctx.rotate(a); ctx.beginPath();
    for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.38 : r, an = i * Math.PI / 4; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function drawWin() {
    const k = Math.min(1, winT / 0.4), cx = W / 2, cy = H * 0.64;
    ctx.fillStyle = `rgba(2,12,30,${0.5 * k})`; ctx.fillRect(-20, -20, W + 40, H + 40);
    // rayos que giran
    ctx.save(); ctx.translate(cx, cy - 20); ctx.rotate(winT * 0.5);
    for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.fillStyle = `rgba(255,220,120,${(i % 2 ? 0.16 : 0.09) * k})`;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-52, -420); ctx.lineTo(52, -420); ctx.fill(); }
    ctx.restore();
    const g = ctx.createRadialGradient(cx, cy - 20, 10, cx, cy - 20, 170);
    g.addColorStop(0, `rgba(255,235,170,${0.5 * k})`); g.addColorStop(1, 'rgba(255,235,170,0)'); ctx.fillStyle = g; ctx.fillRect(cx - 180, cy - 200, 360, 360);
    // estrellas alrededor
    for (let i = 0; i < 9; i++) {
      const a = i * 0.698 + winT * 0.9, rr = 118 + Math.sin(winT * 2 + i) * 14, tw = 0.5 + 0.5 * Math.sin(winT * 6 + i * 2.1);
      ctx.fillStyle = `rgba(255,${215 + 40 * tw},${130 + 120 * tw},${k * (0.55 + 0.45 * tw)})`;
      star(cx + Math.cos(a) * rr * k, cy - 20 + Math.sin(a) * rr * 0.92 * k, (5 + (i % 3) * 3) * (0.7 + 0.5 * tw), winT * 2 + i);
    }
    const im = IMG.festejo; if (!im) return;
    // entra con rebote y luego brinca
    const e = Math.min(1, winT / 0.55), c1 = 1.70158, c3 = c1 + 1, pop = 1 + c3 * Math.pow(e - 1, 3) + c1 * Math.pow(e - 1, 2);
    const ph = Math.max(0, winT - 0.55) * 5.4, jump = Math.abs(Math.sin(ph)) * 30, sq = 1 + 0.08 * Math.cos(ph * 2);
    const h = 215 * pop, w = h * im.width / im.height;
    ctx.fillStyle = `rgba(0,10,30,${0.35 * k})`; oval(cx, cy + 92, 62 - jump * 0.6, 9 - jump * 0.1);
    ctx.save(); ctx.translate(cx, cy + 95 - jump); ctx.rotate(Math.sin(ph) * 0.07); ctx.scale(2 - sq, sq);
    ctx.drawImage(im, -w / 2, -h, w, h); ctx.restore();
  }

  let lead = 0, yDraw = 0; // lo que sobra del paso fijo se adelanta al dibujar: movimiento parejo
  function draw() {
    lead = state === 'play' ? curSpeed() * acc : 0;
    yDraw = state === 'play' ? y + vy * acc : y;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 26, (Math.random() - 0.5) * shake * 26);
    if (sway > 0.001) { // vaivén de cámara: sólo visual
      const z = 1 + sway * 2.6; ctx.translate(W / 2, H / 2); ctx.rotate(Math.sin(t * 1.1) * sway); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
    }
    drawBackground();
    drawFish();
    for (const p of pillars) drawPillar(p);
    drawFloor();
    const rot = state === 'ready' || state === 'win' ? Math.sin(t * 3) * 0.08 : Math.max(-0.5, Math.min(1.1, vy / 520));
    if (dark > 0.01) {
      const rr = 150 - dark * 35, g = ctx.createRadialGradient(PX + 30, yDraw, rr * 0.35, PX + 30, yDraw, rr);
      g.addColorStop(0, 'rgba(0,6,16,0)'); g.addColorStop(1, `rgba(0,6,16,${0.86 * dark})`);
      ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    if (state !== 'win') drawAxolotl(PX, yDraw, rot, state === 'dead');
    drawFront();
    if (state === 'win') drawWin();
    for (const q of parts) {
      if (q.col) { ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot + t * 5); ctx.fillStyle = q.col; ctx.fillRect(-q.r, -q.r * 0.6, q.r * 2, q.r * 1.2); ctx.restore(); }
      else { ctx.strokeStyle = `rgba(255,255,255,${q.life / q.max * 0.7})`; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.2832); ctx.stroke(); }
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0); // el letrero no se mece con la cámara
    drawCurrentSign();
    syncUI();
    if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * 0.8})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
  }

  // ---------- Bucle ----------
  let lastTime = 0, acc = 0;
  function frame(now) {
    let dt = Math.min(0.1, (now - lastTime) / 1000 || 0);
    for (const hz of [60, 90, 120, 144]) if (Math.abs(dt - 1 / hz) < 0.0015) dt = 1 / hz; // quita el temblor del reloj
    lastTime = now; acc += dt;
    while (acc >= STEP) { step(STEP); acc -= STEP; }
    draw();
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { lastTime = performance.now(); acc = 0; });
  requestAnimationFrame(t0 => { lastTime = t0; requestAnimationFrame(frame); });

  // Sólo para pruebas en desarrollo
  window.__ajolote = { get state() { return state; }, get score() { return score; }, get y() { return y; },
    get pillars() { return pillars; }, get attempt() { return attempt; }, get cur() { return curDir; }, get warn() { return curWarn; }, tap, play: startPlay, practice: startPractice, get inPractice() { return practice; }, get fresh() { return fresh; }, get bonus() { return bonus; }, get offer() { return offer; }, keep: keepPrize, go: goDouble, PX, get H() { return H; } };
})();
