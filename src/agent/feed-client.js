/* Feed 传输客户端：封装 scan-drop 服务的 HTTP API，供 Agent 主进程调用。
   与 Feed 窗口（src/feed/feed.js）共用同一个 sharecode，房间码由窗口上报后注入。

   服务端接口（来自 Feed 页面 app.js 的实际调用）：
     POST   /api/rooms                            → 建房，返回 {id}（6 位收件码）
     GET    /api/drop/{code}                      → 查对方是否在线 {ready}
     GET    /api/rooms/{roomId}/files             → 列出已收到的文件 {files:[{id,name,size,...}]}
     GET    /api/rooms/{roomId}/files/{id}/download → 下载文件
     POST   /api/send/{code}                      → 发文件给对方（multipart: meta + files）

   Node/Electron 主进程自带 fetch / FormData / Blob，无需额外依赖。 */
'use strict';

const DEFAULT_BASE = 'https://scan-drop-gone.app.workbuddy.host';
const DEFAULT_SHARE = 'B62JPKXKBW';

function normCode(v) {
  return String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function isCode(v) {
  return /^[A-Z0-9]{6}$/.test(normCode(v));
}

function createFeedClient(opts) {
  const {
    baseUrl = DEFAULT_BASE,
    sharecode = DEFAULT_SHARE,
    getRoom = () => '',
    fetchImpl = (typeof fetch !== 'undefined' ? fetch : null),
    FormDataImpl = (typeof FormData !== 'undefined' ? FormData : null),
    BlobImpl = (typeof Blob !== 'undefined' ? Blob : null),
    timeoutMs = 20000
  } = opts || {};

  const base = String(baseUrl || DEFAULT_BASE).replace(/\/+$/, '');
  const share = String(sharecode || DEFAULT_SHARE);

  function api(path) {
    return base + path + (path.includes('?') ? '&' : '?') + 'sharecode=' + encodeURIComponent(share);
  }

  async function requestJSON(url, options) {
    if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持 fetch');
    const timer = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const res = await fetchImpl(url, Object.assign({ cache: 'no-store' }, options || {}, timer ? { signal: timer } : {}));
    let data = null;
    try { data = await res.json(); } catch (_) {}
    return { status: res.status, ok: res.ok, data: data || {} };
  }

  /* 创建新房间，返回 6 位收件码。仅在需要自建房间时用；正常与窗口共用 getRoom()。 */
  async function createRoom() {
    const r = await requestJSON(api('/api/rooms'), { method: 'POST' });
    if (!r.ok || !r.data.id) throw new Error('创建 Feed 房间失败（HTTP ' + r.status + '）');
    return { roomId: String(r.data.id) };
  }

  /* 查对方是否已打开接收窗口。 */
  async function checkPeer(code) {
    if (!isCode(code)) return { ok: false, error: '收件码必须是 6 位字母或数字' };
    const r = await requestJSON(api('/api/drop/' + normCode(code)));
    if (!r.ok) return { ok: false, error: '查询收件方失败（HTTP ' + r.status + '）' };
    return { ok: true, code: normCode(code), ready: !!r.data.ready };
  }

  /* 列出当前房间已收到的文件。 */
  async function listFiles() {
    const room = String(getRoom() || '').trim();
    if (!isCode(room)) return { ok: false, error: '还没有拿到 Feed 收件码，请先点菜单「传输文件」打开一次窗口' };
    const r = await requestJSON(api('/api/rooms/' + room + '/files'));
    if (r.status === 410) return { ok: false, error: 'Feed 房间已过期，请重新打开传输窗口' };
    if (!r.ok) return { ok: false, error: '读取 Feed 文件失败（HTTP ' + r.status + '）' };
    const files = (r.data.files || []).map((f) => ({
      id: String(f.id || ''),
      name: String(f.name || '未命名'),
      size: Number(f.size || 0),
      uploadedAt: f.uploadedAt || null
    }));
    return { ok: true, roomId: room, files };
  }

  /* 从当前房间按名称/序号匹配一个文件，返回 {id,name}。 */
  async function findFile(query) {
    const listed = await listFiles();
    if (!listed.ok) return listed;
    const q = String(query || '').trim().toLowerCase();
    let hit = null;
    if (!q || /(最新|第一个|last|first)/.test(q)) {
      hit = listed.files[listed.files.length - 1];
    } else {
      hit = listed.files.find((f) => f.name.toLowerCase() === q)
        || listed.files.find((f) => f.name.toLowerCase().includes(q))
        || null;
    }
    if (!hit) {
      return {
        ok: false,
        error: 'Feed 里没找到匹配的文件：' + q,
        available: listed.files.map((f) => f.name)
      };
    }
    return { ok: true, file: hit, roomId: listed.roomId };
  }

  /* 下载当前房间的某个文件为 Buffer。 */
  async function downloadFile(fileId) {
    const room = String(getRoom() || '').trim();
    if (!isCode(room)) return { ok: false, error: '还没有拿到 Feed 收件码' };
    if (!fileId) return { ok: false, error: '缺少文件 id' };
    if (typeof fetchImpl !== 'function') return { ok: false, error: '当前环境不支持 fetch' };
    const url = api('/api/rooms/' + room + '/files/' + encodeURIComponent(String(fileId)) + '/download');
    try {
      const res = await fetchImpl(url, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return { ok: false, error: '下载失败（HTTP ' + res.status + '）' };
      const buf = Buffer.from(await res.arrayBuffer());
      return { ok: true, buffer: buf };
    } catch (e) {
      return { ok: false, error: '下载失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  /* 真正发文件给对方。
     items: [{ name, message?, kind:'local', path?, buffer?, mime? }
           | { name, message?, kind:'forward', room, fileId }]
     与 Feed 页面 sendDrafts 的 multipart 结构一致。 */
  async function send(to, items, deps) {
    if (!isCode(to)) return { ok: false, error: '收件码必须是 6 位字母或数字：' + to };
    const code = normCode(to);
    if (!Array.isArray(items) || !items.length) return { ok: false, error: '没有要发送的文件' };
    if (!FormDataImpl) return { ok: false, error: '当前环境不支持 FormData' };

    const fs = (deps && deps.fs) || null;
    const form = new FormDataImpl();
    const meta = [];
    const attached = [];

    for (const it of items) {
      const name = String(it.name || '未命名');
      if (it.kind === 'forward') {
        if (!it.fileId) return { ok: false, error: '转发缺少 fileId' };
        meta.push({ kind: 'forward', name, message: it.message || '', room: it.room || getRoom(), fileId: it.fileId });
        continue;
      }
      // local：优先用传入 buffer，否则从 path 读取
      let buf = it.buffer || null;
      if (!buf && it.path && fs) {
        try { buf = fs.readFileSync(String(it.path)); }
        catch (e) { return { ok: false, error: '读取本地文件失败：' + (e && e.message ? e.message : String(e)) }; }
      }
      if (!buf) return { ok: false, error: '本地文件缺少内容：' + name };
      meta.push({ kind: 'local', name, message: it.message || '' });
      attached.push({ name, buf, mime: it.mime || 'application/octet-stream' });
    }

    form.append('meta', JSON.stringify(meta));
    for (const a of attached) {
      if (BlobImpl) form.append('files', new BlobImpl([a.buf], { type: a.mime }), a.name);
      else form.append('files', a.buf, a.name);
    }

    try {
      const res = await fetchImpl(api('/api/send/' + code), {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) {
        let data = null; try { data = await res.json(); } catch (_) {}
        const noPeer = data && data.error === 'no_receiver';
        return {
          ok: false,
          error: noPeer ? '对方收件窗口已关闭或码不对' : '发送失败（HTTP ' + res.status + '）'
        };
      }
      return {
        ok: true,
        code,
        count: items.length,
        text: '已通过 Feed 发给 ' + code + '：' + items.map((i) => i.name).join('、')
      };
    } catch (e) {
      return { ok: false, error: '发送失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  return {
    api, createRoom, checkPeer, listFiles, findFile, downloadFile, send,
    normCode, isCode, currentRoom: () => String(getRoom() || '').trim(), base, share
  };
}

module.exports = { createFeedClient, DEFAULT_BASE, DEFAULT_SHARE, normCode, isCode };
