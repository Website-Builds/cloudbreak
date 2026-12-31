/*
 * Cloudbreak — a 45-second sky reflex game built for event booths.
 *
 * SOLO: tap orbs as they burst out of the clouds. Faster and closer to the
 * center = more points. Gold orbs pay triple. Never touch a storm.
 * Climb 7 rank tiers and the local top-10 board.
 *
 * DUEL: two fans, one touchscreen, split arenas. Every 5-hit combo fires a
 * storm onto your rival's side; every gold orb fogs their screen.
 *
 * Single file, no dependencies, no network. Mouse or (multi-)touch.
 *
 * URL options:
 *   ?mute         start muted (M toggles in game)
 *   ?reset        clear the local leaderboard
 *   ?bot=0..1     bots play rounds (skill 0..1) — for demos/testing
 *   ?auto         start a round immediately (with ?bot: loop forever)
 *   ?mode=duel    with ?auto: auto-start duels instead of solo rounds
 *   ?attract=N    with ?auto: seconds to stay on the title screen first
 *   ?speed=N      run the simulation N× faster (testing)
 *   ?round=N      round length in seconds (default 45)
 *   ?record=N&upload=URL   record N seconds of canvas with captions
 */
'use strict';
(() => {
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  const Q = new URLSearchParams(location.search);

  // ---------- config ----------
  const ROUND = Math.max(10, Number(Q.get('round')) || 45);
  const OVERDRIVE = 10;            // last N seconds pay double
  const FOG_T = 1.7;               // seconds a gold orb fogs the rival
  const LB_SIZE = 10;
  const LB_KEY = 'cloudbreak.lb.v1';
  const IDLE_RESULTS = 20;         // solo results return to attract after N s
  const IDLE_ENTRY = 35;           // initials auto-submit after N s
  const IDLE_DUEL = 25;            // duel results return to attract after N s
  const BOT = Q.has('bot') ? clamp(Number(Q.get('bot') || 1), 0, 1) : null;
  const AUTO = Q.has('auto');
  const AUTO_MODE = Q.get('mode') === 'duel' ? 'duel' : 'solo';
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
  const P_COL = ['92,200,255', '255,128,150'];
  const P_NAME = ['PLAYER 1', 'PLAYER 2'];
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
  const pulse = (f) => 0.6 + 0.4 * Math.sin(clock * f);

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
  function button(x, y, w, h, label, primary, fn, sub) {
    rrect(x, y, w, h, 14 * S);
    ctx.fillStyle = primary ? '#ffcf70' : 'rgba(255,255,255,0.1)'; ctx.fill();
    ctx.strokeStyle = primary ? '#ffe3a6' : 'rgba(160,210,255,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    text(label, x + w / 2, y + h / 2 - (sub ? 8 * S : 0) + 1, 24 * S, primary ? '#1a1030' : '#fff', 'center', 900);
    if (sub) text(sub, x + w / 2, y + h / 2 + 16 * S, 13 * S, primary ? 'rgba(26,16,48,0.75)' : 'rgba(210,230,255,0.8)', 'center', 700);
    buttons.push({ x, y, w, h, fn });
  }
  // draw in an arena's local frame (rotated 180° for the far player in portrait duels)
  function inArea(A, fn) {
    ctx.save(); ctx.translate(A.x, A.y);
    if (A.flip) { ctx.translate(A.w, A.h); ctx.rotate(Math.PI); }
    fn(A.w, A.h);
    ctx.restore();
  }

  // ---------- canvas + layout ----------
  let W = 0, H = 0, DPR = 1, S = 1;
  let clouds = [], stars = [];
  let mode = 'solo', areas = [];
  function layout() {
    if (mode !== 'duel') areas = [{ x: 0, y: 0, w: W, h: H, flip: false }];
    else if (W >= H) areas = [{ x: 0, y: 0, w: W / 2, h: H, flip: false }, { x: W / 2, y: 0, w: W / 2, h: H, flip: false }];
    else areas = [{ x: 0, y: H / 2, w: W, h: H / 2, flip: false }, { x: 0, y: 0, w: W, h: H / 2, flip: true }];
  }
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S = Math.min(W / 600, H / 800);
    layout();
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
    send: () => { tone(300, 0.18, 'sawtooth', 0.08, 900); },
    fog: () => { tone(500, 0.4, 'sine', 0.08, 120); },
    miss: () => tone(230, 0.08, 'sine', 0.07, 160),
    beep: (hi) => tone(hi ? 880 : 440, 0.12, 'square', 0.07),
    overdrive: () => [0, 7, 12, 19].forEach((s, i) => tone(330 * 2 ** (s / 12), 0.16, 'sawtooth', 0.07, null, i * 0.06)),
    end: () => [0, 4, 7, 12].forEach((s, i) => tone(392 * 2 ** (s / 12), 0.55, 'triangle', 0.11, null, i * 0.09)),
    key: () => tone(760, 0.04, 'square', 0.05),
  };

  // ---------- leaderboard (solo only, local to the booth machine) ----------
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
  function newRound(demo, side = 0) {
    return { demo, side, opp: null, t: 0, score: 0, shown: 0, combo: 0, best: 0, hits: 0, misses: 0, storms: 0,
      escaped: 0, golds: 0, sent: 0, react: 0, spawnAcc: 0.6, targets: [], odOn: false, lastBeep: 99, fog: 0, botNext: 0 };
  }
  const areaOf = (R) => areas[R.side] || areas[0];
  const progress = (R) => clamp(R.t / ROUND, 0, 1);
  const inOverdrive = (R) => !R.demo && R.t >= ROUND - OVERDRIVE;
  const multOf = (c) => 1 + Math.min(6, Math.floor(c / 5)) * 0.5;   // 1x .. 4x
  function rankOf(sc) { let r = RANKS[0], next = null; for (const k of RANKS) { if (sc >= k[0]) r = k; else { next = k; break; } } return { name: r[1], next }; }

  function spawn(R, force) {
    const A = areaOf(R);
    const p = R.demo ? 0.3 : progress(R);
    let type = force || 'orb';
    if (!force) {
      const roll = Math.random();
      if (roll < 0.07) type = 'gold';
      else if (p > 0.1 && roll < 0.21) type = 'storm';
    }
    const r = lerp(50, 32, p) * S * (type === 'gold' ? 0.85 : 1);
    const life = force ? 1.9 : lerp(1.75, 1.05, p) * (type === 'gold' ? 0.75 : type === 'storm' ? 1.35 : 1) * (inOverdrive(R) ? 0.9 : 1);
    const hud = 120 * S, m = r + 18 * S;
    const x0 = A.x + m, x1 = A.x + A.w - m;
    const y0 = A.y + m + (A.flip ? 0 : hud), y1 = A.y + A.h - m - (A.flip ? hud : 0);
    if (x1 <= x0 || y1 <= y0) return null;
    let x = 0, y = 0, ok = false;
    for (let i = 0; i < 16 && !ok; i++) {
      x = rand(x0, x1); y = rand(y0, y1);
      ok = R.targets.every(o => o.dead || Math.hypot(o.x - x, o.y - y) > o.r + r + 14 * S);
    }
    if (!ok) return null;
    const o = { id: ++uid, x, y, r, type, born: R.t, life, dead: false, how: '', deadT: 0, sent: !!force };
    R.targets.push(o);
    return o;
  }

  function updateRound(R, dt) {
    R.t += dt;
    R.fog = Math.max(0, R.fog - dt);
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
        if (R.combo >= 5) floater(o.x, o.y, 'COMBO LOST', '255,150,170', 26, areaOf(R).flip);
        R.combo = 0;
      }
    }
    if (R.demo || BOT !== null) bot(R);
    R.targets = R.targets.filter(o => !o.dead || (o.how === 'expire' && clock - o.deadT < 0.25));
    R.shown += (R.score - R.shown) * Math.min(1, dt * 12);
  }

  // Plays like one human with one cursor: notices a target, moves, clicks, repeats.
  function bot(R) {
    const skill = R.demo ? 1 : BOT * (R.side ? 0.92 : 1);
    if (R.t < R.botNext) return;
    const seen = R.targets.filter(o => !o.dead && R.t - o.born > lerp(0.3, 0.18, skill) + (R.fog > 0.3 ? 0.25 : 0));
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
    const F = areaOf(R).flip, up = F ? -1 : 1;
    if (!R.demo && BOT !== null) ring(x, y, 8 * S, '255,255,255');   // show the bot's taps on video
    let hit = null;
    for (let i = R.targets.length - 1; i >= 0; i--) {
      const o = R.targets[i];
      if (!o.dead && Math.hypot(o.x - x, o.y - y) <= o.r * 1.12) { hit = o; break; }
    }
    if (!hit) {
      if (R.demo) return;
      R.misses++;
      if (R.combo >= 5) floater(x, y, 'COMBO LOST', '255,150,170', 26, F);
      R.combo = 0; SFX.miss(); burst(x, y, '200,220,255', 6, 0.6);
      return;
    }
    hit.dead = true; hit.how = 'hit'; hit.deadT = clock;

    if (hit.type === 'storm') {
      if (R.demo) return;
      R.storms++; R.combo = 0;
      const pen = Math.min(R.score, 400);
      R.score -= pen;
      shake = 16 * S; flash = mode === 'duel' ? 0 : 0.4; flashCol = '255,40,80';
      SFX.storm(); burst(hit.x, hit.y, '170,90,255', 26, 1.4);
      floater(hit.x, hit.y, pen ? `STORM −${fmt(pen)}` : 'STORM!', '255,90,120', 34, F);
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
    floater(hit.x, hit.y - up * hit.r * 0.2, `+${fmt(pts)}`, col, hit.type === 'gold' ? 40 : 30, F);
    if (prec > 0.82) floater(hit.x, hit.y + up * hit.r * 0.9, 'BULLSEYE', '255,255,255', 20, F);
    const A = areaOf(R), cx = A.x + A.w / 2, cy = (k) => (F ? A.y + A.h * (1 - k) : A.y + A.h * k);
    if (R.combo % 5 === 0 && R.combo <= 30) floater(cx, cy(0.3), `×${multOf(R.combo)} MULTIPLIER`, '255,220,120', 30, F);
    if (hit.type === 'gold') { SFX.gold(); if (mode !== 'duel') { flash = 0.2; flashCol = '255,210,90'; } } else SFX.hit(R.combo);

    // duel attacks
    const O = R.opp;
    if (O) {
      const OA = areaOf(O);
      if (R.combo % 5 === 0) {
        const s = spawn(O, 'storm');
        if (s) {
          R.sent++; SFX.send();
          floater(cx, cy(0.38), 'STORM SENT ⚡', P_COL[R.side], 24, F);
          floater(s.x, s.y + (OA.flip ? 1 : -1) * s.r * 1.6, 'INCOMING', '255,90,120', 20, OA.flip);
        }
      }
      if (hit.type === 'gold') {
        O.fog = FOG_T; R.sent++; SFX.fog();
        floater(cx, cy(0.46), 'FOG SENT ☁', P_COL[R.side], 24, F);
      }
    }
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
  function floater(x, y, s, col, px, flip = false) { floaters.push({ x, y, s, col, px, t: 0, max: 0.9, flip }); }

  // ---------- state machine ----------
  let state = 'attract', stateT = 0, clock = 0;
  let demo = newRound(true), rounds = [], result = null, duel = null, entry = '', highlight = -1, cdLast = -1;
  let buttons = [];

  function setState(s) { state = s; stateT = 0; buttons = []; }
  function startCountdown(m = 'solo') {
    audioOn();
    mode = m; layout();
    rounds = m === 'duel' ? [newRound(false, 0), newRound(false, 1)] : [newRound(false, 0)];
    if (m === 'duel') { rounds[0].opp = rounds[1]; rounds[1].opp = rounds[0]; }
    parts = []; floaters = []; rings = []; cdLast = -1;
    setState('countdown');
  }
  function toAttract() { mode = 'solo'; layout(); demo = newRound(true); rounds = []; highlight = -1; setState('attract'); }

  function stats(R) {
    const shots = R.hits + R.misses + R.storms;
    return { score: R.score, hits: R.hits, misses: R.misses, storms: R.storms, escaped: R.escaped, golds: R.golds, sent: R.sent,
      best: R.best, acc: shots ? R.hits / shots : 0, avg: R.hits ? R.react / R.hits : 0, rank: rankOf(R.score) };
  }
  function endRound() {
    SFX.end();
    for (const R of rounds) R.targets = [];
    if (mode === 'duel') {
      duel = rounds.map(stats);
      console.log('[Cloudbreak] duel', JSON.stringify(duel.map(d => ({ score: d.score, sent: d.sent, acc: d.acc }))));
      setState('duelResults');
      return;
    }
    result = stats(rounds[0]);
    window.__cloudbreakLast = result;
    console.log('[Cloudbreak] round', JSON.stringify({ ...result, rank: result.rank.name }));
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
    if (state === 'attract') startCountdown('solo');
    else if (state === 'play') {
      const R = rounds.find(r => { const A = areaOf(r); return x >= A.x && x < A.x + A.w && y >= A.y && y < A.y + A.h; });
      if (R) shoot(R, x, y);
    } else if (state === 'results' && stateT > 1.5) toAttract();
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
    else if (state === 'attract' && (k === '1' || k === ' ' || k === 'Enter')) { startCountdown('solo'); e.preventDefault(); }
    else if (state === 'attract' && k === '2') startCountdown('duel');
    else if (state === 'results' && stateT > 1.5 && (k === ' ' || k === 'Enter')) { toAttract(); e.preventDefault(); }
    else if (state === 'duelResults' && stateT > 1.5 && (k === ' ' || k === 'Enter')) { startCountdown('duel'); e.preventDefault(); }
    else if (state === 'duelResults' && k === 'Escape') toAttract();
  });

  // ---------- update ----------
  function update(dt) {
    clock += dt; stateT += dt;
    const R0 = rounds[0];
    switch (state) {
      case 'attract':
        updateRound(demo, dt);
        if (demo.t > 90) demo = newRound(true);
        if (AUTO && BOT !== null && stateT > (Number(Q.get('attract')) || 0.5)) startCountdown(AUTO_MODE);
        break;
      case 'countdown': {
        const k = Math.floor(stateT);
        if (stateT >= 3) { setState('play'); SFX.beep(true); }
        else if (k !== cdLast) { cdLast = k; SFX.beep(false); }
        break;
      }
      case 'play':
        for (const R of rounds) updateRound(R, dt);
        if (inOverdrive(R0) && !R0.odOn) { R0.odOn = true; flash = 0.3; flashCol = '255,170,60'; SFX.overdrive(); }
        { const sec = Math.ceil(ROUND - R0.t); if (sec <= 5 && sec < R0.lastBeep) { R0.lastBeep = sec; SFX.beep(sec === 1); } }
        if (R0.t >= ROUND) endRound();
        break;
      case 'entry':
        if (stateT > IDLE_ENTRY) submitEntry();
        break;
      case 'results':
        if (stateT > (AUTO && BOT !== null ? 4 : IDLE_RESULTS)) toAttract();
        break;
      case 'duelResults':
        if (stateT > (AUTO && BOT !== null ? 5 : IDLE_DUEL)) toAttract();
        break;
    }
    const odNow = state === 'play' && R0 && inOverdrive(R0);
    for (const c of clouds) {
      c.x += c.v * S * dt * (odNow ? 3 : 1);
      if (c.x - 140 * c.s * S > W) { c.x = -140 * c.s * S; c.y = rand(H * 0.08, H * 0.98); }
    }
    for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.9; p.vy = p.vy * 0.9 + 300 * S * dt; }
    parts = parts.filter(p => p.t < p.life);
    for (const f of floaters) { f.t += dt; f.y += (f.flip ? 1 : -1) * 70 * S * dt; }
    floaters = floaters.filter(f => f.t < f.max);
    for (const r of rings) r.t += dt;
    rings = rings.filter(r => r.t < 0.35);
    shake = Math.max(0, shake - 60 * S * dt);
    flash = Math.max(0, flash - dt * 1.6);
  }

  // ---------- drawing ----------
  function drawSky() {
    const R0 = rounds[0];
    const odK = state === 'play' && R0 ? clamp((R0.t - (ROUND - OVERDRIVE)) / 1.5, 0, 1) : 0;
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
    const p = 0.5 + 0.5 * Math.sin(clock * 10);
    ctx.fillStyle = `rgba(255,40,90,${0.12 + 0.12 * p + (o.sent ? 0.12 : 0)})`;
    ctx.beginPath(); ctx.arc(o.x, o.y, r * (o.sent ? 1.8 : 1.55), 0, 6.283); ctx.fill();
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
    ctx.strokeStyle = `rgba(255,70,110,${0.6 + 0.4 * p})`; ctx.lineWidth = Math.max(2, 4 * S);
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

  function drawFog(R) {
    if (R.fog <= 0) return;
    const A = areaOf(R);
    const a = Math.min(clamp((FOG_T - R.fog) / 0.25, 0, 1), clamp(R.fog / 0.5, 0, 1)) * 0.93;
    ctx.save();
    const hud = 120 * S;   // keep the HUD readable
    ctx.beginPath(); ctx.rect(A.x, A.y + (A.flip ? 0 : hud), A.w, A.h - hud); ctx.clip();
    ctx.fillStyle = `rgba(222,230,244,${a})`;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const cx = A.x + A.w * ((i * 0.27 + clock * 0.06) % 1.2 - 0.1);
      const cy = A.y + A.h * (0.12 + 0.76 * ((i * 0.37) % 1));
      const r = Math.max(A.w, A.h) * 0.17;
      ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, 6.283);
    }
    ctx.fill();
    ctx.restore();
    inArea(A, (w, h) => text('FOGGED!', w / 2, h / 2, 40 * S, `rgba(60,80,120,${a})`, 'center', 900));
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
      const col = `rgba(${f.col},${1 - Math.max(0, k - 0.6) / 0.4})`;
      if (f.flip) { ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(Math.PI); text(f.s, 0, 0, f.px * S * sc, col); ctx.restore(); }
      else text(f.s, f.x, f.y, f.px * S * sc, col);
    }
    ctx.shadowBlur = 0;
  }

  function drawDivider() {
    const hor = W < H;
    const g = hor ? ctx.createLinearGradient(0, H / 2 - 6 * S, 0, H / 2 + 6 * S) : ctx.createLinearGradient(W / 2 - 6 * S, 0, W / 2 + 6 * S, 0);
    // left/bottom = player 1, right/top = player 2
    g.addColorStop(0, `rgba(${hor ? P_COL[1] : P_COL[0]},0.9)`); g.addColorStop(1, `rgba(${hor ? P_COL[0] : P_COL[1]},0.9)`);
    ctx.fillStyle = g;
    if (hor) ctx.fillRect(0, H / 2 - 3 * S, W, 6 * S); else ctx.fillRect(W / 2 - 3 * S, 0, 6 * S, H);
  }

  function drawHUD(R) {
    const A = areaOf(R), duelMode = mode === 'duel';
    inArea(A, (w) => {
      const pad = 28 * S, od = inOverdrive(R);
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 10;
      text(duelMode ? P_NAME[R.side] : 'SCORE', pad, pad + 6 * S, 16 * S, duelMode ? `rgb(${P_COL[R.side]})` : 'rgba(200,225,255,0.8)', 'left', 800);
      text(fmt(R.shown), pad, pad + 46 * S, 50 * S, '#fff', 'left', 900);
      if (duelMode && R.opp) {
        const lead = R.score - R.opp.score;
        if (lead !== 0) text(lead > 0 ? `▲ ${fmt(lead)} AHEAD` : `▼ ${fmt(-lead)} BEHIND`, pad, pad + 84 * S, 15 * S, lead > 0 ? '#9dffb0' : '#ff9aae', 'left', 800);
      }

      const remain = Math.max(0, ROUND - R.t);
      const urgent = remain <= OVERDRIVE;
      text(String(Math.ceil(remain)), w / 2, pad + 30 * S, 58 * S, urgent ? '#ffb366' : '#fff', 'center', 900);
      const bw = Math.min(360 * S, w * 0.34), bx = w / 2 - bw / 2, by = pad + 70 * S;
      rrect(bx, by, bw, 8 * S, 4 * S); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
      rrect(bx, by, bw * (remain / ROUND), 8 * S, 4 * S); ctx.fillStyle = urgent ? '#ff9a4d' : '#8fe0ff'; ctx.fill();
      if (od) text('OVERDRIVE ×2', w / 2, by + 32 * S, 24 * S * (0.75 + 0.25 * Math.sin(clock * 12)) + 4 * S, '#ffcf70', 'center', 900);

      const m = multOf(R.combo);
      text('COMBO', w - pad, pad + 6 * S, 16 * S, 'rgba(200,225,255,0.8)', 'right', 700);
      text(`${R.combo}`, w - pad - 92 * S, pad + 46 * S, 50 * S, '#fff', 'right', 900);
      text(`×${m}`, w - pad, pad + 46 * S, 34 * S, m >= 3 ? '#ffcf70' : '#8fe0ff', 'right', 900);
      if (m < 4) {
        for (let i = 0; i < 5; i++) {
          ctx.fillStyle = i < R.combo % 5 ? '#8fe0ff' : 'rgba(255,255,255,0.2)';
          ctx.beginPath(); ctx.arc(w - pad - 8 * S - i * 18 * S, pad + 82 * S, 5 * S, 0, 6.283); ctx.fill();
        }
      }
      if (duelMode) text(R.combo % 5 === 4 ? 'NEXT HIT SENDS A STORM' : '', w - pad, pad + 104 * S, 13 * S, `rgb(${P_COL[R.side]})`, 'right', 800);
      ctx.shadowBlur = 0;
    });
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
      ['duel', 'Duel a friend', 'Combos fire storms at them, gold fogs them'],
    ];
    const rowH = 64 * S, x0 = cx - 210 * S;
    items.forEach(([kind, h, sub], i) => {
      const yy = y + i * rowH;
      const o = { x: x0, y: yy };
      if (kind === 'orb') drawOrb(o, 20 * S, 1, false);
      else if (kind === 'gold') drawOrb(o, 18 * S, 1, true);
      else if (kind === 'storm') drawStorm(o, 20 * S, 1);
      else text('VS', x0, yy, 24 * S, '#ff8096', 'center', 900);
      text(h, x0 + 44 * S, yy - 11 * S, 22 * S, '#fff', 'left', 800);
      text(sub, x0 + 44 * S, yy + 13 * S, 16 * S, 'rgba(210,230,255,0.8)', 'left', 500);
    });
  }

  function drawAttract() {
    drawTitle(H * 0.15, Math.min(120 * S, W * 0.13));
    text('45 seconds. Break the clouds. Dodge the storms.', W / 2, H * 0.15 + 68 * S, 22 * S, 'rgba(220,238,255,0.9)', 'center', 600);
    const pw = Math.min(520 * S, W * 0.9), ph = 290 * S, px = W / 2 - pw / 2, py = H * 0.15 + 100 * S;
    panel(px, py, pw, ph);
    const showBoard = LB.length > 0 && Math.floor(stateT / 7) % 2 === 1;
    if (showBoard) drawBoard(px + 40 * S, py + 30 * S, pw - 80 * S, 6);
    else drawHowTo(W / 2, py + 50 * S);
    const bw = Math.min(250 * S, W * 0.43), bh = 74 * S, gap = 18 * S, by = py + ph + 24 * S;
    const p = 1 + 0.03 * Math.sin(clock * 4);
    button(W / 2 - bw - gap / 2, by, bw, bh * p, '1 PLAYER', true, () => startCountdown('solo'), 'beat the board');
    button(W / 2 + gap / 2, by, bw, bh * p, '2 PLAYER DUEL', false, () => startCountdown('duel'), 'same screen · touch');
    text('or tap anywhere to play solo', W / 2, by + bh + 26 * S, 15 * S, 'rgba(220,238,255,0.6)', 'center', 600);
    text(`M: sound ${MUTED ? 'off' : 'on'}  ·  F: fullscreen  ·  1 / 2: mode`, W / 2, H - 20 * S, 13 * S, 'rgba(200,225,255,0.45)', 'center', 600);
  }

  function drawCountdown() {
    const n = 3 - Math.floor(stateT);
    const k = stateT % 1;
    ctx.fillStyle = 'rgba(6,14,34,0.35)'; ctx.fillRect(0, 0, W, H);
    areas.forEach((A, i) => inArea(A, (w, h) => {
      const duelMode = mode === 'duel';
      text(duelMode ? P_NAME[i] : 'GET READY', w / 2, h / 2 - 120 * S, 28 * S, duelMode ? `rgb(${P_COL[i]})` : '#8fe0ff', 'center', 900);
      ctx.globalAlpha = 1 - k * 0.6;
      text(String(Math.max(1, n)), w / 2, h / 2, 160 * S * easeOutBack(clamp(k / 0.25, 0, 1)), '#fff', 'center', 900);
      ctx.globalAlpha = 1;
      text(duelMode ? 'Combos attack · Gold fogs' : 'Hit orbs  ·  Skip storms', w / 2, h / 2 + 120 * S, 22 * S, 'rgba(220,238,255,0.85)', 'center', 700);
    }));
  }

  function drawStats(cx, y, w, r) {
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
    drawStats(W / 2, y0 + 205 * S, w, result);
    const bw = Math.min(420 * S, W * 0.85), by = y0 + 270 * S;
    const rows = clamp(Math.floor((H - by - 110 * S) / (34 * S)), 3, LB_SIZE);
    const shownRows = clamp(LB.length, 1, rows);
    panel(W / 2 - bw / 2 - 24 * S, by - 4 * S, bw + 48 * S, 64 * S + shownRows * 34 * S);
    drawBoard(W / 2 - bw / 2, by + 24 * S, bw, rows);
    if (stateT > 1.5) {
      text('TAP TO CONTINUE', W / 2, H - 56 * S, 26 * S, `rgba(255,255,255,${pulse(4)})`, 'center', 900);
      text(`Next pilot up in ${Math.max(0, Math.ceil(IDLE_RESULTS - stateT))}s`, W / 2, H - 24 * S, 14 * S, 'rgba(200,225,255,0.55)', 'center', 600);
    }
  }

  function drawDuelResults() {
    ctx.fillStyle = 'rgba(6,14,34,0.6)'; ctx.fillRect(0, 0, W, H);
    drawDivider();
    const portrait = W < H;
    const tie = duel[0].score === duel[1].score;
    areas.forEach((A, i) => inArea(A, (w, h) => {
      const d = duel[i], won = !tie && d.score > duel[1 - i].score;
      const y0 = portrait ? 70 * S : h * 0.2;
      text(P_NAME[i], w / 2, y0, 22 * S, `rgb(${P_COL[i]})`, 'center', 900);
      ctx.shadowColor = won ? 'rgba(255,207,112,0.6)' : 'transparent'; ctx.shadowBlur = 24 * S;
      text(tie ? 'DRAW' : won ? 'WINNER' : 'DEFEATED', w / 2, y0 + 52 * S, (won ? 56 : 40) * S, won ? '#ffcf70' : tie ? '#fff' : 'rgba(255,255,255,0.55)', 'center', 900);
      ctx.shadowBlur = 0;
      text(fmt(d.score), w / 2, y0 + 118 * S, 60 * S, '#fff', 'center', 900);
      const cols = [[`${Math.round(d.acc * 100)}%`, 'ACCURACY'], [String(d.best), 'BEST COMBO'], [String(d.sent), 'ATTACKS SENT']];
      const cw = Math.min(150 * S, w / 3.4);
      cols.forEach(([v, l], j) => {
        const x = w / 2 + (j - 1) * cw;
        text(v, x, y0 + 182 * S, 28 * S, '#fff', 'center', 900);
        text(l, x, y0 + 208 * S, 12 * S, 'rgba(200,225,255,0.75)', 'center', 700);
      });
    }));
    if (stateT > 1.5) {
      const bw = Math.min(200 * S, W * 0.4), bh = 60 * S, gap = 16 * S;
      const by = portrait ? H / 2 - bh / 2 : H - bh - (REC ? 100 : 50) * S;
      button(W / 2 - bw - gap / 2, by, bw, bh, 'REMATCH', true, () => startCountdown('duel'));
      button(W / 2 + gap / 2, by, bw, bh, 'MENU', false, toAttract);
    }
  }

  function drawEntry() {
    ctx.fillStyle = 'rgba(6,14,34,0.6)'; ctx.fillRect(0, 0, W, H);
    const y0 = H * 0.07;
    drawResultHead(y0);
    const place = placeFor(result.score);
    text(`NEW HIGH SCORE — #${place} ON THE BOARD`, W / 2, y0 + 196 * S, 22 * S, '#8fe0ff', 'center', 900);
    text('Enter your initials', W / 2, y0 + 226 * S, 16 * S, 'rgba(220,238,255,0.8)', 'center', 600);
    const sw = 64 * S, gap = 14 * S, sy = y0 + 250 * S;
    for (let i = 0; i < 3; i++) {
      const x = W / 2 - (sw * 3 + gap * 2) / 2 + i * (sw + gap);
      rrect(x, sy, sw, sw * 1.1, 10 * S);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill();
      ctx.strokeStyle = i === entry.length && Math.sin(clock * 8) > 0 ? '#ffcf70' : 'rgba(160,210,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
      text(entry[i] || '', x + sw / 2, sy + sw * 0.55, 40 * S, '#fff', 'center', 900);
    }
    const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat(['⌫', 'OK']);
    const cols = 7, kw = Math.min(58 * S, (W * 0.94) / cols - 8 * S), kh = kw * 0.86, kg = 8 * S;
    const kx0 = W / 2 - (cols * kw + (cols - 1) * kg) / 2, ky0 = sy + sw * 1.1 + 24 * S;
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

  // ---------- demo recording: ?bot=0.8&auto&record=60[&upload=/upload] ----------
  const REC = Number(Q.get('record')) || 0;
  const CAPTIONS = AUTO_MODE === 'duel' ? [
    [0, 5, 'Cloudbreak — a 45-second booth game for one player or two'],
    [5, 8.5, 'DUEL: two fans, one touchscreen, split arenas'],
    [8.5, 15, 'Tap orbs on your side — faster + closer to center = more points'],
    [15, 22, 'Every 5-hit combo fires a storm onto your rival\'s side'],
    [22, 29, 'Hit a gold orb to fog their whole screen'],
    [29, 36, 'Live lead tracker — the crowd watches the score swing'],
    [36, 43, 'Mouse or multi-touch · runs offline · no install'],
    [43, 53, 'Final 10 seconds: OVERDRIVE — double points'],
    [53, 70, 'Winner gets the crown. Rematch is one tap. Solo mode has a top-10 board.'],
  ] : [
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
    panel(W / 2 - w / 2, y, w, h, 0.82);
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

  function draw() {
    buttons = [];
    ctx.save();
    if (shake > 0.5) ctx.translate(rand(-shake, shake), rand(-shake, shake));
    drawSky();
    if (state === 'play') { rounds.forEach(drawTargets); rounds.forEach(drawFog); }
    else if (state === 'attract') drawTargets(demo);
    drawFx();
    ctx.restore();
    if (flash > 0) { ctx.fillStyle = `rgba(${flashCol},${flash * 0.45})`; ctx.fillRect(0, 0, W, H); }
    if (mode === 'duel' && (state === 'play' || state === 'countdown')) drawDivider();
    if (state === 'attract') drawAttract();
    else if (state === 'countdown') drawCountdown();
    else if (state === 'play') rounds.forEach(drawHUD);
    else if (state === 'entry') drawEntry();
    else if (state === 'results') drawResults();
    else if (state === 'duelResults') drawDuelResults();
    if (REC) drawCaption();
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
    get mode() { return mode; },
    get rounds() { return rounds; },
    get round() { return rounds[0] || null; },
    get leaderboard() { return LB.slice(); },
    get duel() { return duel; },
    start: startCountdown,
  };
})();
