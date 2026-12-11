/* macOS 语音桥：通过 LaunchServices 启动带 bundle ID 的 BugBotVoice.app，
   并轮询 helper 写入的 JSONL 日志获取事件。
   原因：直接 spawn .app 内的裸二进制会被 TCC 视为无身份进程而终止（exit 134），
   授权窗不会出现；只有以 .app 启动才能拿到麦克风/语音识别权限。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function createFileVoice(deps) {
  const {
    appPath,
    logPath = path.join(os.tmpdir(), 'bugbot-voice.log'),
    onEvent = () => {},
    onText = () => {},
    onError = () => {},
    exec = execFile,
    intervalMs = 200
  } = deps || {};

  let running = false;
  let mode = '';
  let offset = 0;
  let timer = null;

  function handleLine(line) {
    const s = String(line || '').trim();
    if (!s || s[0] !== '{') return;
    let o;
    try { o = JSON.parse(s); } catch (_) { return; }
    if (!o || typeof o.t !== 'string') return;
    onEvent(o);
    if (o.t === 'text') onText(String(o.v || '').trim());
    else if (o.t === 'error') onError(String(o.v || ''));
  }

  function poll() {
    let fd = null;
    try {
      if (!fs.existsSync(logPath)) return;
      const size = fs.statSync(logPath).size;
      if (size < offset) offset = 0;
      if (size === offset) return;
      fd = fs.openSync(logPath, 'r');
      const buf = Buffer.alloc(size - offset);
      fs.readSync(fd, buf, 0, buf.length, offset);
      offset = size;
      String(buf).split(/\r?\n/).forEach(handleLine);
    } catch (_) {
      // 日志短暂不存在或正在写入时忽略，下一轮再读
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch (_) {}
      }
    }
  }

  function stop() {
    running = false;
    mode = '';
    if (timer) { clearInterval(timer); timer = null; }
    exec('pkill', ['-f', 'BugBotVoice.app/Contents/MacOS/BugBotVoice'], () => {});
  }

  function start(m) {
    stop();
    try { fs.unlinkSync(logPath); } catch (_) {}
    offset = 0;
    mode = m === 'wake' ? 'wake' : 'once';
    running = true;
    exec('open', ['-a', appPath, '--args', mode], (err) => {
      if (err) onError('语音助手启动失败：' + (err && err.message ? err.message : String(err)));
    });
    timer = setInterval(poll, intervalMs);
    return true;
  }

  return {
    start,
    stop,
    get mode() { return mode; },
    get running() { return running; }
  };
}

module.exports = { createFileVoice };
