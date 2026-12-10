/* ============================================================
   BugBot 桌面宠物 —— 完整照搬 presentation-xjtlu02 的机器人引擎
   液态玻璃球 + GrokBot 53 状态表情 + 眼神跟随 + 真实眨眼 + 情绪流转
   桌面适配：全局鼠标跟随(IPC)、拖拽移动、前台应用检测→认真态、聊天联动
   ============================================================ */
(function () {
  'use strict';

  const api = window.bugbot || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- spring physics（照搬） ---------- */
  class Spring {
    constructor(value = 0, stiffness = 0.11, damping = 0.78) {
      this.value = value; this.target = value; this.velocity = 0;
      this.k = stiffness; this.d = damping;
    }
    set(target) { this.target = target; }
    snap(value) { this.value = value; this.target = value; this.velocity = 0; }
    step() {
      const force = (this.target - this.value) * this.k;
      this.velocity = (this.velocity + force) * this.d;
      this.value += this.velocity;
      return this.value;
    }
  }

  /* ---------- 真 3D 球渲染（照搬，庆祝转圈用） ---------- */
  const cvs3d = $('#orb-3d-canvas');
  const ctx3d = cvs3d ? cvs3d.getContext('2d') : null;
  const bellExpr = (x, c, w) => Math.exp(-Math.pow((x - c) / w, 2));
  function celebrateExpr(sp) {
    return {
      blink: Math.min(1, bellExpr(sp, 0.08, 0.020) + bellExpr(sp, 0.54, 0.020)),
      winkL: bellExpr(sp, 0.62, 0.024),
      surprise: bellExpr(sp, 0.45, 0.030)
    };
  }
  function smileEyePath(ctx, ex, eyeY, rx, ry) {
    ctx.beginPath();
    ctx.moveTo(ex - rx * 0.82, eyeY + ry * 0.58);
    ctx.bezierCurveTo(ex - rx * 1.02, eyeY + ry * 0.50, ex - rx * 1.05, eyeY - ry * 0.30, ex - rx * 0.72, eyeY - ry * 0.78);
    ctx.bezierCurveTo(ex - rx * 0.48, eyeY - ry * 1.18, ex + rx * 0.48, eyeY - ry * 1.18, ex + rx * 0.72, eyeY - ry * 0.78);
    ctx.bezierCurveTo(ex + rx * 1.05, eyeY - ry * 0.30, ex + rx * 1.02, eyeY + ry * 0.50, ex + rx * 0.82, eyeY + ry * 0.58);
    ctx.bezierCurveTo(ex + rx * 0.60, eyeY + ry * 0.66, ex + rx * 0.24, eyeY + ry * 0.60, ex + rx * 0.11, eyeY + ry * 0.24);
    ctx.bezierCurveTo(ex + rx * 0.07, eyeY - ry * 0.40, ex - rx * 0.07, eyeY - ry * 0.40, ex - rx * 0.11, eyeY + ry * 0.24);
    ctx.bezierCurveTo(ex - rx * 0.24, eyeY + ry * 0.60, ex - rx * 0.60, eyeY + ry * 0.66, ex - rx * 0.82, eyeY + ry * 0.58);
    ctx.closePath();
  }
  function drawOrb3D(sp) {
    if (!ctx3d || !cvs3d) return;
    const W = cvs3d.width, H = cvs3d.height;
    const cx = W / 2, cy = H / 2, R = W * 0.376;
    ctx3d.clearRect(0, 0, W, H);
    const theta = sp * 720 * Math.PI / 180;
    const body = ctx3d.createRadialGradient(cx - R * 0.34, cy - R * 0.36, R * 0.06, cx + R * 0.06, cy + R * 0.10, R * 1.18);
    body.addColorStop(0.00, '#ffffff'); body.addColorStop(0.34, '#fbfcfe');
    body.addColorStop(0.62, '#eef2f9'); body.addColorStop(0.84, '#dde4f1'); body.addColorStop(1.00, '#c6d0e3');
    ctx3d.save();
    ctx3d.beginPath(); ctx3d.arc(cx, cy, R, 0, Math.PI * 2);
    ctx3d.fillStyle = body; ctx3d.fill();
    ctx3d.clip();
    const shade = ctx3d.createLinearGradient(cx - R, cy, cx + R, cy);
    shade.addColorStop(0, 'rgba(150,166,196,0.05)'); shade.addColorStop(0.5, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(120,140,180,0.20)');
    ctx3d.fillStyle = shade; ctx3d.fillRect(cx - R, cy - R, R * 2, R * 2);
    const expr = celebrateExpr(sp);
    const lat = -0.20, lon0 = [-0.32, 0.32];
    const eyeRxBase = R * 0.165, eyeRyBase = R * 0.165, eyeY = cy + R * Math.sin(lat);
    for (let i = 0; i < 2; i++) {
      const lon = lon0[i] + theta;
      const cosLon = Math.cos(lon), sinLon = Math.sin(lon);
      const z = cosLon * Math.cos(lat);
      if (z <= 0.02) continue;
      const ex = cx + R * Math.cos(lat) * sinLon;
      const rx = Math.max(1.0, eyeRxBase * Math.abs(cosLon));
      const ry = eyeRyBase * (0.76 + 0.24 * z);
      const wink = i === 0 ? expr.winkL : 0;
      const blink = Math.min(1, expr.blink + wink);
      const surp = expr.surprise * (1 - blink);
      const aSmile = (1 - blink) * (1 - surp), aBlk = blink, aSurp = surp;
      const eg = ctx3d.createLinearGradient(ex, eyeY - ry * 1.2, ex, eyeY + ry * 0.7);
      eg.addColorStop(0, '#2b3449'); eg.addColorStop(0.55, '#171e2d'); eg.addColorStop(1, '#090d16');
      if (aSmile > 0.01) { ctx3d.save(); ctx3d.globalAlpha = aSmile; smileEyePath(ctx3d, ex, eyeY, rx, ry); ctx3d.fillStyle = eg; ctx3d.fill(); ctx3d.restore(); }
      if (aBlk > 0.01) {
        ctx3d.save(); ctx3d.globalAlpha = aBlk; ctx3d.beginPath();
        ctx3d.moveTo(ex - rx * 0.88, eyeY + ry * 0.16);
        ctx3d.quadraticCurveTo(ex, eyeY - ry * 0.62, ex + rx * 0.88, eyeY + ry * 0.16);
        ctx3d.lineWidth = ry * 0.34; ctx3d.lineCap = 'round'; ctx3d.strokeStyle = eg; ctx3d.stroke(); ctx3d.restore();
      }
      if (aSurp > 0.01) {
        ctx3d.save(); ctx3d.globalAlpha = aSurp; ctx3d.beginPath();
        ctx3d.ellipse(ex, eyeY, rx * 0.92, ry * 1.16, 0, 0, Math.PI * 2); ctx3d.fillStyle = eg; ctx3d.fill();
        ctx3d.beginPath(); ctx3d.ellipse(ex, eyeY + ry * 0.10, Math.max(0.9, rx * 0.24), ry * 0.52, 0, 0, Math.PI * 2);
        ctx3d.fillStyle = '#ffffff'; ctx3d.fill(); ctx3d.restore();
      }
    }
    ctx3d.restore();
    const gl = ctx3d.createRadialGradient(cx - R * 0.42, cy - R * 0.46, 0, cx - R * 0.42, cy - R * 0.46, R * 0.5);
    gl.addColorStop(0, 'rgba(255,255,255,0.92)'); gl.addColorStop(0.45, 'rgba(255,255,255,0.28)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx3d.save(); ctx3d.beginPath(); ctx3d.arc(cx, cy, R, 0, Math.PI * 2); ctx3d.clip();
    ctx3d.fillStyle = gl; ctx3d.fillRect(cx - R, cy - R, R * 2, R * 2); ctx3d.restore();
  }

  /* ---------- 时长常量（照搬） ---------- */
  const DIZZY_MS = 2200, SHAKE_MS = 900, WAKING_MS = 1600;
  const CELEBRATE_SPIN_MS = 3000;
  let dizzyUntil = 0, shakeUntil = 0, wakingUntil = 0, celebrateSpinFrom = 0;
  let spinCharge = 0; const SPIN_MS = 2000;
  let lastInteraction = performance.now();
  function markInteraction() { lastInteraction = performance.now(); }

  /* ---------- 眼睛 DOM（照搬） ---------- */
  const orbWrap = $('#orb-wrap');
  const orbX = new Spring(0, 0.07, 0.82), orbY = new Spring(0, 0.07, 0.82);
  const eL = { look: $('.eye-l .eye-look'), ball: $('#eyeball-l'), rim: $('#eye-rim-l'), clip: $('#eye-clip-ell-l'), white: $('#pupil-white-l'), pupil: $('#pupil-l'), art: $('#eye-art-l'), artClip: $('#eye-art-clippath-l'), artPupil: $('#art-pupil-l') };
  const eR = { look: $('.eye-r .eye-look'), ball: $('#eyeball-r'), rim: $('#eye-rim-r'), clip: $('#eye-clip-ell-r'), white: $('#pupil-white-r'), pupil: $('#pupil-r'), art: $('#eye-art-r'), artClip: $('#eye-art-clippath-r'), artPupil: $('#art-pupil-r') };
  const OPEN_RY = 38;
  /* 认证眼形：与网页版共用 grok-player 烘焙的真实 SVG 路径 */
  const GE = () => (typeof window !== 'undefined' ? window.GROK_EYES : null);
  let currentExpr = 'happy';
  function bakedEyeFor(name, now){
    if(!GE()) return null;
    let expr = name;
    if(name === 'confused' || name === 'dizzy' || name === 'shake') expr = Math.floor(now/850)%2 ? 'neutral' : 'confused';
    else if(name === 'idle' || name === 'drowsy' || name === 'bored' || name === 'standby') expr = Math.floor(now/2600)%4 === 1 ? 'squinted' : 'neutral';
    const baked = GE().get(expr);
    return baked ? { expr, baked, hasPupil: GE().hasPupil(expr) } : null;
  }
  const openL = new Spring(1, 0.16, 0.66), openR = new Spring(1, 0.16, 0.66);
  const gazeX = new Spring(0, 0.2, 0.66), gazeY = new Spring(0, 0.2, 0.66);
  const pupilScale = new Spring(1, 0.14, 0.72);
  const tilt = new Spring(0, 0.12, 0.78), eyeShiftY = new Spring(0, 0.12, 0.78);
  const followX = new Spring(0, 0.3, 0.68), followY = new Spring(0, 0.3, 0.68);
  let gazeProximity = 0;

  /* ---------- GrokBot 眨眼引擎（照搬真实参数） ---------- */
  const BLINK_CLOSE = 71, BLINK_HOLD = 33, BLINK_OPEN = 156, BLINK_OVER = 1.06;
  const BLINK_TOTAL = BLINK_CLOSE + BLINK_HOLD + BLINK_OPEN;
  const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
  let blink = null;
  function startBlink(double = false) {
    if (blink) return false;
    blink = { nextStart: performance.now(), baseL: openL.target, baseR: openR.target, double, second: false };
    return true;
  }
  function stepBlink(now) {
    if (now < blink.nextStart) return 1;
    const el = now - blink.nextStart;
    let f;
    if (el < BLINK_CLOSE) { const p = el / BLINK_CLOSE; f = 1 - p * p * (3 - 2 * p); }
    else if (el < BLINK_CLOSE + BLINK_HOLD) f = 0;
    else if (el < BLINK_TOTAL) { const p = (el - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN; f = easeOutCubic(p) + Math.sin(p * Math.PI) * (BLINK_OVER - 1) * 1.6; }
    else {
      if (blink.double && !blink.second) {
        blink.second = true; blink.nextStart = now + 95;
        blink.baseL = openL.target; blink.baseR = openR.target;
        return 1;
      }
      blink = null; return null;
    }
    return f;
  }

  /* ---------- 53 states（逐字照搬 grok-recipes.json） ---------- */
  const EXPR = {
    idle:          [1,    1,    0,    0,   1,    0,   0],
    listening:     [0.96, 0.96, 0,    0,   1.05, 0,   0],
    thinking:      [0.75, 0.75, 4,   -3,   1,    0,  -1],
    streaming:     [1,    1,    3,   -1,   1,    0,   0],
    searching:     [1.12, 1.12,-5,    0,   1,    0,   0],
    reading:       [0.82, 0.82, 2,    4,   0.95, 0,   2],
    working:       [0.12, 0.12, 0,    0,   0.9,  0,   0],
    coding:        [0.7,  0.7,  4,    2,   1,    0,   1],
    running:       [1.25, 1.25, 0,    0,   0.8,  0,   0],
    computing:     [1.15, 1.15, 0,   -2,   0.85, 8,   0],
    controlling:   [0.55, 0.55, 0,    0,   0.85, 0,   0],
    waiting:       [0.9,  0.9,  0,    1,   1,    0,   1],
    blocked:       [0.3,  0.3,  0,    2,   0.95,-6,   2],
    dizzy:         [0.05, 0.05, 0,    0,   1,    0,   0],
    finished:      [0.34, 0.34, 0,   -1,   1.1,  0,  -1],
    failed:        [0.6,  0.6,  0,    4,   0.85, 0,   3],
    sleeping:      [0.14, 0.14, 0,    2,   0.9,  0,   2],
    waking:        [1.3,  1.3,  0,   -2,   0.66, 0,  -1],
    happy:         [0.34, 0.34, 0,   -1,   1.1,  0,  -1],
    excited:       [1.15, 1.15, 0,   -2,   1.18, 0,  -1],
    laughing:      [0.24, 0.24, 0,   -1,   1.15, 0,   0],
    proud:         [0.78, 0.78,-2,   -2,   1.05,-3,   0],
    curious:       [1.12, 1.12, 3,    2,   1,    2,   0],
    playful:       [0.9,  0.9, -5,   -2,   1.1, -4,   0],
    shy:           [0.7,  0.7, -3,    3,   0.95, 0,   2],
    surprised:     [1.28, 1.28, 0,    0,   0.66, 0,   0],
    suspicious:    [0.5,  0.5,  5,   -1,   0.9, -6,   0],
    angry:         [0.44, 0.44, 0,    2,   0.92,-5,   1],
    confused:      [0.92, 0.92, 4,   -3,   1,    4,   0],
    sad:           [0.7,  0.7,  0,    4,   0.9,  0,   3],
    drowsy:        [0.24, 0.24, 0,    3,   0.95, 0,   2],
    bored:         [0.2,  0.2,  0,    2,   0.9,  0,   2],
    scared:        [1.25, 1.25,-4,   -3,   0.68, 0,  -1],
    celebrate:     [0.3,  0.3,  0,   -2,   1.15, 0,  -1],
    approving:     [0.85, 0.85, 0,   -1,   1.05, 0,   0],
    orbit:         [1,    1,    8,   -6,   1,    0,   0],
    radar:         [1,    1,   -9,    5,   1,    0,   0],
    progress:      [0.85, 0.85, 6,    6,   1,    0,   1],
    spawning:      [1.2,  1.2,  0,   -3,   0.72, 0,  -1],
    loading:       [0.9,  0.9,  7,   -6,   0.95, 0,   0],
    dictating:     [0.82, 0.82, 0,   -4,   1.02, 0,  -1],
    sending:       [1,    1,   11,    0,   1,    0,   0],
    receiving:     [1,    1,  -11,    0,   1,    0,   0],
    uploading:     [0.9,  0.9,  9,   -7,   0.95, 3,  -1],
    writing:       [0.88, 0.88, 5,    5,   1,    0,   1],
    alerting:      [1.25, 1.25, 0,    0,   0.7,  0,   0],
    bouncing:      [1.1,  1.1,  0,   -3,   1.1,  0,  -2],
    'powering-down':[0.12,0.12, 0,    2,   0.9,  0,   2],
    humming:       [0.95, 0.95, 0,    0,   1.05, 0,   0],
    notifying:     [1.15, 1.15, 0,   -2,   0.8,  0,  -1],
    dragging:      [1,    1,    6,    4,   1,    0,   0],
    logo:          [1,    1,    0,    0,   1,    0,   0],
    showcase:      [1.05, 1.05,-2,   -2,   1.12,-3,   0],
    turntable:     [1,    1,   10,   -5,   1,    0,   0],
    shake:         [0.58, 0.58, 0,    0,   0.92, 18,   0],
    /* 桌面新增：认真态——专注凝视、微眯、瞳孔略收，配合 focus-ring */
    focused:       [0.72, 0.72, 0,   -1,   1.08, 0,  -1],
    /* 逐帧参考 grokbot 新增：calm/inspecting/squinted（场景专用表情） */
    calm:          [1,    1,    0,    0,   1,    0,   0],
    inspecting:    [1.08, 1.08, 7,   -2,   1,    0,   0],
    squinted:      [0.42, 0.42, 0,    1,   0.98,-5,   1]
  };

  const ARRIVAL_POOL = ['happy', 'excited', 'laughing', 'humming', 'bouncing', 'spawning', 'showcase'];
  const READING_POOL = ['reading', 'working', 'coding', 'running', 'computing', 'controlling',
                        'streaming', 'progress', 'loading', 'dictating', 'sending',
                        'receiving', 'uploading', 'writing', 'notifying'];
  /* 闲时池：只放中性/自然表情。工作态（thinking/searching/writing 等）与
     装饰形态只在明确场景由 emote() 触发，不参与闲时随机轮换。 */
  /* 闲时池按被冷落时长分层（逐帧参考 grokbot 状态机） */
  const IDLE_POOL = ['happy', 'excited', 'laughing', 'proud', 'curious', 'inspecting',
                     'playful', 'surprised', 'celebrate', 'approving', 'idle'];
  const BORED_POOL = ['suspicious', 'angry', 'confused', 'sad', 'drowsy', 'bored', 'scared'];
  const BORED_EYE = { suspicious:'squinted', angry:'squinted', bored:'sleepy', scared:'surprised' };
  const TEASE_POOL = ['curious', 'playful', 'shy', 'suspicious', 'alerting'];
  /* 场景 → 表情映射（与网页版一致） */
  const SCENE_EXPR = {
    humming:'calm', notifying:'surprised', dragging:'surprised',
    progress:'progress', loading:'progress', writing:'writing', uploading:'uploading',
    coding:'coding', reading:'reading', working:'working', listening:'listening',
    running:'running', computing:'computing', controlling:'controlling',
    thinking:'thinking', searching:'searching', dictating:'dictating',
    sending:'sending', receiving:'receiving',
    dizzy:'dizzy', confused:'confused', sleeping:'sleeping', waking:'waking',
    success:'celebrate', surprise:'surprised', blocked:'blocked', happy:'happy',
    celebrating:'celebrate', approving:'approving', focused:'focused', idle:'idle'
  };
  let holdingUntil = 0, scene = 'arrival';
  let sceneLockUntil = 0; // 场景表情锁

  /* 表情装饰形态映射：writing 只保留感叹号；符号色随球色反转 */
  const FX_MAP = {
    thinking:'dots', processing:'dots',
    searching:'radar', radar:'radar', receiving:'radar', 'powering-down':'radar',
    writing:'bang', alerting:'bang',
    dictating:'wave', streaming:'wave',
    progress:'progress', loading:'progress', uploading:'upload', sending:'upload',
    celebrate:'blank', dizzy:'cross',
    orbit:'', bouncing:'', turntable:'', humming:'', calm:''
  };
  function applyExpression(name) {
    currentExpr = name;
    const e = EXPR[name] || EXPR.idle;
    openL.set(e[0]); openR.set(e[1]);
    gazeX.set(e[2]); gazeY.set(e[3]);
    pupilScale.set(e[4]); tilt.set(e[5]); eyeShiftY.set(e[6]);
    if (orbWrap) { const fxName = FX_MAP[name] || ''; if (fxName) orbWrap.dataset.fx = fxName; else delete orbWrap.dataset.fx; }
  }
  applyExpression('happy');

  let seed = (Date.now() ^ 0x9e3779b9) >>> 0;
  function rand01() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand01() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const decks = {};
  function drawFrom(pool, key) { if (!decks[key] || !decks[key].length) decks[key] = shuffle(pool); return decks[key].pop(); }

  function setMood(name) {
    if (orbWrap) orbWrap.dataset.mood = name;
    const ring = $('#focus-ring');
    if (ring) ring.style.opacity = name === 'focused' ? '1' : '0';
  }
  function isSequenceLocked() { return !!(orbWrap && /^(dizzy|shake|waking|celebrate|focused)$/.test(orbWrap.dataset.mood)); }
  function playExpression(name, hold = 2600) { applyExpression(name); holdingUntil = performance.now() + hold; }

  function enterDizzy(now) {
    spinCharge = 0; blink = null; dizzyUntil = now + DIZZY_MS; shakeUntil = 0; wakingUntil = 0;
    setMood('dizzy');
    playExpression('blocked', 420);
    // 头晕：dizzy(X眼) / confused 随机二选一
    const pick = Math.random() < .5 ? 'dizzy' : 'confused';
    setTimeout(() => { if (orbWrap && orbWrap.dataset.mood === 'dizzy') playExpression(pick, DIZZY_MS - 420); }, 420);
  }

  /* ---------- 场景轮换（照搬，桌面无 modal，简化） ---------- */
  setInterval(() => {
    const now = performance.now();
    if (now < holdingUntil || now < sceneLockUntil) return;
    if (orbWrap && /^(bored|dizzy|shake|waking|celebrate|focused)$/.test(orbWrap.dataset.mood)) return;
    if (scene === 'arrival') { applyExpression(drawFrom(ARRIVAL_POOL, 'arrival')); holdingUntil = now + 2400 + rand01() * 1400; }
    else { applyExpression(drawFrom(IDLE_POOL, 'idle')); holdingUntil = now + 2800 + rand01() * 2600; }
  }, 900);

  /* ---------- 情绪状态机（逐帧照搬 grokbot 状态机 + 认真态） ----------
     5min 负面情绪随机 / 30min 待机 / 35min 睡眠 / 摇醒 waking→idle 1.6s */
  const T_BORED = 5*60*1000, T_STANDBY = 30*60*1000, T_SLEEP = 35*60*1000;
  function applyMoodExpression(name) { playExpression(BORED_EYE[name] || name, 1e9); }
  setInterval(() => {
    if (!orbWrap) return;
    const mood = orbWrap.dataset.mood;
    if (mood === 'focused') return;                    // 认真态由 front-state 控制，锁定
    const now = performance.now(), away = now - lastInteraction;
    if (mood === 'dizzy' && now >= dizzyUntil) { setMood('shake'); shakeUntil = now + SHAKE_MS; playExpression('shake', SHAKE_MS); return; }
    if (mood === 'shake') { if (now >= shakeUntil) { setMood('waking'); wakingUntil = now + WAKING_MS; playExpression('waking', WAKING_MS); scene = 'idle'; } return; }
    if (mood === 'waking') {
      if (now >= wakingUntil) { setMood('happy'); scene = 'idle'; applyExpression('surprised'); holdingUntil = now + 1600; setTimeout(()=>{ if(orbWrap && orbWrap.dataset.mood==='happy') applyExpression('idle'); },1600); }
      return;
    }
    if (now < dizzyUntil) return;
    if (away >= T_SLEEP && mood !== 'sleeping') { setMood('sleeping'); applyExpression('sleeping'); return; }
    if (away >= T_STANDBY && mood !== 'standby') { setMood('standby'); applyExpression('idle'); return; }
    if (away >= T_BORED && mood !== 'bored') { setMood('bored'); applyMoodExpression(drawFrom(BORED_POOL, 'bored')); return; }
    if (away < T_BORED && mood === 'bored') { setMood('happy'); scene = 'arrival'; holdingUntil = now + 600; }
  }, 700);

  /* ---------- 自然眨眼（照搬） ---------- */
  function scheduleBlink() {
    setTimeout(() => {
      if (!(orbWrap && orbWrap.dataset.mood === 'focused')) startBlink(Math.random() < 0.22);
      scheduleBlink();
    }, (performance.now() - lastInteraction > 6000) ? 5000 + Math.random() * 10000 : 2400 + Math.random() * 3200);
  }
  scheduleBlink();

  /* ---------- 桌面适配：全局鼠标跟随（IPC 轮询） ---------- */
  let winBounds = null, cursorPoint = null;
  async function pollCursor() {
    if (typeof api.cursor === 'function') {
      try {
        const r = await api.cursor();
        if (r && r.point && r.bounds) {
          cursorPoint = r.point; winBounds = r.bounds;
          const cx = winBounds.x + winBounds.width / 2;
          const cy = winBounds.y + winBounds.height / 2;
          const nx = clamp((cursorPoint.x - cx) / (winBounds.width * 0.42), -1, 1);
          const ny = clamp((cursorPoint.y - cy) / (winBounds.height * 0.42), -1, 1);
          const dist = Math.hypot(cursorPoint.x - cx, cursorPoint.y - cy);
          const reach = winBounds.width * 0.95;
          gazeProximity = clamp(1 - (dist - reach * 0.45) / (reach * 0.55), 0, 1);
          followX.set(nx * 15 * gazeProximity);
          followY.set(ny * 14 * gazeProximity);
          orbX.set(nx * 6 * gazeProximity);
          orbY.set(ny * 5 * gazeProximity);
          // 高速甩动累计 → 头晕（照搬阈值）
          const now = performance.now();
          const dt = Math.max(10, now - (pollCursor._lt || now));
          const distMove = Math.hypot(cursorPoint.x - (pollCursor._lx || cursorPoint.x), cursorPoint.y - (pollCursor._ly || cursorPoint.y));
          const speed = distMove / dt;
          const inCycle = orbWrap && /^(dizzy|shake|waking)$/.test(orbWrap.dataset.mood);
          if (speed > 0.45 && !inCycle) { spinCharge = Math.min(SPIN_MS, spinCharge + dt); if (spinCharge >= SPIN_MS) enterDizzy(now); }
          else if (!inCycle) spinCharge = Math.max(0, spinCharge - dt * 0.9);
          pollCursor._lt = now; pollCursor._lx = cursorPoint.x; pollCursor._ly = cursorPoint.y;
          if (gazeProximity > 0.05) markInteraction();
        }
      } catch (_) {}
    }
    setTimeout(pollCursor, 40);
  }
  pollCursor();

  /* ---------- 桌面适配：拖拽（区分点击/拖动） ---------- */
  let dragging = false, dragMoved = false, dragStart = null;
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true; dragMoved = false;
    dragStart = { x: e.clientX, y: e.clientY };
    if (typeof api.invoke === 'function') api.invoke('pet:bounds').then((b) => { dragStart.win = b; }).catch(() => {});
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging || !dragStart || !dragStart.win) return;
    const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      if (!dragMoved) { dragMoved = true; setMood('happy'); playExpression('dragging', 1200); }
      const nx = dragStart.win.x + dx, ny = dragStart.win.y + dy;
      if (typeof api.invoke === 'function') api.invoke('pet:move', { x: nx, y: ny });
    }
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    if (dragMoved) { markInteraction(); }
    else if (typeof api.invoke === 'function') { api.invoke('pet:click'); }  // 左键点击 → 四选项菜单
  });

  /* ---------- 桌面适配：前台应用检测 → 认真态 ---------- */
  if (typeof api.on === 'function') {
    api.on('front-state', (state) => {
      if (state === 'busy') {
        if (!isSequenceLocked() || orbWrap.dataset.mood !== 'focused') { setMood('focused'); playExpression('focused', 1e9); }
      } else {
        if (orbWrap && orbWrap.dataset.mood === 'focused') { setMood('happy'); holdingUntil = 0; scene = 'idle'; }
      }
    });
  }

  /* ---------- 桌面适配：聊天窗口请求表情（场景语义） ---------- */
  if (typeof api.on === 'function') {
    api.on('pet:emote', (data) => {
      // 兼容字符串、对象、以及场景名：'thinking' / { mood:'thinking', hold:3000 } / { scene:'success' }
      let key = null, hold = 2600;
      if (typeof data === 'string') key = data;
      else if (data && typeof data === 'object') {
        key = data.scene || data.mood || data.expr || data.expression;
        if (Number.isFinite(data.hold)) hold = data.hold;
      }
      if (key) {
        if (key === 'serious') key = 'focused';
        // 场景名 → 具体表情；也允许直接传表情名
        let name = SCENE_EXPR[key] || (EXPR[key] ? key : null) || key;
        if (key === 'dizzy' || name === 'dizzy') name = Math.random() < .5 ? 'dizzy' : 'confused'; // 随机二选一
        setMood(isSequenceLocked() ? orbWrap.dataset.mood : 'happy');
        playExpression(name, hold);
        sceneLockUntil = performance.now() + hold;
        lastInteraction = performance.now();
      }
    });
    /* 球体颜色切换：白球 ↔ 黑球（符号色随球色反转） */
    api.on('pet:ball-color', (data) => {
      const dark = (typeof data === 'object' && data) ? !!data.dark : !!data;
      if (!orbWrap) return;
      if (dark) orbWrap.dataset.ball = 'dark'; else delete orbWrap.dataset.ball;
    });
  }

  /* ---------- 庆祝（彩蛋：连续点击 5 次） ---------- */
  let clickBurst = 0, clickBurstT = 0;
  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    const now = performance.now();
    if (now - clickBurstT < 900) clickBurst++; else clickBurst = 1;
    clickBurstT = now;
    if (clickBurst >= 5) {
      clickBurst = 0;
      setMood('celebrate'); playExpression('celebrate', CELEBRATE_SPIN_MS + 400);
      if (!reduced) celebrateSpinFrom = performance.now();
      if (orbWrap) orbWrap.dataset.spinning = 'true';
      setTimeout(() => { celebrateSpinFrom = 0; if (orbWrap) delete orbWrap.dataset.spinning; setMood('happy'); }, CELEBRATE_SPIN_MS);
    }
  });

  /* ---------- 悬停逗弄（照搬） ---------- */
  let hover = { x: -999, y: -999, t: 0 }, hoverCurious = false;
  window.addEventListener('mousemove', (e) => {
    if (Math.hypot(e.clientX - hover.x, e.clientY - hover.y) > 9) { hover = { x: e.clientX, y: e.clientY, t: performance.now() }; hoverCurious = false; }
  }, { passive: true });
  setInterval(() => {
    if (!orbWrap || hoverCurious || isSequenceLocked()) return;
    const now = performance.now();
    if (now - hover.t < 700) return;
    const r = orbWrap.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (Math.hypot(hover.x - cx, hover.y - cy) > r.width * 0.9) return;
    hoverCurious = true; lastInteraction = now; setMood('happy');
    playExpression(drawFrom(TEASE_POOL, 'tease'), 1700);
    startBlink(true);
  }, 220);

  /* ---------- updateLights（照搬） ---------- */
  function updateLights() {
    const gl = $('#glass-light'), ol = $('#orb-light');
    const nx = cursorPoint && winBounds ? clamp((cursorPoint.x - (winBounds.x + winBounds.width / 2)) / (winBounds.width || 1), -1, 1) : 0;
    const ny = cursorPoint && winBounds ? clamp((cursorPoint.y - (winBounds.y + winBounds.height / 2)) / (winBounds.height || 1), -1, 1) : 0;
    if (gl) { gl.setAttribute('x', String(180 + nx * 150)); gl.setAttribute('y', String(90 + ny * 120)); }
    if (ol) { ol.setAttribute('x', String(140 + nx * 130)); ol.setAttribute('y', String(80 + ny * 110)); }
  }
  setInterval(updateLights, 100);

  /* ---------- 主动画循环（照搬核心） ---------- */
  const t0 = performance.now();
  function frame(now) {
    const t = (now - t0) / 1000;
    if (orbWrap) {
      const breathe = Math.sin(t * 1.1) * 3;
      let wobble = 0, shakeX = 0;
      if (now < dizzyUntil) wobble = Math.sin(t * 16) * 4.5;
      else if (orbWrap.dataset.mood === 'shake') {
        const p = clamp((shakeUntil - now) / SHAKE_MS, 0, 1);
        wobble = Math.sin(t * 26) * 15 * p; shakeX = Math.sin(t * 22) * 26 * p;
      }
      let spinning = false;
      if (celebrateSpinFrom) {
        const sp = clamp((now - celebrateSpinFrom) / CELEBRATE_SPIN_MS, 0, 1);
        if (sp >= 1) { celebrateSpinFrom = 0; if (orbWrap) delete orbWrap.dataset.spinning; }
        else { const e = sp < 0.5 ? 4 * sp * sp * sp : 1 - Math.pow(-2 * sp + 2, 3) / 2; drawOrb3D(e); spinning = true; }
      }
      orbWrap.style.transform = `translate3d(${(orbX.step() + shakeX).toFixed(2)}px, ${(orbY.step() + breathe).toFixed(2)}px, 0) rotate(${(orbX.value * 0.35 + wobble).toFixed(2)}deg)`;
      if (spinning) { /* 3D canvas 接管显示 */ }
    }
    {
      let ol, orr, blinkF = null;
      if (blink) {
        const f = stepBlink(now); blinkF = f;
        if (f == null) { ol = clamp(openL.step(), 0.04, 1.3); orr = clamp(openR.step(), 0.04, 1.3); }
        else { ol = clamp(blink.baseL * f, 0.04, 1.4); orr = clamp(blink.baseR * f, 0.04, 1.4); openL.value = ol; openR.value = orr; }
      } else { ol = clamp(openL.step(), 0.04, 1.3); orr = clamp(openR.step(), 0.04, 1.3); }
      const ryL = OPEN_RY * ol, ryR = OPEN_RY * orr;
      eL.ball.setAttribute('ry', ryL.toFixed(2)); eL.rim.setAttribute('ry', ryL.toFixed(2)); eL.clip.setAttribute('ry', ryL.toFixed(2));
      eR.ball.setAttribute('ry', ryR.toFixed(2)); eR.rim.setAttribute('ry', ryR.toFixed(2)); eR.clip.setAttribute('ry', ryR.toFixed(2));
      const ps = clamp(pupilScale.step(), 0.6, 1.35);
      const tx = tilt.step(), sy = eyeShiftY.step();
      const exprWeight = 1 - gazeProximity;
      const driftX = (Math.sin(t * 0.83) * 0.5 + Math.sin(t * 1.71) * 0.28) * exprWeight;
      const driftY = (Math.cos(t * 0.71) * 0.42 + Math.cos(t * 1.33) * 0.22) * exprWeight;
      const gx = clamp(gazeX.value, -12, 12) * exprWeight + followX.step() + driftX;
      const gy = clamp(gazeY.value, -12, 12) * exprWeight + followY.step() + driftY;
      const maxX = 15, maxY = Math.max(2, Math.min(ryL, ryR) - 17);
      const px = clamp(gx, -maxX, maxX), py = clamp(gy, -maxY, maxY);
      // 烘焙认证眼形静态保持 scaleY=1；只在真实眨眼时闭合，避免竖瞳被表情 open 值压扁
      let artOpenL = 1, artOpenR = 1;
      if (blinkF != null) { artOpenL = clamp(blinkF, 0.04, 1.4); artOpenR = clamp(blinkF, 0.04, 1.4); }
      if (eL.look) eL.look.style.transform = `translateY(${sy.toFixed(2)}px) scaleY(${artOpenL.toFixed(3)})`;
      if (eR.look) eR.look.style.transform = `translateY(${sy.toFixed(2)}px) scaleY(${artOpenR.toFixed(3)})`;
      if (eL.pupil) eL.pupil.style.transform = `translate(${px.toFixed(2)}px, ${py.toFixed(2)}px) scale(${ps.toFixed(3)})`;
      if (eR.pupil) eR.pupil.style.transform = `translate(${px.toFixed(2)}px, ${py.toFixed(2)}px) scale(${ps.toFixed(3)})`;
      // 认证眼形：写入 grok-player 烘焙的真实路径（眨眼缩放已由 look 的 scaleY 完成）
      const art = bakedEyeFor(currentExpr, now);
      if (art && eL.art && eR.art) {
        const baked = art.baked;
        eL.art.setAttribute('d', baked.l); eR.art.setAttribute('d', baked.r);
        if (eL.artClip) eL.artClip.setAttribute('d', baked.l);
        if (eR.artClip) eR.artClip.setAttribute('d', baked.r);
        const pl = baked.pupils && baked.pupils[0], pr = baked.pupils && baked.pupils[1];
        const shiftX = clamp(px, -9, 9) * 0.55;
        if (eL.artPupil) { if (pl) { eL.artPupil.setAttribute('x', (pl.x + shiftX).toFixed(1)); eL.artPupil.setAttribute('y', pl.y.toFixed(1)); eL.artPupil.setAttribute('width', pl.w); eL.artPupil.setAttribute('height', pl.h); } eL.artPupil.style.opacity = art.hasPupil ? '1' : '0'; }
        if (eR.artPupil) { if (pr) { eR.artPupil.setAttribute('x', (pr.x + shiftX).toFixed(1)); eR.artPupil.setAttribute('y', pr.y.toFixed(1)); eR.artPupil.setAttribute('width', pr.w); eR.artPupil.setAttribute('height', pr.h); } eR.artPupil.style.opacity = art.hasPupil ? '1' : '0'; }
        const key = 'grok-' + art.expr;
        if (orbWrap && orbWrap.dataset.eyeart !== key) orbWrap.dataset.eyeart = key;
      } else if (orbWrap && orbWrap.dataset.eyeart) delete orbWrap.dataset.eyeart;
    }
    const starOrbit = $('#star-orbit');
    if (starOrbit) starOrbit.style.animationDuration = (now < dizzyUntil) ? '0.55s' : '1.1s';
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 调试接口
  window.__bugbot = {
    emote: (name) => { setMood('happy'); playExpression(name, 2600); },
    expressionCount: Object.keys(EXPR).length,
    getMood: () => orbWrap && orbWrap.dataset.mood
  };
})();
