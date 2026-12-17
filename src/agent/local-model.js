/* BugBot 本地模型提供方。
   顺序：Apple 端侧模型（零下载）→ 内置 Qwen3 14B（离线主力）→ 用户已配置的外部 API。
   外部 API 是可选增强，不绑定任何厂商；未配置时本地模型独立完成全部任务。
   接口与 main.js 的 callModelWithTools 一致：(messages, tools) -> { content, tool_calls }。 */
'use strict';

const path = require('path');
const os = require('os');
const defaultSpawn = require('child_process').spawn;
const LocalEngine = require('./local-engine');

const PROBE_TTL = 10 * 60 * 1000;

function createLocalModel(opts = {}) {
  const dataDir = opts.dataDir || path.join(os.homedir(), 'Library', 'Application Support', 'BugBot');
  const helperPath = opts.helperPath || path.join(__dirname, '..', '..', 'native', 'BugBotLocalModel');
  const spawn = opts.spawn || defaultSpawn;
  const fetchImpl = opts.fetchImpl || global.fetch;
  const engine = opts.localEngine || LocalEngine.createLocalEngine({
    dataDir,
    fetchImpl,
    spawn: opts.engineSpawn || defaultSpawn
  });
  let probe = null;

  function runHelper(payload) {
    return new Promise((resolve) => {
      let child;
      try {
        child = spawn(helperPath, [], { stdio: ['pipe', 'pipe', 'ignore'] });
      } catch (e) {
        resolve({ ok: false, error: String(e && e.message ? e.message : e) });
        return;
      }
      let out = '';
      let done = false;
      const finish = (value) => { if (!done) { done = true; resolve(value); } };
      const timer = setTimeout(() => {
        try { child.kill(); } catch (_) {}
        finish({ ok: false, error: 'LOCAL_MODEL_TIMEOUT' });
      }, 20000);
      child.stdout && child.stdout.on('data', (chunk) => { out += String(chunk); });
      child.on('error', (e) => { clearTimeout(timer); finish({ ok: false, error: String(e && e.message ? e.message : e) }); });
      child.on('close', () => {
        clearTimeout(timer);
        try { finish(JSON.parse(out.trim().split(/\r?\n/).pop() || '{}')); }
        catch (_) { finish({ ok: false, error: 'LOCAL_MODEL_BAD_JSON' }); }
      });
      try { child.stdin.end(JSON.stringify(payload)); }
      catch (_) { child.kill(); }
    });
  }

  async function appleStatus() {
    if (probe && Date.now() - probe.at < PROBE_TTL) return probe.value;
    const raw = await runHelper({ probe: true });
    const value = {
      available: !!(raw && raw.ok && raw.available),
      reason: raw && raw.reason ? String(raw.reason) : 'probe failed',
      provider: 'apple-ondevice'
    };
    probe = { at: Date.now(), value };
    return value;
  }

  async function callApple(messages, tools) {
    const raw = await runHelper({ messages, tools: tools || [] });
    if (!raw || !raw.ok) throw new Error(raw && raw.error ? raw.error : 'APPLE_MODEL_FAILED');
    return {
      content: raw.content || '',
      tool_calls: Array.isArray(raw.tool_calls) ? raw.tool_calls : [],
      provider: 'apple-ondevice'
    };
  }

  /* fallback 必须是用户配置的外部 API 调用器；仅当本地都不可用时才调用。 */
  async function callModel(messages, tools, fallback) {
    const status = await appleStatus();
    if (status.available) {
      try { return await callApple(messages, tools); }
      catch (_) { /* 端侧失败也静默降级到内置模型 */ }
    }
    if (engine && typeof engine.available === 'function' && engine.available()) {
      try { return await engine.callModel(messages, tools); }
      catch (_) { /* 模型未就绪时静默降级到用户外部 API */ }
    }
    const result = await fallback(messages, tools);
    return Object.assign({}, result, { provider: 'external-api' });
  }

  function reset() {
    probe = null;
    if (engine && typeof engine.stop === 'function') engine.stop();
  }

  return {
    callModel, appleStatus, callApple, status: appleStatus, reset,
    helperPath, dataDir, localEngine: engine
  };
}

module.exports = { createLocalModel, PROBE_TTL, DEFAULT_MODEL_NAME: LocalEngine.DEFAULT_MODEL_NAME };
