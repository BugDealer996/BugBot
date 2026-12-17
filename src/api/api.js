(function () {
  'use strict';
  const api = window.bugbot;
  const P = window.BugApiProfiles;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const T = {
    zh: {
      title: '插入 API', sub: '粘贴你的 API Key，自动识别模型',
      key: 'API Key', keyPh: '粘贴 sk-... 开头的密钥',
      detected: (n) => '已识别：' + n, unknown: '未识别，请在下方手动填写接口与模型',
      note: '密钥加密保存在本机钥匙串，不会上传。想让 BugBot 看图，请填一个支持视觉的模型（如阿里云百炼 qwen 视觉版 / OpenAI gpt-4o 等），普通文本模型看不了图。',
      advanced: '手动调整接口与模型', base: '接口地址 Base URL', model: '模型名称',
      save: '保存', needKey: '请先粘贴 API Key',
      saved: (n) => '已保存 · ' + n, skipped: '已跳过'
    },
    en: {
      title: 'Insert API', sub: 'Paste your API Key — the model is detected automatically',
      key: 'API Key', keyPh: 'Paste a key starting with sk-...',
      detected: (n) => 'Detected: ' + n, unknown: 'Not detected — fill in the endpoint and model below',
      note: 'Encrypted in the local keychain, never uploaded. To let BugBot see images, use a vision-capable model (e.g. Alibaba Cloud qwen vision / OpenAI gpt-4o); text-only models cannot see images.',
      advanced: 'Adjust endpoint & model manually', base: 'Base URL', model: 'Model name',
      save: 'Save', needKey: 'Paste your API Key first',
      saved: (n) => 'Saved · ' + n, skipped: 'Skipped'
    }
  }[LANG];

  document.getElementById('title').textContent = T.title;
  document.getElementById('sub').textContent = T.sub;
  document.getElementById('lblKey').textContent = T.key;
  document.getElementById('key').placeholder = T.keyPh;
  document.getElementById('note').textContent = T.note;
  document.getElementById('saveText').textContent = T.save;
  document.getElementById('advancedTitle').textContent = T.advanced;
  document.getElementById('lblBase').textContent = T.base;
  document.getElementById('lblModel').textContent = T.model;
  if (LANG === 'en') document.getElementById('urlLabel').textContent = 'bugbot.local / settings / api';

  const keyEl = document.getElementById('key');
  const baseEl = document.getElementById('baseUrl');
  const modelEl = document.getElementById('model');
  const detectedEl = document.getElementById('detected');
  const detectedText = document.getElementById('detectedText');
  const toast = document.getElementById('toast');
  let profile = null;

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2200);
  }
  function applyDetection(raw) {
    profile = P.detect(raw);
    if (!profile) { detectedEl.hidden = true; return; }
    detectedEl.hidden = false;
    detectedEl.classList.toggle('detected--unknown', profile.confidence === 'guess');
    detectedText.textContent = profile.confidence === 'auto' ? T.detected(profile.name) : T.unknown;
    if (profile.confidence === 'auto') {
      baseEl.value = profile.baseUrl;
      modelEl.value = profile.model;
    }
  }
  // 关闭交给 macOS 原生标题栏红键；保留函数供保存后自动关闭使用
  function close() { api.invoke('win:close'); }

  // 已保存的配置回填（Key 从主进程解密返回，仅本次会话内存可见）
  api.invoke('settings:get').then((s) => {
    if (!s || !s.api) return;
    const k = s.api.key || '';
    if (k) { keyEl.value = k; applyDetection(k); }
    else if (s.api.baseUrl) { baseEl.value = s.api.baseUrl; modelEl.value = s.api.model || ''; }
  }).catch(() => {});

  // 粘贴即识别：input 事件覆盖键盘输入与 Cmd+V 粘贴
  keyEl.addEventListener('input', () => applyDetection(keyEl.value));

  document.getElementById('save').addEventListener('click', async () => {
    const key = keyEl.value.trim();
    if (!key) { showToast(T.needKey); return; }
    const cfg = {
      baseUrl: baseEl.value.trim(),
      key: key,
      model: modelEl.value.trim() || 'deepseek-chat'
    };
    await api.invoke('settings:save', cfg);
    showToast(T.saved(profile ? profile.name : 'API'));
    setTimeout(close, 900);
  });

})();
