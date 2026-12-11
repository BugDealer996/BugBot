/* BugBot 介绍页 · 惊喜层
   章节揭幕、数字滚动与滚动情境台词。
   不显示显式玩法按钮；不改 BugBot 外形 / 玻璃质感 / 认证眼形。 */
(function () {
  'use strict';

  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const isEn = () => document.documentElement.lang === 'en';

  /* ---------- 章节揭幕 + 数字滚动 ---------- */
  if (!reduced && 'IntersectionObserver' in window) {
    const reveal = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('is-revealed');
          reveal.unobserve(en.target);
        }
      });
    }, { threshold: 0.25 });
    $$('.sec-head').forEach((h) => { h.classList.add('reveal-ready'); reveal.observe(h); });

    const count = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        count.unobserve(en.target);
        const el = en.target;
        const target = parseInt(el.textContent.replace(/\D/g, ''), 10);
        if (!Number.isFinite(target)) return;
        let n = 0;
        const step = () => {
          n++;
          el.textContent = String(n).padStart(2, '0');
          if (n < target) setTimeout(step, 55);
        };
        step();
      });
    }, { threshold: 0.6 });

    const bindCount = () => $$('.card .num, .step .n').forEach((el) => {
      if (!el.dataset.counted) {
        el.dataset.counted = '1';
        count.observe(el);
      }
    });
    bindCount();
    // 语言切换会重建卡片与步骤，补挂计数观察
    if ('MutationObserver' in window) {
      new MutationObserver(bindCount).observe(document.getElementById('cards') || document.body, { childList: true, subtree: true });
    }
  }

  /* ---------- 滚动情境台词：每个区块首次进入时说一句 ---------- */
  const LINES = {
    zh: { features: '哇，这么多本领！', lab: '快戳戳我呀～', how: '左键就行啦！', get: '带我回家吧～' },
    en: { features: 'Wow, so many tricks!', lab: 'Poke a scene!', how: 'Just left-click!', get: 'Take me home~' }
  };
  if ('IntersectionObserver' in window) {
    const seen = new Set();
    const watch = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting || seen.has(en.target.id)) return;
        seen.add(en.target.id);
        const text = (isEn() ? LINES.en : LINES.zh)[en.target.id];
        if (text && typeof window.__bugbotSay === 'function') window.__bugbotSay(text);
      });
    }, { threshold: 0.35 });
    ['features', 'lab', 'how', 'get'].forEach((id) => {
      const s = document.getElementById(id);
      if (s) watch.observe(s);
    });
  }
})();
