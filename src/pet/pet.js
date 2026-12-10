/* ============================================================
   BugBot 桌面宠物 —— 平台特化交互层
   共享表情数据 / 弹簧 / 眨眼 / 眼形渲染统一来自 window.BugBotCore。
   本文件只负责桌面特有行为：IPC 鼠标跟随、拖拽、前台认真态、四选项菜单联动。
   ============================================================ */
(function () {
  'use strict';

  const C = window.BugBotCore;
  if (!C) { console.error('[BugBot] 缺少 bugbot-core.js'); return; }
  const {
    Spring, BlinkEngine, EXPR, POOLS, BORED_EYE, SCENE_EXPR,
    TIMING, EYE_OPEN_RY, createRng, resolveSceneExpression,
    applyFx, bakedEyeFor, renderEyeGeometry, renderEyeArt
  } = C;
  const {
    DIZZY_MS, SHAKE_MS, WAKING_MS, CELEBRATE_MS,
    SPIN_CHARGE_MS, T_BORED, T_STANDBY, T_SLEEP,
    BLINK_IDLE_MIN, BLINK_IDLE_SPAN, BLINK_ACTIVE_MIN, BLINK_ACTIVE_SPAN
  } = TIMING;

  const api = window.bugbot || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const clamp = C.clamp;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 庆祝球：干净的纯黑圆（与网页版一致，用户选定，无眼睛/纹理/高光） ---------- */
  const cvs3d = $('#orb-3d-canvas');
  const ctx3d = cvs3d ? cvs3d.getContext('2d') : null;
  function drawOrb3D(sp) {
    if (!ctx3d || !cvs3d) return;
    const W = cvs3d.width, H = cvs3d.height, cx = W / 2, cy = H / 2, R = W * 0.376;
    ctx3d.clearRect(0, 0, W, H);
    // 轻微缩放 + 浮动表达庆祝动感，3 秒后平滑回到正常有表情的球
    const pulse = 1 + Math.sin(sp * Math.PI * 4) * 0.05;
    const floatY = Math.sin(sp * Math.PI * 2) * R * 0.04;
    ctx3d.beginPath();
    ctx3d.arc(cx, cy + floatY, R * pulse, 0, Math.PI * 2);
    ctx3d.fillStyle = '#0a0d16';
    ctx3d.fill();
  }
  let dizzyUntil = 0, shakeUntil = 0, wakingUntil = 0, celebrateSpinFrom = 0;
  let spinCharge = 0;
  let lastInteraction = performance.now();
  function markInteraction() { lastInteraction = performance.now(); }

  /* ---------- 眼睛 DOM ---------- */
  const orbWrap = $('#orb-wrap');
  const orbX = new Spring(0, 0.07, 0.82), orbY = new Spring(0, 0.07, 0.82);
  const eL = { look: $('.eye-l .eye-look'), ball: $('#eyeball-l'), rim: $('#eye-rim-l'), clip: $('#eye-clip-ell-l'), white: $('#pupil-white-l'), pupil: $('#pupil-l'), art: $('#eye-art-l'), artClip: $('#eye-art-clippath-l'), artPupil: $('#art-pupil-l') };
  const eR = { look: $('.eye-r .eye-look'), ball: $('#eyeball-r'), rim: $('#eye-rim-r'), clip: $('#eye-clip-ell-r'), white: $('#pupil-white-r'), pupil: $('#pupil-r'), art: $('#eye-art-r'), artClip: $('#eye-art-clippath-r'), artPupil: $('#art-pupil-r') };
  let currentExpr = 'happy';
  const rng = createRng();
  const blinker = new BlinkEngine();

  const openL = new Spring(1, 0.16, 0.66), openR = new Spring(1, 0.16, 0.66);
  const gazeX = new Spring(0, 0.2, 0.66), gazeY = new Spring(0, 0.2, 0.66);
  const pupilScale = new Spring(1, 0.14, 0.72);
  const tilt = new Spring(0, 0.12, 0.78), eyeShiftY = new Spring(0, 0.12, 0.78);
  const followX = new Spring(0, 0.3, 0.68), followY = new Spring(0, 0.3, 0.68);
  let gazeProximity = 0;

  function startBlink(double = false) {
    return blinker.start(performance.now(), openL.target, openR.target, double);
  }

  let holdingUntil = 0, scene = 'arrival';
  let sceneLockUntil = 0; // 场景表情锁

  function applyExpression(name) {
    currentExpr = name;
    const e = EXPR[name] || EXPR.idle;
    openL.set(e[0]); openR.set(e[1]);
    gazeX.set(e[2]); gazeY.set(e[3]);
    pupilScale.set(e[4]); tilt.set(e[5]); eyeShiftY.set(e[6]);
    applyFx(orbWrap, name);
  }
  applyExpression('happy');

  function setMood(name) {
    if (orbWrap) orbWrap.dataset.mood = name;
    const ring = $('#focus-ring');
    if (ring) ring.style.opacity = name === 'focused' ? '1' : '0';
  }
  function isSequenceLocked() { return !!(orbWrap && /^(dizzy|shake|waking|celebrate|focused)$/.test(orbWrap.dataset.mood)); }
  function playExpression(name, hold = 2600) { applyExpression(name); holdingUntil = performance.now() + hold; }

  function enterDizzy(now) {
    spinCharge = 0; blinker.cancel(); dizzyUntil = now + DIZZY_MS; shakeUntil = 0; wakingUntil = 0;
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
    if (scene === 'arrival') {
      applyExpression(rng.draw(POOLS.ARRIVAL, 'arrival'));
      holdingUntil = now + 2400 + rng.next() * 1400;
    } else {
      applyExpression(rng.draw(POOLS.IDLE, 'idle'));
      holdingUntil = now + 2800 + rng.next() * 2600;
    }
  }, 900);

  /* ---------- 情绪状态机（逐帧照搬 grokbot 状态机 + 认真态） ----------
     5min 负面情绪随机 / 30min 待机 / 35min 睡眠 / 摇醒 waking→idle 1.6s */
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
    if (away >= T_BORED && mood !== 'bored') { setMood('bored'); applyMoodExpression(rng.draw(POOLS.BORED, 'bored')); return; }
    if (away < T_BORED && mood === 'bored') { setMood('happy'); scene = 'arrival'; holdingUntil = now + 600; }
  }, 700);

  /* ---------- 自然眨眼（照搬） ---------- */
  function scheduleBlink() {
    setTimeout(() => {
      if (!(orbWrap && orbWrap.dataset.mood === 'focused')) startBlink(Math.random() < 0.22);
      scheduleBlink();
    }, (performance.now() - lastInteraction > 6000)
      ? BLINK_IDLE_MIN + Math.random() * BLINK_IDLE_SPAN
      : BLINK_ACTIVE_MIN + Math.random() * BLINK_ACTIVE_SPAN);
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
          if (speed > 0.45 && !inCycle) {
            spinCharge = Math.min(SPIN_CHARGE_MS, spinCharge + dt);
            if (spinCharge >= SPIN_CHARGE_MS) enterDizzy(now);
          }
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

  /* ---------- 球体颜色切换（白球 ↔ 黑球） ---------- */
  function setBallColor(dark) {
    if (!orbWrap) return;
    if (dark) orbWrap.dataset.ball = 'dark';
    else delete orbWrap.dataset.ball;
  }

  /* ---------- 庆祝：纯黑圆转场，结束回到有表情的正常状态 ---------- */
  function startCelebrate() {
    setMood('celebrate');
    playExpression('celebrate', CELEBRATE_MS + 400);
    if (!reduced) celebrateSpinFrom = performance.now();
    if (orbWrap) orbWrap.dataset.spinning = 'true';
    setTimeout(() => {
      celebrateSpinFrom = 0;
      if (orbWrap) delete orbWrap.dataset.spinning;
      setMood('happy');
      applyFx(orbWrap, 'happy');
      applyExpression('happy');
      holdingUntil = performance.now() + 1400;
    }, CELEBRATE_MS);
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
      const name = resolveSceneExpression(key);
      if (!name) return;
      if (name === 'celebrate') { startCelebrate(); return; }
      setMood(isSequenceLocked() ? orbWrap.dataset.mood : 'happy');
      playExpression(name, hold);
      sceneLockUntil = performance.now() + hold;
      markInteraction();
    });
    /* 菜单换色：主进程转发到桌宠渲染进程 */
    api.on('pet:ball-color', (data) => {
      const dark = (data && typeof data === 'object') ? !!data.dark : !!data;
      setBallColor(dark);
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
      startCelebrate();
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
    playExpression(rng.draw(POOLS.TEASE, 'tease'), 1700);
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
        const sp = clamp((now - celebrateSpinFrom) / CELEBRATE_MS, 0, 1);
        if (sp >= 1) { celebrateSpinFrom = 0; if (orbWrap) delete orbWrap.dataset.spinning; }
        else { const e = sp < 0.5 ? 4 * sp * sp * sp : 1 - Math.pow(-2 * sp + 2, 3) / 2; drawOrb3D(e); spinning = true; }
      }
      orbWrap.style.transform = `translate3d(${(orbX.step() + shakeX).toFixed(2)}px, ${(orbY.step() + breathe).toFixed(2)}px, 0) rotate(${(orbX.value * 0.35 + wobble).toFixed(2)}deg)`;
      if (spinning) { /* 3D canvas 接管显示 */ }
    }
    {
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
      const ps = pupilScale.step(), sy = eyeShiftY.step();
      tilt.step();
      const exprWeight = 1 - gazeProximity;
      const driftX = (Math.sin(t * 0.83) * 0.5 + Math.sin(t * 1.71) * 0.28) * exprWeight;
      const driftY = (Math.cos(t * 0.71) * 0.42 + Math.cos(t * 1.33) * 0.22) * exprWeight;
      const gx = clamp(gazeX.value, -12, 12) * exprWeight + followX.step() + driftX;
      const gy = clamp(gazeY.value, -12, 12) * exprWeight + followY.step() + driftY;
      const ryL = EYE_OPEN_RY * ol, ryR = EYE_OPEN_RY * orr;
      const maxY = Math.max(2, Math.min(ryL, ryR) - 17);
      const px = clamp(gx, -C.EYE_PUPIL_MAX_X, C.EYE_PUPIL_MAX_X);
      const py = clamp(gy, -maxY, maxY);

      renderEyeGeometry(eL, eR, { ol, orr, ps, sy, px, py, blinkF });
      const art = bakedEyeFor(currentExpr, now);
      if (!renderEyeArt(eL, eR, orbWrap, art, px) && orbWrap && orbWrap.dataset.eyeart) {
        delete orbWrap.dataset.eyeart;
      }
    }
    const starOrbit = $('#star-orbit');
    if (starOrbit) starOrbit.style.animationDuration = (now < dizzyUntil) ? '0.55s' : '1.1s';
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 调试接口 / 菜单联动接口
  window.__bugbot = {
    emote: (name) => {
      const expr = resolveSceneExpression(name);
      if (!expr) return false;
      if (expr === 'celebrate') { startCelebrate(); return true; }
      setMood('happy'); playExpression(expr, 2600); return true;
    },
    expressionCount: Object.keys(EXPR).length,
    getMood: () => orbWrap && orbWrap.dataset.mood,
    setBallColor,
    getBallColor: () => (orbWrap && orbWrap.dataset.ball === 'dark') ? 'dark' : 'light'
  };
})();
