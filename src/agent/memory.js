/* BugBot 长期记忆：跨会话记住用户的偏好与事实，是「像人一样懂你」的地基。
   设计原则（用户确认的边界）：
   - 只记【偏好】和【事实】，不记邮件正文、不记密码、不记对话流水；
   - 纯本地文本、零模型唤醒，不碰其他软件、不产生外部副作用；
   - 确定性规则提取（不依赖不稳的本地模型工具调用），命中才沉淀；
   - 单条/总量有限、去重，可按关键词取相关项注入提示词（省 token）；
   - 用户可一键清空。沙盒下调用方保证不落盘。
   纯逻辑模块，无 Electron 依赖，便于单测。 */
(function (global) {
  'use strict';

  const fs = require('fs');
  const path = require('path');

  const FILE_NAME = 'memory.json';
  const MAX_ITEMS = 200;
  const MAX_TEXT = 120;          // 单条正文上限（字符）
  const MAX_RELEVANT = 6;        // 注入提示词最多带几条

  function defaultDataDir() {
    try { return path.join(require('os').homedir(), 'Library', 'Application Support', 'bugbot'); }
    catch (_) { return path.join(require('os').tmpdir(), 'bugbot'); }
  }
  function memoryFile(dataDir) { return path.join(dataDir || defaultDataDir(), FILE_NAME); }

  function emptyProfile() {
    return { preferences: [], facts: [], updatedAt: 0 };
  }

  function load(dataDir) {
    try {
      const raw = fs.readFileSync(memoryFile(dataDir), 'utf8');
      const obj = JSON.parse(raw);
      return {
        preferences: Array.isArray(obj.preferences) ? obj.preferences.slice(-MAX_ITEMS) : [],
        facts: Array.isArray(obj.facts) ? obj.facts.slice(-MAX_ITEMS) : [],
        updatedAt: Number(obj.updatedAt) || 0
      };
    } catch (_) { return emptyProfile(); }
  }

  function save(dataDir, profile) {
    const dir = dataDir || defaultDataDir();
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const clean = {
        preferences: (profile.preferences || []).slice(-MAX_ITEMS),
        facts: (profile.facts || []).slice(-MAX_ITEMS),
        updatedAt: Date.now()
      };
      fs.writeFileSync(memoryFile(dataDir), JSON.stringify(clean, null, 2), 'utf8');
      return true;
    } catch (_) { return false; }
  }

  /* 安全红线：命中这些的一律不沉淀。绝不记密码/密钥、邮件正文或超长文本。 */
  function isForbidden(text) {
    const s = String(text || '').trim();
    if (!s || s.length > MAX_TEXT) return true;
    if (/(密码|口令|password|passwd|api\s*key|密钥|token|验证码|身份证号|银行卡)/i.test(s)) return true;
    // 明显是邮件正文/整段文章：多行或过长句子
    if (/[\r\n]/.test(s) || s.length > MAX_TEXT) return true;
    return false;
  }

  /* 归一化，用于去重与相关度匹配。 */
  function trimPunct(s) {
    return String(s || '').trim().replace(/^[，。！？、,.!?；;：:]+/, '').trim();
  }

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[\s，。！？、,.!?；;：:"'‘’“”]/g, '');
  }

  function sameText(a, b) {
    const na = norm(a), nb = norm(b);
    return !!na && (na === nb || (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))));
  }

  function pushUnique(list, item) {
    if (isForbidden(item.text)) return false;
    if (list.some((x) => sameText(x.text, item.text))) {
      // 同一主题再次提到：更新文本（后说的更准），不新增条目
      const idx = list.findIndex((x) => sameText(x.text, item.text));
      list[idx] = Object.assign({}, list[idx], { text: item.text, ts: item.ts || Date.now() });
      return false;
    }
    list.push(item);
    if (list.length > MAX_ITEMS) list.splice(0, list.length - MAX_ITEMS);
    return true;
  }

  /* 从一句话里确定性提取记忆。返回 null 表示这不是一句「要记住的话」。
     只识别明确模式，避免把普通聊天沉淀成记忆（那会变噪音、撞省资源红线）。 */
  function extract(text, now) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw || raw.length > MAX_TEXT * 2) return null;
    const ts = now || Date.now();

    // 偏好：我喜欢/爱/偏爱 / 我不喜欢/讨厌/别再 / 请以后... / 不要...
    let m = raw.match(/(?:请?记住|记一下|别忘了)[：:]?\s*(.+)$/);
    if (m) {
      const body = trimPunct(m[1]);
      if (!body) return null;
      const isPref = /(喜欢|偏爱|讨厌|不要|别|用|不用|走|设置|习惯)/.test(body);
      return { type: isPref ? 'preference' : 'fact', text: body.slice(0, MAX_TEXT), ts };
    }
    m = raw.match(/(我喜欢|我爱|我偏爱|我最爱|我不喜欢|我讨厌|我不要|我习惯|我 prefers?)/i);
    if (m) return { type: 'preference', text: trimPunct(raw).slice(0, MAX_TEXT), ts };

    m = raw.match(/(以后|以后都|每次|总是)(不要|别|用|走|先|帮我|给我)/);
    if (m) return { type: 'preference', text: raw.slice(0, MAX_TEXT), ts };

    // 事实：我是 / 我的X是 / 我叫 / 我在(某校/某地) / 我的邮箱是
    m = raw.match(/(我是|我叫|我的[^\s，,。]{1,8}(是|叫)|我在|我来自|我的邮箱是|我用的是)/);
    if (m) return { type: 'fact', text: trimPunct(raw).slice(0, MAX_TEXT), ts };

    return null;
  }

  /* 把一条记忆加入画像。mutate 传入的 profile，返回是否新增/更新成功。 */
  function remember(profile, text, now) {
    const item = extract(text, now);
    if (!item || isForbidden(item.text)) return { ok: false, reason: item ? 'forbidden' : 'no-pattern' };
    const list = item.type === 'preference' ? profile.preferences : profile.facts;
    const added = pushUnique(list, item);
    return { ok: true, added, type: item.type, text: item.text };
  }

  /* 显式记住（工具调用）：把给定文本直接存为指定类型，仍过安全红线。 */
  function rememberExplicit(profile, text, type, now) {
    const clean = String(text || '').trim();
    const kind = type === 'fact' ? 'fact' : 'preference';
    if (isForbidden(clean)) return { ok: false, reason: 'forbidden' };
    const list = kind === 'preference' ? profile.preferences : profile.facts;
    const added = pushUnique(list, { type: kind, text: clean.slice(0, MAX_TEXT), ts: now || Date.now() });
    return { ok: true, added, type: kind, text: clean.slice(0, MAX_TEXT) };
  }

  function forget(profile, text) {
    const target = norm(text);
    if (!target) return { ok: false, removed: 0 };
    let removed = 0;
    for (const key of ['preferences', 'facts']) {
      const before = profile[key].length;
      profile[key] = profile[key].filter((x) => !sameText(x.text, text));
      removed += before - profile[key].length;
    }
    return { ok: true, removed };
  }

  function clear(profile) {
    profile.preferences = [];
    profile.facts = [];
    profile.updatedAt = Date.now();
    return { ok: true };
  }

  function all(profile) {
    return {
      preferences: (profile.preferences || []).slice(),
      facts: (profile.facts || []).slice(),
      updatedAt: profile.updatedAt || 0
    };
  }

  /* 按当前话语挑相关记忆：偏好优先（尤其"不要/别"这类硬约束），其次事实。省 token，只带相关项。 */
  function relevant(profile, userText, limit) {
    const q = norm(userText);
    const cap = Math.max(0, Math.min(MAX_RELEVANT, Number(limit) || MAX_RELEVANT));
    if (!q) return [];
    const scored = [];
    for (const [key, weight] of [['preferences', 2], ['facts', 1]]) {
      for (const item of (profile[key] || [])) {
        const nt = norm(item.text);
        let score = 0;
        // 逐 2 字片段匹配，命中越多分越高
        for (let i = 0; i + 2 <= nt.length; i++) {
          if (q.includes(nt.slice(i, i + 2))) score++;
        }
        // 硬约束偏好（不要/别/禁止）无条件带上，确保不违反用户红线
        const hard = key === 'preferences' && /(不要|别再|禁止|不用|不许|绝不)/.test(item.text);
        if (score > 0 || hard) scored.push({ item, score: score * weight + (hard ? 100 : 0) });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, cap).map((s) => s.item);
  }

  /* 给提示词用的紧凑文本。 */
  function hint(items, lang) {
    if (!items || !items.length) return '';
    const lines = items.map((it) => '- ' + (it.type === 'preference' ? (lang === 'en' ? 'Preference' : '偏好') : (lang === 'en' ? 'Fact' : '事实')) + '：' + it.text);
    return (lang === 'en' ? '\nWhat you know about this user (use it, do not repeat it back):\n' : '\n你已知的这个用户的信息（据此行事，不要复述）：\n') + lines.join('\n') + '\n';
  }

  const api = {
    FILE_NAME, MAX_ITEMS, MAX_TEXT, MAX_RELEVANT,
    defaultDataDir, memoryFile, emptyProfile, load, save,
    isForbidden, extract, remember, rememberExplicit, forget, clear, all, relevant, hint
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.BugBotMemory = api;
})(typeof window !== 'undefined' ? window : globalThis);
