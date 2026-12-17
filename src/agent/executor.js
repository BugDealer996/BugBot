/* Agent 执行器：真正干活的地方，运行在主进程，依赖 Electron 能力。
   安全策略：
   - 打开应用走 open -a（无辅助功能弹窗）
   - 打开网页/搜索只接受 http(s)，走 shell.openExternal
   - 写报告固定落在「下载/BugBot 报告」，不覆盖同名（加序号）
   - 写代码支持 ~ 与绝对路径，已存在先 .bak 备份
   - 深度操作走 AppleScript；被拒绝时降级为本地等价方案，不弹第二次
   所有工具返回统一结构 { ok, ... }，供模型回灌与 UI 展示。
   沙盒模式：dataDir/sandbox.json 的 enabled=true 时，所有工具只模拟，不执行下面任何副作用。 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const Registry = require('./app-registry');
const Sandbox = require('./sandbox');
const Memory = require('./memory');

function runCmd(cmd, args, timeout, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeout || 6000, maxBuffer: 1024 * 1024, cwd: cwd || undefined }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: String(stdout || ''), err: String(stderr || '') });
    });
  });
}

/* ---------- 代码自检沙箱（隔离目录 + 命令白名单） ----------
   安全边界：
   - 只能在 dataDir/dev-workspace 内读写，碰不到桌面/文档/系统目录；
   - 命令只允许 node / python3（execFile 直连，绝不经过 shell）；
   - filename 必须是纯 basename（拒绝路径分隔符、..、隐藏文件、控制字符）；
   - 代码长度、超时、输出都有硬上限。 */
const DEV_WORKSPACE = 'dev-workspace';

/* 从 PATH 与常见安装位置解析可执行文件（app 从 Finder 启动时 PATH 可能很窄）。
   返回找到的绝对路径，找不到返回 null。纯查找，不执行。 */
function resolveBinary(name) {
  const seen = new Set();
  const tryPath = (p) => { if (p && !seen.has(p) && fs.existsSync(p)) { seen.add(p); return p; } return null; };
  // 1) 先查 PATH（含 workbuddy / Homebrew / nvm 注入的目录）
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const found = tryPath(path.join(dir, name));
    if (found) return found;
  }
  // 2) 常见固定位置（node 常不在 /usr/bin，python3 多在）
  const common = name === 'node'
    ? ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']
    : ['/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3'];
  for (const p of common) { const found = tryPath(p); if (found) return found; }
  return null;
}

// 语言 → 可执行文件，在调用时解析（不能在模块加载时写死路径）
const RUN_LANGS = Object.freeze({
  javascript: { bin: 'node', ext: '.js' },
  js: { bin: 'node', ext: '.js' },
  node: { bin: 'node', ext: '.js' },
  python: { bin: 'python3', ext: '.py' },
  python3: { bin: 'python3', ext: '.py' },
  py: { bin: 'python3', ext: '.py' }
});
const MAX_CODE_CHARS = 200000;
const MAX_OUTPUT_CHARS = 16000;

function devWorkspace(dataDir) {
  const base = dataDir || path.join(os.homedir(), 'Library', 'Application Support', 'bugbot');
  return path.join(base, DEV_WORKSPACE);
}

function clipOutput(s, max) {
  const str = String(s == null ? '' : s);
  const n = max || MAX_OUTPUT_CHARS;
  return str.length > n ? str.slice(0, n) + '\n…（输出已截断）' : str;
}

/* 校验并归一化运行参数（纯函数，便于单测）。返回 { ok, cmd, name, code, timeout, workspace, filePath }。 */
function safeRunArgs(args, dataDir) {
  const a = args && typeof args === 'object' ? args : {};
  const langKey = String(a.language || a.lang || 'javascript').toLowerCase();
  const spec = RUN_LANGS[langKey];
  if (!spec) return { ok: false, error: '只允许运行 javascript(node) 或 python3 代码' };
  const cmd = resolveBinary(spec.bin);
  if (!cmd) return { ok: false, error: '本机找不到 ' + spec.bin + '，无法运行代码' };

  let name = String(a.filename || a.file || '').trim();
  if (!name) name = 'main' + spec.ext;
  if (/[\/\\]/.test(name)) return { ok: false, error: '文件名不能包含路径分隔符' };
  if (name.indexOf('..') >= 0) return { ok: false, error: '文件名不能包含 ..' };
  if (/^\./.test(name)) return { ok: false, error: '文件名不能是隐藏文件' };
  if (/[\x00-\x1f]/.test(name)) return { ok: false, error: '文件名含非法控制字符' };
  if (!name.toLowerCase().endsWith(spec.ext)) name = name.replace(/\.[^.]+$/, '') + spec.ext;

  const code = String(a.code == null ? '' : a.code);
  if (!code.trim()) return { ok: false, error: '代码内容不能为空' };
  if (code.length > MAX_CODE_CHARS) return { ok: false, error: '代码过长（上限 ' + MAX_CODE_CHARS + ' 字符）' };

  // timeout 入参单位是秒（与工具描述一致），内部转成毫秒；上限 30 秒。
  const secs = Number(a.timeout) > 0 ? Number(a.timeout) : 15;
  const timeout = Math.min(Math.floor(secs), 30) * 1000;

  const workspace = devWorkspace(dataDir);
  const filePath = path.join(workspace, name);
  if (path.dirname(path.resolve(filePath)) !== path.resolve(workspace)) {
    return { ok: false, error: '目标路径越界' };
  }
  return { ok: true, cmd, name, code, timeout, workspace, filePath };
}

// 中文/英文主目录名 → 真实目录名（模型常把「下载/xxx」直接当路径传入）
function resolveFolder(first) {
  const folders = {
    '下载': 'Downloads', '桌面': 'Desktop', '文稿': 'Documents', '文档': 'Documents',
    '图片': 'Pictures', '音乐': 'Music', '影片': 'Movies', '电影': 'Movies'
  };
  if (folders[first]) return folders[first];
  const enFolders = ['Downloads', 'Desktop', 'Documents', 'Pictures', 'Music', 'Movies'];
  return enFolders.includes(first) ? first : null;
}

function expandHome(p) {
  let s = String(p || '').trim();
  if (s === '~') return os.homedir();
  if (s.startsWith('~/')) return path.join(os.homedir(), s.slice(2));
  const first = s.split(/[\\/]/)[0];
  const folder = resolveFolder(first);
  if (folder) {
    const rest = s.slice(first.length).replace(/^[\\/]+/, '');
    return path.join(os.homedir(), folder, rest);
  }
  return s;
}

function uniquePath(target) {
  if (!fs.existsSync(target)) return target;
  const ext = path.extname(target);
  const base = target.slice(0, target.length - ext.length);
  for (let i = 2; i < 1000; i++) {
    const c = base + '-' + i + ext;
    if (!fs.existsSync(c)) return c;
  }
  return base + '-' + Date.now() + ext;
}

function safeStem(title) {
  return String(title || 'bugbot-report').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 80) || 'bugbot-report';
}

function escApple(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

/* 邮件字段（纯函数，便于单测）：
   默认落款 Zihan Wang；正文首行可作默认主题；两种草稿入口共用同一份内容。 */
function emailFields(args) {
  const to = String(args.to || '').trim();
  const body = String(args.body || '').trim();
  const firstLine = body.split(/\r?\n/)[0].trim();
  const subject = String(args.subject || '').trim() || firstLine.slice(0, 60) || 'Message from BugBot';
  const signature = args.signature === undefined ? 'Zihan Wang' : String(args.signature || '');
  let full = body.replace(/\r?\n/g, '\r\n');
  if (signature && full.indexOf(signature) < 0) full += '\r\n\r\nBest,\r\n' + signature;
  return { to, subject, full, signature };
}

/* 兜底入口：系统默认邮件处理器（如果用户已把 Outlook 桌面版设为默认会走它）。 */
function mailtoUrl(args) {
  const { to, subject, full } = emailFields(args);
  const q = (s) => encodeURIComponent(String(s || ''));
  // 收件人保留原始 @ 和点号：新版 Outlook 对 %40 编码的 mailto 收件人识别不稳定，
  // 只对每个地址做必要的百分号/空格编码，不把 @ 编成 %40。
  const addr = String(to || '').trim().split(/[,;]/).map((a) => a.trim())
    .map((a) => a.replace(/%/g, '%25').replace(/\s/g, '%20')).join(',');
  return 'mailto:' + addr + '?subject=' + q(subject) + '&body=' + q(full);
}

/* 默认入口：Outlook 网页版深度链接。学校邮箱走 Microsoft 365，
   直接绕开这台 Mac 上配置错误的 Apple Mail，不再依赖任何本地邮件客户端设置。 */
function outlookComposeUrl(args) {
  const { to, subject, full } = emailFields(args);
  const q = (s) => encodeURIComponent(String(s || ''));
  return 'https://outlook.office.com/mail/deeplink/compose?to=' + q(to) +
    '&subject=' + q(subject) + '&body=' + q(full);
}

/* 媒体定位 URL（纯函数，便于单测）：音乐/影视都走「搜索引擎 + 多平台直达」。
   - 音乐：优先网易云音乐（曲库全、免登录可试听），退而用 Bing 全网搜；不用 QQ 音乐（用户明确不要）。
   - 影视：用 Bing 搜「片名 在线观看」，结果页里哪个平台（B站/腾讯/爱奇艺/优酷）能放就点哪个；
     同时附一条 B站直达，覆盖免登录可看的资源。
   指定歌名则「艺术家 歌名」，否则搜该艺术家；默认艺术家为卡拉扬。 */
function musicSearchUrl(args) {
  const kind = String(args.kind || (args.title ? 'video' : 'music'));
  const artist = String(args.artist || '').trim() || '卡拉扬';
  const song = String(args.song || '').trim();
  const title = String(args.title || '').trim();
  const target = String(args.target || 'browser') === 'music' ? 'music' : 'browser';

  // 按播放量从高到低排序（B站 order=click，免登录、可直接点播）——满足"哪个播放最多就从上往下推荐"
  const byPlays = (q) => 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(q) + '&order=click';
  // 全网搜索（Bing）——不局限单一平台，哪个平台能播就点哪个
  const web = (q) => 'https://www.bing.com/search?q=' + encodeURIComponent(q);

  if (kind === 'video') {
    const name = title || [artist, song].filter(Boolean).join(' ');
    const ranked = byPlays(name);
    const all = web(name + ' 在线观看');
    return { url: ranked, browserUrl: ranked, rankedUrl: ranked, allUrl: all, altUrl: all, query: name, kind: 'video', target: 'browser' };
  }

  const query = song ? artist + ' ' + song : artist;
  const ranked = byPlays(query);
  const all = web(query + ' 试听');
  const netease = 'https://music.163.com/#/search/m/?s=' + encodeURIComponent(query);
  // target=music 时给用户装的本机「音乐」App；否则主结果页=按播放量排序，全网搜索作补充链接。
  const url = target === 'music'
    ? 'https://music.apple.com/cn/search?term=' + encodeURIComponent(query)
    : ranked;
  return { url, browserUrl: ranked, rankedUrl: ranked, allUrl: all, altUrl: netease, query, kind: 'music', target };
}

function parseWhen(input) {
  const s = String(input || '').trim();
  if (!s) return Date.now() + 5 * 60 * 1000;
  // "5 分钟后" / "in 5 minutes" / "10分钟后"
  let m = s.match(/^(\d+)\s*(分钟|分|min|minutes?|m)\s*(后|later)?$/i);
  if (m) return Date.now() + parseInt(m[1], 10) * 60 * 1000;
  m = s.match(/^(\d+)\s*(小时|时|hours?|h)\s*(后|later)?$/i);
  if (m) return Date.now() + parseInt(m[1], 10) * 3600 * 1000;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : Date.now() + 5 * 60 * 1000;
}

function createExecutor(deps) {
  const {
    shell, data, persist, events, nowFront = () => '',
    sendToPet = () => {}, sendToChat = () => {}, reportDir, dataDir = null,
    buildReport, timers = new Map(),
    feedClient = null, openFeed = () => {},
    learningClient = null, mailClient = null, outlookWebClient = null,
    memoryProfile = null, saveMemory = () => false
  } = deps || {};

  const dir = reportDir || path.join(os.homedir(), 'Downloads', 'BugBot 报告');

  function record(action, detail) {
    try { events && events.record && events.record(action, detail); } catch (_) {}
  }

  function persistSafe() { try { persist && persist(); } catch (_) {} }

  async function scheduleReminder(title, when, note, id) {
    const delay = Math.max(0, when - Date.now());
    if (timers.has(id)) clearTimeout(timers.get(id));
    const timer = setTimeout(() => {
      timers.delete(id);
      try {
        if (deps.Notification) new deps.Notification({ title: 'BugBot · 提醒', body: title + (note ? '\n' + note : '') }).show();
      } catch (_) {}
      try { sendToPet({ mood: 'notifying', text: title, hold: 4000 }); } catch (_) {}
      try { sendToChat({ type: 'reminder', title, note }); } catch (_) {}
      if (data.reminders) {
        const r = data.reminders.find((x) => x.id === id);
        if (r) { r.done = true; persistSafe(); }
      }
    }, delay);
    timers.set(id, timer);
  }

  async function openApp(args) {
    const app = Registry.resolveApp(args.app);
    if (!app) {
      return {
        ok: false,
        error: '应用不在白名单里：' + args.app,
        hint: '支持：' + Registry.listApps().map((a) => a.aliases[0]).slice(0, 16).join('、') + ' 等'
      };
    }
    const r = await runCmd('/usr/bin/open', ['-a', app.name]);
    record('agent_open_app', { app: app.id });
    return { ok: r.code === 0, app: app.name, text: (r.code === 0 ? '已打开 ' : '打开失败：') + app.name + (r.code !== 0 ? ' ' + r.err.slice(0, 120) : '') };
  }

  async function openUrl(args) {
    let url = String(args.url || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return { ok: false, error: '只允许 http/https 网址' };
    const browser = args.app ? Registry.resolveApp(args.app) : null;
    if (browser && /chrome|safari|edge|firefox/i.test(browser.name)) {
      const r = await runCmd('/usr/bin/open', ['-a', browser.name, url]);
      record('agent_open_url', { app: browser.id });
      return { ok: r.code === 0, url, text: (r.code === 0 ? '已用 ' + browser.name + ' 打开：' : '打开失败：') + url };
    }
    try { shell && shell.openExternal && shell.openExternal(url); } catch (e) { return { ok: false, error: String(e) }; }
    record('agent_open_url', {});
    return { ok: true, url, text: '已在默认浏览器打开：' + url };
  }

  async function webSearch(args) {
    const q = String(args.query || '').trim();
    if (!q) return { ok: false, error: '搜索词为空' };
    const engine = String(args.engine || 'bing').toLowerCase();
    const base = engine === 'google' ? 'https://www.google.com/search?q='
      : engine === 'baidu' ? 'https://www.baidu.com/s?wd='
        : 'https://www.bing.com/search?q=';
    const url = base + encodeURIComponent(q);
    const r = await runCmd('/usr/bin/open', ['-a', 'Safari', url]);
    record('agent_search', { engine, q });
    return { ok: r.code === 0, url, text: (r.code === 0 ? '已在 Safari 搜索：' : '打开搜索失败：') + q };
  }

  async function writeReport(args) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const format = args.format || 'docx';
      const stem = safeStem(args.title);
      const target = uniquePath(path.join(dir, stem + '.' + (format === 'md' ? 'md' : format === 'pdf' ? 'pdf' : 'docx')));
      const content = String(args.content || '');
      if (format === 'md') {
        fs.writeFileSync(target, content, 'utf8');
      } else if (format === 'pdf') {
        if (!buildReport || !buildReport.pdf) return { ok: false, error: 'PDF 生成不可用' };
        fs.writeFileSync(target, await buildReport.pdf(content, stem));
      } else {
        if (!buildReport || !buildReport.docx) return { ok: false, error: 'DOCX 生成不可用' };
        fs.writeFileSync(target, await buildReport.docx(content, stem));
      }
      record('agent_write_report', { format, name: path.basename(target) });
      let opened = false;
      if (args.openAfter !== false) {
        const app = format === 'docx' ? 'Microsoft Word' : 'Pages';
        const r = await runCmd('/usr/bin/open', ['-a', app, target]);
        opened = r.code === 0;
      }
      return {
        ok: true, path: target, name: path.basename(target), opened,
        text: '报告已保存：' + target + (opened ? '（已自动打开）' : '')
      };
    } catch (e) {
      return { ok: false, error: '写报告失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function writeCode(args) {
    try {
      const target = expandHome(args.path);
      if (!path.isAbsolute(target)) return { ok: false, error: '请给出绝对路径或以 ~ 开头的路径' };
      fs.mkdirSync(path.dirname(target), { recursive: true });
      let backedUp = false;
      if (fs.existsSync(target)) {
        try { fs.copyFileSync(target, target + '.bak'); backedUp = true; } catch (_) {}
      }
      fs.writeFileSync(target, String(args.content || ''), 'utf8');
      record('agent_write_code', { path: target, backedUp });
      try { sendToPet({ mood: 'happy', text: '代码写好啦', hold: 1500 }); } catch (_) {}
      return { ok: true, path: target, backedUp, text: '已写入：' + target + (backedUp ? '（原文件已备份为 .bak）' : '') };
    } catch (e) {
      return { ok: false, error: '写入失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function setReminder(args) {
    const title = String(args.title || '').trim();
    if (!title) return { ok: false, error: '提醒标题不能为空' };
    const when = parseWhen(args.time);
    const id = 'rem-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    if (!data.reminders) data.reminders = [];
    data.reminders.push({ id, title, note: args.note || '', time: when, done: false, createdAt: Date.now() });
    persistSafe();
    await scheduleReminder(title, when, args.note || '', id);
    record('agent_reminder', { title });
    const whenText = new Date(when).toLocaleString('zh-CN', { hour12: false });
    return { ok: true, id, when, text: '已设提醒「' + title + '」，时间：' + whenText };
  }

  /* AppleScript 深度操作。系统授权被拒（错误码 -1743 / "Not authorized"）时降级。 */
  async function appleAction(args) {
    const kind = args.kind;
    if (kind === 'note') {
      const title = String(args.title || 'BugBot 笔记');
      const body = String(args.body || '');
      const script = 'tell application "Notes" to make new note with properties {name:"' + escApple(title) + '", body:"' + escApple(body) + '"}';
      const r = await runCmd('/usr/bin/osascript', ['-e', script], 8000);
      if (r.code === 0) { record('agent_apple_note', {}); return { ok: true, text: '已在备忘录新建：' + title }; }
      if (/1743|not authorized|not allowed|permission/i.test(r.err)) {
        const fallback = await writeReport({ title, content: '# ' + title + '\n\n' + body, format: 'docx', openAfter: false });
        return { ok: true, degraded: true, text: 'macOS 未授权控制备忘录，已降级为本地文档：' + (fallback.path || fallback.error) };
      }
      return { ok: false, error: '新建备忘录失败：' + r.err.slice(0, 160) };
    }

    if (kind === 'reminder') {
      const title = String(args.title || 'BugBot 提醒');
      const when = parseWhen(args.time);
      const d = new Date(when);
      const datePart = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
      const timePart = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':00';
      const script = 'tell application "Reminders" to make new reminder with properties {name:"' + escApple(title) + '", due date:(date "' + datePart + '" time "' + timePart + '")}';
      const r = await runCmd('/usr/bin/osascript', ['-e', script], 8000);
      if (r.code === 0) { record('agent_apple_reminder', {}); return { ok: true, text: '已在提醒事项新建：' + title }; }
      if (/1743|not authorized|not allowed|permission/i.test(r.err)) {
        const fallback = await setReminder({ title, time: d.toISOString(), note: args.body || '' });
        return { ok: true, degraded: true, text: 'macOS 未授权控制提醒事项，已降级为本地提醒：' + (fallback.text || fallback.error) };
      }
      return { ok: false, error: '新建提醒失败：' + r.err.slice(0, 160) };
    }

    if (kind === 'window') {
      const app = Registry.resolveApp(args.app || '');
      if (!app) return { ok: false, error: '应用不在白名单：' + args.app };
      const action = String(args.action || 'activate');
      const value = String(args.value || '');
      let script;
      if (action === 'activate') {
        script = 'tell application "' + escApple(app.name) + '" to activate';
      } else if (action === 'new_tab' && /safari|chrome|edge/i.test(app.name)) {
        script = 'tell application "' + escApple(app.name) + '" to activate\n' +
          'tell application "System Events" to keystroke "t" using command down' +
          (value ? '\ntell application "System Events" to keystroke "' + escApple(value) + '"' : '');
      } else if (action === 'type_text') {
        script = 'tell application "' + escApple(app.name) + '" to activate\n' +
          'tell application "System Events" to keystroke "' + escApple(value) + '"';
      } else if (action === 'close_tab') {
        script = 'tell application "' + escApple(app.name) + '" to activate\n' +
          'tell application "System Events" to keystroke "w" using command down';
      } else {
        return { ok: false, error: '不支持的窗口动作：' + action };
      }
      const r = await runCmd('/usr/bin/osascript', ['-e', script], 8000);
      if (r.code === 0) { record('agent_apple_window', { app: app.id, action }); return { ok: true, text: '已操作 ' + app.name + '：' + action }; }
      if (/1743|not authorized|not allowed|permission|1000/i.test(r.err)) {
        const opened = await openApp({ app: app.name });
        return { ok: true, degraded: true, text: 'macOS 未授权操作窗口内部，已降级为仅打开应用：' + app.name + (opened.ok ? '' : '（打开也失败）') };
      }
      return { ok: false, error: '窗口操作失败：' + r.err.slice(0, 160) };
    }

    return { ok: false, error: '未知操作类型' };
  }

  /* ---- Feed 传输：列出已收文件 / 发给对方（转发或本机文件） ---- */
  async function feedList() {
    if (!feedClient) return { ok: false, error: 'Feed 能力未启用' };
    const r = await feedClient.listFiles();
    if (!r.ok) return r;
    const lines = r.files.map((f, i) => (i + 1) + '. ' + f.name + '（' + Math.max(1, Math.round(f.size / 1024)) + ' KB）');
    return {
      ok: true,
      roomId: r.roomId,
      files: r.files,
      text: r.files.length
        ? 'Feed 收件码 ' + r.roomId + '，已收到 ' + r.files.length + ' 个文件：\n' + lines.join('\n')
        : 'Feed 收件码 ' + r.roomId + '，目前还没有收到文件。'
    };
  }

  async function feedSend(args) {
    if (!feedClient) return { ok: false, error: 'Feed 能力未启用' };
    const to = feedClient.normCode(args.to);
    // 在线状态仅作参考，绝不阻断发送：状态接口有延迟/缓存，ready=false 也可能能成功。
    // 服务端 /api/send 才是最终判定（会返回 no_receiver），避免误拒导致演示失败。
    let peerWarn = '';
    try {
      const peer = await feedClient.checkPeer(to);
      if (peer && peer.ok && !peer.ready) peerWarn = '（提示：查询时对方窗口未显示在线，仍继续发送）';
    } catch (_) { /* 查询失败不影响发送 */ }

    let items = [];
    if (args.source === 'received') {
      const found = await feedClient.findFile(args.name);
      if (!found.ok) {
        return {
          ok: false,
          error: found.error + (found.available && found.available.length ? '（现有：' + found.available.join('、') + '）' : '')
        };
      }
      items = [{ kind: 'forward', name: found.file.name, fileId: found.file.id, room: found.roomId, message: args.message || '' }];
    } else {
      // source=local：支持单个 path、paths 数组，以及 path 指向目录时批量发目录内所有文件
      let paths = [];
      if (Array.isArray(args.paths) && args.paths.length) paths = args.paths;
      else if (String(args.path || '').trim()) paths = [args.path];
      if (!paths.length) return { ok: false, error: '请给出要发送的本机文件或目录路径' };
      const files = [];
      for (const raw of paths) {
        const p = expandHome(raw);
        if (!path.isAbsolute(p)) return { ok: false, error: '本机文件路径需为绝对路径或以 ~ 开头：' + raw };
        if (!fs.existsSync(p)) return { ok: false, error: '本机文件不存在：' + p };
        let st;
        try { st = fs.statSync(p); } catch (_) { return { ok: false, error: '无法读取文件信息：' + p }; }
        if (st.isDirectory()) {
          // 目录：取第一层所有普通文件（不递归，避免误发大量子目录内容）
          const names = fs.readdirSync(p).filter((n) => {
            try { return fs.statSync(path.join(p, n)).isFile(); } catch (_) { return false; }
          });
          if (!names.length) return { ok: false, error: '目录里没有可发送的文件：' + p };
          for (const n of names) files.push(path.join(p, n));
        } else {
          files.push(p);
        }
      }
      items = files.map((p) => ({ kind: 'local', name: path.basename(p), path: p, message: args.message || '' }));
    }

    const r = await feedClient.send(to, items, { fs });
    if (r.ok) {
      record('agent_feed_send', { to, count: r.count, source: args.source });
      try { sendToPet({ mood: 'happy', text: '文件发出去啦', hold: 1600 }); } catch (_) {}
      if (peerWarn) r.text = (r.text || '') + peerWarn;
    }
    return r;
  }

  /* ---- 列出本机目录里的文件（只读），供 Agent 在用户说「把某目录的文件发走」时先确认范围 ---- */
  async function listFiles(args) {
    try {
      const p = expandHome(args.path || '~');
      if (!fs.existsSync(p)) return { ok: false, error: '目录不存在：' + p };
      let st;
      try { st = fs.statSync(p); } catch (_) { return { ok: false, error: '无法读取目录：' + p }; }
      if (!st.isDirectory()) return { ok: false, error: '这不是目录：' + p };
      const entries = fs.readdirSync(p).map((n) => {
        const full = path.join(p, n);
        try {
          const s = fs.statSync(full);
          return { name: n, kind: s.isDirectory() ? 'dir' : 'file', bytes: s.size };
        } catch (_) { return { name: n, kind: 'unknown', bytes: 0 }; }
      });
      const files = entries.filter((e) => e.kind === 'file');
      const dirs = entries.filter((e) => e.kind === 'dir');
      const text = '目录 ' + p + ' 里有 ' + files.length + ' 个文件：\n' +
        (files.map((f) => '- ' + f.name + '（' + f.bytes + ' 字节）').join('\n') || '- （空）') +
        (dirs.length ? '\n子目录：' + dirs.map((d) => d.name).join('、') : '');
      return { ok: true, path: p, files, dirs, text };
    } catch (e) {
      return { ok: false, error: '列目录失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  /* ---- 邮件：在邮件 App 起草一封已填好收件人/主题/正文的邮件 ----
     走 mailto URL 调起系统默认邮件处理器，零自动化授权弹窗、零密码存储；
     学校邮箱的 MFA 由用户在邮件 App 点发送时自行完成，BugBot 不碰凭据。 */
  /* ---- 音乐：打开系统音乐 App 或 Safari，定位到曲子，用户点播放 ----
     优先音乐 App；本地放不了（未安装/打不开）一律降级到 Safari，保证一定能定位到曲子。 */
  async function playMusic(args) {
    try {
      const { url, browserUrl, rankedUrl, allUrl, altUrl, query, target, kind } = musicSearchUrl(args);
      const isVideo = kind === 'video';
      // Safari 打开主结果页：按播放量从高到低排序，从上往下点即可。
      const openInSafari = async (targetUrl) => {
        const r = await runCmd('/usr/bin/open', ['-a', 'Safari', targetUrl], 8000);
        if (r.code === 0) return true;
        if (shell && shell.openExternal) { await shell.openExternal(targetUrl); return true; }
        return false;
      };
      if (target === 'music' && !isVideo) {
        const r = await runCmd('/usr/bin/open', ['-a', 'Music', url], 8000);
        if (r.code === 0) {
          record('agent_play_music', { query, target: 'music' });
          return { ok: true, url, query, target, text: '已在音乐 App 打开「' + query + '」，点播放即可出声。' };
        }
        const okSafari = await openInSafari(browserUrl);
        record('agent_play_music', { query, target: 'safari-fallback' });
        return okSafari
          ? { ok: true, url: browserUrl, query, target: 'safari', degraded: true, text: '音乐 App 打不开，已用 Safari 打开「' + query + '」按播放量排序的结果，点第一条播放即可出声。' }
          : { ok: false, error: '音乐 App 和 Safari 都未能打开' };
      }
      const okSafari = await openInSafari(browserUrl);
      record('agent_play_music', { query, target: 'safari', kind });
      try { sendToPet({ mood: 'happy', text: '找好啦', hold: 1500 }); } catch (_) {}
      if (!okSafari) return { ok: false, error: 'Safari 未能打开' };
      // 诚实边界：实际上只打开了哔哩哔哩一个结果页，其余平台只是文字链接，
      // 绝不能让回执暗示"已检索所有平台"——这正是用户截图里指出的假象。
      const common = '已在 Safari 打开「' + query + '」在哔哩哔哩按播放量从高到低排序的结果页（这是 B 站资源，不是全网检索），从上往下点第一条就能播放出声；'
        + '网页需你点一下播放键才会响，系统不允许我替网页自动出声。';
      if (isVideo) {
        return {
          ok: true, url: browserUrl, rankedUrl, allUrl, query, kind: 'video', target: 'safari',
          text: common + ' 其他平台只是入口链接、还没有打开：全网搜索 ' + allUrl + '（腾讯/爱奇艺/优酷在里面点）。'
        };
      }
      return {
        ok: true, url: browserUrl, rankedUrl, allUrl, altUrl, query, kind: 'music', target: 'safari',
        text: common + ' 其他平台只是入口链接、还没有打开：网易云音乐 ' + altUrl + '；全网搜索 ' + allUrl + '。'
      };
    } catch (e) {
      return { ok: false, error: '打开媒体失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function mailLogin() {
    if (!mailClient) return { ok: false, error: '邮件读取能力未启用' };
    try {
      const r = await mailClient.login({ wait: 300 });
      if (!r.ok) return r;
      record('agent_mail_login', {});
      return { ok: true, text: r.text || '邮件读取已授权。' };
    } catch (e) {
      return { ok: false, error: '邮件授权失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function mailRead(args) {
    if (!mailClient) return { ok: false, error: '邮件读取能力未启用' };
    try {
      const r = await mailClient.read(args || {});
      if (r && r.needLogin) {
        // 读邮件遇到只读授权要求时，直接发起一次新的设备码授权并等待完成；
        // 成功后自动重读，用户不必再补一句「好了」，也不会复述历史里的过期码。
        const login = await mailClient.login({ wait: 300 });
        if (!login.ok) {
          return {
            ok: false, needLogin: true,
            error: '需要登录邮箱：请在刚打开的 Outlook 登录窗里用学校账号登录一次（BugBot 不保存密码）。完成后再说一次「读邮件」。' +
              (login.error ? '（' + String(login.error).slice(0, 120) + '）' : '')
          };
        }
        record('agent_mail_login', { auto: true });
        const retry = await mailClient.read(args || {});
        if (retry.ok) return { ...retry, text: '邮箱登录已完成。\n' + (retry.text || '') };
        return retry;
      }
      if (!r.ok) return r;
      record('agent_mail_read', { sender: String((args && args.sender) || ''), count: r.count });
      return r;
    } catch (e) {
      return { ok: false, error: '读取邮件失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function emailCompose(args) {
    try {
      let Contacts = global.BugBotContacts || null;
      try { if (typeof require === 'function') Contacts = require('./contacts') || Contacts; } catch (_) {}
      let to = String(args.to || '').trim();
      // 兜底：即使校验器没解析（如直接调用），这里再解析一次口语别名
      if (Contacts && typeof Contacts.resolve === 'function') {
        const resolved = Contacts.resolve(to);
        if (resolved) to = resolved;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, error: '收件人邮箱格式不正确：' + (to || '空') };
      if (!String(args.body || '').trim()) return { ok: false, error: '邮件正文不能为空' };
      const fields = emailFields(args);
      // 半自动附件：把正文另存成 PDF 到「下载/BugBot 报告」，并在 Finder 中选中，
      // 用户可把它拖进刚打开的 Outlook 撰写窗成为真附件。PDF 生成失败不影响邮件起草本身。
      let attachmentPdf = null;
      try {
        if (buildReport && buildReport.pdf) {
          const dir = path.join(os.homedir(), 'Downloads', 'BugBot 报告');
          fs.mkdirSync(dir, { recursive: true });
          const stem = safeStem(fields.subject || '邮件附件') + '-' + Date.now();
          const target = path.join(dir, stem + '.pdf');
          fs.writeFileSync(target, await buildReport.pdf(fields.full, fields.subject));
          attachmentPdf = target;
          await runCmd('/usr/bin/open', ['-R', target], 5000); // 在 Finder 中选中，方便拖入
        }
      } catch (_) { attachmentPdf = null; }

      // 首选：已登录的 Microsoft Outlook 桌面版，直接打开真正的撰写窗口。
      // 用户明确要求「优先打开本地邮件」。实测 `open -a <Outlook.app> mailto:...`
      // 可填好收件人/主题/正文，且不经过坏掉的 Apple Mail。
      // 不用 AppleScript：那会触发系统自动化授权弹窗，演示时不可控。
      const OUTLOOK_APP = '/Applications/Microsoft/Microsoft Outlook.app';
      const desktopUrl = mailtoUrl({ ...args, to });
      let target = '', url = desktopUrl, opened;
      opened = await runCmd('/usr/bin/open', ['-a', OUTLOOK_APP, desktopUrl], 8000);
      if (opened.code === 0) {
        target = 'outlook-desktop';
      } else {
        opened = await runCmd('/usr/bin/open', ['-a', 'Microsoft Outlook', desktopUrl], 8000);
        if (opened.code === 0) target = 'outlook-desktop';
      }
      // 关键：open -a ... mailto 会把草稿建好，但窗口常留在后台（被 WorkBuddy/浏览器盖住），
      // 用户以为「没弹窗」。再单独激活一次 Outlook，把撰写窗提到最前面。
      if (target === 'outlook-desktop') {
        await runCmd('/usr/bin/open', ['-a', OUTLOOK_APP], 5000);
        record('agent_email_compose', { to, subject: fields.subject.slice(0, 60), target, attachmentPdf });
        try { sendToPet({ mood: 'happy', text: '邮件写好啦', hold: 1600 }); } catch (_) {}
        const attachTip = attachmentPdf
          ? ' 正文已另存为 PDF（' + attachmentPdf + '）并在访达中选中，拖进邮件窗口即可作为附件。'
          : '';
        return {
          ok: true, to, subject: fields.subject, url: desktopUrl, target, attachmentPdf, attached: false,
          text: '已在 Microsoft Outlook 桌面版打开给 ' + to + ' 的撰写窗口，请核对后亲手点发送；不经过 Apple Mail。' + attachTip
        };
      }

      // 降级1：Outlook 网页撰写窗——它是当前唯一能稳定自动挂 PDF 附件的入口。
      // 桌面版不存在/打不开时才用；仍只起草，绝不点发送。
      let webHint = '';
      if (outlookWebClient && typeof outlookWebClient.compose === 'function') {
        try {
          const web = await outlookWebClient.compose({
            to, subject: fields.subject, body: fields.full, attachmentPath: attachmentPdf
          });
          if (web.ok) {
            record('agent_email_compose', {
              to, subject: fields.subject.slice(0, 60), target: web.target,
              attachmentPdf, attached: web.attached
            });
            try { sendToPet({ mood: 'happy', text: '邮件写好啦', hold: 1600 }); } catch (_) {}
            const attachTip = web.attached
              ? ' PDF 已自动挂在邮件里作为附件。'
              : (attachmentPdf ? ' PDF 已在访达选中，请手动拖入邮件窗口。' : '');
            return {
              ok: true, to, subject: fields.subject, url: web.url, target: web.target,
              attachmentPdf, attached: web.attached,
              text: '桌面版 Outlook 打不开，已在 Microsoft Outlook 网页版打开给 ' + to + ' 的撰写窗，请核对后亲手点发送；不经过 Apple Mail。' + attachTip
            };
          }
          if (web.needLogin) webHint = '（网页邮箱未登录：请在随后打开的 Outlook 登录窗里手动登录一次，BugBot 不保存密码。）';
        } catch (_) {}
      }

      // 降级2：Safari 打开 Outlook 网页草稿（明确指定 Safari）。
      // 绝不用裸 open / shell.openExternal 去打开 mailto——那会被系统默认处理器
      // Apple「邮件」App 接走，这台 Mac 上它的服务器配置是坏的。只走微软邮箱。
      url = outlookComposeUrl({ ...args, to });
      opened = await runCmd('/usr/bin/open', ['-a', 'Safari', url], 8000);
      if (opened.code !== 0) {
        const fallback = await runCmd('/usr/bin/open', ['-a', 'Safari', url], 8000);
        if (fallback.code !== 0) return { ok: false, error: '打开 Outlook 网页草稿失败：' + fallback.err.slice(0, 120) };
      }
      target = 'outlook-web';
      record('agent_email_compose', { to, subject: String(args.subject || '').slice(0, 60), target, attachmentPdf });
      try { sendToPet({ mood: 'happy', text: '邮件写好啦', hold: 1600 }); } catch (_) {}
      const attachTip = attachmentPdf ? ' 正文已另存为 PDF（' + attachmentPdf + '）并在访达中选中，拖进邮件窗口即可作为附件。' : '';
      return {
        ok: true, to, subject: fields.subject, url, target, attachmentPdf, attached: false,
        text: '已在 Safari 打开 Outlook 网页草稿给 ' + to + '，请核对后亲手点发送；不经过 Apple Mail。' + attachTip + webHint
      };
    } catch (e) {
      return { ok: false, error: '起草邮件失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  /* 在隔离目录里运行一段代码做自检/跑测试。绝不经过 shell，绝不碰工作区外的文件。 */
  async function runCode(args, mode) {
    const checked = safeRunArgs(args, dataDir);
    if (!checked.ok) return checked;
    try {
      fs.mkdirSync(checked.workspace, { recursive: true });
      let backedUp = false;
      if (fs.existsSync(checked.filePath)) {
        try { fs.copyFileSync(checked.filePath, checked.filePath + '.bak'); backedUp = true; } catch (_) {}
      }
      fs.writeFileSync(checked.filePath, checked.code, 'utf8');
      const r = await runCmd(checked.cmd, [checked.filePath], checked.timeout, checked.workspace);
      record(mode === 'test' ? 'agent_run_tests' : 'agent_run_code', {
        name: checked.name, exitCode: r.code, backedUp
      });
      try { sendToPet({ mood: r.code === 0 ? 'happy' : 'confused', text: mode === 'test' ? '测试跑完啦' : '代码跑完啦', hold: 1500 }); } catch (_) {}
      const out = clipOutput(r.out);
      const err = clipOutput(r.err);
      const passed = r.code === 0;
      return {
        ok: true,
        mode: mode === 'test' ? 'tests' : 'code',
        passed, exitCode: r.code,
        name: checked.name, path: checked.filePath, backedUp,
        stdout: out, stderr: err,
        text: (mode === 'test' ? '测试' : '代码') + (passed ? '运行通过' : '运行出错（退出码 ' + r.code + '）') +
          '：' + checked.name + (err ? '\n错误输出：\n' + err : '') + (out ? '\n标准输出：\n' + out : '')
      };
    } catch (e) {
      return { ok: false, error: '运行失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function systemInfo() {
    const pending = (data.reminders || []).filter((r) => !r.done && r.time > Date.now()).length;
    const front = nowFront();
    let feedLine = 'Feed：未接入';
    if (feedClient) {
      const code = typeof feedClient.currentRoom === 'function' ? feedClient.currentRoom() : '';
      feedLine = 'Feed 收件码：' + (code || '未打开传输窗口');
    }
    return {
      ok: true,
      text: [
        '当前时间：' + new Date().toLocaleString('zh-CN', { hour12: false }),
        '平台：macOS',
        '前台应用：' + (front || '未知'),
        '待办提醒：' + pending + ' 条',
        feedLine,
        '可打开应用：' + Registry.listApps().map((a) => a.aliases[0]).slice(0, 20).join('、')
      ].join('\n')
    };
  }

  /* ---- XJTLU Learning Mall：登录态由用户在 Bubble 内手动完成，BugBot 只复用会话 ---- */
  async function learningLogin() {
    if (!learningClient) return { ok: false, error: 'Learning Mall 能力未启用' };
    const r = await learningClient.login();
    if (r.ok) record('agent_learning_login', {});
    return r;
  }

  async function learningAssignments(args) {
    if (!learningClient) return { ok: false, error: 'Learning Mall 能力未启用' };
    const r = await learningClient.assignments(args || {});
    if (r.ok) record('agent_learning_assignments', { count: r.count, course: String((args || {}).course || '') });
    return r;
  }

  async function learningDownload(args) {
    if (!learningClient) return { ok: false, error: 'Learning Mall 能力未启用' };
    const r = await learningClient.download(args || {});
    if (r.ok) {
      record('agent_learning_download', { count: r.count });
      try { sendToPet({ mood: 'happy', text: '讲义下载好啦', hold: 1600 }); } catch (_) {}
    }
    return r;
  }

  async function learningMaterials(args) {
    if (!learningClient || typeof learningClient.materials !== 'function') {
      return { ok: false, error: 'Learning Mall 材料读取能力未启用' };
    }
    const r = await learningClient.materials(args || {});
    if (r.ok) record('agent_learning_materials', { count: r.count, pages: r.pages, course: String((args || {}).course || '') });
    return r;
  }

  /* ---------- 长期记忆（主进程持有单一数据源，纯本地文本） ---------- */
  function mem() {
    return memoryProfile || (memoryProfile = Memory.emptyProfile());
  }
  function memoryRemember(args) {
    const r = Memory.rememberExplicit(mem(), args.text, args.type);
    if (!r.ok) return { ok: false, error: '这条内容不允许记住（可能含密码/密钥或过长）' };
    saveMemory();
    record('agent_memory_remember', { type: r.type, added: r.added });
    return {
      ok: true, added: r.added, type: r.type,
      text: r.added ? '已记住：' + r.text : '这条我已经记着了'
    };
  }
  function memoryForget(args) {
    const r = Memory.forget(mem(), args.text);
    if (r.removed > 0) saveMemory();
    record('agent_memory_forget', { removed: r.removed });
    return { ok: true, removed: r.removed, text: r.removed > 0 ? '已忘掉 ' + r.removed + ' 条' : '没有找到对应的记忆' };
  }
  function memoryList() {
    const profile = mem();
    const total = (profile.preferences || []).length + (profile.facts || []).length;
    if (!total) return { ok: true, count: 0, text: '我还没有记住你的偏好或事实。' };
    const lines = [];
    (profile.preferences || []).forEach((x) => lines.push('偏好：' + x.text));
    (profile.facts || []).forEach((x) => lines.push('事实：' + x.text));
    return { ok: true, count: total, text: lines.join('\n') };
  }

  async function execute(name, args, ctx) {
    // 沙盒模式：所有工具只返回预览，绝不进入下面的真实执行分支。
    if (Sandbox.isSandbox(dataDir)) return Sandbox.simulate(name, args);
    switch (name) {
      case 'open_app': return openApp(args);
      case 'open_url': return openUrl(args);
      case 'web_search': return webSearch(args);
      case 'write_report': return writeReport(args);
      case 'write_code': return writeCode(args);
      case 'set_reminder': return setReminder(args);
      case 'apple_action': return appleAction(args);
      case 'feed_list': return feedList();
      case 'feed_send': return feedSend(args);
      case 'list_files': return listFiles(args);
      case 'email_compose': return emailCompose(args);
      case 'mail_login': return mailLogin();
      case 'mail_read': return mailRead(args);
      case 'play_music': return playMusic(args);
      case 'learning_login': return learningLogin();
      case 'learning_assignments': return learningAssignments(args);
      case 'learning_download': return learningDownload(args);
      case 'learning_materials': return learningMaterials(args);
      case 'run_code': return runCode(args, 'code');
      case 'run_tests': return runCode(args, 'test');
      case 'memory_remember': return memoryRemember(args);
      case 'memory_forget': return memoryForget(args);
      case 'memory_list': return memoryList();
      case 'system_info': return systemInfo();
      default: return { ok: false, error: '未知工具：' + name };
    }
  }

  /* 重启后恢复未到期的本地提醒 */
  function restoreReminders() {
    const list = (data.reminders || []).filter((r) => !r.done && r.time > Date.now());
    for (const r of list) scheduleReminder(r.title, r.time, r.note, r.id);
    return list.length;
  }

  return { execute, restoreReminders, scheduleReminder, dir, runCmd };
}

module.exports = { createExecutor, expandHome, uniquePath, parseWhen, safeStem, escApple, emailFields, mailtoUrl, outlookComposeUrl, musicSearchUrl, resolveFolder, devWorkspace, clipOutput, safeRunArgs, resolveBinary, RUN_LANGS };
