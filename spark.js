/* BugBot 介绍页 · 轻量趣味层
   只做微交互：滚动进度、按钮磁吸、卡片聚光、点击脉冲、语言提示。
   不碰球体外形 / 质感 / 眼形，也不改任何业务状态。 */
(function () {
  'use strict';
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  /* ---------- 顶部滚动进度 ---------- */
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  let ticking = false;
  function updateProgress() {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.width = (max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0) + '%';
    ticking = false;
  }
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(updateProgress); }
  }, { passive: true });
  updateProgress();

  /* ---------- 轻提示 ---------- */
  const toast = document.createElement('div');
  toast.className = 'bugbot-toast';
  toast.setAttribute('role', 'status');
  document.body.appendChild(toast);
  let toastTimer = null;
  function flash(text) {
    toast.textContent = text;
    toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-on'), 1300);
  }
  window.__bugbotToast = flash;

  /* ---------- 按钮磁吸（事件委托，语言切换重建节点也有效） ---------- */
  let magnet = null;
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest && e.target.closest('.btn, .demo-btn, .demo-menu__cta');
    if (el !== magnet) {
      if (magnet) magnet.style.transform = '';
      magnet = el;
    }
    if (!magnet) return;
    const r = magnet.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) * 0.12;
    const dy = (e.clientY - (r.top + r.height / 2)) * 0.12;
    magnet.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
  }, { passive: true });
  document.addEventListener('pointerleave', () => {
    if (magnet) { magnet.style.transform = ''; magnet = null; }
  });

  /* ---------- 卡片跟随光斑 ---------- */
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
    card.style.setProperty('--my', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
  }, { passive: true });

  /* ---------- 点击机器人：轻微脉冲反馈 ---------- */
  const orb = document.getElementById('orbWrap');
  if (orb) {
    orb.addEventListener('click', () => {
      orb.classList.remove('is-tapped');
      void orb.offsetWidth;
      orb.classList.add('is-tapped');
      setTimeout(() => orb.classList.remove('is-tapped'), 340);
    });
  }

  /* ---------- 语言切换提示 ---------- */
  const langBtn = document.getElementById('langBtn');
  if (langBtn) {
    langBtn.addEventListener('click', () => {
      setTimeout(() => flash(document.documentElement.lang === 'en' ? 'English ready' : '已切换为中文'), 30);
    });
  }
})();
