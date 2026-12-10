/* BugBot 聊天：自定义 API / 本地记忆 / 重复提问拦截 / 文本清洗 / 导出 / DupGuard */
(function () {
  'use strict';
  const api = window.bugbot;
  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') === 'en' ? 'en' : 'zh';
  const Cleaner = window.BugCleaner;
  const Sim = window.BugSimilarity;

  const T = {
    zh: {
      title: 'BugBot 对话',
      welcome: '嗨～我是 BugBot！想聊什么都可以，或点下面的快捷问题。',
      quick: ['你能做什么？', '怎么传文件？', '怎么插入 API？', '帮我压缩文本'],
      placeholder: '输入消息，或上传文字文件让我清洗压缩…',
      thinking: '让我想想…', replying: '正在回答…',
      noApi: '还没有插入 API。点「插入 API」填写你的接口信息后就能和我自由聊天啦～（本地知识问题我依然可以回答）',
      localFallback: '（未配置 API，以下为本地知识回答）',
      upload: '上传文字文件清洗', md: 'Markdown', pdf: 'PDF', xml: 'XML', clear: '清空记忆',
      dupTitle: '检测到重复下载', dupMsg: '这个文件你已经下载过一次了，还要继续下载吗？', keep: '继续下载', stop: '取消',
      blockedTitle: '这个问题好像问过', blockedMsg: '你刚才问过一个很相似的问题，还要继续问吗？', goOn: '继续提问', giveUp: '放弃',
      blockedDone: '已拦下这次重复提问。',
      cleanTitle: '清洗压缩结果', before: '原文', after: '清洗后', saved: '节省', ratio: '压缩率',
      copy: '复制结果', closeBtn: '关闭', copyDone: '已复制到剪贴板',
      error: '呜，回复出错了：', memory: '本地记忆 {n} 条',
      clearConfirmTitle: '清空本地记忆', clearConfirmMsg: '确定要清空所有本地对话记忆吗？此操作不可撤销。', clearOk: '清空', clearNo: '取消', cleared: '本地记忆已清空',
      downloading: '已保存到本机', blockedDownload: '已取消下载',
      attachHint: '支持 txt / md / json / csv / log / html 等文字文件',
      emoteThinking: '让我想想～', emoteHappy: '回答好啦！'
    },
    en: {
      title: 'BugBot Chat',
      welcome: 'Hi~ I am BugBot! Ask me anything, or tap a quick question below.',
      quick: ['What can you do?', 'How to transfer files?', 'How to insert API?', 'Compress my text'],
      placeholder: 'Type a message, or upload a text file to clean…',
      thinking: 'Let me think…', replying: 'Replying…',
      noApi: 'No API inserted yet. Tap "Insert API" to chat freely~ (I can still answer local questions.)',
      localFallback: '(No API configured — answer from local knowledge)',
      upload: 'Upload text file', md: 'Markdown', pdf: 'PDF', xml: 'XML', clear: 'Clear memory',
      dupTitle: 'Duplicate download detected', dupMsg: 'You have downloaded this file before. Continue anyway?', keep: 'Keep downloading', stop: 'Cancel',
      blockedTitle: 'Looks familiar', blockedMsg: 'You asked something very similar recently. Still want to ask?', goOn: 'Keep asking', giveUp: 'Give up',
      blockedDone: 'Blocked this repeated question.',
      cleanTitle: 'Clean & compress result', before: 'Original', after: 'Cleaned', saved: 'Saved', ratio: 'Reduced',
      copy: 'Copy result', closeBtn: 'Close', copyDone: 'Copied to clipboard',
      error: 'Oops, reply failed: ', memory: '{n} local memories',
      clearConfirmTitle: 'Clear local memory', clearConfirmMsg: 'Delete all local conversation memory? This cannot be undone.', clearOk: 'Clear', clearNo: 'Cancel', cleared: 'Local memory cleared',
      downloading: 'Saved to this device', blockedDownload: 'Download canceled',
      attachHint: 'Supports txt / md / json / csv / log / html text files',
      emoteThinking: 'Hmm, let me think~', emoteHappy: 'All done!'
    }
  }[LANG];

  const $ = (id) => document.getElementById(id);
  const messagesEl = $('messages');
  const input = $('input');
  const statusEl = $('status');
  const statusText = $('statusText');

  let chatHistory = [];   // 本地上下文（含 API 历史的 user/assistant）
  let userQuestions = []; // 本地记录的用户提问（用于相似度拦截）
  let busy = false;
  let hasApi = false;

  /* -------- 初始化 -------- */
  $('title').textContent = T.title;
  $('welcome').textContent = T.welcome;
  input.placeholder = T.placeholder;
  $('hint').textContent = T.attachHint;
  $('uploadText').textContent = T.upload;
  $('mdText').textContent = T.md;
  $('pdfText').textContent = T.pdf;
  $('xmlText').textContent = T.xml;
  $('clearText').textContent = T.clear;

  $('quick').innerHTML = '';
  T.quick.forEach((q) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = q;
    b.addEventListener('click', () => send(q));
    $('quick').appendChild(b);
  });

  api.invoke('settings:get').then((s) => { hasApi = !!(s && s.api && s.api.baseUrl && s.api.key); });

  // 载入本地记忆作为上下文，让 BugBot 在未来越来越了解用户习惯
  api.invoke('memory:list').then((list) => {
    if (Array.isArray(list)) {
      list.forEach((m) => {
        if (m && m.q) chatHistory.push({ role: 'user', content: m.q });
        if (m && m.a) chatHistory.push({ role: 'assistant', content: m.a });
        if (m && m.q) userQuestions.push(m.q);
      });
    }
  });
  refreshMemory();

  function refreshMemory() {
    api.invoke('memory:count').then((n) => {
      $('memory').textContent = T.memory.replace('{n}', n || 0);
    });
  }

  function addMsg(text, who) {
    const el = document.createElement('div');
    el.className = 'msg ' + (who || 'bot');
    el.textContent = text;
    messagesEl.appendChild(el);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return el;
  }
  function setStatus(state, text) {
    if (state) { statusEl.classList.add('show'); statusText.textContent = text || ''; }
    else { statusEl.classList.remove('show'); statusText.textContent = ''; }
  }

  /* -------- 弹窗 -------- */
  function showConfirm(opts) {
    return new Promise((resolve) => {
      $('modalTitle').textContent = opts.title;
      $('modalMsg').textContent = opts.msg;
      $('modalIcon').textContent = opts.icon || '!';
      $('modalOk').textContent = opts.okText;
      $('modalCancel').textContent = opts.cancelText;
      const done = (val) => {
        $('modal').classList.remove('show');
        $('modal').setAttribute('aria-hidden', 'true');
        $('modalOk').onclick = null; $('modalCancel').onclick = null;
        resolve(val);
      };
      $('modalOk').onclick = () => done(true);
      $('modalCancel').onclick = () => done(false);
      $('modal').classList.add('show');
      $('modal').setAttribute('aria-hidden', 'false');
    });
  }

  /* -------- 打字机 -------- */
  function typeOut(el, text, done) {
    const chunks = Array.from(text);
    let i = 0;
    const step = () => {
      i = Math.min(chunks.length, i + 2);
      el.textContent = chunks.slice(0, i).join('');
      messagesEl.scrollTop = messagesEl.scrollHeight;
      if (i < chunks.length) setTimeout(step, 12);
      else done && done();
    };
    step();
  }

  /* -------- 发送 -------- */
  async function send(question) {
    const q = String(question || '').trim();
    if (!q || busy) return;

    // 重复提问拦截（≥90% 相似度）
    const repeated = userQuestions.some((prev) => Sim.similar(q, prev) >= 0.9);
    if (repeated) {
      const go = await showConfirm({
        title: T.blockedTitle, msg: T.blockedMsg, icon: '?',
        okText: T.goOn, cancelText: T.giveUp
      });
      if (!go) { addMsg(T.blockedDone, 'bot'); return; }
    }

    busy = true;
    input.value = '';
    userQuestions.push(q);
    addMsg(q, 'user');
    chatHistory.push({ role: 'user', content: q });

    setStatus('thinking', T.thinking);
    api.invoke('pet:emote', { mood: 'thinking', text: T.emoteThinking, hold: 4000 });

    // 构造给 API 的消息（含本地记忆上下文，越用越懂用户）
    const system = {
      role: 'system',
      content: LANG === 'zh'
        ? '你是 BugBot，一个可爱、乐于助人的桌面小机器人助手。用简短友好、亲切的中文回答。你了解用户的历史对话，请据此保持连贯。'
        : 'You are BugBot, a cute and helpful desktop robot assistant. Reply briefly and warmly in English. You know the user\'s chat history — stay consistent.'
    };
    const messages = [system].concat(chatHistory.slice(-20));

    let result = null;
    if (hasApi) {
      // 有 API：优先真实对话；主进程成功时会写入本地记忆
      result = await api.invoke('chat:ask', { messages });
      if (result && result.ok) {
        result.local = false; // API 回答，记忆已由主进程写入
      }
    }

    // 无 API 或 API 失败（含未配置）→ 本地知识兜底（主进程会写入记忆）
    if (!result || !result.ok) {
      const reason = result && result.error ? result.error : null;
      const local = await api.invoke('chat:local', q);
      const prefix = hasApi
        ? T.error + reason + '\n' + T.localFallback + '\n'
        : T.localFallback + '\n';
      result = { ok: true, reply: prefix + (local && local.reply ? local.reply : ''), local: true };
    }

    setStatus('streaming', T.replying);
    const botMsg = addMsg('', 'bot');
    typeOut(botMsg, result.reply || '', () => {
      setStatus(null, '');
      busy = false;
      if (!result.local) {
        chatHistory.push({ role: 'assistant', content: result.reply });
      } else {
        // 本地回答也已由主进程记入记忆，这里同步上下文
        chatHistory.push({ role: 'assistant', content: result.reply });
      }
      api.invoke('pet:emote', { mood: 'happy', text: T.emoteHappy, hold: 1800 });
      refreshMemory();
      input.focus();
    });
  }

  /* -------- 上传文字文件清洗 -------- */
  $('upload').addEventListener('click', async () => {
    const file = await api.pickTextFile();
    if (!file || typeof file.content !== 'string') return;
    const result = Cleaner.clean(file.content);
    showCleanResult(file.name, result);
  });

  function showCleanResult(name, result) {
    $('cleanTitle').textContent = T.cleanTitle + ' · ' + name;
    $('cleanStats').innerHTML =
      '<span>' + T.before + '<b>' + result.beforeTokens + '</b></span>' +
      '<span>' + T.after + '<b>' + result.afterTokens + '</b></span>' +
      '<span>' + T.saved + '<b>' + result.savedTokens + '</b></span>' +
      '<span>' + T.ratio + '<b>' + result.percent + '%</b></span>';
    $('cleanText').textContent = result.text;
    $('cleanCancel').textContent = T.closeBtn;
    $('cleanCopy').textContent = T.copy;
    $('cleanCopy').onclick = async () => {
      try { await navigator.clipboard.writeText(result.text); } catch (_) {}
      $('cleanCopy').textContent = T.copyDone;
      setTimeout(() => $('cleanCopy').textContent = T.copy, 1500);
    };
    $('cleanModal').classList.add('show');
  }
  $('cleanCancel').addEventListener('click', () => $('cleanModal').classList.remove('show'));
  $('cleanModal').addEventListener('click', (e) => { if (e.target === $('cleanModal')) $('cleanModal').classList.remove('show'); });

  /* -------- 导出 Markdown / PDF + DupGuard 下载 -------- */
  function conversationAsMarkdown() {
    const lines = ['# BugBot · ' + (LANG === 'zh' ? '对话记录' : 'Conversation'), ''];
    chatHistory.forEach((m) => {
      const who = m.role === 'user' ? (LANG === 'zh' ? '**我**' : '**Me**') : '**BugBot**';
      lines.push(who + ':', '', m.content, '');
    });
    if (chatHistory.length === 0) lines.push(LANG === 'zh' ? '（暂无对话）' : '(No conversation yet)');
    return lines.join('\n');
  }

  async function exportAndDownload(kind) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = 'bugbot-chat-' + stamp;
    const content = conversationAsMarkdown();
    let res;
    if (kind === 'md') res = await api.invoke('export:markdown', { name, content });
    else res = await api.invoke('export:pdf', { name, content });

    if (!res || !res.ok) { addMsg(T.error + (res && res.error ? res.error : ''), 'bot'); return; }

    const saved = await api.saveFile({ path: res.path, name: res.name });
    if (saved && saved.ok) addMsg('✓ ' + T.downloading + ' · ' + res.name, 'bot');
    else if (saved && saved.blocked) addMsg(T.blockedDownload, 'bot');
  }
  $('exportMd').addEventListener('click', () => exportAndDownload('md'));
  $('exportPdf').addEventListener('click', () => exportAndDownload('pdf'));
  $('exportXml').addEventListener('click', () => api.invoke('menu:xml'));

  /* -------- 清空记忆 -------- */
  $('clearMemory').addEventListener('click', async () => {
    const ok = await showConfirm({
      title: T.clearConfirmTitle, msg: T.clearConfirmMsg, icon: '⟲',
      okText: T.clearOk, cancelText: T.clearNo
    });
    if (!ok) return;
    await api.invoke('memory:clear');
    chatHistory = [];
    userQuestions = [];
    refreshMemory();
    addMsg(T.cleared, 'bot');
  });

  /* -------- 表单 / 窗口控制 -------- */
  $('form').addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
  $('close').addEventListener('click', () => {
    api.invoke('chat:cleanup'); // 关闭对话清理未下载的临时文件
    api.invoke('win:close');
  });
  $('minimize').addEventListener('click', () => api.invoke('win:minimize'));

  // 前台状态 → 表情
  api.on('front-state', (state) => {
    if (state === 'busy' && !busy) api.invoke('pet:emote', { mood: 'serious', hold: 3000 });
  });

  input.focus();
})();
