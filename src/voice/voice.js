/* 语音模块：管理原生语音识别 helper 子进程，把 stdout 的 JSON 行解析成事件。
   纯 Node 逻辑（依赖注入 spawn），便于单元测试。
   协议：helper 每行输出 {"t":"status"|"text"|"error","v":"..."} */
'use strict';

const WAKE_WORDS = /hey[\s,，]*b\.?b\.?|嘿[\s,，]*b\.?b\.?|嗨[\s,，]*b\.?b\.?|黑[\s,，]*b\.?b\.?|(^|[\s,，])b\.?b\.?([\s,，]|$)|bugbot|小?(bot|博)/i;

function createVoice(deps) {
  const {
    spawn,
    helperPath,
    onEvent = () => {},
    onText = () => {},
    onError = () => {}
  } = deps || {};
  let child = null;
  let mode = '';

  function parseLine(line) {
    const s = String(line || '').trim();
    if (!s || s[0] !== '{') return null;
    try {
      const o = JSON.parse(s);
      if (!o || typeof o.t !== 'string') return null;
      return o;
    } catch (_) { return null; }
  }

  function handleOutput(buf) {
    // helper 逐行 JSON；这里按行缓冲
    const text = String(buf || '');
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const o = parseLine(line);
      if (!o) continue;
      onEvent(o);
      if (o.t === 'text') onText(String(o.v || '').trim());
      else if (o.t === 'error') onError(String(o.v || ''));
    }
  }

  function stop() {
    if (child && !child.killed) {
      try { child.kill('SIGTERM'); } catch (_) {}
    }
    child = null;
    mode = '';
  }

  function start(m) {
    stop();
    if (typeof spawn !== 'function' || !helperPath) {
      onError('语音助手不可用：缺少识别程序');
      return false;
    }
    mode = m === 'wake' ? 'wake' : 'once';
    try {
      child = spawn(helperPath, [mode], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      onError('语音助手启动失败：' + (e && e.message ? e.message : String(e)));
      return false;
    }
    let stdoutBuf = '', stderrBuf = '';
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk;
      const idx = stdoutBuf.lastIndexOf('\n');
      if (idx >= 0) {
        const complete = stdoutBuf.slice(0, idx);
        stdoutBuf = stdoutBuf.slice(idx + 1);
        handleOutput(complete);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk;
      if (stderrBuf.length > 4096) stderrBuf = stderrBuf.slice(-4096);
    });
    child.on('error', (e) => onError('语音助手错误：' + (e && e.message ? e.message : String(e))));
    child.on('exit', () => { child = null; });
    return true;
  }

  function isWakeCommand(text) { return WAKE_WORDS.test(String(text || '')); }

  function stripWake(text) {
    return String(text || '')
      .replace(/^(?:(?:hey|嘿|嗨|黑)[\s,，]*)?b\.?b\.?[\s,，]*/i, '')
      .replace(/^小?(?:bot|博)[\s,，]*/i, '')
      .replace(/^(?:hey[\s,，]*)?bugbot[\s,，]*/i, '')
      .trim();
  }

  return { start, stop, parseLine, handleOutput, isWakeCommand, stripWake, get mode() { return mode; }, get running() { return !!(child && !child.killed); } };
}

module.exports = { createVoice, WAKE_WORDS };
