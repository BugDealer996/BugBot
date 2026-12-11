/* Microsoft Graph 邮件读取：一次性设备码授权，令牌经 safeStorage 加密落盘。
   不保存邮箱密码；只申请 Mail.Read（只读），不申请发送权限；绝不自动发邮件。
   读取到的邮件只用于给用户摘要与起草回复，回复仍走 Outlook 撰写窗口由用户亲手点发送。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const CLIENT_ID = '14d82eec-204b-4c2f-b7e8-296a70dab67e';
const SCOPE = 'Mail.Read User.Read offline_access';
const TOKEN_PATH = path.join(os.homedir(), '.bugbot', 'graph-token.enc');
const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const DEVICE_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/devicecode';
const GRAPH = 'https://graph.microsoft.com/v1.0';

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function messagesUrl(sender, limit) {
  const n = Math.max(1, Math.min(10, parseInt(limit, 10) || 3));
  const who = String(sender || '').trim();
  if (who) {
    // 新版 Outlook 的“我发给某人的邮件”在发件人字段里找不到对方，必须同时搜 to:。
    return GRAPH + '/me/messages?$search=' + encodeURIComponent('"from:' + who + ' OR to:' + who + '"') +
      '&$top=' + n + '&$select=id,subject,from,toRecipients,receivedDateTime,bodyPreview,body';
  }
  return GRAPH + '/me/messages?$top=' + n +
    '&$orderby=receivedDateTime%20desc&$select=id,subject,from,receivedDateTime,bodyPreview,body';
}

function formatMessage(m) {
  const from = (m && m.from && m.from.emailAddress) || {};
  const to = ((m && m.toRecipients) || []).map((r) => {
    const a = (r && r.emailAddress) || {};
    return a.address || a.name || '';
  }).filter(Boolean).join(', ');
  return {
    id: m && m.id || '',
    from: from.address || '',
    fromName: from.name || '',
    to,
    subject: (m && m.subject) || '(no subject)',
    received: (m && m.receivedDateTime) || '',
    body: stripHtml((m && m.body && m.body.content) || (m && m.bodyPreview) || '')
  };
}

function createMailClient(deps = {}) {
  const safeStorage = deps.safeStorage || null;
  const shell = deps.shell || null;
  const fetchFn = deps.fetch || (typeof fetch === 'function' ? fetch : null);
  const tokenPath = deps.tokenPath || TOKEN_PATH;
  const openUrl = deps.openUrl || null;
  const log = typeof deps.log === 'function' ? deps.log : () => {};

  let pending = null;
  let cached = null;

  function readToken() {
    if (cached) return cached;
    try {
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) return null;
      if (!fs.existsSync(tokenPath)) return null;
      const raw = fs.readFileSync(tokenPath);
      const parsed = JSON.parse(safeStorage.decryptString(raw).toString('utf8'));
      if (!parsed || !parsed.refresh_token) return null;
      cached = parsed;
      return parsed;
    } catch (e) { log('token-read-failed ' + (e && e.message ? e.message : '?')); return null; }
  }

  function saveToken(token) {
    cached = token;
    try {
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) return false;
      fs.mkdirSync(path.dirname(tokenPath), { recursive: true, mode: 0o700 });
      fs.writeFileSync(tokenPath, safeStorage.encryptString(JSON.stringify(token)), { mode: 0o600 });
      return true;
    } catch (e) { log('token-save-failed ' + (e && e.message ? e.message : '?')); return false; }
  }

  function status() {
    const t = readToken();
    return { ok: true, loggedIn: !!(t && t.refresh_token) };
  }

  async function postForm(url, params) {
    if (!fetchFn) throw new Error('此环境不支持网络请求');
    const r = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString()
    });
    let data = {};
    try { data = await r.json(); } catch (_) {}
    return { status: r.status, data };
  }

  async function login(opts = {}) {
    if (status().loggedIn) return { ok: true, already: true, text: '邮件读取已授权，可以直接读了。' };
    const wait = Math.max(20, Math.min(180, parseInt(opts.wait, 10) || 120));
    let r;
    try { r = await postForm(DEVICE_URL, { client_id: CLIENT_ID, scope: SCOPE }); }
    catch (e) { return { ok: false, error: '发起授权失败：' + (e && e.message ? e.message : String(e)) }; }
    const d = r.data || {};
    if (!d.user_code || !d.device_code) {
      return { ok: false, error: '发起授权失败：' + String(d.error_description || d.error || r.status) };
    }
    // 绝不把设备码放进 URL 查询参数：微软会判定为可疑链接并弹出钓鱼警告。
    // 用 #fragment 保证 Safari 打开新标签，代码只通过聊天/状态文件告诉用户手动输入。
    const url = d.verification_uri_complete || ((d.verification_uri || 'https://login.microsoft.com/device') + '#bugbot-' + Date.now());
    try {
      fs.mkdirSync(path.join(os.homedir(), '.bugbot'), { recursive: true, mode: 0o700 });
      fs.writeFileSync('/tmp/bugbot-mail-auth.json', JSON.stringify({
        code: d.user_code, url, ts: Date.now(), expiresAt: Date.now() + ((parseInt(d.expires_in, 10) || 900) * 1000)
      }, null, 2), { mode: 0o600 });
    } catch (_) {}
    if (openUrl) { try { await openUrl(url); } catch (_) {} }
    else if (shell && shell.openExternal) { try { await shell.openExternal(url); } catch (_) {} }

    const deadline = Date.now() + wait * 1000;
    let interval = Math.max(3, parseInt(d.interval, 10) || 5);
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, interval * 1000));
      let t;
      try { t = await postForm(TOKEN_URL, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: d.device_code, client_id: CLIENT_ID
      }); } catch (e) { continue; }
      const td = t.data || {};
      if (td.access_token && td.refresh_token) {
        saveToken(td);
        return { ok: true, text: '邮件读取已授权，现在可以直接读邮件了。', code: d.user_code };
      }
      if (td.error === 'slow_down') { interval += 2; continue; }
      if (td.error === 'authorization_pending') continue;
      if (td.error === 'authorization_declined') return { ok: false, error: '你在网页里拒绝了授权，邮件读取未启用。' };
      if (td.error === 'expired_token') return { ok: false, error: '授权码已过期，请重新说「授权读邮件」。' };
      if (td.error) return { ok: false, error: '授权失败：' + String(td.error_description || td.error).slice(0, 160) };
    }
    pending = { userCode: d.user_code, url };
    return {
      ok: false, needUser: true, code: d.user_code, url,
      error: '还没完成授权。请打开 ' + url + '，输入代码 ' + d.user_code + '，然后重新说「授权完成」。'
    };
  }

  async function accessToken() {
    const t = readToken();
    if (!t) return null;
    if (t.expires_at && Date.now() < t.expires_at - 60000 && t.access_token) return t.access_token;
    if (!t.refresh_token) return null;
    let r;
    try {
      r = await postForm(TOKEN_URL, {
        grant_type: 'refresh_token', refresh_token: t.refresh_token,
        client_id: CLIENT_ID, scope: SCOPE
      });
    } catch (e) { return null; }
    const d = r.data || {};
    if (!d.access_token) return null;
    const next = {
      access_token: d.access_token,
      refresh_token: d.refresh_token || t.refresh_token,
      expires_at: Date.now() + ((parseInt(d.expires_in, 10) || 3600) * 1000)
    };
    saveToken(next);
    return next.access_token;
  }

  async function read(args = {}) {
    const token = await accessToken();
    if (!token) {
      return { ok: false, needLogin: true, error: '请先说「授权读邮件」，在网页里登录一次；BugBot 不接收你的密码。' };
    }
    const sender = String(args.sender || args.from || args.query || '').trim();
    const url = messagesUrl(sender, args.limit);
    let r;
    try {
      r = await fetchFn(url, {
        headers: { Authorization: 'Bearer ' + token, ConsistencyLevel: 'eventual' }
      });
    } catch (e) { return { ok: false, error: '读取邮件失败：' + (e && e.message ? e.message : String(e)) }; }
    let data = {};
    try { data = await r.json(); } catch (_) {}
    if (r.status === 401) {
      return { ok: false, needLogin: true, error: '邮件授权已失效，请重新说「授权读邮件」。' };
    }
    if (!r.ok) {
      return { ok: false, error: '读取邮件失败（' + r.status + '）：' + String(data.error && data.error.message || r.status).slice(0, 160) };
    }
    const list = (data.value || []).map(formatMessage);
    if (!list.length) {
      return { ok: true, count: 0, text: sender ? '没找到与 ' + sender + ' 相关的邮件（收件箱和已发送都没找到）。' : '最近没有邮件。' };
    }
    const parts = list.map((m, i) =>
      '【' + (i + 1) + '】' + m.fromName + ' <' + m.from + '>\n收件人：' + (m.to || '') +
      '\n主题：' + m.subject + '\n时间：' + m.received + '\n正文：' + m.body.slice(0, 6000)
    );
    return {
      ok: true, count: list.length, messages: list,
      text: (sender ? '与 ' + sender + ' 相关的邮件（发件人 + 收件人）：\n' : '最近邮件：\n') + parts.join('\n\n---\n\n')
    };
  }

  return { status, login, read, messagesUrl, stripHtml, formatMessage };
}

module.exports = { createMailClient, stripHtml, messagesUrl, formatMessage, CLIENT_ID, SCOPE, TOKEN_PATH };
