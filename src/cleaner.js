/* AI Tidy 本地清洗算法（源自 ai-data-cleaning 项目思路）：
   剥掉零宽字符、隐形标签、多余空行、BOM，把 HTML 安全降级为纯文本。
   纯本地运行，零网络请求，数据不离开设备。 */
(function (global) {
  'use strict';

  const ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060\u2065\uFEFF\u00AD]/g;

  function stripHtml(s) {
    // 只把提取出的文字写回，绝不执行脚本
    return s
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&amp;/gi, '&');
  }

  function cleanText(raw) {
    if (typeof raw !== 'string') return '';
    let s = raw.replace(ZERO_WIDTH, '');
    // 仅在确实含标签时降级为纯文本
    if (/<\/?[a-zA-Z][^>]*>/.test(s)) s = stripHtml(s);
    s = s
      .split('\n')
      .map((line) => line.replace(/[\t ]+$/g, '').replace(/^[\t ]{4,}/g, '  '))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    return s;
  }

  // 轻量 token 估算：CJK 按字，英文按词。仅用于观察相对变化。
  function estimateTokens(s) {
    if (!s) return 0;
    const cjk = (s.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) || []).length;
    const words = (s.replace(/[\u4e00-\u9fff\u3040-\u30ff]/g, ' ').match(/[A-Za-z0-9_'-]+/g) || []).length;
    const rest = s.replace(/[\u4e00-\u9fff\u3040-\u30ffA-Za-z0-9_'-]/g, '').length;
    return cjk + words + Math.ceil(rest / 4);
  }

  function clean(raw) {
    const before = String(raw || '');
    const after = cleanText(before);
    const b = estimateTokens(before);
    const a = estimateTokens(after);
    return {
      text: after,
      beforeTokens: b,
      afterTokens: a,
      savedTokens: Math.max(0, b - a),
      percent: b ? Math.round((Math.max(0, b - a) / b) * 100) : 0
    };
  }

  const api = { clean, cleanText, estimateTokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugCleaner = api;
})(typeof window !== 'undefined' ? window : globalThis);
