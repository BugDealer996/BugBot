/* BugBot Agent 应用白名单：把自然语言里的应用名映射到 macOS 真实应用名。
   纯逻辑模块，无 Electron / DOM 依赖，便于单元测试。
   打开应用走 `open -a`，不触发辅助功能授权弹窗。 */
(function (global) {
  'use strict';

  const APPS = [
    { id: 'safari',      name: 'Safari',              aliases: ['safari', 'safari浏览器', '苹果浏览器'] },
    { id: 'chrome',      name: 'Google Chrome',       aliases: ['chrome', 'google chrome', '谷歌浏览器'] },
    { id: 'edge',        name: 'Microsoft Edge',      aliases: ['edge', 'microsoft edge'] },
    { id: 'firefox',     name: 'Firefox',             aliases: ['firefox', '火狐'] },
    { id: 'wechat',      name: 'WeChat',              aliases: ['wechat', '微信'] },
    { id: 'xcode',       name: 'Xcode',               aliases: ['xcode'] },
    { id: 'vscode',      name: 'Visual Studio Code',  aliases: ['vscode', 'vs code', 'visual studio code', '代码'] },
    { id: 'terminal',    name: 'Terminal',            aliases: ['terminal', '终端', 'iterm'] },
    { id: 'finder',      name: 'Finder',              aliases: ['finder', '访达', '文件管理器'] },
    { id: 'notes',       name: 'Notes',               aliases: ['notes', '备忘录'] },
    { id: 'reminders',   name: 'Reminders',           aliases: ['reminders', '提醒事项'] },
    { id: 'pages',       name: 'Pages',               aliases: ['pages', '页数'] },
    { id: 'numbers',     name: 'Numbers',             aliases: ['numbers'] },
    { id: 'keynote',     name: 'Keynote',             aliases: ['keynote'] },
    { id: 'word',        name: 'Microsoft Word',      aliases: ['word', 'microsoft word'] },
    { id: 'mail',        name: 'Mail',                aliases: ['mail', '邮件'] },
    { id: 'calendar',    name: 'Calendar',            aliases: ['calendar', '日历'] },
    { id: 'calculator',  name: 'Calculator',          aliases: ['calculator', '计算器'] },
    { id: 'preview',     name: 'Preview',             aliases: ['preview', '预览'] },
    { id: 'settings',    name: 'System Settings',     aliases: ['system settings', '系统设置', '偏好设置'] },
    { id: 'activity',    name: 'Activity Monitor',    aliases: ['activity monitor', '活动监视器'] },
    { id: 'music',       name: 'Music',               aliases: ['music', 'apple music', '音乐'] },
    { id: 'netease',     name: 'NeteaseCloudMusic',   aliases: ['neteasecloudmusic', '网易云音乐'] },
    { id: 'qqmusic',     name: 'QQMusic',             aliases: ['qqmusic', 'qq音乐'] },
    { id: 'tmeet',       name: 'Tencent Meeting',     aliases: ['tencent meeting', '腾讯会议'] },
    { id: 'dingtalk',    name: 'DingTalk',            aliases: ['dingtalk', '钉钉'] },
    { id: 'feishu',      name: 'Lark',                aliases: ['lark', 'feishu', '飞书'] },
    { id: 'qq',          name: 'QQ',                  aliases: ['qq'] },
    { id: 'slack',       name: 'Slack',               aliases: ['slack'] },
    { id: 'zoom',        name: 'zoom.us',             aliases: ['zoom'] },
    { id: 'spotify',     name: 'Spotify',             aliases: ['spotify'] },
    { id: 'figma',       name: 'Figma',               aliases: ['figma'] },
    { id: 'postman',     name: 'Postman',             aliases: ['postman'] },
    { id: 'github',      name: 'GitHub Desktop',      aliases: ['github desktop', 'github'] },
    { id: 'docker',      name: 'Docker Desktop',      aliases: ['docker', 'docker desktop'] },
    { id: 'androidstudio', name: 'Android Studio',    aliases: ['android studio'] },
    { id: 'intellij',    name: 'IntelliJ IDEA',       aliases: ['intellij', 'idea'] },
    { id: 'sublime',     name: 'Sublime Text',        aliases: ['sublime text', 'sublime'] },
    { id: 'typora',      name: 'Typora',              aliases: ['typora'] },
    { id: 'obsidian',    name: 'Obsidian',            aliases: ['obsidian'] },
    { id: 'notion',      name: 'Notion',              aliases: ['notion'] },
    { id: 'steam',       name: 'Steam',               aliases: ['steam'] }
  ];

  function norm(s) {
    return String(s || '').trim().toLowerCase()
      .replace(/\.app$/i, '')
      .replace(/[\s_\-]+/g, '');
  }

  /* 精确优先，其次双向包含（让 "Microsoft Word" 命中 "word"、"Safari 浏览器" 命中 "safari"）。
     包含匹配要求别名长度 ≥ 2，避免单字母误判。 */
  function resolveApp(input) {
    const q = norm(input);
    if (!q) return null;
    for (const app of APPS) {
      const keys = [app.name].concat(app.aliases).map(norm);
      if (keys.includes(q)) return { id: app.id, name: app.name, matched: String(input).trim() };
    }
    for (const app of APPS) {
      const keys = [app.name].concat(app.aliases).map(norm).filter((k) => k.length >= 2);
      if (keys.some((k) => q.includes(k) || k.includes(q))) {
        return { id: app.id, name: app.name, matched: String(input).trim() };
      }
    }
    return null;
  }

  function listApps() {
    return APPS.map((a) => ({ id: a.id, name: a.name, aliases: a.aliases.slice() }));
  }

  const api = { APPS, resolveApp, listApps };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugAppRegistry = api;
})(typeof window !== 'undefined' ? window : globalThis);
