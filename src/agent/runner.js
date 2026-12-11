/* Agent 循环：模型给出 tool_calls → 分级确认 → 执行 → 结果回灌 → 继续，直到模型给出最终答复。
   省 token 设计：
   1) 系统提示词按用户当前/最近话语只加载相关领域模块，不相关模块不进上下文；
   2) 旧轮次的超长工具结果（尤其是课程材料原文）压缩成摘要，只保留最近一轮完整结果；
   3) 材料读取工具本身限制原文长度。 */
(function (global) {
  'use strict';

  const ToolRegistry = (typeof module !== 'undefined' && module.exports)
    ? require('./tool-registry')
    : global.BugToolRegistry;

  const MAX_ROUNDS = 8;
  const MAX_STEPS = 24;

  function baseEn(now) {
    return 'You are BugBot, a desktop companion that can actually do things on this Mac. Current time: ' + now + '. ' +
      'Use tools for real actions; for any action the user asked for, CALL THE TOOL instead of merely describing it. ' +
      'Reply in the user\'s language, briefly, and say what you actually did. ' +
      'After a tool runs, check its result. If the user refused a confirmation, do not retry the same action. ';
  }

  function baseZh(now) {
    return '你是 BugBot，一只能真正干活的桌面机器人。当前时间：' + now + '。' +
      '用户要你做事时必须调用工具真正执行，不要只用文字描述。' +
      '工具执行后先看返回结果再决定下一步；如果用户拒绝了确认，不要再重复同一个动作。' +
      '用和用户相同的语言，简短说明你做了什么。';
  }

  const MODULES_EN = {
    feed:
      'For file transfer, FIRST decide the source — getting this wrong causes failure: ' +
      '- If the user names a local file or path (e.g. "Downloads/BugBot 报告/我的同桌.pdf", "the PDF on my Desktop", "send this local file") together with a 6-character code, call feed_send DIRECTLY with source=local and path set to that local path (~/ or relative folders like Downloads/ are fine). NEVER call feed_list for this case. ' +
      '- If the user says "all files in a folder" / "every PDF in Downloads" without exact names, call list_files with that folder path first, then feed_send source=local with path set to the DIRECTORY (it sends all files inside) — or pass several paths in the paths array. For "all files in Downloads/BugBot 报告", just call feed_send source=local path="下载/BugBot 报告". ' +
      '- ONLY call feed_list first when the user explicitly wants to forward a file RECEIVED in the Feed window and gave no local path; then use feed_send source=received with that name. ' +
      'feed_list needs the current room code and will FAIL with "no room" if no Feed window was ever opened — so never call it when sending a local file. A recipient code is 6 letters/digits like B9WMKF. ' +
      'You CAN list and send local files yourself — never tell the user "I have no tool to list directories". ' +
      'Sending files is external and irreversible — always let the user confirm. ',

    email:
      'MANDATORY: for ANY request to write/compose/send an email you MUST call email_compose. NEVER merely print the email text in chat — a text-only reply does NOT create a draft and is a failure. ' +
      'For READING email: call mail_read with sender extracted from the user\'s own words (e.g. "chenwei.li26" / a name). It first reads the signed-in Outlook desktop app, then falls back to the signed-in Outlook Web session; it searches BOTH Inbox and Sent Items and matches the person as sender OR recipient. It returns folder, subject and body text. Only if mail_read returns needLogin, call mail_login: that opens an Outlook web sign-in window where the user logs in once with their school account; BugBot never gets or stores the password. The school tenant BLOCKS device-code/Graph consent for students (admin approval required), so NEVER ask the user to enter a device code or find an admin — use the web sign-in flow instead. After mail_login succeeds, call mail_read again and summarize what that person actually said. ' +
      'For REPLYING: after mail_read, call email_compose with to set to that sender, subject "Re: <original subject>", and a complete reply body (write your reply first, then optionally quote the original). The user presses Send in Outlook; NEVER send automatically. ' +
      'For email: use email_compose to draft a message — it opens a real pre-filled compose window in the signed-in Microsoft Outlook desktop app; if that app is missing it falls back to Outlook on the web (outlook.office.com) in Safari. ' +
      'signed in as zihan.wang2604@student.xjtlu.edu.cn, with to/subject/body ready for the user to review and send themselves. ' +
      'NEVER route email through the macOS Apple Mail app (its server settings on this Mac are broken); the draft is NEVER sent automatically and no password is stored. ' +
      'The user is Zihan Wang; when they ask to email someone, they are the sender (From: zihan.wang2604@student.xjtlu.edu.cn). ' +
      'Known contacts (use full email in "to"): Yibo Xu / Yibo.Xu26 / Yibo.xu26 = Yibo.Xu26@student.xjtlu.edu.cn; myself / Zihan = zihan.wang2604@student.xjtlu.edu.cn. ' +
      'If asked to email Yibo.Xu26 about a meeting tomorrow afternoon, set to=Yibo.Xu26@student.xjtlu.edu.cn and write a complete, well-formatted professional email: greeting, clear body, closing, signature. ' +
      'Convert relative dates like "tomorrow" into the concrete date based on the current time (e.g. tomorrow = 11 December 2026 if today is 10 December 2026); keep "afternoon" but anchor it to that date. ' +
      'Sign with "Zihan Wang" unless told otherwise. ',

    learning:
      'For XJTLU Learning Mall (core.xjtlu.edu.cn) requests: use the learning_* tools, NEVER web_search. ' +
      'If login is needed, call learning_login first: it opens a window where the USER signs in manually; BugBot never receives or stores the password. ' +
      'For "download my AI course Lecture PPT": call learning_download with course and keyword extracted from exactly what the user said (e.g. course="AI" / "AIP403TC", keyword="Lecture" / "PPT"); if the user gave an assignment URL or id (e.g. id 66249 or 52120), pass url/id directly. It saves files to ~/Downloads/BugBot Learning Mall. ' +
      'For "summarize / review / study AIP402TC" or any request to read school course materials: call learning_materials with course and keyword taken from the user\'s own words. It opens the Learning Mall course pages, reads PPT/PDF/Word attachments and page text itself — NEVER ask the user to download files first or to paste a course link, and NEVER say you cannot see the materials. ' +
      'After learning_materials returns, write the summary ONLY from the returned text: give a clear knowledge outline, key points and a short review plan. Do not invent content that is not in the returned materials. ' +
      'For "what assignments are not submitted": call learning_assignments, optionally with course (e.g. AIP403TC). It returns unsubmitted items with the Moodle deadline and exact remaining text like "9 days 7 hours remaining" — quote that remaining text in your reply. ' +
      'Example assignment pages the user mentioned: id 66249, id 52120. Use them when referenced, but do not limit discovery to only these two. ',

    music:
      'For music: use play_music with target=browser to open a Bilibili search page in Safari — it plays without login or VIP, then the user presses play. ' +
      'Prefer the browser (Bilibili); do NOT default to target=music because the Music app / Apple Music requires login. ' +
      'ALWAYS extract BOTH the artist and the song title exactly as the user said them — e.g. "I want to hear 葡萄柚的香榭丽舍" means artist="葡萄柚", song="香榭丽舍"; "Karajan Blue Danube" means artist="Karajan", song="Blue Danube". ' +
      'Put whatever artist the user named (Karajan, Bach, Mozart, 葡萄柚, etc.) into artist, and whatever song they named into song. ' +
      'Only default artist to Karajan when the user named no one; only leave song empty when they named no song. ' +
      'Never hardcode an artist or song that the user did not say. ' +
      'The Music app is tried first when target=music; if it cannot play, play_music falls back to Safari with Bilibili. ' +
      'IMPORTANT routing: use play_music ONLY for actual music/songs/compositions. For cartoons, TV shows, movies or videos (e.g. 蜡笔小新 / Crayon Shin-chan), do NOT use play_music — use web_search so the result opens in Safari. '
  };

  const MODULES_ZH = {
    feed:
      '传文件必须先判断来源，判断错会直接导致失败：' +
      '① 用户说了本机文件名或路径（如「下载/BugBot 报告/我的同桌.pdf」「桌面上的PDF」）并给了 6 位收件码 → 直接用 feed_send，source=local，path 填本机路径（支持 ~ 或「下载/」这类相对目录），绝对不要先调 feed_list；' +
      '①-b 用户说「把某文件夹里的所有文件发过去」但没给确切文件名 → 先用 list_files 看目录里有什么，再 feed_send source=local 且 path 直接填该【目录】；也可以用 paths 数组一次发多个。「下载/BugBot 报告里的所有文件发给B9WMKF」就直接 feed_send source=local path="下载/BugBot 报告"。' +
      '② 只有用户明确要转发「Feed 里收到的文件」「别人刚传给我的文件」且没给本机路径时，才先调 feed_list 拿文件名，再用 feed_send source=received。' +
      'feed_list 需要当前房间码，如果用户从没打开过 Feed 传输窗口就会报「没有收件码」而失败——所以发本机文件时绝不调用它。收件码是 6 位字母数字（如 B9WMKF）。' +
      '你自己能列目录、能发本机文件——绝不要说「我没有列目录的工具」或让用户去 Finder 看，直接用 list_files / feed_send 执行。' +
      '发文件是外发且不可撤回，必须经过用户确认。',

    email:
      '强制要求：只要用户要求写/起草/发邮件，必须调用 email_compose；绝对不能只在聊天里输出邮件文字——纯文字回复不会创建草稿，等于没做。' +
      '读邮件用 mail_read：sender 从用户原话里原样提取（如「chenwei.li26」或人名）。它先读这台 Mac 已登录的 Outlook 桌面版；新版 Outlook 桌面脚本读不到时，自动改用已登录的 Outlook 网页版会话。会同时搜索「收件箱」和「已发送邮件」，对方既是发件人也是收件人时都能匹配，返回所在文件夹、主题和正文；读完后只依据返回内容概括对方说了什么。只有 mail_read 返回 needLogin（未登录邮箱）时才调用 mail_login：它会打开一个 Outlook 网页登录窗，让用户用学校账号手动登录一次；BugBot 绝不索要或保存密码。学校账号无法走微软设备码授权（需管理员批准），所以绝对不要让用户输设备码、也不要让用户找管理员，一律走网页登录。mail_login 成功后重新调用 mail_read 再总结。' +
      '用户要回复时，在 mail_read 之后调用 email_compose：to 填那位发件人，主题填「Re: 原主题」，正文先写回复再可选引用原文；由用户在 Outlook 里亲手点发送，绝不自动发送。' +
      '写邮件用 email_compose：它会在这台 Mac 已登录的 Microsoft Outlook 桌面版里直接打开填好收件人/主题/正文的撰写窗口；桌面版不可用时才降级到 Safari 的 Outlook 网页版草稿，' +
      '已登录账号 zihan.wang2604@student.xjtlu.edu.cn，收件人/主题/正文都填好；由用户自己核对后点发送。' +
      '绝不要走 macOS 自带的「邮件」App（这台 Mac 上它的服务器配置是坏的）；草稿绝不自动发送、不存密码。用户本人是 Zihan Wang，发件人就是这个 Outlook 账号。' +
      '已知联系人（to 字段要填完整邮箱）：Yibo Xu / Yibo.Xu26 / yibo.xu26 = Yibo.Xu26@student.xjtlu.edu.cn；我自己 / Zihan = zihan.wang2604@student.xjtlu.edu.cn。' +
      '例如用户说「给 Yibo.Xu26 发邮件告诉他我们明天下午开会」，就把 to 设为 Yibo.Xu26@student.xjtlu.edu.cn，并写一封格式完整、得体的英文邮件。' +
      '用户要求英文（或邮件场景默认）时，正文要写完整、自然的英文，并符合正式邮件格式：称呼、清晰的正文段落、结尾敬语、落款。' +
      '把「明天」这类相对日期按当前时间换算成具体日期（如今天是 2026-12-10，明天就写 11 December 2026），保留 afternoon 但要锚定到该日期。' +
      '主题要清晰明确。落款默认用 Zihan Wang，除非用户另有交代。',

    learning:
      '西浦 Learning Mall（core.xjtlu.edu.cn）相关请求一律用 learning_* 工具，绝不要用 web_search。' +
      '需要先登录时调用 learning_login：它会打开窗口让用户自己手动登录，BugBot 不接收、不保存密码；已登录时会直接返回成功。' +
      '用户说「下载我 AI 课程 Lecture 的 PPT」时，调用 learning_download，并从用户原话里原样提取 course（如 AI、AIP403TC）和 keyword（如 Lecture、PPT）；用户给了作业链接或 id（如 66249、52120）就直接传 url/id。文件保存到「下载/BugBot Learning Mall」。' +
      '用户说「总结 AIP402TC 的学习内容」「帮我复习某门课」「读一下我们学校的材料告诉我重点」时，必须调用 learning_materials，course 和 keyword 都从用户原话里原样提取；它会自己进 Learning Mall 读课程页、PPT/PDF/Word 课件和网页正文，不需要用户先下载、也不需要用户再发链接。绝不能回答「我需要先看到材料」或「你把课程链接发我」。' +
      '拿到 learning_materials 的返回文字后，只依据这些材料总结：给出知识点框架、重点，再给一个简短复习计划；材料里没有的内容不要编。' +
      '用户问「还有什么作业没提交」时，调用 learning_assignments，可带 course 过滤（如 AIP403TC）；它返回未提交作业、截止日期和 Moodle 原文剩余时间（如「9 days 7 hours remaining」），回复时必须原样带上这段剩余时间。' +
      '用户举例提过的作业页 id 是 66249、52120；提到它们就传 id，但不要只查这两个，默认是扫描全部课程。',

    music:
      '听音乐用 play_music：target=music 时先试音乐 App，播不了就自动降级用 Safari 打开哔哩哔哩（免登录、无需 VIP）；默认 target=browser 也是 Safari 打开哔哩哔哩。都由用户点播放，不自动出声。' +
      '重要分流：play_music 只用于真正的音乐/歌曲/乐曲。动画、电视剧、电影、短视频（如蜡笔小新）不是音乐，不要用 play_music，要用 web_search 在 Safari 里搜索，让用户在 Safari 里点开观看。' +
      '务必从用户的话里原样提取「人名」和「歌名」两样：例如「我想听葡萄柚的香榭丽舍」= artist「葡萄柚」+ song「香榭丽舍」，「听巴赫的G弦上的咏叹调」= artist「巴赫」+ song「G弦上的咏叹调」。' +
      '用户提到谁就填谁（卡拉扬、巴赫、莫扎特、葡萄柚等），只有完全没提人名才默认「卡拉扬」；绝对不能写死人名或歌名，用户说了什么就原样填什么。'
  };

  function isEmailRequest(text) {
    return /邮件|电邮|email|outlook|发信|写封|写信|收件人|收件箱|来信|Yibo|zihan\.wang/i.test(String(text || ''));
  }

  /* 模型偶尔只把邮件正文写在聊天里而不调用 email_compose。
     从它自己的回复里解析出 to/subject/body，再补一次真正的起草，
     保证用户一定会看到确认条和草稿窗口，不会出现“说了却没做”。 */
  function parseEmailDraft(text) {
    const s = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!s) return null;
    let to = '', subject = '';
    const bodyLines = [];
    const lines = s.split('\n');
    const hasQuote = lines.some((l) => /^\s*>/.test(l));
    const clean = (v) => String(v || '').replace(/^\*+|\*+$/g, '').replace(/^`+|`+$/g, '').trim();
    for (const raw of lines) {
      const line = raw.trim();
      let m = line.match(/^\*{0,2}(?:收件人|收件者|To|Recipient)\*{0,2}\s*[:：]\s*(.+)$/i);
      if (m) { to = clean(m[1]); continue; }
      m = line.match(/^\*{0,2}(?:主题|Subject|Title)\*{0,2}\s*[:：]\s*(.+)$/i);
      if (m) { subject = clean(m[1]); continue; }
      if (/^```/.test(line)) continue;
      if (!hasQuote && /^(日期已锚定|格式按|确认无误|邮件已|已起草|草稿已)/.test(line)) continue;
      let content = line;
      if (hasQuote) {
        const q = line.match(/^>\s?(.*)$/);
        if (!q) continue;
        content = q[1];
      }
      bodyLines.push(content.replace(/\s+$/, ''));
    }
    while (bodyLines.length && !bodyLines[0]) bodyLines.shift();
    while (bodyLines.length && !bodyLines[bodyLines.length - 1]) bodyLines.pop();
    const body = bodyLines.join('\n').trim();
    if (!to || !body) return null;
    return { to, subject, body };
  }

  function selectModules(text) {
    const s = String(text || '');
    const has = (re) => re.test(s);
    const out = [];
    if (has(/feed|收件码|传文件|发.{0,8}文件|发给|B9WMKF|[A-Z0-9]{6}/i)) out.push('feed');
    if (has(/邮件|电邮|email|outlook|发信|写封|Yibo|zihan\.wang/i) || isEmailRequest(s)) out.push('email');
    if (has(/learning\s*mall|core\.xjtlu|西浦|学校|课程|作业|lecture|ppt|课件|复习|总结|学习|AIP\d|未提交|讲义|材料/i)) out.push('learning');
    if (has(/音乐|听|歌|曲|song|music|bili|播放|动画|蜡笔小新|视频|电视剧|电影/i)) out.push('music');
    return out;
  }

  function systemPrompt(lang, now, userText) {
    const dict = lang === 'en' ? MODULES_EN : MODULES_ZH;
    const base = lang === 'en' ? baseEn(now) : baseZh(now);
    const picked = selectModules(userText);
    /* 传了用户话语但没命中任何领域模块（如普通闲聊「你好」）时，只发基础指令：
       旧实现此时回退到全量模块，导致普通对话反而携带全部领域提示词、token 最高、响应最慢。
       完全不传 userText 时（工具内省等旧调用）仍加载全量，保持兼容。 */
    const keys = picked.length ? picked : (userText ? [] : Object.keys(dict));
    return base + keys.map((k) => dict[k]).join('');
  }

  function recentUserText(messages) {
    return (messages || []).slice(-6)
      .filter((m) => m && m.role === 'user')
      .map((m) => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''))
      .join(' ');
  }

  /* 旧轮次工具结果压缩：课程材料原文只保留最近一轮完整版，避免每轮重复几十 KB。 */
  function digestResult(name, result) {
    if (!result || typeof result !== 'object') return result;
    const text = String(result.text || '');
    if (text.length <= 700) return result;
    const digest = { ok: result.ok };
    for (const k of ['error', 'count', 'pages', 'chars', 'truncated', 'destination', 'to', 'subject', 'url', 'name']) {
      if (result[k] !== undefined) digest[k] = result[k];
    }
    if (Array.isArray(result.files)) {
      digest.files = result.files.map((f) => (f && f.name) ? f.name : String(f));
    }
    if (name === 'learning_materials') {
      digest.text = '（课程材料原文已省略以节省 token；请基于前文已生成的要点继续，不要重复输出全文。）';
    } else {
      digest.text = text.slice(0, 500) + '…（旧结果已压缩）';
    }
    return digest;
  }

  /* callModel(messages, tools) -> Promise<{ content, tool_calls }>
     executeTool(name, args, ctx) -> Promise<{ ok, ... }>
     requestApproval(name, args) -> Promise<boolean>  只有 medium/high 会调用
     emit(event) 可选：向 UI 推送进度 */
  async function run(opts) {
    const {
      messages = [], lang = 'zh', now = new Date().toISOString(),
      callModel, executeTool, requestApproval, emit = () => {}, ctx = {}
    } = opts;

    if (typeof callModel !== 'function') throw new Error('callModel required');
    if (typeof executeTool !== 'function') throw new Error('executeTool required');

    const convo = messages.slice();
    const steps = [];
    const toolMeta = new Map();
    let keepFullIds = new Set();
    let finalText = '';

    /* 兜底：用户明确要写邮件，但模型只在聊天里输出了邮件文字、没调用工具时，
       用模型自己写的内容补一次真正的起草（仍需用户确认，绝不自动发送）。 */
    async function forceEmailDraftFromText(replyText) {
      if (!isEmailRequest(recentUserText(messages))) return false;
      if (steps.some((s) => s && s.name === 'email_compose')) return false;
      const args = parseEmailDraft(replyText);
      if (!args) return false;
      let approved = true;
      if (typeof requestApproval === 'function') {
        const tool = ToolRegistry.getTool('email_compose');
        try { approved = !!(await requestApproval('email_compose', args, (tool && tool.risk) || 'medium')); }
        catch (_) { approved = false; }
      }
      if (!approved) {
        emit({ type: 'approval-result', name: 'email_compose', approved: false });
        return true;
      }
      let result;
      try { result = await executeTool('email_compose', args, ctx); }
      catch (e) { result = { ok: false, error: (e && e.message ? e.message : String(e)) }; }
      if (!result || typeof result !== 'object') result = { ok: true, text: String(result) };
      steps.push({ name: 'email_compose', args, result });
      emit({ type: 'tool', name: 'email_compose', args, result });
      return true;
    }

    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (round > 0) {
        for (let i = 0; i < convo.length; i++) {
          const msg = convo[i];
          if (!msg || msg.role !== 'tool' || keepFullIds.has(msg.tool_call_id)) continue;
          const meta = toolMeta.get(msg.tool_call_id);
          if (!meta) continue;
          convo[i] = { ...msg, content: JSON.stringify(digestResult(meta.name, meta.result)) };
        }
      }

      const payload = [{ role: 'system', content: systemPrompt(lang, now, recentUserText(messages)) }].concat(convo);
      let reply;
      try {
        reply = await callModel(payload, ToolRegistry.openAiTools());
      } catch (e) {
        emit({ type: 'error', message: '模型调用失败：' + (e && e.message ? e.message : String(e)) });
        return { ok: false, error: 'MODEL_ERROR', steps, reply: '' };
      }

      const calls = (reply && reply.tool_calls) || [];
      const content = (reply && reply.content) || '';
      const currentToolIds = [];

      // 没有工具调用：本轮文字即最终答复（邮件场景做确定性兜底）
      if (!calls.length) {
        finalText = content;
        await forceEmailDraftFromText(finalText);
        break;
      }

      // 把助手的工具调用原样回灌，保持 OpenAI 兼容上下文
      convo.push({
        role: 'assistant',
        content: content || null,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: {
            name: c.function && c.function.name,
            arguments: c.function && c.function.arguments
          }
        }))
      });

      for (const call of calls) {
        if (steps.length >= MAX_STEPS) break;
        const name = call.function && call.function.name;
        let parsed;
        try {
          parsed = JSON.parse((call.function && call.function.arguments) || '{}');
        } catch (_) {
          parsed = {};
        }
        const checked = ToolRegistry.validateArgs(name, parsed);
        const tool = ToolRegistry.getTool(name);

        if (!checked.ok) {
          const result = { ok: false, error: checked.error };
          steps.push({ name, args: parsed, result, skipped: true });
          convo.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
          toolMeta.set(call.id, { name, result });
          currentToolIds.push(call.id);
          emit({ type: 'tool', name, result, skipped: true });
          continue;
        }

        // 分级确认：low 直接执行；medium/high 必须先拿到用户同意
        const needApproval = tool && tool.risk !== 'low';
        let approved = true;
        if (needApproval) {
          emit({ type: 'approval-request', name, args: checked.args, risk: tool.risk, toolCallId: call.id });
          try {
            approved = typeof requestApproval === 'function'
              ? !!(await requestApproval(name, checked.args, tool.risk))
              : true;
          } catch (_) { approved = false; }
          emit({ type: 'approval-result', name, approved });
        }

        if (!approved) {
          const result = { ok: false, canceled: true, error: '用户取消了此操作' };
          steps.push({ name, args: checked.args, result, skipped: true });
          convo.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
          toolMeta.set(call.id, { name, result });
          currentToolIds.push(call.id);
          emit({ type: 'tool', name, result, skipped: true });
          continue;
        }

        emit({ type: 'tool-start', name, args: checked.args });
        let result;
        try {
          result = await executeTool(name, checked.args, ctx);
        } catch (e) {
          result = { ok: false, error: (e && e.message ? e.message : String(e)) };
        }
        if (!result || typeof result !== 'object') result = { ok: true, text: String(result) };

        steps.push({ name, args: checked.args, result });
        convo.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
        toolMeta.set(call.id, { name, result });
        currentToolIds.push(call.id);
        emit({ type: 'tool', name, args: checked.args, result });
      }

      keepFullIds = new Set(currentToolIds);
      if (steps.length >= MAX_STEPS) {
        finalText = lang === 'en' ? 'I reached the step limit and stopped here.' : '的步骤有点多了，我先停在这里。';
        break;
      }
    }

    return { ok: true, reply: finalText, steps };
  }

  const api = { run, MAX_ROUNDS, MAX_STEPS, systemPrompt, selectModules, digestResult, recentUserText, isEmailRequest, parseEmailDraft };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugAgentRunner = api;
})(typeof window !== 'undefined' ? window : globalThis);
