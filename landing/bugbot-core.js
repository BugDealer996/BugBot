/* ============================================================
   BugBot Core —— 网页版与桌面版共享的纯逻辑层

   设计目标：
   1. 高内聚：表情数据、时长常量、弹簧物理、眨眼引擎、眼形渲染都在这里。
   2. 低耦合：不碰 DOM 事件、不碰 IPC、不碰业务窗口；只接收参数并返回结果。
   3. 单一事实源：EXPR / SCENE_EXPR / FX_MAP 只在本文件定义一次。
      网页版 landing/bugbot-core.js 由 scripts/sync-core.js 从此文件同步生成。

   使用方式：
   <script src="../src/shared/bugbot-core.js"></script>   （桌面）
   <script src="bugbot-core.js"></script>                  （网页，自动生成副本）
   然后读取 window.BugBotCore。
   ============================================================ */
(function (root) {
  'use strict';

  var clamp = function (v, min, max) { return Math.min(max, Math.max(min, v)); };
  var easeOutCubic = function (p) { return 1 - Math.pow(1 - p, 3); };

  /* ---------------- 弹簧物理 ---------------- */
  class Spring {
    constructor(value = 0, stiffness = 0.11, damping = 0.78) {
      this.value = value;
      this.target = value;
      this.velocity = 0;
      this.k = stiffness;
      this.d = damping;
    }
    set(target) { this.target = target; return this; }
    snap(value) { this.value = value; this.target = value; this.velocity = 0; return this; }
    step() {
      var force = (this.target - this.value) * this.k;
      this.velocity = (this.velocity + force) * this.d;
      this.value += this.velocity;
      return this.value;
    }
    /* 是否已收敛到目标：用于静止帧跳过 DOM 写入，避免无谓重绘 */
    isSettled(eps) {
      var e = eps == null ? 0.01 : eps;
      return Math.abs(this.target - this.value) < e && Math.abs(this.velocity) < e;
    }
  }

  /* ---------------- 时长与几何常量 ---------------- */
  const TIMING = Object.freeze({
    DIZZY_MS: 2200,
    SHAKE_MS: 900,
    WAKING_MS: 1600,
    CELEBRATE_MS: 3000,
    SPIN_CHARGE_MS: 2000,
    T_BORED: 5 * 60 * 1000,
    T_STANDBY: 30 * 60 * 1000,
    T_SLEEP: 35 * 60 * 1000,
    BLINK_IDLE_MIN: 5000,
    BLINK_IDLE_SPAN: 10000,
    BLINK_ACTIVE_MIN: 2400,
    BLINK_ACTIVE_SPAN: 3200,
    DOUBLE_BLINK_GAP: 95
  });

  const BLINK = Object.freeze({
    CLOSE: 71,
    HOLD: 33,
    OPEN: 156,
    OVER: 1.06,
    TOTAL: 71 + 33 + 156
  });

  const EYE_OPEN_RY = 38;
  const EYE_PUPIL_MAX_X = 15;

  /* ---------------- 53 状态表情（照搬 grok-recipes.json） ----------------
     每项：[左眼开合, 右眼开合, 视线X, 视线Y, 瞳孔缩放, 倾斜, 眼睛Y偏移] */
  const EXPR = Object.freeze({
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
    'powering-down': [0.12,0.12, 0,   2,   0.9,  0,   2],
    humming:       [0.95, 0.95, 0,    0,   1.05, 0,   0],
    notifying:     [1.15, 1.15, 0,   -2,   0.8,  0,  -1],
    dragging:      [1,    1,    6,    4,   1,    0,   0],
    logo:          [1,    1,    0,    0,   1,    0,   0],
    showcase:      [1.05, 1.05,-2,   -2,   1.12,-3,   0],
    turntable:     [1,    1,   10,   -5,   1,    0,   0],
    shake:         [0.58, 0.58, 0,    0,   0.92,18,   0],
    focused:       [0.72, 0.72, 0,   -1,   1.08, 0,  -1],
    calm:          [1,    1,    0,    0,   1,    0,   0],
    inspecting:    [1.08, 1.08, 7,   -2,   1,    0,   0],
    squinted:      [0.42, 0.42, 0,    1,   0.98,-5,   1]
  });

  /* ---------------- 表情池：闲时不混入工作态与装饰态 ---------------- */
  const POOLS = Object.freeze({
    ARRIVAL: Object.freeze(['happy', 'excited', 'laughing', 'humming', 'bouncing', 'spawning', 'showcase']),
    IDLE: Object.freeze(['happy', 'excited', 'laughing', 'proud', 'curious', 'inspecting',
                         'playful', 'surprised', 'celebrate', 'approving', 'idle']),
    BORED: Object.freeze(['suspicious', 'angry', 'confused', 'sad', 'drowsy', 'bored', 'scared']),
    TEASE: Object.freeze(['curious', 'playful', 'shy', 'suspicious', 'alerting'])
  });

  const BORED_EYE = Object.freeze({
    suspicious: 'squinted',
    angry: 'squinted',
    bored: 'sleepy',
    scared: 'surprised'
  });

  /* ---------------- 场景 → 表情（不做随机混用） ---------------- */
  const SCENE_EXPR = Object.freeze({
    // 生活场景
    humming:    'calm',
    notifying:  'notifying',  /* 认证 face 同为 surprised；差异由 POSE 体态体现 */
    dragging:   'dragging',
    progress:   'progress',
    loading:    'progress',
    writing:    'writing',
    uploading:  'uploading',
    // 工作场景
    coding:     'coding',
    reading:    'reading',
    working:    'working',
    listening:  'listening',
    running:    'running',
    computing:  'computing',
    controlling:'controlling',
    // 状态
    thinking:   'thinking',
    searching:  'searching',
    dictating:  'dictating',
    sending:    'sending',
    receiving:  'receiving',
    dizzy:      'dizzy',
    confused:   'confused',
    sleeping:   'sleeping',
    waking:     'waking',
    success:    'celebrate',
    surprise:   'surprised',
    blocked:    'blocked',
    happy:      'happy',
    celebrating:'celebrate',
    approving:  'approving',
    focused:    'focused',
    idle:       'idle'
  });

  /* ---------------- 装饰符号态 ----------------
     writing 只保留感叹号；celebrate 用纯黑 Canvas 圆表达，不能露出 blank 黑点。 */
  const FX_MAP = Object.freeze({
    thinking: 'dots', processing: 'dots',
    searching: 'radar', radar: 'radar', receiving: 'radar', 'powering-down': 'radar',
    writing: 'bang', alerting: 'bang',
    dictating: 'wave', streaming: 'wave',
    progress: 'progress', loading: 'progress', uploading: 'upload', sending: 'upload',
    dizzy: '',
    celebrate: '', orbit: '', bouncing: '', turntable: '', humming: '', calm: ''
  });

  /* ---------------- 体态动画参数（同一张脸，不同动作） ----------------
     Grok 认证中 notifying / dragging 的 face 都是 surprised；
     区别不在眼形，而在身体动作：通知是「抬头一惊 + 轻微上浮」，
     拖拽是「顺着拖动方向侧倾 + 挤压 + 松手回弹」。
     只放纯数据，弹簧插值交给两端平台层，保证桌面/网页表现一致。 */
  const POSE = Object.freeze({
    notifying: Object.freeze({ tilt: -8,  liftY: -10, scaleX: 1,     scaleY: 1.06, hold: 1100 }),
    dragging:  Object.freeze({ tilt: 14,  liftY: 3,   scaleX: 1.05,  scaleY: 0.92, hold: 0 })
  });
  function poseFor(name) { return POSE[name] || null; }

  /* ---------------- 随机数与不重复抽牌 ---------------- */
  function createRng(seed) {
    var state = ((typeof seed === 'number' ? seed : (Date.now() ^ 0x9e3779b9)) >>> 0);
    var decks = Object.create(null);
    function next() {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    }
    function shuffle(arr) {
      var a = arr.slice();
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(next() * (i + 1));
        var t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    }
    function draw(pool, key) {
      if (!decks[key] || !decks[key].length) decks[key] = shuffle(pool);
      return decks[key].pop();
    }
    function reset() { decks = Object.create(null); }
    return { next: next, shuffle: shuffle, draw: draw, reset: reset };
  }

  /* ---------------- 眨眼引擎 ----------------
     只负责算闭合系数，不读 DOM、不读弹簧；baseL/baseR 由调用方传入。 */
  class BlinkEngine {
    constructor() { this.blink = null; }

    start(now, baseL = 1, baseR = 1, double = false) {
      if (this.blink) return false;
      this.blink = { nextStart: now, baseL: baseL, baseR: baseR, double: !!double, second: false };
      return true;
    }

    cancel() { this.blink = null; }

    step(now) {
      var b = this.blink;
      if (!b) return null;
      if (now < b.nextStart) return 1;
      var el = now - b.nextStart;
      var f;
      if (el < BLINK.CLOSE) {
        var p = el / BLINK.CLOSE;
        f = 1 - p * p * (3 - 2 * p);
      } else if (el < BLINK.CLOSE + BLINK.HOLD) {
        f = 0;
      } else if (el < BLINK.TOTAL) {
        var q = (el - BLINK.CLOSE - BLINK.HOLD) / BLINK.OPEN;
        f = easeOutCubic(q) + Math.sin(q * Math.PI) * (BLINK.OVER - 1) * 1.6;
      } else {
        if (b.double && !b.second) {
          b.second = true;
          b.nextStart = now + TIMING.DOUBLE_BLINK_GAP;
          b.baseL = 1;
          b.baseR = 1;
          return 1;
        }
        this.blink = null;
        return null;
      }
      return f;
    }
  }

  /* ---------------- 场景解析 ---------------- */
  function resolveSceneExpression(key) {
    if (!key) return null;
    if (key === 'serious') key = 'focused';
    var name = SCENE_EXPR[key] || (EXPR[key] ? key : null);
    if (!name) return null;
    // 头晕只走一种表情，避免来回切换造成"专场"式闪烁
    return name;
  }

  /* ---------------- 装饰态写入 ---------------- */
  function applyFx(wrap, name) {
    if (!wrap) return '';
    var fx = FX_MAP[name] || '';
    if (fx) wrap.dataset.fx = fx;
    else delete wrap.dataset.fx;
    return fx;
  }

  /* ---------------- 烘焙眼形：Grok 原版 SVG 路径 ----------------
     静态路径已经是完整形状，外部只能按「真实眨眼系数」纵向压缩，
     不能按 EXPR 的 open 值再压一次，否则竖瞳会被压成横线。 */
  function bakedEyeFor(name, now, eyes) {
    var GE = eyes || root.GROK_EYES;
    if (!GE || typeof GE.get !== 'function') return null;
    var expr = name;
    if (name === 'dizzy') {
      // 头晕固定为八字眼，配合 CSS 向内旋成蝴蝶结；不再闪回中性眼
      expr = 'confused';
    } else if (name === 'dragging' || name === 'notifying') {
      // 两者沿用认证 surprised 眼形，差异只在 POSE 体态，不私改 SVG 路径
      expr = 'surprised';
    } else if (name === 'confused' || name === 'shake') {
      expr = Math.floor(now / 850) % 2 ? 'neutral' : 'confused';
    } else if (name === 'idle' || name === 'drowsy' || name === 'bored' || name === 'standby') {
      expr = Math.floor(now / 2600) % 4 === 1 ? 'squinted' : 'neutral';
    }
    var baked = GE.get(expr);
    if (!baked) return null;
    return {
      expr: expr,
      baked: baked,
      hasPupil: typeof GE.hasPupil === 'function' ? !!GE.hasPupil(expr) : false
    };
  }

  /* ---------------- 底层备用椭圆 / 瞳孔渲染 ----------------
     性能：脏检查缓存。SVG 属性赋值即使值不变也会触发重绘；
     静止帧（弹簧收敛、无眨眼）时值完全相同，跳过写入即可消除无谓的
     布局/光栅化——这是桌宠常态掉帧的主因之一。 */
  var geomCache = {};
  function setAttrIfChanged(el, attr, value, key) {
    if (!el) return;
    if (geomCache[key] === value) return;
    geomCache[key] = value;
    el.setAttribute(attr, value);
  }
  function setStyleIfChanged(el, prop, value, key) {
    if (!el) return;
    if (geomCache[key] === value) return;
    geomCache[key] = value;
    el.style[prop] = value;
  }
  function renderEyeGeometry(left, right, state) {
    var ol = state.ol, orr = state.orr;
    var ryL = EYE_OPEN_RY * ol, ryR = EYE_OPEN_RY * orr;
    var sL = ryL.toFixed(2), sR = ryR.toFixed(2);
    if (left) {
      setAttrIfChanged(left.ball, 'ry', sL, 'l.ball.ry');
      setAttrIfChanged(left.rim, 'ry', sL, 'l.rim.ry');
      setAttrIfChanged(left.clip, 'ry', sL, 'l.clip.ry');
    }
    if (right) {
      setAttrIfChanged(right.ball, 'ry', sR, 'r.ball.ry');
      setAttrIfChanged(right.rim, 'ry', sR, 'r.rim.ry');
      setAttrIfChanged(right.clip, 'ry', sR, 'r.clip.ry');
    }
    var ps = clamp(state.ps, 0.6, 1.35);
    var sy = state.sy || 0;
    var px = clamp(state.px, -EYE_PUPIL_MAX_X, EYE_PUPIL_MAX_X);
    var py = state.py;
    var artOpenL = state.blinkF == null ? 1 : clamp(state.blinkF, 0.04, 1.4);
    var lookL = 'translateY(' + sy.toFixed(2) + 'px) scaleY(' + artOpenL.toFixed(3) + ')';
    var pupL = 'translate(' + px.toFixed(2) + 'px,' + py.toFixed(2) + 'px) scale(' + ps.toFixed(3) + ')';
    if (left) {
      setStyleIfChanged(left.look, 'transform', lookL, 'l.look.t');
      setStyleIfChanged(left.pupil, 'transform', pupL, 'l.pupil.t');
    }
    if (right) {
      setStyleIfChanged(right.look, 'transform', lookL, 'r.look.t');
      setStyleIfChanged(right.pupil, 'transform', pupL, 'r.pupil.t');
    }
  }

  /* ---------------- 烘焙眼形渲染 ---------------- */
  function renderEyeArt(left, right, wrap, art, px) {
    if (!art || !art.baked || !left || !right) return null;
    var baked = art.baked;
    // 路径 d 只在表情切换时变化：脏检查避免每帧重写（重写会触发整条滤镜链重算）
    setAttrIfChanged(left.art, 'd', baked.l, 'l.art.d');
    setAttrIfChanged(right.art, 'd', baked.r, 'r.art.d');
    setAttrIfChanged(left.artClip, 'd', baked.l, 'l.artClip.d');
    setAttrIfChanged(right.artClip, 'd', baked.r, 'r.artClip.d');

    var shiftX = clamp(px, -9, 9) * 0.55;
    var op = art.hasPupil ? '1' : '0';
    setStyleIfChanged(left.artPupil, 'opacity', op, 'l.artPupil.op');
    setStyleIfChanged(right.artPupil, 'opacity', op, 'r.artPupil.op');
    [[left, baked.pupils && baked.pupils[0], 'l'], [right, baked.pupils && baked.pupils[1], 'r']].forEach(function (pair) {
      var eye = pair[0], pupil = pair[1], side = pair[2];
      if (!eye || !eye.artPupil || !pupil) return;
      setAttrIfChanged(eye.artPupil, 'x', (pupil.x + shiftX).toFixed(1), side + '.artPupil.x');
      setAttrIfChanged(eye.artPupil, 'y', pupil.y, side + '.artPupil.y');
      setAttrIfChanged(eye.artPupil, 'width', pupil.w, side + '.artPupil.w');
      setAttrIfChanged(eye.artPupil, 'height', pupil.h, side + '.artPupil.h');
    });

    if (wrap) {
      var key = 'grok-' + art.expr;
      if (wrap.dataset.eyeart !== key) wrap.dataset.eyeart = key;
    }
    return art;
  }

  /* ---------------- 逻辑层导出 ---------------- */
  root.BugBotCore = {
    version: 2,
    clamp: clamp,
    Spring: Spring,
    BlinkEngine: BlinkEngine,
    TIMING: TIMING,
    BLINK: BLINK,
    EYE_OPEN_RY: EYE_OPEN_RY,
    EYE_PUPIL_MAX_X: EYE_PUPIL_MAX_X,
    EXPR: EXPR,
    POOLS: POOLS,
    BORED_EYE: BORED_EYE,
    SCENE_EXPR: SCENE_EXPR,
    FX_MAP: FX_MAP,
    POSE: POSE,
    poseFor: poseFor,
    createRng: createRng,
    resolveSceneExpression: resolveSceneExpression,
    applyFx: applyFx,
    bakedEyeFor: bakedEyeFor,
    renderEyeGeometry: renderEyeGeometry,
    renderEyeArt: renderEyeArt
  };
})(typeof window !== 'undefined' ? window : globalThis);
