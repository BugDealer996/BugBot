/* API 服务商自动识别：用户只需粘贴 Key，根据前缀/长度推断服务商、Base URL 与默认模型。
   纯逻辑模块，不依赖 Electron / DOM，便于单元测试。识别不到时给出安全默认值与手动提示。 */
(function (global) {
  'use strict';

  // 顺序重要：越具体的规则越靠前
  const PROFILES = [
    { id: 'anthropic', name: 'Claude (Anthropic)', test: /^sk-ant-/, baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-sonnet-latest', hint: 'sk-ant- 前缀 · Claude' },
    { id: 'openai-proj', name: 'OpenAI', test: /^sk-proj-/, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hint: 'sk-proj- 前缀 · OpenAI' },
    { id: 'openai', name: 'OpenAI', test: /^sk-[A-Za-z0-9]{40,}$/, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hint: 'sk- 长密钥 · OpenAI' },
    { id: 'deepseek', name: 'DeepSeek', test: /^sk-[A-Za-z0-9]{32,40}$/, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hint: 'sk- 密钥 · DeepSeek' },
    { id: 'moonshot', name: 'Moonshot (Kimi)', test: /^sk-[A-Za-z0-9]{48}$/, baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', hint: 'sk- 密钥 · Moonshot' },
    { id: 'openrouter', name: 'OpenRouter', test: /^sk-or-/, baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', hint: 'sk-or- 前缀 · OpenRouter' },
    { id: 'zhipu', name: '智谱 GLM', test: /^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/, baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', hint: 'id.secret 格式 · 智谱 GLM' }
  ];

  function detect(key) {
    const k = String(key || '').trim();
    if (!k) return null;
    for (const p of PROFILES) {
      if (p.test.test(k)) {
        return { id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, hint: p.hint, confidence: 'auto' };
      }
    }
    // 识别不到：仍按通用 OpenAI 兼容处理，提示用户手动确认地址
    return { id: 'custom', name: 'OpenAI 兼容接口', baseUrl: '', model: '', hint: '未识别密钥类型，请手动填写接口地址与模型', confidence: 'guess' };
  }

  const api = { PROFILES, detect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugApiProfiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
