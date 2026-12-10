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
  const eL = { look: $('.eye-l .eye-look'), ball: $('#eyeball-l'), rim: $('#eye-rim-l'), clip: $('#eye-clip-ell-l'), white: $('#pupil-white-l'), pupil: $('#pupil-l') };
  const eR = { look: $('.eye-r .eye-look'), ball: $('#eyeball-r'), rim: $('#eye-rim-r'), clip: $('#eye-clip-ell-r'), white: $('#pupil-white-r'), pupil: $('#pupil-r') };
  const OPEN_RY = 38;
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
    turntable:[1,1,10,-5,1,0,0], shake:[.58,.58,0,0,.92,18,0], focused:[.72,.72,0,-1,1.08,0,-1]
  };
  const ARRIVAL = ['happy','excited','laughing','humming','bouncing','spawning','showcase'];
  /* 闲时池：只放中性/自然的表情。工作态（thinking/searching/writing/streaming 等）
     与带装饰形态的表情一律不放进来——它们只在明确场景由 emote() 触发。 */
  const IDLE = ['idle','listening','curious','playful','proud','approving','shy',
                'confused','waiting','humming','orbit','turntable','showcase'];
  const BORED = ['sad','drowsy','bored','scared','angry','failed','sleeping','powering-down'];
  const TEASE = ['curious','playful','shy','suspicious','alerting'];
  /* 场景 → 表情映射：特定场景才出特定表情，不做随机混用 */
  const SCENE_EXPR = {
    thinking:   'thinking',      // 输入/分析中 → 三个灰点
    searching:  'searching',     // 扫码/查找中 → 同心圆
    writing:    'writing',       // 导出/整理中 → 感叹号
    dictating:  'dictating',     // 语音/流式输出中 → 波浪线
    reading:    'reading',       // 阅读中
    working:    'working',       // 处理任务中
    sending:    'sending',       // 发送中
    receiving:  'receiving',     // 接收中
    success:    'celebrate',     // 成功/下载 → 黑球庆祝
    surprise:   'surprised',     // 触发拦截/惊讶
    blocked:    'blocked',       // 被拦截
    happy:      'happy',
    focused:    'focused',
    idle:       'idle'
  };
  let holdingUntil = 0, scene = 'arrival', lastInteraction = performance.now();
  function markInteraction() { lastInteraction = performance.now(); }
  /* 表情装饰形态映射（逐帧学习 grokbot.yin.wiki 录屏） */
  const FX_MAP = {
    thinking:'dots', processing:'dots',
    searching:'radar', radar:'radar', receiving:'radar', 'powering-down':'radar',
    writing:'bang', alerting:'bang',
    dictating:'wave', streaming:'wave', humming:'wave',
    celebrate:'blank',
    sending:'', orbit:'', loading:'', progress:'', bouncing:'', turntable:''
  };
  function applyExpression(n) {
    const e = EXPR[n] || EXPR.idle;
    openL.set(e[0]); openR.set(e[1]); gazeX.set(e[2]); gazeY.set(e[3]); pupilScale.set(e[4]); tilt.set(e[5]); shiftY.set(e[6]);
    if (orbWrap) { const fxName = FX_MAP[n] || ''; if (fxName) orbWrap.dataset.fx = fxName; else delete orbWrap.dataset.fx; }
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
    if (now < holdingUntil || isLocked()) return;
    if (scene === 'arrival') { applyExpression(draw(ARRIVAL,'a')); holdingUntil = now + 2400 + r01()*1400; }
    else { applyExpression(draw(IDLE,'i')); holdingUntil = now + 2800 + r01()*2600; }
  }, 900);

  /* 情绪机：太久不理 → 无聊；逗弄 → 好奇 */
  const DIZZY_MS = 2200, SHAKE_MS = 900, WAKING_MS = 1600;
  let dizzyUntil = 0, shakeUntil = 0, wakingUntil = 0, spinCharge = 0;
  setInterval(() => {
    const mood = orbWrap.dataset.mood, now = performance.now();
    if (mood === 'dizzy' && now >= dizzyUntil) { setMood('shake'); shakeUntil = now + SHAKE_MS; playExpression('shake', SHAKE_MS); return; }
    if (mood === 'shake') { if (now >= shakeUntil) { setMood('waking'); wakingUntil = now + WAKING_MS; playExpression('waking', WAKING_MS); scene = 'idle'; } return; }
    if (mood === 'waking') { if (now >= wakingUntil && now-lastInteraction>12000) { setMood('bored'); playExpression(draw(BORED,'b'),1e9); } else if (now>=wakingUntil) { setMood('happy'); holdingUntil=now+600; } return; }
    if (now < dizzyUntil) return;
    if (now - lastInteraction > 12000 && mood !== 'bored') { setMood('bored'); playExpression(draw(BORED,'b'),1e9); say(speeches()[Math.floor(Math.random()*speeches().length)]); }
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
    x3.clearRect(0,0,W,H); const th=sp*720*Math.PI/180;
    const body=x3.createRadialGradient(cx-R*.34,cy-R*.36,R*.06,cx+R*.06,cy+R*.1,R*1.18);
    body.addColorStop(0,'#fff');body.addColorStop(.34,'#fbfcfe');body.addColorStop(.62,'#eef2f9');body.addColorStop(.84,'#dde4f1');body.addColorStop(1,'#c6d0e3');
    x3.save();x3.beginPath();x3.arc(cx,cy,R,0,Math.PI*2);x3.fillStyle=body;x3.fill();x3.clip();
    const sh=x3.createLinearGradient(cx-R,cy,cx+R,cy);sh.addColorStop(0,'rgba(150,166,196,.05)');sh.addColorStop(.5,'rgba(255,255,255,0)');sh.addColorStop(1,'rgba(120,140,180,.2)');x3.fillStyle=sh;x3.fillRect(cx-R,cy-R,R*2,R*2);
    const ex=cExpr(sp),lat=-.20,lon0=[-.32,.32],rxB=R*.165,ryB=R*.165,eyeY=cy+R*Math.sin(lat);
    for(let i=0;i<2;i++){
      const lon=lon0[i]+th,cl=Math.cos(lon),sl=Math.sin(lon),z=cl*Math.cos(lat);if(z<=.02)continue;
      const exx=cx+R*Math.cos(lat)*sl,rx=Math.max(1,rxB*Math.abs(cl)),ry=ryB*(.76+.24*z);
      const wink=i===0?ex.winkL:0,bl=Math.min(1,ex.blink+wink),su=ex.surprise*(1-bl),aS=(1-bl)*(1-su);
      const eg=x3.createLinearGradient(exx,eyeY-ry*1.2,exx,eyeY+ry*.7);eg.addColorStop(0,'#2b3449');eg.addColorStop(.55,'#171e2d');eg.addColorStop(1,'#090d16');
      if(aS>.01){x3.save();x3.globalAlpha=aS;smilePath(x3,exx,eyeY,rx,ry);x3.fillStyle=eg;x3.fill();x3.restore();}
      if(bl>.01){x3.save();x3.globalAlpha=bl;x3.beginPath();x3.moveTo(exx-rx*.88,eyeY+ry*.16);x3.quadraticCurveTo(exx,eyeY-ry*.62,exx+rx*.88,eyeY+ry*.16);x3.lineWidth=ry*.34;x3.lineCap='round';x3.strokeStyle=eg;x3.stroke();x3.restore();}
      if(su>.01){x3.save();x3.globalAlpha=su;x3.beginPath();x3.ellipse(exx,eyeY,rx*.92,ry*1.16,0,0,Math.PI*2);x3.fillStyle=eg;x3.fill();x3.beginPath();x3.ellipse(exx,eyeY+ry*.1,Math.max(.9,rx*.24),ry*.52,0,0,Math.PI*2);x3.fillStyle='#fff';x3.fill();x3.restore();}
    }
    x3.restore();
    const gl=x3.createRadialGradient(cx-R*.42,cy-R*.46,0,cx-R*.42,cy-R*.46,R*.5);gl.addColorStop(0,'rgba(255,255,255,.92)');gl.addColorStop(.45,'rgba(255,255,255,.28)');gl.addColorStop(1,'rgba(255,255,255,0)');
    x3.save();x3.beginPath();x3.arc(cx,cy,R,0,Math.PI*2);x3.clip();x3.fillStyle=gl;x3.fillRect(cx-R,cy-R,R*2,R*2);x3.restore();
  }
  const CELEBRATE_MS = 3000; let celebrateFrom = 0;
  function celebrate() {
    if (reduced) return;
    setMood('celebrate'); playExpression('celebrate', CELEBRATE_MS + 400);
    celebrateFrom = performance.now(); orbWrap.dataset.spinning = 'true';
    say('耶！开心！🎉');
    setTimeout(() => { celebrateFrom = 0; delete orbWrap.dataset.spinning; setMood('happy'); }, CELEBRATE_MS);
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
    say('转晕啦…💫');
    setTimeout(() => { if (orbWrap.dataset.mood === 'dizzy') playExpression('dizzy', DIZZY_MS-420); }, 420);
  }

  /* 悬停逗弄 */
  let hover = { x:-999, y:-999, t:0 }, hovered = false;
  window.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX-hover.x,e.clientY-hover.y)>9) { hover={x:e.clientX,y:e.clientY,t:performance.now()}; hovered=false; }
  }, { passive:true });
  setInterval(() => {
    if (hovered || isLocked()) return;
    const now = performance.now(); if (now-hover.t<700) return;
    if (!orbWrap) return;
    const r = orbWrap.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2;
    if (Math.hypot(hover.x-cx,hover.y-cy)>r.width*.9) return;
    hovered=true; markInteraction(); setMood('happy'); playExpression(draw(TEASE,'t'),1700); startBlink(true);
  }, 220);

  /* ---------- 点击彩蛋 ---------- */
  let clicks = 0, clickT = 0;
  orbWrap.addEventListener('click', (e) => {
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
    if (moved) { markInteraction(); say('被你拖着走啦～'); }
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
        say('哇，这么多本领！');
      }
    }
  }, { passive: true });

  /* ---------- 隐藏彩蛋：Konami Code ---------- */
  const KONAMI = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
  let kIdx = 0;
  window.addEventListener('keydown', (e) => {
    const k = e.key.length===1 ? e.key.toLowerCase() : e.key;
    if (k === KONAMI[kIdx]) { kIdx++; if (kIdx===KONAMI.length) { kIdx=0; celebrate(); say('彩蛋被你找到啦！🎊'); } }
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
    setTimeout(() => { say('嗨！我是 BugBot ~'); }, 300);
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
    let ol,orr;
    if (blink) { const f=stepBlink(now); if (f==null){ol=clamp(openL.step(),.04,1.3);orr=clamp(openR.step(),.04,1.3);}else{ol=clamp(blink.bL*f,.04,1.4);orr=clamp(blink.bR*f,.04,1.4);openL.value=ol;openR.value=orr;} }
    else { ol=clamp(openL.step(),.04,1.3);orr=clamp(openR.step(),.04,1.3); }
    const ryL=OPEN_RY*ol, ryR=OPEN_RY*orr;
    eL.ball.setAttribute('ry',ryL.toFixed(2)); eL.rim.setAttribute('ry',ryL.toFixed(2)); eL.clip.setAttribute('ry',ryL.toFixed(2));
    eR.ball.setAttribute('ry',ryR.toFixed(2)); eR.rim.setAttribute('ry',ryR.toFixed(2)); eR.clip.setAttribute('ry',ryR.toFixed(2));
    const ps=clamp(pupilScale.step(),.6,1.35), tl=tilt.step(), sy=shiftY.step();
    const ew=1-gazeProximity;
    const drx=(Math.sin(t*.83)*.5+Math.sin(t*1.71)*.28)*ew, dry=(Math.cos(t*.71)*.42+Math.cos(t*1.33)*.22)*ew;
    const gx=clamp(gazeX.value,-12,12)*ew+followX.step()+drx, gy=clamp(gazeY.value,-12,12)*ew+followY.step()+dry;
    const mx=15, my=Math.max(2,Math.min(ryL,ryR)-17), px=clamp(gx,-mx,mx), py=clamp(gy,-my,my);
    if(eL.look)eL.look.style.transform=`translateY(${sy.toFixed(2)}px) rotate(${tl.toFixed(2)}deg)`;
    if(eR.look)eR.look.style.transform=`translateY(${sy.toFixed(2)}px) rotate(${(-tl).toFixed(2)}deg)`;
    if(eL.pupil)eL.pupil.style.transform=`translate(${px.toFixed(2)}px,${py.toFixed(2)}px) scale(${ps.toFixed(3)})`;
    if(eR.pupil)eR.pupil.style.transform=`translate(${px.toFixed(2)}px,${py.toFixed(2)}px) scale(${ps.toFixed(3)})`;
    const so=$('#star-orbit'); if(so) so.style.animationDuration=(now<dizzyUntil)?'0.55s':'1.1s';
    // cards
    cards.forEach(c=>{ const s=c._bugbotSpring; if(s) c.style.transform=`translate3d(${s.tx.step().toFixed(2)}px,${s.ty.step().toFixed(2)}px,0) rotateX(${s.rx.step().toFixed(2)}deg) rotateY(${s.ry.step().toFixed(2)}deg)`; });
    stepParticles();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* 场景化表情：按语义名触发表情，保证"什么场景出什么表情" */
  function emote(sceneName, hold) {
    const name = SCENE_EXPR[sceneName] || (EXPR[sceneName] ? sceneName : null);
    if (!name) return false;
    const h = Number.isFinite(hold) ? hold : (name === 'celebrate' ? CELEBRATE_MS + 400 : 2600);
    if (name === 'celebrate') { celebrate(); return true; }
    if (name === 'surprised' || name === 'blocked') setMood('happy');
    playExpression(name, h);
    return true;
  }
  window.__bugbotFx = {
    celebrate, confetti: confettiBurst, expression: playExpression,
    emote, scenes: Object.keys(SCENE_EXPR), expressionCount: Object.keys(EXPR).length
  };
})();
