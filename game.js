// ================================================================
//  PYRAMID SOLITAIRE — PewPlay
//  @bg #17463a
//  @accent #f0b429
//  @files art.js cards.js
//  Piramide di 28 carte: togli coppie che fanno 13 (il Re da solo).
//  Tre livelli di difficoltà (giri del mazzo), suggerimenti, annulla.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, easeInOut } = PP;
  const A = PP.art, C = window.Cards;

  const GAME_ID = 'pyramid-solitaire';
  const LEVELS = [
    { label: 'Relaxed', desc: 'Unlimited passes through the deck', passes: Infinity },
    { label: 'Classic', desc: 'Three passes through the deck', passes: 3 },
    { label: 'Hard', desc: 'One pass, no second chances', passes: 1 },
  ];
  const FELT = '#1d5a45';

  let level = 1;
  let pyr, stock, waste, passes, score, time, won, over, history, sel, hint, flying, gameNo;
  let geo = {};
  let btns = {};

  // ── PARTITA ─────────────────────────────────────
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function deal(n) {
    gameNo = n;
    const r = rng(n * 2654435761);
    const deck = [];
    for (let s = 0; s < 4; s++) for (let k = 1; k <= 13; k++) deck.push({ r: k, s });
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    pyr = [];
    let k = 0;
    for (let row = 0; row < 7; row++) { pyr.push([]); for (let i = 0; i <= row; i++) pyr[row].push(deck[k++]); }
    stock = deck.slice(k);
    waste = [];
  }
  function start(n) {
    deal(n || PP.randInt(1, 99999));
    passes = 1; score = 0; time = 0; won = false; over = false;
    history = []; sel = null; hint = null; flying = [];
    store.set('played', store.get('played', 0) + 1);
  }

  const free = (r, i) => pyr[r][i] && (r === 6 || (!pyr[r + 1][i] && !pyr[r + 1][i + 1]));
  const cardAt = s => (s.t === 'pyr' ? pyr[s.r][s.i] : waste[waste.length - 1]);
  const left = () => pyr.reduce((n, row) => n + row.filter(Boolean).length, 0);
  function availables() {
    const out = [];
    for (let r = 0; r < 7; r++) for (let i = 0; i <= r; i++) if (free(r, i)) out.push({ t: 'pyr', r, i });
    if (waste.length) out.push({ t: 'waste' });
    return out;
  }
  function findPair() {
    const av = availables();
    for (const a of av) if (cardAt(a).r === 13) return [a];
    for (let x = 0; x < av.length; x++) for (let y = x + 1; y < av.length; y++) if (cardAt(av[x]).r + cardAt(av[y]).r === 13) return [av[x], av[y]];
    return null;
  }
  const canRecycle = () => !stock.length && waste.length && passes < LEVELS[level].passes;

  function snapshot() { return { pyr: pyr.map(r => r.slice()), stock: stock.slice(), waste: waste.slice(), passes, score }; }
  function undo() {
    const s = history.pop(); if (!s || won) return;
    ({ pyr, stock, waste, passes, score } = s);
    sel = null; hint = null; flying = []; over = false;
    sfx.tone(420, 0.08, 'sine', 0.08, 300);
  }

  function remove(list) {
    history.push(snapshot());
    for (const s of list) {
      const card = cardAt(s), p = posOf(s);
      flying.push({ card, x: p.x, y: p.y, tx: geo.discard.x, ty: geo.discard.y, t: 0, rot: (Math.random() - 0.5) * 0.6 });
      if (s.t === 'pyr') pyr[s.r][s.i] = null; else waste.pop();
    }
    const gain = list.length === 1 ? 5 : 10;
    score += gain;
    // riga liberata: bonus
    for (let r = 0; r < 7; r++) if (list.some(s => s.t === 'pyr' && s.r === r) && pyr[r].every(c => !c)) { score += 25 * (7 - r); PP.floatText(`Row cleared +${25 * (7 - r)}`, PP.W / 2, geo.y0 + r * geo.step + geo.ch / 2, '#ffe08a', 18); }
    const p = posOf(list[0]);
    PP.floatText(`+${gain}`, p.x + geo.cw / 2, p.y, '#fff', 18);
    sfx.tone(660, 0.06, 'triangle', 0.1); setTimeout(() => sfx.tone(880, 0.07, 'triangle', 0.08), 60);
    sel = null; hint = null;
    if (left() === 0) win();
  }

  function draw1() {
    if (stock.length) {
      history.push(snapshot());
      const card = stock.pop();
      waste.push(card);
      flying.push({ card, x: geo.stock.x, y: geo.stock.y, tx: geo.waste.x, ty: geo.waste.y, t: 0, flip: true, toWaste: true });
      sfx.tone(320, 0.04, 'triangle', 0.07);
    } else if (canRecycle()) {
      history.push(snapshot());
      stock = waste.reverse(); waste = []; passes++;
      sfx.noise(0.12, 0.08, 2000);
    } else { sfx.tone(160, 0.08, 'square', 0.05); return; }
    sel = null; hint = null;
  }

  function stuck() { return !stock.length && !canRecycle() && !findPair(); }

  function win() {
    won = true;
    const bonus = 500 + (LEVELS[level].passes === Infinity ? 0 : (LEVELS[level].passes - passes) * 100);
    score += bonus;
    const st = store.get('stats', {});
    const k = 'l' + level, cur = st[k] || { wins: 0, best: 0 };
    const rec = score > cur.best;
    cur.wins++; cur.best = Math.max(cur.best, score); st[k] = cur; store.set('stats', st);
    sfx.win();
    PP.burst(PP.W / 2, PP.H * 0.35, ['#f0b429', '#fff', '#ff6b6b', '#5ec8ff'], 80, 480, 5, 1.6, 300);
    PP.game.overDelay = 1400;
    PP.result({ title: 'Pyramid cleared!', score, record: rec, best: cur.best, stats: [{ label: 'Time', value: fmt(time) }, { label: 'Wins', value: cur.wins }], buttons: sameDeal() });
  }
  function lose() {
    over = true;
    const st = store.get('stats', {});
    const cur = st['l' + level] || { wins: 0, best: 0 };
    PP.game.overDelay = 900;
    PP.result({ title: 'No more moves', score, best: cur.best, stats: [{ label: 'Cards left', value: left() }, { label: 'Time', value: fmt(time) }], buttons: sameDeal() });
  }
  const sameDeal = () => [{ label: 'Same deal', onClick: () => { PP.hideMenu(); PP.state = 'playing'; PP.clearFx(); start(gameNo); } }];
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 58, pad = 12;
    const wide = W / H > 1.25;
    const ov = wide ? 0.44 : 0.5;
    let cw;
    if (wide) cw = Math.min((W - pad * 2) / (7 * 1.06 + 2.6), (H - top - pad) / (1.4 * (1 + 6 * ov) + 0.1), 112);
    else cw = Math.min((W - pad * 2) / (7 * 1.05), (H - top - pad - 70) / (1.4 * 5.6), 104);
    const ch = cw * 1.4, gap = cw * (wide ? 0.06 : 0.05), step = ch * ov;
    const pw = 7 * cw + 6 * gap, ph = ch + 6 * step;
    let x0, y0, stockP, wasteP;
    if (wide) {
      const total = pw + cw * 2.6;
      const sx = (W - total) / 2;
      x0 = sx + cw * 2.6; y0 = top + Math.max(0, (H - top - pad - ph) / 2);
      stockP = { x: sx, y: y0 + ch * 0.1 }; wasteP = { x: sx, y: y0 + ch * 1.4 };
    } else {
      x0 = (W - pw) / 2; y0 = top + Math.max(0, (H - top - pad - ph - ch * 1.35) / 2);
      const by = y0 + ph + ch * 0.3;
      stockP = { x: W / 2 - cw - gap * 3, y: by }; wasteP = { x: W / 2 + gap * 3, y: by };
    }
    geo = { cw, ch, gap, step, x0, y0, pw, ph, stock: stockP, waste: wasteP, wide, discard: { x: W + cw, y: -ch } };
  }
  function posOf(s) {
    if (s.t === 'waste') return geo.waste;
    const { cw, gap, step, x0, y0 } = geo;
    return { x: x0 + (6 - s.r) * (cw + gap) / 2 + s.i * (cw + gap), y: y0 + s.r * step };
  }
  const same = (a, b) => a && b && a.t === b.t && a.r === b.r && a.i === b.i;

  // ── DISEGNO ─────────────────────────────────────
  function drawTable(ctx, W, H) {
    A.table(ctx, W, H, FELT);
    // piramide incisa nel panno, come un'impronta
    if (geo.cw) {
      ctx.save();
      ctx.globalAlpha = 0.09; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      const cx = geo.x0 + geo.pw / 2;
      ctx.beginPath(); ctx.moveTo(cx, geo.y0 - geo.ch * 0.25); ctx.lineTo(geo.x0 - geo.cw * 0.3, geo.y0 + geo.ph + geo.ch * 0.15); ctx.lineTo(geo.x0 + geo.pw + geo.cw * 0.3, geo.y0 + geo.ph + geo.ch * 0.15); ctx.closePath(); ctx.stroke();
      ctx.restore();
    }
  }

  function draw(ctx, W, H) {
    layout();
    drawTable(ctx, W, H);
    if (!pyr) { A.grain(ctx, W, H, 0.05); return; }
    const { cw, ch } = geo;
    const now = PP.time;
    const playing = PP.state === 'playing' && !won && !over;
    const hl = s => (same(sel, s) ? 'sel' : hint && hint.some(h => same(h, s)) && Math.sin(now * 8) > -0.3 ? 'hint' : null);
    // piramide
    for (let r = 0; r < 7; r++) for (let i = 0; i <= r; i++) {
      const c = pyr[r][i]; if (!c) continue;
      const p = posOf({ t: 'pyr', r, i });
      const isFree = free(r, i);
      const s = { t: 'pyr', r, i };
      const lift = same(sel, s) ? -4 : 0;
      C.face(ctx, p.x, p.y + lift, cw, ch, c, hl(s), playing && !isFree ? 0.12 : 0);
    }
    // mazzo
    const sp = geo.stock;
    if (stock.length) {
      const n = Math.min(4, Math.ceil(stock.length / 6));
      for (let k = n - 1; k >= 0; k--) C.back(ctx, sp.x - k * 1.5, sp.y - k * 1.5, cw, ch, '#8f1d2c');
      label(ctx, `${stock.length}`, sp.x + cw / 2, sp.y + ch + 12);
    } else {
      C.slot(ctx, sp.x, sp.y, cw, ch, canRecycle() ? '↻' : '');
      label(ctx, canRecycle() ? 'Tap to redeal' : 'Empty', sp.x + cw / 2, sp.y + ch + 12);
    }
    // scarti
    const wp = geo.waste;
    const flyingWaste = flying.filter(f => f.toWaste).length;
    const shown = waste.length - flyingWaste;
    if (shown > 0) {
      if (shown > 1) C.face(ctx, wp.x - 2, wp.y - 1, cw, ch, waste[shown - 2]);
      const s = { t: 'waste' };
      C.face(ctx, wp.x, wp.y + (same(sel, s) ? -4 : 0), cw, ch, waste[shown - 1], flyingWaste ? null : hl(s));
    } else C.slot(ctx, wp.x, wp.y, cw, ch, null);
    const passTxt = LEVELS[level].passes === Infinity ? 'Unlimited passes' : `Pass ${passes} of ${LEVELS[level].passes}`;
    label(ctx, passTxt, wp.x + cw / 2, wp.y + ch + 12);
    // carte in volo
    for (const f of flying) {
      const t = easeInOut(clamp(f.t, 0, 1));
      const x = lerp(f.x, f.tx, t), y = lerp(f.y, f.ty, t) - Math.sin(t * Math.PI) * (f.toWaste ? 20 : 60);
      ctx.save(); ctx.translate(x + cw / 2, y + ch / 2); ctx.rotate((f.rot || 0) * t);
      if (f.flip) { const k = Math.abs(Math.cos(t * Math.PI)); ctx.scale(Math.max(0.05, k), 1); if (t < 0.5) C.back(ctx, -cw / 2, -ch / 2, cw, ch, '#8f1d2c'); else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card); }
      else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card);
      ctx.restore();
    }
    PP.drawFx();
    hud(ctx, W);
    A.grain(ctx, W, H, 0.045);
  }
  function label(ctx, t, x, y) { PP.text(t, x, y, Math.max(10, geo.cw * 0.16), 'rgba(255,255,255,.62)', 'center', 700); }

  function hud(ctx, W) {
    PP.text(`${score}`, 14, 24, 22, '#fff', 'left', 850);
    PP.text(`${LEVELS[level].label} · ${fmt(time)} · ${left()} left`, 14, 45, 11.5, 'rgba(255,255,255,.7)', 'left', 650);
    const bh = 38, bw = 72, gap = 8;
    let x = W - 110 - bw * 2 - gap;
    if (x < 150) x = W / 2 - bw - gap / 2 + 20;
    btns.undo = A.button(ctx, x, 9, bw, bh, 'Undo', { disabled: !history.length || won });
    btns.hint = A.button(ctx, x + bw + gap, 9, bw, bh, 'Hint', { disabled: won });
  }

  // ── INPUT ───────────────────────────────────────
  const inCard = (p, q) => p.x >= q.x && p.x <= q.x + geo.cw && p.y >= q.y && p.y <= q.y + geo.ch;
  function pick(p) {
    for (let r = 6; r >= 0; r--) for (let i = 0; i <= r; i++) if (pyr[r][i] && inCard(p, posOf({ t: 'pyr', r, i }))) return free(r, i) ? { t: 'pyr', r, i } : 'blocked';
    if (waste.length && inCard(p, geo.waste)) return { t: 'waste' };
    if (inCard(p, geo.stock)) return 'stock';
    return null;
  }
  function pointerDown(p) {
    if (won || over) return;
    if (A.hit(p, btns.undo)) return undo();
    if (A.hit(p, btns.hint)) return showHint();
    const s = pick(p);
    if (s === 'stock') return draw1();
    if (!s || s === 'blocked') { if (s === 'blocked') sfx.tone(180, 0.05, 'square', 0.04); sel = null; return; }
    const c = cardAt(s);
    if (c.r === 13) return remove([s]);
    if (sel && !same(sel, s) && cardAt(sel).r + c.r === 13) return remove([sel, s]);
    if (same(sel, s)) { sel = null; return; }
    sel = s; hint = null;
    sfx.tone(520, 0.03, 'sine', 0.06);
  }
  function showHint() {
    const pair = findPair();
    if (pair) hint = pair;
    else if (stock.length || canRecycle()) { hint = null; PP.floatText('Draw from the deck', geo.stock.x + geo.cw / 2, geo.stock.y - 8, '#ffe08a', 15); }
    else PP.floatText('No moves left', PP.W / 2, PP.H / 2, '#ffb3b3', 18);
    sfx.tone(700, 0.05, 'sine', 0.06);
  }
  function keyDown(code) {
    if (code === 'KeyZ' || code === 'Backspace') undo();
    else if (code === 'KeyH') showHint();
    else if (code === 'Space' || code === 'KeyD') draw1();
  }

  function update(dt) {
    if (!won && !over) time += dt;
    for (const f of flying) f.t += dt * (f.toWaste ? 4.5 : 2.6);
    flying = flying.filter(f => f.t < 1);
    if (!won && !over && !flying.length && stuck()) lose();
  }

  // stati per gli screenshot
  function demo(n) {
    start([0, 4417, 9001, 1503][n]);
    const steps = [0, 9, 20, 4][n];
    for (let k = 0; k < steps; k++) { const pr = findPair(); if (pr) remove(pr); else draw1(); }
    flying = []; PP.clearFx(); time = [0, 95, 241, 30][n];
    if (n === 3) { const pr = findPair(); if (pr) hint = pr; }
  }

  function icon(c, S) {
    A.table(c, S, S, FELT, { vignette: 0.6 });
    const w = S * 0.2, h = w * 1.4;
    const cards = [[0, 0, { r: 13, s: 1 }], [-1, 1, { r: 6, s: 0 }], [1, 1, { r: 7, s: 2 }], [-2, 2, { r: 12, s: 3 }], [0, 2, { r: 1, s: 1 }], [2, 2, { r: 9, s: 0 }]];
    for (const [i, r, card] of cards) C.face(c, S / 2 - w / 2 + i * w * 0.56, S * 0.16 + r * h * 0.48, w, h, card);
  }

  PP.run({
    id: GAME_ID,
    title: 'Pyramid Solitaire',
    intro: 'Clear the pyramid by pairing cards that add up to 13.\nKings go on their own; Queens pair with Aces, Jacks with Twos.',
    stats: () => {
      const cur = (store.get('stats', {})['l' + level]) || { wins: 0, best: 0 };
      return [{ label: 'Best', value: cur.best, hi: true }, { label: 'Wins', value: cur.wins }, { label: 'Games', value: store.get('played', 0) }];
    },
    choices: () => [{ label: 'Difficulty', style: 'cards', value: level, options: LEVELS, onChange: i => { level = i; store.set('level', i); PP.showMain(); } }],
    pauseText: () => `Game #${gameNo} · ${score} points · ${left()} cards left`,
    init() { level = store.get('level', 1); },
    start: () => start(), update, draw, pointerDown, keyDown, demo, icon,
  });
})();
