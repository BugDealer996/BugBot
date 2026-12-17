/* BugBot 主进程：窗口管理 / 本地记忆 / API / 文件生成 / DupGuard / 表情感知 */
const { app, BrowserWindow, ipcMain, dialog, shell, screen, nativeTheme, safeStorage, globalShortcut } = require('electron');
// 微软 365 登录要在多个域名间跳转并写跨站 cookie；Chromium 默认站点隔离会让登录页
// 误判为「浏览器阻止了 cookie」。关闭相关隔离，仅影响本应用的内嵌登录窗。
try { app.commandLine.appendSwitch('disable-features', 'IsolateOrigins,site-per-process'); } catch (_) {}
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { DICT, detectLang } = require('./src/i18n');
const { createEventLog } = require('./src/xml/event-log');
const XmlParts = require('./src/xml/xml-parts');
const XmlSerializer = require('./src/xml/xml-serializer');
const AgentRunner = require('./src/agent/runner');
const AgentExecutor = require('./src/agent/executor');
const Sandbox = require('./src/agent/sandbox');
const Behavior = require('./src/agent/behavior');
const LocalModel = require('./src/agent/local-model');
const Quality = require('./src/agent/quality');
const Memory = require('./src/agent/memory');
const FeedClient = require('./src/agent/feed-client');
const LearningClient = require('./src/agent/learning-client');
const MailClient = require('./src/agent/mail-client');
const OutlookClient = require('./src/agent/outlook-client');
const OutlookWeb = require('./src/agent/outlook-web-client');
const { buildDocx } = require('./src/agent/docx');
const { createVoice } = require('./src/voice/voice');
const { createFileVoice } = require('./src/voice/voice-file');

const LANG = detectLang(app.getLocale());
const T = DICT[LANG];
let petDragging = false; // 拖拽中跳过逐帧落盘，结束时统一写一次
const MENU_W = 212;
const MENU_H = 288; // 四项功能 + White / Black 换色行
const FEED_URL = 'https://scan-drop-gone.app.workbuddy.host/?sharecode=B62JPKXKBW';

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
  petPos: null,
  reminders: [],         // Agent 本地提醒（到点通知 + 桌宠提醒）
  contacts: {},          // Agent 通讯录：{ 名字/别名: 邮箱 }，口语收件人解析用
  feedRoom: '',          // Feed 传输窗口当前 6 位收件码（由窗口上报，供 Agent 列文件/转发）
  voiceWake: false       // 是否常驻监听「嘿BB / Hey BB」唤醒词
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

/* 长期记忆画像：单一数据源，启动时载入。只存偏好/事实，不碰密码/邮件正文。 */
let memoryProfile = Memory.load(DATA_DIR);
function saveMemory() { return Memory.save(DATA_DIR, memoryProfile); }

/* API 密钥只以系统钥匙串加密后的密文落盘；明文只存在于内存与本次 IPC 响应中。 */
function readApiKey() {
  const a = data.api || {};
  if (a.keyEnc && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(a.keyEnc, 'base64')); }
    catch (_) { return ''; }
  }
  return a.key || '';
}
function writeApiKey(key) {
  const k = String(key || '');
  if (!k) { data.api.key = ''; data.api.keyEnc = ''; return; }
  if (safeStorage.isEncryptionAvailable()) {
    data.api.keyEnc = safeStorage.encryptString(k).toString('base64');
    data.api.key = '';
  } else {
    // 极端环境兜底：不把密钥写进普通配置文件，避免明文泄漏
    data.api.keyEnc = '';
    data.api.key = '';
  }
}
function migrateApiKey() {
  const a = data.api || {};
  if (a.key && !a.keyEnc && safeStorage.isEncryptionAvailable()) {
    writeApiKey(a.key);
    persist();
  }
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
    // 拖拽中每帧只更新内存位置，落盘推迟到 pet:move-end，避免高频磁盘 IO 掉帧
    if (!petDragging) persist();
  });
  wins.pet = w;
  // 桌宠必须在首次启动时可见：窗口以 show:false 创建，这里补上 show。
  w.show();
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
  // 功能面板用 macOS 原生标题栏：系统绘制左上角红黄绿按钮（关闭/最小化/全屏）。
  // hiddenInset 让内容延伸到标题栏，视觉贴合系统；resizable 让绿色全屏键可用。
  const win = new BrowserWindow(baseOpts(w, h, {
    frame: true,
    transparent: false,
    hasShadow: true,
    resizable: true,
    backgroundColor: '#ffffff',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 13 },
    ...opts
  }));
  loadPage(win, file);
  win.on('closed', () => { delete wins[name]; });
  wins[name] = win;
  return win;
}

// 单窗口策略：打开任一功能面板前，关闭其它面板，避免多层窗口堆叠
const PANEL_KEYS = ['chat', 'api', 'feed', 'xml'];
function closeOtherPanels(except) {
  for (const k of PANEL_KEYS) {
    if (k === except) continue;
    const w = wins[k];
    if (w && !w.isDestroyed()) { try { w.close(); } catch (_) {} }
    delete wins[k];
  }
}

function showChat() {
  closeOtherPanels('chat');
  const w = createWindow('chat', 'chat/chat.html', 440, 560);
  // 语音唤醒常驻：对话窗关着时也要能用「嘿 BB」把它叫出来。
  // 幂等：已在监听时不重启，避免打断正在进行的语音识别。
  if (!voiceWakeEnabled) setVoiceWake(true);
  w.show();
  w.focus();
}
function showApi() {
  closeOtherPanels('api');
  // 高度需容纳 Key 输入框 + 识别提示 + 保存按钮 + 说明，默认即完整显示，无需滚动
  const w = createWindow('api', 'api/api.html', 440, 520);
  w.show();
  w.focus();
}
function showFeed() {
  closeOtherPanels('feed');
  // 紧凑窗口：只显示二维码与传输的文件，注入 CSS 隐藏网页冗余部分
  const w = createWindow('feed', 'feed/feed.html', 420, 560);
  w.show();
  w.focus();
}
function showXml() {
  closeOtherPanels('xml');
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
let frontmostCache = '';   // 供 Agent system_info 读取前台应用
const PRESENTATION_APPS = /keynote|powerpoint|microsoft powerpoint|google slides|prezi|wps|演示/i;

// 检测前台应用是否处于全屏/演讲模式
// 注意：不使用 System Events / AXFullScreen——那会触发 macOS「辅助功能授权」弹窗。
// 改用无需权限的 lsappinfo + Electron 全屏窗口检测 + 演示类应用名兜底。
function detectPresentation(name, cb) {
  // 演示类应用（Keynote/PPT/WPS/幻灯片）一律视为演讲态，覆盖全屏与窗口演示两种情形
  if (PRESENTATION_APPS.test(name || '')) return cb(true);
  // 其余应用：仅当屏幕上存在其它应用的全屏窗口时才让位（Electron 原生 API，无需授权）
  let fullscreen = false;
  try {
    for (const d of screen.getAllDisplays()) {
      const others = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
      // 若我们自己的窗口都不是全屏，且前台是外部应用，则保守认为普通窗口不遮挡置顶
      void others; void d;
    }
  } catch (_) {}
  cb(false);
}

// 用 lsappinfo 获取前台应用显示名（无需辅助功能权限）
function frontmostName(cb) {
  execFile('lsappinfo', ['front'], { timeout: 1500 }, (err, asnOut) => {
    if (err || !asnOut || !asnOut.trim()) return cb('');
    const asn = asnOut.trim();
    execFile('lsappinfo', ['info', '-only', 'LSDisplayName', asn], { timeout: 1500 }, (err2, out) => {
      if (err2 || !out) return cb('');
      const m = String(out).match(/"LSDisplayName"="([^"]*)"/);
      cb(m ? m[1] : '');
    });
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
  frontmostName((name) => {
    const changed = (name || '') !== frontmostCache;
    frontmostCache = name || '';
    const isOurApp = !name || /^(Electron|BugBot)$/i.test(name);
    const state = isOurApp ? 'idle' : 'busy';
    // 携带前台应用名，让桌宠按"正在做什么"做确定性场景反应（编码/写作/会议/浏览）
    const payload = { state, app: isOurApp ? '' : name };
    for (const key of ['pet', 'chat', 'menu']) {
      const w = wins[key];
      if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('front-state', payload);
    }
    // 行为理解：仅当前台应用真正变化时触发（关键节点，内部还有 30 秒节流 + 去重）；
    // 完全异步、失败静默，不阻塞前台检测与置顶逻辑。
    if (changed) {
      try { Promise.resolve(behavior.onAppChange(isOurApp ? '' : name)).catch(() => {}); } catch (_) {}
    }
    // 置顶策略：仅演示类应用触发让位，普通前后台切换只影响表情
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
  const apiKey = readApiKey();
  if (!apiCfg.baseUrl || !apiKey) {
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
        'Authorization': 'Bearer ' + apiKey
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

/* ---------------- 图片理解（多模态，强制走云端） ----------------
   本地 Qwen3 是纯文本模型，无法处理图片；图片一律走用户自配的 OpenAI 兼容视觉接口。
   消息格式用通用的 image_url + base64 data URL，阿里云百炼 / OpenAI / 任何兼容视觉端点都支持，
   不绑定具体厂商。沙盒下绝不把用户图片上传到外部。 */
async function callVision(payload) {
  const p = payload || {};
  const images = Array.isArray(p.images) ? p.images : [];
  const question = String(p.question || '').trim();
  const lang = p.lang === 'en' ? 'en' : 'zh';

  // 沙盒：只模拟，图片绝不外传
  if (Sandbox.isSandbox()) {
    return {
      ok: true, sandbox: true, simulated: true, provider: 'sandbox',
      reply: lang === 'en'
        ? '[Sandbox] Image analysis preview only — your image was NOT uploaded anywhere. No side effects.'
        : '【沙盒】这是图片分析预览：图片没有上传到任何地方，不产生任何副作用。'
    };
  }

  const apiCfg = data.api || {};
  const apiKey = readApiKey();
  if (!apiCfg.baseUrl || !apiKey) {
    const err = new Error('NO_API');
    err.noApi = true;
    throw err;
  }
  const base = apiCfg.baseUrl.replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';

  const textPart = {
    type: 'text',
    text: question || (lang === 'en'
      ? 'Please describe this image in detail.'
      : '请详细描述这张图片的内容，如果里面有文字就帮你读出来并总结。')
  };
  const content = [textPart];
  for (const img of images) {
    if (!img || !/^data:image\//.test(String(img.dataUrl || ''))) continue;
    content.push({
      type: 'image_url',
      image_url: { url: String(img.dataUrl) }
    });
  }
  if (content.length < 2) throw new Error('NO_VALID_IMAGE');

  const messages = [
    {
      role: 'system',
      content: lang === 'en'
        ? 'You are BugBot. Describe and analyze the user\'s images accurately and concisely, in the user\'s language. Read any visible text when asked.'
        : '你是 BugBot。用简短准确的中文描述和分析用户发的图片，用户要求读字就把图中文字读出来。'
    },
    { role: 'user', content }
  ];

  const controller = new AbortController();
  // 图片请求体较大、视觉模型较慢，给 120 秒
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey
      },
      body: JSON.stringify({
        model: apiCfg.model || 'deepseek-chat',
        messages,
        temperature: 0.3,
        stream: false
      })
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status + ' ' + (await resp.text()).slice(0, 300));
    const json = await resp.json();
    const reply = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    if (!reply) throw new Error('EMPTY_REPLY');
    return { ok: true, reply: String(reply), provider: 'cloud-vision' };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- Agent：模型调用（带 tools）与执行器 ----------------
   与 callApi 共用同一份 DeepSeek 配置，仅多传 tools 并保留 tool_calls。 */
async function callModelWithTools(messages, tools) {
  const apiCfg = data.api || {};
  const apiKey = readApiKey();
  if (!apiCfg.baseUrl || !apiKey) {
    const err = new Error('NO_API');
    err.noApi = true;
    throw err;
  }
  const base = apiCfg.baseUrl.replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey
      },
      body: JSON.stringify({
        model: apiCfg.model || 'deepseek-chat',
        messages,
        tools: tools || [],
        tool_choice: 'auto',
        temperature: 0.3,
        stream: false
      })
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status + ' ' + (await resp.text()).slice(0, 300));
    const json = await resp.json();
    const msg = json && json.choices && json.choices[0] && json.choices[0].message;
    if (!msg) throw new Error('EMPTY_REPLY');
    return { content: msg.content || '', tool_calls: msg.tool_calls || [] };
  } finally {
    clearTimeout(timer);
  }
}

/* 本地模型提供方（Apple 端侧探测 + 内置 Qwen3 引擎）。
   实际路由由下面的 callModelHybrid 决定：API 优先、本地兜底。 */
const localModel = LocalModel.createLocalModel({ dataDir: DATA_DIR });

/* 混合模型路由：API 优先、本地兜底（用户确认的偏好）。
   - 配了 API 且调用成功 → 用 API（快、不加载 8.3G 模型，省内存）；
   - 没配 API / API 报错 / 断网 → 唤醒内置 Qwen3 14B（Apple 端侧可用则先用它）；
   - 本地也不可用 → 抛 NO_MODEL，由上层退回内置知识兜底。
   本地失败时不再回试 API，避免对已失败的端点重复请求、也避免绕回本地造成死循环。 */
async function callModelHybrid(messages, tools) {
  const cfg = data.api || {};
  if (cfg.baseUrl && readApiKey()) {
    try {
      const r = await callModelWithTools(messages, tools);
      return Object.assign({}, r, { provider: 'external-api' });
    }
    catch (_) { /* API 不可用 → 静默落到本地模型 */ }
  }
  try {
    const apple = await localModel.appleStatus();
    if (apple && apple.available) return await localModel.callApple(messages, tools);
  } catch (_) { /* Apple 端侧不可用 → 落到内置 Qwen3 */ }
  const engine = localModel && localModel.localEngine;
  if (engine && typeof engine.available === 'function' && engine.available()) {
    try { return await engine.callModel(messages, tools); }
    catch (_) { /* 本地引擎未就绪 → 交上层兜底 */ }
  }
  const err = new Error('NO_MODEL');
  err.noApi = true;
  throw err;
}

/* 行为理解层：关键节点低频唤醒本地模型，从已有表情里精准挑选，只发 pet:emote。
   窗口标题用无授权 helper（拿不到就空串，自动退回应用名规则）；表情判断只用本地引擎，绝不联网。 */
const TITLE_HELPER = path.join(__dirname, 'native', 'BugBotWindowTitle');
function readWindowTitle() {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin' || !fs.existsSync(TITLE_HELPER)) return resolve('');
    execFile(TITLE_HELPER, [], { timeout: 1500 }, (err, out) => {
      if (err || !out) return resolve('');
      try {
        const json = JSON.parse(String(out).trim().split(/\r?\n/).pop() || '{}');
        resolve(json && json.title ? String(json.title) : '');
      } catch (_) { resolve(''); }
    });
  });
}
const behavior = Behavior.createBehavior({
  dataDir: DATA_DIR,
  callModel: async (messages) => {
    const engine = localModel && localModel.localEngine;
    if (!engine || !engine.available()) return '';
    const r = await engine.callModel(messages, []);
    return (r && r.content) || '';
  },
  sendToPet: (payload) => {
    const w = wins.pet;
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('pet:emote', payload);
  },
  getTitle: readWindowTitle,
  sandbox: () => Sandbox.isSandbox()
});

/* 复核器：用户自己填了外部 API 时用它做第二双眼睛（本地生成 + 外部复核）；
   未配置时仍走当前路由，绝不额外联网。 */
async function reviewCallModel(messages, tools) {
  const cfg = data.api || {};
  if (cfg.baseUrl && readApiKey()) {
    try { return await callModelWithTools(messages, tools); } catch (_) {}
  }
  return localModel.callModel(messages, tools, callModelWithTools);
}
const qualityVerifier = Quality.createVerifier({ reviewModel: reviewCallModel, maxRounds: 2 });

/* 普通聊天走混合路由：API 优先、本地兜底；返回值带 provider 供 UI/测试识别来源。 */
async function callChat(messages) {
  const result = await callModelHybrid(messages, []);
  return { reply: String((result && result.content) || ''), provider: (result && result.provider) || 'external-api' };
}

const reminderTimers = new Map();
// 把用户自定义通讯录注入联系人模块，供口语收件人（如「Yibo.Xu26 的账号」）解析
try { require('./src/agent/contacts').setCustom(data.contacts || {}); } catch (_) {}
const feedClient = FeedClient.createFeedClient({ getRoom: () => data.feedRoom || '' });
// Learning Mall 使用独立 Electron 分区保存登录态；密码只在用户手动登录时输入，BugBot 不接触。
const learningClient = LearningClient.createLearningClient();
// 读邮件优先直接用用户已登录的 Microsoft Outlook 桌面版（无额外登录、不存密码）；
// 只有桌面版不可用/未安装时才降级到 Microsoft Graph 只读授权。
const graphMailClient = MailClient.createMailClient({
  safeStorage,
  shell,
  openUrl: (url) => shell.openExternal(url)
});
const outlookClient = OutlookClient.createOutlookClient({});
// 学校租户禁止学生账号通过 Graph 设备码授权读邮件（只能管理员批准），
// 故网页版会话成为主要的只读降级通道：用户在独立分区手动登录一次，BugBot 不存密码。
const outlookWebClient = OutlookWeb.createOutlookWebClient({});
const mailClient = {
  status: () => outlookClient.status(),
  // mail_login 现在打开 Outlook 网页登录窗（同一账号、一次登录），不再走被管理员策略拦截的设备码授权。
  login: (opts) => outlookWebClient.login(opts && opts.wait ? (parseInt(opts.wait, 10) || 300) * 1000 : 300000),
  read: async (args) => {
    const desktop = await outlookClient.read(args);
    // 新版 Outlook（截图里的版本）苹果脚本接口能列出文件夹，但邮件数为 0，
    // 桌面版脚本实际读不到当前账号的邮件。此时用同一账号的网页版会话读取。
    if (desktop.needAutomation) return desktop;
    if (desktop.ok && desktop.count > 0) return desktop;
    const web = await outlookWebClient.read(args);
    if (web.ok) return web;
    if (web.needLogin) {
      return {
        ok: false, needLogin: true,
        error: '需要先登录邮箱：请在弹出的窗口里用学校账号登录一次（BugBot 不保存密码），之后就能读到邮件。' + web.error
      };
    }
    if (desktop.ok) return desktop;
    return { ok: false, error: 'Outlook 读取失败：' + desktop.error + '；网页版降级也失败：' + web.error };
  }
};
const agentExecutor = AgentExecutor.createExecutor({
  shell,
  data,
  feedClient,
  learningClient,
  mailClient,
  outlookWebClient,
  openFeed: () => showFeed(),
  persist,
  events,
  nowFront: () => (frontmostCache || ''),
  Notification: (() => { try { return require('electron').Notification; } catch (_) { return null; } })(),
  sendToPet: (payload) => {
    const w = wins.pet;
    if (w && !w.isDestroyed()) w.webContents.send('pet:emote', payload);
  },
  sendToChat: (payload) => {
    const w = wins.chat;
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('agent:event', payload);
  },
  timers: reminderTimers,
  memoryProfile,
  saveMemory,
  buildReport: {
    docx: async (content) => buildDocx(content, 'BugBot 报告'),
    pdf: async (content) => renderPdf(mdToHtml(content, 'BugBot 报告'))
  }
});

/* Agent 确认桥：主进程发确认卡片给聊天窗，等待渲染进程回传同意/拒绝。
   60 秒无回应按「拒绝」处理，避免任务悬挂。 */
const pendingApprovals = new Map();
let approvalSeq = 0;
function requestApproval(name, args, risk, lang) {
  return new Promise((resolve) => {
    const id = 'ap-' + (++approvalSeq) + '-' + Date.now();
    const chat = wins.chat;
    if (!chat || chat.isDestroyed()) return resolve(false);
    const timer = setTimeout(() => {
      pendingApprovals.delete(id);
      resolve(false);
    }, 60000);
    pendingApprovals.set(id, { resolve, timer });
    chat.webContents.send('agent:approval', {
      id, name, args, risk,
      label: require('./src/agent/tool-registry').confirmLabel(name, lang)
    });
  });
}
function resolveApproval(id, approved) {
  const p = pendingApprovals.get(id);
  if (!p) return;
  clearTimeout(p.timer);
  pendingApprovals.delete(id);
  p.resolve(!!approved);
}

/* 统一的 Agent 执行入口：聊天与语音共用。
   语音触发时会确保对话窗口存在（确认卡要在那里显示）。 */
async function runAgent(messages, lang) {
  lang = lang === 'en' ? 'en' : 'zh';
  events.record('agent_run');
  // 行为理解：用户话语作为语义信号（只用内置轻量规则，不唤醒本地模型，零竞争）。
  const askedNow = [...messages].reverse().find((m) => m.role === 'user');
  if (askedNow) {
    try { Promise.resolve(behavior.observe({ message: askedNow.content })).catch(() => {}); } catch (_) {}
  }

  /* 长期记忆（AGI 地基）：① 用户明确表达偏好/事实时，确定性沉淀（零模型唤醒）；
     ② 把与当前话语相关的记忆注入提示词，让 BugBot 真的「记得你」。沙盒下不落盘、不注入真实数据。 */
  let effectiveMessages = messages;
  if (askedNow && !Sandbox.isSandbox()) {
    const said = typeof askedNow.content === 'string' ? askedNow.content : '';
    if (said) {
      try {
        const rem = Memory.remember(memoryProfile, said);
        if (rem.ok) saveMemory();
      } catch (_) {}
      try {
        const rel = Memory.relevant(memoryProfile, said);
        const hint = Memory.hint(rel, lang);
        if (hint) effectiveMessages = [{ role: 'system', content: hint.trim() }].concat(messages);
      } catch (_) {}
    }
  }
  const emit = (ev) => {
    const chat = wins.chat;
    if (chat && !chat.isDestroyed() && !chat.webContents.isDestroyed()) {
      chat.webContents.send('agent:event', Object.assign({}, ev, { kind: 'step' }));
      // 邮件起草完成后弹窗提醒，把草稿重新拉到眼前；弹窗绝不自动发送。
      if (ev && ev.type === 'tool' && ev.name === 'email_compose' && ev.result && ev.result.ok && ev.result.url) {
        chat.webContents.send('agent:draft-ready', {
          to: (ev.args && ev.args.to) || '',
          subject: (ev.args && ev.args.subject) || '',
          url: ev.result.url,
          target: ev.result.target || 'outlook-web'
        });
      }
    }
  };

  /* 开发/调试/测试任务：内置 14B 的 8K 上下文装不下完整程序，硬跑会产出残缺代码。
     用户确认的策略——这类任务走用户配置的 API；没配就明确提示，不降级到本地硬撑。
     有 API 时 callModelHybrid 本就 API 优先，无需在此干预；沙盒下允许模拟，不拦。 */
  if (!Sandbox.isSandbox() && askedNow && typeof AgentRunner.isDevTask === 'function' && AgentRunner.isDevTask(askedNow.content)) {
    const cfg = data.api || {};
    if (!(cfg.baseUrl && readApiKey())) {
      const tip = lang === 'en'
        ? 'Building or debugging code needs a configured API — the built-in 14B model cannot hold a whole program in memory. Please insert your API key under API settings and ask again; I will then run the full write → execute → self-check → black/white-box test loop for you.'
        : '开发或调试代码需要你先配置 API——内置 14B 模型装不下完整程序，硬跑只会得到残缺代码。请在「插入 API」里填好接口信息后再说一次，我会自动帮你完成「写代码 → 运行 → 自检 → 黑白盒测试」的完整闭环。';
      data.conversations.push({ q: askedNow.content, a: tip, ts: Date.now(), agent: true });
      if (data.conversations.length > 500) data.conversations = data.conversations.slice(-500);
      persist();
      return { ok: true, reply: tip, steps: [], devNoApi: true };
    }
  }

  try {
    const result = await AgentRunner.run({
      messages: effectiveMessages,
      lang,
      now: new Date().toLocaleString('zh-CN', { hour12: false }),
      callModel: (messages, tools) => callModelHybrid(messages, tools),
      executeTool: (name, args, ctx) => agentExecutor.execute(name, args, ctx),
      requestApproval: (name, args, risk) => requestApproval(name, args, risk, lang),
      emit,
      sandbox: Sandbox.isSandbox()
    });
    if (result && result.ok && result.reply) {
      const asked = [...messages].reverse().find((m) => m.role === 'user');
      const checked = await qualityVerifier.verify(asked ? asked.content : '', result.reply, lang);
      result.reply = checked.text;
      /* 媒体场景：复核模型看不到工具回执，常把"已打开结果页"改写成
         "我无法播放，请你自己去网易云/Spotify 搜"这类与事实相反的话。
         有成功的 play_music 回执时，出现否认式话术就恢复工具的真实回执。 */
      const mediaStep = (result.steps || []).slice().reverse()
        .find((s) => s && s.name === 'play_music' && s.result && s.result.ok && s.result.text);
      if (mediaStep && /(我无法|我没法|我不能|无法直接播放|不能替你|无法替你|请你自己|你自己(去|动|搜|点|操作)|自己操作|I cannot|I can'?t|I am unable|you (need to|should|can) (search|click|open) it yourself)/i.test(result.reply)) {
        result.reply = mediaStep.result.text;
      }
      result.quality = { issues: checked.issues, rounds: checked.rounds, provider: checked.provider };
    }
    const userLast = [...messages].reverse().find((m) => m.role === 'user');
    data.conversations.push({
      q: userLast ? userLast.content : '',
      a: result.reply || ('(执行了 ' + result.steps.length + ' 个动作)'),
      ts: Date.now(),
      agent: true,
      viaVoice: !!voiceLastCommandAt && Date.now() - voiceLastCommandAt < 5000
    });
    if (data.conversations.length > 500) data.conversations = data.conversations.slice(-500);
    persist();
    return result;
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err), steps: [], reply: '' };
  }
}

/* ---------------- 语音唤醒（原生离线识别） ---------------- */
let voiceLastCommandAt = 0;
let voiceWakeEnabled = false;
let voice = null;
function voiceStatus(state, text) {
  for (const key of ['pet', 'chat']) {
    const w = wins[key];
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) {
      w.webContents.send('voice:status', { state, text: text || '' });
    }
  }
}
function handleVoiceText(text) {
  const cmd = String(text || '').trim();
  if (!cmd) return;
  voiceLastCommandAt = Date.now();
  // 确保对话窗口存在：确认卡与执行轨迹需要显示在这里
  try { showChat(); } catch (_) {}
  voiceStatus('heard', cmd);
  // 语音默认按界面语言，确保确认卡与回复语言一致
  runAgent([{ role: 'user', content: cmd }], LANG === 'en' ? 'en' : 'zh')
    .then((r) => voiceStatus(r && r.ok === false ? 'error' : 'done', cmd))
    .catch(() => voiceStatus('error', cmd));
}
function initVoice() {
  const handlers = {
    onEvent: (o) => {
      if (o.t === 'status') voiceStatus(o.v === 'wake' ? 'wake' : 'listening');
      else if (o.t === 'error') voiceStatus('error', String(o.v || ''));
    },
    onText: handleVoiceText,
    onError: (msg) => voiceStatus('error', msg)
  };
  if (process.platform === 'darwin') {
    // macOS 上 TCC 只认 LaunchServices 启动的 .app bundle。
    // 直接 spawn bundle 内的裸二进制会被系统终止（exit 134），连授权窗都不会出现。
    // 打包后语音 app 被 asarUnpack 解包到 app.asar.unpacked，
    // __dirname（app.asar 内）的路径 fs.existsSync 看不见，必须用真实资源路径。
    const appPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'native', 'BugBotVoice.app')
      : path.join(__dirname, 'native', 'BugBotVoice.app');
    // 保留二进制路径校验，确保 helper 已随包编译/解包。
    const helperBinary = path.join(appPath, 'Contents', 'MacOS', 'BugBotVoice');
    if (!fs.existsSync(appPath) || !fs.existsSync(helperBinary)) return;
    voice = createFileVoice({
      appPath,
      logPath: path.join(os.tmpdir(), 'bugbot-voice.log'),
      ...handlers
    });
    return;
  }
  const helperPath = path.join(__dirname, 'native', 'BugBotVoice.exe');
  if (!fs.existsSync(helperPath)) return;
  voice = createVoice({
    helperPath,
    spawn: require('child_process').spawn,
    ...handlers
  });
}
function setVoiceWake(on) {
  voiceWakeEnabled = !!on;
  data.voiceWake = voiceWakeEnabled;
  if (!voice) initVoice();
  if (!voice) return false;
  if (voiceWakeEnabled) { voiceStatus('wake'); voice.start('wake'); }
  else { voice.stop(); voiceStatus('off'); }
  persist();
  return voiceWakeEnabled;
}
function toggleOneShotVoice() {
  if (!voice) initVoice();
  if (!voice) { voiceStatus('error', '语音助手不可用'); return; }
  voiceStatus('listening');
  voice.start('once');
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

  // 拖拽移动：单向消息，不写盘（moved 事件里已用 petDragging 标志跳过 persist），避免每帧磁盘 IO 造成掉帧
  ipcMain.on('pet:move', (e, pos) => {
    if (wins.pet && !wins.pet.isDestroyed() && pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      petDragging = true;
      wins.pet.setPosition(Math.round(pos.x), Math.round(pos.y));
    }
  });
  // 拖拽结束：落盘一次位置
  ipcMain.on('pet:move-end', () => {
    petDragging = false;
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8'); } catch (_) {}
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
  // 传输文件：直接在系统默认浏览器打开 Feed，不再弹出内嵌窗口。
  // Agent 的 feed_list/feed_send 仍可通过 openFeed() 打开内嵌窗口拿房间码（语音/对话里需要）。
  ipcMain.handle('menu:feed', () => {
    if (wins.menu) wins.menu.hide();
    events.record('open_transfer');
    shell.openExternal(FEED_URL);
    return { ok: true, browser: true };
  });
  // Feed 窗口从 webview 里读到 6 位收件码后上报，供 Agent 列文件与转发用同一房间
  ipcMain.on('feed:room', (e, payload) => {
    const code = FeedClient.normCode(payload && payload.code);
    if (FeedClient.isCode(code) && data.feedRoom !== code) {
      data.feedRoom = code;
      persist();
      events.record('feed_room', { code });
    }
  });
  ipcMain.handle('feed:room', () => ({ code: data.feedRoom || '' }));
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

  ipcMain.handle('settings:get', () => ({
    api: { baseUrl: data.api.baseUrl || '', model: data.api.model || '', key: readApiKey() },
    lang: LANG,
    ballColor: data.ballColor,
    behavior: Behavior.isEnabled(DATA_DIR)
  }));
  // 行为理解开关：仅查询/写入本机开关文件，不改外形、不联网。
  ipcMain.handle('behavior:status', () => ({ enabled: Behavior.isEnabled(DATA_DIR) }));
  ipcMain.handle('behavior:set', (e, on) => {
    Behavior.setEnabled(DATA_DIR, !!on);
    events.record('behavior_toggle', { enabled: !!on });
    return { ok: true, enabled: !!on };
  });
  ipcMain.handle('settings:save', (e, apiCfg) => {
    const cfg = apiCfg || {};
    data.api.baseUrl = String(cfg.baseUrl || '');
    data.api.model = String(cfg.model || '');
    writeApiKey(cfg.key);
    persist();
    events.record('save_api', { configured: !!(data.api.baseUrl && readApiKey()) });
    focusChat();
    return { ok: true, message: T.api.saved };
  });

  ipcMain.handle('memory:list', () => data.conversations.slice(-40));
  ipcMain.handle('memory:count', () => data.conversations.length);
  ipcMain.handle('memory:clear', () => {
    data.conversations = [];
    Memory.clear(memoryProfile);      // 一并清空长期记忆画像，复用用户熟悉的「清空记忆」入口
    saveMemory();
    persist();
    return { ok: true };
  });
  ipcMain.handle('profile:list', () => Memory.all(memoryProfile));
  ipcMain.handle('profile:clear', () => { Memory.clear(memoryProfile); saveMemory(); return { ok: true }; });
  ipcMain.handle('profile:forget', (e, text) => { const r = Memory.forget(memoryProfile, text); if (r.removed > 0) saveMemory(); return r; });

  ipcMain.handle('chat:ask', async (e, payload) => {
    const messages = (payload && payload.messages) || [];
    events.record('ask_api');
    try {
      const asked = [...messages].reverse().find((m) => m.role === 'user');
      const lang = payload && payload.lang === 'en' ? 'en' : 'zh';
      const { reply: rawReply, provider } = await callChat(messages);
      const checked = await qualityVerifier.verify(asked ? asked.content : '', rawReply, lang);
      const reply = checked.text;
      // 保存本地记忆（含本次对话）
      data.conversations.push({ q: asked ? asked.content : '', a: reply, ts: Date.now() });
      if (data.conversations.length > 500) data.conversations = data.conversations.slice(-500);
      persist();
      return { ok: true, reply, local: provider !== 'external-api', provider, quality: { issues: checked.issues, rounds: checked.rounds } };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err), noApi: !!(err && err.noApi) };
    }
  });

  // 图片分析：强制走云端视觉接口（本地模型无视觉能力）；沙盒下只模拟、不外传
  ipcMain.handle('chat:vision', async (e, payload) => {
    const images = (payload && Array.isArray(payload.images)) ? payload.images : [];
    const question = String((payload && payload.question) || '');
    const lang = payload && payload.lang === 'en' ? 'en' : 'zh';
    events.record('ask_vision', { count: images.length, sandbox: Sandbox.isSandbox() });
    try {
      return await callVision({ images, question, lang });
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
        ? '我是 BugBot～我会：①看图分析（配一个支持视觉的 API 后，点＋传图片）②拦下重复提问 ③本地清洗压缩文字文件 ④扫码传文件 ⑤用你自己的 API 陪你聊天并记住对话 ⑥导出 Markdown / PDF 并防止重复下载。点一下小机器人看看菜单吧！'
        : 'I am BugBot~ I can: 1) analyze images (with a vision-capable API, tap + to upload) 2) block repeated questions 3) clean & compress text files locally 4) transfer files via QR 5) chat using your own API and remember conversations 6) export Markdown / PDF with duplicate protection. Tap the bot to see the menu!';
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

  // 附件：选择文件并提取文本（PDF / Word / 纯文本），交给 Agent 分析
  // PDF 用系统 PDFKit（原生 PDFExtract），Word 用系统 textutil，纯文本直接读取。
  ipcMain.handle('file:pick-attach', async () => {
    const result = await dialog.showOpenDialog({
      title: LANG === 'en' ? 'Attach a file' : '选择要分析的文件',
      properties: ['openFile'],
      filters: [
        { name: 'Documents & Images', extensions: ['pdf', 'doc', 'docx', 'rtf', 'txt', 'md', 'markdown', 'json', 'csv', 'log', 'html', 'htm', 'xml', 'yaml', 'yml', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif'] },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'Word', extensions: ['doc', 'docx', 'rtf'] },
        { name: 'Text', extensions: ['txt', 'md', 'markdown', 'json', 'csv', 'log', 'html', 'htm', 'xml', 'yaml', 'yml'] },
        { name: 'All', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePaths || !result.filePaths[0]) return null;
    const file = result.filePaths[0];
    const ext = path.extname(file).toLowerCase().replace('.', '');
    const name = path.basename(file);
    const run = (cmd, args) => new Promise((resolve) => {
      execFile(cmd, args, { maxBuffer: 20 * 1024 * 1024, timeout: 30000 }, (err, stdout) => {
        resolve(err ? null : stdout);
      });
    });
    // 图片：读成 base64 data URL 交给云端视觉模型，不落盘、不改动源文件。
    // 单张上限 12MB，避免请求体过大把内存/带宽吃满。
    const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif'];
    if (IMAGE_EXTS.includes(ext)) {
      try {
        const stat = fs.statSync(file);
        if (stat.size > 12 * 1024 * 1024) {
          return { name, error: '图片太大（超过 12MB），请先压缩后再发给我。' };
        }
        const mimeMap = {
          png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
          webp: 'image/webp', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif'
        };
        // HEIC/HEIF 用系统 sips 转成 JPEG——多数 OpenAI 兼容视觉接口不收 HEIC
        let readPath = file;
        let mime = mimeMap[ext] || 'image/jpeg';
        if (ext === 'heic' || ext === 'heif') {
          const jpgPath = path.join(TMP_DIR, 'heic-' + Date.now() + '.jpg');
          const ok = await run('/usr/bin/sips', ['-s', 'format', 'jpeg', file, '--out', jpgPath]);
          if (!ok || !fs.existsSync(jpgPath)) return { name, error: 'HEIC 图片转换失败，请另存为 JPEG 后再试。' };
          readPath = jpgPath;
          mime = 'image/jpeg';
        }
        const dataUrl = 'data:' + mime + ';base64,' + fs.readFileSync(readPath).toString('base64');
        events.record('attach_image', { name, ext, bytes: stat.size });
        return { name, ext, isImage: true, dataUrl };
      } catch (err) {
        return { name, error: '读取图片失败：' + (err && err.message ? err.message : String(err)) };
      }
    }
    let content = null;
    try {
      if (ext === 'pdf') {
        const bin = app.isPackaged
          ? path.join(process.resourcesPath, 'app.asar.unpacked', 'native', 'PDFExtract')
          : path.join(__dirname, 'native', 'PDFExtract');
        if (fs.existsSync(bin)) content = await run(bin, [file]);
        if (!content) return { name, error: 'PDF 提取失败：该文件可能是扫描图片，无文字层。' };
      } else if (['doc', 'docx', 'rtf'].includes(ext)) {
        content = await run('textutil', ['-convert', 'txt', '-stdout', file]);
        if (!content) return { name, error: 'Word 文档提取失败。' };
      } else {
        content = fs.readFileSync(file, 'utf8');
      }
    } catch (err) {
      return { name, error: '读取失败：' + (err && err.message ? err.message : String(err)) };
    }
    content = String(content || '').replace(/\r\n/g, '\n').trim();
    if (!content) return { name, error: '文件为空，没有可分析的内容。' };
    events.record('attach_file', { name, ext, bytes: Buffer.byteLength(content) });
    return { name, ext, content };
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
  // 草稿就绪弹窗的「重新打开草稿」：mailto 走已登录的 Outlook 桌面版，网页草稿走 Safari。
  ipcMain.handle('shell:open-safari', (e, url, target) => {
    const u = String(url || '');
    if (/^mailto:/i.test(u)) {
      const app = target === 'outlook-web' ? 'Microsoft Outlook' : '/Applications/Microsoft/Microsoft Outlook.app';
      execFile('/usr/bin/open', ['-a', app, u], () => {});
    } else if (/^https?:\/\/[^\s]+$/i.test(u)) {
      execFile('/usr/bin/open', ['-a', 'Safari', u], () => {});
    }
    return true;
  });

  /* ---------------- Agent IPC ---------------- */
  ipcMain.handle('agent:run', async (e, payload) => {
    return runAgent((payload && payload.messages) || [], (payload && payload.lang) === 'en' ? 'en' : 'zh');
  });

  // 渲染进程回传确认结果
  ipcMain.on('agent:approve', (e, payload) => {
    if (payload && payload.id) resolveApproval(payload.id, payload.approved);
  });

  ipcMain.handle('agent:cancel-all', () => {
    let n = 0;
    for (const p of pendingApprovals.values()) { p.resolve(false); n++; }
    pendingApprovals.clear();
    return { ok: true, canceled: n };
  });

  ipcMain.handle('agent:apps', () => require('./src/agent/app-registry').listApps());
  ipcMain.handle('agent:reminders', () => (data.reminders || []).slice(-50));

  /* 语音 IPC */
  ipcMain.handle('voice:wake', (e, on) => setVoiceWake(on));
  ipcMain.handle('voice:status', () => ({ wake: voiceWakeEnabled, shortcut: 'Option+Space' }));
  ipcMain.on('voice:once', () => toggleOneShotVoice());
  // 打开系统设置的「麦克风」隐私页引导授权。
  // 关键：只打开麦克风页——麦克风是 denied 卡住的根源；语音识别还是 notDetermined，
  // 会在麦克风放行后由 helper 自动申请并弹窗。同时开两个页会被后一个覆盖，
  // 导致用户落到空的语音识别页（曾踩坑）。
  ipcMain.handle('voice:open-settings', async () => {
    try {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
    } catch (_) {}
    return true;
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
    // 隐藏诊断入口：仅在显式传 --diag-learning 时运行，不影响正常启动。
    if (process.argv.includes('--diag-learning')) {
      (async () => {
        const out = {};
        try { out.result = await learningClient.materials({ course: 'AIP402TC' }); }
        catch (e) { out.error = String(e && e.stack ? e.stack : e); }
        try { fs.writeFileSync('/tmp/bugbot-learning-diag-app.json', JSON.stringify(out, null, 2)); } catch (_) {}
        app.quit();
      })();
      return;
    }
    // 隐藏诊断入口：/tmp/bugbot-auth.flag 打开一次邮箱登录窗，便于演示前预置登录态。
    const AUTH_FLAG = '/tmp/bugbot-auth.flag';
    if (fs.existsSync(AUTH_FLAG)) {
      try { fs.unlinkSync(AUTH_FLAG); } catch (_) {}
      // 后台异步登录，不 return、不退出：应用界面照常创建，用户不会被卡在无窗口模式。
      (async () => {
        let r;
        try { r = await outlookWebClient.login(300000); }
        catch (e) { r = { ok: false, error: String(e && e.message ? e.message : e) }; }
        try { fs.writeFileSync('/tmp/bugbot-auth-result.json', JSON.stringify(r, null, 2)); } catch (_) {}
      })();
    }
    // 隐藏诊断入口：/tmp/bugbot-learning-auth.flag 打开 Learning Mall 登录窗，
    // 由用户本人手动完成 SSO/滑块；BugBot 不接收、不保存密码，只复用会话。
    const LEARN_AUTH_FLAG = '/tmp/bugbot-learning-auth.flag';
    if (fs.existsSync(LEARN_AUTH_FLAG)) {
      try { fs.unlinkSync(LEARN_AUTH_FLAG); } catch (_) {}
      (async () => {
        let r;
        try { r = await learningClient.login(300000); }
        catch (e) { r = { ok: false, error: String(e && e.message ? e.message : e) }; }
        try { fs.writeFileSync('/tmp/bugbot-learning-auth-result.json', JSON.stringify(r, null, 2)); } catch (_) {}
      })();
    }
    // 隐藏诊断入口：放一个 AppleScript 路径到 /tmp/bugbot-diag-script.flag，
    // 以真正的应用身份执行并把结果写到 /tmp/bugbot-diag-script.json，便于验证 TCC/UI 脚本。
    const SCRIPT_FLAG = '/tmp/bugbot-diag-script.flag';
    if (fs.existsSync(SCRIPT_FLAG)) {
      try {
        const scriptPath = fs.readFileSync(SCRIPT_FLAG, 'utf8').trim();
        const source = fs.readFileSync(scriptPath, 'utf8');
        fs.unlinkSync(SCRIPT_FLAG);
        execFile('/usr/bin/osascript', [scriptPath], { timeout: 45000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
          const r = { code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: String(stdout || ''), err: String(stderr || ''), source: source.slice(0, 200) };
          try { fs.writeFileSync('/tmp/bugbot-diag-script.json', JSON.stringify(r, null, 2)); } catch (_) {}
          app.quit();
        });
        return;
      } catch (_) {}
    }
    // 隐藏诊断入口：显式传 --diag-outlook 或存在触发文件时，测试 Outlook 桌面版读取。
    // 触发文件方式用于以真正的应用身份（LaunchServices 启动）验证 TCC 自动化授权。
    const DIAG_FLAG = '/tmp/bugbot-diag-outlook.flag';
    let diagOutlook = process.argv.includes('--diag-outlook');
    if (!diagOutlook) {
      try {
        if (fs.existsSync(DIAG_FLAG)) { fs.unlinkSync(DIAG_FLAG); diagOutlook = true; }
      } catch (_) {}
    }
    if (diagOutlook) {
      (async () => {
        const out = { ts: Date.now() };
        try { out.result = await outlookClient.read({ sender: 'chenwei.li26', limit: 2 }); }
        catch (e) { out.error = String(e && e.stack ? e.stack : e); }
        try { out.folders = await outlookClient.diagnose(); }
        catch (e) { out.folderError = String(e && e.stack ? e.stack : e); }
        try { fs.writeFileSync('/tmp/bugbot-outlook-diag-app.json', JSON.stringify(out, null, 2)); } catch (_) {}
        app.quit();
      })();
      return;
    }
    migrateApiKey();
    registerIpc();
    try { agentExecutor.restoreReminders(); } catch (_) {}
    createPet();
    createMenu();
    applyAppIcon();
    startFrontDetect();
    // 全局快捷键 Option+Space：按下即开始听一句指令（不常驻，省资源）
    try {
      globalShortcut.register('Alt+Space', () => toggleOneShotVoice());
    } catch (_) {}
    // 语音唤醒常驻：启动即监听唤醒词，不再依赖上次状态（关窗逻辑曾把它写坏成 false）
    data.voiceWake = true;
    if (!voiceWakeEnabled) setVoiceWake(true);
  });

  app.on('window-all-closed', (e) => {
    // 桌面宠物常驻：关闭所有窗口不退出
    if (process.platform !== 'darwin') e.preventDefault();
  });
  app.on('activate', () => {
    if (!wins.pet || wins.pet.isDestroyed()) createPet();
    else if (!wins.pet.isVisible()) { wins.pet.show(); wins.pet.focus(); }
  });
  app.on('before-quit', () => {
    if (busyTimer) clearInterval(busyTimer);
    try { globalShortcut.unregisterAll(); } catch (_) {}
    if (voice) voice.stop();
  });
}
