/* ============================================================
   BugBot 介绍页 —— 平台特化交互层
   共享表情数据 / 弹簧 / 眨眼 / 眼形渲染统一来自 window.BugBotCore。
   本文件只负责网页特有行为：滚动彩蛋、卡片倾斜、彩纸、点击菜单、球色切换。
   ============================================================ */
(function () {
  'use strict';

  const C = window.BugBotCore;
  if (!C) { console.error('[BugBot] 缺少 bugbot-core.js'); return; }
  const {
    Spring, BlinkEngine, EXPR, POOLS, BORED_EYE, SCENE_EXPR,
    TIMING, EYE_OPEN_RY, createRng, resolveSceneExpression,
    applyFx, bakedEyeFor, renderEyeGeometry, renderEyeArt, poseFor
  } = C;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = C.clamp;
  const rand = (a, b) => a + Math.random() * (b - a);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const say = (...args) => (typeof window.__bugbotSay === 'function' ? window.__bugbotSay(...args) : null);
  const speeches = () => (typeof window.__bugbotSpeeches === 'function' ? window.__bugbotSpeeches() : ['点点我呀～']);
  const line = (k) => (typeof window.__bugbotLine === 'function' ? window.__bugbotLine(k) : '');

  const {
    DIZZY_MS, SHAKE_MS, WAKING_MS, CELEBRATE_MS,
    T_BORED, T_STANDBY, T_SLEEP, SPIN_CHARGE_MS
  } = TIMING;

  /* ---------- eyes DOM ---------- */
  const orbWrap = $('#orbWrap');
  const orb = $('#heroBot');
  if (!orbWrap || !orb) return;
  const eL = { look: $('.eye-l .eye-look'), ball: $('#eyeball-l'), rim: $('#eye-rim-l'), clip: $('#eye-clip-ell-l'), white: $('#pupil-white-l'), pupil: $('#pupil-l'), art: $('#eye-art-l'), artClip: $('#eye-art-clippath-l'), artPupil: $('#art-pupil-l') };
  const eR = { look: $('.eye-r .eye-look'), ball: $('#eyeball-r'), rim: $('#eye-rim-r'), clip: $('#eye-clip-ell-r'), white: $('#pupil-white-r'), pupil: $('#pupil-r'), art: $('#eye-art-r'), artClip: $('#eye-art-clippath-r'), artPupil: $('#art-pupil-r') };
  let currentExpr = 'happy';
  const rng = createRng();
  const blinker = new BlinkEngine();

  const openL = new Spring(1, 0.16, 0.66), openR = new Spring(1, 0.16, 0.66);
  const gazeX = new Spring(0, 0.2, 0.66), gazeY = new Spring(0, 0.2, 0.66);
  const pupilScale = new Spring(1, 0.14, 0.72);
  const tilt = new Spring(0, 0.12, 0.78), shiftY = new Spring(0, 0.12, 0.78);
  const followX = new Spring(0, 0.3, 0.68), followY = new Spring(0, 0.3, 0.68);
  const orbX = new Spring(0, 0.07, 0.82), orbY = new Spring(0, 0.07, 0.82);
  // 体态弹簧：同一张认证脸，靠身体动作区分「抬头一惊」与「拖拽侧倾」
  const poseTilt = new Spring(0, 0.14, 0.74), poseLift = new Spring(0, 0.14, 0.74);
  const poseSX = new Spring(1, 0.16, 0.72), poseSY = new Spring(1, 0.16, 0.72);
  // 「戳一下」的挤压回弹：只缩放外层数位，不碰认证眼形与球体渐变
  const pokeSquash = new Spring(0, 0.22, 0.7);
  let gazeProximity = 0;

  function startBlink(double = false) {
    return blinker.start(performance.now(), openL.target, openR.target, double);
  }

  let holdingUntil = 0, scene = 'arrival', lastInteraction = performance.now();
  let sceneLockUntil = 0; // 场景表情锁：期间闲时轮换/悬停逗弄不得覆盖场景表情
  function markInteraction() { lastInteraction = performance.now(); }

  function applyExpression(n) {
    currentExpr = n;
    const e = EXPR[n] || EXPR.idle;
    openL.set(e[0]); openR.set(e[1]); gazeX.set(e[2]); gazeY.set(e[3]);
    pupilScale.set(e[4]); tilt.set(e[5]); shiftY.set(e[6]);
    const pose = poseFor(n);
    poseTilt.set(pose ? pose.tilt : 0); poseLift.set(pose ? pose.liftY : 0);
    poseSX.set(pose ? pose.scaleX : 1); poseSY.set(pose ? pose.scaleY : 1);
    if (orbWrap) { if (pose) orbWrap.dataset.pose = n; else delete orbWrap.dataset.pose; }
    applyFx(orbWrap, n);
    // 把此刻情绪摆到首屏状态徽章上（隐藏彩蛋可视化）
    if (typeof window.__bugbotMood === 'function') window.__bugbotMood(n);
  }
  applyExpression('happy');
  function playExpression(n, hold = 2600) { applyExpression(n); holdingUntil = performance.now() + hold; }
  function setMood(n) { if (orbWrap) orbWrap.dataset.mood = n; }
  setMood('happy');
  function isLocked() { return !!(orbWrap && /^(dizzy|shake|waking|celebrate)$/.test(orbWrap.dataset.mood)); }

  /* 场景轮换 */
  setInterval(() => {
    const now = performance.now();
    if (now < holdingUntil || now < sceneLockUntil || isLocked()) return;
    if (scene === 'arrival') {
      applyExpression(rng.draw(POOLS.ARRIVAL, 'arrival'));
      holdingUntil = now + 2400 + rng.next() * 1400;
    } else {
      applyExpression(rng.draw(POOLS.IDLE, 'idle'));
      holdingUntil = now + 2800 + rng.next() * 2600;
    }
  }, 900);

  /* 情绪机（逐帧照搬 grokbot 状态机）：
     5 分钟没理 → 负面小情绪随机；30 分钟 → idle 待机；35 分钟 → sleeping 睡眠；
     摇醒 → waking(surprised) → idle 1.6s */
  let dizzyUntil = 0, shakeUntil = 0, wakingUntil = 0, spinCharge = 0, dizzyCooldownUntil = 0;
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
    if (away >= T_BORED && mood !== 'bored') { setMood('bored'); applyMoodExpression(rng.draw(POOLS.BORED, 'bored')); say(speeches()[Math.floor(Math.random()*speeches().length)]); return; }
    if (away < T_BORED && mood === 'bored') { setMood('happy'); scene = 'arrival'; holdingUntil = now + 600; }
  }, 700);

  /* 自然眨眼 */
  (function blinkLoop() {
    setTimeout(() => { if (orbWrap.dataset.mood !== 'focused') startBlink(Math.random() < 0.22); blinkLoop(); },
      (performance.now() - lastInteraction > 6000)
        ? TIMING.BLINK_IDLE_MIN + Math.random() * TIMING.BLINK_IDLE_SPAN
        : TIMING.BLINK_ACTIVE_MIN + Math.random() * TIMING.BLINK_ACTIVE_SPAN);
  })();

  let celebrateFrom = 0;
  // 庆祝 = 本体带表情转两圈；不藏球、不切黑圆、不换 Canvas
  function celebrate() {
    if (reduced) return;
    setMood('celebrate'); playExpression('celebrate', CELEBRATE_MS + 400);
    celebrateFrom = performance.now(); orbWrap.dataset.spinning = 'true';
    say(line('celebrate'));
    setTimeout(() => {
      celebrateFrom = 0; delete orbWrap.dataset.spinning; setMood('happy');
      delete orbWrap.dataset.fx;
      applyExpression('happy'); holdingUntil = performance.now() + 1400;
    }, CELEBRATE_MS);
  }

  /* 戳一下：明显挤压回弹 + 惊讶表情 + 台词；只动外层数位，认证眼形/玻璃质感不变 */
  function poke() {
    pokeSquash.set(1);
    setTimeout(() => pokeSquash.set(0), 110);
    if (isLocked()) return;
    playExpression(rng.next() > 0.5 ? 'surprised' : 'curious', 1400);
    setMood('happy');
    say(line('poke'));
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
      phase: Math.random()*Math.PI*2, hue: rng.next()>.7 ? '#5b6cff' : '#9db6d6'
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
      if (sp > .8 && !inCycle && now > dizzyCooldownUntil) {
        spinCharge = Math.min(SPIN_CHARGE_MS, spinCharge + dt);
        if (spinCharge >= SPIN_CHARGE_MS) enterDizzy(now);
      }
      else if (!inCycle) spinCharge = Math.max(0, spinCharge-dt*.9);
      lastPointer = { x: e.clientX, y: e.clientY, t: now };
    }
    markInteraction();
    // updateLights
    const ol = $('#orb-light');
    if (ol) { ol.setAttribute('x', String(140 + clamp((e.clientX/innerWidth)*2-1,-1,1)*130)); ol.setAttribute('y', String(80 + clamp((e.clientY/innerHeight)*2-1,-1,1)*110)); }
  }, { passive: true });

  function enterDizzy(now) {
    spinCharge = 0; dizzyCooldownUntil = now + 8000;
    blinker.cancel(); dizzyUntil = now + DIZZY_MS; shakeUntil = 0; wakingUntil = 0;
    setMood('dizzy'); playExpression('dizzy', DIZZY_MS);
    say(line('dizzy'));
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
    hovered=true; markInteraction(); setMood('happy'); playExpression(rng.draw(POOLS.TEASE, 'tease'), 1700); startBlink(true);
  }, 220);

  /* ---------- 点击彩蛋 ---------- */
  let clicks = 0, clickT = 0;
  orbWrap.addEventListener('click', (e) => {
    // 拖拽松手会紧跟着触发 click，用时间戳屏蔽，避免拖动时弹对话框
    if (window.__bugbotJustDragged && performance.now() - window.__bugbotJustDragged < 260) return;
    markInteraction();
    pokeSquash.set(1); setTimeout(() => pokeSquash.set(0), 110);
    const now = performance.now();
    if (now-clickT<900) clicks++; else clicks=1;
    clickT = now;
    if (clicks>=5) { clicks=0; celebrate(); return; }
    if (isLocked()) return;
    playExpression(rng.next()>.5 ? 'excited' : 'proud', 2600); setMood('happy');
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
    poseTilt.set(ddx>=0?14:-14); // 顺着拖动方向侧倾，和 notifying 的抬头明显区分
    orbWrap.dataset.tx=`translate(${baseX+ddx}px,${baseY+ddy}px)`;
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return; dragging=false; delete orbWrap.dataset.drag;
    // 拖拽结束只记交互，不弹对话气泡；对话框只在「点击」时出现
    if (moved) {
      markInteraction(); window.__bugbotJustDragged = performance.now();
      // 松手回弹：体态弹簧从侧倾/挤压弹回中立
      poseTilt.set(0); poseLift.set(0); poseSX.set(1); poseSY.set(1);
    }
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
    if (now < dizzyUntil) {
      // 缓慢晃头两下并逐渐收住，比原来的高频抖动自然得多
      const p = clamp((now - (dizzyUntil - DIZZY_MS)) / DIZZY_MS, 0, 1);
      const decay = 1 - p * 0.55;
      wobble = Math.sin(p * Math.PI * 4) * 9 * decay;
      shakeX = Math.sin(p * Math.PI * 8) * 3 * decay;
    }
    else if (orbWrap.dataset.mood==='shake') { const p=clamp((shakeUntil-now)/SHAKE_MS,0,1); wobble=Math.sin(t*26)*15*p; shakeX=Math.sin(t*22)*26*p; }
    let spinDeg = 0;
    if (celebrateFrom) {
      const sp = clamp((now - celebrateFrom) / CELEBRATE_MS, 0, 1);
      if (sp >= 1) celebrateFrom = 0;
      else { const e = sp < .5 ? 4*sp*sp*sp : 1-Math.pow(-2*sp+2,3)/2; spinDeg = e * 720; }
    }
    const tx = orbWrap.dataset.tx || '';
    if (introScale < 1) introScale = Math.min(1, introScale + 0.035);
    const introS = introScale < 1 ? ` scale(${introScale.toFixed(3)})` : '';
    const pk = pokeSquash.step();
    const sqx = poseSX.step() * (1 - pk * 0.12), sqy = poseSY.step() * (1 + pk * 0.12);
    orbWrap.style.transform = `${tx} translate3d(${(orbX.step()+shakeX).toFixed(2)}px,${(orbY.step()+breathe+poseLift.step()).toFixed(2)}px,0) rotate(${(orbX.value*.35+wobble+spinDeg+poseTilt.step()).toFixed(2)}deg) scale(${sqx.toFixed(3)},${sqy.toFixed(3)})${introS}`;
    // eyes —— 渲染逻辑统一由 BugBotCore 提供，这里只算 gaze 参数
    const blinkF = blinker.step(now);
    const b = blinker.blink;
    let ol, orr;
    if (blinkF == null) {
      ol = clamp(openL.step(), 0.04, 1.3);
      orr = clamp(openR.step(), 0.04, 1.3);
    } else {
      ol = clamp((b ? b.baseL : openL.target) * blinkF, 0.04, 1.4);
      orr = clamp((b ? b.baseR : openR.target) * blinkF, 0.04, 1.4);
      openL.value = ol; openR.value = orr;
    }
    const ps = pupilScale.step(), sy = shiftY.step();
    tilt.step();
    const ew = 1 - gazeProximity;
    const drx = (Math.sin(t * 0.83) * 0.5 + Math.sin(t * 1.71) * 0.28) * ew;
    const dry = (Math.cos(t * 0.71) * 0.42 + Math.cos(t * 1.33) * 0.22) * ew;
    const gx = clamp(gazeX.value, -12, 12) * ew + followX.step() + drx;
    const gy = clamp(gazeY.value, -12, 12) * ew + followY.step() + dry;
    const ryL = EYE_OPEN_RY * ol, ryR = EYE_OPEN_RY * orr;
    const maxY = Math.max(2, Math.min(ryL, ryR) - 17);
    const px = clamp(gx, -C.EYE_PUPIL_MAX_X, C.EYE_PUPIL_MAX_X);
    const py = clamp(gy, -maxY, maxY);

    renderEyeGeometry(eL, eR, { ol, orr, ps, sy, px, py, blinkF });
    const art = bakedEyeFor(currentExpr, now);
    if (!renderEyeArt(eL, eR, orbWrap, art, px) && orbWrap.dataset.eyeart) {
      delete orbWrap.dataset.eyeart;
    }
    // cards
    cards.forEach(c=>{ const s=c._bugbotSpring; if(s) c.style.transform=`translate3d(${s.tx.step().toFixed(2)}px,${s.ty.step().toFixed(2)}px,0) rotateX(${s.rx.step().toFixed(2)}deg) rotateY(${s.ry.step().toFixed(2)}deg)`; });
    stepParticles();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* 场景化表情：按语义名触发表情，保证"什么场景出什么表情" */
  function emote(sceneName, hold) {
    const name = resolveSceneExpression(sceneName);
    if (!name) return false;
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
    celebrate, poke, dizzy: () => { if (!isLocked()) enterDizzy(performance.now()); },
    confetti: confettiBurst, expression: playExpression,
    emote, scenes: Object.keys(SCENE_EXPR), expressionCount: Object.keys(EXPR).length,
    setBallColor, getBallColor: () => (orbWrap && orbWrap.dataset.ball === 'dark') ? 'dark' : 'light'
  };
})();
