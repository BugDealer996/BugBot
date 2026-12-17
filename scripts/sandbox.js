#!/usr/bin/env node
/* BugBot 工具模拟沙盒开关：node scripts/sandbox.js on|off|status
   开关写在 Electron userData/sandbox.json，切换后无需重启；可用 BUGBOT_DATA_DIR 覆盖路径。 */
'use strict';

const Sandbox = require('../src/agent/sandbox');

const cmd = String(process.argv[2] || 'status').toLowerCase();

if (cmd === 'on' || cmd === 'enable') {
  Sandbox.setSandbox(undefined, true);
  console.log('BugBot 沙盒模式：已开启（所有工具只模拟，不真实执行）。');
  console.log('开关文件：' + Sandbox.sandboxFile(undefined));
} else if (cmd === 'off' || cmd === 'disable') {
  Sandbox.setSandbox(undefined, false);
  console.log('BugBot 沙盒模式：已关闭（工具恢复正常执行）。');
  console.log('开关文件：' + Sandbox.sandboxFile(undefined));
} else if (cmd === 'status') {
  console.log('BugBot 沙盒模式：' + (Sandbox.isSandbox(undefined) ? '已开启' : '已关闭'));
  console.log('开关文件：' + Sandbox.sandboxFile(undefined));
} else {
  console.log('用法：node scripts/sandbox.js on|off|status');
  process.exitCode = 1;
}
