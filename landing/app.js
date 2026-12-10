/* 介绍页：中英双语 + 有趣交互（眼神跟随、眨眼、拖拽、台词、滚动进入） */
(function () {
  'use strict';

  const I18N = {
    zh: {
      navFeatures: '功能', navHow: '玩法', navGet: '下载',
      kicker: '本地优先 · 中英双语 · 你的小搭档',
      heroTitle: '桌面上，<br /><em>养一只小机器人。</em>',
      heroLede: '它能聊天、能传文件、能帮你把文字收拾干净。<br />你不用它的时候，它会自己找乐子等你回来。',
      heroBtn: '下载 BugBot', heroBtn2: '看看能做什么',
      heroMicro: 'macOS · 开源免费 · 数据只留在你的电脑里',
      stageHint: '动动鼠标，它会看着你 · 拖动它试试',
      featEyebrow: '能做什么',
      featTitle: '一身小本事，<br />都藏在这一只里。',
      howEyebrow: '怎么玩', howTitle: '左键，就够了。',
      getTitle: '把它放到桌面上吧。',
      getDesc: '下载后打开就是一只小机器人。想聊天就先插入自己的 API，或者直接用它的本地小本领。',
      getBtn: '前往下载', getSource: '查看源码',
      footNote: '本地优先 · MIT 开源 · Made by BugDealer996',
      cards: [
        { ico: '◈', title: '拦下重复提问', desc: '问过的问题再问一次，它会先问你一句「还要继续吗」，帮你省下额度和时间。', tags: ['相似度 ≥90%', '本地判断', '零 API'] },
        { ico: '✦', title: '文字清洗压缩', desc: '把零宽字符、隐形标签和多余空行统统剥掉，只留下干净的正文，还能算出省了多少 token。', tags: ['纯本地', '零上传', '省 token'] },
        { ico: '⇪', title: '扫码传文件', desc: '点一下弹出二维码，手机扫一扫就能把文件传过来。关掉窗口，二维码就消失。', tags: ['一次性码', '手机直传', '用完即走'] },
        { ico: '✧', title: '自由对话 + 记忆', desc: '插入你自己的 OpenAI 兼容 API 就能聊天。本地记住你们的对话，越用越懂你。', tags: ['自带 API', '本地记忆', '越用越懂'] },
        { ico: '⤓', title: '导出 + 防重复下载', desc: '一键导出 Markdown / PDF。同名同大小的文件再下载会先确认，不下载就自动清理。', tags: ['Markdown / PDF', '重复提醒', '自动清理'] },
        { ico: '{ }', title: '导出 XML · 数字孪生', desc: '勾选想导出的部分：画像、对话、习惯、事件、文件、设置。结构化数据为未来的数字孪生打好底子。', tags: ['按需勾选', '结构化 XML', '密钥不导出'] }
      ],
      steps: [
        { title: '点一下小机器人', desc: '桌面上那只就是 BugBot，左键点击它唤出菜单。' },
        { title: '选一个功能', desc: '传输文件、插入 API、对话、退出——四个选项都在菜单里。' },
        { title: '拖到任意位置', desc: '按住它拖到桌面任何角落，闲着的时候它会做表情逗你玩。' }
      ],
      speeches: ['点点我呀～', '今天的 bug 都被我吃掉啦！', '陪我玩一会儿嘛～', '我在等你哦 👀', '要不要聊聊天？'],
      langLabel: 'EN'
    },
    en: {
      navFeatures: 'Features', navHow: 'How', navGet: 'Get',
      kicker: 'LOCAL-FIRST · BILINGUAL · YOUR LITTLE BUDDY',
      heroTitle: 'A tiny robot,<br /><em>right on your desktop.</em>',
      heroLede: 'It chats, moves files and tidies your text.<br />When you are away, it amuses itself until you come back.',
      heroBtn: 'Download BugBot', heroBtn2: 'See what it does',
      heroMicro: 'macOS · Open source & free · Your data stays on your Mac',
      stageHint: 'Move your mouse — it follows you · try dragging it',
      featEyebrow: 'WHAT IT DOES',
      featTitle: 'Little tricks galore,<br /><em style="font-style:normal;color:var(--muted)">all in one bot.</em>',
      howEyebrow: 'HOW TO PLAY', howTitle: 'Left click is all you need.',
      getTitle: 'Put it on your desktop.',
      getDesc: 'Open it and there is a little robot. Insert your own API to chat, or just use its local tricks.',
      getBtn: 'Go to download', getSource: 'View source',
      footNote: 'Local-first · MIT licensed · Made by BugDealer996',
      cards: [
        { ico: '◈', title: 'Blocks repeat questions', desc: 'Ask the same thing again and it asks first — "still continue?" Saves your credits and time.', tags: ['similarity ≥90%', 'on-device', 'zero API'] },
        { ico: '✦', title: 'Clean & compress text', desc: 'Strips zero-width chars, hidden tags and blank lines. Leaves only clean text — and shows tokens saved.', tags: ['100% local', 'zero upload', 'save tokens'] },
        { ico: '⇪', title: 'Scan to transfer', desc: 'One click shows a QR code. Scan with your phone to send files. Close the window and it is gone.', tags: ['one-time QR', 'phone to Mac', 'disposable'] },
        { ico: '✧', title: 'Chat + memory', desc: 'Insert your own OpenAI-compatible API to chat. It remembers locally and understands you over time.', tags: ['bring your API', 'local memory', 'learns you'] },
        { ico: '⤓', title: 'Export + duplicate guard', desc: 'Export Markdown / PDF in a tap. Same name & size asks before re-downloading; undownloaded files auto-clean.', tags: ['Markdown / PDF', 'dup check', 'auto-clean'] },
        { ico: '{ }', title: 'XML export · digital twin', desc: 'Pick which parts to export: profile, chats, habits, events, files, settings. Structured data ready for a future digital twin.', tags: ['selective', 'structured XML', 'no keys exported'] }
      ],
      steps: [
        { title: 'Tap the little bot', desc: 'That is BugBot on your desktop. Left-click to open the menu.' },
        { title: 'Pick a feature', desc: 'Transfer files, insert API, chat or quit — all in the menu.' },
        { title: 'Drag it anywhere', desc: 'Drag it to any corner. When idle, it pulls faces to get your attention.' }
      ],
      speeches: ['Tap me~', 'I ate all the bugs today!', 'Play with me a little?', 'Waiting for you 👀', 'Wanna chat?'],
      langLabel: '中'
    }
  };

  // 语言：优先 URL ?lang=，否则系统语言
  let lang = 'zh';
  const urlLang = new URLSearchParams(location.search).get('lang');
  if (urlLang) lang = /^zh|cn/i.test(urlLang) ? 'zh' : 'en';
  else if (navigator.language && !/^zh|cn/i.test(navigator.language)) lang = 'en';
  const T = I18N[lang];
  document.documentElement.lang = lang;

  function applyText() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const v = T[el.getAttribute('data-i18n')];
      if (v != null) el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const v = T[el.getAttribute('data-i18n-html')];
      if (v != null) el.innerHTML = v;
    });
    document.getElementById('langBtn').textContent = T.langLabel;
    document.getElementById('speech').textContent = T.speeches[0];

    // 卡片
    const cards = document.getElementById('cards');
    cards.innerHTML = '';
    T.cards.forEach((c, i) => {
      const el = document.createElement('article');
      el.className = 'card reveal';
      el.innerHTML =
        '<div class="num">0' + (i + 1) + '</div>' +
        '<div class="ico">' + c.ico + '</div>' +
        '<h3></h3><p></p><div class="tags">' + c.tags.map((t) => '<span>' + t + '</span>').join('') + '</div>';
      el.querySelector('h3').textContent = c.title;
      el.querySelector('p').textContent = c.desc;
      cards.appendChild(el);
    });

    // 步骤
    const steps = document.getElementById('steps');
    steps.innerHTML = '';
    T.steps.forEach((s, i) => {
      const el = document.createElement('div');
      el.className = 'step reveal';
      el.innerHTML = '<div class="n">0' + (i + 1) + '</div><h3></h3><p></p>';
      el.querySelector('h3').textContent = s.title;
      el.querySelector('p').textContent = s.desc;
      steps.appendChild(el);
    });
    observeReveals();
  }

  // 语言切换（保留在 URL，便于分享）
  document.getElementById('langBtn').addEventListener('click', () => {
    const next = lang === 'zh' ? 'en' : 'zh';
    const u = new URL(location.href);
    u.searchParams.set('lang', next);
    history.replaceState(null, '', u);
    lang = next;
    applyText();
    say(T.speeches[0]);
  });

  /* ---- 有趣交互：眼神跟随 / 眨眼 / 拖拽 / 台词 ---- */
  const bot = document.getElementById('heroBot');
  const stage = document.getElementById('stage');
  const speech = document.getElementById('speech');
  const hpL = document.getElementById('hpL');
  const hpR = document.getElementById('hpR');
  let speechTimer = null;

  function say(text) {
    clearTimeout(speechTimer);
    speech.textContent = text;
    speech.classList.add('show');
    speechTimer = setTimeout(() => speech.classList.remove('show'), 2600);
  }

  stage.addEventListener('mousemove', (e) => {
    const r = stage.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2);
    let dy = (e.clientY - cy) / (r.height / 2);
    dx = Math.max(-1, Math.min(1, dx));
    dy = Math.max(-1, Math.min(1, dy));
    const tx = (dx * 7).toFixed(1) + 'px,' + (dy * 7).toFixed(1) + 'px';
    hpL.style.transform = 'translate(' + tx + ')';
    hpR.style.transform = 'translate(' + tx + ')';
  });
  stage.addEventListener('mouseleave', () => {
    hpL.style.transform = '';
    hpR.style.transform = '';
  });

  function blink() {
    const eyes = bot.querySelectorAll('.eye-l, .eye-r ellipse, .mouth');
    bot.style.setProperty('--blink', '1');
    hpL.style.transition = 'transform .12s';
    const mouths = bot.querySelectorAll('ellipse');
    mouths.forEach((m) => { m.style.transformOrigin = 'center'; });
    // 简单眨眼：眼睛短暂压扁
    const eyeEls = bot.querySelectorAll('.eye-l ellipse, .eye-r ellipse');
    eyeEls.forEach((e) => { e.style.transform = 'scaleY(0.1)'; e.style.transition = 'transform .09s'; });
    setTimeout(() => eyeEls.forEach((e) => { e.style.transform = ''; }), 130);
    setTimeout(blink, 2200 + Math.random() * 3400);
  }
  setTimeout(blink, 2000);

  // 拖拽机器人（视觉位移）
  let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
  bot.addEventListener('mousedown', (e) => {
    dragging = true; moved = false;
    sx = e.clientX; sy = e.clientY;
    const tr = bot.style.transform || '';
    const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(tr);
    ox = m ? parseFloat(m[1]) : 0; oy = m ? parseFloat(m[2]) : 0;
    bot.style.animation = 'none';
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    bot.style.transform = 'translate(' + (ox + dx) + 'px,' + (oy + dy) + 'px)';
  });
  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    if (!moved) say(T.speeches[Math.floor(Math.random() * T.speeches.length)]);
  });

  // 滚动进入
  function observeReveals() {
    if (window.__revealObserver) window.__revealObserver.disconnect();
    window.__revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); window.__revealObserver.unobserve(en.target); } });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach((el) => window.__revealObserver.observe(el));
  }

  applyText();
  setTimeout(() => say(T.speeches[0]), 1200);
})();
