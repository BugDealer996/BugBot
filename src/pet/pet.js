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
    applyFx, bakedEyeFor, renderEyeGeometry, renderEyeArt, poseFor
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

  let dizzyUntil = 0, shakeUntil = 0, wakingUntil = 0, celebrateSpinFrom = 0;
  let spinCharge = 0, dizzyCooldownUntil = 0;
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
  // 体态弹簧：同一张认证脸，靠身体动作区分「抬头一惊」与「拖拽侧倾」
  const poseTilt = new Spring(0, 0.14, 0.74), poseLift = new Spring(0, 0.14, 0.74);
  const poseSX = new Spring(1, 0.16, 0.72), poseSY = new Spring(1, 0.16, 0.72);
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
    const pose = poseFor(name);
    poseTilt.set(pose ? pose.tilt : 0); poseLift.set(pose ? pose.liftY : 0);
    poseSX.set(pose ? pose.scaleX : 1); poseSY.set(pose ? pose.scaleY : 1);
    if (orbWrap) { if (pose) orbWrap.dataset.pose = name; else delete orbWrap.dataset.pose; }
    applyFx(orbWrap, name);
  }
  applyExpression('happy');

  function setMood(name) {
    if (orbWrap) orbWrap.dataset.mood = name;
    const ring = $('#focus-ring');
    if (ring) ring.style.opacity = name === 'focused' ? '1' : '0';
  }
  // 行为层表情有效期：理解脑通过 pet:emote 发出表情后，认真态在有效期内不再抢占。
  // focused 从「硬锁序列」中移除——它只是没有新判断时的底子，不再是 1e9 永久锁。
  let behaviorHoldUntil = 0;
  const FOCUSED_HOLD = 8000;
  function isSequenceLocked() { return !!(orbWrap && /^(dizzy|shake|waking|celebrate)$/.test(orbWrap.dataset.mood)); }
  function playExpression(name, hold = 2600) { applyExpression(name); holdingUntil = performance.now() + hold; }

  function enterDizzy(now) {
    spinCharge = 0; dizzyCooldownUntil = now + 8000;
    blinker.cancel(); dizzyUntil = now + DIZZY_MS; shakeUntil = 0; wakingUntil = 0;
    setMood('dizzy');
    // 头晕固定八字眼（蝴蝶结），不随机切换，避免"头晕专场"闪烁
    playExpression('dizzy', DIZZY_MS);
  }

  /* ---------- 场景轮换：由系统状态确定性驱动，不随机抽牌 ----------
     规则（可预期、随环境变化）：
     - 前台忙 → focused（由 front-state 锁定，此处跳过）
     - 刚回来 arrival → surprised
     - 夜间时段（22:00–06:00）→ drowsy，长时间无交互再由状态机进 sleeping
     - 白天空闲 → 固定序列 idle → approving → playful → idle 轮转
     时长也固定，不用随机数，保证每次行为一致。 */
  // 待机小动作轮换：全部是已有表情，零新增素材。拉长每种停留让过渡更从容。
  const IDLE_CYCLE = ['idle', 'approving', 'playful', 'curious', 'humming', 'calm', 'listening', 'idle', 'shy'];
  let idleCycleIndex = 0;
  setInterval(() => {
    const now = performance.now();
    if (now < holdingUntil || now < sceneLockUntil) return;
    if (orbWrap && /^(bored|dizzy|shake|waking|celebrate)$/.test(orbWrap.dataset.mood)) return;
    // 认真态也保留轻微小动作：不切 mood、不打断专注，只在专注里偶尔眨一下/好奇一下。
    if (orbWrap && orbWrap.dataset.mood === 'focused') {
      if (idleCycleIndex++ % 5 === 0) applyExpression('curious');
      holdingUntil = now + 4000;
      return;
    }
    if (scene === 'arrival') {
      applyExpression('surprised');
      holdingUntil = now + 3000;
      scene = 'idle';
    } else {
      const hour = new Date().getHours();
      const night = hour >= 22 || hour < 6;
      const expr = night ? 'drowsy' : IDLE_CYCLE[idleCycleIndex++ % IDLE_CYCLE.length];
      applyExpression(expr);
      holdingUntil = now + 5200;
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
    if (away >= T_BORED && mood !== 'bored') {
      // 无聊表情按离开时长确定性递进，而非随机：先疑惑 → 再困倦
      setMood('bored');
      applyMoodExpression(away >= T_BORED * 2 ? 'drowsy' : 'confused');
      return;
    }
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

  /* ---------- 桌面适配：全局鼠标跟随（IPC 轮询） ----------
     眼神跟随范围放大：原来鼠标贴近窗口(reach=0.95 宽)才会看，观感"发呆"。
     现在分两段：近距(0.95 宽)全强度看向鼠标；远距延伸到 2.6 倍宽度仍弱跟随，
     像真人在余光里留意鼠标。球体位移只吃近距强度，避免整只球跟着鼠标到处飘。 */
  let winBounds = null, cursorPoint = null;
  let gazeActiveUntil = 0; // 眼神活跃窗：鼠标停下后仍短暂保持跟随，避免边界抖动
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
          const reach = winBounds.width * 0.95;          // 近距：全强度
          const farReach = winBounds.width * 2.6;         // 远距：弱跟随余光
          const nearP = clamp(1 - (dist - reach * 0.45) / (reach * 0.55), 0, 1);
          const farP = clamp(1 - (dist - reach) / (farReach - reach), 0, 1) * 0.45;
          gazeProximity = Math.max(nearP, farP);
          if (gazeProximity > 0.05) gazeActiveUntil = performance.now() + 900;
          followX.set(nx * 15 * gazeProximity);
          followY.set(ny * 14 * gazeProximity);
          orbX.set(nx * 6 * nearP);   // 球体位移只吃近距，远距不飘
          orbY.set(ny * 5 * nearP);
          // 高速甩动累计 → 头晕（与网页版一致：高阈值 + 8s 冷却）
          const now = performance.now();
          const dt = Math.max(10, now - (pollCursor._lt || now));
          const distMove = Math.hypot(cursorPoint.x - (pollCursor._lx || cursorPoint.x), cursorPoint.y - (pollCursor._ly || cursorPoint.y));
          const speed = distMove / dt;
          const inCycle = orbWrap && /^(dizzy|shake|waking)$/.test(orbWrap.dataset.mood);
          if (speed > 0.8 && !inCycle && now > dizzyCooldownUntil) {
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

  /* ---------- 桌面适配：拖拽（区分点击/拖动） ----------
     丝滑策略：
     - 坐标必须用 screenX/screenY（全局屏幕坐标）：clientX/clientY 是窗口内坐标，
       窗口一动基准就漂移，会把「上一帧的位移」当成新位移，造成来回跳/拖影；
     - 用 send（单向）而非 invoke（等返回），避免每个 mousemove 等 IPC 往返；
     - 用 rAF 节流，一帧最多发一次坐标；
     - 拖动时不改体态（不侧倾/不挤压），只有眼睛跟着表情走；
     - 落盘推迟到 mouseup 的 pet:move-end，主进程不再逐帧写磁盘。 */
  let dragging = false, dragMoved = false, dragStart = null;
  let pendingMove = null, moveRaf = 0;
  function flushMove() {
    moveRaf = 0;
    if (!pendingMove) return;
    if (typeof api.send === 'function') api.send('pet:move', pendingMove);
    else if (typeof api.invoke === 'function') api.invoke('pet:move', pendingMove);
    pendingMove = null;
  }
  const pointerX = (e) => Number.isFinite(e.screenX) ? e.screenX : e.clientX;
  const pointerY = (e) => Number.isFinite(e.screenY) ? e.screenY : e.clientY;
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true; dragMoved = false;
    dragStart = { x: pointerX(e), y: pointerY(e) };
    if (typeof api.invoke === 'function') api.invoke('pet:bounds').then((b) => { dragStart.win = b; }).catch(() => {});
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging || !dragStart || !dragStart.win) return;
    const dx = pointerX(e) - dragStart.x, dy = pointerY(e) - dragStart.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      if (!dragMoved) {
        dragMoved = true; setMood('happy'); playExpression('dragging', 1200);
        // 拖动期间关闭液态玻璃重滤镜，避免每帧重算噪声导致掉帧；松手恢复
        if (orbWrap) orbWrap.dataset.dragging = 'true';
      }
      // 拖动中保持体态中立：不侧倾、不挤压，避免形变与掉帧叠加
      pendingMove = { x: dragStart.win.x + dx, y: dragStart.win.y + dy };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushMove);
    }
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; }
    flushMove(); // 保证最后一帧坐标送达
    if (dragMoved) {
      markInteraction();
      if (orbWrap) delete orbWrap.dataset.dragging; // 恢复完整液态玻璃质感
      if (typeof api.send === 'function') api.send('pet:move-end');
      else if (typeof api.invoke === 'function') api.invoke('pet:move-end');
      // 松手：体态保持中立即可（拖动中未形变），无需回弹
      poseTilt.set(0); poseLift.set(0); poseSX.set(1); poseSY.set(1);
    }
    else if (typeof api.invoke === 'function') { api.invoke('pet:click'); }  // 左键点击 → 四选项菜单
  });

  /* ---------- 桌面适配：监视系统活动 → 特定场景特定反应 ----------
     根据前台应用名做确定性映射（不是随机）：
       编码 IDE     → focused（认真盯屏幕）
       文档/写作    → writing
       会议/视频    → listening
       浏览器/其它  → focused（通用认真态）
     BugBot 自身前台 → idle（面向用户，空闲吸引） */
  const APP_SCENE = [
    [/code|vscode|xcode|cursor|sublime|intellij|idea|atom|终端|terminal/i, 'focused'],
    [/word|pages|wps|docs|writer|notion|typora|obsidian|写作|文档/i, 'writing'],
    [/zoom|meet|teams|facetime|腾讯会议|会议|视频|slack/i, 'listening']
  ];
  function sceneForApp(app) {
    for (const [re, scene] of APP_SCENE) if (re.test(app || '')) return scene;
    return 'focused';
  }
  if (typeof api.on === 'function') {
    api.on('front-state', (payload) => {
      // 兼容旧格式（'busy' / 'idle' 字符串）
      const state = typeof payload === 'string' ? payload : (payload && payload.state);
      const app = (payload && typeof payload === 'object') ? payload.app : '';
      if (state === 'busy') {
        // 行为层表情仍在有效期内 → 理解脑优先，认真态不抢占（改动1/3）
        if (performance.now() < behaviorHoldUntil) return;
        const scene = sceneForApp(app);
        const expr = (SCENE_EXPR && SCENE_EXPR[scene]) ? SCENE_EXPR[scene] : 'focused';
        if (!isSequenceLocked() || orbWrap.dataset.mood !== 'focused') {
          setMood('focused');
          // 有限时长底子，不再 1e9 锁死；到期后由场景轮换/情绪状态机接手
          playExpression(expr, FOCUSED_HOLD);
        }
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

  /* ---------- 庆祝：本体带表情转两圈，结束回到正常状态（不藏球/不切黑圆） ---------- */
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
      // 理解脑表情有效期：与场景锁同步，期间认真态(front-state)不再抢占
      behaviorHoldUntil = sceneLockUntil;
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
    if (now < behaviorHoldUntil) return; // 理解脑表情有效期内，不被逗弄打断
    if (now - hover.t < 700) return;
    const r = orbWrap.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (Math.hypot(hover.x - cx, hover.y - cy) > r.width * 0.9) return;
    hoverCurious = true; lastInteraction = now; setMood('happy');
    playExpression(rng.draw(POOLS.TEASE, 'tease'), 1700);
    startBlink(true);
  }, 220);

  /* ---------- updateLights（脏检查：光源位置真正变化时才写，避免重算整条滤镜链） ---------- */
  let lastLightKey = '';
  function updateLights() {
    const ol = $('#orb-light');
    if (!ol) return;
    const nx = cursorPoint && winBounds ? clamp((cursorPoint.x - (winBounds.x + winBounds.width / 2)) / (winBounds.width || 1), -1, 1) : 0;
    const ny = cursorPoint && winBounds ? clamp((cursorPoint.y - (winBounds.y + winBounds.height / 2)) / (winBounds.height || 1), -1, 1) : 0;
    const x = String(140 + nx * 130), y = String(80 + ny * 110);
    const key = x + ',' + y;
    if (key !== lastLightKey) { lastLightKey = key; ol.setAttribute('x', x); ol.setAttribute('y', y); }
  }
  setInterval(updateLights, 100);

  /* ---------- 主动画循环（自适应帧率 + 脏检查，消除常态掉帧） ----------
     带 5 层 SVG 滤镜的球体每帧重绘很贵。策略：
     - 活跃态（拖拽/眨眼/表情序列/鼠标靠近/弹簧未收敛）→ 全速 60fps；
     - 静止态 → 限制到 ~30fps，且 transform 字符串不变就不写；
     - 所有子 spring 收敛后才判定静止，保证收敛动画依旧丝滑。 */
  const t0 = performance.now();
  let lastDraw = 0, lastTransform = '';
  function isAnimating(now) {
    if (dragging || blinker.blink || now < dizzyUntil || now < shakeUntil || now < wakingUntil) return true;
    if (celebrateSpinFrom) return true;
    if (orbWrap && /^(dizzy|shake|waking|celebrate)$/.test(orbWrap.dataset.mood || '')) return true;
    // 视野放大后远距也会跟随：用活跃窗判断而非 gazeProximity，鼠标停下即降帧省电
    if (now < gazeActiveUntil) return true;
    var springs = [orbX, orbY, poseTilt, poseLift, poseSX, poseSY, openL, openR, gazeX, gazeY, pupilScale, tilt, eyeShiftY, followX, followY];
    for (var i = 0; i < springs.length; i++) if (!springs[i].isSettled()) return true;
    return false;
  }
  function frame(now) {
    const active = isAnimating(now);
    // 静止态跳帧到 ~30fps；活跃态每帧都画
    if (!active && now - lastDraw < 32) { requestAnimationFrame(frame); return; }
    lastDraw = now;
    const t = (now - t0) / 1000;
    if (orbWrap) {
      const breathe = Math.sin(t * 1.1) * 3;
      let wobble = 0, shakeX = 0;
      if (now < dizzyUntil) {
        // 缓慢晃头两下并逐渐收住，比原来的高频抖动自然得多
        const p = clamp((now - (dizzyUntil - DIZZY_MS)) / DIZZY_MS, 0, 1);
        const decay = 1 - p * 0.55;
        wobble = Math.sin(p * Math.PI * 4) * 9 * decay;
        shakeX = Math.sin(p * Math.PI * 8) * 3 * decay;
      }
      else if (orbWrap.dataset.mood === 'shake') {
        const p = clamp((shakeUntil - now) / SHAKE_MS, 0, 1);
        wobble = Math.sin(t * 26) * 15 * p; shakeX = Math.sin(t * 22) * 26 * p;
      }
      let spinDeg = 0;
      if (celebrateSpinFrom) {
        const sp = clamp((now - celebrateSpinFrom) / CELEBRATE_MS, 0, 1);
        if (sp >= 1) { celebrateSpinFrom = 0; if (orbWrap) delete orbWrap.dataset.spinning; }
        else { const e = sp < 0.5 ? 4 * sp * sp * sp : 1 - Math.pow(-2 * sp + 2, 3) / 2; spinDeg = e * 720; }
      }
      const transform = `translate3d(${(orbX.step() + shakeX).toFixed(2)}px, ${(orbY.step() + breathe + poseLift.step()).toFixed(2)}px, 0) rotate(${(orbX.value * 0.35 + wobble + spinDeg + poseTilt.step()).toFixed(2)}deg) scale(${poseSX.step().toFixed(3)}, ${poseSY.step().toFixed(3)})`;
      if (transform !== lastTransform) { lastTransform = transform; orbWrap.style.transform = transform; }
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
