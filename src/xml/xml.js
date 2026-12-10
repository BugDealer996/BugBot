/* XML 导出界面：只负责「选哪些部分」与触发导出，不了解采集/序列化细节 */
(function () {
  'use strict';
  const api = window.bugbot;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const T = {
    zh: {
      title: '导出 XML', sub: '选择要导出的数据部分，为未来的数字孪生做准备',
      notice: '导出的数据只保存在你选择的位置 · 密钥永远不会被导出',
      all: '全选', none: '取消全选', export: '导出并下载',
      saved: 'XML 已保存到本机', blocked: '已取消下载',
      empty: '请至少选择一个部分', close: '关闭'
    },
    en: {
      title: 'Export XML', sub: 'Pick the data parts to export, preparing for a future digital twin',
      notice: 'Exported data is saved only where you choose · Keys are NEVER exported',
      all: 'Select all', none: 'Select none', export: 'Export & download',
      saved: 'XML saved to this device', blocked: 'Download canceled',
      empty: 'Pick at least one part', close: 'Close'
    }
  }[LANG];

  document.getElementById('title').textContent = T.title;
  document.getElementById('sub').textContent = T.sub;
  document.getElementById('notice').textContent = T.notice;
  document.getElementById('exportText').textContent = T.export;
  document.getElementById('selectAll').textContent = T.all;

  const listEl = document.getElementById('list');
  const toast = document.getElementById('toast');
  let allSelected = true;

  api.invoke('xml:parts').then((parts) => {
    if (!Array.isArray(parts)) return;
    listEl.innerHTML = '';
    parts.forEach((p) => {
      const row = document.createElement('label');
      row.className = 'row checked';
      row.innerHTML =
        '<input type="checkbox" checked value="' + p.id + '" />' +
        '<span class="box">✓</span>' +
        '<span class="ico">' + p.icon + '</span>' +
        '<span class="text"><b></b><small></small></span>' +
        '<span class="count">' + p.count + '</span>';
      row.querySelector('b').textContent = p.title;
      row.querySelector('small').textContent = p.desc;
      const cb = row.querySelector('input');
      cb.addEventListener('change', () => {
        row.classList.toggle('checked', cb.checked);
      });
      listEl.appendChild(row);
    });
  });

  function toastMsg(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2000);
  }
  function selectedIds() {
    return Array.from(listEl.querySelectorAll('input:checked')).map((c) => c.value);
  }

  document.getElementById('selectAll').addEventListener('click', (e) => {
    allSelected = !allSelected;
    listEl.querySelectorAll('input').forEach((cb) => {
      cb.checked = allSelected;
      cb.closest('.row').classList.toggle('checked', allSelected);
    });
    e.target.textContent = allSelected ? T.all : T.none;
  });

  document.getElementById('export').addEventListener('click', async () => {
    const ids = selectedIds();
    if (!ids.length) { toastMsg(T.empty); return; }
    const res = await api.invoke('xml:export', { ids });
    if (!res || !res.ok) { toastMsg(T.empty); return; }
    const saved = await api.saveFile({ path: res.path, name: res.name });
    if (saved && saved.ok) toastMsg(T.saved);
    else if (saved && saved.blocked) toastMsg(T.blocked);
  });

  document.getElementById('close').addEventListener('click', () => api.invoke('win:close'));
})();
