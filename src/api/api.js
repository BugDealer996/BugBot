(function () {
  'use strict';
  const api = window.bugbot;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const T = {
    zh: {
      title: '插入 API', sub: '支持任何 OpenAI 兼容接口',
      base: '接口地址 Base URL', key: 'API Key', model: '模型名称',
      note: '只保存在本机，不会上传到任何服务器',
      save: '保存', skip: '暂不填写',
      saved: 'API 配置已保存到本机', skipped: '已跳过，仍可使用本地知识对话'
    },
    en: {
      title: 'Insert API', sub: 'Works with any OpenAI-compatible endpoint',
      base: 'Base URL', key: 'API Key', model: 'Model name',
      note: 'Stored only on this device, never uploaded',
      save: 'Save', skip: 'Skip for now',
      saved: 'API settings saved locally', skipped: 'Skipped — local knowledge chat still works'
    }
  }[LANG];

  document.getElementById('title').textContent = T.title;
  document.getElementById('sub').textContent = T.sub;
  document.getElementById('lblBase').textContent = T.base;
  document.getElementById('lblKey').textContent = T.key;
  document.getElementById('lblModel').textContent = T.model;
  document.getElementById('note').textContent = T.note;
  document.getElementById('saveText').textContent = T.save;
  document.getElementById('skipText').textContent = T.skip;

  const baseUrlEl = document.getElementById('baseUrl');
  const keyEl = document.getElementById('key');
  const modelEl = document.getElementById('model');
  const toast = document.getElementById('toast');

  api.invoke('settings:get').then((s) => {
    if (s && s.api) {
      baseUrlEl.value = s.api.baseUrl || '';
      keyEl.value = s.api.key || '';
      modelEl.value = s.api.model || '';
    }
  });

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2200);
  }
  function close() { api.invoke('win:close'); }

  document.getElementById('save').addEventListener('click', async () => {
    const cfg = {
      baseUrl: baseUrlEl.value.trim(),
      key: keyEl.value.trim(),
      model: modelEl.value.trim() || 'deepseek-chat'
    };
    await api.invoke('settings:save', cfg);
    showToast(T.saved);
    setTimeout(close, 900);
  });

  document.getElementById('skip').addEventListener('click', () => {
    showToast(T.skipped);
    setTimeout(close, 700);
  });

  document.getElementById('close').addEventListener('click', close);
  document.getElementById('minimize').addEventListener('click', () => api.invoke('win:minimize'));
})();
