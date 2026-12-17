/* BugBot 内置本地推理引擎。
   启动随 App 打包的 llama-server，加载 App 数据目录里的 GGUF 模型；
   空闲后自动退出，不留下常驻服务。接口与 callModelWithTools 一致。 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const defaultSpawn = require('child_process').spawn;

const DEFAULT_MODEL_NAME = 'Qwen3-14B-Q4_K_M.gguf';
const DEFAULT_PORT = 18080;
const MODEL_ALIAS = 'bugbot-local';

function createLocalEngine(opts = {}) {
  const dataDir = opts.dataDir || path.join(os.homedir(), 'Library', 'Application Support', 'BugBot');
  const helperPath = opts.helperPath || path.join(__dirname, '..', '..', 'native', 'llama', 'llama-server');
  const modelPath = opts.modelPath || path.join(dataDir, 'models', DEFAULT_MODEL_NAME);
  const port = Number(opts.port || process.env.BUGBOT_LOCAL_PORT || DEFAULT_PORT);
  const fetchImpl = opts.fetchImpl || global.fetch;
  const spawn = opts.spawn || defaultSpawn;
  const ctxSize = Number(opts.ctxSize || 8192);
  const threads = Number(opts.threads || 6);
  const threadsBatch = Number(opts.threadsBatch || 8);
  const gpuLayers = Number.isFinite(opts.gpuLayers) ? opts.gpuLayers : 99;
  const idleMs = Number(opts.idleMs || 5 * 60 * 1000);
  const startTimeoutMs = Number(opts.startTimeoutMs || 180000);
  const base = 'http://127.0.0.1:' + port;

  let child = null;
  let starting = null;
  let idleTimer = null;

  function available() {
    try {
      if (!fs.existsSync(helperPath) || !fs.existsSync(modelPath)) return false;
      return fs.statSync(modelPath).size > 1024 * 1024 * 1024;
    } catch (_) { return false; }
  }

  function delay(ms) { return new Promise((r) => setTimeout(r, ms)); }

  function stop() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (child && !child.killed) {
      try { child.kill('SIGTERM'); } catch (_) {}
    }
    child = null;
    starting = null;
  }

  function scheduleIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(stop, idleMs);
    if (idleTimer && typeof idleTimer.unref === 'function') idleTimer.unref();
  }

  async function healthy() {
    if (typeof fetchImpl !== 'function') return false;
    try {
      const resp = await fetchImpl(base + '/health', { signal: AbortSignal.timeout(2000) });
      return !!(resp && resp.ok);
    } catch (_) { return false; }
  }

  async function waitHealthy() {
    const deadline = Date.now() + startTimeoutMs;
    while (Date.now() < deadline) {
      if (await healthy()) return true;
      if (child && child.exitCode !== null) break;
      await delay(500);
    }
    return false;
  }

  async function ensure() {
    if (await healthy()) { scheduleIdle(); return true; }
    if (starting) return starting;
    starting = (async () => {
      if (!available()) throw new Error('LOCAL_MODEL_NOT_READY');
      const args = [
        '--host', '127.0.0.1',
        '--port', String(port),
        '--model', modelPath,
        '--alias', MODEL_ALIAS,
        '--ctx-size', String(ctxSize),
        '--threads', String(threads),
        '--threads-batch', String(threadsBatch),
        '--n-gpu-layers', String(gpuLayers),
        '--parallel', '1',
        '--batch-size', '512',
        '--ubatch-size', '128',
        '--flash-attn', 'on',
        '--no-webui',
        '--jinja'
      ];
      child = spawn(helperPath, args, {
        cwd: path.dirname(helperPath),
        stdio: ['ignore', 'ignore', 'pipe'],
        env: Object.assign({}, process.env, {
          DYLD_LIBRARY_PATH: path.dirname(helperPath) + (process.env.DYLD_LIBRARY_PATH ? ':' + process.env.DYLD_LIBRARY_PATH : '')
        })
      });
      child.on('error', () => { child = null; });
      child.on('exit', () => { child = null; starting = null; });
      if (!(await waitHealthy())) { stop(); throw new Error('LOCAL_MODEL_START_TIMEOUT'); }
      scheduleIdle();
      return true;
    })();
    try { return await starting; }
    finally { starting = null; }
  }

  async function callModel(messages, tools) {
    if (typeof fetchImpl !== 'function') throw new Error('LOCAL_FETCH_UNAVAILABLE');
    await ensure();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300000);
    try {
      const resp = await fetchImpl(base + '/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL_ALIAS,
          messages,
          tools: tools || [],
          tool_choice: 'auto',
          temperature: 0.2,
          reasoning_effort: 'none',
          max_tokens: 2048,
          stream: false
        })
      });
      if (!resp || !resp.ok) throw new Error('LOCAL_HTTP_' + (resp && resp.status));
      const json = await resp.json();
      const msg = json && json.choices && json.choices[0] && json.choices[0].message;
      if (!msg) throw new Error('LOCAL_EMPTY_REPLY');
      scheduleIdle();
      return { content: msg.content || '', tool_calls: msg.tool_calls || [], provider: 'local-qwen3' };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    available, callModel, stop, healthy, ensure,
    modelPath, helperPath, alias: MODEL_ALIAS, port
  };
}

module.exports = { createLocalEngine, DEFAULT_MODEL_NAME, DEFAULT_PORT, MODEL_ALIAS };
