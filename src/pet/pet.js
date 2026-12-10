/* 桌面宠物：眼神跟随 / 眨眼 / 表情状态机 / 拖拽与点击 */
(function () {
  'use strict';
  const api = window.bugbot;
  const pet = document.getElementById('pet');
  const bot = document.getElementById('bot');
  const bubble = document.getElementById('bubble');
  const pupilL = document.getElementById('pupilL');
  const pupilR = document.getElementById('pupilR');
  const eyeL = document.querySelector('.eye-l');
  const eyeR = document.querySelector('.eye-r');

  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const LINES = LANG === 'en'
    ? {
        idle: ['Daydreaming… tap me!', 'I ate all the bugs today~', 'Play with me a little?', 'Waiting for you 👀', 'Wanna chat?'],
        serious: ['Focusing, one sec~', 'Shh— I am concentrating', 'You look busy, I will stay quiet', 'Focus mode: ON'],
        happy: ['Hehe, yay!', 'Tap me again~', 'You think I am cute, right?'],
        curious: ['Hmm? What is this?', 'What are you looking at?', 'Curious~']
      }
    : {
        idle: ['发呆中…点点我呀！', '今天的 bug 都被我吃掉啦～', '陪我玩一会儿嘛～', '我在等你哦 👀', '要不要聊聊天？'],
        serious: ['认真工作中，稍等一下～', '嘘——我在专注', '检测到你在忙，我先安静会儿', '专注模式：开启'],
        happy: ['嘿嘿，开心！', '再点我一下嘛～', '你也觉得我可爱对不对！'],
        curious: ['咦？这是什么？', '你在看什么呀？', '好奇脸.jpg']
      };

  let mood = 'idle';      // idle | serious | happy | curious | sleepy | surprised | thinking | busy
  let frontState = 'idle'; // 主进程推送：用户是否在使用其他应用
  let bubbleTimer = null;

  /* ---- 眼神跟随鼠标（全局坐标） ---- */
  let mouse = { x: null, y: null };
  async function pollCursor() {
    try {
      const info = await api.cursor();
      if (info && info.point && info.bounds) {
        mouse.x = info.point.x - info.bounds.x;
        mouse.y = info.point.y - info.bounds.y;
        applyLook();
      }
    } catch (_) {}
  }
  function applyLook() {
    if (mouse.x == null) return;
    const cx = 84, cy = 88, max = 8;
    let dx = (mouse.x - cx) / 84;
    let dy = (mouse.y - cy) / 84;
    dx = Math.max(-1, Math.min(1, dx));
    dy = Math.max(-1, Math.min(1, dy));
    const lx = dx * max, ly = dy * max;
    const baseL = pupilL.getAttribute('data-base');
    // 用 transform 相对移动瞳孔
    pupilL.style.transform = 'translate(' + lx.toFixed(1) + 'px,' + ly.toFixed(1) + 'px)';
    pupilR.style.transform = 'translate(' + lx.toFixed(1) + 'px,' + ly.toFixed(1) + 'px)';
  }
  setInterval(pollCursor, 40);

  /* ---- 眨眼 ---- */
  function blink() {
    if (mood === 'sleepy' || mood === 'serious') return;
    eyeL.classList.add('blink');
    eyeR.classList.add('blink');
    setTimeout(() => {
      eyeL.classList.remove('blink');
      eyeR.classList.remove('blink');
    }, 130);
  }
  function scheduleBlink() {
    const delay = 1800 + Math.random() * 3600;
    setTimeout(() => { blink(); scheduleBlink(); }, delay);
  }
  scheduleBlink();

  /* ---- 表情状态机 ---- */
  function setMood(next, holdMs) {
    mood = next;
    pet.setAttribute('data-mood', next);
    if (holdMs) {
      clearTimeout(setMood._t);
      setMood._t = setTimeout(() => setMood(frontState === 'busy' ? 'serious' : 'idle'), holdMs);
    }
  }

  function say(text, ms) {
    clearTimeout(bubbleTimer);
    bubble.textContent = text;
    bubble.classList.add('show');
    bubbleTimer = setTimeout(() => bubble.classList.remove('show'), ms || 3200);
  }

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  // 空闲时主动用各种表情吸引用户
  function idlePlay() {
    if (frontState === 'busy') return;
    const moods = ['happy', 'curious', 'surprised', 'idle', 'sleepy'];
    const m = pick(moods);
    setMood(m, 2600);
    if (m !== 'idle') say(pick(LINES[m] || LINES.idle), 2600);
  }
  setInterval(idlePlay, 6000);

  // 主进程推送前台应用状态
  api.on('front-state', (state) => {
    frontState = state;
    if (state === 'busy') {
      setMood('serious');
      say(pick(LINES.serious), 2600);
    } else {
      setMood('idle');
      say(pick(LINES.idle), 2400);
    }
  });

  // 聊天窗口可请求宠物切换表情
  api.on('pet:emote', (data) => {
    if (!data || !data.mood) return;
    setMood(data.mood, data.hold || 2500);
    if (data.text) say(data.text, data.hold || 2500);
  });

  /* ---- 拖拽 vs 点击 ---- */
  let dragging = false, moved = false, start = null, origin = null;
  pet.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; // 仅左键
    dragging = true;
    moved = false;
    start = { x: e.screenX, y: e.screenY };
    api.invoke('pet:bounds').then((b) => { origin = b; });
    pet.setPointerCapture && pet.setPointerCapture(e.pointerId);
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging || !start) return;
    const dx = e.screenX - start.x, dy = e.screenY - start.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
    if (moved && origin) {
      api.invoke('pet:move', { x: origin.x + dx, y: origin.y + dy });
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (!dragging) return;
    dragging = false;
    if (!moved) {
      // 视为点击：弹出四选项菜单
      setMood('happy', 1400);
      api.invoke('pet:click');
    }
    start = null; origin = null;
  });

  // 初始招呼
  setTimeout(() => { setMood('curious', 2200); say(LANG === 'en' ? 'Hi! Tap me~' : '嗨！点点我～', 3000); }, 900);
})();
