(function () {
  'use strict';
  const api = window.bugbot;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const T = {
    zh: { title: '传输文件', desc: '扫描二维码，用手机把文件传给我', note: '基于你已部署的 Feed 服务 · 关闭窗口二维码即消失', loading: '正在连接 Feed 服务…' },
    en: { title: 'Transfer files', desc: 'Scan the QR code and send files from your phone', note: 'Powered by your Feed service · QR disappears when closed', loading: 'Connecting to Feed service…' }
  }[LANG];

  document.getElementById('title').textContent = T.title;
  document.getElementById('desc').textContent = T.desc;
  document.getElementById('note').textContent = T.note;
  document.getElementById('loadingText').textContent = T.loading;

  const view = document.getElementById('feedView');
  const loading = document.getElementById('loading');
  view.addEventListener('did-finish-load', () => loading.classList.add('hide'));
  view.addEventListener('did-fail-load', () => loading.classList.add('hide'));

  document.getElementById('close').addEventListener('click', () => api.invoke('win:close'));
})();
