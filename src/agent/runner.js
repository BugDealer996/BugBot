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

  let Contacts = null;
  try { Contacts = (typeof module !== 'undefined' && module.exports) ? require('./contacts') : global.BugBotContacts; } catch (_) {}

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

  function sandboxLine(lang, on) {
    if (!on) return '';
    return lang === 'en'
      ? ' SANDBOX MODE IS ON: every tool call is simulated only — no real files are written, no app is opened, no email is drafted or sent, no mailbox or course site is accessed. Always tell the user this was a sandbox preview and nothing was actually saved, opened, sent or downloaded.'
      : ' 沙盒模式已开启：所有工具调用都只做模拟——不写文件、不开应用、不起草或发送邮件、不访问邮箱或课程网站。回复时必须说明这是沙盒预览，没有真实保存、打开、发送或下载。';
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
      'Sign with "Zihan Wang" unless told otherwise. ' +
      'TOP PRIORITY: when the user says "send the article/file/report to <someone>" and that someone is an email address or a known contact (e.g. yibo.xu26, chenwei.li26, Yibo.Xu26), this is ALWAYS email: call email_compose directly with the full email in to and the ENTIRE article/file content in the body so the recipient can read it. ' +
      'NEVER ask "Feed or email?", "what is the recipient code?", or "which option?" — NEVER claim attachments are impossible; put the content in the body instead. email_compose saves the content as a PDF and automatically attaches it in the Outlook Web compose window; only if auto-attach fails, tell the user to drag the PDF selected in Finder into the mail. ' +
      'Only use Feed when the user explicitly says Feed / transfer-file / recipient-code or gives a 6-character code like B9WMKF; an email address or contact always means email, with no further confirmation. ' +
      'Once the body contains the full content, just reply briefly "Drafted the email to X — please review and press Send"; do NOT repeat the whole article in chat. ',

    learning:
      'For XJTLU Learning Mall (core.xjtlu.edu.cn) requests: use the learning_* tools, NEVER web_search. ' +
      'If login is needed, call learning_login first: it opens a window where the USER signs in manually; BugBot never receives or stores the password. ' +
      'For "download my AI course Lecture PPT": call learning_download with course and keyword extracted from exactly what the user said (e.g. course="AI" / "AIP403TC", keyword="Lecture" / "PPT"); if the user gave an assignment URL or id (e.g. id 66249 or 52120), pass url/id directly. It saves files to ~/Downloads/BugBot Learning Mall. ' +
      'For "summarize / review / study AIP402TC" or any request to read school course materials: call learning_materials with course and keyword taken from the user\'s own words. It opens the Learning Mall course pages, reads PPT/PDF/Word attachments and page text itself — NEVER ask the user to download files first or to paste a course link, and NEVER say you cannot see the materials. ' +
      'For "summarize everything I learned this year / all my courses / full review" or when the user says they want complete content and do not mind waiting: call learning_materials with deep=true and NO course/keyword filter so it scans ALL courses and every attachment (much slower but far more complete). ' +
      'After learning_materials returns, write the summary ONLY from the returned text: give a clear, thorough knowledge outline, key points and a short review plan. Do not invent content that is not in the returned materials. ' +
      'For "what assignments are not submitted": call learning_assignments, optionally with course (e.g. AIP403TC). It returns unsubmitted items with the Moodle deadline and exact remaining text like "9 days 7 hours remaining" — quote that remaining text in your reply. ' +
      'Example assignment pages the user mentioned: id 66249, id 52120. Use them when referenced, but do not limit discovery to only these two. ',

    document:
      'MANDATORY: whenever the user asks to write/draft/create a plan, report, document, article, summary, outline or similar long text AND to save/export it as a file (PDF, Word, Markdown) — e.g. "write me a weight-loss plan and save as PDF" — you MUST call write_report with format="pdf" (or "docx"/"md" as requested), a clean title, and the COMPLETE content in the content field. ' +
      'NEVER answer with only the article text in chat, and NEVER claim "I cannot generate/save PDF" or invent a fake download path — write_report really creates the file. After it returns, briefly tell the user the file was saved to the returned path; do NOT repeat the entire content in chat. ' +
      'Meeting/notes/summary requests that say "save"/"export"/"as PDF"/"as Word" also use write_report. ',

    music:
      'For MUSIC (songs, symphonies, a composer\'s work): use play_music with kind="music". It opens a play-count-sorted search in Safari (most-played first) plus an all-web search link; the user presses play. ' +
      'ALWAYS extract BOTH the artist and the song title exactly as the user said them — e.g. "I want to hear 葡萄柚的香榭丽舍" means artist="葡萄柚", song="香榭丽舍"; "Karajan Blue Danube" means artist="Karajan", song="Blue Danube". ' +
      'Put whatever artist the user named (Karajan, Bach, Mozart, 葡萄柚, etc.) into artist, and whatever song they named into song. ' +
      'Only default artist to Karajan when the user named no one; only leave song empty when they named no song. Never hardcode an artist or song. ' +
      'For ANY VIDEO / movie / TV series / cartoon / documentary the user names: ALSO use play_music with kind="video" and title=the EXACT title from the user\'s own words (whatever they say — a film, a series, a show; never reuse an example title). It searches "<title> 在线观看" in Safari so whichever platform can play it (Bilibili/Tencent/iQiyi/Youku) can be clicked. ' +
      'CRITICAL: title/song/artist must be copied EXACTLY from what the user just said — if they say "我想看西部世界" set title="西部世界", if "看纸牌屋" set title="纸牌屋". Never hardcode a sample title into the tool call. ' +
      'Any "我想看/我要看/我想听/播放" intent to watch or listen MUST call play_music — never just print a URL in chat. ' +
      'CRITICAL: NEVER claim you already opened anything or say "I cannot play audio / please click it yourself" in your own words. Only the play_music tool opens the browser. Just call the tool and let its result be the answer. ' +
      'HONESTY: play_music opens ONE Bilibili play-count-sorted page; other platforms (NetEase / Apple Music / Tencent / iQiyi / Youku) are only links inside its receipt — they are NOT opened or searched. NEVER claim you searched "all music platforms", and never list platforms you did not actually open. Say only "opened Bilibili results, other platform links below". ',

    dev:
      'For building/developing games, apps, programs or any code task: work in a real closed loop, do NOT just dump code in chat. ' +
      'Step 1: write the code with write_code (or put the full program in run_code). ' +
      'Step 2: call run_code to actually EXECUTE it in the isolated workspace and read exitCode/stdout/stderr. ' +
      'Step 3: if there is an error, fix the code and run again — repeat until it runs clean. ' +
      'Step 4: call run_tests to generate and run BLACK-BOX tests (entry point in/out behavior) AND WHITE-BOX tests (internal functions, boundary conditions, assertions). ' +
      'Step 5: if tests fail, fix the code OR the tests and rerun until all pass, then briefly report what was built, how it was tested and the pass result. ' +
      'run_code/run_tests only allow language=javascript or python3 and run inside the isolated bugbot/dev-workspace — never reference desktop/documents/system paths. ' +
      'Never claim "I cannot run code" or "I cannot write tests" — the tools really execute. '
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
      '主题要清晰明确。落款默认用 Zihan Wang，除非用户另有交代。' +
      '最高优先级——用户说「把文章/文件/报告发给某人」且对方是邮箱地址或已知联系人（如 yibo.xu26、chenwei.li26、Yibo.Xu26）：这一定是发邮件，直接调用 email_compose，to 填完整邮箱，把要发的文章/文件【全文】完整写进 body 正文（对方打开邮件即可读到）。' +
      '绝对不要反问「用 Feed 还是邮件」「收件码是多少」「你选哪个」，也不要说「没法挂附件」——内容直接进正文即可送达；email_compose 会把正文另存成 PDF，并优先在 Outlook 网页版撰写窗里自动挂为附件；只有自动挂载失败时才提示用户把访达中选中的 PDF 拖进邮件，不要让用户自己去研究怎么挂附件。' +
      '只有当用户明确说「Feed / 传文件 / 收件码」或给出 6 位收件码（如 B9WMKF）时才走 Feed；给了邮箱或联系人一律走邮件，不再确认。' +
      '邮件正文已含全文时，简短回复「已写好发给 X 的邮件，请核对后点发送」即可，不要再复述整篇文章。',

    learning:
      '西浦 Learning Mall（core.xjtlu.edu.cn）相关请求一律用 learning_* 工具，绝不要用 web_search。' +
      '需要先登录时调用 learning_login：它会打开窗口让用户自己手动登录，BugBot 不接收、不保存密码；已登录时会直接返回成功。' +
      '用户说「下载我 AI 课程 Lecture 的 PPT」时，调用 learning_download，并从用户原话里原样提取 course（如 AI、AIP403TC）和 keyword（如 Lecture、PPT）；用户给了作业链接或 id（如 66249、52120）就直接传 url/id。文件保存到「下载/BugBot Learning Mall」。' +
      '用户说「总结 AIP402TC 的学习内容」「帮我复习某门课」「读一下我们学校的材料告诉我重点」时，必须调用 learning_materials，course 和 keyword 都从用户原话里原样提取；它会自己进 Learning Mall 读课程页、PPT/PDF/Word 课件和网页正文，不需要用户先下载、也不需要用户再发链接。绝不能回答「我需要先看到材料」或「你把课程链接发我」。' +
      '用户说「总结我今年/这一学期学的所有内容」「全部课程都总结」「要完整、不怕时间长」时，调用 learning_materials 传 deep=true，且不传 course/keyword，让它扫描全部课程和全部课件（会慢很多，但最完整）。' +
      '拿到 learning_materials 的返回文字后，只依据这些材料总结：给出尽量完整的知识点框架、重点，再给一个简短复习计划；材料里没有的内容不要编。' +
      '用户问「还有什么作业没提交」时，调用 learning_assignments，可带 course 过滤（如 AIP403TC）；它返回未提交作业、截止日期和 Moodle 原文剩余时间（如「9 days 7 hours remaining」），回复时必须原样带上这段剩余时间。' +
      '用户举例提过的作业页 id 是 66249、52120；提到它们就传 id，但不要只查这两个，默认是扫描全部课程。',

    document:
      '强制要求：只要用户要求「写/起草/生成/制定一份计划、报告、方案、文档、文章、总结、大纲」等较长内容，并且要保存/导出成文件（PDF、Word、Markdown），例如「帮我写一份减肥计划，保存为PDF」，就必须调用 write_report：format 按用户要求填 pdf / docx / md，title 填一个简洁的文件名，content 填【完整正文】。' +
      '绝不能只在聊天里输出正文就完事，也绝不能说「我无法生成/保存 PDF」或编一个假的下载路径——write_report 会真的把文件写到本机。工具返回后，简短告诉用户文件已保存到返回的路径即可，不要在聊天里复述整篇内容。' +
      '用户说「把会议记录/笔记/总结保存成 PDF/Word、导出成文件」时同样走 write_report。' ,

    music:
      '【音乐】听歌曲/交响曲/某作曲家作品用 play_music，kind="music"：在 Safari 打开【按播放量从高到低排序】的结果（最火的排最上面），并附全网搜索链接，用户点第一条就能播放。' +
      '【影视】用户说出的【任意】电影/电视剧/动画/纪录片（不管什么名字）都用 play_music，kind="video"，title 必须【原样填用户自己说的那个片名】：会在 Safari 搜「片名 在线观看」，B站/腾讯/爱奇艺/优酷哪个平台能播就点哪个，并附 B站直达。' +
      '最关键：title 绝不能照抄示例或写死，用户说「我想看西部世界」就填「西部世界」，说「看纸牌屋」就填「纸牌屋」，说「放跟踪」就填「跟踪」——用户说哪个片名就填哪个。' +
      '最重要：凡是「我想看/我要看/我想听/播放某作品」的意图，一律【调用 play_music 工具真实打开】，绝不能自己编一句"我已打开哔哩哔哩…"或"我无法直接播放音频，请你自己点"之类的假话——只有工具才会真正打开浏览器，你直接把工具的返回结果当成回答即可。' +
      '诚实边界：play_music 只打开【哔哩哔哩一个】按播放量排序的结果页，网易云/Apple Music/腾讯/爱奇艺/优酷只是回执里的链接，并没有被打开或检索过。绝不能说"已检索所有平台/全网"，也绝不能列举你并没打开的平台；尤其不要再提 QQ 音乐。只能照实说"已在哔哩哔哩打开结果，其他平台链接在下面"。' +
      '务必从用户的话里原样提取「人名」和「歌名」两样：例如「我想听葡萄柚的香榭丽舍」= artist「葡萄柚」+ song「香榭丽舍」，「听巴赫的G弦上的咏叹调」= artist「巴赫」+ song「G弦上的咏叹调」。' +
      '用户提到谁就填谁（卡拉扬、巴赫、莫扎特、葡萄柚等），只有完全没提人名才默认「卡拉扬」；绝对不能写死人名或歌名，用户说了什么就原样填什么。',

    dev:
      '开发游戏/应用/程序/任何代码任务时必须走真实闭环，绝不能只在聊天里贴一段代码就完事：' +
      '第一步用 write_code 把代码写好（或把完整程序放进 run_code）；' +
      '第二步调用 run_code 在隔离目录里【真正运行】，看退出码、标准输出和错误输出；' +
      '第三步若有报错就改代码再跑，反复直到能正常运行；' +
      '第四步调用 run_tests 为自己写的代码生成并运行【黑盒测试】（只调入口、验证输入输出）和【白盒测试】（针对内部函数、边界条件做断言）；' +
      '第五步测试没过就改代码或改测试再跑，直到全部通过后，简短汇报做了什么、怎么测的、结果如何。' +
      'run_code/run_tests 只允许 language 为 javascript 或 python3，且只在 bugbot/dev-workspace 隔离目录里运行，绝不能引用桌面/文档/系统目录。' +
      '绝不能说「我无法运行代码」「我无法写测试」——这些工具是真的会执行的。'
  };

  function isEmailRequest(text) {
    return /邮件|电邮|email|outlook|发信|写封|写信|收件人|收件箱|来信|Yibo|zihan\.wang|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(String(text || ''));
  }

  /* 开发/调试/测试任务：这类任务本地 14B 上下文装不下完整代码，必须走 API。
     命中时若无 API，主进程会明确提示，不降级到本地硬撑出残缺代码。 */
  function isDevTask(text) {
    return /(开发|写(一个|个|款|套)?|做(一个|个|款)?|实现|编(写|程)|生成).{0,8}(游戏|程序|软件|应用|app|网站|网页|脚本|代码|小程序|工具)/i.test(String(text || ''))
      || /(游戏|程序|软件|应用|网站|脚本|代码).{0,10}(开发|编写|实现|写好|做出来|生成)/i.test(String(text || ''))
      || /(调试|debug|修(复|好)?bug|找bug|查bug|跑测试|跑一下代码|运行(这段|一下)?代码|单元测试|黑白盒测试|测试用例|写测试)/i.test(String(text || ''))
      || /(帮我|请)?(写|做|生成)(一段|个|份)?(代码|函数|脚本|算法)/i.test(String(text || ''));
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
    // 兜底废话绝不能作为邮件正文
    if (isFillerReply(body)) return null;
    return { to, subject, body };
  }

  function isDocumentRequest(text) {
    return /(写|生成|起草|制定|做)\s*(一?份|个|篇)?\s*[^。！？]{0,12}(计划|报告|方案|文档|文章|总结|大纲|简历|记录|笔记)/i.test(String(text || ''))
      || /保存\s*(为|成)?\s*(pdf|word|docx|md|markdown|文件)|导出\s*(为|成)?\s*(pdf|word|docx|文件)|(存|导出|生成)\s*成\s*(pdf|word|文件)|as\s*(a\s*)?(pdf|word|docx|file)/i.test(String(text || ''));
  }

  /* 从【当前轮】用户话里识别「想听/想看某作品」的媒体意图，供确定性兜底用。
     只看当前轮、不看历史，避免把上一轮的媒体请求串到这一轮。
     返回 { kind:'music'|'video', artist, song, title } 或 null。 */
  function mediaIntentFromUserText(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    const watch = /(我想看|我要看|想看|要看|看一?部|看个|看集|放一?部|放个|放一?集|看剧|追剧|看电影|看电影|电视剧|剧集|纪录片|动画片|动漫)/.test(s);
    const listen = /(我想听|我要听|想听|要听|听一?首|听点|听歌|听|音乐|歌曲|曲子|交响|古典|钢琴曲|小提琴)/.test(s)
      && !/听说|听取意见|听证|听众|收听率/.test(s);
    if (!watch && !listen) return null;
    // 书名号里的作品名优先；否则清洗整句
    let name = '';
    const q = s.match(/[《<]([^》>]{1,40})[》>]/);
    if (q) name = q[1].trim();
    if (!name) {
      name = s
        .replace(/^(帮我|请|我想|我要|我|能不能|可以|麻烦|给我|帮忙)\s*/i, '')
        .replace(/^(想看|要看|想听|要听|听|看|播放|放|来|搜|搜索|找|播)\s*(一(首|部|集|曲|个)|个|首|部|集)?\s*/i, '')
        .replace(/(的音乐|的曲子|的歌|的歌曲|的视频|的电影|的动画|的电视剧|的纪录片|在线观看|播放|听歌|试听|好听的|好看的|给大家听|给我听)$/i, '')
        .replace(/[，。！？~～\s]+$/i, '')
        .trim();
    }
    // 泛词不算作品名，避免"我想听音乐"这类空意图误触发
    if (!name || /^(音乐|歌曲|歌|曲子|曲|视频|电影|电视|剧|动画|纪录片|一些|一点|那个|这个)$/i.test(name)) return null;
    if (watch && !listen) return { kind: 'video', title: name };
    // 音乐：「巴赫的G弦上的咏叹调」→ artist=巴赫, song=G弦上的咏叹调；
    //       「莫扎特的曲子」→ artist=莫扎特（曲子是泛指，不作歌名）。
    const de = name.match(/^(.{1,12}?)的(.{1,30})$/);
    if (de) {
      const artist = de[1].trim();
      const rest = de[2].trim();
      const generic = /^(曲子|歌|歌曲|音乐|曲|乐章|作品|交响曲|经典)$/.test(rest);
      return { kind: 'music', artist, song: generic ? '' : rest };
    }
    return { kind: 'music', artist: name, song: '' };
  }

  /* 模型只把报告正文写在聊天里、没调用 write_report 时的兜底：
     从它自己的回复里取出标题与正文，补一次真正的写文件（仍需用户确认）。 */
  function parseReportFromText(text, userText) {
    const s = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!s) return null;
    // 去掉模型常见的"我无法生成…"声明行与纯说明行，只留正文
    const lines = s.split('\n').filter((l) => !/^\s*(我无法|抱歉|我不能直接|下面(是|是直接)|可以的[，,]?\s*这是|以下是可直接)/.test(l.trim()));
    let title = '';
    const ut = String(userText || '');
    const tm = ut.match(/[^。！？\s]{1,20}(计划|报告|方案|文档|文章|总结|大纲|简历)/);
    if (tm) {
      title = tm[0]
        .replace(/^(帮我|请|麻烦|给我|帮忙|你)/, '')
        .replace(/^(写|生成|起草|制定|做|来)(一份|一个|一篇|个|份)?/, '')
        .replace(/^(一份|一个|一篇)/, '')
        .trim() || tm[0];
    }
    // 正文优先取 markdown 标题：# xxx / 「12 周减肥计划」这类加粗标题
    const hm = s.match(/^#{1,3}\s+(.+)$/m) || s.match(/^\*{0,2}([^*。\n]{2,30})\*{0,2}\s*$/m);
    if (!title && hm) title = String(hm[1]).trim();
    if (!title) title = 'BugBot 报告';
    const content = lines.join('\n').trim();
    if (content.length < 20) return null;
    // 文件类型：用户要求 pdf 优先 pdf，否则 docx
    let format = 'docx';
    if (/pdf/i.test(ut)) format = 'pdf';
    else if (/markdown|\bmd\b/i.test(ut)) format = 'md';
    return { title, content, format, openAfter: true };
  }

  /* 从用户话语里解析收件人：优先完整邮箱，其次内置/自定义联系人别名。 */
  function recipientFromUserText(text) {
    const s = String(text || '');
    const mail = s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (mail && Contacts && typeof Contacts.resolveContact === 'function') return Contacts.resolveContact(mail[0]);
    if (mail) return mail[0];
    if (!Contacts || typeof Contacts.resolveContact !== 'function') return null;
    // 逐个候选别名尝试（长别名优先，避免「我」误命中）
    const aliases = ['yibo.xu26', 'yiboxu26', 'Yibo.Xu26', 'yibo', '徐一博',
      'chenwei.li26', 'chenweili26', 'chenwei', 'zihan.wang2604'];
    for (const a of aliases) {
      if (s.toLowerCase().includes(a.toLowerCase())) return Contacts.resolveContact(a);
    }
    return null;
  }

  /* 模型既没调工具、回复里也没有「收件人/主题/正文」结构时，
     用用户话语里的收件人 + 模型回复正文，勉强补一次起草，确保撰写窗一定弹出。 */
  /* 识别「兜底废话」：本地模型没真干活时回的固定话术。
     绝不能把这类话当成邮件正文/报告内容写进文件——否则用户收到的是
     「这个我还不太懂呢～不过插入 API…」这种垃圾（真实 bug）。 */
  function isFillerReply(text) {
    return /(这个我还不太懂|插入\s*API|insert.*api|我无法直接|我不能[^。\n]{0,8}(发送|播放)|尚未播放|没配.*api|not sure about that|with an API inserted)/i.test(String(text || ''));
  }

  /* 从用户当前话语里提炼邮件意图：去掉「发邮件给 xxx / 告诉他说」这类外壳，
     留下真正要传达的内容当正文。用于模型只回兜底废话时的内容兜底。 */
  function intentFromUserText(userText, to) {
    let s = String(userText || '').trim();
    // 去掉收件人邮箱与常见动词外壳
    if (to) s = s.split(to).join(' ');
    s = s.replace(/^(帮我|请|麻烦|给我|帮忙|你)?\s*(发|写封|写一封|起草|回复|回信|寄)\s*(封)?\s*(邮件|电邮|email)?\s*(给|to)?\s*/i, '');
    s = s.replace(/^(告诉|跟|给)\s*(他|她|他们|对方|[^\s，,：:]{1,12})?\s*(说|一声)?\s*[:：,，]?\s*/i, '');
    s = s.replace(/^(说|告诉他|请转告|内容为|正文是)\s*[:：]?\s*/i, '');
    s = s.trim();
    return s;
  }

  function parseEmailLoose(replyText, userText) {
    // 必须出现明确的「发信」动作，避免「yibo 成绩怎么样」这类只提到人的话误弹撰写窗
    if (!/(发|寄|写封|写一封|起草|回复|回信|发给|发送至|send|reply)/i.test(String(userText || ''))) return null;
    const to = recipientFromUserText(userText);
    if (!to) return null;
    let body = String(replyText || '').trim();
    // 兜底废话或"我无法"元话语 → 一律不作为正文，改从用户当前话语提炼真实意图
    if (isFillerReply(body)) body = '';
    if (body) body = body.replace(/^\s*(好的|收到|我来|我无法[^。\n]*[。\n]?|抱歉[^。\n]*[。\n]?|已(帮你|为你)?)/, '').trim();
    if (!body) {
      const intent = intentFromUserText(userText, to);
      // 用一句自然的话承接用户意图，避免出现空正文或原样倒带整句指令
      body = intent
        ? ('你好，' + intent.replace(/[。！？]+$/, '') + '。')
        : String(userText || '').trim();
    }
    const sm = String(userText || '').match(/主题\s*[:：]?\s*([^\n，。]{2,40})/);
    let subject = sm ? sm[1].trim() : '';
    if (!subject) {
      const intent = intentFromUserText(userText, to).replace(/[。！？，,]+$/, '');
      subject = intent.length >= 2 && intent.length <= 40 ? intent : 'BugBot 邮件';
    }
    return { to, subject, body: body.slice(0, 8000) };
  }

  function selectModules(text) {
    const s = String(text || '');
    const has = (re) => re.test(s);
    const out = [];
    /* Feed 只在明确出现 Feed/收件码/6 位码或「传文件/发送文件」这类传输动词时加载。
       不能因为「发给/发给某人」就加载：用户说「把文章发给 yibo.xu26」是发邮件，
       给了邮箱或已知联系人时一律走 email，绝不能追问收件码或让用户在两者间选择。 */
    if (has(/feed|收件码|传文件|传输文件|B9WMKF|\b[A-Z0-9]{6}\b/i)) out.push('feed');
    if (has(/邮件|电邮|email|outlook|发信|写封|Yibo|zihan\.wang/i) || isEmailRequest(s)) out.push('email');
    if (has(/learning\s*mall|core\.xjtlu|西浦|学校|课程|作业|lecture|ppt|课件|复习|总结|学习|AIP\d|未提交|讲义|材料/i)) out.push('learning');
    /* 媒体意图必须用通用「观看/收听」动作识别，绝不枚举具体片名/歌名——
       用户说「想看跟踪 / 我要看纸牌屋 / 放个西部 world / 听某某的歌」等任意作品，
       都要命中本模块并把片名/歌名原样交给模型提取。写死片名会让模型照抄示例而非取用户原话。 */
    if (has(/音乐|听|歌|曲|song|music|bili|播放|放|动画|视频|电视剧|剧集|电影|纪录片|片源|在线观看|想看|要看|看部|看集|看个|看一|来看|看剧|来部|来一|找.*看|看[\u4e00-\u9fa5A-Za-z0-9·：:]{2,}|watch|movie|film|tv|series|listen|play/i)) out.push('music');
    if (isDevTask(s) || has(/run_code|run_tests|测试用例|白盒|黑盒/i)) out.push('dev');
    /* 文档落盘：写/生成/制定 + 计划/报告/方案/文档/文章等，或明确要保存/导出成文件。
       必须同时出现"写/生成内容"或"保存/导出成文件"的意图，避免普通「总结一下」误命中。 */
    if (has(/(写|生成|起草|制定|做|来)\s*(一?份|个|篇)?\s*[^。！？]{0,12}(计划|报告|方案|文档|文章|总结|大纲|简历|记录|笔记)/i)
      || has(/保存\s*(为|成)?\s*(pdf|word|docx|md|markdown|文件)|导出\s*(为|成)?\s*(pdf|word|docx|文件)|(存|导出|生成)\s*成\s*(pdf|word|文件)|as\s*(a\s*)?(pdf|word|docx|file)/i)) out.push('document');
    return out;
  }

  function systemPrompt(lang, now, userText, sandbox) {
    const dict = lang === 'en' ? MODULES_EN : MODULES_ZH;
    const base = lang === 'en' ? baseEn(now) : baseZh(now);
    const picked = selectModules(userText);
    /* 传了用户话语但没命中任何领域模块（如普通闲聊「你好」）时，只发基础指令：
       旧实现此时回退到全量模块，导致普通对话反而携带全部领域提示词、token 最高、响应最慢。
       完全不传 userText 时（工具内省等旧调用）仍加载全量，保持兼容。 */
    const keys = picked.length ? picked : (userText ? [] : Object.keys(dict));
    return base + sandboxLine(lang, sandbox) + keys.map((k) => dict[k]).join('');
  }

  function recentUserText(messages) {
    return (messages || []).slice(-6)
      .filter((m) => m && m.role === 'user')
      .map((m) => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || ''))
      .join(' ');
  }

  /* 只取「当前这一轮」用户说的话。跨轮兜底（邮件/文档落盘）必须用这个函数，
     绝不能用 recentUserText——否则上一轮的「发邮件给 xxx」会让这一轮的
     「我想听音乐」被误判成发邮件，把收件人和回复内容串到草稿里（真实 bug）。 */
  function currentUserText(messages) {
    const list = messages || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m && m.role === 'user') {
        return typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
      }
    }
    return '';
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

  /* 工具结果回灌给模型前的安全截断：超长文本（尤其 deep 学习的十几万字）
     直接塞进消息会撑爆任何模型的上下文。截断但保留结构字段与全文文件路径，
     让支持长上下文的 API 仍能按路径读取完整内容。 */
  const TOOL_RESULT_CAP = 120000;
  function safeToolContent(result) {
    try {
      const json = JSON.stringify(result);
      if (json.length <= TOOL_RESULT_CAP) return json;
      const short = { ...result };
      if (typeof short.text === 'string' && short.text.length > 20000) {
        const head = short.text.slice(0, 20000);
        const tail = '\n…（中间已省略 ' + (short.text.length - 20000) + ' 字）…\n' + short.text.slice(-4000);
        short.text = head + tail;
      }
      let out = JSON.stringify(short);
      if (out.length > TOOL_RESULT_CAP) {
        // 极端情况：只保留关键字段 + 文件路径，正文全部指向已落盘文件
        const minimal = { ok: short.ok, error: short.error, path: short.path, fullTextPath: short.fullTextPath,
          destination: short.destination, count: short.count, fullChars: short.fullChars,
          truncated: short.truncated, note: '正文过长，完整内容见 fullTextPath/path 指向的本地文件。' };
        out = JSON.stringify(minimal);
      }
      return out;
    } catch (_) { return String(result).slice(0, TOOL_RESULT_CAP); }
  }

  /* callModel(messages, tools) -> Promise<{ content, tool_calls }>
     executeTool(name, args, ctx) -> Promise<{ ok, ... }>
     requestApproval(name, args) -> Promise<boolean>  只有 medium/high 且非沙盒会调用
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
      const userText = currentUserText(messages);
      if (!isEmailRequest(userText)) return false;
      if (steps.some((s) => s && s.name === 'email_compose')) return false;
      let args = parseEmailDraft(replyText);
      if (!args) args = parseEmailLoose(replyText, userText);
      if (!args) return false;
      let approved = true;
      if (!opts.sandbox && typeof requestApproval === 'function') {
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

    /* 兜底：用户明确要写内容并保存成文件，但模型只在聊天里输出了正文、没调用
       write_report 时，用模型自己写的内容补一次真正的写文件（仍需用户确认）。 */
    async function forceReportFromText(replyText) {
      const userText = currentUserText(messages);
      if (!isDocumentRequest(userText)) return false;
      if (steps.some((s) => s && s.name === 'write_report')) return false;
      const args = parseReportFromText(replyText, userText);
      if (!args) return false;
      let approved = true;
      if (!opts.sandbox && typeof requestApproval === 'function') {
        const tool = ToolRegistry.getTool('write_report');
        try { approved = !!(await requestApproval('write_report', args, (tool && tool.risk) || 'medium')); }
        catch (_) { approved = false; }
      }
      if (!approved) {
        emit({ type: 'approval-result', name: 'write_report', approved: false });
        return true;
      }
      let result;
      try { result = await executeTool('write_report', args, ctx); }
      catch (e) { result = { ok: false, error: (e && e.message ? e.message : String(e)) }; }
      if (!result || typeof result !== 'object') result = { ok: true, text: String(result) };
      steps.push({ name: 'write_report', args, result });
      emit({ type: 'tool', name: 'write_report', args, result });
      // 把模型的"我无法生成"式回复替换为如实的成功提示
      if (result.ok && result.path) {
        finalText = lang === 'en'
          ? 'Done — saved to ' + result.path
          : '已写好并保存到：' + result.path;
      } else {
        finalText = result.error ? ('保存失败：' + result.error) : finalText;
      }
      return true;
    }

    /* 兜底：用户明确要听/看某个作品，但模型只在聊天里编了段"我已打开…请你自己点"，
       实际根本没调用 play_music（本地 14B 常见）时，真实补一次打开，并用工具的
       真实回执替换模型编造的"我无法播放/请你自己点"话术。
       注意：网页能否自动出声由浏览器的自动播放策略决定，BugBot 只保证真实打开结果页。 */
    async function forcePlayFromText() {
      const userText = currentUserText(messages);
      const media = mediaIntentFromUserText(userText);
      if (!media) return false;
      if (steps.some((s) => s && s.name === 'play_music')) return false;
      const args = media;
      let result;
      try { result = await executeTool('play_music', args, ctx); }
      catch (e) { result = { ok: false, error: (e && e.message ? e.message : String(e)) }; }
      if (!result || typeof result !== 'object') result = { ok: true, text: String(result) };
      steps.push({ name: 'play_music', args, result });
      emit({ type: 'tool', name: 'play_music', args, result });
      if (result.ok && result.text) finalText = result.text;
      else if (result.error) finalText = '打开失败：' + result.error;
      return true;
    }

    /* 真实 bug：模型已经调用 play_music 并成功打开结果页，却在最后一轮又编出
       「我无法打开网页，请你自己去网易云/QQ音乐/Spotify 搜」——与工具回执自相矛盾，
       还让人以为它检索了全网。这里用工具的真实回执纠正这类否认式话术。 */
    function correctMediaReply() {
      const step = steps.slice().reverse().find((s) => s && s.name === 'play_music' && s.result && s.result.ok && s.result.text);
      if (!step) return false;
      const reply = String(finalText == null ? '' : finalText).trim();
      const denial = /(我无法|我没法|我不能|无法直接播放|不能替你|无法替你|请你自己|你自己(去|动|搜|点|操作)|自己操作|I cannot|I can'?t|I am unable|you (need to|should|can) (search|click|open) it yourself)/i;
      if (!reply || isFillerReply(reply) || denial.test(reply)) {
        finalText = step.result.text;
        return true;
      }
      return false;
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

      const payload = [{ role: 'system', content: systemPrompt(lang, now, recentUserText(messages), opts.sandbox) }].concat(convo);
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

      // 没有工具调用：本轮文字即最终答复（邮件/文档/媒体场景做确定性兜底）
      if (!calls.length) {
        finalText = content;
        await forceEmailDraftFromText(finalText);
        await forceReportFromText(finalText);
        await forcePlayFromText();
        correctMediaReply();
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
          convo.push({ role: 'tool', tool_call_id: call.id, content: safeToolContent(result) });
          toolMeta.set(call.id, { name, result });
          currentToolIds.push(call.id);
          emit({ type: 'tool', name, result, skipped: true });
          continue;
        }

        // 分级确认：low 直接执行；medium/high 必须先拿到用户同意
        // 沙盒里没有真实副作用，跳过确认卡片，方便连续试流程；正式模式保持原分级确认。
        const needApproval = !opts.sandbox && tool && tool.risk !== 'low';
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
          convo.push({ role: 'tool', tool_call_id: call.id, content: safeToolContent(result) });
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
        convo.push({ role: 'tool', tool_call_id: call.id, content: safeToolContent(result) });
        toolMeta.set(call.id, { name, result });
        currentToolIds.push(call.id);
        emit({ type: 'tool', name, args: checked.args, result });
      }

      keepFullIds = new Set(currentToolIds);
      if (steps.length >= MAX_STEPS) {
        finalText = lang === 'en' ? 'I reached the step limit and stopped here.' : '的步骤有点多了，我先停在这里。';
        correctMediaReply();
        break;
      }
    }

    correctMediaReply();
    return { ok: true, reply: finalText, steps };
  }

  const api = { run, MAX_ROUNDS, MAX_STEPS, systemPrompt, selectModules, digestResult, recentUserText, currentUserText, isEmailRequest, isDevTask, isFillerReply, parseEmailDraft, isDocumentRequest, parseReportFromText, recipientFromUserText, parseEmailLoose, intentFromUserText, mediaIntentFromUserText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugAgentRunner = api;
})(typeof window !== 'undefined' ? window : globalThis);
