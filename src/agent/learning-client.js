/* XJTLU Learning Mall (Moodle) 会话客户端。
   设计原则：
   - 绝不接收/保存/回传账号密码；只在 BugBot 弹出的窗口里让用户手动登录一次。
   - 使用 Electron 独立持久化分区保存登录态（等同浏览器 Cookie），不把凭据写进 bugbot-data.json。
   - 所有页面抓取都在同一分区的隐藏 BrowserWindow 里执行，天然带同源 Cookie。
   - 用户给出的两个示例作业 id 作为保底种子，同时会扫描 /my/ 与各课程页发现更多作业。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const TextExtract = require('./text-extract');

const BASE = 'https://core.xjtlu.edu.cn';
const LOGIN_URL = BASE + '/auth/saml2/login.php?wants=' + encodeURIComponent(BASE + '/my/') +
  '&idp=59e86c8687092bdfa106649b2d5519e5&passive=off';
const PARTITION = 'persist:bugbot-learning-mall';
// 学校 SSO(uim.xjtlu.edu.cn) 会拒绝含 Electron 标识的内嵌浏览器，误判为不支持而白屏/打不开。
// 伪装成正常 Chrome，与 Outlook 网页客户端同款处理。
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DEFAULT_ASSIGNMENT_IDS = ['66249', '52120'];

function assignmentIdFrom(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  let m = s.match(/[?&]id=(\d+)/);
  if (m) return m[1];
  m = s.match(/mod\/assign\/view\.php[^\d]*(\d+)/);
  if (m) return m[1];
  if (/^\d+$/.test(s)) return s;
  return '';
}

function isLoginUrl(url) {
  return /\/login\/(index|logout)\.php|\/auth\/saml2\/login\.php/i.test(String(url || ''));
}

function isNotSubmitted(status) {
  const s = String(status || '').trim();
  if (!s) return false;
  if (/not submitted|未提交|no submission/i.test(s)) return true;
  if (/draft/i.test(s) && /not submitted/i.test(s)) return true;
  return false;
}

function matchKeyword(name, keyword) {
  const n = String(name || '').toLowerCase();
  const keys = String(keyword || '').toLowerCase().split(/[\s,，、/]+/).filter(Boolean);
  if (!keys.length) return true;
  return keys.some((k) => n.includes(k));
}

function formatRemaining(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const m = s.match(/\d+\s*days?\s+\d+\s+hours?\s+remaining|\d+\s*天\s*\d+\s*小时\s*(?:剩余|后截止)/i);
  return m ? m[0] : '';
}

function safeName(name) {
  return String(name || 'file').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 120) || 'file';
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

function expandHome(p) {
  let s = String(p || '').trim();
  if (!s) return path.join(os.homedir(), 'Downloads', 'BugBot Learning Mall');
  if (s === '~') return os.homedir();
  if (s.startsWith('~/')) return path.join(os.homedir(), s.slice(2));
  const map = { 下载: 'Downloads', 桌面: 'Desktop', 文稿: 'Documents', 文档: 'Documents' };
  const first = s.split(/[\\/]/)[0];
  if (map[first]) return path.join(os.homedir(), map[first], s.slice(first.length).replace(/^[\\/]+/, ''));
  return s;
}

/* 在页面上下文里解析作业页。Moodle 各主题 DOM 略有差异，故用多源兜底而非写死单一 class。 */
const EXTRACT_ASSIGNMENT = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const rows = Array.from(document.querySelectorAll('tr')).map((tr) => ({
    label: clean((tr.querySelector('th') || tr.querySelector('td:first-child') || {}).textContent || ''),
    value: clean((tr.querySelector('td:last-child') || tr).textContent || '')
  }));
  const findRow = (re) => rows.find((r) => re.test(r.label)) || null;
  const statusRow = findRow(/submission status|提交状态|提交情况/i);
  const dueRow = findRow(/due date|deadline|截止|到期/i);
  const body = clean(document.body ? document.body.innerText : '');
  const heading = clean((document.querySelector('h1,h2,.page-header-heading') || {}).textContent || '');
  const crumb = clean((document.querySelector('.breadcrumb') || {}).textContent || '');
  const courseMatch = (crumb + ' ' + heading + ' ' + body).match(/[A-Z]{2,6}\\d{3}[A-Z]{0,4}/);
  const remainingMatch = ((dueRow ? dueRow.value : '') + ' ' + body).match(/\\d+\\s*days?\\s+\\d+\\s+hours?\\s+remaining|\\d+\\s*天\\s*\\d+\\s*小时\\s*(?:剩余|后截止)/i);
  const links = Array.from(document.querySelectorAll('a[href]')).map((a) => {
    const href = a.getAttribute('href') || '';
    const text = clean(a.textContent || a.title || '');
    let abs = href;
    try { abs = new URL(href, location.href).href; } catch (e) {}
    return { text: text, href: abs };
  }).filter((x) => /\\.(pptx?|pdf|docx?|zip|rar)$/i.test(x.text + ' ' + x.href) || /pluginfile\\.php/i.test(x.href));
  return {
    url: location.href,
    title: heading,
    course: courseMatch ? courseMatch[0] : '',
    status: statusRow ? statusRow.value : '',
    due: dueRow ? dueRow.value : '',
    remaining: remainingMatch ? remainingMatch[0] : '',
    text: body.slice(0, 12000),
    links: links
  };
})()`;

const EXTRACT_LINKS = `(() => {
  const ids = []; const courses = []; const courseNames = [];
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  Array.from(document.querySelectorAll('a[href]')).forEach((a) => {
    const h = a.getAttribute('href') || '';
    let m = h.match(/mod\\/assign\\/view\\.php\\?id=(\\d+)/);
    if (m) ids.push(m[1]);
    m = h.match(/course\\/view\\.php\\?id=(\\d+)/);
    if (m) {
      courses.push(m[1]);
      courseNames.push({ id: m[1], title: clean(a.textContent || a.title || '') });
    }
  });
  return { ids: Array.from(new Set(ids)), courses: Array.from(new Set(courses)), courseNames: courseNames };
})()`;

/* 课程页 / 资源页：直接拿到可下载附件，以及页面正文（Moodle page 资源没有附件时靠正文总结）。 */
const EXTRACT_MATERIALS = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const heading = clean((document.querySelector('h1,h2,.page-header-heading') || {}).textContent || '');
  const links = Array.from(document.querySelectorAll('a[href]')).map((a) => {
    const href = a.getAttribute('href') || '';
    const text = clean(a.textContent || a.title || '');
    let abs = href;
    try { abs = new URL(href, location.href).href; } catch (e) {}
    return { text: text, href: abs };
  }).filter((x) => /pluginfile\\.php/i.test(x.href) ||
    /\\.(pptx?|ppsx?|pdf|docx?|rtf|txt|md|zip)$/i.test(x.text + ' ' + x.href) ||
    /mod\\/(resource|folder|page|assign)\\/view\\.php/i.test(x.href));
  const crumb = clean((document.querySelector('.breadcrumb') || {}).textContent || '');
  const courseMatch = (crumb + ' ' + heading + ' ' + clean(document.body ? document.body.innerText : '')).match(/[A-Z]{2,6}\d{3}[A-Z]{0,4}/i);
  return {
    url: location.href,
    title: heading,
    course: courseMatch ? courseMatch[0].toUpperCase() : '',
    text: clean(document.body ? document.body.innerText : '').slice(0, 14000),
    links: links
  };
})()`;

function createLearningClient(deps = {}) {
  let fetchWin = null;
  let loginWin = null;

  function diag(stage, info) {
    try {
      fs.appendFileSync(
        '/tmp/bugbot-learning-materials.log',
        new Date().toISOString() + ' ' + stage + ' ' + JSON.stringify(info || {}) + '\n'
      );
    } catch (_) {}
  }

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
    const { BrowserWindow } = electron();
    if (fetchWin && !fetchWin.isDestroyed()) return fetchWin;
    fetchWin = new BrowserWindow({
      show: false,
      width: 1200,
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

  async function loadPage(url, timeout = 25000) {
    const win = ensureFetchWindow();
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
      const timer = setTimeout(() => done(new Error('Learning Mall 页面加载超时：' + url)), timeout);
      let fallbackTried = false;
      let inFallback = false;

      // Chromium 网络栈在某些环境会报 ERR_FAILED(-2)；Node fetch 走系统网络，
      // 失败时把 HTML 塞回同一个隐藏窗口，后续 executeJavaScript 仍能带 Cookie 解析页面。
      const tryNodeFallback = async (originalErr) => {
        if (fallbackTried) return done(originalErr);
        fallbackTried = true;
        inFallback = true;
        diag('load-fallback', { url, error: String(originalErr && originalErr.message ? originalErr.message : originalErr) });
        try {
          const cookie = await cookieHeader();
          const resp = await fetch(url, {
            headers: cookie ? { Cookie: cookie } : {},
            redirect: 'follow'
          });
          const html = await resp.text();
          const finalUrl = resp.url || url;
          if (!html) return done(originalErr);
          await wc.setContent(html, { waitUntil: 'domcontentloaded', baseURL: finalUrl });
          done(null, { url: finalUrl, html });
        } catch (e) {
          done(originalErr || e);
        }
      };

      const onLoad = async () => {
        if (inFallback) return;
        try {
          const finalUrl = wc.getURL();
          const html = await wc.executeJavaScript('document.documentElement.outerHTML', true);
          done(null, { url: finalUrl, html });
        } catch (e) { done(e); }
      };
      const onFail = (_e, code, desc) => tryNodeFallback(new Error('Learning Mall 加载失败 ' + code + ' ' + desc));
      wc.on('did-finish-load', onLoad);
      wc.on('did-fail-load', onFail);
      wc.loadURL(url).catch(tryNodeFallback);
    });
  }

  async function fetchHtml(url, timeout) {
    const page = await loadPage(url, timeout || 25000);
    return { ...page, loggedOut: isLoginUrl(page.url) };
  }

  async function runScript(script) {
    const win = ensureFetchWindow();
    return win.webContents.executeJavaScript(script, true);
  }

  /* Electron 里 Moodle 的 MoodleSession 是 session-only cookie，只存在内存，
     进程退出即丢失；而 SAML 登录不会用「记住我」(MOODLEID1_) 自动恢复会话。
     结果就是每次重开 BugBot 都要重新登录，总结课件永远卡在「未登录」。
     这里在确认已登录后，把学校域名的 session cookie 用 cookies.set 重写成
     带过期时间的持久化 cookie（写进 persist 分区磁盘文件），重启后自动带上，
     在服务端 session 有效期内无需再次登录。绝不涉及密码、不改服务端状态。 */
  const PERSIST_DAYS = 30;
  async function persistSessionCookies() {
    let saved = 0;
    try {
      const s = session();
      const all = await s.cookies.get({});
      const targets = (all || []).filter((c) => /xjtlu\.edu\.cn/i.test(String(c.domain || '')));
      const expirationDate = Math.floor(Date.now() / 1000) + PERSIST_DAYS * 24 * 3600;
      const seen = new Set();
      for (const c of targets) {
        const key = c.domain + '|' + c.name + '|' + c.path;
        if (seen.has(key)) continue;
        seen.add(key);
        // 已是持久化 cookie 且过期时间足够远，不重复写
        if (c.expirationDate && c.expirationDate > Math.floor(Date.now() / 1000) + 3600) continue;
        const host = String(c.domain || '').replace(/^\./, '') || 'core.xjtlu.edu.cn';
        const detail = {
          url: (c.secure ? 'https' : 'http') + '://' + host + (c.path || '/'),
          name: c.name,
          value: c.value,
          expirationDate
        };
        if (c.domain) detail.domain = c.domain;
        if (c.path) detail.path = c.path;
        if (typeof c.secure === 'boolean') detail.secure = c.secure;
        if (typeof c.httpOnly === 'boolean') detail.httpOnly = c.httpOnly;
        if (c.sameSite && c.sameSite !== 'unspecified') detail.sameSite = c.sameSite;
        try { await s.cookies.set(detail); saved++; } catch (_) { /* 个别 cookie 不可重写则跳过 */ }
      }
      if (saved) diag('cookies-persisted', { saved });
    } catch (e) {
      diag('cookies-persist-error', { error: String(e && e.message ? e.message : e) });
    }
    return saved;
  }

  async function status() {
    try {
      const page = await fetchHtml(BASE + '/my/');
      if (!page.loggedOut) await persistSessionCookies();
      return {
        ok: true,
        loggedIn: !page.loggedOut,
        text: page.loggedOut
          ? 'Learning Mall 尚未登录。请说「登录 Learning Mall」，在弹出的窗口里手动登录一次。'
          : 'Learning Mall 已登录，BugBot 可以直接查作业和下载资料。'
      };
    } catch (e) {
      return { ok: false, error: '检查 Learning Mall 登录态失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function login(timeoutMs = 300000) {
    try {
      const probe = await fetchHtml(BASE + '/my/');
      if (!probe.loggedOut) {
        await persistSessionCookies();
        return { ok: true, already: true, text: 'Learning Mall 已登录，无需重复登录。' };
      }
    } catch (_) { /* 继续打开登录窗 */ }

    const { BrowserWindow } = electron();
    session(); // 应用 Chrome UA，否则学校 SSO 识别为 Electron 会白屏打不开
    if (loginWin && !loginWin.isDestroyed()) {
      loginWin.show();
      loginWin.focus();
    } else {
      loginWin = new BrowserWindow({
        width: 1120,
        height: 780,
        title: 'Learning Mall 登录（BugBot 不保存密码）',
        webPreferences: {
          partition: PARTITION,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true
        }
      });
      loginWin.on('closed', () => { loginWin = null; });
      // Chromium 网络栈在这台机器会报 ERR_FAILED(-2)，登录窗同样需要 Node fetch 兜底，
      // 否则窗口创建了却是空白页——这正是用户看到「弹窗打不开」的原因。
      const wc = loginWin.webContents;
      let triedFallback = false;
      const fallback = async () => {
        if (triedFallback || !wc || wc.isDestroyed()) return;
        triedFallback = true;
        diag('login-fallback', { url: LOGIN_URL });
        try {
          const resp = await fetch(LOGIN_URL, { redirect: 'follow' });
          const html = await resp.text();
          if (html && !wc.isDestroyed()) {
            await wc.setContent(html, { waitUntil: 'domcontentloaded', baseURL: resp.url || LOGIN_URL });
          }
        } catch (_) {
          if (!wc.isDestroyed()) {
            const errPage = '<html><body style="font:16px -apple-system;padding:40px">' +
              '<h2>Learning Mall 登录页加载失败</h2><p>请在 Safari 里打开下面地址手动登录一次，然后回到 BugBot 再说「读课程」：</p>' +
              '<p><a href="' + LOGIN_URL + '">' + LOGIN_URL + '</a></p></body></html>';
            try { await wc.setContent(errPage); } catch (_) {}
          }
        }
      };
      wc.on('did-fail-load', fallback);
      loginWin.loadURL(LOGIN_URL).catch(fallback);
    }
    // 确保窗口在用户眼前，不被对话窗遮住
    try { loginWin.show(); loginWin.focus(); loginWin.moveTop(); } catch (_) {}

    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setInterval(async () => {
        if (!loginWin || loginWin.isDestroyed()) {
          clearInterval(timer);
          return resolve({ ok: false, error: '登录窗口已关闭，未完成登录。' });
        }
        let url = '';
        try { url = loginWin.webContents.getURL(); } catch (_) {}
        if (/core\.xjtlu\.edu\.cn/.test(url) && !isLoginUrl(url)) {
          let ok = true;
          try {
            ok = await loginWin.webContents.executeJavaScript(
              '!!document.querySelector(\'a[href*="login/logout.php"]\') || /Log out|退出登录/i.test(document.body.innerText)',
              true
            );
          } catch (_) { ok = true; }
          if (ok) {
            clearInterval(timer);
            // 登录成功后立刻固化会话 cookie，否则应用一重启登录态就没了。
            try { await persistSessionCookies(); } catch (_) {}
            setTimeout(() => {
              if (loginWin && !loginWin.isDestroyed()) loginWin.hide();
            }, 1000);
            return resolve({ ok: true, text: 'Learning Mall 登录成功。登录态保存在 BugBot 本地浏览器会话里，重启应用也会保留；BugBot 没有拿到你的密码。' });
          }
        }
        if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          resolve({ ok: false, error: '等待 Learning Mall 登录超时，请重试。' });
        }
      }, 1000);
    });
  }

  async function cookieHeader() {
    try {
      const s = session();
      let cookies = await s.cookies.get({ domain: 'core.xjtlu.edu.cn' });
      if (!cookies.length) cookies = await s.cookies.get({ domain: 'xjtlu.edu.cn' });
      return cookies.map((c) => c.name + '=' + c.value).join('; ');
    } catch (_) { return ''; }
  }

  async function queryAssignment(id) {
    const url = BASE + '/mod/assign/view.php?id=' + id;
    const page = await fetchHtml(url);
    if (page.loggedOut) {
      return { ok: false, needLogin: true, error: 'Learning Mall 登录态已失效，请先说「登录 Learning Mall」。' };
    }
    const parsed = await runScript(EXTRACT_ASSIGNMENT);
    return {
      ok: true,
      id,
      url: page.url,
      title: parsed.title || ('作业 ' + id),
      course: parsed.course || '',
      status: parsed.status || '',
      due: parsed.due || '',
      remaining: formatRemaining(parsed.remaining),
      submitted: !isNotSubmitted(parsed.status),
      links: parsed.links || []
    };
  }

  async function discover(args = {}) {
    const ids = new Set(DEFAULT_ASSIGNMENT_IDS);
    const explicit = [].concat(args.id || [], args.ids || [], args.url || [], args.urls || []);
    explicit.forEach((raw) => {
      const id = assignmentIdFrom(raw);
      if (id) ids.add(id);
    });

    const needScan = !!(args.scanAll || args.course) || explicit.length === 0;
    if (needScan) {
      const home = await fetchHtml(BASE + '/my/');
      if (home.loggedOut) return { needLogin: true };
      const found = await runScript(EXTRACT_LINKS);
      (found.ids || []).forEach((id) => ids.add(String(id)));
      const courses = (found.courses || []).slice(0, 20);
      for (const cid of courses) {
        if (ids.size >= 60) break;
        try {
          const cp = await fetchHtml(BASE + '/course/view.php?id=' + cid);
          if (cp.loggedOut) continue;
          const cLinks = await runScript(EXTRACT_LINKS);
          (cLinks.ids || []).forEach((id) => ids.add(String(id)));
        } catch (_) { /* 单门课程失败不影响其它课程 */ }
      }
    }
    return { ids: Array.from(ids).slice(0, 60) };
  }

  async function assignments(args = {}) {
    try {
      const found = await discover({ ...args, scanAll: true });
      if (found.needLogin) {
        return { ok: false, needLogin: true, error: '请先说「登录 Learning Mall」，在弹出的窗口里手动登录一次。' };
      }
      const items = [];
      for (const id of found.ids) {
        try {
          const a = await queryAssignment(id);
          if (!a.ok || a.submitted) continue;
          if (args.course && !matchKeyword(a.course + ' ' + a.title, args.course)) continue;
          items.push(a);
        } catch (_) { /* 单个作业失败不影响整体 */ }
      }
      const lines = items.map((a) => {
        const head = (a.course ? a.course + ' · ' : '') + a.title;
        const tail = (a.due ? ' · 截止：' + a.due : '') + (a.remaining ? ' · ' + a.remaining : '');
        return '- ' + head + '：未提交' + tail + '（id ' + a.id + '）';
      });
      return {
        ok: true,
        count: items.length,
        assignments: items.map((a) => ({
          id: a.id, course: a.course, title: a.title, status: a.status,
          due: a.due, remaining: a.remaining, url: a.url
        })),
        text: items.length
          ? '以下作业还没提交：\n' + lines.join('\n')
          : '没有发现未提交的作业。'
      };
    } catch (e) {
      return { ok: false, error: '查询作业失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function download(args = {}) {
    try {
      const found = await discover(args);
      if (found.needLogin) {
        return { ok: false, needLogin: true, error: '请先说「登录 Learning Mall」，在弹出的窗口里手动登录一次。' };
      }
      const keyword = String(args.keyword || '').trim();
      const extList = Array.isArray(args.extensions) && args.extensions.length
        ? args.extensions.map((e) => String(e).toLowerCase())
        : ['.ppt', '.pptx', '.pdf', '.doc', '.docx', '.zip', '.rar'];
      const matches = [];
      for (const id of found.ids) {
        try {
          const a = await queryAssignment(id);
          if (!a.ok) continue;
          if (args.course && !matchKeyword(a.course + ' ' + a.title, args.course)) continue;
          for (const link of (a.links || [])) {
            const raw = decodeURIComponent(String(link.text || link.href.split('/').pop() || '').split('?')[0]);
            const name = safeName(raw);
            const low = (name + ' ' + link.text).toLowerCase();
            if (!extList.some((e) => low.endsWith(e) || low.includes(e))) continue;
            if (keyword && !matchKeyword(name + ' ' + link.text + ' ' + a.title, keyword)) continue;
            matches.push({ href: link.href, name, assignment: a.title, course: a.course });
          }
        } catch (_) { /* 单个作业失败不影响其它作业 */ }
      }
      if (!matches.length) {
        return { ok: false, error: '没有找到匹配的讲义附件。可以换个关键词（如 Lecture / 课件），或给出具体作业链接。' };
      }
      const dest = expandHome(args.destination || '~/Downloads/BugBot Learning Mall');
      fs.mkdirSync(dest, { recursive: true });
      const cookie = await cookieHeader();
      const saved = [];
      for (const m of matches.slice(0, 20)) {
        try {
          const resp = await fetch(m.href, {
            headers: cookie ? { Cookie: cookie } : {},
            redirect: 'follow'
          });
          if (!resp.ok) continue;
          const buf = Buffer.from(await resp.arrayBuffer());
          const cd = String(resp.headers.get('content-disposition') || '');
          const cdName = cd.match(/filename\*=UTF-8''([^;]+)/i) || cd.match(/filename="?([^";]+)"?/i);
          let filename = m.name;
          if (cdName) {
            try { filename = safeName(decodeURIComponent(cdName[1])); } catch (_) { filename = safeName(cdName[1]); }
          }
          const target = uniquePath(path.join(dest, filename));
          fs.writeFileSync(target, buf);
          saved.push({ name: path.basename(target), path: target, bytes: buf.length, assignment: m.assignment });
        } catch (_) { /* 单个附件失败不影响其它附件 */ }
      }
      if (!saved.length) return { ok: false, error: '找到了附件，但下载失败。请确认 Learning Mall 仍处于登录状态。' };
      return {
        ok: true,
        count: saved.length,
        files: saved,
        destination: dest,
        text: '已从 Learning Mall 下载 ' + saved.length + ' 个文件：\n' +
          saved.map((f) => '- ' + f.name + '（' + Math.max(1, Math.round(f.bytes / 1024)) + ' KB）→ ' + f.path).join('\n')
      };
    } catch (e) {
      return { ok: false, error: '下载讲义失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  /* 读取课程材料并提取文字，交给 Agent 直接总结。不要求用户先下载或转发链接。 */
  async function discoverCourses(args = {}) {
    const home = await fetchHtml(BASE + '/my/', 18000);
    if (home.loggedOut) return { needLogin: true };
    const found = await runScript(EXTRACT_LINKS);
    // deep=全量模式（用户要「总结全年/全部内容」时）：大幅放开上限，不怕时间长。
    const deep = args.deep === true || String(args.deep) === 'true';
    const capAssign = deep ? 200 : 20;
    const capProbe = deep ? 120 : 12;
    const capCourses = deep ? 100 : 6;

    // /my/ 首页未必列出课程链接；用作业页里的课程链接/面包屑兜底发现课程。
    const ids = new Set(DEFAULT_ASSIGNMENT_IDS);
    (found.ids || []).forEach((id) => ids.add(String(id)));
    const allIds = Array.from(ids).slice(0, capAssign);
    const seen = new Map();
    const addCourse = (c) => {
      const id = String(c && c.id || '').trim();
      const title = String(c && c.title || '').trim();
      if (!id && !title) return;
      const key = id || title;
      if (!seen.has(key)) seen.set(key, { id, title });
    };
    (found.courseNames || []).forEach(addCourse);
    (found.courses || []).forEach((id) => addCourse({ id, title: '' }));
    for (const id of allIds.slice(0, capProbe)) {
      try {
        const page = await fetchHtml(BASE + '/mod/assign/view.php?id=' + id, 15000);
        if (page.loggedOut) continue;
        const parsed = await runScript(EXTRACT_LINKS);
        (parsed.courseNames || []).forEach(addCourse);
        (parsed.courses || []).forEach((cid) => addCourse({ id: cid, title: '' }));
      } catch (_) { /* 单个作业页失败不影响其它 */ }
    }

    let names = Array.from(seen.values());
    if (args.course) {
      names = names.filter((c) => matchKeyword(String(c.title || '') + ' ' + String(c.id), args.course));
    }
    return { courses: names.slice(0, capCourses), ids: allIds };
  }

  async function materials(args = {}) {
    try {
      // deep=全量深度模式：用户要「总结全年/全部内容、内容要完整、不怕时间长」时开启。
      const deep = args.deep === true || String(args.deep) === 'true';
      const capAssignments = deep ? 200 : 10;
      const capEntryPages = deep ? 200 : 14;
      const capResourcePages = deep ? 200 : 24;
      const capTextPerDoc = deep ? 20000 : 3500;
      const capExtractChars = deep ? 40000 : 6000;
      const capTotal = deep ? 200000 : 30000;
      const keyword = String(args.keyword || '').trim();
      const explicitIds = [].concat(
        args.id || [], args.ids || [],
        [].concat(args.url || []).map(assignmentIdFrom),
        [].concat(args.urls || []).map(assignmentIdFrom)
      ).map((x) => String(x).trim()).filter((x) => /^\d+$/.test(x));
      const directUrls = [].concat(args.url || [], args.urls || [])
        .filter((u) => /^https:\/\/core\.xjtlu\.edu\.cn\//i.test(String(u)));

      let courses = [];
      let assignmentIds = [];
      const directPages = [];
      if (explicitIds.length || directUrls.length) {
        assignmentIds = explicitIds;
        for (const u of directUrls) {
          const page = await fetchHtml(u, 18000);
          if (page.loggedOut) return { ok: false, needLogin: true, error: '请先说「登录 Learning Mall」。' };
          const parsed = await runScript(EXTRACT_MATERIALS);
          directPages.push({ url: u, title: parsed.title || '指定页面', parsed });
        }
      } else {
        const found = await discoverCourses(args);
        if (found.needLogin) {
          diag('materials-need-login', { course: args.course });
          return { ok: false, needLogin: true, error: '请先说「登录 Learning Mall」，在弹出的窗口里手动登录一次。' };
        }
        courses = found.courses;
        assignmentIds = found.ids;
        if (!courses.length && !assignmentIds.length) {
          diag('materials-no-entry', { course: args.course });
          return { ok: false, error: '没有找到匹配「' + args.course + '」的课程或作业，请确认课程代码或直接给出作业链接。' };
        }
      }

      const entryPages = [];
      const seenEntry = new Set();
      for (const id of assignmentIds.slice(0, capAssignments)) {
        const url = BASE + '/mod/assign/view.php?id=' + id;
        if (seenEntry.has(url)) continue;
        seenEntry.add(url);
        entryPages.push({ url, title: '', kind: 'assign' });
      }
      for (const c of courses) {
        if (!c.id) continue;
        const url = BASE + '/course/view.php?id=' + c.id;
        if (seenEntry.has(url)) continue;
        seenEntry.add(url);
        entryPages.push({ url, title: c.title, kind: 'course' });
      }

      const attachments = [];
      const resourcePages = [];
      const pageTexts = [];
      const seenAttach = new Set();
      const seenResource = new Set();
      const isFileLink = (x) => /pluginfile\.php/i.test(x.href) || /\.(pptx?|ppsx?|pdf|docx?|rtf|txt|md)$/i.test(x.text + ' ' + x.href);

      for (const dp of directPages) {
        if (dp.parsed.text && (!keyword || matchKeyword(dp.title + ' ' + dp.parsed.text.slice(0, 3000), keyword))) {
          pageTexts.push({ title: dp.title, href: dp.parsed.url, text: dp.parsed.text.slice(0, capTextPerDoc) });
        }
        for (const link of (dp.parsed.links || [])) {
          if (isFileLink(link) && !seenAttach.has(link.href)) {
            seenAttach.add(link.href);
            attachments.push({ href: link.href, text: link.text, pageTitle: dp.title });
          }
        }
      }

      for (const p of entryPages.slice(0, capEntryPages)) {
        let parsed;
        try {
          const page = await fetchHtml(p.url, 18000);
          if (page.loggedOut) return { ok: false, needLogin: true, error: 'Learning Mall 登录态已失效，请先说「登录 Learning Mall」。' };
          parsed = await runScript(EXTRACT_MATERIALS);
        } catch (_) { continue; }
        const title = p.title || parsed.title || '';
        if (parsed.text && (!keyword || matchKeyword(title + ' ' + parsed.text.slice(0, 3000), keyword))) {
          pageTexts.push({ title: title || '课程页面', href: parsed.url, text: parsed.text.slice(0, capTextPerDoc) });
        }
        for (const link of (parsed.links || [])) {
          if (/mod\/(resource|folder|page|assign)\/view\.php/i.test(link.href)) {
            if (!seenResource.has(link.href) && resourcePages.length < capResourcePages) {
              seenResource.add(link.href);
              resourcePages.push({ href: link.href, title: link.text || title });
            }
          } else if (isFileLink(link)) {
            if (!seenAttach.has(link.href)) {
              seenAttach.add(link.href);
              attachments.push({ href: link.href, text: link.text, pageTitle: title });
            }
          }
        }
      }

      for (const rp of resourcePages) {
        let parsed;
        try {
          const page = await fetchHtml(rp.href, 15000);
          if (page.loggedOut) continue;
          parsed = await runScript(EXTRACT_MATERIALS);
        } catch (_) { continue; }
        const title = rp.title || parsed.title || '课程资源';
        if (parsed.text && (!keyword || matchKeyword(title + ' ' + parsed.text.slice(0, 3000), keyword))) {
          pageTexts.push({ title, href: parsed.url, text: parsed.text.slice(0, capTextPerDoc) });
        }
        for (const link of (parsed.links || [])) {
          if (isFileLink(link) && !seenAttach.has(link.href)) {
            seenAttach.add(link.href);
            attachments.push({ href: link.href, text: link.text, pageTitle: title });
          }
        }
      }

      // 关键词命中的材料优先读取，避免把 token 花在无关附件上
      if (keyword) {
        const k = keyword.toLowerCase();
        attachments.sort((a, b) => {
          const score = (x) => (String(x.text || '').toLowerCase().includes(k) ? 1 : 0) + (String(x.pageTitle || '').toLowerCase().includes(k) ? 1 : 0);
          return score(b) - score(a);
        });
      }

      const dest = path.join(os.homedir(), '.bugbot', 'learning-cache');
      fs.mkdirSync(dest, { recursive: true });
      const cookie = await cookieHeader();
      const docs = [];
      const fileCap = deep ? 200 : 12;
      const maxFiles = Number(args.maxFiles) > 0 ? Math.min(Number(args.maxFiles), fileCap) : (deep ? 200 : 8);
      for (const a of attachments) {
        if (docs.length >= maxFiles) break;
        let raw = String(a.text || a.href.split('/').pop() || 'material').split('?')[0];
        try { raw = decodeURIComponent(raw); } catch (_) {}
        const name = safeName(raw || 'material');
        const searchable = name + ' ' + a.text + ' ' + a.pageTitle;
        if (keyword && !matchKeyword(searchable, keyword)) continue;
        if (!/\.(pptx?|ppsx?|pdf|docx?|rtf|txt|md)$/i.test(name)) continue;
        try {
          const resp = await fetch(a.href, { headers: cookie ? { Cookie: cookie } : {}, redirect: 'follow' });
          if (!resp.ok) continue;
          const buf = Buffer.from(await resp.arrayBuffer());
          if (!buf.length || buf.length > 18 * 1024 * 1024) continue;
          const target = uniquePath(path.join(dest, name));
          fs.writeFileSync(target, buf);
          const extracted = await TextExtract.extractText(target, { maxChars: capExtractChars });
          if (!extracted.ok) continue;
          docs.push({ name, path: target, chars: extracted.chars, content: extracted.content, page: a.pageTitle });
        } catch (_) { /* 单个附件失败不影响其它材料 */ }
      }

      const sections = [];
      for (const p of pageTexts.slice(0, deep ? 200 : 8)) {
        sections.push('【课程页面：' + p.title + '】\n' + p.text);
      }
      for (const d of docs) {
        sections.push('【课件：' + d.name + '】\n' + d.content);
      }
      if (!sections.length) {
        diag('materials-no-text', {
          course: args.course, keyword, courses: courses.length,
          assignments: assignmentIds.length, pages: pageTexts.length,
          attachments: attachments.length, docs: docs.length
        });
        return {
          ok: false,
          error: '找到了课程页面，但没有提取到可总结的文字。可以换个关键词（如 Lecture / PPT），或打开具体作业页再试。'
        };
      }
      const total = capTotal;
      const joined = sections.join('\n\n');
      const body = joined.length > total ? joined.slice(0, total) : joined;
      // 完整原文始终落盘：用户要「内容百分百完整」，即使回灌给模型时被截断，
      // 全文也还在本地文件里，可用支持长上下文的 API 读取，绝不丢失。
      let fullTextPath = null;
      try {
        const stamp = Date.now();
        fullTextPath = path.join(dest, 'LearningMall-全文-' + stamp + '.txt');
        fs.writeFileSync(fullTextPath, joined, 'utf8');
      } catch (_) { fullTextPath = null; }
      const files = docs.map((d) => ({ name: d.name, path: d.path, chars: d.chars }));
      return {
        ok: true,
        count: files.length,
        pages: pageTexts.length,
        files,
        destination: dest,
        chars: body.length,
        fullChars: joined.length,
        fullTextPath,
        truncated: joined.length > total,
        text: '已从 Learning Mall 读取 ' + files.length + ' 份课件和 ' + pageTexts.length + ' 个课程页面的文字内容（全文 ' + joined.length + ' 字' + (fullTextPath ? '，已保存到 ' + fullTextPath : '') + '）：\n\n' + body
      };
    } catch (e) {
      diag('materials-exception', { course: args.course, error: String(e && e.message ? e.message : e) });
      return { ok: false, error: '读取课程材料失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  return { status, login, queryAssignment, assignments, download, discover, materials };
}

module.exports = {
  createLearningClient,
  assignmentIdFrom,
  isLoginUrl,
  isNotSubmitted,
  matchKeyword,
  formatRemaining,
  safeName,
  expandHome,
  BASE,
  LOGIN_URL,
  PARTITION,
  DEFAULT_ASSIGNMENT_IDS,
  EXTRACT_ASSIGNMENT,
  EXTRACT_LINKS,
  EXTRACT_MATERIALS
};
