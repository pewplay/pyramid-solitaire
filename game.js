// ================================================================
//  PYRAMID SOLITAIRE — PewPlay (originale PewPlay, revisionato 15/12/2026)
//  Mantenuti: piramide di 28 carte in 7 righe, coppie che fanno 13
//  (Re da solo), livelli Relaxed/Classic/Hard (giri del mazzo
//  illimitati/3/1), punteggio originale (coppia 10, Re 5, riga
//  liberata 25 x (7-riga), vittoria 500 + 100 per giro risparmiato),
//  mano numerata con seme (stesso numero = stessa mano), undo
//  illimitato anche di pescate e rigiri, carte da codice (cards.js
//  invariato), chiavi vecchie pyramid-solitaire:level/played/stats/
//  muted con gli stessi formati.
//  Nuovi: guscio pp-start/pp-panel, tema chiaro/scuro, Continue con
//  salvataggio automatico, rigioca mano per numero dalla schermata
//  iniziale, Hint che preferisce la coppia che scopre più carte,
//  fine partita appena nessuna coppia è più possibile (prima, con
//  giri illimitati, si rigirava il mazzo per sempre), tastiera
//  completa, mosse invalide spiegate, pausa vera.
// ================================================================
(function () {
  'use strict';
  var C = window.Cards;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), hudModeEl = $('hud-mode'),
      scoreboardEl = $('scoreboard'), barEl = $('bar'), msgEl = $('msg'), srEl = $('sr-status');
  var btnFs = $('btn-fullscreen'), btnPause = $('btn-pause'), btnSound = $('btn-sound');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var LEVELS = [
    { label: 'Relaxed', desc: 'Unlimited passes through the deck', passes: Infinity },
    { label: 'Classic', desc: 'Three passes through the deck', passes: 3 },
    { label: 'Hard', desc: 'One pass, no second chances', passes: 1 }
  ];
  var BACK = '#8f1d2c';

  // ── salvataggi (prefisso gioco; vecchie chiavi intatte) ──
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('pyramid-solitaire:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('pyramid-solitaire:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('pyramid-solitaire:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── audio da codice ──
  var ac = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* niente audio */ }
  }
  function winSound() { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.1); }, i * 120); }); }

  // ── stato ──
  var level = 1;
  var pyr, stock, waste, passes, score, time, history, sel, hintMark, flying, particles, floats, gameNo;
  var state = 'menu'; // menu | playing | paused | over
  var overKind = null; // win | lose
  var geo = { cw: 60, ch: 84, gap: 4, step: 40, x0: 8, y0: 70, pw: 400, ph: 320, wide: true, stock: { x: 0, y: 0 }, waste: { x: 0, y: 0 } };
  var W = 0, H = 0;
  var msgTimer = 0, cursorIdx = 0, kbActive = false;
  var suppressSave = false, loseAt = 0;

  var SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  var RANKS = ['', 'Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];
  var cardName = function (c) { return RANKS[c.r] + ' of ' + SUITS[c.s]; };
  var fmt = function (s) { return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  // ── mano numerata (seme originale: stesso numero, stessa mano) ──
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function deal(n) {
    gameNo = n;
    var r = rng(n * 2654435761), deck = [], s, k;
    for (s = 0; s < 4; s++) for (k = 1; k <= 13; k++) deck.push({ r: k, s: s });
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1)), t = deck[i]; deck[i] = deck[j]; deck[j] = t;
    }
    pyr = []; k = 0;
    for (var row = 0; row < 7; row++) {
      pyr.push([]);
      for (var q = 0; q <= row; q++) pyr[row].push(deck[k++]);
    }
    stock = deck.slice(k);
    waste = [];
  }

  // ── regole (originali) ──
  var free = function (r, i) { return pyr[r][i] && (r === 6 || (!pyr[r + 1][i] && !pyr[r + 1][i + 1])); };
  var cardAt = function (s) { return s.t === 'pyr' ? pyr[s.r][s.i] : waste[waste.length - 1]; };
  var left = function () { return pyr.reduce(function (n, row) { return n + row.filter(Boolean).length; }, 0); };
  var same = function (a, b) { return a && b && a.t === b.t && a.r === b.r && a.i === b.i; };
  function availables() {
    var out = [];
    for (var r = 0; r < 7; r++) for (var i = 0; i <= r; i++) if (free(r, i)) out.push({ t: 'pyr', r: r, i: i });
    if (waste.length) out.push({ t: 'waste' });
    return out;
  }
  function allPairs() {
    var av = availables(), out = [], x, y;
    for (x = 0; x < av.length; x++) if (cardAt(av[x]).r === 13) out.push([av[x]]);
    for (x = 0; x < av.length; x++) for (y = x + 1; y < av.length; y++) {
      if (cardAt(av[x]).r + cardAt(av[y]).r === 13) out.push([av[x], av[y]]);
    }
    return out;
  }
  // quante carte si scoprono togliendo questa (genitori liberati)
  function uncovers(s) {
    if (s.t !== 'pyr' || s.r === 0) return 0;
    var n = 0;
    [[s.r - 1, s.i - 1], [s.r - 1, s.i]].forEach(function (p) {
      var pr = p[0], pi = p[1];
      if (pi < 0 || pi > pr || !pyr[pr][pi]) return;
      var sib = pi === s.i ? pyr[s.r][pi + 1] : pyr[s.r][pi];
      if (!sib) n++;
    });
    return n;
  }
  function pairScore(m) {
    var sc = 0;
    m.forEach(function (s) {
      sc += uncovers(s) * 10 + (s.t === 'pyr' ? 3 : 0);
      if (m.length === 1) sc += s.t === 'pyr' ? 2 : -5; // il Re in piramide scopre, quello negli scarti può aspettare
    });
    return sc;
  }
  function bestPair() {
    var pr = allPairs();
    if (!pr.length) return null;
    pr.sort(function (a, b) { return pairScore(b) - pairScore(a); });
    return pr[0];
  }
  var canRecycle = function () { return !stock.length && waste.length && passes < LEVELS[level].passes; };

  // Nessuna rimozione sarà mai più possibile? Le uniche carte che
  // cambiano sono la cima degli scarti: si controllano le coppie
  // attuali, i partner futuri nel mazzo (compresi i Re) e, se resta
  // un rigiro, le carte sepolte negli scarti.
  function deadEnd() {
    if (left() === 0) return false;
    if (allPairs().length) return false;
    var freePyr = availables().filter(function (s) { return s.t === 'pyr'; });
    var future = stock.slice();
    if (passes < LEVELS[level].passes) future = future.concat(waste.slice(0, -1));
    for (var k = 0; k < future.length; k++) {
      if (future[k].r === 13) return false;
      for (var q = 0; q < freePyr.length; q++) {
        if (cardAt(freePyr[q]).r + future[k].r === 13) return false;
      }
    }
    return true;
  }

  function snapshot() {
    return {
      pyr: pyr.map(function (r) { return r.slice(); }),
      stock: stock.slice(), waste: waste.slice(), passes: passes, score: score
    };
  }

  function freshGame(newLevel, n, countPlayed) {
    level = newLevel;
    store.set('level', level);
    deal(n || (1 + Math.floor(Math.random() * 99999)));
    passes = 1; score = 0; time = 0;
    history = []; sel = null; hintMark = null; flying = []; particles = []; floats = [];
    overKind = null; loseAt = 0;
    if (countPlayed) store.set('played', store.get('played', 0) + 1);
    enterGame();
    save();
    announce(LEVELS[level].label + ', deal ' + gameNo + '. 28 cards in the pyramid, ' +
      stock.length + ' in the deck. ' + allPairs().length + ' moves available.');
    checkEnd();
  }
  function enterGame() {
    state = 'playing';
    startEl.classList.add('hidden'); overlayEl.classList.add('hidden');
    hudModeEl.classList.remove('hidden'); scoreboardEl.classList.remove('hidden');
    btnPause.classList.remove('hidden'); btnSound.classList.remove('hidden');
    barEl.classList.remove('hidden');
    cursorIdx = 0; kbActive = false;
    layout(); updateHud();
  }

  // ── salvataggio automatico / Continue ──
  var pack = function (c) { return c ? [c.r, c.s] : null; };
  var packPile = function (p) { return p.map(pack); };
  function packSnap(s) {
    return {
      pyr: s.pyr.map(packPile), stock: packPile(s.stock), waste: packPile(s.waste),
      passes: s.passes, score: s.score
    };
  }
  function save() {
    if (suppressSave || !pyr || state === 'menu' || overKind) return;
    store.set('save', {
      level: level, gameNo: gameNo, passes: passes, score: score,
      time: Math.floor(time),
      pyr: pyr.map(packPile), stock: packPile(stock), waste: packPile(waste),
      history: history.slice(-300).map(packSnap)
    });
  }
  function loadSave() {
    var sv = store.get('save', null);
    if (!sv || !sv.pyr || sv.pyr.length !== 7 || !sv.stock || !sv.waste) return null;
    return sv;
  }
  function continueGame() {
    var sv = loadSave(); if (!sv) return;
    var un = function (a) { return a ? { r: a[0], s: a[1] } : null; };
    var unPile = function (p) { return p.map(un); };
    var unSnap = function (s) {
      return { pyr: s.pyr.map(unPile), stock: unPile(s.stock), waste: unPile(s.waste), passes: s.passes, score: s.score };
    };
    level = clamp(sv.level || 0, 0, 2); gameNo = sv.gameNo || 1;
    passes = sv.passes || 1; score = sv.score || 0; time = sv.time || 0;
    pyr = sv.pyr.map(unPile); stock = unPile(sv.stock); waste = unPile(sv.waste);
    history = (sv.history || []).map(unSnap);
    sel = null; hintMark = null; flying = []; particles = []; floats = [];
    overKind = null; loseAt = 0;
    enterGame();
    save();
    announce('Continued ' + LEVELS[level].label + ', deal ' + gameNo + ': ' + left() +
      ' cards left, ' + score + ' points.');
    checkEnd();
  }

  function afterMove(verb) {
    hintMark = null;
    updateHud(); save();
    if (left() === 0) { win(); return; }
    announce(verb + ' ' + left() + ' cards left, ' + score + ' points.');
    checkEnd();
  }
  function checkEnd() {
    if (state === 'playing' && !overKind && deadEnd()) loseAt = performance.now() + (reduced ? 60 : 750);
  }

  function remove(list) {
    history.push(snapshot());
    var names = list.map(function (s) { return cardName(cardAt(s)); });
    list.forEach(function (s) {
      var card = cardAt(s), p = posOf(s);
      if (!reduced) flying.push({
        card: card, x: p.x, y: p.y, tx: W + geo.cw, ty: -geo.ch, t: 0,
        rot: (Math.random() - 0.5) * 0.6
      });
      if (s.t === 'pyr') pyr[s.r][s.i] = null; else waste.pop();
    });
    var gain = list.length === 1 ? 5 : 10;
    score += gain;
    var rowBonus = 0;
    for (var r = 0; r < 7; r++) {
      var touched = list.some(function (s) { return s.t === 'pyr' && s.r === r; });
      if (touched && pyr[r].every(function (c) { return !c; })) {
        rowBonus += 25 * (7 - r);
        if (!reduced) floats.push({
          text: 'Row cleared +' + 25 * (7 - r), x: W / 2,
          y: geo.y0 + r * geo.step + geo.ch / 2, t: 0, col: '#ffe08a'
        });
      }
    }
    score += rowBonus;
    var p0 = posOf(list[0]);
    if (!reduced) floats.push({ text: '+' + gain, x: p0.x + geo.cw / 2, y: p0.y, t: 0, col: '#ffffff' });
    tone(660, 0.06, 'triangle', 0.1);
    setTimeout(function () { tone(880, 0.07, 'triangle', 0.08); }, 60);
    sel = null;
    afterMove('Removed ' + names.join(' and ') + ' for ' + (gain + rowBonus) + ' points.');
  }

  function draw1() {
    if (state !== 'playing' || overKind) return false;
    if (stock.length) {
      history.push(snapshot());
      var card = stock.pop();
      waste.push(card);
      if (!reduced) flying.push({
        card: card, x: geo.stock.x, y: geo.stock.y, tx: geo.waste.x, ty: geo.waste.y,
        t: 0, flip: true, toWaste: true
      });
      tone(320, 0.04, 'triangle', 0.07);
      sel = null;
      afterMove('Drew ' + cardName(card) + '. ' + stock.length + ' left in the deck.');
      return true;
    }
    if (canRecycle()) {
      history.push(snapshot());
      stock = waste.reverse(); waste = []; passes++;
      tone(420, 0.09, 'triangle', 0.07, 640);
      sel = null;
      var passTxt = LEVELS[level].passes === Infinity
        ? 'Pass ' + passes + ', unlimited passes.'
        : 'Pass ' + passes + ' of ' + LEVELS[level].passes + '.';
      showMsg('Deck redealt. ' + passTxt);
      afterMove('Redealt the deck. ' + passTxt);
      return true;
    }
    tone(160, 0.08, 'square', 0.05);
    showMsg(LEVELS[level].passes === 1
      ? 'The deck is empty and Hard allows one pass only.'
      : 'The deck is empty and all ' + LEVELS[level].passes + ' passes are used.');
    return false;
  }

  function undo() {
    if (state !== 'playing' && state !== 'over') return;
    if (overKind === 'win') { showMsg('The pyramid is cleared — start a new deal.'); return; }
    var s = history.pop();
    if (!s) { showMsg('Nothing to undo yet.'); return; }
    pyr = s.pyr; stock = s.stock; waste = s.waste; passes = s.passes; score = s.score;
    sel = null; hintMark = null; flying = []; overKind = null; loseAt = 0;
    if (state === 'over') enterGame();
    tone(420, 0.08, 'sine', 0.08, 300);
    updateHud(); save();
    announce('Move undone. ' + left() + ' cards left, ' + score + ' points, ' +
      stock.length + ' in the deck.');
  }

  function win() {
    overKind = 'win'; state = 'over';
    var bonus = 500 + (LEVELS[level].passes === Infinity ? 0 : (LEVELS[level].passes - passes) * 100);
    score += bonus;
    var st = store.get('stats', {});
    var k = 'l' + level, cur = st[k] || { wins: 0, best: 0 };
    var rec = score > cur.best;
    cur.wins++; cur.best = Math.max(cur.best, score); st[k] = cur;
    store.set('stats', st);
    store.del('save');
    winSound(); burst();
    updateHud();
    setTimeout(function () {
      showPanel(rec && cur.wins > 1 ? 'New best score!' : 'Pyramid cleared!',
        'Pyramid Solitaire',
        'Score: ' + score + ' points (clearing bonus +' + bonus + ').\n' +
        LEVELS[level].label + ' · Deal #' + gameNo + ' · Time ' + fmt(time) +
        ' · Wins ' + cur.wins + ' · Best ' + cur.best,
        'New deal', function () { freshGame(level, null, true); },
        'Same deal', function () { freshGame(level, gameNo, true); },
        null, null);
    }, reduced ? 60 : 1100);
    announce('Pyramid cleared! Score ' + score + ' points.');
  }
  function lose() {
    if (overKind) return;
    overKind = 'lose'; state = 'over'; loseAt = 0;
    store.del('save');
    var cur = (store.get('stats', {})['l' + level]) || { wins: 0, best: 0 };
    tone(330, 0.25, 'triangle', 0.08, 220);
    updateHud();
    setTimeout(function () {
      showPanel('No more moves', 'Pyramid Solitaire',
        'No pair adding up to 13 can be made any more, even by drawing' +
        (LEVELS[level].passes === Infinity ? ' or redealing.' : ' through the remaining passes.') + '\n' +
        left() + ' cards left · Score ' + score + ' · ' + LEVELS[level].label +
        ' · Deal #' + gameNo + ' · Time ' + fmt(time) +
        (cur.best ? ' · Best ' + cur.best : ''),
        'New deal', function () { freshGame(level, null, true); },
        'Same deal', function () { freshGame(level, gameNo, true); },
        history.length ? 'Undo move' : null, function () { undo(); });
    }, reduced ? 60 : 500);
    announce('No more moves. ' + left() + ' cards left, score ' + score + '.');
  }
  function burst() {
    if (reduced) return;
    for (var i = 0; i < 80; i++) particles.push({
      x: W / 2, y: H * 0.35, vx: (Math.random() - 0.5) * 560, vy: -Math.random() * 460 - 60,
      life: 1.3 + Math.random(), col: ['#f0b429', '#ffffff', '#ff6b6b', '#5ec8ff'][i % 4]
    });
  }

  function showHint() {
    if (state !== 'playing' || overKind) return;
    var pair = bestPair();
    if (pair) {
      hintMark = { pair: pair, until: performance.now() + 4500 };
      var text;
      if (pair.length === 1) {
        text = 'Hint: remove the ' + cardName(cardAt(pair[0])) +
          (pair[0].t === 'pyr' ? ' — Kings go on their own.' : ' from the waste — Kings go on their own.');
      } else {
        var un = pair.reduce(function (n, s) { return n + uncovers(s); }, 0);
        text = 'Hint: pair the ' + cardName(cardAt(pair[0])) + ' with the ' +
          cardName(cardAt(pair[1])) + ' — they make 13' +
          (un ? ' and uncover ' + un + (un === 1 ? ' card.' : ' cards.') : '.');
      }
      showMsg(text); announce(text);
    } else if (stock.length || canRecycle()) {
      hintMark = { draw: true, until: performance.now() + 4500 };
      var t2 = stock.length
        ? 'Hint: no pair right now. Draw from the deck (' + stock.length + ' left).'
        : 'Hint: no pair right now. Redeal the deck for another pass.';
      showMsg(t2); announce(t2);
    } else {
      showMsg('Hint: no moves left.');
      announce('Hint: no moves left.');
    }
    tone(880, 0.07, 'sine', 0.06);
  }

  // ── geometria (originale, con spazio per HUD e barra azioni) ──
  function layout() {
    // spazio vero per scoreboard/modo in alto e pulsanti in basso, misurato sul layout HUD
    var portrait = W <= 640;
    var topPad = portrait ? 152 : (H <= 520 ? 84 : 112);
    var bottomPad = portrait ? 94 : (H <= 520 ? 72 : 90);
    var pad = 12;
    var wide = W / H > 1.25;
    var ov = wide ? (H <= 520 ? 0.4 : 0.42) : 0.58;
    var cw;
    if (wide) cw = Math.min((W - pad * 2) / (7 * 1.06 + 3.1), (H - topPad - bottomPad) / (1.4 * (1 + 6 * ov) + 0.35), 118);
    else cw = Math.min((W - pad * 2) / (7 * 1.05), (H - topPad - bottomPad) / (1.4 * (1 + 6 * ov) + 1.4 * 1.5), 104);
    cw = Math.max(30, cw);
    var ch = cw * 1.4, gap = cw * (wide ? 0.06 : 0.05), step = ch * ov;
    var pw = 7 * cw + 6 * gap, ph = ch + 6 * step;
    var x0, y0, stockP, wasteP;
    if (wide) {
      // mazzo a sinistra, scarti a destra: piramide centrata, tavolo pieno
      var side = cw * 1.55;
      var total = pw + side * 2;
      var sx = (W - total) / 2;
      x0 = sx + side;
      y0 = topPad + Math.max(0, (H - topPad - bottomPad - ph) / 2);
      stockP = { x: sx, y: y0 + ph / 2 - ch / 2 };
      wasteP = { x: x0 + pw + cw * 0.55, y: y0 + ph / 2 - ch / 2 };
    } else {
      x0 = (W - pw) / 2;
      y0 = topPad + Math.max(0, (H - topPad - bottomPad - ph - ch * 1.5) / 2);
      var by = y0 + ph + ch * 0.32;
      stockP = { x: W / 2 - cw - gap * 3, y: by };
      wasteP = { x: W / 2 + gap * 3, y: by };
    }
    geo = { cw: cw, ch: ch, gap: gap, step: step, x0: x0, y0: y0, pw: pw, ph: ph, wide: wide, stock: stockP, waste: wasteP };
  }
  function posOf(s) {
    if (s.t === 'waste') return geo.waste;
    return {
      x: geo.x0 + (6 - s.r) * (geo.cw + geo.gap) / 2 + s.i * (geo.cw + geo.gap),
      y: geo.y0 + s.r * geo.step
    };
  }
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }
  window.addEventListener('resize', resize);

  // ── disegno ──
  function outline(x, y, w, h, col, dash) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, geo.cw * 0.11);
    ctx.lineWidth = 3; ctx.strokeStyle = col;
    if (dash) ctx.setLineDash([7, 5]);
    ctx.stroke(); ctx.restore();
  }
  function label(text, x, y) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,243,214,.88)';
    ctx.font = '800 ' + Math.max(10, Math.min(14, geo.cw * 0.16)) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }
  function draw() {
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    // tavolo da club: bordo in legno scuro, panno verde con rombi appena
    // accennati, filetto dorato. Il panno riempie tutto lo schermo.
    var wood = ctx.createLinearGradient(0, 0, W, H);
    if (light) { wood.addColorStop(0, '#7a5230'); wood.addColorStop(1, '#5d3d22'); }
    else { wood.addColorStop(0, '#4a3220'); wood.addColorStop(1, '#33200f'); }
    ctx.fillStyle = wood; ctx.fillRect(0, 0, W, H);
    var inset = Math.max(8, Math.min(16, W * 0.012));
    var g = ctx.createRadialGradient(W / 2, H * 0.36, 20, W / 2, H / 2, Math.max(W, H) * 0.85);
    if (light) { g.addColorStop(0, '#2e8a64'); g.addColorStop(0.6, '#1f6a4c'); g.addColorStop(1, '#174f39'); }
    else { g.addColorStop(0, '#1f6a4c'); g.addColorStop(0.6, '#174f39'); g.addColorStop(1, '#0e3828'); }
    ctx.save();
    ctx.beginPath(); ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, 18);
    ctx.fillStyle = g; ctx.fill(); ctx.clip();
    // rombi del panno
    ctx.strokeStyle = 'rgba(255,246,220,.05)'; ctx.lineWidth = 1;
    var ds = 46;
    ctx.beginPath();
    for (var dx = -H; dx < W + H; dx += ds) {
      ctx.moveTo(dx, 0); ctx.lineTo(dx + H, H);
      ctx.moveTo(dx + H, 0); ctx.lineTo(dx, H);
    }
    ctx.stroke();
    // alone caldo sotto la piramide
    var glow = ctx.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, Math.min(W, H) * 0.55);
    glow.addColorStop(0, 'rgba(240,180,41,.13)'); glow.addColorStop(1, 'rgba(240,180,41,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(inset + 7, inset + 7, W - (inset + 7) * 2, H - (inset + 7) * 2, 13);
    ctx.strokeStyle = 'rgba(240,180,41,.5)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.restore();
    if (!pyr) return;
    layout();
    var cw = geo.cw, ch = geo.ch;
    // piramide incisa nel panno, come un'impronta dorata
    ctx.save();
    var cx = geo.x0 + geo.pw / 2;
    ctx.beginPath();
    ctx.moveTo(cx, geo.y0 - ch * 0.28);
    ctx.lineTo(geo.x0 - cw * 0.34, geo.y0 + geo.ph + ch * 0.18);
    ctx.lineTo(geo.x0 + geo.pw + cw * 0.34, geo.y0 + geo.ph + ch * 0.18);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,246,220,.045)'; ctx.fill();
    ctx.strokeStyle = 'rgba(240,180,41,.34)'; ctx.lineWidth = 2; ctx.stroke();
    // piastre dorate sotto mazzo e scarti
    [geo.stock, geo.waste].forEach(function (pp) {
      ctx.beginPath(); ctx.roundRect(pp.x - 7, pp.y - 7, cw + 14, ch + 14, cw * 0.13);
      ctx.fillStyle = 'rgba(8,38,28,.4)'; ctx.fill();
      ctx.strokeStyle = 'rgba(240,180,41,.4)'; ctx.lineWidth = 1.5; ctx.stroke();
    });
    ctx.restore();

    var playing = state === 'playing' && !overKind;
    var now = performance.now();
    var hintPair = hintMark && hintMark.pair && now < hintMark.until ? hintMark.pair : null;
    var hl = function (s) {
      if (same(sel, s)) return 'sel';
      if (hintPair && hintPair.some(function (h) { return same(h, s); })) return 'hint';
      return null;
    };
    var r, i, k;
    for (r = 0; r < 7; r++) for (i = 0; i <= r; i++) {
      var c = pyr[r][i]; if (!c) continue;
      var s = { t: 'pyr', r: r, i: i };
      var p = posOf(s);
      C.face(ctx, p.x, p.y + (same(sel, s) ? -4 : 0), cw, ch, c, hl(s),
        playing && !free(r, i) ? 0.12 : 0);
    }
    // mazzo
    var sp = geo.stock;
    if (stock.length) {
      var n = Math.min(4, Math.ceil(stock.length / 6));
      for (k = n - 1; k >= 0; k--) C.back(ctx, sp.x - k * 1.5, sp.y - k * 1.5, cw, ch, BACK);
      label(geo.wide ? 'DECK · ' + stock.length : 'DECK ' + stock.length, sp.x + cw / 2, sp.y + ch + 16);
    } else {
      C.slot(ctx, sp.x, sp.y, cw, ch, canRecycle() ? '↻' : '');
      label(canRecycle() ? 'TAP TO REDEAL' : 'DECK EMPTY', sp.x + cw / 2, sp.y + ch + 16);
    }
    if (hintMark && hintMark.draw && now < hintMark.until) outline(sp.x, sp.y, cw, ch, '#2fd47a');
    // scarti
    var wp = geo.waste;
    var flyingWaste = flying.filter(function (f) { return f.toWaste; }).length;
    var shown = waste.length - flyingWaste;
    if (shown > 0) {
      if (shown > 1) C.face(ctx, wp.x - 2, wp.y - 1, cw, ch, waste[shown - 2]);
      var ws = { t: 'waste' };
      C.face(ctx, wp.x, wp.y + (same(sel, ws) ? -4 : 0), cw, ch, waste[shown - 1],
        flyingWaste ? null : hl(ws));
    } else C.slot(ctx, wp.x, wp.y, cw, ch, null);
    label(geo.wide
      ? (LEVELS[level].passes === Infinity
        ? 'WASTE · PASS ' + passes + ' ∞'
        : 'WASTE · PASS ' + passes + '/' + LEVELS[level].passes)
      : 'WASTE ' + (LEVELS[level].passes === Infinity ? passes + '∞' : passes + '/' + LEVELS[level].passes),
      wp.x + cw / 2, wp.y + ch + 16);

    // cursore tastiera
    if (kbActive && playing) {
      var list = cursorList();
      if (list.length) {
        var cur = list[clamp(cursorIdx, 0, list.length - 1)];
        var cp = cur.t === 'stock' ? geo.stock : posOf(cur);
        outline(cp.x, cp.y, cw, ch, '#ffffff', true);
      }
    }
    // carte in volo
    flying.forEach(function (f) {
      var t = clamp(f.t, 0, 1), e = t * t * (3 - 2 * t);
      var x = f.x + (f.tx - f.x) * e;
      var y = f.y + (f.ty - f.y) * e - Math.sin(e * Math.PI) * (f.toWaste ? 20 : 60);
      ctx.save(); ctx.translate(x + cw / 2, y + ch / 2); ctx.rotate((f.rot || 0) * e);
      if (f.flip) {
        var kk = Math.abs(Math.cos(e * Math.PI));
        ctx.scale(Math.max(0.05, kk), 1);
        if (e < 0.5) C.back(ctx, -cw / 2, -ch / 2, cw, ch, BACK);
        else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card);
      } else C.face(ctx, -cw / 2, -ch / 2, cw, ch, f.card);
      ctx.restore();
    });
    floats.forEach(function (f) {
      ctx.save();
      ctx.globalAlpha = clamp(1 - f.t, 0, 1);
      ctx.fillStyle = f.col;
      ctx.font = '800 18px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(f.text, f.x, f.y - f.t * 44);
      ctx.restore();
    });
    particles.forEach(function (pt) {
      ctx.save(); ctx.globalAlpha = clamp(pt.life, 0, 1);
      ctx.fillStyle = pt.col; ctx.beginPath(); ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    });
  }

  var lastT = 0;
  function loop(t) {
    requestAnimationFrame(loop);
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
    if (state === 'playing' && !overKind) {
      time += dt;
      if (Math.floor(time) !== loop._sec) {
        loop._sec = Math.floor(time);
        updateHud();
        if (Math.floor(time) % 5 === 0) save();
      }
    }
    flying.forEach(function (f) { f.t += dt * (f.toWaste ? 4.5 : 2.6); });
    flying = flying.filter(function (f) { return f.t < 1; });
    floats.forEach(function (f) { f.t += dt * 0.9; });
    floats = floats.filter(function (f) { return f.t < 1; });
    particles.forEach(function (pt) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 520 * dt; pt.life -= dt; });
    particles = particles.filter(function (pt) { return pt.life > 0; });
    if (loseAt && performance.now() >= loseAt && !flying.length && state === 'playing') lose();
    draw();
  }

  // ── input puntatore ──
  var inRect = function (p, x, y, w, h) { return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; };
  function pick(p) {
    for (var r = 6; r >= 0; r--) for (var i = 0; i <= r; i++) {
      if (!pyr[r][i]) continue;
      var q = posOf({ t: 'pyr', r: r, i: i });
      if (inRect(p, q.x, q.y, geo.cw, geo.ch)) {
        return free(r, i) ? { t: 'pyr', r: r, i: i } : { t: 'blocked', r: r, i: i };
      }
    }
    if (waste.length && inRect(p, geo.waste.x, geo.waste.y, geo.cw, geo.ch)) return { t: 'waste' };
    if (inRect(p, geo.stock.x, geo.stock.y, geo.cw, geo.ch)) return { t: 'stock' };
    return null;
  }
  function activate(s) {
    if (s.t === 'stock') { draw1(); return; }
    var c = cardAt(s);
    if (c.r === 13) { remove([s]); return; }
    if (sel && !same(sel, s)) {
      if (cardAt(sel).r + c.r === 13) { remove([sel, s]); return; }
      tone(170, 0.06, 'square', 0.04);
      showMsg(cardName(cardAt(sel)) + ' and ' + cardName(c) + ' make ' +
        (cardAt(sel).r + c.r) + ', not 13. The ' + cardName(cardAt(sel)) +
        ' needs a ' + RANKS[13 - cardAt(sel).r] + '.');
      sel = s; hintMark = null;
      announce('Selected the ' + cardName(c) + '. It needs a ' + RANKS[13 - c.r] + '.');
      return;
    }
    if (same(sel, s)) { sel = null; announce('Selection cleared.'); return; }
    sel = s; hintMark = null;
    tone(520, 0.03, 'sine', 0.06);
    announce('Selected the ' + cardName(c) + '. It needs a ' + RANKS[13 - c.r] + ' to make 13.');
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' || overKind) return;
    kbActive = false;
    var s = pick({ x: e.clientX, y: e.clientY });
    if (!s) { sel = null; return; }
    e.preventDefault();
    if (s.t === 'blocked') {
      tone(180, 0.05, 'square', 0.04);
      var cover = [];
      if (pyr[s.r + 1][s.i]) cover.push(cardName(pyr[s.r + 1][s.i]));
      if (pyr[s.r + 1][s.i + 1]) cover.push(cardName(pyr[s.r + 1][s.i + 1]));
      showMsg('The ' + cardName(pyr[s.r][s.i]) + ' is covered by the ' +
        cover.join(' and the ') + '. Free it first.');
      return;
    }
    activate(s);
  });

  // ── tastiera ──
  function cursorList() {
    var list = availables();
    list.push({ t: 'stock' });
    return list;
  }
  function describeCursor(s) {
    if (s.t === 'stock') {
      return stock.length
        ? 'Deck, ' + stock.length + ' cards. Enter draws.'
        : canRecycle() ? 'Deck empty. Enter redeals for another pass.' : 'Deck empty, no passes left.';
    }
    var c = cardAt(s);
    return (s.t === 'waste' ? 'Waste: ' : 'Row ' + (s.r + 1) + ': ') + cardName(c) +
      (c.r === 13 ? '. Enter removes the King.' : '. It needs a ' + RANKS[13 - c.r] + '.');
  }
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT') return;
    if (e.code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
    if (e.code === 'KeyM') { toggleSound(); return; }
    if (state === 'menu') return;
    if (state === 'paused') { if (e.code === 'Escape' || e.code === 'KeyP') resume(); return; }
    if (state !== 'playing') return;
    var handled = true;
    if (e.code === 'Escape' || e.code === 'KeyP') pause();
    else if (e.code === 'KeyZ' || e.code === 'Backspace') undo();
    else if (e.code === 'KeyH') showHint();
    else if (e.code === 'KeyD') draw1();
    else if (e.code === 'Space') { if (tag === 'BUTTON') handled = false; else draw1(); }
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
             e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      kbActive = true;
      var list = cursorList();
      var step = (e.code === 'ArrowLeft' || e.code === 'ArrowUp') ? -1 : 1;
      cursorIdx = ((cursorIdx + step) % list.length + list.length) % list.length;
      announce(describeCursor(list[cursorIdx]));
    } else if (e.code === 'Enter') {
      if (tag === 'BUTTON') handled = false;
      else {
        kbActive = true;
        var list2 = cursorList();
        activate(list2[clamp(cursorIdx, 0, list2.length - 1)]);
      }
    } else handled = false;
    if (handled) e.preventDefault();
  });

  // ── HUD / messaggi / pannelli ──
  function updateHud() {
    if (!pyr) return;
    $('hud-mode-name').textContent = LEVELS[level].label;
    $('hud-mode-sub').textContent = 'Deal #' + gameNo + ' · ' +
      (LEVELS[level].passes === Infinity ? 'Pass ' + passes + ' ∞' : 'Pass ' + passes + ' of ' + LEVELS[level].passes) +
      ' · ' + fmt(time);
    $('sb-score').textContent = score;
    $('sb-left').textContent = left();
    $('btn-undo').disabled = !history.length || overKind === 'win';
    $('btn-draw').textContent = !stock.length && canRecycle() ? 'Redeal' : 'Draw';
    $('btn-draw').disabled = !!overKind || (!stock.length && !canRecycle());
    $('btn-hint').disabled = !!overKind;
  }
  function showMsg(text) {
    msgEl.textContent = text; msgEl.classList.remove('hidden');
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { msgEl.classList.add('hidden'); }, 3800);
  }
  function announce(text) { srEl.textContent = text; }
  var panelCb = {};
  function showPanel(eyebrow, title, text, primaryLabel, primaryCb, secondaryLabel, secondaryCb, extraLabel, extraCb) {
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    var bp = $('ov-primary'), bs = $('ov-secondary'), bx = $('ov-extra');
    bp.textContent = primaryLabel; panelCb.primary = primaryCb;
    if (secondaryLabel) { bs.textContent = secondaryLabel; bs.classList.remove('hidden'); panelCb.secondary = secondaryCb; }
    else bs.classList.add('hidden');
    if (extraLabel) { bx.textContent = extraLabel; bx.classList.remove('hidden'); panelCb.extra = extraCb; }
    else bx.classList.add('hidden');
    overlayEl.classList.remove('hidden');
    bp.focus();
  }
  $('ov-primary').addEventListener('click', function () { if (panelCb.primary) panelCb.primary(); });
  $('ov-secondary').addEventListener('click', function () { if (panelCb.secondary) panelCb.secondary(); });
  $('ov-extra').addEventListener('click', function () { if (panelCb.extra) panelCb.extra(); });
  $('ov-menu').addEventListener('click', toMenu);

  function pause() {
    if (state !== 'playing') return;
    state = 'paused'; save();
    showPanel('Paused', 'Pyramid Solitaire',
      LEVELS[level].label + ' · Deal #' + gameNo + ' · ' + score + ' points · ' +
      left() + ' cards left · ' + fmt(time),
      'Resume', resume,
      'Restart deal', function () { freshGame(level, gameNo, false); },
      'New deal', function () { freshGame(level, null, true); });
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing'; overlayEl.classList.add('hidden'); updateHud();
  }
  function toMenu() {
    if (state === 'playing' || state === 'paused') save();
    state = 'menu'; overKind = null; loseAt = 0;
    overlayEl.classList.add('hidden');
    hudModeEl.classList.add('hidden'); scoreboardEl.classList.add('hidden');
    btnPause.classList.add('hidden'); btnSound.classList.add('hidden');
    barEl.classList.add('hidden');
    msgEl.classList.add('hidden');
    refreshStart();
    startEl.classList.remove('hidden');
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden && state === 'playing') pause(); });
  window.addEventListener('blur', function () { if (state === 'playing') pause(); });

  function toggleSound() {
    muted = !muted; store.set('muted', muted); paintSound();
    if (!muted) tone(660, 0.06, 'triangle', 0.07);
  }
  function paintSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  $('btn-sound').addEventListener('click', function (e) { toggleSound(); e.currentTarget.blur(); });
  $('btn-pause').addEventListener('click', function (e) { pause(); e.currentTarget.blur(); });
  $('btn-undo').addEventListener('click', function (e) { undo(); e.currentTarget.blur(); });
  $('btn-hint').addEventListener('click', function (e) { showHint(); e.currentTarget.blur(); });
  $('btn-draw').addEventListener('click', function (e) { draw1(); e.currentTarget.blur(); });

  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  // ── schermata iniziale ──
  function refreshStart() {
    var sv = loadSave(), bc = $('btn-continue');
    if (sv) {
      var svLeft = sv.pyr.reduce(function (n, row) {
        return n + row.filter(Boolean).length;
      }, 0);
      bc.textContent = 'Continue ' + LEVELS[clamp(sv.level || 0, 0, 2)].label +
        ' — deal #' + (sv.gameNo || 1) + ', ' + svLeft + ' cards left, ' + (sv.score || 0) + ' pts';
      bc.classList.remove('hidden');
    } else bc.classList.add('hidden');
    $('deal-level').textContent = 'at ' + LEVELS[level].label + ' level';
    var st = store.get('stats', {}), parts = [];
    LEVELS.forEach(function (lv, i) {
      var cur = st['l' + i];
      if (cur && (cur.wins || cur.best)) parts.push(lv.label + ' best ' + cur.best + ' · ' + cur.wins + ' wins');
    });
    var played = store.get('played', 0);
    $('record').textContent = parts.length
      ? parts.join('  ·  ') + (played ? '  ·  Games: ' + played : '')
      : 'Tip: free the lower rows first — they uncover the most cards.';
  }
  [0, 1, 2].forEach(function (i) {
    $('btn-level-' + i).addEventListener('click', function () { freshGame(i, null, true); });
  });
  $('btn-continue').addEventListener('click', continueGame);
  $('deal-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = parseInt($('deal-input').value, 10);
    if (!n || n < 1 || n > 99999) {
      $('deal-level').textContent = 'enter a deal number from 1 to 99999';
      $('deal-input').focus();
      return;
    }
    freshGame(level, n, true);
  });

  // ── disposizioni per screenshot e prove ──
  function arrange(n) {
    suppressSave = true;
    level = 1;
    if (n === 4 || n === 5) {
      // 4: a una mossa dalla vittoria · 5: nessuna coppia più possibile
      gameNo = 4417; passes = 1; score = n === 4 ? 340 : 120;
      time = 150; history = []; sel = null; hintMark = null;
      flying = []; particles = []; floats = []; overKind = null; loseAt = 0;
      pyr = [];
      for (var r = 0; r < 7; r++) { pyr.push([]); for (var i = 0; i <= r; i++) pyr[r].push(null); }
      if (n === 4) {
        pyr[0][0] = { r: 13, s: 0 };
        stock = [{ r: 5, s: 1 }]; waste = [{ r: 8, s: 2 }];
      } else {
        pyr[5][0] = { r: 4, s: 0 }; pyr[5][1] = { r: 4, s: 1 };
        pyr[6][0] = { r: 2, s: 2 }; pyr[6][1] = { r: 3, s: 3 }; pyr[6][2] = { r: 2, s: 1 };
        stock = []; waste = [{ r: 5, s: 0 }]; passes = 3;
      }
      enterGame(); updateHud(); checkEnd();
      return;
    }
    var seeds = [0, 4417, 9001, 1503], steps = [0, 9, 20, 4], times = [0, 95, 241, 30];
    deal(seeds[n] || 4417);
    passes = 1; score = 0; time = times[n] || 0;
    history = []; sel = null; hintMark = null; flying = []; particles = []; floats = [];
    overKind = null; loseAt = 0;
    state = 'playing';
    for (var k = 0; k < (steps[n] || 0); k++) {
      var pair = bestPair();
      if (pair) remove(pair);
      else if (stock.length || canRecycle()) draw1();
      else break;
      if (overKind) break;
    }
    flying = []; particles = []; floats = []; hintMark = null; loseAt = 0;
    enterGame(); updateHud();
    if (n === 3) showHint();
  }
  window.__pyramid = {
    arrange: arrange,
    state: function () {
      return {
        state: state, level: level, gameNo: gameNo, passes: passes, score: score,
        time: Math.floor(time), overKind: overKind, left: left(),
        pyr: pyr.map(function (row) { return row.map(pack); }),
        stock: stock.map(pack), waste: waste.map(pack),
        history: history.length,
        pairs: allPairs().map(function (m) {
          return m.map(function (s) { return s.t === 'waste' ? 'w' : s.r + ',' + s.i; });
        }),
        hint: bestPair() ? bestPair().map(function (s) { return s.t === 'waste' ? 'w' : s.r + ',' + s.i; }) : null,
        dead: deadEnd(), sel: sel ? (sel.t === 'waste' ? 'w' : sel.r + ',' + sel.i) : null
      };
    },
    geo: function () {
      return { cw: geo.cw, ch: geo.ch, x0: geo.x0, y0: geo.y0, gap: geo.gap, step: geo.step, wide: geo.wide };
    },
    cardXY: function (r, i) {
      var p = posOf({ t: 'pyr', r: r, i: i });
      return { x: p.x + geo.cw / 2, y: p.y + geo.ch * 0.85 };
    },
    stockXY: function () { return { x: geo.stock.x + geo.cw / 2, y: geo.stock.y + geo.ch / 2 }; },
    wasteXY: function () { return { x: geo.waste.x + geo.cw / 2, y: geo.waste.y + geo.ch / 2 }; }
  };

  // ── avvio ──
  level = clamp(store.get('level', 1), 0, 2);
  deal(4417);
  passes = 1; score = 0; time = 0;
  history = []; sel = null; hintMark = null; flying = []; particles = []; floats = [];
  resize(); paintSound(); refreshStart(); updateHud();
  requestAnimationFrame(loop);
})();
