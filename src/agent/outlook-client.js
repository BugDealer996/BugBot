/* 直接读取用户已登录的 Microsoft Outlook 桌面版（不额外登录、不存密码）。
   通过 AppleScript 只读邮件；首次使用 macOS 会弹一次
   “BugBot 想要控制 Microsoft Outlook”，用户点允许后即可长期复用。
   被拒绝（-10004 / -1743）时返回 needAutomation，由上层决定是否降级到 Graph。
   搜索范围：收件箱 + 已发送邮件；匹配规则：发件人 / 收件人 / 姓名。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ESCAPE_HELPERS = [
  'on replaceText(theString, findText, replacement)',
  '  set AppleScript\'s text item delimiters to findText',
  '  set theItems to text items of theString',
  '  set AppleScript\'s text item delimiters to replacement',
  '  set out to theItems as text',
  '  set AppleScript\'s text item delimiters to ""',
  '  return out',
  'end replaceText',
  'on escapeJson(s)',
  '  set s to my replaceText(s, "\\\\", "\\\\\\\\")',
  '  set s to my replaceText(s, "\\"", "\\\\\\"")',
  '  set s to my replaceText(s, return, "\\\\r")',
  '  set s to my replaceText(s, linefeed, "\\\\n")',
  '  set s to my replaceText(s, tab, "\\\\t")',
  '  return s',
  'end escapeJson'
].join('\n');

function readScript(sender, limit) {
  const n = Math.max(1, Math.min(10, parseInt(limit, 10) || 3));
  const who = String(sender || '').trim();
  const escaped = who.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const whoArg = '"' + escaped + '"';
  const maxTotal = Math.min(10, n * 2);

  /* recipient 是 Outlook 的类，只能在 tell application 块里解析；匹配逻辑因此内联。 */
  const matchBlock = escaped
    ? '      set found to false\n' +
      '      try\n' +
      '        set sd to (sender of (contents of mm)) as text\n' +
      '        if sd contains ' + whoArg + ' then set found to true\n' +
      '      end try\n' +
      '      try\n' +
      '        set sn to (name of sender of (contents of mm)) as text\n' +
      '        if sn contains ' + whoArg + ' then set found to true\n' +
      '      end try\n' +
      '      try\n' +
      '        set recList to (every recipient of (contents of mm))\n' +
      '        repeat with oneRecipient in recList\n' +
      '          try\n' +
      '            set ra to (address of oneRecipient) as text\n' +
      '            if ra contains ' + whoArg + ' then set found to true\n' +
      '          end try\n' +
      '          try\n' +
      '            set rn to (name of oneRecipient) as text\n' +
      '            if rn contains ' + whoArg + ' then set found to true\n' +
      '          end try\n' +
      '        end repeat\n' +
      '      end try\n' +
      '      if found then set end of folderMatched to contents of mm\n'
    : '      set end of folderMatched to contents of mm\n';

  return ESCAPE_HELPERS + '\n' +
    'tell application "Microsoft Outlook"\n' +
    '  set foldersToScan to {}\n' +
    // 发现已发送邮件文件夹（英文/中文界面都覆盖）
    '  try\n' +
    '    set acct to default account\n' +
    '    repeat with ff in (every folder of acct)\n' +
    '      try\n' +
    '        set fnm to (name of ff) as text\n' +
    '        if fnm contains "Sent" or fnm contains "已发送" or fnm contains "发送邮件" then set end of foldersToScan to (contents of ff)\n' +
    '      end try\n' +
    '    end repeat\n' +
    '  end try\n' +
    '  repeat with fname in {"Sent Items", "已发送邮件", "Sent"}\n' +
    '    try\n' +
    '      set sf to folder (contents of fname) of default account\n' +
    '      set end of foldersToScan to sf\n' +
    '    end try\n' +
    '  end repeat\n' +
    // 收件箱也必须扫
    '  try\n set end of foldersToScan to inbox\n end try\n' +
    // 按 id 去重，避免同一封邮件重复输出
    '  set seenFolderIds to {}\n' +
    '  set uniqueFolders to {}\n' +
    '  repeat with fo in foldersToScan\n' +
    '    try\n' +
    '      set fid to (id of (contents of fo)) as text\n' +
    '      if seenFolderIds does not contain fid then\n' +
    '        set end of seenFolderIds to fid\n' +
    '        set end of uniqueFolders to (contents of fo)\n' +
    '      end if\n' +
    '    on error\n' +
    '      set end of uniqueFolders to (contents of fo)\n' +
    '    end try\n' +
    '  end repeat\n' +
    '  set matched to {}\n' +
    '  repeat with fo in uniqueFolders\n' +
    '    set msgs to {}\n' +
    '    try\n set msgs to (every message of (contents of fo))\n end try\n' +
    '    if (count of msgs) = 0 then\n' +
    '      try\n set msgs to (every incoming message of (contents of fo))\n end try\n' +
    '    end if\n' +
    '    set folderMatched to {}\n' +
    '    repeat with mm in msgs\n' +
    matchBlock +
    '    end repeat\n' +
    '    if (count of folderMatched) > ' + n + ' then\n' +
    '      set startIdx to (count of folderMatched) - ' + n + ' + 1\n' +
    '      repeat with k from startIdx to (count of folderMatched)\n' +
    '        set end of matched to item k of folderMatched\n' +
    '      end repeat\n' +
    '    else\n' +
    '      set matched to matched & folderMatched\n' +
    '    end if\n' +
    '  end repeat\n' +
    // 总数封顶，控制 token
    '  set finalMessages to matched\n' +
    '  if (count of matched) > ' + maxTotal + ' then\n' +
    '    set finalMessages to {}\n' +
    '    set startIdx to (count of matched) - ' + maxTotal + ' + 1\n' +
    '    repeat with k from startIdx to (count of matched)\n' +
    '      set end of finalMessages to item k of matched\n' +
    '    end repeat\n' +
    '  end if\n' +
    '  set json to "["\n' +
    '  repeat with i from 1 to (count of finalMessages)\n' +
    '    set m to item i of finalMessages\n' +
    '    set subj to ""\n try\n set subj to subject of m\n end try\n' +
    '    set sndr to ""\n try\n set sndr to sender of m as text\n end try\n' +
    '    set addrLine to ""\n' +
    '    try\n' +
    '      set recList to (every recipient of m)\n' +
    '      repeat with oneRecipient in recList\n' +
    '        try\n set addrLine to addrLine & (address of oneRecipient as text) & ", " \n end try\n' +
    '      end repeat\n' +
    '    end try\n' +
    '    set dt to ""\n' +
    '    try\n set dt to (time received of m) as text\n end try\n' +
    '    if dt is "" then\n' +
    '      try\n set dt to (time sent of m) as text\n end try\n' +
    '    end if\n' +
    '    set bod to ""\n' +
    '    try\n set bod to plain text content of m\n end try\n' +
    '    if bod is "" then\n' +
    '      try\n set bod to content of m as text\n end try\n' +
    '    end if\n' +
    '    if length of bod > 6000 then set bod to text 1 thru 6000 of bod\n' +
    '    set fldr to ""\n try\n set fldr to (name of (folder of m)) as text\n end try\n' +
    '    if i > 1 then set json to json & ","\n' +
    '    set json to json & "{\\"subject\\":\\"" & my escapeJson(subj) & ' +
    '"\\",\\"from\\":\\"" & my escapeJson(sndr) & ' +
    '"\\",\\"fromName\\":\\"\\",\\"to\\":\\"" & my escapeJson(addrLine) & ' +
    '"\\",\\"folder\\":\\"" & my escapeJson(fldr) & ' +
    '"\\",\\"received\\":\\"" & my escapeJson(dt) & ' +
    '"\\",\\"body\\":\\"" & my escapeJson(bod) & "\\"}"\n' +
    '  end repeat\n' +
    '  set json to json & "]"\n' +
    '  return json\n' +
    'end tell\n';
}

/* 隐藏诊断：列出账号下所有文件夹、邮件数、第一封的发件人/收件人，不改动邮件。 */
function diagnoseScript() {
  const probe = (label, expr) =>
    '    try\n set out to out & "' + label + ': " & (' + expr + ' as text) & linefeed\n end try\n';
  return 'tell application "Microsoft Outlook"\n' +
    '  set out to ""\n' +
    probe('accounts', 'count of every account') +
    probe('account names', 'name of every account') +
    probe('exchange', 'count of every exchange account') +
    probe('imap', 'count of every imap account') +
    probe('pop', 'count of every pop account') +
    probe('mail folders', 'count of every mail folder') +
    probe('mail folder names', 'name of every mail folder') +
    probe('folders', 'count of every folder') +
    probe('folder names', 'name of every folder') +
    probe('messages', 'count of every message') +
    probe('inbox', 'count of every message of inbox') +
    probe('incoming', 'count of every incoming message of inbox') +
    probe('outgoing', 'count of every outgoing message of inbox') +
    '  repeat with fname in {"Sent Items", "已发送邮件", "Sent"}\n' +
    '    try\n' +
    '      set sf to folder (contents of fname)\n' +
    '      set out to out & "sent[" & fname & "]: " & (count of (every message of sf) as text) & linefeed\n' +
    '    end try\n' +
    '  end repeat\n' +
    '  set accts to {}\n' +
    '  try\n set accts to every account\n end try\n' +
    '  repeat with acct in accts\n' +
    '    try\n' +
    '      set out to out & "account folder count: " & (count of (every folder of acct) as text) & linefeed\n' +
    '      set out to out & "account mailfolder count: " & (count of (every mail folder of acct) as text) & linefeed\n' +
    '    end try\n' +
    '  end repeat\n' +
    '  return out\n' +
    'end tell\n';
}

function runAppleScript(source, deps) {
  const run = deps.run || null;
  if (run) return run(source);
  const file = path.join(os.tmpdir(), 'bugbot-outlook-' + process.pid + '-' + Date.now() + '.applescript');
  fs.writeFileSync(file, source, 'utf8');
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', [file], { timeout: 45000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      try { fs.unlinkSync(file); } catch (_) {}
      const out = String(stdout || '');
      const e = String(stderr || '');
      const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0;
      resolve({ code, out, err: e });
    });
  });
}

function createOutlookClient(deps = {}) {
  const log = typeof deps.log === 'function' ? deps.log : () => {};

  async function status() {
    return { ok: true, available: true, target: 'outlook-desktop' };
  }

  async function read(args = {}) {
    const sender = String(args.sender || args.from || args.query || '').trim();
    const source = readScript(sender, args.limit);
    let r;
    try { r = await runAppleScript(source, deps); }
    catch (e) { return { ok: false, error: '读取 Outlook 失败：' + (e && e.message ? e.message : String(e)) }; }
    if (r.code !== 0) {
      const msg = r.err || r.out || '';
      if (/-10004|-1743|Not authorized|权限违例|不允许/i.test(msg)) {
        log('outlook-automation-denied');
        return {
          ok: false, needAutomation: true,
          error: '需要你允许 BugBot 控制 Microsoft Outlook：首次会弹一次系统授权窗口，点「允许」后再说一次即可；BugBot 不接收密码。'
        };
      }
      return { ok: false, error: '读取 Outlook 失败：' + msg.slice(0, 180) };
    }
    let list = [];
    try { list = JSON.parse(r.out.trim() || '[]'); }
    catch (e) { log('outlook-parse-failed'); return { ok: false, error: ' Outlook 返回内容无法解析，请重试一次。' }; }
    if (!Array.isArray(list)) return { ok: false, error: 'Outlook 返回内容格式异常。' };
    if (!list.length) {
      return {
        ok: true, count: 0,
        text: sender
          ? 'Outlook 的收件箱和已发送邮件里都没找到与 ' + sender + ' 相关的邮件。'
          : 'Outlook 的收件箱和已发送邮件都是空的。'
      };
    }
    const parts = list.map((m, i) =>
      '【' + (i + 1) + '】' + (m.fromName || m.from || '未知发件人') + ' <' + (m.from || '') + '>\n' +
      '收件人：' + (m.to || '') + '\n' +
      '文件夹：' + (m.folder || '未知') + '\n' +
      '主题：' + (m.subject || '(no subject)') + '\n时间：' + (m.received || '') +
      '\n正文：' + String(m.body || '').slice(0, 6000)
    );
    return {
      ok: true, count: list.length, messages: list, source: 'outlook-desktop',
      text: (sender ? '与 ' + sender + ' 相关的邮件（收件箱 + 已发送）：\n' : '最近邮件（收件箱 + 已发送）：\n') + parts.join('\n\n---\n\n')
    };
  }

  async function diagnose() {
    let r;
    try { r = await runAppleScript(diagnoseScript(), deps); }
    catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
    return { ok: r.code === 0, code: r.code, text: r.out || '', error: r.err || '' };
  }

  return { status, read, diagnose, readScript };
}

module.exports = { createOutlookClient, readScript, diagnoseScript, ESCAPE_HELPERS };
