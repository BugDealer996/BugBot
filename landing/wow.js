/* BugBot 介绍页 · 惊喜层
   把原本藏起来的彩蛋变成看得见、点得到的玩法按钮；
   再加章节揭幕、数字滚动与滚动情境台词。
   不改 BugBot 外形 / 玻璃质感 / 认证眼形，只加可感知的反馈。 */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const fx = () => window.__bugbotFx;
  const toast = (t) => (typeof window.__bugbotToast === 'function' ? window.__bugbotToast(t) : null);
  const isEn = () => document.documentElement.lang === 'en';

  /* ---------- 玩法按钮：显式可点，点击必反馈 ---------- */
  const POOL = [
    { key: 'poke',      zh: '哎！被戳到了', en: 'Ouch! Poked' },
    { key: 'dizzy',     zh: '头晕啦～',     en: 'Getting dizzy~' },
    { key: 'spin',      zh: '开心转圈！',   en: 'Happy spin!' },
    { key: 'ball',      zh: '换个颜色看看', en: 'A new look' },
    { key: 'surprised', zh: '吓一跳！',     en: 'Surprised!' }
  ];

  function run(key) {
    const api = fx();
    if (!api) return;
    switch (key) {
      case 'poke':
        api.poke();
        break;
      case 'dizzy':
        api.dizzy();
        break;
      case 'spin':
        api.celebrate();
        break;
      case 'ball':
        api.setBallColor(api.getBallColor() !== 'dark');
        break;
      case 'surprise': {
        const pick = POOL[Math.floor(Math.random() * POOL.length)];
        run(pick.key);
        toast((isEn() ? 'Surprise! ' : '惊喜！') + (isEn() ? pick.en : pick.zh));
        return;
      }
      default:
        api.emote(key, 1800);
    }
    const label = POOL.find((p) => p.key === key);
    if (label) toast(isEn() ? label.en : label.zh);
  }

  const bar = $('#playbar');
  if (bar) {
    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (btn) run(btn.dataset.act);
    });
  }
  window.__bugbotPlay = run;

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
