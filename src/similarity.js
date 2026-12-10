/* 本地相似度判断（AI Save Resources 思路）：≥ 阈值时先弹窗确认。
   字符 bigram + 词集合 Jaccard 混合，纯本地、零 API。 */
(function (global) {
  'use strict';

  function normalize(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\s\u200B-\u200F\uFEFF]/g, '')
      .replace(/[^\p{L}\p{N}]/gu, '');
  }

  function bigrams(s) {
    const out = [];
    const chars = Array.from(s);
    if (chars.length === 1) return [chars[0]];
    for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
    return out;
  }

  function jaccard(a, b) {
    if (!a.length || !b.length) return 0;
    const setB = new Set(b);
    let inter = 0;
    for (const x of a) if (setB.has(x)) inter++;
    const union = new Set([...a, ...b]).size;
    return union ? inter / union : 0;
  }

  function similar(a, b) {
    const na = normalize(a);
    const nb = normalize(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    return jaccard(bigrams(na), bigrams(nb));
  }

  const api = { similar, normalize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugSimilarity = api;
})(typeof window !== 'undefined' ? window : globalThis);
