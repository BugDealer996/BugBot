/* 中英文字典：界面文案 + BugBot 人格台词。主进程与渲染进程共用。 */
const DICT = {
  zh: {
    appName: 'BugBot',
    menu: {
      title: 'BugBot',
      transfer: '传输文件',
      api: '插入 API',
      chat: '对话',
      quit: '退出',
      hint: '左键点击小机器人唤出菜单'
    },
    chat: {
      title: 'BugBot 对话',
      welcome: '嗨～我是 BugBot！想聊什么都可以。没插 API 我也能用内置模型陪你聊、帮你干活。',
      quick: ['你能做什么？', '怎么传文件？', '怎么插入 API？', '帮我压缩文本'],
      placeholder: '输入消息，或上传文字文件让我清洗压缩…',
      hint: '打字聊天 · ＋ 上传文件自动清洗 · ↧ 导出',
      send: '发送',
      thinking: '让我想想…',
      replying: '正在回答…',
      noApi: '没插 API 也没关系～我会用内置在本地的模型回答你；想更快更聪明可以点「插入 API」。',
      localFallback: '（内置模型暂时没连上，以下为本地知识回答）',
      upload: '上传文字文件清洗',
      cleaning: '本地清洗压缩中…',
      cleanIntro: '已清洗压缩文本（本地完成，零上传）',
      before: '原文', after: '清洗后', saved: '节省', ratio: '压缩率',
      copy: '复制结果',
      exportMd: '导出 Markdown',
      exportPdf: '导出 PDF',
      download: '下载',
      dupTitle: '检测到重复下载',
      dupMsg: '这个文件你已经下载过一次了，还要继续下载吗？',
      keep: '继续下载', stop: '取消',
      blockedTitle: '这个问题好像问过',
      blockedMsg: '你刚才问过一个很相似的问题，还要继续问吗？',
      goOn: '继续提问', giveUp: '放弃',
      blockedDone: '已拦下这次重复提问。',
      closeTip: '关闭对话会清除未下载的临时文件',
      close: '关闭',
      attachHint: '支持 txt / md / json / csv / log / html 等文字文件',
      error: '呜，回复出错了：',
      memory: '本地记忆 {n} 条',
      offlineMemory: '已记住本地对话',
      clearMemory: '清空记忆',
      cleared: '本地记忆已清空'
    },
    api: {
      title: '插入 API',
      baseUrl: '接口地址 Base URL',
      baseHint: '例如 https://api.deepseek.com/v1',
      key: 'API Key',
      keyHint: '只保存在本机，不会上传到任何服务器',
      model: '模型名称',
      modelHint: '例如 deepseek-chat',
      save: '保存',
      saved: 'API 配置已保存到本机',
      savedTip: '现在可以开启对话啦',
      skip: '暂不填写',
      openaiCompatible: '支持任何 OpenAI 兼容接口'
    },
    feed: {
      title: '传输文件',
      desc: '扫描二维码，用手机把文件传给我',
      note: '基于你已部署的 Feed 服务 · 关闭窗口二维码即消失',
      close: '关闭'
    },
    about: {
      title: '关于 BugBot',
      version: '版本 1.0.0',
      made: 'Made by BugDealer996 · 本地优先，隐私至上'
    },
    pet: {
      idleTip: '点点我呀～',
      busyTip: '我在认真工作哦'
    }
  },
  en: {
    appName: 'BugBot',
    menu: {
      title: 'BugBot',
      transfer: 'Transfer files',
      api: 'Insert API',
      chat: 'Chat',
      quit: 'Quit',
      hint: 'Left-click the bot to open the menu'
    },
    chat: {
      title: 'BugBot Chat',
      welcome: 'Hi~ I am BugBot! Ask me anything. Without an API I can still chat and work using my built-in local model.',
      quick: ['What can you do?', 'How to transfer files?', 'How to insert API?', 'Compress my text'],
      placeholder: 'Type a message, or upload a text file to clean…',
      hint: 'Chat · ＋ uploads & auto-cleans · ↧ export',
      send: 'Send',
      thinking: 'Let me think…',
      replying: 'Replying…',
      noApi: 'No API is fine — I will answer with my on-device model; for faster, smarter replies you can tap "Insert API".',
      localFallback: '(Local model unavailable — answer from built-in knowledge)',
      upload: 'Upload text file to clean',
      cleaning: 'Cleaning locally…',
      cleanIntro: 'Cleaned & compressed text (done locally, zero upload)',
      before: 'Original', after: 'Cleaned', saved: 'Saved', ratio: 'Reduced',
      copy: 'Copy result',
      exportMd: 'Export Markdown',
      exportPdf: 'Export PDF',
      download: 'Download',
      dupTitle: 'Duplicate download detected',
      dupMsg: 'You have downloaded this file before. Continue anyway?',
      keep: 'Keep downloading', stop: 'Cancel',
      blockedTitle: 'Looks familiar',
      blockedMsg: 'You asked something very similar recently. Still want to ask?',
      goOn: 'Keep asking', giveUp: 'Give up',
      blockedDone: 'Blocked this repeated question.',
      closeTip: 'Closing chat removes undownloaded temporary files',
      close: 'Close',
      attachHint: 'Supports txt / md / json / csv / log / html text files',
      error: 'Oops, reply failed: ',
      memory: '{n} local memories',
      offlineMemory: 'Remembered local conversation',
      clearMemory: 'Clear memory',
      cleared: 'Local memory cleared'
    },
    api: {
      title: 'Insert API',
      baseUrl: 'Base URL',
      baseHint: 'e.g. https://api.deepseek.com/v1',
      key: 'API Key',
      keyHint: 'Stored only on this device, never uploaded',
      model: 'Model name',
      modelHint: 'e.g. deepseek-chat',
      save: 'Save',
      saved: 'API settings saved locally',
      savedTip: 'You can start chatting now',
      skip: 'Skip for now',
      openaiCompatible: 'Works with any OpenAI-compatible endpoint'
    },
    feed: {
      title: 'Transfer files',
      desc: 'Scan the QR code and send files from your phone',
      note: 'Powered by your Feed service · QR disappears when closed',
      close: 'Close'
    },
    about: {
      title: 'About BugBot',
      version: 'Version 1.0.0',
      made: 'Made by BugDealer996 · Local-first, privacy first'
    },
    pet: {
      idleTip: 'Come play with me~',
      busyTip: 'I am focusing on work'
    }
  }
};

/* BugBot 人格台词：吸引用户来玩 / 认真工作 */
const PERSONA = {
  zh: {
    idle: ['发呆中…点点我呀！', '今天的 bug 都被我吃掉啦～', '陪我玩一会儿嘛～', '我在等你哦 👀', '要不要聊聊天？'],
    serious: ['认真工作中，稍等一下～', '嘘——我在专注', '检测到你在忙，我先安静会儿', '专注模式：开启'],
    happy: ['嘿嘿，开心！', '再点我一下嘛～', '你也觉得我可爱对不对！'],
    curious: ['咦？这是什么？', '你在看什么呀？', '好奇脸.jpg']
  },
  en: {
    idle: ['Daydreaming… tap me!', 'I ate all the bugs today~', 'Play with me a little?', 'Waiting for you 👀', 'Wanna chat?'],
    serious: ['Focusing, one sec~', 'Shh— I am concentrating', 'You look busy, I will be quiet', 'Focus mode: ON'],
    happy: ['Hehe, yay!', 'Tap me again~', 'You think I am cute, right?'],
    curious: ['Hmm? What is this?', 'What are you looking at?', 'Curious face.jpg']
  }
};

function detectLang(locale) {
  if (!locale) return 'zh';
  return /^zh|cn/i.test(locale) ? 'zh' : 'en';
}

module.exports = { DICT, PERSONA, detectLang };
