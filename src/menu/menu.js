(function () {
  'use strict';
  const api = window.bugbot;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const T = {
    zh: { title: 'BugBot', transfer: '传输文件', api: '插入 API', chat: '对话', quit: '退出', hint: '左键点击小机器人唤出菜单' },
    en: { title: 'BugBot', transfer: 'Transfer files', api: 'Insert API', chat: 'Chat', quit: 'Quit', hint: 'Left-click the bot to open the menu' }
  }[LANG];

  document.getElementById('title').textContent = T.title;
  document.querySelectorAll('.label').forEach((el) => {
    el.textContent = T[el.getAttribute('data-key')] || el.textContent;
  });
  document.getElementById('hint').textContent = T.hint;

  document.getElementById('transfer').addEventListener('click', () => api.invoke('menu:feed'));
  document.getElementById('api').addEventListener('click', () => api.invoke('menu:api'));
  document.getElementById('chat').addEventListener('click', () => api.invoke('menu:chat'));
  document.getElementById('quit').addEventListener('click', () => api.invoke('menu:quit'));

  /* 球体颜色：中英统一写 White / Black，点击后菜单保持打开 */
  const colorButtons = Array.from(document.querySelectorAll('.color-switch__btn'));
  function syncColor(dark) {
    colorButtons.forEach((btn) => {
      const on = (btn.dataset.color === 'dark') === !!dark;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  colorButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const dark = btn.dataset.color === 'dark';
      syncColor(dark);
      api.invoke('menu:ball-color', { dark });
    });
  });
  api.on('menu:ball-color', (data) => {
    syncColor((data && typeof data === 'object') ? !!data.dark : !!data);
  });
  Promise.resolve(api.invoke('settings:get'))
    .then((settings) => syncColor(settings && settings.ballColor === 'dark'))
    .catch(() => {});
})();
