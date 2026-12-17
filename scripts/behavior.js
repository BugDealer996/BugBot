#!/usr/bin/env node
/* BugBot 行为理解开关：node scripts/behavior.js on|off|status
   默认开启；关闭后桌宠退回原有「前台应用名」规则与状态机，不唤醒本地模型。
   开关写在 Electron userData/behavior.json，切换无需重启；可用 BUGBOT_DATA_DIR 覆盖路径。 */
'use strict';

const Behavior = require('../src/agent/behavior');

const cmd = String(process.argv[2] || 'status').toLowerCase();

if (cmd === 'on' || cmd === 'enable') {
  Behavior.setEnabled(undefined, true);
  console.log('BugBot 行为理解：已开启（关键节点低频唤醒本地模型，精准挑选表情）。');
  console.log('开关文件：' + Behavior.behaviorFile(undefined));
} else if (cmd === 'off' || cmd === 'disable') {
  Behavior.setEnabled(undefined, false);
  console.log('BugBot 行为理解：已关闭（只用前台应用名规则，不唤醒本地模型）。');
  console.log('开关文件：' + Behavior.behaviorFile(undefined));
} else if (cmd === 'status') {
  console.log('BugBot 行为理解：' + (Behavior.isEnabled(undefined) ? '已开启' : '已关闭'));
  console.log('开关文件：' + Behavior.behaviorFile(undefined));
} else {
  console.log('用法：node scripts/behavior.js on|off|status');
  process.exitCode = 1;
}
