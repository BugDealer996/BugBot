/* 联系人通讯录：把口语里的「名字 / 账号 / 别名」解析成完整邮箱。
   纯逻辑模块，无 Electron 依赖，便于单测。
   - 内置联系人：用户本人 + 常用收件人（Yibo.Xu26）。
   - 自定义联系人：从 data.contacts 读取，形如 { '名字': 'email@x.com' }，
     用户以后说「记住 xxx 的邮箱是 ...」即可扩充（由提示词引导模型写入）。 */
(function (global) {
  'use strict';

  // 内置联系人：aliases 里的任一写法都能解析到 email
  const BUILTIN = [
    {
      name: 'Yibo Xu',
      aliases: ['yibo.xu26', 'yiboxu26', 'yibo xu', 'yibo', '徐一博', 'Yibo.Xu26'],
      email: 'Yibo.Xu26@student.xjtlu.edu.cn'
    },
    {
      name: 'Zihan Wang（我）',
      aliases: ['zihan', 'zihan.wang2604', 'zihanwang2604', '我自己', '我'],
      email: 'zihan.wang2604@student.xjtlu.edu.cn'
    }
  ];

  // 口语后缀：这些词出现在结尾时去掉，只留名字/账号主体
  const SUFFIXES = ['的邮箱', '的账号', '的邮件地址', '的email', '的 Email',
    '邮箱', '账号', '邮件地址', 'email', 'Email', '的地址'];

  function normalize(s) {
    let x = String(s == null ? '' : s).trim().toLowerCase();
    // 去掉「给我/帮我/发给」等动词前缀
    x = x.replace(/^(帮我|给我|请|帮忙|发给|发送到|发到|send to|to)\s*/i, '').trim();
    // 反复去掉结尾的口语后缀
    let changed = true;
    while (changed) {
      changed = false;
      for (const suf of SUFFIXES) {
        const low = suf.toLowerCase();
        if (x.endsWith(low)) { x = x.slice(0, -low.length).trim(); changed = true; }
      }
    }
    // 归一：去所有空白与常见分隔点，便于 yibo.xu26 / yibo xu / yiboxu26 等价
    return x.replace(/[\s._\-@]/g, '');
  }

  function isEmail(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());
  }

  // 生成别名查找表：内置 + 自定义（自定义 key 同样归一）
  function buildIndex(custom) {
    const idx = new Map();
    for (const c of BUILTIN) {
      const keys = [c.name, ...c.aliases, c.email.split('@')[0]];
      for (const k of keys) idx.set(normalize(k), c.email);
    }
    if (custom && typeof custom === 'object') {
      for (const [name, email] of Object.entries(custom)) {
        if (isEmail(email)) idx.set(normalize(name), String(email).trim());
      }
    }
    return idx;
  }

  /* 把任意写法解析成完整邮箱；已是邮箱则原样返回；无法解析返回 null。 */
  function resolveContact(input, custom) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) return null;
    if (isEmail(raw)) return raw;
    const idx = buildIndex(custom);
    const hit = idx.get(normalize(raw));
    if (hit) return hit;
    // 兜底：输入里恰好包含某个别名（如「西浦的 Yibo.Xu26」）
    const normRaw = normalize(raw);
    for (const [key, email] of idx) {
      if (key && key.length >= 3 && normRaw.includes(key)) return email;
    }
    return null;
  }

  /* 给模型看的联系人清单（提示词注入用） */
  function contactHint(custom) {
    const lines = BUILTIN.map((c) => '- ' + c.name + ' = ' + c.email +
      '（别名：' + c.aliases.slice(0, 4).join('、') + '）');
    const src = custom || CURRENT_CUSTOM;
    if (src && typeof src === 'object') {
      for (const [name, email] of Object.entries(src)) {
        if (isEmail(email)) lines.push('- ' + name + ' = ' + email);
      }
    }
    return lines.join('\n');
  }

  // 主程序启动时注入用户自定义通讯录（data.contacts），全局共享
  let CURRENT_CUSTOM = {};
  function setCustom(obj) { CURRENT_CUSTOM = (obj && typeof obj === 'object') ? obj : {}; }
  function resolve(input) { return resolveContact(input, CURRENT_CUSTOM); }

  const api = { BUILTIN, normalize, isEmail, resolveContact, contactHint, setCustom, resolve };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.BugBotContacts = api;
})(typeof window !== 'undefined' ? window : globalThis);
