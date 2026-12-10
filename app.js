/* 介绍页：中英双语 + 有趣交互（眼神跟随、眨眼、拖拽、台词、滚动进入） */
(function () {
  'use strict';

  const I18N = {
    zh: {
      navFeatures: '功能', navLab: '表情', navHow: '玩法', navGet: '下载',
      kicker: '本地优先 · 中英双语 · 你的小搭档',
      heroTitle: '桌面上，<br /><em>养一只小机器人。</em>',
      heroLede: '它能聊天、能传文件、能帮你把文字收拾干净。<br />你不用它的时候，它会自己找乐子等你回来。',
      heroBtn: '下载 BugBot', heroBtn2: '看看能做什么',
      heroMicro: 'macOS · 开源免费 · 数据只留在你的电脑里',
      stageHint: '动动鼠标，它会看着你 · 拖动它试试',
      featEyebrow: '能做什么',
      // 场景实验室
      labEyebrow: '它的小情绪', labTitle: '戳戳这些场景，<br />看它变成什么样。',
      labLead: '同一只机器人，遇到不同的事，会露出不一样的表情。点一个试试。',
      labDefaultScene: '现在 · 发呆', labDefaultDesc: '点上面的场景,我会立刻变给你看。',
      labTip: '小提示：在真实的桌面版里，这些表情会在对应场景自动出现，不用你点。',
      scenes: [
        { id:'humming',   icon:'♫', name:'听歌',   mood:'calm',      deco:'',      desc:'戴上耳机听歌时，它会眯眼哼着调子，一脸惬意。' },
        { id:'notifying', icon:'✦', name:'收到通知', mood:'surprised', deco:'',     desc:'手机一响、消息一来，它眼睛一亮抬起头。' },
        { id:'dragging',  icon:'✥', name:'拖拽它',  mood:'surprised', deco:'',      desc:'被你拖着走的时候，它会一脸 surprised 地看着你。' },
        { id:'progress',  icon:'◌', name:'思考中',  mood:'progress',  deco:'progress', desc:'你问它问题时，它会变成一个转动的进度环，认真想。' },
        { id:'writing',   icon:'!', name:'书写中',  mood:'writing',   deco:'bang',    desc:'帮你整理文字时，它变成一个感叹号，埋头苦干。' },
        { id:'uploading', icon:'⇪', name:'上传中',  mood:'uploading', deco:'upload',  desc:'上传文件的瞬间，它化成三个依次亮起的点往上飘。' },
        { id:'working',   icon:'⌘', name:'写代码',  mood:'working',   deco:'',       desc:'你在写代码、做文档、赶 PPT 时，它眯眼专注陪着你。' },
        { id:'dizzy',     icon:'✹', name:'转晕了',  mood:'dizzy',     deco:'cross',   desc:'被你快速甩动鼠标转晕，它会冒出 X X 眼和一圈星星。' },
        { id:'celebrate', icon:'✺', name:'庆祝',    mood:'celebrate', deco:'blank',   desc:'下载成功、连点五次，它会开心地转成一只小黑球。' }
      ],
      featTitle: '一身小本事，<br />都藏在这一只里。',
      howEyebrow: '怎么玩', howTitle: '左键，就够了。',
      getTitle: '把它放到桌面上吧。',
      getDesc: '下载后打开就是一只小机器人。想聊天就先插入自己的 API，或者直接用它的本地小本领。',
      getBtn: '前往下载', getSource: '查看源码',
      footNote: '本地优先 · MIT 开源 · Made by BugDealer996',
      cards: [
        { ico: '◈', title: '拦下重复提问', desc: '问过的问题再问一次，它会先问你一句「还要继续吗」，帮你省下额度和时间。', tags: ['相似度 ≥90%', '本地判断', '零 API'], feature:'dup' },
        { ico: '✦', title: '文字清洗压缩', desc: '把零宽字符、隐形标签和多余空行统统剥掉，只留下干净的正文，还能算出省了多少 token。', tags: ['纯本地', '零上传', '省 token'], feature:'clean' },
        { ico: '⇪', title: '扫码传文件', desc: '点一下弹出二维码，手机扫一扫就能把文件传过来。关掉窗口，二维码就消失。', tags: ['一次性码', '手机直传', '用完即走'], feature:'qr' },
        { ico: '✧', title: '自由对话 + 记忆', desc: '插入你自己的 OpenAI 兼容 API 就能聊天。本地记住你们的对话，越用越懂你。', tags: ['自带 API', '本地记忆', '越用越懂'], feature:'chat' },
        { ico: '⤓', title: '导出 + 防重复下载', desc: '一键导出 Markdown / PDF。同名同大小的文件再下载会先确认，不下载就自动清理。', tags: ['Markdown / PDF', '重复提醒', '自动清理'], feature:'download' },
        { ico: '{ }', title: '导出 XML · 数字孪生', desc: '勾选想导出的部分：画像、对话、习惯、事件、文件、设置。结构化数据为未来的数字孪生打好底子。', tags: ['按需勾选', '结构化 XML', '密钥不导出'], feature:'xml' }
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
      navFeatures: 'Features', navLab: 'Moods', navHow: 'How', navGet: 'Get',
      kicker: 'LOCAL-FIRST · BILINGUAL · YOUR LITTLE BUDDY',
      heroTitle: 'A tiny robot,<br /><em>right on your desktop.</em>',
      heroLede: 'It chats, moves files and tidies your text.<br />When you are away, it amuses itself until you come back.',
      heroBtn: 'Download BugBot', heroBtn2: 'See what it does',
      heroMicro: 'macOS · Open source & free · Your data stays on your Mac',
      stageHint: 'Move your mouse — it follows you · try dragging it',
      featEyebrow: 'WHAT IT DOES',
      labEyebrow: 'ITS MOODS', labTitle: 'Poke a scene,<br />watch it change faces.',
      labLead: 'Same bot, different moments, different faces. Tap one to try.',
      labDefaultScene: 'Now · Idling', labDefaultDesc: 'Tap a scene above and I will show you instantly.',
      labTip: 'Tip: in the desktop app these faces appear automatically in each scene — no tapping needed.',
      scenes: [
        { id:'humming',   icon:'♫', name:'Listening to music', mood:'calm',      deco:'', desc:'With headphones on, it hums along with half-closed eyes, totally chill.' },
        { id:'notifying', icon:'✦', name:'A notification',    mood:'surprised', deco:'', desc:'A message pings — its eyes light up and it looks right at you.' },
        { id:'dragging',  icon:'✥', name:'Dragging it',       mood:'surprised', deco:'', desc:'While you drag it around, it stares back wide-eyed.' },
        { id:'progress',  icon:'◌', name:'Thinking',          mood:'progress',  deco:'progress', desc:'Ask it a question and it turns into a spinning progress ring, thinking hard.' },
        { id:'writing',   icon:'!', name:'Writing',           mood:'writing',   deco:'bang', desc:'Tidying your text? It becomes an exclamation mark and gets to work.' },
        { id:'uploading', icon:'⇪', name:'Uploading',         mood:'uploading', deco:'upload', desc:'During an upload it turns into three dots rising one after another.' },
        { id:'working',   icon:'⌘', name:'Coding',            mood:'working',   deco:'', desc:'While you code, write docs or build slides, it focuses right alongside you.' },
        { id:'dizzy',     icon:'✹', name:'Feeling dizzy',     mood:'dizzy',     deco:'cross', desc:'Fling the mouse fast enough and it gets X X eyes with spinning stars.' },
        { id:'celebrate', icon:'✺', name:'Celebrating',       mood:'celebrate', deco:'blank', desc:'A successful download, or five quick taps — it spins into a little black ball.' }
      ],
      featTitle: 'Little tricks galore,<br /><em style="font-style:normal;color:var(--muted)">all in one bot.</em>',
      howEyebrow: 'HOW TO PLAY', howTitle: 'Left click is all you need.',
      getTitle: 'Put it on your desktop.',
      getDesc: 'Open it and there is a little robot. Insert your own API to chat, or just use its local tricks.',
      getBtn: 'Go to download', getSource: 'View source',
      footNote: 'Local-first · MIT licensed · Made by BugDealer996',
      cards: [
        { ico: '◈', title: 'Blocks repeat questions', desc: 'Ask the same thing again and it asks first — "still continue?" Saves your credits and time.', tags: ['similarity ≥90%', 'on-device', 'zero API'], feature:'dup' },
        { ico: '✦', title: 'Clean & compress text', desc: 'Strips zero-width chars, hidden tags and blank lines. Leaves only clean text — and shows tokens saved.', tags: ['100% local', 'zero upload', 'save tokens'], feature:'clean' },
        { ico: '⇪', title: 'Scan to transfer', desc: 'One click shows a QR code. Scan with your phone to send files. Close the window and it is gone.', tags: ['one-time QR', 'phone to Mac', 'disposable'], feature:'qr' },
        { ico: '✧', title: 'Chat + memory', desc: 'Insert your own OpenAI-compatible API to chat. It remembers locally and understands you over time.', tags: ['bring your API', 'local memory', 'learns you'], feature:'chat' },
        { ico: '⤓', title: 'Export + duplicate guard', desc: 'Export Markdown / PDF in a tap. Same name & size asks before re-downloading; undownloaded files auto-clean.', tags: ['Markdown / PDF', 'dup check', 'auto-clean'], feature:'download' },
        { ico: '{ }', title: 'XML export · digital twin', desc: 'Pick which parts to export: profile, chats, habits, events, files, settings. Structured data ready for a future digital twin.', tags: ['selective', 'structured XML', 'no keys exported'], feature:'xml' }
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
  let T = I18N[lang];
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
    startTypewriter();

    // 卡片
    const cards = document.getElementById('cards');
    cards.innerHTML = '';
    T.cards.forEach((c, i) => {
      const el = document.createElement('article');
      el.className = 'card reveal card--clickable';
      if (c.feature) { el.dataset.feature = c.feature; el.setAttribute('role', 'button'); el.tabIndex = 0; }
      el.innerHTML =
        '<div class="num">0' + (i + 1) + '</div>' +
        '<div class="ico">' + c.ico + '</div>' +
        '<h3></h3><p></p><div class="tags">' + c.tags.map((t) => '<span>' + t + '</span>').join('') + '</div>' +
        '<span class="card__go" aria-hidden="true">↗</span>';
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

    // 场景实验室
    renderSceneLab();
    const labScene = document.getElementById('labScene');
    if (labScene && !labScene.dataset.active) labScene.textContent = T.labDefaultScene;
    const labDesc = document.getElementById('labDesc');
    if (labDesc && !labDesc.dataset.active) labDesc.textContent = T.labDefaultDesc;
    observeReveals();
  }

  // 语言切换（保留在 URL，便于分享）
  document.getElementById('langBtn').addEventListener('click', () => {
    const next = lang === 'zh' ? 'en' : 'zh';
    const u = new URL(location.href);
    u.searchParams.set('lang', next);
    history.replaceState(null, '', u);
    lang = next;
    T = I18N[lang];
    document.documentElement.lang = lang;
    applyText();
    say(T.speeches[0]);
    // 通知机器人引擎：卡片被重建，重新挂载 3D 倾斜与点击
    if (typeof window.__bugbotRebind === 'function') window.__bugbotRebind();
    if (typeof window.__bugbotBindCards === 'function') window.__bugbotBindCards();
  });

  /* ---- 台词系统（完整机器人引擎在 bugbot.js，通过 __bugbotSay 回调台词） ---- */
  const speech = document.getElementById('speech');
  let speechTimer = null;

  function say(text) {
    if (!speech) return;
    clearTimeout(speechTimer);
    speech.textContent = text;
    speech.classList.add('show');
    speechTimer = setTimeout(() => speech.classList.remove('show'), 2600);
  }
  // 暴露给完整引擎调用
  window.__bugbotSay = say;
  window.__bugbotSpeeches = () => T.speeches;
  // 场景台词（随语言切换）：bugbot.js 的 say() 统一走这里，避免硬编码中文
  const SCENE_LINES = {
    zh: { celebrate:'耶！开心！🎉', dizzy:'转晕啦…💫', dragging:'被你拖着走啦～',
          cards:'哇，这么多本领！', konami:'彩蛋被你找到啦！🎊', hello:'嗨！我是 BugBot ~' },
    en: { celebrate:'Yay! So happy! 🎉', dizzy:'So dizzy…💫', dragging:'You are dragging me ~',
          cards:'Wow, so many tricks!', konami:'You found the easter egg! 🎊', hello:'Hi! I am BugBot ~' }
  };
  window.__bugbotLine = (key) => (SCENE_LINES[lang] || SCENE_LINES.zh)[key] || '';
  // 暴露给体验模块（demo.js）：语言状态与切换
  window.__bugbotI18n = {
    lang: () => lang,
    toggle: () => document.getElementById('langBtn').click()
  };

  /* ---- 打字机：kicker 文案循环切换，让首屏"活"起来 ---- */
  const TICKERS = {
    zh: ['本地优先 · 中英双语 · 你的小搭档', '它会看你、会眨眼、也会闹脾气', '你不用它时，它自己找乐子等你'],
    en: ['LOCAL-FIRST · BILINGUAL · YOUR LITTLE BUDDY', 'IT WATCHES, BLINKS &amp; SULKS A LITTLE', 'IT AMUSES ITSELF WHILE YOU ARE AWAY']
  };
  let twTimer = null;
  function startTypewriter() {
    if (twTimer) { clearInterval(twTimer); clearTimeout(twTimer); }
    const el = document.getElementById('kickerType');
    if (!el || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      if (el) el.textContent = T.kicker;
      return;
    }
    const lines = TICKERS[lang] || TICKERS.zh;
    let li = 0, ci = 0, phase = 'type';
    function tick() {
      const full = lines[li].replace(/&amp;/, '&');
      if (phase === 'type') {
        ci++; el.textContent = full.slice(0, ci);
        if (ci >= full.length) { phase = 'hold'; twTimer = setTimeout(tick, 2200); return; }
        twTimer = setTimeout(tick, 85);
      } else if (phase === 'hold') {
        phase = 'delete'; twTimer = setTimeout(tick, 1);
      } else {
        ci -= 2; el.textContent = full.slice(0, Math.max(0, ci));
        if (ci <= 0) { li = (li + 1) % lines.length; ci = 0; phase = 'type'; }
        twTimer = setTimeout(tick, 40);
      }
    }
    tick();
  }

  /* ---- 状态徽章：把机器人此刻的情绪摆到眼前 ---- */
  const MOOD_LABEL = {
    zh: { idle:'发呆中', happy:'开心', excited:'兴奋', laughing:'大笑', proud:'得意', curious:'好奇',
          inspecting:'观察中', playful:'调皮', surprised:'惊讶', celebrate:'庆祝中', approving:'认可',
          thinking:'思考中…', searching:'搜索中', writing:'书写中…', reading:'阅读中', working:'工作中',
          coding:'写代码…', running:'运行中', computing:'计算中', controlling:'控制中', listening:'聆听中',
          humming:'哼歌中 ♫', uploading:'上传中…', progress:'处理中…', loading:'加载中…',
          dizzy:'转晕了 💫', confused:'有点懵', sad:'有点难过', drowsy:'犯困了', bored:'好无聊',
          sleepy:'困了…', sleeping:'睡着了 💤', scared:'吓到了', angry:'生气了', suspicious:'有点怀疑',
          shy:'害羞', blocked:'拦住了', focused:'认真中', waking:'刚睡醒', waiting:'等你中' },
    en: { idle:'Idling', happy:'Happy', excited:'Excited', laughing:'Laughing', proud:'Proud', curious:'Curious',
          inspecting:'Inspecting', playful:'Playful', surprised:'Surprised', celebrate:'Celebrating', approving:'Approving',
          thinking:'Thinking…', searching:'Searching', writing:'Writing…', reading:'Reading', working:'Working',
          coding:'Coding…', running:'Running', computing:'Computing', controlling:'Controlling', listening:'Listening',
          humming:'Humming ♫', uploading:'Uploading…', progress:'Working…', loading:'Loading…',
          dizzy:'So dizzy 💫', confused:'Confused', sad:'A bit sad', drowsy:'Getting sleepy', bored:'Bored',
          sleepy:'Sleepy…', sleeping:'Sleeping 💤', scared:'Scared', angry:'Angry', suspicious:'Suspicious',
          shy:'Shy', blocked:'Blocked', focused:'Focused', waking:'Just woke up', waiting:'Waiting for you' }
  };
  const MOOD_TONE = {
    thinking:'think', searching:'think', writing:'work', reading:'work', working:'work', coding:'work',
    running:'work', computing:'work', controlling:'work', listening:'work', uploading:'work', progress:'work', loading:'work',
    surprised:'wow', celebrate:'wow', shy:'wow', scared:'wow',
    sad:'down', drowsy:'down', bored:'down', sleepy:'down', sleeping:'down', angry:'down', suspicious:'down', confused:'down', dizzy:'down', blocked:'down'
  };
  const badge = document.getElementById('moodBadge'), badgeText = document.getElementById('moodBadgeText');
  let badgeTimer = null;
  window.__bugbotMood = (name) => {
    if (!badge || !badgeText) return;
    const label = (MOOD_LABEL[lang] || MOOD_LABEL.zh)[name];
    if (!label) return;
    badgeText.textContent = label;
    badge.dataset.tone = MOOD_TONE[name] || 'happy';
    badge.classList.add('is-show', 'pop');
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => badge.classList.remove('pop'), 520);
  };

  /* ---- 场景实验室：把 31 个场景表情做成可见、可点的体验 ---- */
  function renderSceneLab() {
    const grid = document.getElementById('labGrid');
    if (!grid) return;
    grid.innerHTML = '';
    (T.scenes || []).forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'lab-card';
      b.dataset.scene = s.id;
      b.style.setProperty('--i', i);
      b.innerHTML = '<span class="lab-card__ico">' + s.icon + '</span><span class="lab-card__name"></span>';
      b.querySelector('.lab-card__name').textContent = s.name;
      b.addEventListener('click', () => window.__bugbotScene && window.__bugbotScene(s));
      grid.appendChild(b);
    });
  }

  // 滚动进入
  function observeReveals() {
    if (window.__revealObserver) window.__revealObserver.disconnect();
    window.__revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); window.__revealObserver.unobserve(en.target); } });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach((el) => window.__revealObserver.observe(el));
  }

  // 图标跟随系统深浅色：深色模式→黑色方块图标，浅色模式→白色方块图标
  (function initTheme() {
    const favicon = document.getElementById('favicon') || document.querySelector('link[rel="icon"]');
    const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      const isDark = !!(mq && mq.matches);
      // mq 深色 → 黑色图标(bugbot-dark)；浅色 → 白色图标(bugbot-light)
      if (favicon) favicon.href = 'assets/bugbot-' + (isDark ? 'dark' : 'light') + '.svg';
      document.documentElement.setAttribute('data-scheme', isDark ? 'dark' : 'light');
    }
    apply();
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', apply);
      else if (mq.addListener) mq.addListener(apply);
    }
  })();

  applyText();
  setTimeout(() => say(T.speeches[0]), 1200);
})();
