(function () {
  'use strict';
  const api = window.bugbot;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const FEED_URL = 'https://scan-drop-gone.app.workbuddy.host/?sharecode=B62JPKXKBW';
  const T = {
    zh: {
      title: '传输文件', desc: '扫码后，用手机把文件传给我', note: '扫码传文件 · 关闭窗口即断开',
      loading: '正在连接 Feed 服务…', failed: '内嵌页加载失败，请点下方按钮在浏览器中打开',
      openBrowser: '在浏览器中打开（推荐）'
    },
    en: {
      title: 'Transfer files', desc: 'Scan the code, then send files from your phone', note: 'Scan & send · closes with this window',
      loading: 'Connecting to Feed service…', failed: 'Embedded page failed — open it in your browser below',
      openBrowser: 'Open in browser (recommended)'
    }
  }[LANG];

  document.getElementById('title').textContent = T.title;
  document.getElementById('desc').textContent = T.desc;
  document.getElementById('note').textContent = T.note;
  document.getElementById('loadingText').textContent = T.loading;
  document.getElementById('openBrowserText').textContent = T.openBrowser;

  const view = document.getElementById('feedView');
  const loading = document.getElementById('loading');
  const loadingText = document.getElementById('loadingText');
  let settled = false;

  // 注入紧凑样式：小窗口里只保留二维码与文件区，隐藏网页自身的顶栏/收件码/页脚等冗余部分
  const COMPACT_CSS = `
    .topbar, header.topbar, .win-titlebar, .win-title-wrap,
    .pc-send, #pcSend, .peer-status, .win-foot, .drop-overlay,
    .toast, .confetti-layer, .lg-desktop-canvas { display: none !important; }
    .site { width: 100% !important; margin: 0 !important; padding: 0 !important; }
    main { padding: 8px !important; }
    .window { border: none !important; box-shadow: none !important; background: transparent !important; }
    .scan-block { padding: 6px 0 !important; }
    .qr-frame { margin: 0 auto !important; }
    .scan-copy { text-align: center !important; }
    .win-files { margin-top: 10px !important; }
    body { background: #fafbfd !important; }
  `;
  function injectCompact() {
    try { view.insertCSS(COMPACT_CSS); } catch (_) {}
  }
  // 上报收件码：房间是页面异步创建的，轮询读 #roomCode，拿到 6 位码后告知主进程，
  // 供 Agent 的 feed_list / feed_send 复用同一房间（否则列不到手机刚传的文件）。
  let roomReported = '';
  async function reportRoom() {
    try {
      const code = await view.executeJavaScript(
        "(document.getElementById('roomCode')?.textContent || '').trim()", true
      );
      const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (/^[A-Z0-9]{6}$/.test(clean) && clean !== roomReported) {
        roomReported = clean;
        api.send('feed:room', { code: clean });
      }
    } catch (_) {}
  }
  function reveal() {
    injectCompact();
    if (!settled) { settled = true; loading.classList.add('hide'); }
    // 启动高频轮询尽快拿到房间码；拿到后转为低频常驻轮询，
    // 这样页面刷新/房间码变化也能同步给 Agent 的转发功能（webview 销毁时定时器随之停止）。
    let tries = 0;
    const fast = setInterval(() => {
      reportRoom();
      if (roomReported || ++tries > 12) clearInterval(fast); // 最多 ~6 秒
    }, 500);
    reportRoom();
    setInterval(reportRoom, 2000); // 常驻低频同步
  }
  view.addEventListener('did-finish-load', reveal);
  view.addEventListener('did-fail-load', () => {
    loadingText.textContent = T.failed;
    // 不隐藏 loading：显示失败提示，用户仍可点浏览器按钮
  });

  // 8 秒兜底：二维码若迟迟不出现，给出明确指引而不是永久转圈
  setTimeout(() => { if (!settled) loadingText.textContent = T.failed; }, 8000);

  document.getElementById('openBrowser').addEventListener('click', () => api.invoke('shell:open', FEED_URL));
})();
