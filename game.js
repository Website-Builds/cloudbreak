/*
 * Cloudbreak — a 45-second sky reflex game built for event booths.
 * Tap orbs as they burst out of the clouds. Faster and closer to the
 * center = more points. Gold orbs pay triple. Never touch a storm.
 *
 * Single file, no dependencies, no network. Works with mouse or touch.
 *
 * URL options:
 *   ?mute         start muted (M toggles in game)
 *   ?reset        clear the local leaderboard
 *   ?bot=0..1     let a bot play rounds (skill 0..1) — for demos/testing
 *   ?auto         start a round immediately (with ?bot: loop forever)
 *   ?speed=N      run the simulation N× faster (testing)
 *   ?round=N      round length in seconds (default 45)
 */
'use strict';
(() => {
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  const Q = new URLSearchParams(location.search);

  // ---------- config ----------
  const ROUND = Math.max(10, Number(Q.get('round')) || 45);
  const OVERDRIVE = 10;            // last N seconds pay double
  const LB_SIZE = 10;
  const LB_KEY = 'cloudbreak.lb.v1';
  const IDLE_RESULTS = 20;         // results screen returns to attract after N s
  const IDLE_ENTRY = 35;           // initials auto-submit after N s
  const BOT = Q.has('bot') ? clamp(Number(Q.get('bot') || 1), 0, 1) : null;
  const AUTO = Q.has('auto');
  const SPEED = clamp(Math.round(Number(Q.get('speed')) || 1), 1, 20);
  let MUTED = Q.has('mute');

  const RANKS = [
    [0, 'Ground Level'],
    [5000, 'Cirrus'],
    [12000, 'Stratus'],
    [20000, 'Cumulus'],
    [30000, 'Nimbus'],
    [45000, 'Jet Stream'],
    [65000, 'Stratosphere'],
  ];
  const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

  if (Q.has('reset')) {
    try { localStorage.removeItem(LB_KEY); } catch (e) { /* storage blocked */ }
    Q.delete('reset');
    history.replaceState(null, '', location.pathname + (Q.toString() ? '?' + Q : ''));
  }

  // ---------- helpers ----------
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeOutBack = (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2; };
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const font = (px, w = 800) => `${w} ${Math.max(8, Math.round(px))}px ${FONT}`;

  function text(s, x, y, px, col = '#fff', align = 'center', w = 800, base = 'middle') {
    ctx.font = font(px, w); ctx.fillStyle = col; ctx.textAlign = align; ctx.textBaseline = base;
    ctx.fillText(s, x, y);
  }
  function rrect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function panel(x, y, w, h, a = 0.55) {
    rrect(x, y, w, h, 18 * S); ctx.fillStyle = `rgba(6,14,34,${a})`; ctx.fill();
    ctx.strokeStyle = 'rgba(160,210,255,0.18)'; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // ---------- canvas ----------
  let W = 0, H = 0, DPR = 1, S = 1;
  let clouds = [], stars = [];
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S = Math.min(W / 600, H / 800);
    clouds = [];
    for (let i = 0; i < 16; i++) {
      const layer = i % 3;
      clouds.push({
        x: rand(-100, W + 100), y: rand(H * 0.08, H * 0.98), layer,
        s: rand(0.7, 1.3) * (0.7 + layer * 0.45), v: 6 + layer * 12,
        puffs: Array.from({ length: 6 }, () => ({ dx: rand(-70, 70), dy: rand(-16, 16), r: rand(26, 50) })),
      });
    }
    stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() * 0.45, p: rand(0, 6.28), r: rand(0.6, 1.6) }));
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- audio (synthesized, no files) ----------
  let AC = null;
  function audioOn() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
  }
  function tone(f, d, type = 'sine', v = 0.15, f2 = null, delay = 0) {
    if (MUTED || !AC) return;
    const t0 = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g).connect(AC.destination); o.start(t0); o.stop(t0 + d + 0.03);
  }
  const SFX = {
    hit: (c) => { const f = 520 * 2 ** (Math.min(c, 24) / 24); tone(f, 0.09, 'triangle', 0.18, f * 1.5); },
    gold: () => [0, 4, 7, 12].forEach((s, i) => tone(660 * 2 ** (s / 12), 0.13, 'triangle', 0.14, null, i * 0.05)),
    storm: () => { tone(150, 0.38, 'sawtooth', 0.16, 45); tone(90, 0.3, 'square', 0.06, 40); },
    miss: () => tone(230, 0.08, 'sine', 0.07, 160),
    beep: (hi) => tone(hi ? 880 : 440, 0.12, 'square', 0.07),
    overdrive: () => [0, 7, 12, 19].forEach((s, i) => tone(330 * 2 ** (s / 12), 0.16, 'sawtooth', 0.07, null, i * 0.06)),
    end: () => [0, 4, 7, 12].forEach((s, i) => tone(392 * 2 ** (s / 12), 0.55, 'triangle', 0.11, null, i * 0.09)),
    key: () => tone(760, 0.04, 'square', 0.05),
  };

  // ---------- leaderboard (local to the booth machine) ----------
  function lbLoad() {
    try { const a = JSON.parse(localStorage.getItem(LB_KEY) || '[]'); return Array.isArray(a) ? a.filter(e => e && typeof e.s === 'number') : []; }
    catch (e) { return []; }
  }
  function lbSave() { try { localStorage.setItem(LB_KEY, JSON.stringify(LB)); } catch (e) { /* storage blocked */ } }
  let LB = lbLoad();
  const qualifies = (sc) => sc > 0 && (LB.length < LB_SIZE || sc > LB[LB.length - 1].s);
  const placeFor = (sc) => LB.filter(e => e.s >= sc).length + 1;
  function lbInsert(name, sc) {
    const e = { n: name, s: sc, d: Date.now() };
    LB.push(e); LB.sort((a, b) => b.s - a.s || a.d - b.d); LB = LB.slice(0, LB_SIZE); lbSave();
    return LB.indexOf(e);
  }

  // ---------- rounds ----------
  let uid = 0;
  function newRound(demo) {
    return { demo, t: 0, score: 0, shown: 0, combo: 0, best: 0, hits: 0, misses: 0, storms: 0,
      escaped: 0, golds: 0, react: 0, spawnAcc: 0.6, targets: [], odOn: false, lastBeep: 99 };
  }
  const progress = (R) => clamp(R.t / ROUND, 0, 1);
  const inOverdrive = (R) => !R.demo && R.t >= ROUND - OVERDRIVE;
  const multOf = (c) => 1 + Math.min(6, Math.floor(c / 5)) * 0.5;   // 1x .. 4x

  function rankOf(sc) { let r = RANKS[0], next = null; for (const k of RANKS) { if (sc >= k[0]) r = k; else { next = k; break; } } return { name: r[1], next }; }

  function spawn(R) {
    const p = R.demo ? 0.3 : progress(R);
    const roll = Math.random();
    let type = 'orb';
    if (roll < 0.07) type = 'gold';
    else if (p > 0.1 && roll < 0.21) type = 'storm';
    const r = lerp(50, 32, p) * S * (type === 'gold' ? 0.85 : 1);
    const life = lerp(1.75, 1.05, p) * (type === 'gold' ? 0.75 : type === 'storm' ? 1.35 : 1) * (inOverdrive(R) ? 0.9 : 1);
    const top = 120 * S, m = r + 18 * S;
    let x = 0, y = 0, ok = false;
    for (let i = 0; i < 16 && !ok; i++) {
      x = rand(m, W - m); y = rand(top + m, H - m);
      ok = R.targets.every(o => o.dead || Math.hypot(o.x - x, o.y - y) > o.r + r + 14 * S);
    }
    if (!ok) return;
    R.targets.push({ id: ++uid, x, y, r, type, born: R.t, life, dead: false, how: '', deadT: 0 });
  }

  function updateRound(R, dt) {
    R.t += dt;
    const p = progress(R);
    const od = inOverdrive(R);
    const rate = R.demo ? 1.3 : od ? 2.9 : lerp(1.15, 2.1, p);
    const maxOn = od ? 6 : 5;
    R.spawnAcc += rate * dt;
    while (R.spawnAcc >= 1) {
      R.spawnAcc -= 1;
      if (R.targets.filter(o => !o.dead).length < maxOn) spawn(R);
    }
    for (const o of R.targets) {
      if (o.dead || R.t - o.born < o.life) continue;
      o.dead = true; o.how = 'expire'; o.deadT = clock;
      if (o.type !== 'storm' && !R.demo) {
        R.escaped++;
        if (R.combo >= 5) floater(o.x, o.y, 'COMBO LOST', '255,150,170', 26);
        R.combo = 0;
      }
    }
    if (R.demo || BOT !== null) bot(R);
    R.targets = R.targets.filter(o => !o.dead || (o.how === 'expire' && clock - o.deadT < 0.25));
    R.shown += (R.score - R.shown) * Math.min(1, dt * 12);
  }

  // Plays like one human with one cursor: notices a target, moves, clicks, repeats.
  function bot(R) {
    const skill = R.demo ? 1 : BOT;
    if (R.botNext === undefined) R.botNext = 0;
    if (R.t < R.botNext) return;
    const seen = R.targets.filter(o => !o.dead && R.t - o.born > lerp(0.3, 0.18, skill));
    const storm = seen.find(o => o.type === 'storm');
    // weaker players sometimes panic-click a storm
    const o = storm && Math.random() < (1 - skill) * 0.12 ? storm
      : seen.filter(t => t.type !== 'storm').sort((a, b) => (b.type === 'gold') - (a.type === 'gold') || a.born - b.born)[0];
    if (!o) return;
    const a = rand(0, Math.PI * 2), d = Math.abs(rand(-1, 1) * rand(0, 1)) * lerp(1.35, 0.55, skill) * o.r;
    shoot(R, o.x + Math.cos(a) * d, o.y + Math.sin(a) * d);
    R.botNext = R.t + rand(0.22, 0.42) / lerp(0.6, 1, skill);
  }

  function shoot(R, x, y) {
    if (!R.demo && BOT !== null) ring(x, y, 8 * S, '255,255,255');   // show the bot's taps on video
    let hit = null;
    for (let i = R.targets.length - 1; i >= 0; i--) {
      const o = R.targets[i];
      if (!o.dead && Math.hypot(o.x - x, o.y - y) <= o.r * 1.12) { hit = o; break; }
    }
    if (!hit) {
      if (R.demo) return;
      R.misses++;
      if (R.combo >= 5) floater(x, y, 'COMBO LOST', '255,150,170', 26);
      R.combo = 0; SFX.miss(); burst(x, y, '200,220,255', 6, 0.6);
      return;
    }
    hit.dead = true; hit.how = 'hit'; hit.deadT = clock;

    if (hit.type === 'storm') {
      if (R.demo) return;
      R.storms++; R.combo = 0;
      const pen = Math.min(R.score, 400);
      R.score -= pen;
      shake = 16 * S; flash = 0.4; flashCol = '255,40,80';
      SFX.storm(); burst(hit.x, hit.y, '170,90,255', 26, 1.4);
      floater(hit.x, hit.y, pen ? `STORM −${fmt(pen)}` : 'STORM!', '255,90,120', 34);
      return;
    }

    const prec = clamp(1 - Math.hypot(hit.x - x, hit.y - y) / hit.r, 0, 1);
    const rt = R.t - hit.born;
    const spd = clamp(1 - (rt - 0.2) / Math.max(0.3, hit.life - 0.2), 0, 1);
    R.combo++; R.best = Math.max(R.best, R.combo); R.hits++; R.react += rt;
    if (hit.type === 'gold') R.golds++;
    const base = hit.type === 'gold' ? 300 : 100;
    const pts = Math.round((base + prec * 100 + spd * 100) * multOf(R.combo) * (inOverdrive(R) ? 2 : 1));
    const col = hit.type === 'gold' ? '255,210,90' : '150,230,255';
    burst(hit.x, hit.y, col, hit.type === 'gold' ? 30 : 16, hit.type === 'gold' ? 1.3 : 1);
    ring(hit.x, hit.y, hit.r, col);
    if (R.demo) return;
    R.score += pts;
    floater(hit.x, hit.y - hit.r * 0.2, `+${fmt(pts)}`, col, hit.type === 'gold' ? 40 : 30);
    if (prec > 0.82) floater(hit.x, hit.y + hit.r * 0.9, 'BULLSEYE', '255,255,255', 20);
    if (R.combo > 0 && R.combo % 5 === 0 && R.combo <= 30) floater(W / 2, H * 0.3, `×${multOf(R.combo)} MULTIPLIER`, '255,220,120', 30);
    if (hit.type === 'gold') { SFX.gold(); flash = 0.2; flashCol = '255,210,90'; } else SFX.hit(R.combo);
  }

  // ---------- effects ----------
  let parts = [], floaters = [], rings = [];
  let shake = 0, flash = 0, flashCol = '255,255,255';
  function burst(x, y, col, n, spd) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = rand(120, 420) * spd * S;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.35, 0.7), t: 0, col, r: rand(2, 5) * S });
    }
  }
  function ring(x, y, r, col) { rings.push({ x, y, r, col, t: 0 }); }
  function floater(x, y, s, col, px) { floaters.push({ x, y, s, col, px, t: 0, max: 0.9 }); }

  // ---------- state machine ----------
  let state = 'attract', stateT = 0, clock = 0;
  let demo = newRound(true), G = null, result = null, entry = '', highlight = -1, cdLast = -1;
  let buttons = [];

  function setState(s) { state = s; stateT = 0; buttons = []; }
  function startCountdown() { G = newRound(false); parts = []; floaters = []; rings = []; cdLast = -1; setState('countdown'); }
  function toAttract() { demo = newRound(true); highlight = -1; setState('attract'); }

  function endRound() {
    const R = G;
    const shots = R.hits + R.misses + R.storms;
    result = {
      score: R.score, hits: R.hits, misses: R.misses, storms: R.storms, escaped: R.escaped, golds: R.golds,
      best: R.best, acc: shots ? R.hits / shots : 0, avg: R.hits ? R.react / R.hits : 0, rank: rankOf(R.score),
    };
    window.__cloudbreakLast = result;
    console.log('[Cloudbreak] round', JSON.stringify({ ...result, rank: result.rank.name }));
    R.targets = [];
    SFX.end();
    highlight = -1; entry = '';
    if (BOT !== null && AUTO) { setState('results'); return; }
    setState(qualifies(result.score) ? 'entry' : 'results');
  }
  function submitEntry() {
    const name = (entry || '???').toUpperCase().padEnd(3, '-');
    highlight = lbInsert(name, result.score);
    setState('results');
  }

  // ---------- input ----------
  function pointer(x, y) {
    audioOn();
    for (const b of buttons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { b.fn(); return; }
    }
    if (state === 'attract') startCountdown();
    else if (state === 'play') shoot(G, x, y);
    else if (state === 'results' && stateT > 1.5) toAttract();
  }
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); pointer(e.clientX, e.clientY); });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    const k = e.key;
    if (state === 'entry') {
      if (/^[a-z0-9]$/i.test(k) && entry.length < 3) { entry += k.toUpperCase(); SFX.key(); }
      else if (k === 'Backspace') { entry = entry.slice(0, -1); SFX.key(); }
      else if (k === 'Enter') submitEntry();
      e.preventDefault();
      return;
    }
    if (k === 'm' || k === 'M') MUTED = !MUTED;
    else if (k === 'f' || k === 'F') { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); }
    else if (k === ' ' || k === 'Enter') {
      audioOn();
      if (state === 'attract') startCountdown();
      else if (state === 'results' && stateT > 1.5) toAttract();
      e.preventDefault();
    }
  });

  // ---------- update ----------
  function update(dt) {
    clock += dt; stateT += dt;
    switch (state) {
      case 'attract':
        updateRound(demo, dt);
        if (demo.t > 90) demo = newRound(true);
        if (AUTO && BOT !== null && stateT > (Number(Q.get('attract')) || 0.5)) startCountdown();
        break;
      case 'countdown': {
        const k = Math.floor(stateT);
        if (stateT >= 3) { setState('play'); SFX.beep(true); }
        else if (k !== cdLast) { cdLast = k; SFX.beep(false); }
        break;
      }
      case 'play':
        updateRound(G, dt);
        if (inOverdrive(G) && !G.odOn) { G.odOn = true; flash = 0.3; flashCol = '255,170,60'; SFX.overdrive(); }
        { const sec = Math.ceil(ROUND - G.t); if (sec <= 5 && sec < G.lastBeep) { G.lastBeep = sec; SFX.beep(sec === 1); } }
        if (G.t >= ROUND) endRound();
        break;
      case 'entry':
        if (stateT > IDLE_ENTRY) submitEntry();
        break;
      case 'results':
        if (stateT > (AUTO && BOT !== null ? 4 : IDLE_RESULTS)) toAttract();
        break;
    }
    for (const c of clouds) {
      c.x += c.v * S * dt * (state === 'play' && inOverdrive(G) ? 3 : 1);
      if (c.x - 140 * c.s * S > W) { c.x = -140 * c.s * S; c.y = rand(H * 0.08, H * 0.98); }
    }
    for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.9; p.vy = p.vy * 0.9 + 300 * S * dt; }
    parts = parts.filter(p => p.t < p.life);
    for (const f of floaters) { f.t += dt; f.y -= 70 * S * dt; }
    floaters = floaters.filter(f => f.t < f.max);
    for (const r of rings) r.t += dt;
    rings = rings.filter(r => r.t < 0.35);
    shake = Math.max(0, shake - 60 * S * dt);
    flash = Math.max(0, flash - dt * 1.6);
  }

  // ---------- drawing ----------
  function drawSky() {
    const odK = state === 'play' && G ? clamp((G.t - (ROUND - OVERDRIVE)) / 1.5, 0, 1) : 0;
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#081331'); g.addColorStop(0.55, '#173a78'); g.addColorStop(1, '#3f7fc4');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (odK > 0) {
      g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, `rgba(60,10,80,${0.5 * odK})`); g.addColorStop(1, `rgba(255,120,50,${0.45 * odK})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    for (const s of stars) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(clock * 2 + s.p);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const c of clouds) {
      ctx.fillStyle = `rgba(235,245,255,${0.05 + c.layer * 0.05})`;
      ctx.beginPath();
      for (const p of c.puffs) { ctx.moveTo(c.x + p.dx * c.s * S + p.r * c.s * S, c.y + p.dy * c.s * S); ctx.arc(c.x + p.dx * c.s * S, c.y + p.dy * c.s * S, p.r * c.s * S, 0, 6.283); }
      ctx.fill();
    }
  }

  function drawOrb(o, r, rem, gold) {
    const glow = ctx.createRadialGradient(o.x, o.y, r * 0.4, o.x, o.y, r * 1.7);
    glow.addColorStop(0, gold ? 'rgba(255,200,80,0.45)' : 'rgba(120,220,255,0.4)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.7, 0, 6.283); ctx.fill();
    const body = ctx.createRadialGradient(o.x - r * 0.3, o.y - r * 0.35, r * 0.1, o.x, o.y, r);
    body.addColorStop(0, '#ffffff'); body.addColorStop(1, gold ? '#ffb92e' : '#5cc8ff');
    ctx.fillStyle = body; ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1.5, 2.5 * S);
    ctx.beginPath(); ctx.arc(o.x, o.y, r * 0.6, 0, 6.283); ctx.stroke();
    ctx.fillStyle = gold ? '#7a3d00' : '#0b2a55'; ctx.beginPath(); ctx.arc(o.x, o.y, r * 0.17, 0, 6.283); ctx.fill();
    const warn = rem < 0.3 && Math.sin(clock * 30) > 0;
    ctx.strokeStyle = warn ? '#ff6b8a' : gold ? '#ffe08a' : '#ffffff'; ctx.lineWidth = Math.max(2, 4 * S); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(o.x, o.y, r + 8 * S, -Math.PI / 2, -Math.PI / 2 + rem * Math.PI * 2); ctx.stroke();
  }

  function drawStorm(o, r, rem) {
    const pulse = 0.5 + 0.5 * Math.sin(clock * 10);
    ctx.fillStyle = `rgba(255,40,90,${0.12 + 0.12 * pulse})`;
    ctx.beginPath(); ctx.arc(o.x, o.y, r * 1.55, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#2b1446';
    ctx.beginPath();
    const puffs = [[0, 0, 0.78], [-0.5, 0.12, 0.55], [0.5, 0.1, 0.58], [-0.22, -0.35, 0.55], [0.28, -0.3, 0.5]];
    for (const [dx, dy, pr] of puffs) { ctx.moveTo(o.x + dx * r + pr * r, o.y + dy * r); ctx.arc(o.x + dx * r, o.y + dy * r, pr * r, 0, 6.283); }
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    const b = [[0.12, -0.62], [-0.3, 0.06], [-0.02, 0.06], [-0.16, 0.66], [0.32, -0.12], [0.04, -0.12], [0.22, -0.62]];
    b.forEach(([bx, by], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, o.x + bx * r, o.y + by * r));
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,70,110,${0.6 + 0.4 * pulse})`; ctx.lineWidth = Math.max(2, 4 * S);
    ctx.beginPath(); ctx.arc(o.x, o.y, r + 8 * S, -Math.PI / 2, -Math.PI / 2 + rem * Math.PI * 2); ctx.stroke();
  }

  function drawTargets(R) {
    for (const o of R.targets) {
      if (o.dead && o.how === 'hit') continue;
      const age = R.t - o.born;
      let sc = easeOutBack(clamp(age / 0.14, 0, 1)), alpha = 1;
      if (o.dead) { const k = clamp((clock - o.deadT) / 0.25, 0, 1); sc *= 1 - k * 0.6; alpha = 1 - k; }
      const rem = clamp(1 - age / o.life, 0, 1);
      ctx.globalAlpha = alpha * (R.demo ? 0.75 : 1);
      if (o.type === 'storm') drawStorm(o, o.r * sc, rem); else drawOrb(o, o.r * sc, rem, o.type === 'gold');
    }
    ctx.globalAlpha = 1;
  }

  function drawFx() {
    for (const r of rings) {
      const k = r.t / 0.35;
      ctx.strokeStyle = `rgba(${r.col},${1 - k})`; ctx.lineWidth = Math.max(1, 5 * S * (1 - k));
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (1 + k * 1.2), 0, 6.283); ctx.stroke();
    }
    for (const p of parts) {
      ctx.fillStyle = `rgba(${p.col},${1 - p.t / p.life})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
    }
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8;
    for (const f of floaters) {
      const k = f.t / f.max;
      const sc = k < 0.15 ? easeOutBack(k / 0.15) : 1;
      text(f.s, f.x, f.y, f.px * S * sc, `rgba(${f.col},${1 - Math.max(0, k - 0.6) / 0.4})`);
    }
    ctx.shadowBlur = 0;
  }

  function drawHUD() {
    const R = G, pad = 28 * S, od = inOverdrive(R);
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 10;
    text('SCORE', pad, pad + 6 * S, 16 * S, 'rgba(200,225,255,0.8)', 'left', 700);
    text(fmt(R.shown), pad, pad + 46 * S, 50 * S, '#fff', 'left', 900);

    const remain = Math.max(0, ROUND - R.t);
    const urgent = remain <= OVERDRIVE;
    text(String(Math.ceil(remain)), W / 2, pad + 30 * S, 58 * S, urgent ? '#ffb366' : '#fff', 'center', 900);
    const bw = Math.min(360 * S, W * 0.4), bx = W / 2 - bw / 2, by = pad + 70 * S;
    rrect(bx, by, bw, 8 * S, 4 * S); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
    rrect(bx, by, bw * (remain / ROUND), 8 * S, 4 * S); ctx.fillStyle = urgent ? '#ff9a4d' : '#8fe0ff'; ctx.fill();
    if (od) {
      const p = 0.75 + 0.25 * Math.sin(clock * 12);
      text('OVERDRIVE ×2', W / 2, by + 32 * S, 24 * S * p + 4 * S, '#ffcf70', 'center', 900);
    }

    const m = multOf(R.combo);
    text('COMBO', W - pad, pad + 6 * S, 16 * S, 'rgba(200,225,255,0.8)', 'right', 700);
    text(`${R.combo}`, W - pad - 92 * S, pad + 46 * S, 50 * S, '#fff', 'right', 900);
    text(`×${m}`, W - pad, pad + 46 * S, 34 * S, m >= 3 ? '#ffcf70' : '#8fe0ff', 'right', 900);
    // pips toward next multiplier
    if (m < 4) {
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i < R.combo % 5 ? '#8fe0ff' : 'rgba(255,255,255,0.2)';
        ctx.beginPath(); ctx.arc(W - pad - 8 * S - i * 18 * S, pad + 82 * S, 5 * S, 0, 6.283); ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
  }

  function drawTitle(y, px) {
    const g = ctx.createLinearGradient(0, y - px / 2, 0, y + px / 2);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#8fe0ff');
    ctx.shadowColor = 'rgba(80,180,255,0.6)'; ctx.shadowBlur = 30 * S;
    text('CLOUDBREAK', W / 2, y, px, g, 'center', 900);
    ctx.shadowBlur = 0;
  }

  function drawBoard(x, y, w, rows, title = 'TOP PILOTS') {
    text(title, x + w / 2, y, 22 * S, '#8fe0ff', 'center', 900);
    if (!LB.length) { text('No scores yet — be the first!', x + w / 2, y + 50 * S, 20 * S, 'rgba(255,255,255,0.75)', 'center', 600); return; }
    const lh = 34 * S;
    LB.slice(0, rows).forEach((e, i) => {
      const yy = y + 44 * S + i * lh;
      if (i === highlight) { rrect(x - 8 * S, yy - lh / 2 + 2 * S, w + 16 * S, lh - 4 * S, 8 * S); ctx.fillStyle = `rgba(255,207,112,${0.25 + 0.15 * Math.sin(clock * 6)})`; ctx.fill(); }
      const col = i === 0 ? '#ffcf70' : '#fff';
      text(`${i + 1}`, x, yy, 20 * S, 'rgba(200,225,255,0.7)', 'left', 800);
      text(e.n, x + 44 * S, yy, 22 * S, col, 'left', 900);
      text(fmt(e.s), x + w, yy, 22 * S, col, 'right', 800);
    });
  }

  function drawHowTo(cx, y) {
    const items = [
      ['orb', 'Tap the orbs', 'Faster + closer to center = more points'],
      ['gold', 'Gold orbs', 'Worth 3× — they vanish fast'],
      ['storm', 'Never hit storms', 'Costs points and kills your combo'],
      ['combo', 'Build combos', 'Every 5 in a row raises your multiplier'],
    ];
    const rowH = 64 * S, x0 = cx - 210 * S;
    items.forEach(([kind, h, sub], i) => {
      const yy = y + i * rowH;
      const o = { x: x0, y: yy };
      if (kind === 'orb') drawOrb(o, 20 * S, 1, false);
      else if (kind === 'gold') drawOrb(o, 18 * S, 1, true);
      else if (kind === 'storm') drawStorm(o, 20 * S, 1);
      else text('×4', x0, yy, 26 * S, '#ffcf70', 'center', 900);
      text(h, x0 + 44 * S, yy - 11 * S, 22 * S, '#fff', 'left', 800);
      text(sub, x0 + 44 * S, yy + 13 * S, 16 * S, 'rgba(210,230,255,0.8)', 'left', 500);
    });
  }

  function drawAttract() {
    const portrait = H > W * 1.15;
    drawTitle(H * 0.17, Math.min(120 * S, W * 0.13));
    text('45 seconds. Break the clouds. Dodge the storms.', W / 2, H * 0.17 + 72 * S, 22 * S, 'rgba(220,238,255,0.9)', 'center', 600);
    const pw = Math.min(520 * S, W * 0.9), ph = 300 * S, px = W / 2 - pw / 2, py = H * 0.17 + 110 * S;
    panel(px, py, pw, ph);
    const showBoard = LB.length > 0 && Math.floor(stateT / 7) % 2 === 1;
    if (showBoard) drawBoard(px + 40 * S, py + 30 * S, pw - 80 * S, 6);
    else drawHowTo(W / 2, py + 52 * S);
    const p = 0.6 + 0.4 * Math.sin(clock * 4);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10;
    text(portrait ? 'TAP TO PLAY' : 'TAP OR CLICK ANYWHERE TO PLAY', W / 2, Math.min(H - 70 * S, py + ph + 70 * S), 32 * S, `rgba(255,255,255,${p})`, 'center', 900);
    ctx.shadowBlur = 0;
    text(`M: sound ${MUTED ? 'off' : 'on'}  ·  F: fullscreen`, W / 2, H - 24 * S, 14 * S, 'rgba(200,225,255,0.5)', 'center', 600);
  }

  function drawCountdown() {
    const n = 3 - Math.floor(stateT);
    const k = stateT % 1;
    ctx.fillStyle = 'rgba(6,14,34,0.35)'; ctx.fillRect(0, 0, W, H);
    text('GET READY', W / 2, H / 2 - 120 * S, 28 * S, '#8fe0ff', 'center', 900);
    ctx.globalAlpha = 1 - k * 0.6;
    text(String(Math.max(1, n)), W / 2, H / 2, 180 * S * easeOutBack(clamp(k / 0.25, 0, 1)), '#fff', 'center', 900);
    ctx.globalAlpha = 1;
    text('Hit orbs  ·  Skip storms', W / 2, H / 2 + 130 * S, 22 * S, 'rgba(220,238,255,0.85)', 'center', 700);
  }

  function drawStats(cx, y, w) {
    const r = result;
    const stats = [
      [`${Math.round(r.acc * 100)}%`, 'ACCURACY'],
      [r.hits ? `${Math.round(r.avg * 1000)}ms` : '—', 'AVG REACTION'],
      [String(r.best), 'BEST COMBO'],
      [String(r.hits), 'ORBS HIT'],
    ];
    const cw = w / 4;
    stats.forEach(([v, l], i) => {
      const x = cx - w / 2 + cw * i + cw / 2;
      text(v, x, y, 30 * S, '#fff', 'center', 900);
      text(l, x, y + 28 * S, 13 * S, 'rgba(200,225,255,0.75)', 'center', 700);
    });
  }

  function drawResultHead(y) {
    const r = result;
    text('YOU REACHED', W / 2, y, 18 * S, 'rgba(200,225,255,0.8)', 'center', 800);
    ctx.shadowColor = 'rgba(255,207,112,0.5)'; ctx.shadowBlur = 24 * S;
    text(r.rank.name.toUpperCase(), W / 2, y + 44 * S, 54 * S, '#ffcf70', 'center', 900);
    ctx.shadowBlur = 0;
    text(fmt(r.score), W / 2, y + 108 * S, 70 * S, '#fff', 'center', 900);
    if (r.rank.next) text(`${fmt(r.rank.next[0] - r.score)} pts to ${r.rank.next[1]}`, W / 2, y + 152 * S, 18 * S, 'rgba(220,238,255,0.85)', 'center', 600);
    else text('Top tier. Legend.', W / 2, y + 152 * S, 18 * S, '#ffcf70', 'center', 700);
  }

  function drawResults() {
    ctx.fillStyle = 'rgba(6,14,34,0.55)'; ctx.fillRect(0, 0, W, H);
    const y0 = H * 0.09;
    drawResultHead(y0);
    const w = Math.min(560 * S, W * 0.92);
    drawStats(W / 2, y0 + 205 * S, w);
    const bw = Math.min(420 * S, W * 0.85), by = y0 + 270 * S;
    const rows = clamp(Math.floor((H - by - 110 * S) / (34 * S)), 3, LB_SIZE);
    const shownRows = clamp(LB.length, 1, rows);
    panel(W / 2 - bw / 2 - 24 * S, by - 4 * S, bw + 48 * S, 64 * S + shownRows * 34 * S);
    drawBoard(W / 2 - bw / 2, by + 24 * S, bw, rows);
    if (stateT > 1.5) {
      const p = 0.6 + 0.4 * Math.sin(clock * 4);
      text('TAP TO CONTINUE', W / 2, H - 56 * S, 26 * S, `rgba(255,255,255,${p})`, 'center', 900);
      text(`Next pilot up in ${Math.max(0, Math.ceil(IDLE_RESULTS - stateT))}s`, W / 2, H - 24 * S, 14 * S, 'rgba(200,225,255,0.55)', 'center', 600);
    }
  }

  function drawEntry() {
    ctx.fillStyle = 'rgba(6,14,34,0.6)'; ctx.fillRect(0, 0, W, H);
    const y0 = H * 0.07;
    drawResultHead(y0);
    const place = placeFor(result.score);
    text(`NEW HIGH SCORE — #${place} ON THE BOARD`, W / 2, y0 + 196 * S, 22 * S, '#8fe0ff', 'center', 900);
    text('Enter your initials', W / 2, y0 + 226 * S, 16 * S, 'rgba(220,238,255,0.8)', 'center', 600);
    // slots
    const sw = 64 * S, gap = 14 * S, sy = y0 + 250 * S;
    for (let i = 0; i < 3; i++) {
      const x = W / 2 - (sw * 3 + gap * 2) / 2 + i * (sw + gap);
      rrect(x, sy, sw, sw * 1.1, 10 * S);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill();
      ctx.strokeStyle = i === entry.length && Math.sin(clock * 8) > 0 ? '#ffcf70' : 'rgba(160,210,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
      text(entry[i] || '', x + sw / 2, sy + sw * 0.55, 40 * S, '#fff', 'center', 900);
    }
    // on-screen keyboard
    const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat(['⌫', 'OK']);
    const cols = 7, kw = Math.min(58 * S, (W * 0.94) / cols - 8 * S), kh = kw * 0.86, kg = 8 * S;
    const kx0 = W / 2 - (cols * kw + (cols - 1) * kg) / 2, ky0 = sy + sw * 1.1 + 24 * S;
    buttons = [];
    keys.forEach((k, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      const x = kx0 + c * (kw + kg), y = ky0 + r * (kh + kg);
      const ok = k === 'OK', del = k === '⌫';
      rrect(x, y, kw, kh, 8 * S);
      ctx.fillStyle = ok ? '#ffcf70' : del ? 'rgba(255,120,150,0.35)' : 'rgba(255,255,255,0.12)'; ctx.fill();
      text(k, x + kw / 2, y + kh / 2 + 1, (ok ? 20 : 24) * S, ok ? '#1a1030' : '#fff', 'center', 900);
      buttons.push({ x, y, w: kw, h: kh, fn: () => {
        SFX.key();
        if (ok) submitEntry();
        else if (del) entry = entry.slice(0, -1);
        else if (entry.length < 3) entry += k;
      } });
    });
  }

  function draw() {
    ctx.save();
    if (shake > 0.5) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    drawSky();
    const R = state === 'play' ? G : state === 'attract' ? demo : null;
    if (R) drawTargets(R);
    drawFx();
    ctx.restore();
    if (flash > 0) { ctx.fillStyle = `rgba(${flashCol},${flash * 0.45})`; ctx.fillRect(0, 0, W, H); }
    if (state === 'attract') drawAttract();
    else if (state === 'countdown') drawCountdown();
    else if (state === 'play') drawHUD();
    else if (state === 'entry') drawEntry();
    else if (state === 'results') drawResults();
    if (REC) drawCaption();
  }

  // ---------- demo recording: ?bot=0.8&auto&record=60[&upload=/upload] ----------
  // Records the canvas with on-screen captions; used to make the submission video.
  const REC = Number(Q.get('record')) || 0;
  const CAPTIONS = [
    [0, 5, 'Cloudbreak — a 45-second reflex game built for event booths'],
    [5, 8.5, 'One tap to start. No tutorial, no install.'],
    [8.5, 15, 'Tap orbs as they burst from the clouds — faster + closer to center = more points'],
    [15, 21, 'Every 5 hits in a row raises the multiplier, up to ×4'],
    [21, 27, 'Gold orbs pay 3×. Storms cost points and kill your combo.'],
    [27, 34, 'Orbs shrink and get faster as the round goes on'],
    [34, 43, 'Mouse or touch · runs offline in any browser · auto-resets for the next fan'],
    [43, 53, 'Final 10 seconds: OVERDRIVE — double points'],
    [53, 70, 'Rank tiers, stats and a local top-10 board keep the line coming back'],
  ];
  function drawCaption() {
    const c = CAPTIONS.find(([a, b]) => clock >= a && clock < b);
    if (!c) return;
    ctx.font = font(22 * S, 800);
    const w = Math.min(W * 0.94, ctx.measureText(c[2]).width + 48 * S), h = 50 * S, y = H - h - 18 * S;
    panel(W / 2 - w / 2, y, w, h, 0.78);
    text(c[2], W / 2, y + h / 2 + 1, 22 * S, '#fff', 'center', 800);
  }
  if (REC && cv.captureStream && window.MediaRecorder) {
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(cv.captureStream(60), { mimeType: mime, videoBitsPerSecond: 12e6 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const up = Q.get('upload');
      if (up) { await fetch(up, { method: 'POST', body: blob }); console.log('[Cloudbreak] uploaded', blob.size); document.title = 'UPLOADED'; }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cloudbreak-demo.webm'; a.click(); }
    };
    rec.start(1000);
    const stopAt = () => { if (clock >= REC) rec.stop(); else setTimeout(stopAt, 100); };
    stopAt();
  }

  // ---------- loop ----------
  let last = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
    last = ts;
    for (let i = 0; i < SPEED; i++) update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // test hook
  window.__cloudbreak = {
    get state() { return state; },
    get round() { return G; },
    get leaderboard() { return LB.slice(); },
    start: startCountdown,
  };
})();
