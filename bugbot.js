/* ============================================================
   BugBot 介绍页 —— 完整惊喜交互引擎
   照搬昨天绘制的 BugBot：液态玻璃球 + GrokBot 53 状态表情 +
   眼神跟随 + 真实眨眼 + 情绪流转 + 庆祝转圈 + 头晕 + 彩纸 + 光标特效
   ============================================================ */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const say = (...args) => (typeof window.__bugbotSay === 'function' ? window.__bugbotSay(...args) : null);
  const speeches = () => (typeof window.__bugbotSpeeches === 'function' ? window.__bugbotSpeeches() : ['点点我呀～']);
  const line = (k) => (typeof window.__bugbotLine === 'function' ? window.__bugbotLine(k) : '');

  /* ---------- spring ---------- */
  class Spring {
    constructor(v = 0, k = 0.11, d = 0.78) { this.value = v; this.target = v; this.velocity = 0; this.k = k; this.d = d; }
    set(t) { this.target = t; }
    step() { const f = (this.target - this.value) * this.k; this.velocity = (this.velocity + f) * this.d; this.value += this.velocity; return this.value; }
  }

  /* ---------- eyes DOM ---------- */
  const orbWrap = $('#orbWrap');
  const orb = $('#heroBot');
  if (!orbWrap || !orb) return;
  const eL = { look: $('.eye-l .eye-look'), ball: $('#eyeball-l'), rim: $('#eye-rim-l'), clip: $('#eye-clip-ell-l'), white: $('#pupil-white-l'), pupil: $('#pupil-l'), art: $('#eye-art-l'), artClip: $('#eye-art-clippath-l'), artPupil: $('#art-pupil-l') };
  const eR = { look: $('.eye-r .eye-look'), ball: $('#eyeball-r'), rim: $('#eye-rim-r'), clip: $('#eye-clip-ell-r'), white: $('#pupil-white-r'), pupil: $('#pupil-r'), art: $('#eye-art-r'), artClip: $('#eye-art-clippath-r'), artPupil: $('#art-pupil-r') };
  const OPEN_RY = 38;

  /* ---------- 认证眼形：贝塞尔路径（逐帧学习 grokbot 53 状态画廊） ----------
     认证里每个表情是特定形状，不是椭圆缩放。这里按语义生成 path 的 d。
     坐标：左眼 cx=158 右眼 cx=262, cy=170。应用时带 open(眨眼)与 gaze(跟随)。 */
  const EYE_SHAPE = {
    // 竖椭圆（认证 happy/idle 基础形）：饱满竖向
    oval:  (x,y,rx,ry)=>`M${x} ${y-ry} C${x+rx*.68} ${y-ry} ${x+rx} ${y-ry*.55} ${x+rx} ${y} C${x+rx} ${y+ry*.55} ${x+rx*.68} ${y+ry} ${x} ${y+ry} C${x-rx*.68} ${y+ry} ${x-rx} ${y+ry*.55} ${x-rx} ${y} C${x-rx} ${y-ry*.55} ${x-rx*.68} ${y-ry} ${x} ${y-ry} Z`,
    // 大竖椭圆（认证 surprised 惊讶）
    wide:  (x,y,rx,ry)=>`M${x} ${y-ry} C${x+rx*.7} ${y-ry} ${x+rx} ${y-ry*.45} ${x+rx} ${y} C${x+rx} ${y+ry*.45} ${x+rx*.7} ${y+ry} ${x} ${y+ry} C${x-rx*.7} ${y+ry} ${x-rx} ${y+ry*.45} ${x-rx} ${y} C${x-rx} ${y-ry*.45} ${x-rx*.7} ${y-ry} ${x} ${y-ry} Z`,
    // 饱满弯月 ^（认证 excited/laughing）：厚实的拱形，不是细线
    arch:  (x,y,rx,ry)=>`M${x-rx} ${y+ry*.36} C${x-rx*.8} ${y-ry*.5} ${x-rx*.35} ${y-ry*.92} ${x} ${y-ry*.92} C${x+rx*.35} ${y-ry*.92} ${x+rx*.8} ${y-ry*.5} ${x+rx} ${y+ry*.36} C${x+rx*.55} ${y+ry*.1} ${x+rx*.2} ${y-ry*.02} ${x} ${y-ry*.02} C${x-rx*.2} ${y-ry*.02} ${x-rx*.55} ${y+ry*.1} ${x-rx} ${y+ry*.36} Z`,
    // 圆点（认证 curious/computing）：饱满小圆
    dot:   (x,y,rx,ry)=>`M${x} ${y-ry*.42} C${x+rx*.55} ${y-ry*.42} ${x+rx*.55} ${y+ry*.42} ${x} ${y+ry*.42} C${x-rx*.55} ${y+ry*.42} ${x-rx*.55} ${y-ry*.42} ${x} ${y-ry*.42} Z`,
    // 生气眉（认证 angry）：内八的粗短眉，可爱版
    line:  (x,y,rx,ry)=>`M${x-rx*.95} ${y-ry*.05} Q${x} ${y+ry*.14} ${x+rx*.95} ${y-ry*.32} L${x+rx*.95} ${y-ry*.02} Q${x} ${y+ry*.44} ${x-rx*.95} ${y+ry*.25} Z`,
    // X 叉眼（认证 confused/dizzy）：饱满交叉
    cross: (x,y,rx,ry)=>`M${x-rx*.85} ${y-ry*.85} L${x-rx*.38} ${y-ry*.85} L${x} ${y-ry*.08} L${x+rx*.38} ${y-ry*.85} L${x+rx*.85} ${y-ry*.85} L${x} ${y+ry*.3} Z M${x+rx*.85} ${y-ry*.85} L${x+rx*.38} ${y-ry*.85} L${x} ${y-ry*.08} L${x-rx*.38} ${y-ry*.85} L${x-rx*.85} ${y-ry*.85} L${x} ${y+ry*.3} Z`,
    // 难过八字（认证 sad）：饱满下垂弧，圆润可爱
    sad:   (x,y,rx,ry)=>`M${x-rx} ${y-ry*.5} Q${x-rx*.55} ${y+ry*.1} ${x} ${y+ry*.12} Q${x+rx*.55} ${y+ry*.1} ${x+rx} ${y-ry*.5} Q${x+rx*.62} ${y+ry*.72} ${x} ${y+ry*.68} Q${x-rx*.62} ${y+ry*.72} ${x-rx} ${y-ry*.5} Z`,
    // 斜眼（认证 suspicious/proud/shy）：配 transform rotate
    slant: (x,y,rx,ry)=>`M${x} ${y-ry} C${x+rx*.68} ${y-ry} ${x+rx} ${y-ry*.55} ${x+rx} ${y} C${x+rx} ${y+ry*.55} ${x+rx*.68} ${y+ry} ${x} ${y+ry} C${x-rx*.68} ${y+ry} ${x-rx} ${y+ry*.55} ${x-rx} ${y} C${x-rx} ${y-ry*.55} ${x-rx*.68} ${y-ry} ${x} ${y-ry} Z`
  };
  function eyePath(kind, x, y, rx, ry){ return (EYE_SHAPE[kind] || EYE_SHAPE.oval)(x, y, rx, ry); }

  /* 表情 → 认证眼形映射（逐帧学习 grokbot 53 状态画廊）
     kind: oval竖瞳/wide大竖瞳/arch弯月/dot圆点/line横线/cross叉眼/sad八字/slant斜眼
     cycle: 认证里某些表情在两种眼形间循环 */
  const EYE_ART = {
    idle:{kind:'idle-cycle'}, happy:{kind:'oval'}, excited:{kind:'arch'}, laughing:{kind:'arch'},
    proud:{kind:'slant',rot:-18}, curious:{kind:'dot',asym:1}, playful:{kind:'oval'},
    shy:{kind:'slant',rot:14}, surprised:{kind:'wide'}, suspicious:{kind:'slant',rot:-16},
    angry:{kind:'line'}, confused:{kind:'confused-cycle'}, sad:{kind:'sad'},
    drowsy:{kind:'line'}, bored:{kind:'line'}, sleepy:{kind:'line'}, sleeping:{kind:'line'},
    scared:{kind:'wide'}, blocked:{kind:'sad'}, failed:{kind:'sad'}, finished:{kind:'arch'},
   approving:{kind:'arch'}, celebrate:{kind:'arch'}, waking:{kind:'wide'},
    listening:{kind:'arch'}, streaming:{kind:'oval'}, searching:{kind:'dot'},
    reading:{kind:'oval'}, working:{kind:'oval'}, coding:{kind:'slant',rot:-12},
    running:{kind:'dot'}, computing:{kind:'dot'}, controlling:{kind:'wide'}, waiting:{kind:'dot'},
    thinking:{kind:'dot'}, radar:{kind:'dot'}, progress:{kind:'dot'}, loading:{kind:'dot'},
    dictating:{kind:'dot'}, sending:{kind:'dot'}, receiving:{kind:'dot'}, uploading:{kind:'dot'},
    writing:{kind:'line'}, alerting:{kind:'wide'}, bouncing:{kind:'arch'}, humming:{kind:'arch'},
    notifying:{kind:'wide'}, dragging:{kind:'wide'}, focused:{kind:'oval'}, calm:{kind:'arch'},
    inspecting:{kind:'dot',asym:1}, squinted:{kind:'line'}, orbit:{kind:'dot'},
    spawning:{kind:'wide'}, 'powering-down':{kind:'line'}, shake:{kind:'sad'},
    showcase:{kind:'slant',rot:-10}, turntable:{kind:'line'}, dizzy:{kind:'cross'},
    logo:{kind:'oval'}
  };
  let currentExpr = 'happy';
  const GE = () => (typeof window !== 'undefined' ? window.GROK_EYES : null);
  /* 认证眼形：直接使用由 grok-player 烘焙出的真实 SVG 路径。
     个别表情在认证里是动态循环（闲时眨眼、confused 在叉眼/竖瞳间切换），这里保留循环。 */
  function bakedEyeFor(name, now){
    if(!GE()) return null;
    let expr = name;
    if(name === 'confused' || name === 'dizzy' || name === 'shake'){
      expr = Math.floor(now/850)%2 ? 'neutral' : 'confused';
    } else if(name === 'idle' || name === 'drowsy' || name === 'bored' || name === 'standby'){
      expr = Math.floor(now/2600)%4 === 1 ? 'squinted' : 'neutral';
    }
    const baked = GE().get(expr);
    if(!baked) return null;
    return { expr, baked, hasPupil: GE().hasPupil(expr) };
  }
  /* 兼容旧调用：保留 eyeArtFor 名称但返回烘焙数据 */
  function eyeArtFor(name, now){ return bakedEyeFor(name, now); }
  const openL = new Spring(1, 0.16, 0.66), openR = new Spring(1, 0.16, 0.66);
  const gazeX = new Spring(0, 0.2, 0.66), gazeY = new Spring(0, 0.2, 0.66);
  const pupilScale = new Spring(1, 0.14, 0.72);
  const tilt = new Spring(0, 0.12, 0.78), shiftY = new Spring(0, 0.12, 0.78);
  const followX = new Spring(0, 0.3, 0.68), followY = new Spring(0, 0.3, 0.68);
  const orbX = new Spring(0, 0.07, 0.82), orbY = new Spring(0, 0.07, 0.82);
  let gazeProximity = 0;

  /* ---------- 眨眼引擎（真实参数） ---------- */
  const BC = 71, BH = 33, BO = 156, BOV = 1.06, BT = BC + BH + BO;
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  let blink = null;
  function startBlink(dbl = false) { if (blink) return false; blink = { t: performance.now(), bL: openL.target, bR: openR.target, dbl, second: false }; return true; }
  function stepBlink(now) {
    if (now < blink.t) return 1;
    const el = now - blink.t; let f;
    if (el < BC) { const p = el / BC; f = 1 - p * p * (3 - 2 * p); }
    else if (el < BC + BH) f = 0;
    else if (el < BT) { const p = (el - BC - BH) / BO; f = easeOut(p) + Math.sin(p * Math.PI) * (BOV - 1) * 1.6; }
    else { if (blink.dbl && !blink.second) { blink.second = true; blink.t = now + 95; blink.bL = openL.target; blink.bR = openR.target; return 1; } blink = null; return null; }
    return f;
  }

  /* ---------- 53 状态表情（逐字照搬） ---------- */
  const EXPR = {
    idle:[1,1,0,0,1,0,0], listening:[.96,.96,0,0,1.05,0,0], thinking:[.75,.75,4,-3,1,0,-1],
    streaming:[1,1,3,-1,1,0,0], searching:[1.12,1.12,-5,0,1,0,0], reading:[.82,.82,2,4,.95,0,2],
    working:[.12,.12,0,0,.9,0,0], coding:[.7,.7,4,2,1,0,1], running:[1.25,1.25,0,0,.8,0,0],
    computing:[1.15,1.15,0,-2,.85,8,0], controlling:[.55,.55,0,0,.85,0,0], waiting:[.9,.9,0,1,1,0,1],
    blocked:[.3,.3,0,2,.95,-6,2], dizzy:[.05,.05,0,0,1,0,0], finished:[.34,.34,0,-1,1.1,0,-1],
    failed:[.6,.6,0,4,.85,0,3], sleeping:[.14,.14,0,2,.9,0,2], waking:[1.3,1.3,0,-2,.66,0,-1],
    happy:[.34,.34,0,-1,1.1,0,-1], excited:[1.15,1.15,0,-2,1.18,0,-1], laughing:[.24,.24,0,-1,1.15,0,0],
    proud:[.78,.78,-2,-2,1.05,-3,0], curious:[1.12,1.12,3,2,1,2,0], playful:[.9,.9,-5,-2,1.1,-4,0],
    shy:[.7,.7,-3,3,.95,0,2], surprised:[1.28,1.28,0,0,.66,0,0], suspicious:[.5,.5,5,-1,.9,-6,0],
    angry:[.44,.44,0,2,.92,-5,1], confused:[.92,.92,4,-3,1,4,0], sad:[.7,.7,0,4,.9,0,3],
    drowsy:[.24,.24,0,3,.95,0,2], bored:[.2,.2,0,2,.9,0,2], scared:[1.25,1.25,-4,-3,.68,0,-1],
    celebrate:[.3,.3,0,-2,1.15,0,-1], approving:[.85,.85,0,-1,1.05,0,0],
    orbit:[1,1,8,-6,1,0,0], radar:[1,1,-9,5,1,0,0], progress:[.85,.85,6,6,1,0,1],
    spawning:[1.2,1.2,0,-3,.72,0,-1], loading:[.9,.9,7,-6,.95,0,0], dictating:[.82,.82,0,-4,1.02,0,-1],
    sending:[1,1,11,0,1,0,0], receiving:[1,1,-11,0,1,0,0], uploading:[.9,.9,9,-7,.95,3,-1],
    writing:[.88,.88,5,5,1,0,1], alerting:[1.25,1.25,0,0,.7,0,0], bouncing:[1.1,1.1,0,-3,1.1,0,-2],
    'powering-down':[.12,.12,0,2,.9,0,2], humming:[.95,.95,0,0,1.05,0,0], notifying:[1.15,1.15,0,-2,.8,0,-1],
    dragging:[1,1,6,4,1,0,0], logo:[1,1,0,0,1,0,0], showcase:[1.05,1.05,-2,-2,1.12,-3,0],
    turntable:[1,1,10,-5,1,0,0], shake:[.58,.58,0,0,.92,18,0], focused:[.72,.72,0,-1,1.08,0,-1],
    /* 逐帧参考 grokbot 新增：calm/inspecting/squinted（场景专用表情） */
    calm:[1,1,0,0,1,0,0], inspecting:[1.08,1.08,7,-2,1,0,0], squinted:[.42,.42,0,1,.98,-5,1]
  };
  const ARRIVAL = ['happy','excited','laughing','humming','bouncing','spawning','showcase'];
  /* 闲时池按「被冷落时长」分层（逐帧参考 grokbot 状态机）：
     0–5min 愉悦池；5–30min 小情绪池；30min+ 待机；35min+ 睡眠 */
  const IDLE = ['happy','excited','laughing','proud','curious','inspecting','playful',
                'surprised','celebrate','approving','idle'];
  const BORED = ['suspicious','angry','confused','sad','drowsy','bored','scared'];
  const BORED_EYE = { suspicious:'squinted', angry:'squinted', bored:'sleepy', scared:'surprised' };
  const TEASE = ['curious','playful','shy','suspicious','alerting'];
  /* 场景 → 表情映射：场景特定，不做随机混用（逐帧照搬录屏语义） */
  const SCENE_EXPR = {
    // 生活场景
    humming:    'calm',          // 听歌 → 哼歌，表情 calm
    notifying:  'surprised',     // 收到通知 → 通知，表情 surprised
    dragging:   'surprised',     // 拖拽 → 表情 surprised
    progress:   'progress',      // 用户提问 → 进度装饰
    loading:    'progress',      // 加载中 → 进度装饰
    writing:    'writing',       // 书写中 → 感叹号装饰
    uploading:  'uploading',     // 上传资料 → 上传装饰
    // 工作场景：写代码/文档/PPT
    coding:     'coding', reading:'reading', working:'working', listening:'listening',
    running:    'running', computing:'computing', controlling:'controlling',
    // 状态
    thinking:   'thinking', searching:'searching', dictating:'dictating',
    sending:    'sending', receiving:'receiving',
    dizzy:      'dizzy', confused:'confused',   // 头晕：dizzy/confused 随机二选一
    sleeping:   'sleeping', waking:'waking',
    success:    'celebrate', surprise:'surprised', blocked:'blocked',
    happy:'happy', celebrating:'celebrate', approving:'approving', focused:'focused', idle:'idle'
  };
  let holdingUntil = 0, scene = 'arrival', lastInteraction = performance.now();
  let sceneLockUntil = 0; // 场景表情锁：期间闲时轮换/悬停逗弄不得覆盖场景表情
  function markInteraction() { lastInteraction = performance.now(); }
  /* 装饰形态映射：特定表情才算符号态。writing 只保留感叹号（去掉书写波浪） */
  const FX_MAP = {
    thinking:'dots', processing:'dots',
    searching:'radar', radar:'radar', receiving:'radar', 'powering-down':'radar',
    writing:'bang', alerting:'bang',
    dictating:'wave', streaming:'wave',
    progress:'progress', loading:'progress', uploading:'upload', sending:'upload',
    dizzy:'cross',
    // celebrate 不再用 blank 纯黑圆（那是没有表情的黑点，非常突兀）；改由带眼睛的黑水晶球转圈表达
    celebrate:'', orbit:'', bouncing:'', turntable:'', humming:'', calm:''
  };
  function applyExpression(n) {
    currentExpr = n;
    const e = EXPR[n] || EXPR.idle;
    openL.set(e[0]); openR.set(e[1]); gazeX.set(e[2]); gazeY.set(e[3]); pupilScale.set(e[4]); tilt.set(e[5]); shiftY.set(e[6]);
    if (orbWrap) { const fxName = FX_MAP[n] || ''; if (fxName) orbWrap.dataset.fx = fxName; else delete orbWrap.dataset.fx; }
    // 把此刻情绪摆到首屏状态徽章上（隐藏彩蛋可视化）
    if (typeof window.__bugbotMood === 'function') window.__bugbotMood(n);
  }
  applyExpression('happy');
  function playExpression(n, hold = 2600) { applyExpression(n); holdingUntil = performance.now() + hold; }
  function setMood(n) { if (orbWrap) orbWrap.dataset.mood = n; }
  setMood('happy');
  function isLocked() { return !!(orbWrap && /^(dizzy|shake|waking|celebrate)$/.test(orbWrap.dataset.mood)); }

  let seed = (Date.now() ^ 0x9e3779b9) >>> 0;
  function r01() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function draw(pool, key) { if (!decks[key] || !decks[key].length) { const a = pool.slice(); for (let i=a.length-1;i>0;i--){const j=Math.floor(r01()*(i+1));[a[i],a[j]]=[a[j],a[i]];} decks[key]=a; } return decks[key].pop(); }
  const decks = {};

  /* 场景轮换 */
  setInterval(() => {
    const now = performance.now();
    if (now < holdingUntil || now < sceneLockUntil || isLocked()) return;
    if (scene === 'arrival') { applyExpression(draw(ARRIVAL,'a')); holdingUntil = now + 2400 + r01()*1400; }
    else { applyExpression(draw(IDLE,'i')); holdingUntil = now + 2800 + r01()*2600; }
  }, 900);

  /* 情绪机（逐帧照搬 grokbot 状态机）：
     5 分钟没理 → 负面小情绪随机；30 分钟 → idle 待机；35 分钟 → sleeping 睡眠；
     摇醒 → waking(surprised) → idle 1.6s */
  const DIZZY_MS = 2200, SHAKE_MS = 900, WAKING_MS = 1600;
  const T_BORED = 5*60*1000, T_STANDBY = 30*60*1000, T_SLEEP = 35*60*1000;
  let dizzyUntil = 0, shakeUntil = 0, wakingUntil = 0, spinCharge = 0;
  function applyMoodExpression(name) {
    // 负面表情按映射换「眼神」：suspicious/angry→squinted，bored→sleepy，scared→surprised
    const eye = BORED_EYE[name];
    playExpression(eye || name, 1e9);
  }
  setInterval(() => {
    const mood = orbWrap.dataset.mood, now = performance.now(), away = now - lastInteraction;
    if (mood === 'dizzy' && now >= dizzyUntil) { setMood('shake'); shakeUntil = now + SHAKE_MS; playExpression('shake', SHAKE_MS); return; }
    if (mood === 'shake') { if (now >= shakeUntil) { setMood('waking'); wakingUntil = now + WAKING_MS; playExpression('waking', WAKING_MS); scene = 'idle'; } return; }
    if (mood === 'waking') { if (now >= wakingUntil) { setMood('happy'); scene = 'idle'; applyExpression('surprised'); holdingUntil = now + 1600; setTimeout(()=>{ if(orbWrap.dataset.mood==='happy') applyExpression('idle'); },1600); } return; }
    if (now < dizzyUntil) return;
    if (away >= T_SLEEP && mood !== 'sleeping') { setMood('sleeping'); applyExpression('sleeping'); return; }
    if (away >= T_STANDBY && mood !== 'standby') { setMood('standby'); applyExpression('idle'); return; }
    if (away >= T_BORED && mood !== 'bored') { setMood('bored'); applyMoodExpression(draw(BORED,'b')); say(speeches()[Math.floor(Math.random()*speeches().length)]); return; }
    if (away < T_BORED && mood === 'bored') { setMood('happy'); scene = 'arrival'; holdingUntil = now + 600; }
  }, 700);

  /* 自然眨眼 */
  (function blinkLoop() {
    setTimeout(() => { if (orbWrap.dataset.mood !== 'focused') startBlink(Math.random()<0.22); blinkLoop(); },
      (performance.now()-lastInteraction>6000) ? 5000+Math.random()*10000 : 2400+Math.random()*3200);
  })();

  /* ---------- 3D 庆祝转圈（Canvas 球面投影，照搬） ---------- */
  const c3 = $('#orb3d'), x3 = c3 ? c3.getContext('2d') : null;
  const bell = (x,c,w) => Math.exp(-Math.pow((x-c)/w,2));
  const cExpr = (sp) => ({ blink: Math.min(1, bell(sp,.08,.02)+bell(sp,.54,.02)), winkL: bell(sp,.62,.024), surprise: bell(sp,.45,.03) });
  function smilePath(ctx,ex,ey,rx,ry){
    ctx.beginPath(); ctx.moveTo(ex-rx*.82,ey+ry*.58);
    ctx.bezierCurveTo(ex-rx*1.02,ey+ry*.5,ex-rx*1.05,ey-ry*.3,ex-rx*.72,ey-ry*.78);
    ctx.bezierCurveTo(ex-rx*.48,ey-ry*1.18,ex+rx*.48,ey-ry*1.18,ex+rx*.72,ey-ry*.78);
    ctx.bezierCurveTo(ex+rx*1.05,ey-ry*.3,ex+rx*1.02,ey+ry*.5,ex+rx*.82,ey+ry*.58);
    ctx.bezierCurveTo(ex+rx*.6,ey+ry*.66,ex+rx*.24,ey+ry*.6,ex+rx*.11,ey+ry*.24);
    ctx.bezierCurveTo(ex+rx*.07,ey-ry*.4,ex-rx*.07,ey-ry*.4,ex-rx*.11,ey+ry*.24);
    ctx.bezierCurveTo(ex-rx*.24,ey+ry*.6,ex-rx*.6,ey+ry*.66,ex-rx*.82,ey+ry*.58); ctx.closePath();
  }
  function draw3D(sp){
    if(!x3||!c3)return; const W=c3.width,H=c3.height,cx=W/2,cy=H/2,R=W*.376;
    x3.clearRect(0,0,W,H);
    // 用户选定：庆祝球 = 干净的纯黑圆（视频右侧同款），无眼睛无纹理无高光。
    // 用轻微缩放+浮动表达"庆祝的动感"，3 秒后平滑回到正常有表情的球。
    const pulse = 1 + Math.sin(sp*Math.PI*4)*0.05;
    const floatY = Math.sin(sp*Math.PI*2)*R*0.04;
    x3.beginPath(); x3.arc(cx,cy+floatY,R*pulse,0,Math.PI*2); x3.fillStyle='#0a0d16'; x3.fill();
  }
  const CELEBRATE_MS = 3000; let celebrateFrom = 0;
  function celebrate() {
    if (reduced) return;
    setMood('celebrate'); playExpression('celebrate', CELEBRATE_MS + 400);
    celebrateFrom = performance.now(); orbWrap.dataset.spinning = 'true';
    say(line('celebrate'));
    setTimeout(() => {
      celebrateFrom = 0; delete orbWrap.dataset.spinning; setMood('happy');
      // 庆祝转圈结束：直接落到一个有表情的姿态，别露出 blank 那个纯黑圆
      delete orbWrap.dataset.fx;
      applyExpression('happy'); holdingUntil = performance.now() + 1400;
    }, CELEBRATE_MS);
  }

  /* ---------- 彩纸 + 环境粒子（惊喜） ---------- */
  const fx = $('#fx'), fxc = fx ? fx.getContext('2d') : null;
  let particles = [], ambient = [];
  function resizeFx() {
    if (!fx) return;
    fx.width = innerWidth; fx.height = innerHeight;
    // 环境浮游光点：始终存在，让页面"活着"
    ambient = [];
    const n = Math.min(46, Math.round(innerWidth / 30));
    for (let i = 0; i < n; i++) ambient.push({
      x: Math.random()*innerWidth, y: Math.random()*innerHeight,
      r: rand(0.8, 2.6), a: rand(.12, .42), vy: rand(-.28, -.07), vx: rand(-.12,.12),
      phase: Math.random()*Math.PI*2, hue: r01()>.7 ? '#5b6cff' : '#9db6d6'
    });
  }
  resizeFx(); window.addEventListener('resize', resizeFx);
  function confettiBurst(x, y, n = 130) {
    if (!fxc || reduced) return;
    if (x == null || y == null) {
      const r = orbWrap.getBoundingClientRect();
      x = r.left + r.width/2; y = r.top + r.height/2;
    }
    const colors = ['#5b6cff','#ffc233','#f3789b','#39c6a0','#8a7bff','#1c222f'];
    for (let i = 0; i < n; i++) {
      const a = Math.random()*Math.PI*2, sp = rand(2, 9);
      particles.push({ x, y, vx: Math.cos(a)*sp, vy: Math.sin(a)*sp - rand(0,4), g: rand(.08,.2), life: 1, rot: Math.random()*6, vr: rand(-.2,.2), size: rand(4,10), color: colors[i%colors.length] });
    }
  }
  function stepParticles() {
    if (!fxc) return;
    fxc.clearRect(0,0,fx.width,fx.height);
    // 环境光点缓慢漂浮 + 呼吸
    for (const p of ambient) {
      p.y += p.vy; p.x += p.vx; p.phase += .02;
      if (p.y < -10) { p.y = innerHeight + 10; p.x = Math.random()*innerWidth; }
      if (p.x < -10) p.x = innerWidth + 10; else if (p.x > innerWidth + 10) p.x = -10;
      fxc.beginPath();
      fxc.fillStyle = p.hue;
      fxc.globalAlpha = p.a * (0.6 + 0.4*Math.sin(p.phase));
      fxc.arc(p.x, p.y, p.r, 0, Math.PI*2); fxc.fill();
    }
    // 彩纸
    particles = particles.filter(p => p.life > 0);
    for (const p of particles) {
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= .008;
      fxc.save(); fxc.translate(p.x,p.y); fxc.rotate(p.rot); fxc.globalAlpha = Math.max(0,p.life);
      fxc.fillStyle = p.color; fxc.fillRect(-p.size/2,-p.size/3,p.size,p.size*.66); fxc.restore();
    }
    fxc.globalAlpha = 1;
  }

  /* ---------- 鼠标跟随（眼神 / 头晕彩蛋 / 光照） ---------- */
  let lastPointer = { x: innerWidth/2, y: innerHeight/2, t: performance.now() };

  window.addEventListener('pointermove', (e) => {
    // 眼神跟随（相对 orb 中心）
    if (orbWrap) {
      const r = orbWrap.getBoundingClientRect(), cx = r.left+r.width/2, cy = r.top+r.height/2;
      const nx = clamp((e.clientX-cx)/(r.width*.42),-1,1), ny = clamp((e.clientY-cy)/(r.height*.42),-1,1);
      const dist = Math.hypot(e.clientX-cx,e.clientY-cy), reach = r.width*.95;
      gazeProximity = clamp(1-(dist-reach*.45)/(reach*.55),0,1);
      followX.set(nx*15*gazeProximity); followY.set(ny*14*gazeProximity);
      orbX.set(nx*16*gazeProximity); orbY.set(ny*14*gazeProximity);
      // 高速甩动 → 头晕（彩蛋）
      const now = performance.now(), dt = Math.max(10, now-lastPointer.t);
      const sp = Math.hypot(e.clientX-lastPointer.x,e.clientY-lastPointer.y)/dt;
      const inCycle = /^(dizzy|shake|waking)$/.test(orbWrap.dataset.mood);
      if (sp > .45 && !inCycle) { spinCharge = Math.min(2000, spinCharge+dt); if (spinCharge>=2000) enterDizzy(now); }
      else if (!inCycle) spinCharge = Math.max(0, spinCharge-dt*.9);
      lastPointer = { x: e.clientX, y: e.clientY, t: now };
    }
    markInteraction();
    // updateLights
    const ol = $('#orb-light');
    if (ol) { ol.setAttribute('x', String(140 + clamp((e.clientX/innerWidth)*2-1,-1,1)*130)); ol.setAttribute('y', String(80 + clamp((e.clientY/innerHeight)*2-1,-1,1)*110)); }
  }, { passive: true });

  function enterDizzy(now) {
    spinCharge = 0; blink = null; dizzyUntil = now + DIZZY_MS; shakeUntil = 0; wakingUntil = 0;
    setMood('dizzy'); playExpression('blocked', 420);
    say(line('dizzy'));
    // 头晕与困惑随机二选一，表情与演示一致（dizzy = X 眼交叉）
    const pick = Math.random() < .5 ? 'dizzy' : 'confused';
    setTimeout(() => { if (orbWrap.dataset.mood === 'dizzy') playExpression(pick, DIZZY_MS-420); }, 420);
  }

  /* 悬停逗弄 */
  let hover = { x:-999, y:-999, t:0 }, hovered = false;
  window.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX-hover.x,e.clientY-hover.y)>9) { hover={x:e.clientX,y:e.clientY,t:performance.now()}; hovered=false; }
  }, { passive:true });
  setInterval(() => {
    if (hovered || isLocked() || orbWrap.dataset.fx || performance.now() < sceneLockUntil) return;
    const now = performance.now(); if (now-hover.t<700) return;
    if (!orbWrap) return;
    const r = orbWrap.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2;
    if (Math.hypot(hover.x-cx,hover.y-cy)>r.width*.9) return;
    hovered=true; markInteraction(); setMood('happy'); playExpression(draw(TEASE,'t'),1700); startBlink(true);
  }, 220);

  /* ---------- 点击彩蛋 ---------- */
  let clicks = 0, clickT = 0;
  orbWrap.addEventListener('click', (e) => {
    // 拖拽松手会紧跟着触发 click，用时间戳屏蔽，避免拖动时弹对话框
    if (window.__bugbotJustDragged && performance.now() - window.__bugbotJustDragged < 260) return;
    markInteraction();
    const now = performance.now();
    if (now-clickT<900) clicks++; else clicks=1;
    clickT = now;
    if (clicks>=5) { clicks=0; celebrate(); return; }
    if (isLocked()) return;
    playExpression(r01()>.5?'excited':'proud', 2600); setMood('happy');
    say(speeches()[Math.floor(Math.random()*speeches().length)]);
  });

  /* 拖拽（视觉位移，带弹性） */
  let dragging=false, moved=false, sx=0, sy=0, baseX=0, baseY=0;
  orbWrap.addEventListener('mousedown', (e) => {
    if (e.button!==0) return; dragging=true; moved=false; sx=e.clientX; sy=e.clientY;
    const m=/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(orbWrap.dataset.tx||''); baseX=m?parseFloat(m[1]):0; baseY=m?parseFloat(m[2]):0;
    orbWrap.dataset.drag='true';
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const ddx=e.clientX-sx, ddy=e.clientY-sy;
    if (Math.abs(ddx)>3||Math.abs(ddy)>3) { moved=true; playExpression('dragging',800); }
    orbWrap.dataset.tx=`translate(${baseX+ddx}px,${baseY+ddy}px)`;
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return; dragging=false; delete orbWrap.dataset.drag;
    // 拖拽结束只记交互，不弹对话气泡；对话框只在「点击」时出现
    if (moved) { markInteraction(); window.__bugbotJustDragged = performance.now(); }
  });

  /* ---------- 卡片 3D 倾斜（惊喜） ---------- */
  let cards = [];
  function bindCards() {
    cards = $$('.card, .tool-card, .feature-card');
    cards.forEach(card => {
      if (card._bugbotBound) return;
      card._bugbotBound = true;
      const st = { rx:new Spring(0,.12,.78), ry:new Spring(0,.12,.78), tx:new Spring(0,.12,.78), ty:new Spring(0,.12,.78) };
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect(), nx=(e.clientX-r.left)/r.width*2-1, ny=(e.clientY-r.top)/r.height*2-1;
        st.rx.set(-ny*6); st.ry.set(nx*7); st.tx.set(nx*5); st.ty.set(ny*5);
      });
      card.addEventListener('pointerleave', () => { st.rx.set(0); st.ry.set(0); st.tx.set(0); st.ty.set(0); });
      card._bugbotSpring = st;
    });
  }
  bindCards();
  // app.js 切换语言会重建卡片，需重新绑定
  window.__bugbotRebind = bindCards;
  // 兜底：DOM 变化时自动补挂
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => { if ($$('.card').some(c => !c._bugbotBound)) bindCards(); })
      .observe(document.getElementById('cards') || document.body, { childList: true, subtree: true });
  }

  /* ---------- 滚动彩蛋：进入功能区时机器人惊喜 + 卡片依次点亮 ---------- */
  let featsSeen = false;
  window.addEventListener('scroll', () => {
    markInteraction();
    const feats = $('#features');
    if (feats && !featsSeen) {
      const r = feats.getBoundingClientRect();
      if (r.top < innerHeight * 0.6 && r.bottom > 0) {
        featsSeen = true;
        setMood('happy'); playExpression('surprised', 1600);
        say(line('cards'));
      }
    }
  }, { passive: true });

  /* ---------- 隐藏彩蛋：Konami Code ---------- */
  const KONAMI = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
  let kIdx = 0;
  window.addEventListener('keydown', (e) => {
    const k = e.key.length===1 ? e.key.toLowerCase() : e.key;
    if (k === KONAMI[kIdx]) { kIdx++; if (kIdx===KONAMI.length) { kIdx=0; celebrate(); say(line('konami')); } }
    else kIdx = (k===KONAMI[0])?1:0;
  });

  /* ---------- 登场惊喜：从小放大弹出 + 惊喜表情 + 彩纸 ---------- */
  let introScale = reduced ? 1 : 0.2;
  orbWrap.style.opacity = '0';
  setTimeout(() => {
    orbWrap.style.transition = 'opacity .5s ease';
    orbWrap.style.opacity = '1';
    scene = 'arrival';
    playExpression('waking', 700);
    setTimeout(() => playExpression('excited', 1200), 720);
    setTimeout(() => { say(line('hello')); }, 300);
  }, 260);

  /* ---------- 主循环 ---------- */
  const t0 = performance.now();
  function frame(now) {
    const t = (now-t0)/1000;
    // orb
    const breathe = reduced?0:Math.sin(t*1.1)*5;
    let wobble=0, shakeX=0;
    if (now<dizzyUntil) wobble=Math.sin(t*16)*4.5;
    else if (orbWrap.dataset.mood==='shake') { const p=clamp((shakeUntil-now)/SHAKE_MS,0,1); wobble=Math.sin(t*26)*15*p; shakeX=Math.sin(t*22)*26*p; }
    if (celebrateFrom) { const sp=clamp((now-celebrateFrom)/CELEBRATE_MS,0,1); if (sp>=1) celebrateFrom=0; else { const e=sp<.5?4*sp*sp*sp:1-Math.pow(-2*sp+2,3)/2; draw3D(e); } }
    const tx = orbWrap.dataset.tx || '';
    if (introScale < 1) introScale = Math.min(1, introScale + 0.035);
    const introS = introScale < 1 ? ` scale(${introScale.toFixed(3)})` : '';
    orbWrap.style.transform = `${tx} translate3d(${(orbX.step()+shakeX).toFixed(2)}px,${(orbY.step()+breathe).toFixed(2)}px,0) rotate(${(orbX.value*.35+wobble).toFixed(2)}deg)${introS}`;
    // eyes
    let ol,orr, blinkF = null;
    if (blink) { const f=stepBlink(now); blinkF=f; if (f==null){ol=clamp(openL.step(),.04,1.3);orr=clamp(openR.step(),.04,1.3);}else{ol=clamp(blink.bL*f,.04,1.4);orr=clamp(blink.bR*f,.04,1.4);openL.value=ol;openR.value=orr;} }
    else { ol=clamp(openL.step(),.04,1.3);orr=clamp(openR.step(),.04,1.3); }
    const ryL=OPEN_RY*ol, ryR=OPEN_RY*orr;
    eL.ball.setAttribute('ry',ryL.toFixed(2)); eL.rim.setAttribute('ry',ryL.toFixed(2)); eL.clip.setAttribute('ry',ryL.toFixed(2));
    eR.ball.setAttribute('ry',ryR.toFixed(2)); eR.rim.setAttribute('ry',ryR.toFixed(2)); eR.clip.setAttribute('ry',ryR.toFixed(2));
    const ps=clamp(pupilScale.step(),.6,1.35), tl=tilt.step(), sy=shiftY.step();
    const ew=1-gazeProximity;
    const drx=(Math.sin(t*.83)*.5+Math.sin(t*1.71)*.28)*ew, dry=(Math.cos(t*.71)*.42+Math.cos(t*1.33)*.22)*ew;
    const gx=clamp(gazeX.value,-12,12)*ew+followX.step()+drx, gy=clamp(gazeY.value,-12,12)*ew+followY.step()+dry;
    const mx=15, my=Math.max(2,Math.min(ryL,ryR)-17), px=clamp(gx,-mx,mx), py=clamp(gy,-my,my);
    // 烘焙的认证眼形本身已是完整形状，静态时保持 scaleY=1（不要按表情 open 值压缩，否则竖瞳被压扁）；
    // 只有真实眨眼 blink 期间才用 f 做闭合。ol/orr 仍驱动底层的手绘椭圆（备用），不影响眼形路径。
    let artOpenL = 1, artOpenR = 1;
    if(blinkF != null){ artOpenL = clamp(blinkF,.04,1.4); artOpenR = clamp(blinkF,.04,1.4); }
    if(eL.look)eL.look.style.transform=`translateY(${sy.toFixed(2)}px) scaleY(${artOpenL.toFixed(3)})`;
    if(eR.look)eR.look.style.transform=`translateY(${sy.toFixed(2)}px) scaleY(${artOpenR.toFixed(3)})`;
    if(eL.pupil)eL.pupil.style.transform=`translate(${px.toFixed(2)}px,${py.toFixed(2)}px) scale(${ps.toFixed(3)})`;
    if(eR.pupil)eR.pupil.style.transform=`translate(${px.toFixed(2)}px,${py.toFixed(2)}px) scale(${ps.toFixed(3)})`;
    // 认证眼形：直接写入 grok-player 烘焙的真实路径，眨眼做纵向缩放、视线做瞳孔偏移
    const art = eyeArtFor(currentExpr, now);
    if(art && eL.art && eR.art){
      const blinkF = clamp(Math.min(ol,orr),0.03,1.3);
      const baked = art.baked;
      eL.art.setAttribute('d', baked.l); eR.art.setAttribute('d', baked.r);
      if(eL.artClip) eL.artClip.setAttribute('d', baked.l);
      if(eR.artClip) eR.artClip.setAttribute('d', baked.r);
      // 眨眼缩放由 eL/eR.look 的 scaleY 完成，这里保留烘焙路径的原始自然曲线
      eL.art.style.transform=''; eR.art.style.transform='';
      // 瞳孔：跟随视线，限制在眼形内；某些表情（横线/叉眼/弯月/八字）没有瞳孔
      const pl=baked.pupils&&baked.pupils[0], pr=baked.pupils&&baked.pupils[1];
      const shiftX = clamp(px,-9,9)*0.55;
      if(eL.artPupil){ if(pl){ eL.artPupil.setAttribute('x',(pl.x+shiftX).toFixed(1)); eL.artPupil.setAttribute('y',pl.y.toFixed(1)); eL.artPupil.setAttribute('width',pl.w); eL.artPupil.setAttribute('height',pl.h);} eL.artPupil.style.opacity=art.hasPupil?'1':'0'; }
      if(eR.artPupil){ if(pr){ eR.artPupil.setAttribute('x',(pr.x+shiftX).toFixed(1)); eR.artPupil.setAttribute('y',pr.y.toFixed(1)); eR.artPupil.setAttribute('width',pr.w); eR.artPupil.setAttribute('height',pr.h);} eR.artPupil.style.opacity=art.hasPupil?'1':'0'; }
      const key='grok-'+art.expr;
      if(orbWrap.dataset.eyeart!==key) orbWrap.dataset.eyeart=key;
    } else if(orbWrap.dataset.eyeart) delete orbWrap.dataset.eyeart;
    const so=$('#star-orbit'); if(so) so.style.animationDuration=(now<dizzyUntil)?'0.55s':'1.1s';
    // cards
    cards.forEach(c=>{ const s=c._bugbotSpring; if(s) c.style.transform=`translate3d(${s.tx.step().toFixed(2)}px,${s.ty.step().toFixed(2)}px,0) rotateX(${s.rx.step().toFixed(2)}deg) rotateY(${s.ry.step().toFixed(2)}deg)`; });
    stepParticles();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* 场景化表情：按语义名触发表情，保证"什么场景出什么表情" */
  function emote(sceneName, hold) {
    let name = SCENE_EXPR[sceneName] || (EXPR[sceneName] ? sceneName : null);
    if (!name) return false;
    // 头晕场景：dizzy / confused 随机二选一
    if (sceneName === 'dizzy' || name === 'dizzy') name = Math.random() < .5 ? 'dizzy' : 'confused';
    const h = Number.isFinite(hold) ? hold : (name === 'celebrate' ? CELEBRATE_MS + 400 : 2600);
    if (name === 'celebrate') { celebrate(); return true; }
    if (name === 'surprised' || name === 'blocked' || name === 'waking') setMood('happy');
    // 睡眠/待机直接进对应情绪机状态
    if (name === 'sleeping') { setMood('sleeping'); }
    playExpression(name, h);
    sceneLockUntil = performance.now() + h;
    markInteraction();
    return true;
  }

  /* 球体颜色切换：白球 ↔ 黑球（符号颜色随球体反转） */
  function setBallColor(dark) {
    if (!orbWrap) return;
    window.__ballDark = !!dark;
    if (dark) orbWrap.dataset.ball = 'dark'; else delete orbWrap.dataset.ball;
    // 菜单里的 White / Black 高亮同步（中英统一写法）
    $$('.color-switch__btn').forEach((b) => {
      const on = (b.dataset.color === 'dark') === !!dark;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  window.__bugbotFx = {
    celebrate, confetti: confettiBurst, expression: playExpression,
    emote, scenes: Object.keys(SCENE_EXPR), expressionCount: Object.keys(EXPR).length,
    setBallColor, getBallColor: () => (orbWrap && orbWrap.dataset.ball === 'dark') ? 'dark' : 'light'
  };
})();
