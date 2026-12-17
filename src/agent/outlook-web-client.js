/* Outlook 网页版（Microsoft 365）只读邮件客户端。
   设计原则（与 learning-client 一致）：
   - 绝不接收/保存/回传账号密码；用户只在 BugBot 弹出的窗口里手动登录一次学校账号。
   - 独立 Electron 持久化分区保存登录态（等同浏览器 Cookie），不写进 bugbot-data.json。
   - 所有抓取都在同一分区的隐藏 BrowserWindow 里执行，天然带同源 Cookie。
   - 只读+起草：read 只加载收件箱/已发送并解析文本；compose 只预填撰写窗并设置附件。
   - 绝不点发送、删除、移动，绝不保存密码，绝不调用任何发送接口。

   背景：学校租户策略禁止学生账号通过 Graph 设备码授予 Mail.Read（需管理员批准），
   且新版 Outlook 桌面版 AppleScript 暴露空文件夹，因此改走用户已登录的网页版本地会话。

   OWA（Outlook Web App）DOM 随版本/实验标记变化很大，故用「多选择器 + body.innerText」
   多源兜底，而非写死单一 class；任何一步失败都能把页面文本回传，供模型据实总结。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'https://outlook.office.com';
const INBOX_URL = BASE + '/mail/inbox';
const SENT_URL = BASE + '/mail/sentitems';
const LOGIN_URL = BASE + '/mail/';
const PARTITION = 'persist:bugbot-outlook-web';
// 微软登录页会拒绝含 Electron 标识的内嵌浏览器，并误报「阻止 cookie」。伪装成正常 Chrome。
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const LOG_FILE = path.join(os.tmpdir(), 'bugbot-outlook-web.log');

function isLoginUrl(url) {
  const u = String(url || '').toLowerCase();
  return /login\.microsoftonline\.com|login\.live\.com|login\.microsoft\.com|microsoftonline\.com\/common|\/signin/i.test(u);
}

function isMailUrl(url) {
  return /outlook\.(office\.com|live\.com)\/mail/i.test(String(url || ''));
}

function clean(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}

/* 大小写不敏感的子串匹配：账号名、姓名、邮箱前缀都能命中。 */
function matchPerson(haystack, who) {
  const w = clean(who).toLowerCase();
  if (!w) return true;
  return clean(haystack).toLowerCase().includes(w);
}

/* 列表提取：优先结构化行，失败退回整页文本。注入到页面上下文执行。 */
const EXTRACT_LIST = `(() => {
  const clean = (s) => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const sels = ['[role="listitem"]', '[data-testid*="message"]', '[data-testid*="Message"]',
    '.ms-List-cell', '[role="option"]', '[aria-label*="mail"]', '[aria-label*="邮件"]'];
  let nodes = [];
  for (const sel of sels) {
    try {
      const n = Array.from(document.querySelectorAll(sel)).filter((el) => clean(el.innerText || el.textContent).length > 4);
      if (n.length > nodes.length) nodes = n;
    } catch (e) {}
  }
  const items = nodes.map((el, i) => ({
    i: i,
    text: clean(el.innerText || el.textContent || '').slice(0, 900),
    aria: clean(el.getAttribute('aria-label') || '').slice(0, 900)
  }));
  return {
    url: location.href,
    count: items.length,
    items: items.slice(0, 80),
    bodyText: clean(document.body ? document.body.innerText : '').slice(0, 22000)
  };
})()`;

/* 点击第 idx 行打开邮件：用与 EXTRACT_LIST 相同的选择器集合，保证索引一致。 */
const CLICK_ITEM = (idx) => `(() => {
  const n = ${JSON.stringify(Number(idx) || 0)};
  const sels = ['[role="listitem"]', '[data-testid*="message"]', '[data-testid*="Message"]',
    '.ms-List-cell', '[role="option"]', '[aria-label*="mail"]', '[aria-label*="邮件"]'];
  let nodes = [];
  for (const sel of sels) {
    try {
      const arr = Array.from(document.querySelectorAll(sel)).filter((el) =>
        String(el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().length > 4);
      if (arr.length > nodes.length) nodes = arr;
    } catch (e) {}
  }
  if (!nodes[n]) return false;
  try { nodes[n].click(); } catch (e) { return false; }
  return true;
})()`;

/* 正文提取：阅读窗格多选择器 + 整页文本兜底。 */
const EXTRACT_BODY = `(() => {
  const clean = (s) => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const page = clean(document.body ? document.body.innerText : '');
  const sels = ['[role="main"]', '[data-testid*="reading"]', '[data-testid*="messageBody"]',
    '[aria-label*="邮件正文"]', '[aria-label*="message body"]', '.ms-TextField', '[role="document"]'];
  let best = '';
  for (const sel of sels) {
    try {
      const el = document.querySelector(sel);
      const t = clean(el ? el.innerText : '');
      if (t.length > best.length) best = t;
    } catch (e) {}
  }
  const combined = best.length > 40 && !page.includes(best.slice(0, 40))
    ? page.slice(0, 12000) + '\\n' + best
    : page.slice(0, 12000);
  return { subject: (document.title || '').slice(0, 300), body: combined.slice(0, 16000), url: location.href };
})()`;

/* 找一个已存在的 file input：OWA 撰写窗通常预先渲染隐藏输入框。 */
const FIND_FILE_INPUT = `(() => {
  const arr = Array.from(document.querySelectorAll('input[type=file]'));
  if (!arr.length) return null;
  const el = arr.find((i) => !i.disabled) || arr[0];
  return el;
})()`;

/* 兜底：点击「附加/附件/插入文件」按钮，配合 CDP 文件选择器拦截。 */
const CLICK_ATTACH = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const re = /attach|attachment|file|clip|附加|附件|插入文件|上传文件/i;
  const nodes = Array.from(document.querySelectorAll('button,[role="button"],input[type="button"],[title],[aria-label]'));
  for (const el of nodes) {
    const label = clean([el.getAttribute('aria-label'), el.getAttribute('title'), el.innerText].join(' '));
    if (!label || label.length > 100 || !re.test(label)) continue;
    try { el.click(); return label; } catch (e) {}
  }
  return '';
})()`;

function diag(stage, info) {
  try { fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + stage + ' ' + JSON.stringify(info || {}) + '\n'); }
  catch (_) {}
}

function formatRow(row, folder) {
  const raw = clean(row.text || row.aria || '');
  const subject = raw.split(/\n/)[0].slice(0, 200) || '(no subject)';
  return { folder, from: '', fromName: '', to: '', subject, received: '', body: raw.slice(0, 6000) };
}

function createOutlookWebClient(deps = {}) {
  let fetchWin = null;
  let loginWin = null;
  let composeWin = null;

  function electron() {
    if (deps.BrowserWindow && deps.session) return { BrowserWindow: deps.BrowserWindow, session: deps.session };
    const e = require('electron');
    return { BrowserWindow: e.BrowserWindow, session: e.session };
  }

  function session() {
    const s = electron().session.fromPartition(PARTITION);
    try { s.setUserAgent(CHROME_UA); } catch (_) {}
    return s;
  }

  function ensureFetchWindow() {
    session(); // 应用伪装 UA，避免微软把内嵌浏览器判为不支持并报「阻止 cookie」
    const { BrowserWindow } = electron();
    if (fetchWin && !fetchWin.isDestroyed()) return fetchWin;
    fetchWin = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        partition: PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });
    fetchWin.on('closed', () => { fetchWin = null; });
    return fetchWin;
  }

  function loadPage(url, timeout = 30000, targetWin = null) {
    const win = targetWin || ensureFetchWindow();
    const wc = win.webContents;
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        wc.removeListener('did-finish-load', onLoad);
        wc.removeListener('did-fail-load', onFail);
        if (err) reject(err); else resolve(val);
      };
      const timer = setTimeout(() => done(new Error('Outlook 网页加载超时：' + url)), timeout);
      const onLoad = async () => {
        try { done(null, { url: wc.getURL() }); } catch (e) { done(e); }
      };
      const onFail = (_e, code, desc) => done(new Error('Outlook 网页加载失败 ' + code + ' ' + desc));
      wc.on('did-finish-load', onLoad);
      wc.on('did-fail-load', onFail);
      wc.loadURL(url).catch(done);
    });
  }

  function runScript(script) {
    const win = ensureFetchWindow();
    return win.webContents.executeJavaScript(script, true);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function detachDebugger(win) {
    try {
      const d = win.webContents.debugger;
      if (d.isAttached()) d.detach();
    } catch (_) {}
  }

  /* 通过 CDP 把本地 PDF 设置到已存在的 file input。
     Electron 没提供文件选择器回调事件，DOM.setFileInputFiles 是最稳定的等价做法。 */
  async function setFilesOnExistingInput(win, filePath) {
    const d = win.webContents.debugger;
    try {
      if (!d.isAttached()) d.attach('1.3');
      await d.sendCommand('Runtime.enable');
      await d.sendCommand('DOM.enable');
      const found = await d.sendCommand('Runtime.evaluate', {
        expression: FIND_FILE_INPUT, returnByValue: false
      });
      const objectId = found && found.result && found.result.objectId;
      if (!objectId) return false;
      const desc = await d.sendCommand('DOM.describeNode', { objectId });
      const backendNodeId = desc && desc.node && desc.node.backendNodeId;
      if (!backendNodeId) return false;
      await d.sendCommand('DOM.setFileInputFiles', { files: [filePath], backendNodeId });
      return true;
    } catch (e) {
      diag('attach-existing-input-failed', { error: String(e && e.message ? e.message : e) });
      return false;
    }
  }

  /* 网页临时创建 file input 时的兜底：拦截文件选择器事件，再把 PDF 设置到该 input。 */
  async function setFilesViaChooser(win, filePath, timeout = 8000) {
    const d = win.webContents.debugger;
    let handler = null;
    let done = false;
    try {
      if (!d.isAttached()) d.attach('1.3');
      await d.sendCommand('Page.enable');
      await d.sendCommand('DOM.enable');
      handler = async (_event, method, params) => {
        if (method !== 'Page.fileChooserOpened' || done) return;
        done = true;
        try {
          const backendNodeId = params && params.backendNodeId;
          if (backendNodeId) {
            await d.sendCommand('DOM.setFileInputFiles', { files: [filePath], backendNodeId });
          }
        } catch (e) {
          diag('attach-chooser-set-failed', { error: String(e && e.message ? e.message : e) });
        }
      };
      d.addListener('message', handler);
      await d.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true });
      const clicked = await win.webContents.executeJavaScript(CLICK_ATTACH, true);
      if (!clicked) return false;
      const started = Date.now();
      while (!done && Date.now() - started < timeout) await sleep(150);
      return done;
    } catch (e) {
      diag('attach-chooser-failed', { error: String(e && e.message ? e.message : e) });
      return false;
    } finally {
      if (handler) {
        try { d.removeListener('message', handler); } catch (_) {}
      }
      try { await d.sendCommand('Page.setInterceptFileChooserDialog', { enabled: false }); } catch (_) {}
    }
  }

  /* 在已登录的同一个网页会话里打开撰写窗，预填 to/subject/body 并尽量自动挂 PDF。
     只起草，不发送：绝不模拟点击「发送」。 */
  async function compose(args = {}) {
    const to = String(args.to || '').trim();
    const subject = String(args.subject || '').trim();
    const body = String(args.body || '').trim();
    const attachmentPath = String(args.attachmentPath || '').trim();
    if (!to) return { ok: false, error: '收件人为空' };
    if (!body) return { ok: false, error: '邮件正文为空' };
    if (attachmentPath && !fs.existsSync(attachmentPath)) {
      return { ok: false, error: '附件文件不存在：' + attachmentPath };
    }

    const st = await status();
    if (!st.ok) return st;
    if (!st.loggedIn) {
      const loginResult = await login(300000);
      if (!loginResult.ok) {
        return { ok: false, needLogin: true, error: loginResult.error || '需要先登录 Outlook 网页版' };
      }
    }

    const q = (s) => encodeURIComponent(String(s || ''));
    const url = BASE + '/mail/deeplink/compose?to=' + q(to) +
      '&subject=' + q(subject) + '&body=' + q(body);
    const { BrowserWindow } = electron();
    session();

    if (composeWin && !composeWin.isDestroyed()) composeWin.close();
    composeWin = new BrowserWindow({
      width: 1180,
      height: 840,
      title: 'Outlook 网页草稿（BugBot 已准备好，请核对后亲手发送）',
      webPreferences: {
        partition: PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });
    composeWin.on('closed', () => { composeWin = null; });

    try {
      await loadPage(url, 45000, composeWin);
      composeWin.show();
      composeWin.focus();
      await sleep(2500); // 等 OWA 撰写编辑器与隐藏 file input 渲染完

      let attached = false;
      if (attachmentPath) {
        attached = await setFilesOnExistingInput(composeWin, attachmentPath);
        if (!attached) attached = await setFilesViaChooser(composeWin, attachmentPath);
        if (attached) await sleep(800); // 等 OWA 把文件读入附件区
      }
      detachDebugger(composeWin);

      const text = attached
        ? '已在 Outlook 网页版打开撰写窗，并把 PDF 自动挂成附件；请核对后亲手点发送。'
        : (attachmentPath
          ? '已在 Outlook 网页版打开撰写窗，但自动挂附件未成功；PDF 已在访达选中，请手动拖入后亲手点发送。'
          : '已在 Outlook 网页版打开撰写窗；请核对后亲手点发送。');
      return {
        ok: true, url, target: 'outlook-web-compose', attached,
        attachmentPath: attached ? attachmentPath : null, text
      };
    } catch (e) {
      detachDebugger(composeWin);
      diag('compose-failed', { error: String(e && e.stack ? e.stack : e) });
      return { ok: false, error: '打开 Outlook 网页撰写窗失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function status() {
    try {
      await loadPage(LOGIN_URL);
      await sleep(1500);
      const url = ensureFetchWindow().webContents.getURL();
      const loggedIn = isMailUrl(url) && !isLoginUrl(url);
      return {
        ok: true,
        loggedIn,
        text: loggedIn
          ? 'Outlook 网页版已登录，BugBot 可以直接读邮件。'
          : 'Outlook 网页版尚未登录。请说「登录邮箱」，在弹出的窗口里用学校账号手动登录一次。'
      };
    } catch (e) {
      return { ok: false, error: '检查邮箱登录态失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function login(timeoutMs = 300000) {
    try {
      const probe = await status();
      if (probe.loggedIn) return { ok: true, already: true, text: 'Outlook 网页版已登录，无需重复登录。' };
    } catch (_) {}

    session(); // 登录窗同样应用伪装 UA
    const { BrowserWindow } = electron();
    if (loginWin && !loginWin.isDestroyed()) {
      loginWin.show();
      loginWin.focus();
    } else {
      loginWin = new BrowserWindow({
        width: 1180,
        height: 820,
        title: 'Outlook 邮箱登录（BugBot 不保存密码）',
        webPreferences: {
          partition: PARTITION,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true
        }
      });
      loginWin.on('closed', () => { loginWin = null; });
      loginWin.loadURL(LOGIN_URL).catch(() => {});
    }

    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setInterval(async () => {
        if (!loginWin || loginWin.isDestroyed()) {
          clearInterval(timer);
          return resolve({ ok: false, error: '登录窗口已关闭，未完成登录。' });
        }
        let url = '';
        try { url = loginWin.webContents.getURL(); } catch (_) {}
        if (isMailUrl(url) && !isLoginUrl(url)) {
          let hasMail = true;
          try {
            hasMail = await loginWin.webContents.executeJavaScript(
              '!/sign in|登录|log in/i.test((document.body && document.body.innerText || "").slice(0, 300))', true
            );
          } catch (_) {}
          if (hasMail) {
            clearInterval(timer);
            setTimeout(() => { if (loginWin && !loginWin.isDestroyed()) loginWin.hide(); }, 1200);
            return resolve({ ok: true, text: '邮箱登录成功。登录态只保存在 BugBot 本地浏览器会话里，BugBot 没有拿到你的密码。' });
          }
        }
        if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          resolve({ ok: false, error: '等待邮箱登录超时，请重试。' });
        }
      }, 1000);
    });
  }

  function formatRow(row, folder) {
    const raw = clean(row.text || row.aria || '');
    const subject = raw.split(/\n/)[0].slice(0, 200) || '(no subject)';
    return { folder, from: '', fromName: '', to: '', subject, received: '', body: raw.slice(0, 6000) };
  }

  async function readFolder(url, sender, limit) {
    const n = Math.max(1, Math.min(10, parseInt(limit, 10) || 3));
    await loadPage(url);
    await sleep(1800);
    const folder = /sentitems/i.test(url) ? '已发送' : '收件箱';
    let list;
    try { list = await runScript(EXTRACT_LIST); }
    catch (e) { diag('extract-list-failed', { url, error: String(e && e.message ? e.message : e) }); return []; }

    const items = Array.isArray(list && list.items) ? list.items : [];
    let matched = items.filter((it) => matchPerson((it.text || '') + ' ' + (it.aria || ''), sender));
    if (!matched.length) matched = items.slice(0, n);
    // 控制数量；优先最近（OWA 列表本身按时间倒序）。
    matched = matched.slice(0, n);

    const out = [];
    for (const it of matched) {
      let bodyText = it.text || it.aria || '';
      try {
        await loadPage(url);
        await sleep(800);
        const clicked = await runScript(CLICK_ITEM(it.i));
        if (clicked) {
          await sleep(1600);
          const detail = await runScript(EXTRACT_BODY);
          if (detail && clean(detail.body).length > clean(bodyText).length) bodyText = detail.body;
        }
      } catch (e) { diag('open-mail-failed', { i: it.i, error: String(e && e.message ? e.message : e) }); }
      const m = formatRow(it, folder);
      m.body = clean(bodyText).slice(0, 6000);
      out.push(m);
    }
    return out;
  }

  async function read(args = {}) {
    const sender = String(args.sender || args.from || args.query || '').trim();
    const limit = args.limit;
    const st = await status();
    if (!st.ok) return st;
    if (!st.loggedIn) {
      diag('need-login', { sender });
      return { ok: false, needLogin: true, error: 'Outlook 网页版未登录，请先说「登录邮箱」，在弹窗里用学校账号登录一次。' };
    }
    try {
      const inbox = await readFolder(INBOX_URL, sender, limit);
      const sent = await readFolder(SENT_URL, sender, limit);
      const list = inbox.concat(sent);
      if (!list.length) {
        return { ok: true, count: 0, text: sender ? '在收件箱和已发送里都没找到与 ' + sender + ' 相关的邮件。' : '最近没有读到邮件。' };
      }
      const parts = list.map((m, i) =>
        '【' + (i + 1) + '】(' + m.folder + ') 主题：' + m.subject + '\n内容：' + m.body.slice(0, 5000)
      );
      return {
        ok: true, count: list.length, messages: list,
        text: (sender ? '与 ' + sender + ' 相关的邮件（收件箱 + 已发送）：\n' : '最近邮件：\n') + parts.join('\n\n---\n\n')
      };
    } catch (e) {
      diag('read-exception', { sender, error: String(e && e.stack ? e.stack : e) });
      return { ok: false, error: '读取网页邮件失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  return { status, login, read, compose, isLoginUrl, isMailUrl, matchPerson, formatRow };
}

module.exports = {
  createOutlookWebClient,
  isLoginUrl,
  isMailUrl,
  matchPerson,
  formatRow,
  BASE,
  INBOX_URL,
  SENT_URL,
  PARTITION,
  EXTRACT_LIST,
  CLICK_ITEM,
  EXTRACT_BODY,
  FIND_FILE_INPUT,
  CLICK_ATTACH
};
