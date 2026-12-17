/* BugBot 工具模拟沙盒：只做预览，不产生真实副作用。
   开关文件固定为 ~/Library/Application Support/BugBot/sandbox.json，
   与已安装版的 Electron userData 一致，避免开发模式路径分叉。
   也支持 BUGBOT_DATA_DIR 覆盖，便于测试；BUGBOT_SANDBOX=1/0 可临时强制开关。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE_NAME = 'sandbox.json';

function defaultDataDir() {
  return process.env.BUGBOT_DATA_DIR ||
    path.join(os.homedir(), 'Library', 'Application Support', 'BugBot');
}

function sandboxFile(dataDir) {
  return path.join(dataDir || defaultDataDir(), FILE_NAME);
}

function isSandbox(dataDir) {
  const env = String(process.env.BUGBOT_SANDBOX || '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(env)) return true;
  if (['0', 'false', 'no', 'off'].includes(env)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(sandboxFile(dataDir), 'utf8'));
    return !!(raw && raw.enabled);
  } catch (_) {
    return false;
  }
}

function setSandbox(dataDir, enabled) {
  const target = sandboxFile(dataDir);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const payload = { enabled: !!enabled, updatedAt: Date.now() };
  fs.writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

function clip(value, max) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  const n = max || 160;
  return s.length > n ? s.slice(0, n) + '…' : s;
}

/* 所有工具共用的模拟结果：sandbox=true 让模型与 UI 都能识别这是预览。 */
function simulate(name, args) {
  const a = args && typeof args === 'object' ? args : {};
  const base = { ok: true, sandbox: true, simulated: true, tool: name };
  const make = (extra, text) => Object.assign(base, extra, {
    text: '【沙盒】' + text + '（未真实执行，不产生任何副作用）'
  });

  switch (name) {
    case 'open_app':
      return make({ app: a.app || '' }, '模拟打开应用：' + (a.app || '未指定应用'));
    case 'open_url':
      return make({ url: a.url || '' }, '模拟打开网页：' + (a.url || '未指定网址'));
    case 'web_search':
      return make({ query: a.query || '', engine: a.engine || 'bing' }, '模拟搜索：' + (a.query || '空搜索词'));
    case 'write_report':
      return make({
        title: a.title || '', format: a.format || 'docx',
        preview: { title: a.title || '', format: a.format || 'docx', content: clip(a.content, 240) }
      }, '模拟写报告：' + (a.title || '未命名') + '（不会保存文件）');
    case 'write_code':
      return make({
        path: a.path || '', preview: { path: a.path || '', content: clip(a.content, 240) }
      }, '模拟写代码：' + (a.path || '未指定路径') + '（不会写盘）');
    case 'run_code':
      return make({
        language: a.language || 'javascript', filename: a.filename || '',
        preview: { language: a.language || 'javascript', filename: a.filename || '', code: clip(a.code, 240) },
        exitCode: 0, passed: true, stdout: '', stderr: ''
      }, '模拟运行代码：' + (a.filename || '未命名') + '（不会真实执行）');
    case 'run_tests':
      return make({
        language: a.language || 'javascript', filename: a.filename || '',
        preview: { language: a.language || 'javascript', filename: a.filename || '', code: clip(a.code, 240) },
        exitCode: 0, passed: true, stdout: '', stderr: ''
      }, '模拟运行测试：' + (a.filename || '未命名') + '（不会真实执行）');
    case 'set_reminder':
      return make({
        title: a.title || '', time: a.time || '', preview: { title: a.title || '', time: a.time || '', note: clip(a.note) }
      }, '模拟设置提醒：' + (a.title || '未命名'));
    case 'apple_action':
      return make({
        kind: a.kind || '', app: a.app || '', action: a.action || '',
        preview: { kind: a.kind || '', app: a.app || '', action: a.action || '', title: a.title || '', body: clip(a.body, 200) }
      }, '模拟系统操作：' + (a.kind || '未知操作'));
    case 'feed_list':
      return make({ roomId: '(沙盒)', files: [] }, '模拟读取 Feed 文件列表（返回空列表）');
    case 'feed_send':
      return make({
        to: a.to || '', source: a.source || '', count: 0,
        preview: { to: a.to || '', source: a.source || '', path: a.path || '', paths: a.paths || [], name: a.name || '', message: clip(a.message) }
      }, '模拟通过 Feed 发送：收件码 ' + (a.to || '未指定') + '（不会外发文件）');
    case 'list_files':
      return make({ path: a.path || '~', files: [], dirs: [] }, '模拟列目录：' + (a.path || '~') + '（未读取真实磁盘）');
    case 'email_compose':
      return make({
        to: a.to || '', subject: a.subject || '',
        preview: { to: a.to || '', subject: a.subject || '', body: clip(a.body, 400), signature: a.signature || '' },
        attachmentPdf: '(沙盒中未生成)'
      }, '模拟起草邮件给 ' + (a.to || '未指定收件人') + '（不会打开 Outlook，也不会发送）');
    case 'mail_login':
      return make({}, '模拟打开 Outlook 登录窗（不会打开窗口或接触账号）');
    case 'mail_read':
      return make({ sender: a.sender || '', messages: [], count: 0 }, '模拟读取邮件：' + (a.sender || '最近邮件') + '（未访问邮箱）');
    case 'play_music':
      return make({
        query: [a.artist || '卡拉扬', a.song || ''].filter(Boolean).join(' '),
        url: '(沙盒)', target: a.target || 'browser'
      }, '模拟定位曲目：' + [a.artist || '卡拉扬', a.song || ''].filter(Boolean).join(' '));
    case 'learning_login':
      return make({}, '模拟打开 Learning Mall 登录窗（不会打开窗口）');
    case 'learning_assignments':
      return make({ items: [], count: 0, course: a.course || '' }, '模拟查询未提交作业：' + (a.course || '全部课程'));
    case 'learning_download':
      return make({ count: 0, destination: a.destination || '(沙盒)' }, '模拟下载讲义：' + (a.keyword || a.course || '未指定') + '（不会保存文件）');
    case 'learning_materials':
      return make({
        count: 0, pages: 0, course: a.course || '', keyword: a.keyword || '',
        text: '【沙盒示例材料】未读取真实课程材料。这里仅用于演示总结流程；请勿据此编造课程内容。'
      }, '模拟读取课程材料：' + (a.course || '全部课程'));
    case 'memory_remember':
      return make({ added: false, type: a.type || 'preference', text: '已记住：' + String(a.text || '') + '（沙盒，不会真的保存）' },
        '模拟记住：' + String(a.text || '').slice(0, 40) + '（不落盘）');
    case 'memory_forget':
      return make({ removed: 0, text: '（沙盒）假装忘掉：' + String(a.text || '') },
        '模拟忘掉：' + String(a.text || '').slice(0, 40));
    case 'memory_list':
      return make({ count: 0, text: '【沙盒】当前没有真实记忆（未读取）' }, '模拟列出记忆（不读取真实数据）');
    case 'system_info':
      return make({
        text: '【沙盒】模拟查询本机信息：当前时间 ' + new Date().toLocaleString('zh-CN', { hour12: false }) + '；平台 macOS（未真实读取）'
      }, '模拟查询本机信息');
    default:
      return make({ preview: { args: a } }, '模拟未知工具：' + name);
  }
}

module.exports = {
  FILE_NAME, defaultDataDir, sandboxFile, isSandbox, setSandbox, simulate
};
