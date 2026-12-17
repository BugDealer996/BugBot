/* Agent 工具注册表：单一事实源，定义每个工具的参数 schema、风险等级、确认文案。
   - risk: low    → 直接执行（打开应用/网页、提醒、查询）
   - risk: medium → 执行前弹确认（写文件、写代码）
   - risk: high   → 执行前弹确认，且涉及自动化授权（AppleScript 深度操作）
   纯逻辑模块，无 Electron 依赖。 */
(function (global) {
  'use strict';

  // 联系人模块：正常 Node 环境用 require；vm 沙箱（单测）里退化为 global，避免 require is not defined
  let Contacts = global.BugBotContacts || null;
  try {
    if (typeof require === 'function') Contacts = require('./contacts') || Contacts;
  } catch (_) { /* 沙箱环境保留 global 回退 */ }

  const TOOLS = [
    {
      name: 'open_app',
      risk: 'low',
      description: '打开或切换到一个本机应用。传入应用名（如 Safari、微信、Xcode、终端、备忘录）。只支持白名单内的应用。',
      parameters: {
        type: 'object',
        properties: {
          app: { type: 'string', description: '应用名或别名' },
          reason: { type: 'string', description: '为什么要打开（可选，展示用）' }
        },
        required: ['app']
      }
    },
    {
      name: 'open_url',
      risk: 'low',
      description: '用 Safari 或系统默认浏览器打开一个网址。只接受 http/https。',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '完整的 http/https 网址' },
          app: { type: 'string', description: '可选：指定浏览器，如 Safari / Chrome' }
        },
        required: ['url']
      }
    },
    {
      name: 'web_search',
      risk: 'low',
      description: '在 Safari 中用搜索引擎搜索关键词。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索关键词' },
          engine: { type: 'string', description: '可选：bing / google / baidu，默认 bing' }
        },
        required: ['query']
      }
    },
    {
      name: 'write_report',
      risk: 'medium',
      description: '把内容写成一份报告文件，保存到「下载/BugBot 报告」，可选生成后自动用 Pages 或 Word 打开。支持 Markdown、PDF、Word(.docx)。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '报告标题/文件名' },
          content: { type: 'string', description: '报告正文（Markdown 格式）' },
          format: { type: 'string', enum: ['md', 'pdf', 'docx'], description: '默认 docx' },
          openAfter: { type: 'boolean', description: '生成后是否自动打开，默认 true' }
        },
        required: ['title', 'content']
      }
    },
    {
      name: 'write_code',
      risk: 'medium',
      description: '把代码写到本机一个具体路径。支持 ~ 开头的家目录路径与绝对路径；若文件已存在会先备份为 .bak 再写入。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '目标路径，如 ~/Desktop/demo.py' },
          content: { type: 'string', description: '完整代码内容' },
          language: { type: 'string', description: '可选：语言标记，仅用于展示' }
        },
        required: ['path', 'content']
      }
    },
    {
      name: 'run_code',
      risk: 'low',
      description: '运行一段代码做自检：把代码写到 BugBot 专用隔离目录（bugbot/dev-workspace）后用 node 或 python3 执行，返回退出码、标准输出和错误输出。用于写完程序后自己跑一遍、看有没有报错、再据此修改。只能在隔离目录内运行，碰不到桌面/文档/系统文件，也不经过 shell，有超时保护。开发游戏/程序时用它在「写代码→运行→看报错→修改」的循环里自检。language 选 javascript 或 python3，把完整代码放进 code。',
      parameters: {
        type: 'object',
        properties: {
          language: { type: 'string', enum: ['javascript', 'python3'], description: 'javascript(node) 或 python3' },
          filename: { type: 'string', description: '隔离目录内的文件名，如 main.js / game.py；只能纯文件名，不能含路径' },
          code: { type: 'string', description: '要运行的完整代码' },
          timeout: { type: 'integer', description: '可选：超时秒数，默认 15，上限 30' }
        },
        required: ['language', 'code']
      }
    },
    {
      name: 'run_tests',
      risk: 'low',
      description: '在 BugBot 专用隔离目录里运行测试代码（node 或 python3），返回通过/失败与输出。用于给自己写的代码生成并运行黑盒测试、白盒测试和用例测试。黑盒测试只调程序入口、看输入输出是否符合预期；白盒测试针对内部函数与边界条件做断言。只能在隔离目录内运行、不碰真实文件，有超时保护。把测试代码放进 code，用 assertions 断言，测试失败时退出码非 0、会返回错误输出供你修复代码或测试。',
      parameters: {
        type: 'object',
        properties: {
          language: { type: 'string', enum: ['javascript', 'python3'], description: 'javascript(node) 或 python3，需与被测代码一致' },
          filename: { type: 'string', description: '隔离目录内的测试文件名，如 test_game.js / test_game.py' },
          code: { type: 'string', description: '完整测试代码，含断言；失败应抛出错误或 process.exit(1)' },
          timeout: { type: 'integer', description: '可选：超时秒数，默认 15，上限 30' }
        },
        required: ['language', 'code']
      }
    },
    {
      name: 'set_reminder',
      risk: 'low',
      description: '设一个本地提醒。到点弹 macOS 通知并让桌宠做出提醒表情。可接受 ISO 时间或「5 分钟后」这类相对时间。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '提醒标题' },
          time: { type: 'string', description: 'ISO 时间或相对时间，如 2026-12-11T09:00:00+08:00 或 5 分钟后' },
          note: { type: 'string', description: '可选备注' }
        },
        required: ['title']
      }
    },
    {
      name: 'apple_action',
      risk: 'high',
      description: '操作应用内部：新建备忘录、新建提醒事项、操作已打开的应用窗口。首次会触发 macOS 自动化授权；若被拒绝会自动降级为本地等价方案。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['note', 'reminder', 'window'], description: '操作类型' },
          title: { type: 'string', description: '笔记/提醒的标题' },
          body: { type: 'string', description: '内容' },
          app: { type: 'string', description: 'kind=window 时的目标应用' },
          action: { type: 'string', description: 'kind=window 时的动作，如 activate / new_tab / close_tab / type_text' },
          value: { type: 'string', description: '动作参数，如要输入的文字或网址' },
          time: { type: 'string', description: 'kind=reminder 时的到期时间' }
        },
        required: ['kind']
      }
    },
    {
      name: 'feed_list',
      risk: 'low',
      description: '列出 Feed 传输窗口当前已收到的文件（文件名、大小、时间）。仅当用户明确要转发「Feed 里收到的/别人刚传来的文件」且没给本机路径时才调用。注意：发本机文件给收件码时不要调用本工具（会因没有房间码失败），直接用 feed_send source=local。',
      parameters: { type: 'object', properties: {}, required: [] }
    },
    {
      name: 'feed_send',
      risk: 'medium',
      description: '通过 Feed 把文件发给一个 6 位收件码。用户给了本机文件名或路径（如「下载/BugBot 报告/我的同桌.pdf」）时用 source=local 并传 path（支持 ~ 或「下载/」「桌面/」等相对目录，无需先打开 Feed 窗口）；只有转发 Feed 里已收到的文件才用 source=received 配 name（可先 feed_list 查）。发送前会让你确认，确认后直接发出。',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'string', description: '对方的 6 位收件码，如 B9WMKF' },
          source: { type: 'string', enum: ['received', 'local'], description: 'received=Feed 里已收到的文件，local=本机文件' },
          name: { type: 'string', description: 'source=received 时：要转发的文件名或模糊关键词' },
          path: { type: 'string', description: 'source=local 时：本机文件或目录路径，支持 ~ 与「下载/」「桌面/」等；传目录会发送其中所有文件' },
          paths: { type: 'array', items: { type: 'string' }, description: 'source=local 时可选：多个本机文件/目录路径，一次批量发送' },
          message: { type: 'string', description: '可选：给对方的附言' }
        },
        required: ['to', 'source']
      }
    },
    {
      name: 'list_files',
      risk: 'low',
      description: '只读列出本机某个目录里的文件（文件名、大小），不改动任何文件。用户说「把下载/BugBot 报告里的文件发走」「看看某文件夹有什么」而没给出确切文件名时，先用它确认范围，再用 feed_send 发送。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '目录路径，支持 ~ 与「下载/」「桌面/」等相对目录；不填默认 ~' }
        },
        required: []
      }
    },
    {
      name: 'learning_login',
      risk: 'low',
      description: '打开 XJTLU Learning Mall（core.xjtlu.edu.cn）登录窗口。用户自己手动登录一次，BugBot 不接收、不保存密码，只复用本地浏览器会话；已登录时会直接返回成功。用户说「登录 Learning Mall / 西浦 Learning Mall」时调用。',
      parameters: { type: 'object', properties: {}, required: [] }
    },
    {
      name: 'learning_assignments',
      risk: 'low',
      description: '查询 XJTLU Learning Mall 里还没提交的作业，返回作业名、课程代码、截止日期和 Moodle 原文剩余时间（如「9 days 7 hours remaining」）。用户问「还有什么作业没交 / AIP403TC 的作业截止还有多久」时调用。可传 course 按课程/关键词过滤，也可传 id/url/ids/urls 只查指定作业；不传则自动扫描我的课程。',
      parameters: {
        type: 'object',
        properties: {
          course: { type: 'string', description: '可选：课程代码或标题关键词，如 AIP403TC、AI' },
          id: { type: 'string', description: '可选：单个作业 id，如 66249' },
          ids: { type: 'array', items: { type: 'string' }, description: '可选：多个作业 id' },
          url: { type: 'string', description: '可选：单个作业页 URL' },
          urls: { type: 'array', items: { type: 'string' }, description: '可选：多个作业页 URL' }
        },
        required: []
      }
    },
    {
      name: 'learning_download',
      risk: 'medium',
      description: '从 XJTLU Learning Mall 作业页下载讲义/课件附件到「下载/BugBot Learning Mall」。用户说「下载 AI 课程 Lecture 的 PPT」「把 66249 里的讲义下下来」时调用：从用户话里原样提取 keyword（如 Lecture、PPT）和 course（如 AI、AIP403TC）；可从 url/id 定位，不传则按课程扫描。下载前会让你确认，BugBot 不会改动网站内容。',
      parameters: {
        type: 'object',
        properties: {
          course: { type: 'string', description: '可选：课程代码或标题关键词，如 AI、AIP403TC' },
          keyword: { type: 'string', description: '可选：附件关键词，从用户话里原样提取，如 Lecture、课件、PPT' },
          id: { type: 'string', description: '可选：作业 id，如 66249' },
          ids: { type: 'array', items: { type: 'string' }, description: '可选：多个作业 id' },
          url: { type: 'string', description: '可选：完整作业页 URL' },
          urls: { type: 'array', items: { type: 'string' }, description: '可选：多个作业页 URL' },
          destination: { type: 'string', description: '可选：保存目录，默认 ~/Downloads/BugBot Learning Mall' },
          extensions: { type: 'array', items: { type: 'string' }, description: '可选：扩展名白名单，默认 ppt/pptx/pdf/doc/docx/zip/rar' }
        },
        required: []
      }
    },
    {
      name: 'learning_materials',
      risk: 'low',
      description: '直接读取 XJTLU Learning Mall 上的课程材料并提取文字，返回给 BugBot 总结/复习用。用户说「总结 AIP402TC 的学习内容」「帮我复习某门课」「读一下课件告诉我重点」时调用：从用户话里原样提取 course（如 AIP402TC、AI）和 keyword（如 Lecture、PPT），不传则扫描全部课程。它会自己打开课程页、资源页和附件，读取 PPT/PDF/Word 与网页正文；不需要用户先下载文件或发链接。只读，不修改网站内容。',
      parameters: {
        type: 'object',
        properties: {
          course: { type: 'string', description: '可选：课程代码或标题关键词，如 AIP402TC、AI' },
          keyword: { type: 'string', description: '可选：材料关键词，从用户话里原样提取，如 Lecture、PPT、课件' },
          id: { type: 'string', description: '可选：指定作业 id，如 66249' },
          ids: { type: 'array', items: { type: 'string' }, description: '可选：多个作业 id' },
          url: { type: 'string', description: '可选：指定 Learning Mall 页面 URL' },
          urls: { type: 'array', items: { type: 'string' }, description: '可选：多个页面 URL' },
          maxFiles: { type: 'integer', description: '可选：最多读取几份课件，默认 8，上限 12' },
          deep: { type: 'boolean', description: '全量深度模式：用户说「总结今年/全年学习内容」「全部检索、内容要完整、不怕时间长」时传 true，会扫描全部课程与课件、大幅提高文本上限，耗时更长但更完整' }
        },
        required: []
      }
    },
    {
      name: 'mail_login',
      risk: 'low',
      description: '打开 Outlook 网页登录窗，让你用学校账号手动登录一次，之后 BugBot 才能读到邮件。会弹出一个独立窗口让你亲自登录；BugBot 不接收、不保存密码，登录态只存在本机浏览器会话里。只读不改邮件、不申请发送权限、绝不自动发送。已经登录过就直接返回成功。用户说「登录邮箱」「授权读邮件」「让我能读邮件」或读邮件提示未登录时调用。注意：学校账号不能通过微软设备码授权（需管理员批准），所以走网页登录这条路。',
      parameters: { type: 'object', properties: {}, required: [] }
    },
    {
      name: 'mail_read',
      risk: 'low',
      description: '只读地读取邮件，返回主题、所在文件夹和正文，供你总结或起草回复。优先直接读这台 Mac 上已登录的 Outlook 桌面版；新版 Outlook 桌面脚本读不到时，自动用已登录的 Outlook 网页版会话读取。会同时搜「收件箱」和「已发送邮件」，发件人或收件人 match 用户说的人名/账号都算——用户说「读一下 chenwei.li26 发来的邮件」或「我给 Chenwei 发了什么」都能找到。sender 填用户原话里的邮箱、账号名或姓名；不填则读最近几封。若返回需要登录邮箱，就调用 mail_login 让用户在弹窗里手动登录一次（学校账号无法走微软设备码授权，因为需要管理员批准）。绝不修改邮件、绝不自动发送。',
      parameters: {
        type: 'object',
        properties: {
          sender: { type: 'string', description: '想找的人的邮箱/账号/姓名，从用户原话里原样提取，如 chenwei.li26；发件人和收件人都会匹配' },
          limit: { type: 'integer', description: '读取封数，默认 3，最多 10' }
        },
        required: []
      }
    },
    {
      name: 'play_music',
      risk: 'low',
      description: '媒体定位：在 Safari 里打开【哔哩哔哩】按播放量从高到低排序的结果页（最火的排最上面，从上往下点即可），并附带网易云音乐、Apple Music/全网搜索的入口链接。注意：只有哔哩哔哩这一个页面会被真正打开，其他平台只是链接，绝不声称"已检索所有平台/全网"，也不要列举没有打开的平台。由用户点播放键出声。音乐/歌曲/交响曲/作曲家作品用 kind="music"；电影/电视剧/动画/纪录片等【影视】用 kind="video" + title（title 必须原样填用户自己说的片名）。凡是「我想看/我要看/我想听/播放某作品」一律调用本工具真实打开，绝不能只在聊天里编一句"我已打开…请你自己点"的假话——只有本工具会真正打开浏览器，模型应把本工具的返回当成回答。音乐 artist 从用户话里提取（莫扎特、巴赫等），完全没提人名才默认「卡拉扬」。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['music', 'video'], description: 'music=音乐/曲子（默认）；video=电影/电视剧/动画/纪录片等影视片源' },
          title: { type: 'string', description: '影视片名，必须原样填用户自己说的那个名字（用户说看什么就填什么，绝不能照抄示例）；kind=video 时必填' },
          artist: { type: 'string', description: '音乐艺术家/作曲家/指挥家，如 卡拉扬、巴赫；用户没提人名才用默认「卡拉扬」' },
          song: { type: 'string', description: '歌名；不填则挑一首该艺术家的经典曲目' },
          target: { type: 'string', enum: ['browser', 'music'], description: 'music=系统音乐 App；browser=Safari（默认）。影视固定用 browser' }
        },
        required: []
      }
    },
    {
      name: 'email_compose',
      risk: 'medium',
      description: '起草一封邮件：优先在已登录的 Outlook 网页版撰写窗里打开填好收件人/主题/正文的草稿，并把正文另存的 PDF 自动挂为附件；网页草稿不可用时降级为桌面版 Outlook 草稿并提示手动拖入 PDF。绝不经过 Apple Mail、不存储邮箱密码、不自动发送，最后一步由用户在 Outlook 里亲手点发送。用户说「写邮件/发邮件给某人」或「把文章/文件/报告发给某人（对方是邮箱或联系人，如 yibo.xu26、chenwei.li26）」时必须调用它，不能只输出邮件文字，也不要追问用 Feed 还是邮件、不要问收件码——把要发的文章/文件【全文】直接写进 body，对方打开邮件即可读到。只有自动挂载失败时才提示用户把访达中选中的 PDF 拖进邮件窗口，不要说没法挂附件。把完整正文（英文请求就写完整英文、含称呼/具体日期/正文/结尾/落款）写进 body。收件人可填完整邮箱或已知别名（如 Yibo.Xu26、yibo.xu26 的账号），会自动解析。只有用户明确说 Feed/传文件/收件码或给出 6 位码时才改用 feed_send。',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'string', description: '收件人邮箱地址或已知联系人别名，如 someone@gmail.com / Yibo.Xu26 / yibo.xu26 的账号' },
          subject: { type: 'string', description: '邮件主题；不填则自动从正文生成' },
          body: { type: 'string', description: '完整邮件正文。用户要求英文就写自然英文，含礼貌开头、明确的具体日期、落款' },
          signature: { type: 'string', description: '落款签名，默认 Zihan Wang；传空字符串表示不加落款' }
        },
        required: ['to', 'body']
      }
    },
    {
      name: 'memory_remember',
      risk: 'low',
      description: '把用户明确说出的偏好或事实长期记住，跨会话保留。仅在用户说「记住/别忘了/我喜欢/我不喜欢/我是/我的X是」这类明确意图时使用；绝不记录密码、密钥、邮件正文或整段文章。例如用户说「以后别用QQ音乐」就记下这条偏好。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要记住的内容，一句话，用户原话为准' },
          type: { type: 'string', enum: ['preference', 'fact'], description: 'preference=偏好/习惯/禁忌；fact=事实/身份/联系方式。不填自动判断' }
        },
        required: ['text']
      }
    },
    {
      name: 'memory_forget',
      risk: 'low',
      description: '删除一条已记住的偏好或事实。用户说「忘掉/别记了/删掉那条记忆」时使用。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要忘记的内容，可以是原话或其中关键信息' }
        },
        required: ['text']
      }
    },
    {
      name: 'memory_list',
      risk: 'low',
      description: '列出当前已记住的所有偏好和事实。用户问「你记得我什么/你都知道我什么」时使用。',
      parameters: { type: 'object', properties: {}, required: [] }
    },
    {
      name: 'system_info',
      risk: 'low',
      description: '查询本机的只读信息：当前时间、平台、前台应用、已设提醒数量、白名单应用列表、Feed 收件码与文件数。',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  ];

  function getTool(name) { return TOOLS.find((t) => t.name === name) || null; }
  function toolNames() { return TOOLS.map((t) => t.name); }
  function openAiTools() {
    return TOOLS.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters }
    }));
  }

  /* 参数校验：只做结构性与安全性检查，业务逻辑留给执行器。 */
  function validateArgs(name, args) {
    const tool = getTool(name);
    if (!tool) return { ok: false, error: 'UNKNOWN_TOOL: ' + name };
    const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    const req = tool.parameters.required || [];
    for (const k of req) {
      if (!(k in a) || a[k] === null || a[k] === undefined) {
        return { ok: false, error: '缺少参数 ' + k };
      }
    }
    if (name === 'open_url') {
      const u = String(a.url || '');
      if (!/^https?:\/\/[^\s]+$/i.test(u)) return { ok: false, error: '只允许 http/https 网址' };
    }
    if (name === 'write_report') {
      const f = a.format || 'docx';
      if (!['md', 'pdf', 'docx'].includes(f)) return { ok: false, error: '格式不支持：' + f };
    }
    if (name === 'write_code') {
      const p = String(a.path || '');
      if (!p.trim()) return { ok: false, error: '路径不能为空' };
      if (/[\x00-\x1f]/.test(p)) return { ok: false, error: '路径含非法控制字符' };
    }
    if (name === 'run_code' || name === 'run_tests') {
      const lang = String(a.language || 'javascript').toLowerCase();
      if (!['javascript', 'python3'].includes(lang)) return { ok: false, error: '语言只允许 javascript 或 python3' };
      a.language = lang;
      const file = String(a.filename || '');
      if (/[\/\\]|\.\.|[\x00-\x1f]|^\./.test(file)) return { ok: false, error: '文件名只能是隔离目录内的纯文件名' };
      if (!String(a.code || '').trim()) return { ok: false, error: '代码内容不能为空' };
    }
    if (name === 'memory_remember') {
      if (!String(a.text || '').trim()) return { ok: false, error: '要记住的内容不能为空' };
      if (a.type !== undefined && !['preference', 'fact'].includes(a.type)) return { ok: false, error: '记忆类型只能是 preference 或 fact' };
    }
    if (name === 'memory_forget') {
      if (!String(a.text || '').trim()) return { ok: false, error: '要忘记的内容不能为空' };
    }
    if (name === 'apple_action') {
      if (!['note', 'reminder', 'window'].includes(a.kind)) return { ok: false, error: '操作类型不支持' };
    }
    if (name === 'feed_send') {
      const code = String(a.to || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!/^[A-Z0-9]{6}$/.test(code)) return { ok: false, error: '收件码必须是 6 位字母或数字' };
      if (!['received', 'local'].includes(a.source)) return { ok: false, error: '文件来源只能是 received 或 local' };
      if (a.source === 'received' && !String(a.name || '').trim()) return { ok: false, error: '请告诉我要转发 Feed 里的哪个文件' };
      if (a.source === 'local' && !String(a.path || '').trim() && !(Array.isArray(a.paths) && a.paths.length)) {
        return { ok: false, error: '请给出本机文件或目录路径' };
      }
      a.to = code;
    }
    if (['learning_assignments', 'learning_download', 'learning_materials'].includes(name)) {
      const cleanList = (v) => Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];
      if (a.id !== undefined) a.id = String(a.id).trim();
      if (a.ids !== undefined) a.ids = cleanList(a.ids);
      if (a.url !== undefined) {
        const u = String(a.url || '').trim();
        if (u && !/^https:\/\/core\.xjtlu\.edu\.cn\//i.test(u)) {
          return { ok: false, error: 'Learning Mall 网址必须是 https://core.xjtlu.edu.cn/ 开头' };
        }
        a.url = u;
      }
      if (a.urls !== undefined) {
        a.urls = cleanList(a.urls);
        for (const u of a.urls) {
          if (!/^https:\/\/core\.xjtlu\.edu\.cn\//i.test(u)) {
            return { ok: false, error: 'Learning Mall 网址必须是 https://core.xjtlu.edu.cn/ 开头' };
          }
        }
      }
      if (a.course !== undefined) a.course = String(a.course || '').trim();
      if (a.keyword !== undefined) a.keyword = String(a.keyword || '').trim();
      if (a.destination !== undefined) a.destination = String(a.destination || '').trim();
      if (a.extensions !== undefined) {
        if (!Array.isArray(a.extensions)) return { ok: false, error: 'extensions 必须是数组' };
        a.extensions = cleanList(a.extensions).map((x) => x.startsWith('.') ? x.toLowerCase() : '.' + x.toLowerCase());
      }
      if (name === 'learning_download' && !String(a.id || '').trim() && !(a.ids && a.ids.length) &&
          !String(a.url || '').trim() && !(a.urls && a.urls.length) &&
          !String(a.course || '').trim() && !String(a.keyword || '').trim()) {
        return { ok: false, error: '请说明要下载哪门课/哪个关键词的讲义，或给出作业链接 / id' };
      }
      if (name === 'learning_materials' && a.maxFiles !== undefined) {
        const n = Number(a.maxFiles);
        if (!Number.isFinite(n) || n < 1) return { ok: false, error: 'maxFiles 必须是正整数' };
        const deep = a.deep === true || String(a.deep) === 'true';
        a.maxFiles = Math.min(Math.floor(n), deep ? 200 : 12);
      }
    }
    if (name === 'play_music') {
      const t = a.target || 'browser';
      if (!['browser', 'music'].includes(t)) return { ok: false, error: '平台只能是 browser 或 music' };
      a.target = t;
      a.artist = String(a.artist || '').trim() || '卡拉扬';
      a.song = String(a.song || '').trim();
    }
    if (name === 'email_compose') {
      let to = String(a.to || '').trim();
      // 支持口语别名：'Yibo.Xu26的账号' / 'yibo.xu26' → 完整邮箱
      if (Contacts && typeof Contacts.resolve === 'function') {
        const resolved = Contacts.resolve(to);
        if (resolved) to = resolved;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, error: '收件人邮箱格式不正确：' + (to || '空') };
      if (!String(a.body || '').trim()) return { ok: false, error: '邮件正文不能为空' };
      // 防止收件人字段被注入换行（AppleScript / URL 编码前先归一）
      a.to = to.replace(/[\r\n]/g, '');
      delete a._contacts; delete a._data;
      a.subject = String(a.subject || '').trim();
      a.signature = a.signature === undefined ? 'Zihan Wang' : String(a.signature || '');
    }
    return { ok: true, args: a };
  }

  const CONFIRM_TEXT = {
    zh: {
      open_app: '打开应用', open_url: '打开网页', web_search: '搜索网页',
      write_report: '写报告文件', write_code: '写入代码文件',
      run_code: '在隔离目录运行代码自检', run_tests: '在隔离目录运行测试',
      apple_action: '操作应用内部', set_reminder: '设置提醒',
      feed_list: '查看 Feed 文件', feed_send: '通过 Feed 发送文件（外发，不可撤回）',
      learning_login: '登录 Learning Mall（你自己输账号密码，BugBot 不保存）',
      learning_assignments: '查询 Learning Mall 未提交作业',
      learning_download: '从 Learning Mall 下载讲义到本地',
      learning_materials: '读取 Learning Mall 课程材料用于总结',
      email_compose: '起草邮件（在 Outlook 里由你核对后发送）',
      mail_login: '打开 Outlook 登录窗（你亲自登录一次，BugBot 不存密码）',
      mail_read: '读取邮件内容（只读）',
      play_music: '打开并定位曲子（由你点播放）',
      memory_remember: '记住这条偏好或事实',
      memory_forget: '忘掉一条记忆',
      memory_list: '查看已记住的内容',
      system_info: '查询本机信息'
    },
    en: {
      open_app: 'Open app', open_url: 'Open web page', web_search: 'Search the web',
      write_report: 'Write report file', write_code: 'Write code file',
      run_code: 'Run code in the isolated workspace', run_tests: 'Run tests in the isolated workspace',
      apple_action: 'Control another app', set_reminder: 'Set reminder',
      feed_list: 'List Feed files', feed_send: 'Send file via Feed (external, irreversible)',
      learning_login: 'Open Learning Mall login (you sign in; BugBot stores no password)',
      learning_assignments: 'Check unsubmitted Learning Mall assignments',
      learning_download: 'Download lecture files from Learning Mall',
      learning_materials: 'Read Learning Mall course materials for a summary',
      email_compose: 'Compose email (review & send it yourself in Outlook)',
      mail_login: 'Open Outlook sign-in window (you sign in once, BugBot stores no password)',
      mail_read: 'Read mail content (read-only)',
      play_music: 'Open and locate a track (you press play)',
      memory_remember: 'Remember this preference or fact',
      memory_forget: 'Forget a memory',
      memory_list: 'Show what is remembered',
      system_info: 'Read system info'
    }
  };
  function confirmLabel(name, lang) {
    const dict = CONFIRM_TEXT[lang] || CONFIRM_TEXT.zh;
    return dict[name] || name;
  }

  const api = { TOOLS, getTool, toolNames, openAiTools, validateArgs, confirmLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.BugToolRegistry = api;
})(typeof window !== 'undefined' ? window : globalThis);
