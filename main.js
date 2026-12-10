/* BugBot 主进程：窗口管理 / 本地记忆 / API / 文件生成 / DupGuard / 表情感知 */
const { app, BrowserWindow, ipcMain, dialog, shell, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { DICT, detectLang } = require('./src/i18n');
const { createEventLog } = require('./src/xml/event-log');
const XmlParts = require('./src/xml/xml-parts');
const XmlSerializer = require('./src/xml/xml-serializer');

const LANG = detectLang(app.getLocale());
const T = DICT[LANG];
const MENU_W = 212;
const MENU_H = 288; // 四项功能 + White / Black 换色行

/* ---------------- 本地持久化 ---------------- */
const DATA_DIR = app.getPath('userData');
const DATA_FILE = path.join(DATA_DIR, 'bugbot-data.json');
const TMP_DIR = path.join(os.tmpdir(), 'bugbot-tmp');

let data = {
  api: { baseUrl: '', key: '', model: '' },
  conversations: [],
  downloads: [],
  events: [],
  language: LANG,
  theme: 'auto',           // 图标主题：'auto'(跟随系统) | 'dark'(黑色) | 'light'(白色)
  ballColor: 'light',      // 桌宠球色：'light'(白球) | 'dark'(纯黑圆)
  platform: process.platform,
  petPos: null
};
try {
  if (fs.existsSync(DATA_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    data = Object.assign(data, parsed);
    data.api = Object.assign({ baseUrl: '', key: '', model: '' }, parsed.api || {});
  }
  data.ballColor = data.ballColor === 'dark' ? 'dark' : 'light';
} catch (_) { /* 损坏则用默认值 */ }

function persist() {
  try {
    data.language = LANG;
    data.platform = process.platform;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (_) {}
}

// 事件记录器：只记录行为，供数字孪生/画像导出使用
const events = createEventLog(data, persist);

/* ---------------- 图标主题：跟随系统深浅色 ----------------
   系统深色模式 → 黑色方块图标；系统浅色模式 → 白色方块图标 */
function effectiveTheme() {
  if (data.theme === 'dark' || data.theme === 'light') return data.theme;
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}
function iconPathFor(theme) {
  const resolved = theme || effectiveTheme();
  const file = resolved === 'light' ? 'bugbot-light-1024.png' : 'bugbot-dark-1024.png';
  return path.join(__dirname, 'assets', 'icons', file);
}
function applyAppIcon() {
  try {
    const theme = effectiveTheme();
    const img = require('electron').nativeImage.createFromPath(iconPathFor(theme));
    if (process.platform === 'darwin' && app.dock) {
      app.dock.setIcon(img);
    } else {
      for (const key of Object.keys(wins)) {
        const w = wins[key];
        if (w && !w.isDestroyed()) w.setIcon(img);
      }
    }
    for (const key of Object.keys(wins)) {
      const w = wins[key];
      if (w && !w.isDestroyed()) w.webContents.send('theme:changed', theme);
    }
  } catch (_) {}
}
// 系统主题变化时自动切换图标
if (typeof nativeTheme.on === 'function') {
  nativeTheme.on('updated', applyAppIcon);
}

/* ---------------- 窗口 ---------------- */
const wins = {};
function winQuery(langExtra = {}) {
  return { lang: LANG, ...langExtra };
}

function baseOpts(w, h, extra = {}) {
  return {
    width: w,
    height: h,
    show: false,
    autoHideMenuBar: true,
    icon: iconPathFor(data.theme),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true
    },
    ...extra
  };
}

function loadPage(win, file, query = {}) {
  win.loadFile(path.join(__dirname, 'src', file), { query: winQuery(query) });
}

function createPet() {
  const w = new BrowserWindow(baseOpts(168, 168, {
    transparent: true,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    // 注：常态置顶由 applyPresentationMode 统一管理为 floating 层级
    hasShadow: false,
    fullscreenable: false
  }));
  loadPage(w, 'pet/pet.html');
  w.webContents.on('did-finish-load', () => {
    if (!w.isDestroyed()) w.webContents.send('pet:ball-color', { dark: data.ballColor === 'dark' });
  });
  w.setIgnoreMouseEvents(false);
  try { w.setAlwaysOnTop(true, 'floating'); } catch (_) {}

  const area = screen.getPrimaryDisplay().workArea;
  const pos = data.petPos || { x: area.x + area.width - 200, y: area.y + area.height - 210 };
  w.setPosition(pos.x, pos.y);

  w.on('closed', () => { delete wins.pet; });
  w.on('moved', () => {
    if (w.isDestroyed()) return;
    const [x, y] = w.getPosition();
    data.petPos = { x, y };
    persist();
  });
  wins.pet = w;
  return w;
}

function createMenu() {
  const w = new BrowserWindow(baseOpts(MENU_W, MENU_H, {
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false
  }));
  loadPage(w, 'menu/menu.html');
  w.webContents.on('did-finish-load', () => {
    if (!w.isDestroyed()) w.webContents.send('menu:ball-color', { dark: data.ballColor === 'dark' });
  });
  w.setIgnoreMouseEvents(false);
  w.on('blur', () => w.hide());
  w.on('closed', () => { delete wins.menu; });
  wins.menu = w;
  return w;
}

function showMenuNearPet() {
  const pet = wins.pet;
  const menu = wins.menu || createMenu();
  if (pet && !pet.isDestroyed()) {
    const [px, py] = pet.getPosition();
    const display = screen.getDisplayNearestPoint({ x: px, y: py }).workArea;
    let x = px + 168 + 6;
    let y = py;
    if (x + MENU_W > display.x + display.width) x = px - MENU_W - 6;
    if (y + MENU_H > display.y + display.height) y = display.y + display.height - MENU_H;
    menu.setPosition(Math.max(display.x, x), Math.max(display.y, y));
  }
  menu.show();
  menu.focus();
}

function createWindow(name, file, w, h, opts = {}) {
  if (wins[name] && !wins[name].isDestroyed()) {
    wins[name].show();
    wins[name].focus();
    return wins[name];
  }
  const win = new BrowserWindow(baseOpts(w, h, {
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    backgroundColor: '#00000000',
    ...opts
  }));
  loadPage(win, file);
  win.on('closed', () => { delete wins[name]; });
  wins[name] = win;
  return win;
}

function showChat() {
  const w = createWindow('chat', 'chat/chat.html', 440, 560);
  w.show();
  w.focus();
}
function showApi() {
  const w = createWindow('api', 'api/api.html', 400, 440);
  w.show();
  w.focus();
}
function showFeed() {
  const w = createWindow('feed', 'feed/feed.html', 460, 600);
  w.show();
  w.focus();
}
function showXml() {
  const w = createWindow('xml', 'xml/xml.html', 470, 560);
  w.show();
  w.focus();
}

function focusChat() {
  if (wins.chat && !wins.chat.isDestroyed()) {
    wins.chat.show();
    wins.chat.focus();
  }
}

/* ---------------- 前台应用检测（表情 + 置顶策略） ----------------
   规则：
   - BugBot 常态置顶（alwaysOnTop='floating'），覆盖网页/PPT 等普通窗口。
   - 当前台进入「全屏 / 演讲模式」（Keynote/PPT 演示、全屏视频等）时，
     自动取消置顶并短暂隐藏，让位给演示；退出全屏后恢复置顶与显示。
------------------------------------------------------------------- */
let busyTimer = null;
let presentationMode = false;
const PRESENTATION_APPS = /keynote|powerpoint|microsoft powerpoint|google slides|prezi|wps|演示/i;

// 检测前台应用是否处于全屏/演讲模式
function detectPresentation(name, cb) {
  // 查前台进程的窗口是否 fullscreen 属性为 true
  const script = 'tell application "System Events" to tell first application process whose frontmost is true to get value of attribute "AXFullScreen" of front window';
  execFile('osascript', ['-e', script], { timeout: 2500 }, (err, stdout) => {
    let fullscreen = /true/i.test((stdout || '').trim());
    // 兜底：演示类应用即便没报 AXFullScreen，也视为演讲态
    if (!fullscreen && PRESENTATION_APPS.test(name || '')) fullscreen = true;
    cb(!!fullscreen);
  });
}

function applyPresentationMode(on) {
  if (on === presentationMode) return;
  presentationMode = on;
  const w = wins.pet;
  if (!w || w.isDestroyed()) return;
  if (on) {
    // 演讲模式：取消置顶，让它自然被全屏演示窗口盖住（不主动隐藏，保持"被覆盖"的语义）
    w.setAlwaysOnTop(false);
  } else {
    // 退出演讲：恢复置顶
    w.setAlwaysOnTop(true, 'floating');
  }
}

function detectFrontmost() {
  execFile('osascript', ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'],
    { timeout: 3000 }, (err, stdout) => {
      const name = (stdout || '').trim();
      const isOurApp = !name || /^(Electron|BugBot)$/i.test(name);
      const state = isOurApp ? 'idle' : 'busy';
      for (const key of ['pet', 'chat', 'menu']) {
        const w = wins[key];
        if (w && !w.isDestroyed()) w.webContents.send('front-state', state);
      }
      // 置顶策略：检测全屏/演讲模式
      if (!isOurApp) detectPresentation(name, applyPresentationMode);
      else applyPresentationMode(false);
    });
}
function startFrontDetect() {
  if (process.platform !== 'darwin' || busyTimer) return;
  detectFrontmost();
  busyTimer = setInterval(detectFrontmost, 2200);
}

/* ---------------- OpenAI 兼容 API ---------------- */
async function callApi(messages) {
  const apiCfg = data.api || {};
  if (!apiCfg.baseUrl || !apiCfg.key) {
    const err = new Error('NO_API');
    err.noApi = true;
    throw err;
  }
  const base = apiCfg.baseUrl.replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiCfg.key
      },
      body: JSON.stringify({
        model: apiCfg.model || 'deepseek-chat',
        messages,
        temperature: 0.7,
        stream: false
      })
    });
    if (!resp.ok) {
      const txt = (await resp.text()).slice(0, 300);
      throw new Error('HTTP ' + resp.status + ' ' + txt);
    }
    const json = await resp.json();
    const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    if (!content) throw new Error('EMPTY_REPLY');
    return String(content);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 文件生成：Markdown / PDF ---------------- */
function ensureTmp() {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  return TMP_DIR;
}

function mdToHtml(md, title) {
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const lines = String(md).split('\n');
  let html = '';
  let inList = false;
  for (const line of lines) {
    if (/^###\s/.test(line)) { if (inList) { html += '</ul>'; inList = false; } html += '<h3>' + esc(line.slice(4)) + '</h3>'; }
    else if (/^##\s/.test(line)) { if (inList) { html += '</ul>'; inList = false; } html += '<h2>' + esc(line.slice(3)) + '</h2>'; }
    else if (/^#\s/.test(line)) { if (inList) { html += '</ul>'; inList = false; } html += '<h1>' + esc(line.slice(2)) + '</h1>'; }
    else if (/^[-*]\s/.test(line)) { if (!inList) { html += '<ul>'; inList = true; } html += '<li>' + esc(line.slice(2)) + '</li>'; }
    else { if (inList) { html += '</ul>'; inList = false; } html += '<p>' + esc(line) + '</p>'; }
  }
  if (inList) html += '</ul>';
  return '<!doctype html><html lang="' + LANG + '"><head><meta charset="utf-8"><style>' +
    'body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#1b2230;line-height:1.75;padding:48px 56px;max-width:760px;margin:auto}' +
    'h1{font-size:26px;margin:0 0 18px}h2{font-size:20px;margin:24px 0 10px}h3{font-size:16px;margin:18px 0 8px}' +
    'p{margin:6px 0;font-size:14px}ul{margin:6px 0;padding-left:22px}li{font-size:14px;margin:4px 0}' +
    'small{color:#7c8699}</style></head><body><small>BugBot · ' + esc(new Date().toLocaleString()) + '</small>' + html + '</body></html>';
}

async function renderPdf(html) {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true, nodeIntegration: false } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 250));
  const buf = await win.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    marginsType: 0
  });
  win.destroy();
  return buf;
}

/* ---------------- DupGuard 重复下载 ---------------- */
function sameFile(name, size) {
  return data.downloads.some((d) => d.name === name && d.size === size);
}

async function confirmDuplicate(name) {
  const result = await dialog.showMessageBox({
    type: 'question',
    buttons: [T.chat.keep, T.chat.stop],
    defaultId: 0,
    cancelId: 1,
    title: T.chat.dupTitle,
    message: T.chat.dupMsg,
    detail: name
  });
  return result.response === 0;
}

/* ---------------- IPC ---------------- */
function registerIpc() {
  ipcMain.handle('app:locale', () => LANG);

  ipcMain.handle('theme:get', () => ({ pref: data.theme || 'auto', effective: effectiveTheme() }));
  ipcMain.handle('theme:set', (e, theme) => {
    data.theme = (theme === 'dark' || theme === 'light') ? theme : 'auto';
    persist();
    applyAppIcon();
    return { ok: true, theme: data.theme, effective: effectiveTheme() };
  });

  ipcMain.handle('pet:cursor', () => {
    try {
      const point = screen.getCursorScreenPoint();
      const bounds = wins.pet && !wins.pet.isDestroyed() ? wins.pet.getBounds() : { x: 0, y: 0 };
      return { point, bounds };
    } catch (_) { return null; }
  });

  ipcMain.handle('pet:move', (e, pos) => {
    if (wins.pet && !wins.pet.isDestroyed() && pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      wins.pet.setPosition(Math.round(pos.x), Math.round(pos.y));
    }
  });
  ipcMain.handle('pet:bounds', () => {
    if (wins.pet && !wins.pet.isDestroyed()) return wins.pet.getBounds();
    return null;
  });
  ipcMain.handle('pet:emote', (e, data) => {
    // 聊天窗口请求宠物切换表情 → 转发给宠物窗口
    if (wins.pet && !wins.pet.isDestroyed()) {
      wins.pet.webContents.send('pet:emote', data);
    }
    return { ok: true };
  });
  ipcMain.handle('pet:click', () => { showMenuNearPet(); });
  ipcMain.handle('menu:chat', () => { if (wins.menu) wins.menu.hide(); events.record('open_chat'); showChat(); });
  ipcMain.handle('menu:api', () => { if (wins.menu) wins.menu.hide(); events.record('open_api'); showApi(); });
  ipcMain.handle('menu:feed', () => { if (wins.menu) wins.menu.hide(); events.record('open_transfer'); showFeed(); });
  ipcMain.handle('menu:xml', () => { if (wins.menu) wins.menu.hide(); events.record('open_xml'); showXml(); });
  ipcMain.handle('menu:ball-color', (e, payload) => {
    const dark = (payload && typeof payload === 'object') ? !!payload.dark : !!payload;
    const color = dark ? 'dark' : 'light';
    if (data.ballColor !== color) {
      data.ballColor = color;
      persist();
      events.record('ball_color', { color });
    }
    if (wins.pet && !wins.pet.isDestroyed()) wins.pet.webContents.send('pet:ball-color', { dark });
    if (wins.menu && !wins.menu.isDestroyed()) wins.menu.webContents.send('menu:ball-color', { dark });
    return { ok: true, color };
  });
  ipcMain.handle('menu:quit', () => { events.record('quit'); app.quit(); });

  ipcMain.handle('win:close', (e) => {
    const bw = BrowserWindow.fromWebContents(e.sender);
    if (bw) bw.close();
  });
  ipcMain.handle('win:minimize', (e) => {
    const bw = BrowserWindow.fromWebContents(e.sender);
    if (bw) bw.minimize();
  });

  ipcMain.handle('settings:get', () => ({ api: data.api, lang: LANG, ballColor: data.ballColor }));
  ipcMain.handle('settings:save', (e, apiCfg) => {
    data.api = Object.assign({}, data.api, apiCfg || {});
    persist();
    events.record('save_api', { configured: !!(data.api.baseUrl && data.api.key) });
    focusChat();
    return { ok: true, message: T.api.saved };
  });

  ipcMain.handle('memory:list', () => data.conversations.slice(-40));
  ipcMain.handle('memory:count', () => data.conversations.length);
  ipcMain.handle('memory:clear', () => { data.conversations = []; persist(); return { ok: true }; });

  ipcMain.handle('chat:ask', async (e, payload) => {
    const messages = (payload && payload.messages) || [];
    events.record('ask_api');
    try {
      const reply = await callApi(messages);
      // 保存本地记忆（含本次对话）
      const userLast = [...messages].reverse().find((m) => m.role === 'user');
      data.conversations.push({ q: userLast ? userLast.content : '', a: reply, ts: Date.now() });
      if (data.conversations.length > 500) data.conversations = data.conversations.slice(-500);
      persist();
      return { ok: true, reply, local: false };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err), noApi: !!(err && err.noApi) };
    }
  });

  // 本地知识兜底回答（无 API 时仍可用）
  ipcMain.handle('chat:local', (e, question) => {
    events.record('ask_local');
    const q = String(question || '').toLowerCase();
    let reply;
    if (/api|接口|密钥/.test(q)) {
      reply = LANG === 'zh'
        ? '点左下角「插入 API」→ 填写 OpenAI 兼容的接口地址（Base URL）、API Key 和模型名 → 保存。信息只保存在你本机，不会上传。支持 DeepSeek、OpenAI 及任何兼容接口。'
        : 'Tap "Insert API" at the bottom → fill in an OpenAI-compatible Base URL, API Key and model name → Save. Everything stays on your device. Works with DeepSeek, OpenAI and any compatible endpoint.';
    } else if (/文件|传输|扫码|二维码|feed|传/.test(q)) {
      reply = LANG === 'zh'
        ? '点小机器人菜单里的「传输文件」，会出现一个二维码窗口。用手机扫码后即可选择文件传给我，关闭窗口二维码就消失。底层用的是你已部署的 Feed 服务。'
        : 'Tap "Transfer files" in the bot menu to open a QR window. Scan it with your phone and pick files to send. Closing the window removes the QR. Powered by your deployed Feed service.';
    } else if (/压缩|清洗|文本|文件|tidy|clean/.test(q)) {
      reply = LANG === 'zh'
        ? '在对话框点「上传文字文件清洗」，或直接粘贴文本，我会在本地剥掉零宽字符、隐形标签和多余空行，算出节省的 token。纯本地运行，零上传。'
        : 'Tap "Upload text file to clean" in chat, or paste text directly. I will strip zero-width characters, hidden tags and extra blank lines locally, and show the tokens saved. Zero upload.';
    } else if (/重复|下载|dup/.test(q)) {
      reply = LANG === 'zh'
        ? '生成 Markdown / PDF 后点下载，如果发现同名同大小的文件已经下载过，我会先弹窗问你要不要继续；点取消就不会保存。'
        : 'After exporting Markdown / PDF, if a file with the same name and size was downloaded before, I will ask before continuing; cancel stops the save.';
    } else if (/你能|能做|功能|你好|hello|hi|help/.test(q)) {
      reply = LANG === 'zh'
        ? '我是 BugBot～我会：①拦下重复提问 ②本地清洗压缩文字文件 ③扫码传文件 ④用你自己的 API 陪你聊天并记住对话 ⑤导出 Markdown / PDF 并防止重复下载。点一下小机器人看看菜单吧！'
        : 'I am BugBot~ I can: 1) block repeated questions 2) clean & compress text files locally 3) transfer files via QR 4) chat using your own API and remember conversations 5) export Markdown / PDF with duplicate protection. Tap the bot to see the menu!';
    } else {
      reply = LANG === 'zh'
        ? '这个我还不太懂呢～不过插入 API 后我就能认真回答啦。点「插入 API」填一下，或者问我「你能做什么？」'
        : 'I am not sure about that yet~ but with an API inserted I can answer properly. Tap "Insert API" or ask me "What can you do?"';
    }
    data.conversations.push({ q: String(question || ''), a: reply, ts: Date.now(), local: true });
    if (data.conversations.length > 500) data.conversations = data.conversations.slice(-500);
    persist();
    return { ok: true, reply, local: true };
  });

  // 生成临时文件（Markdown / PDF），返回给用户下载
  ipcMain.handle('export:markdown', async (e, payload) => {
    try {
      ensureTmp();
      const name = String(payload.name || 'bugbot-export').replace(/[\\/:*?"<>|]/g, '_');
      const file = path.join(TMP_DIR, name + '.md');
      fs.writeFileSync(file, String(payload.content || ''), 'utf8');
      return { ok: true, path: file, name: name + '.md', size: fs.statSync(file).size };
    } catch (err) { return { ok: false, error: String(err) }; }
  });

  ipcMain.handle('export:pdf', async (e, payload) => {
    try {
      ensureTmp();
      const name = String(payload.name || 'bugbot-export').replace(/[\\/:*?"<>|]/g, '_');
      const html = mdToHtml(payload.content || '', name);
      const buf = await renderPdf(html);
      const file = path.join(TMP_DIR, name + '.pdf');
      fs.writeFileSync(file, buf);
      return { ok: true, path: file, name: name + '.pdf', size: fs.statSync(file).size };
    } catch (err) { return { ok: false, error: String(err) }; }
  });

  // ---- XML 导出（数字孪生数据集）----
  // 只暴露元数据；采集逻辑在各部分注册表中，序列化交给通用序列化器
  ipcMain.handle('xml:parts', () => XmlParts.PARTS.map((p) => ({
    id: p.id,
    icon: p.icon,
    title: p.title[LANG] || p.title.zh,
    desc: p.desc[LANG] || p.desc.zh,
    count: p.collect(data).length
  })));

  ipcMain.handle('xml:export', async (e, payload) => {
    try {
      const ids = Array.isArray(payload && payload.ids) ? payload.ids : [];
      if (!ids.length) return { ok: false, error: 'NO_PARTS' };
      const parts = XmlParts.collectSelected(Object.assign({}, data, { language: LANG }), ids);
      const xml = XmlSerializer.serialize(parts, { language: LANG, generatedAt: new Date().toISOString() });
      ensureTmp();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const name = 'bugbot-twin-' + stamp + '.xml';
      const file = path.join(TMP_DIR, name);
      fs.writeFileSync(file, xml, 'utf8');
      events.record('export_xml', { parts: ids, bytes: Buffer.byteLength(xml) });
      return { ok: true, path: file, name, size: fs.statSync(file).size, bytes: parts.reduce((s, p) => s + (p.items ? p.items.length : 0), 0) };
    } catch (err) { return { ok: false, error: String(err) }; }
  });

  // 保存文件到用户位置，含 DupGuard
  ipcMain.handle('file:save', async (e, payload) => {
    const src = payload && payload.path;
    const suggested = payload && payload.name ? payload.name : 'bugbot-export';
    if (!src || !fs.existsSync(src)) return { ok: false, error: 'SOURCE_MISSING' };
    const size = fs.statSync(src).size;
    if (sameFile(suggested, size)) {
      const go = await confirmDuplicate(suggested);
      if (!go) return { ok: false, blocked: true };
    }
    const result = await dialog.showSaveDialog({
      title: T.chat.download,
      defaultPath: path.join(app.getPath('downloads'), suggested),
      filters: [{ name: suggested.split('.').pop().toUpperCase(), extensions: [suggested.split('.').pop()] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.copyFileSync(src, result.filePath);
      events.record('download', { name: suggested, size });
      data.downloads.push({ name: suggested, size, ts: Date.now() });
      if (data.downloads.length > 300) data.downloads = data.downloads.slice(-300);
      persist();
      return { ok: true, path: result.filePath };
    } catch (err) { return { ok: false, error: String(err) }; }
  });

  ipcMain.handle('file:pick-text', async () => {
    const result = await dialog.showOpenDialog({
      title: T.chat.upload,
      properties: ['openFile'],
      filters: [
        { name: 'Text', extensions: ['txt', 'md', 'markdown', 'json', 'csv', 'log', 'html', 'htm', 'xml', 'yaml', 'yml', 'js', 'ts', 'py'] },
        { name: 'All', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePaths || !result.filePaths[0]) return null;
    try {
      const file = result.filePaths[0];
      const content = fs.readFileSync(file, 'utf8');
      events.record('upload_text', { name: path.basename(file), bytes: Buffer.byteLength(content) });
      return { name: path.basename(file), content };
    } catch (err) { return null; }
  });

  // 关闭对话：清理未下载的临时文件
  ipcMain.handle('chat:cleanup', () => {
    try {
      if (fs.existsSync(TMP_DIR)) {
        for (const f of fs.readdirSync(TMP_DIR)) {
          try { fs.unlinkSync(path.join(TMP_DIR, f)); } catch (_) {}
        }
      }
      return { ok: true };
    } catch (_) { return { ok: false }; }
  });

  ipcMain.handle('shell:open', (e, url) => {
    if (/^https?:\/\//.test(String(url))) shell.openExternal(url);
  });
}

/* ---------------- 生命周期 ---------------- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (wins.pet && !wins.pet.isDestroyed()) {
      wins.pet.show();
      wins.pet.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpc();
    createPet();
    createMenu();
    applyAppIcon();
    startFrontDetect();
  });

  app.on('window-all-closed', (e) => {
    // 桌面宠物常驻：关闭所有窗口不退出
    if (process.platform !== 'darwin') e.preventDefault();
  });
  app.on('activate', () => {
    if (!wins.pet || wins.pet.isDestroyed()) createPet();
  });
  app.on('before-quit', () => {
    if (busyTimer) clearInterval(busyTimer);
  });
}
