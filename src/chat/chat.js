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
      welcome: '嗨～我是 BugBot，说话或打字都可以。',
      quick: [],
      placeholder: '说点什么…',
      thinking: '让我想想…', replying: '正在回答…',
      noApi: '还没有插入 API。点「插入 API」填写你的接口信息后就能和我自由聊天啦～（本地知识问题我依然可以回答）',
      localFallback: '（未配置 API，以下为本地知识回答）',
      upload: '上传文件并分析', md: 'Markdown', pdf: 'PDF', xml: 'XML', clear: '清空记忆',
      dupTitle: '检测到重复下载', dupMsg: '这个文件你已经下载过一次了，还要继续下载吗？', keep: '继续下载', stop: '取消',
      blockedTitle: '这个问题好像问过', blockedMsg: '你刚才问过一个很相似的问题，还要继续问吗？', goOn: '继续提问', giveUp: '放弃',
      blockedDone: '已拦下这次重复提问。',
      cleanTitle: '清洗压缩结果', before: '原文', after: '清洗后', saved: '节省', ratio: '压缩率',
      copy: '复制结果', closeBtn: '关闭', copyDone: '已复制到剪贴板',
      error: '呜，回复出错了：', memory: '本地记忆 {n} 条',
      clearConfirmTitle: '清空本地记忆', clearConfirmMsg: '确定要清空所有本地对话记忆吗？此操作不可撤销。', clearOk: '清空', clearNo: '取消', cleared: '本地记忆已清空',
      downloading: '已保存到本机', blockedDownload: '已取消下载',
      attachHint: '支持 PDF / Word / txt / md 等文件，上传后自动分析',
      emoteThinking: '让我想想～', emoteHappy: '回答好啦！',
      agentWorking: '正在帮你做事…', agentApprove: '需要你确认', agentAllowed: '已允许', agentDenied: '已取消',
      agentStep: '执行', agentSkip: '已跳过', agentDone: '完成', agentFail: '失败',
      approveHint: '写文件 / 操作应用前会先问你，点「允许」才会执行',
      agentHint: '说句话就能让我干活 · ＋ 上传 · ↧ 导出',
      agentNoApi: 'Agent 功能需要你先插入 DeepSeek API。',
      voiceOff: '', voiceWake: '',
      voiceListening: '在听…', voiceHeard: '听到：', voiceDone: '',
      voiceError: '需要麦克风权限 · 点此去系统设置授权', voiceShortcut: ''
    },
    en: {
      title: 'BugBot Chat',
      welcome: 'Hi~ I am BugBot. Just talk or type.',
      quick: [],
      placeholder: 'Say something…',
      thinking: 'Let me think…', replying: 'Replying…',
      noApi: 'No API inserted yet. Tap "Insert API" to chat freely~ (I can still answer local questions.)',
      localFallback: '(No API configured — answer from local knowledge)',
      upload: 'Upload & analyze file', md: 'Markdown', pdf: 'PDF', xml: 'XML', clear: 'Clear memory',
      dupTitle: 'Duplicate download detected', dupMsg: 'You have downloaded this file before. Continue anyway?', keep: 'Keep downloading', stop: 'Cancel',
      blockedTitle: 'Looks familiar', blockedMsg: 'You asked something very similar recently. Still want to ask?', goOn: 'Keep asking', giveUp: 'Give up',
      blockedDone: 'Blocked this repeated question.',
      cleanTitle: 'Clean & compress result', before: 'Original', after: 'Cleaned', saved: 'Saved', ratio: 'Reduced',
      copy: 'Copy result', closeBtn: 'Close', copyDone: 'Copied to clipboard',
      error: 'Oops, reply failed: ', memory: '{n} local memories',
      clearConfirmTitle: 'Clear local memory', clearConfirmMsg: 'Delete all local conversation memory? This cannot be undone.', clearOk: 'Clear', clearNo: 'Cancel', cleared: 'Local memory cleared',
      downloading: 'Saved to this device', blockedDownload: 'Download canceled',
      attachHint: 'Supports PDF / Word / txt / md — uploaded files are analyzed automatically',
      emoteThinking: 'Hmm, let me think~', emoteHappy: 'All done!',
      agentWorking: 'Working on it…', agentApprove: 'Needs your OK', agentAllowed: 'Allowed', agentDenied: 'Canceled',
      agentStep: 'Run', agentSkip: 'Skipped', agentDone: 'Done', agentFail: 'Failed',
      approveHint: 'Files & app control ask first — click Allow to run',
      agentHint: 'Just tell me what to do · + upload · ↧ export',
      agentNoApi: 'Agent needs a DeepSeek API key first.',
      voiceOff: '', voiceWake: '',
      voiceListening: 'Listening…', voiceHeard: 'Heard: ', voiceDone: '',
      voiceError: 'Microphone permission needed · tap to open System Settings', voiceShortcut: ''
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
  let pendingAttachment = null; // 已选择但尚未发送的文件（选文件只挂载，点发送才提交）

  /* -------- 初始化 -------- */
  $('title').textContent = T.title;
  $('welcome').textContent = T.welcome;
  input.placeholder = T.placeholder;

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
  // 记忆计数已从标题栏移除（极简），保留空操作以兼容其它调用点
  function refreshMemory() {}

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
  // opts.display：气泡里显示的短文本（附件用），opts.skipRepeat：跳过重复拦截
  async function send(question, opts) {
    opts = opts || {};
    let q = String(question || '').trim();
    if (!q || busy) return;
    let display = String(opts.display || q);

    // 有暂存附件：把文件内容拼进问题上下文，气泡只显示用户输入 + 📎 文件名
    if (pendingAttachment) {
      const f = pendingAttachment;
      const prefix = LANG === 'en'
        ? '[Attached file: ' + f.name + ']\n\n' + f.content + '\n\nUser question: '
        : '[附件：' + f.name + ']\n\n' + f.content + '\n\n用户的问题：';
      q = prefix + q;
      display = '📎 ' + f.name + '\n' + display;
      pendingAttachment = null;
      renderAttachChip();
    }

    // 重复提问拦截（≥90% 相似度）——附件内容不参与
    const repeated = !opts.skipRepeat && userQuestions.some((prev) => Sim.similar(display, prev) >= 0.9);
    if (repeated) {
      const go = await showConfirm({
        title: T.blockedTitle, msg: T.blockedMsg, icon: '?',
        okText: T.goOn, cancelText: T.giveUp
      });
      if (!go) { addMsg(T.blockedDone, 'bot'); return; }
    }

    busy = true;
    input.value = '';
    userQuestions.push(display);
    addMsg(display, 'user');
    chatHistory.push({ role: 'user', content: q });

    // 系统提示：有 API 时让 Agent 自主决定是否调用工具干活
    const system = {
      role: 'system',
      content: LANG === 'zh'
        ? '你是 BugBot，一个可爱、能干活的桌面小机器人。用简短友好的中文回答，并保持与历史对话连贯。'
        : 'You are BugBot, a cute and capable desktop robot. Reply briefly and warmly in English, staying consistent with history.'
    };
    const messages = [system].concat(chatHistory.slice(-20));

    setStatus('thinking', hasApi ? T.agentWorking : T.thinking);
    api.invoke('pet:emote', { mood: 'thinking', text: T.emoteThinking, hold: 4000 });

    let result = null;
    if (hasApi) {
      // Agent 循环：模型可直接调用工具执行真实操作，中高风险动作会走确认条
      result = await api.invoke('agent:run', { messages, lang: LANG });
    }

    // 无 API 或 Agent 失败 → 本地知识兜底
    if (!result || !result.ok) {
      const reason = result && result.error ? result.error : null;
      const local = await api.invoke('chat:local', q);
      const prefix = hasApi
        ? T.error + reason + '\n' + T.localFallback + '\n'
        : T.localFallback + '\n';
      result = { ok: true, reply: prefix + (local && local.reply ? local.reply : ''), local: true };
    }

    setStatus(null, '');
    const botMsg = addMsg('', 'bot');
    typeOut(botMsg, result.reply || '', () => {
      busy = false;
      chatHistory.push({ role: 'assistant', content: result.reply || '' });
      api.invoke('pet:emote', { mood: 'happy', text: T.emoteHappy, hold: 1800 });
      refreshMemory();
      input.focus();
    });
  }

  /* -------- 上传文件：只挂载附件，等用户输入问题并点发送 -------- */
  function renderAttachChip() {
    const chip = $('attachChip');
    if (pendingAttachment) {
      const chars = Array.from(pendingAttachment.content || '').length;
      $('attachName').textContent = pendingAttachment.name + '（' + chars + ' 字）';
      chip.classList.add('show');
      input.placeholder = LANG === 'en' ? 'Ask about this file…' : '针对这个文件，问点什么…';
    } else {
      chip.classList.remove('show');
      input.placeholder = T.placeholder;
    }
  }
  $('attachRemove').addEventListener('click', () => { pendingAttachment = null; renderAttachChip(); input.focus(); });
  $('upload').addEventListener('click', async () => {
    if (busy) return;
    const file = await api.pickAttachFile();
    if (!file) return;
    if (file.error) { addMsg('⚠️ ' + file.error, 'bot'); return; }
    if (typeof file.content !== 'string') return;
    // 只暂存附件并显示一个小卡片，不发送、不输出；用户自己输入问题后点发送。
    pendingAttachment = file;
    renderAttachChip();
    input.focus();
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
  // 导出菜单：点 ↧ 展开，选格式/清空后自动收起
  const exportMenu = $('exportMenu');
  $('exportToggle').addEventListener('click', (e) => {
    e.preventDefault();
    exportMenu.classList.toggle('open');
  });
  document.addEventListener('click', (e) => {
    if (!exportMenu.contains(e.target) && e.target !== $('exportToggle')) exportMenu.classList.remove('open');
  });
  $('exportMd').addEventListener('click', () => { exportMenu.classList.remove('open'); exportAndDownload('md'); });
  $('exportPdf').addEventListener('click', () => { exportMenu.classList.remove('open'); exportAndDownload('pdf'); });
  $('exportXml').addEventListener('click', () => { exportMenu.classList.remove('open'); api.invoke('menu:xml'); });

  /* -------- 清空记忆 -------- */
  $('clearMemory').addEventListener('click', async () => {
    exportMenu.classList.remove('open');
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

  /* -------- Agent：执行轨迹 + 分级确认 -------- */
  let stepZone = null;
  function ensureStepZone() {
    if (stepZone && stepZone.isConnected) return stepZone;
    stepZone = document.createElement('div');
    stepZone.className = 'agent-steps';
    messagesEl.appendChild(stepZone);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return stepZone;
  }
  function stepSummary(ev) {
    if (ev.type === 'tool') {
      const r = ev.result || {};
      const label = r.degraded ? (LANG === 'zh' ? '已降级' : 'Fallback')
        : r.canceled ? T.agentSkip
          : r.ok !== false ? T.agentDone : T.agentFail;
      return {
        cls: r.canceled ? 'skip' : (r.ok === false ? 'err' : 'ok'),
        ico: r.ok === false ? '!' : '✓',
        text: '<b>' + escHtml(ev.name || 'tool') + '</b> · ' + escHtml(label) +
          ((r.ok === false ? (r.error || r.text) : r.text)
            ? ' — ' + escHtml(String(r.ok === false ? (r.error || r.text) : r.text).slice(0, 120))
            : '')
      };
    }
    return null;
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  }
  function addStep(ev) {
    const info = stepSummary(ev);
    if (!info) return;
    const zone = ensureStepZone();
    const el = document.createElement('div');
    el.className = 'agent-step ' + info.cls;
    el.innerHTML = '<span class="st-ico">' + info.ico + '</span><span class="st-txt">' + info.text + '</span>';
    zone.appendChild(el);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  api.on('agent:event', (ev) => {
    if (!ev) return;
    if (ev.kind === 'step' && ev.type === 'tool') addStep(ev);
    if (ev.type === 'reminder') {
      addMsg('⏰ ' + ev.title + (ev.note ? '\n' + ev.note : ''), 'bot');
    }
  });

  // 主进程请求确认：内嵌小条，不打断输入焦点
  let pendingApproval = null;
  function showApproval(evt) {
    pendingApproval = evt;
    $('approveTitle').textContent = T.agentApprove + ' · ' + (evt.label || evt.name);
    let detail = '';
    const a = evt.args || {};
    if (evt.name === 'write_report') detail = (a.title || '') + ' · ' + (a.format || 'docx');
    else if (evt.name === 'write_code') detail = a.path || '';
    else if (evt.name === 'apple_action') detail = (a.kind || '') + (a.app ? ' · ' + a.app : '') + (a.title ? ' · ' + a.title : '');
    else if (evt.name === 'feed_send') {
      const what = a.source === 'local' ? (a.path || '本机文件') : (a.name || 'Feed 文件');
      detail = '发给 ' + (a.to || '?') + ' · ' + what;
    }
    else if (evt.name === 'email_compose') {
      detail = '发给 ' + (a.to || '?') + (a.subject ? ' · ' + a.subject : ' · 邮件草稿');
    }
    else detail = JSON.stringify(a).slice(0, 90);
    $('approveDetail').textContent = detail || T.approveHint;
    $('approveIcon').textContent = evt.name === 'write_code' ? '{ }' : evt.name === 'write_report' ? '¶' : evt.name === 'feed_send' ? '⇪' : evt.name === 'email_compose' ? '✉' : '✎';
    $('approveBar').classList.add('show');
  }
  function answerApproval(approved) {
    if (!pendingApproval) return;
    api.send('agent:approve', { id: pendingApproval.id, approved });
    pendingApproval = null;
    $('approveBar').classList.remove('show');
  }
  $('approveYes').addEventListener('click', () => answerApproval(true));
  $('approveNo').addEventListener('click', () => answerApproval(false));
  api.on('agent:approval', showApproval);

  // 起草完成后弹窗：只负责把 Outlook 网页草稿重新拉到眼前，绝不代你发送。
  api.on('agent:draft-ready', (evt) => {
    if (!evt || !evt.url) return;
    const who = String(evt.to || '');
    const subject = String(evt.subject || '');
    const desc = who + (subject ? ' · ' + subject : '');
    const desktop = evt.target !== 'outlook-web';
    showConfirm({
      title: LANG === 'zh' ? '邮件草稿已就绪' : 'Email draft ready',
      msg: LANG === 'zh'
        ? '发给 ' + desc + '。撰写窗口已在' + (desktop ? ' Microsoft Outlook 桌面版' : ' Outlook 网页版') + '打开，请核对后亲手点发送；BugBot 不会自动发送。'
        : 'Draft for ' + desc + ' is open in ' + (desktop ? 'Microsoft Outlook desktop' : 'Outlook on the web') + '. Review it and press Send yourself; BugBot never sends automatically.',
      icon: '✉',
      okText: LANG === 'zh' ? '重新打开草稿' : 'Reopen draft',
      cancelText: LANG === 'zh' ? '知道了' : 'Got it'
    }).then((ok) => {
      if (ok) api.invoke('shell:open-safari', evt.url, evt.target);
    });
  });

  /* -------- 语音：极简瞬时反馈（打开对话窗即自动监听，由主进程控制） -------- */
  const voiceBar = $('voiceBar');
  function renderVoice(state, text) {
    if (!voiceBar) return;
    let msg = '', show = false, err = false;
    if (state === 'listening') { msg = T.voiceListening; show = true; }
    else if (state === 'heard') { msg = T.voiceHeard + (text || ''); show = true; }
    else if (state === 'error') { msg = T.voiceError; show = true; err = true; }
    // off / wake / done 不显示——语音常态在后台运行，不打扰视线
    voiceBar.textContent = msg;
    voiceBar.classList.toggle('show', show);
    voiceBar.classList.toggle('err', err);
    voiceBar.classList.toggle('actionable', err); // 授权提示：可点击
    clearTimeout(renderVoice._t);
    if (show && !err) renderVoice._t = setTimeout(() => renderVoice('done'), 2600);
  }
  // 点授权提示 → 打开系统设置的麦克风/语音识别隐私页
  if (voiceBar) voiceBar.addEventListener('click', () => {
    if (!voiceBar.classList.contains('err')) return;
    if (api.voiceOpenSettings) api.voiceOpenSettings().catch(() => {});
  });
  api.on('voice:status', (ev) => { if (ev) renderVoice(ev.state, ev.text); });

  /* -------- 表单 / 窗口控制 -------- */
  $('form').addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
  // 关闭交给 macOS 原生标题栏红键；窗口卸载时清理未下载的临时文件
  window.addEventListener('beforeunload', () => { api.invoke('chat:cleanup'); });

  // 前台状态 → 表情
  api.on('front-state', (state) => {
    if (state === 'busy' && !busy) api.invoke('pet:emote', { mood: 'serious', hold: 3000 });
  });

  input.focus();
})();
