/* BugBot 介绍页 · 可交互功能体验
   点击机器人 → 弹出功能菜单 → 每个功能打开真实可操作的体验面板。
   纯静态、零依赖、双语。与 bugbot.js 引擎解耦：只通过 __bugbotSay / __bugbotFx / __bugbotI18n 协作。 */
(function () {
  'use strict';

  const I18N = {
    zh: {
      menuTitle: '想让我做什么？',
      menuSub: '点一个试试看 · 都是真的能用的本领',
      mChat: '聊聊天', mChatD: '插 API 就能聊，还会记住你',
      mClean: '清洗文字', mCleanD: '粘一段文字，看我收拾干净',
      mDup: '重复拦截', mDupD: '问过的问题，我会先拦一下',
      mQr: '扫码传文件', mQrD: '手机扫一扫就能传过来',
      mXml: '导出 XML', mXmlD: '勾选想留下的记忆碎片',
      mFace: '变个表情', mFaceD: '看我表演 56 种心情',
      mDownload: '下载到桌面', mDownloadD: '把我装进你的 Mac',
      close: '关闭', tryIt: '试试看',
      // 聊天
      chatT: '和 BugBot 聊天', chatSub: '这里用本地小脑子演示。装上桌面版、插入你自己的 API 就能真正对话并记住你。',
      chatPlaceholder: '说点什么…', chatSend: '发送', chatYou: '你', chatBot: 'BugBot',
      chatHi: '嗨！我是 BugBot。你问我任何问题，我都会先想想～',
      chatEcho: ['我在听呢～', '这个有意思！', '嗯嗯，然后呢？', '插上 API 后我能回答得更认真哦。', '记住啦！'],
      // 清洗
      cleanT: '文字清洗压缩', cleanSub: '粘贴一段带“脏东西”的文字，我帮你把零宽字符、多余空行和标签剥掉。',
      cleanInput: '在这里粘贴文字…', cleanResult: '清洗结果', cleanSaved: '省下 {n} 个 token（{p}%）',
      cleanBefore: '原文', cleanAfter: '干净后',
      // 拦截
      dupT: '重复提问拦截', dupSub: '输入同一个问题两次看看——相似度 ≥90% 我会先拦一下。',
      dupPrev: '你上一次问的', dupNow: '你现在想问的', dupCheck: '检查相似度',
      dupLow: '相似度 {n}% —— 不太一样，直接问吧。', dupHigh: '相似度 {n}% —— 你刚刚问过类似的问题，还要继续吗？',
      dupGo: '继续提问', dupStop: '放弃', dupBlocked: '好，这次就先不问啦。', dupGoOn: '好，那我们继续～',
      // 二维码
      qrT: '扫码传文件', qrSub: '桌面版点开这个会生成一次性二维码，手机扫码就能把文件传过来，关掉窗口二维码就消失。',
      qrHint: 'Feed 传文件 · 扫码即可发送', qrScan: '用手机扫一扫',
      // 导出 + 防重复下载
      dlT: '导出 + 防重复下载', dlSub: '选一种格式导出对话。再次导出同名同大小的文件，会先问你一句“还要继续吗”。',
      dlMd: '导出 Markdown', dlPdf: '导出 PDF', dlRun: '生成一次', dlAgain: '再生成一次（测试防重复）',
      dlDupTitle: '检测到重复导出', dlKeep: '继续导出', dlCancel: '取消', dlDone: '已生成（演示不落盘）', dlTip: '真实桌面版会保存到你选的位置；未下载的文件关闭窗口会自动清理。',
      // XML
      xmlT: '导出 XML · 数字孪生', xmlSub: '勾选想导出的部分，看看结构化的记忆长什么样。真实导出时 API 密钥不会被写入。',
      xmlPreview: 'XML 预览', xmlCopy: '复制', xmlCopied: '已复制',
      // 表情
      faceT: '56 种心情', faceSub: '点下面的表情，看我变脸。', faceHint: '再点点我，连点 5 次有惊喜～',
      faceHappy: '开心', faceThink: '思考', faceDizzy: '头晕', faceSurprise: '惊讶', faceSleep: '困了', faceLove: '喜欢',
      // 通用
      demoOnly: '网页演示 · 桌面版是真功能'
    },
    en: {
      menuTitle: 'What should I do?',
      menuSub: 'Pick one — they all really work',
      mChat: 'Have a chat', mChatD: 'Bring your API, I remember you',
      mClean: 'Clean text', mCleanD: 'Paste text, watch me tidy it',
      mDup: 'Repeat guard', mDupD: 'Asked before? I check first',
      mQr: 'Scan to send', mQrD: 'Scan with your phone to send files',
      mXml: 'Export XML', mXmlD: 'Pick which memory bits to keep',
      mFace: 'Pull a face', mFaceD: 'Watch 56 moods',
      mDownload: 'Get the desktop app', mDownloadD: 'Put me on your Mac',
      close: 'Close', tryIt: 'Try it',
      chatT: 'Chat with BugBot', chatSub: 'This demo uses a local mini-brain. In the desktop app, plug in your own API for real chats that remember you.',
      chatPlaceholder: 'Say something…', chatSend: 'Send', chatYou: 'You', chatBot: 'BugBot',
      chatHi: "Hi! I'm BugBot. Ask me anything and I'll think first~",
      chatEcho: ['I hear you~', 'Interesting!', 'Mm, and then?', 'Plug in an API and I answer much better.', 'Got it!'],
      cleanT: 'Clean & compress text', cleanSub: 'Paste text with junk in it. I strip zero-width chars, blank lines and tags.',
      cleanInput: 'Paste your text here…', cleanResult: 'Cleaned result', cleanSaved: 'Saved {n} tokens ({p}%)',
      cleanBefore: 'Original', cleanAfter: 'Cleaned',
      dupT: 'Repeat question guard', dupSub: 'Type the same question twice — at ≥90% similarity I stop and ask first.',
      dupPrev: 'What you asked before', dupNow: 'What you want to ask', dupCheck: 'Check similarity',
      dupLow: 'Similarity {n}% — different enough, go ahead.', dupHigh: 'Similarity {n}% — you asked something similar. Still continue?',
      dupGo: 'Keep asking', dupStop: 'Give up', dupBlocked: 'OK, let us skip it this time.', dupGoOn: 'Great, let us continue~',
      qrT: 'Scan to send files', qrSub: 'In the desktop app this becomes a one-time QR code. Scan with your phone to send files; close the window and it disappears.',
      qrHint: 'Feed transfer · scan to send a file', qrScan: 'Scan with your phone',
      dlT: 'Export + duplicate guard', dlSub: 'Pick a format to export the chat. Exporting the same name and size twice asks before continuing.',
      dlMd: 'Export Markdown', dlPdf: 'Export PDF', dlRun: 'Generate once', dlAgain: 'Generate again (test the guard)',
      dlDupTitle: 'Duplicate export detected', dlKeep: 'Keep exporting', dlCancel: 'Cancel', dlDone: 'Generated (demo only, no file saved)', dlTip: 'The desktop app saves where you choose; undownloaded files are cleaned up on close.',
      xmlT: 'Export XML · digital twin', xmlSub: 'Pick the parts to export and see what structured memory looks like. Real exports never include your API key.',
      xmlPreview: 'XML preview', xmlCopy: 'Copy', xmlCopied: 'Copied',
      faceT: '56 moods', faceSub: 'Tap a mood and watch me change.', faceHint: 'Tap me again — 5 quick taps trigger a surprise~',
      faceHappy: 'Happy', faceThink: 'Thinking', faceDizzy: 'Dizzy', faceSurprise: 'Surprised', faceSleep: 'Sleepy', faceLove: 'Love',
      close: 'Close', tryIt: 'Try it',
      demoOnly: 'Web demo · real in the desktop app'
    }
  };

  /* 线性图标：比文字符号更精致，统一 24 视框 */
  const ICONS = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 11.5a7.6 7.6 0 0 1-8 7.6 8.5 8.5 0 0 1-3.4-.7L3.5 20l1.6-4.5a7.6 7.6 0 0 1-.6-4A8 8 0 0 1 12 4.5a8 8 0 0 1 8.5 7z"/></svg>',
    clean: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z"/><path d="M18 15.5 19 18l2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"/><path d="M4 20h6"/></svg>',
    dup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 11a8.5 8.5 0 1 1 2.6 6.1"/><path d="M3.5 5.5V11H9"/><path d="M12 8v4.5l3 1.8"/></svg>',
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2"/><path d="M14 14.5h2.5v2.5H14zM19.5 14.5v2.5M14.5 20h2.5M19.5 19.5h1"/></svg>',
    xml: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m8.5 5-5 7 5 7m7-14 5 7-5 7M14 3l-4 18"/></svg>',
    face: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M8.2 13.8c.9 1.6 2.2 2.4 3.8 2.4s2.9-.8 3.8-2.4"/><path d="M9.2 9.5h.02M14.8 9.5h.02" stroke-width="2.6"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v11m0 0 4-4m-4 4-4-4"/><path d="M4.5 16.5v2a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2"/></svg>'
  };

  const lang = () => (window.__bugbotI18n && window.__bugbotI18n.lang()) || 'zh';
  const T = () => I18N[lang()];
  const say = (s) => { if (typeof window.__bugbotSay === 'function') window.__bugbotSay(s); };
  const fx = () => window.__bugbotFx || {};
  /* 场景化表情：优先用 emote(scene)，老引擎回退到 expression */
  const scene = (name, hold) => { const f=fx(); if(f.emote) return f.emote(name, hold); const map={thinking:'thinking',searching:'searching',writing:'writing',success:'celebrate',surprise:'surprised',blocked:'blocked',happy:'happy'}; if(f.expression&&map[name]) f.expression(map[name],hold); };
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

  /* ---------- 轻量算法（与桌面版同源思路，纯本地） ---------- */
  function normalize(s) { return String(s||'').toLowerCase().replace(/[\s\u200B-\u200F\uFEFF]/g,'').replace(/[^\p{L}\p{N}]/gu,''); }
  function bigrams(s) { const a=Array.from(s); if(a.length===1)return[a[0]]; const o=[]; for(let i=0;i<a.length-1;i++)o.push(a[i]+a[i+1]); return o; }
  function similar(a,b){ const na=normalize(a),nb=normalize(b); if(!na||!nb)return 0; if(na===nb)return 1; const A=bigrams(na),B=bigrams(nb),setB=new Set(B); let inter=0; for(const x of A)if(setB.has(x))inter++; const u=new Set([...A,...B]).size; return u?inter/u:0; }
  function cleanText(s){
    const before=String(s||'');
    const text=before.replace(/[\u200B-\u200F\uFEFF]/g,'').replace(/<[^>]*>/g,'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
    const bt=Math.max(1,Math.ceil(before.length/4)), at=Math.max(0,Math.ceil(text.length/4));
    return { text, saved:Math.max(0,bt-at), percent:bt?Math.round((bt-at)/bt*100):0 };
  }

  /* ---------- DOM 骨架 ---------- */
  function ensureDom(){
    if ($('#demo-menu')) return;
    const menu=document.createElement('div'); menu.id='demo-menu'; menu.className='demo-menu'; menu.setAttribute('role','menu');
    document.body.appendChild(menu);
    const modal=document.createElement('div'); modal.id='demo-modal'; modal.className='demo-modal'; modal.setAttribute('aria-hidden','true');
    modal.innerHTML='<div class="demo-modal__backdrop" data-close></div><div class="demo-modal__card" role="dialog" aria-modal="true"><button class="demo-modal__x" data-close aria-label="close">×</button><div class="demo-modal__body"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click',(e)=>{ if(e.target.closest('[data-close]')) closeModal(); });
    document.addEventListener('keydown',(e)=>{ if(e.key==='Escape'){ closeModal(); hideMenu(); } });
  }

  /* 每项独立配色：柔和底色 + 同色系图标，一眼分清本领 */
  const FEATURES = [
    { id:'chat',  key:'mChat',  desc:'mChatD',  color:'#6c63ff', wash:'#f1efff' },
    { id:'clean', key:'mClean', desc:'mCleanD', color:'#0e9c8b', wash:'#e8f7f4' },
    { id:'dup',   key:'mDup',   desc:'mDupD',   color:'#e07832', wash:'#fff2e8' },
    { id:'qr',    key:'mQr',    desc:'mQrD',    color:'#3a78e8', wash:'#ebf2ff' },
    { id:'xml',   key:'mXml',   desc:'mXmlD',   color:'#ce6196', wash:'#fdeef5' },
    { id:'face',  key:'mFace',  desc:'mFaceD',  color:'#c98a1c', wash:'#fff6e5' }
  ];

  function renderMenu(){
    const t=T(), menu=$('#demo-menu');
    menu.innerHTML =
      '<div class="demo-menu__top">'+
        '<span class="demo-menu__avatar" aria-hidden="true"><i></i><i></i></span>'+
        '<div class="demo-menu__ttl"><strong>'+esc(t.menuTitle)+'</strong><span>'+esc(t.menuSub)+'</span></div>'+
        '<button class="demo-menu__x" data-dismiss aria-label="close">×</button>'+
      '</div>'+
      '<div class="demo-menu__grid">'+FEATURES.map(f=>
        '<button class="demo-menu__item" data-feature="'+f.id+'" role="menuitem" style="--tint:'+f.color+';--wash:'+f.wash+'">'+
          '<span class="demo-menu__ico">'+ICONS[f.id]+'</span>'+
          '<span class="demo-menu__txt"><b>'+esc(t[f.key])+'</b><small>'+esc(t[f.desc])+'</small></span>'+
        '</button>').join('')+'</div>'+
      '<button class="demo-menu__cta" data-feature="download">'+ICONS.download+'<span>'+esc(t.mDownload)+'</span><b>→</b></button>'+
      '<div class="demo-menu__color"><span class="demo-menu__color-label">COLOR</span>'+
        '<div class="color-switch">'+
          '<button class="color-switch__btn'+(fx().getBallColor&&fx().getBallColor()!=='dark'?' is-active':'')+'" data-color="light" aria-pressed="'+(fx().getBallColor&&fx().getBallColor()!=='dark')+'"><i class="color-switch__dot"></i>White</button>'+
          '<button class="color-switch__btn'+(fx().getBallColor&&fx().getBallColor()==='dark'?' is-active':'')+'" data-color="dark" aria-pressed="'+(fx().getBallColor&&fx().getBallColor()==='dark')+'"><i class="color-switch__dot"></i>Black</button>'+
        '</div></div>'+
      '<div class="demo-menu__foot">'+esc(t.demoOnly)+'</div>';
    $$('.demo-menu__item',menu).forEach(b=>b.addEventListener('click',()=>{
      hideMenu(); openModal(b.dataset.feature);
    }));
    $('.demo-menu__cta',menu).addEventListener('click',()=>{ hideMenu(); triggerDownload(); });
    $('.demo-menu__x',menu).addEventListener('click',hideMenu);
    $$('.color-switch__btn',menu).forEach(b=>b.addEventListener('click',()=>{
      if(fx().setBallColor) fx().setBallColor(b.dataset.color==='dark');
    }));
  }

  function showMenu(){
    ensureDom(); renderMenu();
    const menu=$('#demo-menu'), orb=$('#orbWrap')||$('#heroBot');
    const r = orb ? orb.getBoundingClientRect() : { left:innerWidth/2-150, top:innerHeight/2-150, width:300, height:300 };
    const cx=r.left+r.width/2, cy=r.top+r.height/2;
    menu.classList.add('is-open');
    const mw=menu.offsetWidth, mh=menu.offsetHeight, gap=20;
    let left, top, arrow;
    // 优先侧边展开，像桌宠弹出的菜单，不遮挡机器人
    if(cx + r.width/2 + gap + mw <= innerWidth-16){
      left=cx+r.width/2+gap; top=cy-mh/2; arrow='right';
    } else if(cx - r.width/2 - gap - mw >= 16){
      left=cx-r.width/2-gap-mw; top=cy-mh/2; arrow='left';
    } else {
      left=cx-mw/2; top=cy+r.height/2+gap; arrow='up';
      if(top+mh>innerHeight-16){ top=cy-mh-r.height/2-gap; arrow='down'; }
    }
    left=Math.max(16,Math.min(left,innerWidth-mw-16));
    top=Math.max(16,Math.min(top,innerHeight-mh-16));
    menu.style.setProperty('--ax', Math.max(24,Math.min(mh-24,cy-top))+'px');
    menu.dataset.arrow=arrow;
    menu.style.left=left+'px'; menu.style.top=top+'px';
    say(T().menuTitle);
  }
  function hideMenu(){ const m=$('#demo-menu'); if(m)m.classList.remove('is-open'); }

  /* 进入各功能区时的默认场景表情（表情面板除外，交给用户自由选） */
  const ENTER_SCENE = { chat:'listening', clean:'writing', dup:'thinking', qr:'searching', download:'writing', xml:'writing' };
  function openModal(id){
    ensureDom();
    const modal=$('#demo-modal'), body=$('.demo-modal__body',modal);
    const views={ chat:viewChat, clean:viewClean, dup:viewDup, qr:viewQr, download:viewDownload, xml:viewXml, face:viewFace };
    body.innerHTML=(views[id]||viewChat)();
    modal.classList.add('is-open'); modal.setAttribute('aria-hidden','false');
    if(ENTER_SCENE[id]) scene(ENTER_SCENE[id], 2200);
    const init={ chat:initChat, clean:initClean, dup:initDup, qr:initQr, download:initDownload, xml:initXml, face:initFace }[id];
    if(init)init(body);
  }
  function closeModal(){ const m=$('#demo-modal'); if(m){ m.classList.remove('is-open'); m.setAttribute('aria-hidden','true'); } }

  function head(title,sub){ return '<div class="demo-v__head"><h3>'+esc(title)+'</h3><p>'+esc(sub)+'</p></div>'; }

  /* ---------- 各功能体验 ---------- */
  function viewChat(){ const t=T(); return head(t.chatT,t.chatSub)+
    '<div class="demo-chat"><div class="demo-chat__log"><div class="demo-msg bot">'+esc(t.chatHi)+'</div></div>'+
    '<form class="demo-chat__form"><input class="demo-chat__input" placeholder="'+esc(t.chatPlaceholder)+'" autocomplete="off" /><button type="submit">'+esc(t.chatSend)+'</button></form></div>'; }
  function initChat(body){
    const t=T(), log=$('.demo-chat__log',body), form=$('.demo-chat__form',body), inp=$('.demo-chat__input',body);
    form.addEventListener('submit',(e)=>{
      e.preventDefault(); const v=(inp.value||'').trim(); if(!v)return; inp.value='';
      const m=document.createElement('div'); m.className='demo-msg you'; m.textContent=v; log.appendChild(m);
      scene('thinking', 1200);                       // 收到消息 → 先思考
      const thinking=document.createElement('div'); thinking.className='demo-msg bot thinking'; thinking.textContent='…'; log.appendChild(thinking);
      setTimeout(()=>{
        thinking.classList.remove('thinking');
        thinking.textContent=t.chatEcho[Math.floor(Math.random()*t.chatEcho.length)];
        log.scrollTop=log.scrollHeight;
        scene('happy', 1800);                        // 回复完成 → 开心
        if(typeof window.__bugbotSay==='function') say(v.slice(0,24));
      }, 520+Math.random()*380);
      log.scrollTop=log.scrollHeight;
    });
  }

  function viewClean(){ const t=T(); return head(t.cleanT,t.cleanSub)+
    '<textarea class="demo-area" id="demo-clean-in" placeholder="'+esc(t.cleanInput)+'"></textarea>'+
    '<div class="demo-clean__out"><div class="demo-clean__col"><span>'+esc(t.cleanBefore)+'</span><pre id="demo-clean-before">—</pre></div>'+
    '<div class="demo-clean__col"><span>'+esc(t.cleanAfter)+'</span><pre id="demo-clean-after">—</pre></div></div>'+
    '<div class="demo-clean__stat" id="demo-clean-stat"></div>'; }
  function initClean(body){
    const t=T(), inp=$('#demo-clean-in',body), bef=$('#demo-clean-before',body), aft=$('#demo-clean-after',body), stat=$('#demo-clean-stat',body);
    let timer=null;
    inp.addEventListener('input',()=>{
      clearTimeout(timer); timer=setTimeout(()=>{
        const r=cleanText(inp.value);
        bef.textContent=inp.value||'—'; aft.textContent=r.text||'—';
        stat.textContent=inp.value?t.cleanSaved.replace('{n}',r.saved).replace('{p}',r.percent):'';
        if(inp.value) scene('writing', 900);          // 整理文字中 → 感叹号
        else scene('idle', 800);                      // 清空 → 回到闲适
      },120);
    });
    inp.focus();
  }

  function viewDup(){ const t=T(); return head(t.dupT,t.dupSub)+
    '<label class="demo-lbl">'+esc(t.dupPrev)+'</label><input class="demo-input" id="demo-dup-a" value="'+esc(lang()==='zh'?'怎么传文件到电脑？':'How do I send files to my computer?')+'" />'+
    '<label class="demo-lbl">'+esc(t.dupNow)+'</label><input class="demo-input" id="demo-dup-b" placeholder="'+esc(lang()==='zh'?'再问一次…':'Ask again…')+'" />'+
    '<button class="demo-btn" id="demo-dup-go">'+esc(t.dupCheck)+'</button><div class="demo-dup__res" id="demo-dup-res"></div>'; }
  function initDup(body){
    const t=T(), a=$('#demo-dup-a',body), b=$('#demo-dup-b',body), go=$('#demo-dup-go',body), res=$('#demo-dup-res',body);
    go.addEventListener('click',()=>{
      const score=Math.round(similar(a.value,b.value)*100);
      if(score>=90){
        res.innerHTML='<div class="demo-dup__high">'+esc(t.dupHigh.replace('{n}',score))+'</div><div class="demo-dup__btns"><button class="demo-btn" id="demo-dup-yes">'+esc(t.dupGo)+'</button><button class="demo-btn ghost" id="demo-dup-no">'+esc(t.dupStop)+'</button></div>';
        $('#demo-dup-yes',res).addEventListener('click',()=>{res.textContent=t.dupGoOn; scene('happy',1800);});
        $('#demo-dup-no',res).addEventListener('click',()=>{res.textContent=t.dupBlocked; scene('happy',1400);});
        scene('blocked', 2000);                     // 命中重复 → 拦截表情
      } else {
        res.innerHTML='<div class="demo-dup__low">'+esc(t.dupLow.replace('{n}',score))+'</div>';
        scene('happy', 1400);                        // 不重复 → 放行，开心
      }
    });
  }

  function viewQr(){ const t=T(); return head(t.qrT,t.qrSub)+
    '<div class="demo-qr"><div class="demo-qr__box" id="demo-qr-box"></div><div class="demo-qr__side"><div class="demo-qr__scan">'+esc(t.qrScan)+'</div><span>'+esc(t.qrHint)+'</span></div></div>'; }
  function initQr(body){
    // 与桌面版 Feed 窗口同源：扫码进入真实 Feed 传文件服务
    const box=$('#demo-qr-box',body), url='https://scan-drop-gone.app.workbuddy.host/?sharecode=B62JPKXKBW';
    box.dataset.feed = url;
    // 本地生成二维码，不依赖外部图床；扫码即进入真实 Feed 传文件服务
    try {
      if (typeof window.qrcode !== 'function') throw new Error('qrcode library missing');
      const qr = window.qrcode(0, 'M');
      qr.addData(url); qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
      const svg = box.querySelector('svg');
      if (svg) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Feed transfer QR'); }
    } catch (_) {
      box.innerHTML = '<div class="demo-qr__ph">Feed QR</div>';
    }
  }

  function viewDownload(){ const t=T(); return head(t.dlT,t.dlSub)+
    '<div class="demo-dl__row"><label class="demo-check"><input type="radio" name="demo-dl-fmt" value="md" checked /><span>'+esc(t.dlMd)+'</span></label>'+
    '<label class="demo-check"><input type="radio" name="demo-dl-fmt" value="pdf" /><span>'+esc(t.dlPdf)+'</span></label></div>'+
    '<div class="demo-dl__bars"><button class="demo-btn" id="demo-dl-run">'+esc(t.dlRun)+'</button>'+
    '<button class="demo-btn ghost" id="demo-dl-again">'+esc(t.dlAgain)+'</button></div>'+
    '<div class="demo-dl__res" id="demo-dl-res"></div><p class="demo-dl__tip">'+esc(t.dlTip)+'</p>'; }
  function initDownload(body){
    const t=T(), res=$('#demo-dl-res',body), fmt=()=>{const el=$('input[name="demo-dl-fmt"]:checked',body);return el?el.value:'md';};
    let last='';
    function generate(force){
      const key=fmt()+'|demo-chat'; scene('writing',700);
      if(last===key && !force){
        res.innerHTML='<b>'+esc(t.dlDupTitle)+'</b><div class="demo-dup__btns"><button class="demo-btn" id="demo-dl-keep">'+esc(t.dlKeep)+'</button><button class="demo-btn ghost" id="demo-dl-cancel">'+esc(t.dlCancel)+'</button></div>';
        $('#demo-dl-keep',res).addEventListener('click',()=>{last=key;res.textContent=t.dlDone;scene('happy',1200);});
        $('#demo-dl-cancel',res).addEventListener('click',()=>{res.textContent=t.dlCancel;});
        scene('blocked',1600); return;
      }
      last=key; res.textContent=t.dlDone; scene('happy',1200);
    }
    $('#demo-dl-run',body).addEventListener('click',()=>generate(false));
    $('#demo-dl-again',body).addEventListener('click',()=>generate(false));
  }

  function viewXml(){ const t=T(); const parts=[[ 'profile','用户画像' ],['conversations','对话记录'],['habits','习惯'],['events','行为事件'],['files','文件'],['settings','设置']];
    const en=['profile','conversations','habits','events','files','settings'];
    return head(t.xmlT,t.xmlSub)+
    '<div class="demo-xml__checks">'+parts.map((p,i)=>'<label class="demo-check"><input type="checkbox" data-part="'+(lang()==='zh'?p[0]:en[i])+'" checked /><span>'+esc(lang()==='zh'?p[1]:en[i])+'</span></label>').join('')+'</div>'+
    '<div class="demo-xml__bar"><button class="demo-btn" id="demo-xml-copy">'+esc(t.xmlCopy)+'</button></div>'+
    '<pre class="demo-xml__out" id="demo-xml-out"></pre>'; }
  function initXml(body){
    const t=T(), checks=$$('.demo-check input',body), out=$('#demo-xml-out',body), copy=$('#demo-xml-copy',body);
    function build(){
      const picked=checks.filter(c=>c.checked).map(c=>c.dataset.part);
      const iso=new Date().toISOString();
      let x='<?xml version="1.0" encoding="UTF-8"?>\n<bugbot-export generated="'+iso+'">\n';
      picked.forEach(p=>{
        x+='  <part id="'+esc(p)+'">\n';
        if(p==='profile')x+='    <personality>curious, playful</personality>\n    <language>'+(lang()==='zh'?'中文':'English')+'</language>\n';
        else if(p==='conversations')x+='    <conversation><q>你好</q><a>嗨！我是 BugBot</a></conversation>\n';
        else if(p==='habits')x+='    <habit>likes_short_chats</habit>\n';
        else if(p==='events')x+='    <event t="open_chat" ts="'+Date.now()+'"/>\n';
        else if(p==='files')x+='    <file name="notes.md" size="1024"/>\n';
        else if(p==='settings')x+='    <api configured="false"/>\n';
        x+='  </part>\n';
      });
      x+='</bugbot-export>';
      out.textContent=x;
    }
    checks.forEach(c=>c.addEventListener('change',build)); build();
    copy.addEventListener('click',()=>{
      try{ navigator.clipboard.writeText(out.textContent); copy.textContent=t.xmlCopied; setTimeout(()=>copy.textContent=t.xmlCopy,1500); }catch(_){}
    });
  }

  const FACE_LINE={zh:{happy:'嘿嘿～',thinking:'让我想想…',dizzy:'转晕啦～',surprised:'哇！',sleepy:'困…',loving:'最喜欢你了 ♥'},en:{happy:'Yay~',thinking:'Let me think…',dizzy:'So dizzy~',surprised:'Wow!',sleepy:'Sleepy…',loving:'Love you ♥'}};
  // 头部状态栏缺失时的兜底：写死 en 也要能读
  const sceneLines=(key)=>{ const f=window.__bugbotLine; return typeof f==='function'?f(key):''; };
  function viewFace(){
    const t=T();
    const moods=[['faceHappy','happy'],['faceThink','thinking'],['faceDizzy','dizzy'],['faceSurprise','surprised'],['faceSleep','sleepy'],['faceLove','loving']];
    return head(t.faceT,t.faceSub)+
      '<div class="demo-face__stage">'+
        '<div class="demo-face__bot" data-mood="happy"><span class="df-eye df-eye--l"></span><span class="df-eye df-eye--r"></span></div>'+
        '<div class="demo-face__status"><b data-face-name>'+esc(t.faceHappy)+'</b><span data-face-line>'+esc((FACE_LINE[lang()]||FACE_LINE.zh).happy)+'</span></div>'+
      '</div>'+
      '<div class="demo-face__grid">'+moods.map(m=>
        '<button class="demo-face__btn'+(m[1]==='happy'?' is-active':'')+'" data-mood="'+m[1]+'" data-label="'+esc(t[m[0]])+'">'+esc(t[m[0]])+'</button>'
      ).join('')+'</div>'+
      '<p class="demo-face__hint">'+esc(t.faceHint)+'</p>';
  }
  function initFace(body){
    const bot=$('.demo-face__bot',body), nameEl=$('[data-face-name]',body), lineEl=$('[data-face-line]',body);
    $$('.demo-face__btn',body).forEach(b=>b.addEventListener('click',()=>{
      const mood=b.dataset.mood;
      $$('.demo-face__btn',body).forEach(x=>x.classList.toggle('is-active',x===b));
      bot.dataset.mood=mood;
      nameEl.textContent=b.dataset.label;
      const line=(FACE_LINE[lang()]||FACE_LINE.zh)[mood]||'～';
      lineEl.textContent=line;
      // dizzy 走 emote 走随机二选一并显示 X 眼；其余表情直接触发
      if(mood==='dizzy' && fx().emote) fx().emote('dizzy',2600);
      else if(fx().expression) fx().expression(mood,2600);
      else if(fx().celebrate) fx().celebrate();
      say(line);
    }));
  }

  /* ---------- 彩带：只在下载时触发 ---------- */
  function triggerDownload(){ scene('success'); if(fx().confetti) fx().confetti(null,null,140); }

  /* ---------- 绑定：点击 BugBot 弹出/收起菜单 + 下载按钮彩带 ---------- */
  function bindFeatureCards(){
    $$('.card--clickable[data-feature]').forEach(c=>{
      if(c._demoBound) return; c._demoBound=true;
      const open=()=>openModal(c.dataset.feature);
      c.addEventListener('click',open);
      c.addEventListener('keydown',(e)=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } });
    });
  }
  window.__bugbotBindCards = bindFeatureCards;

  function bind(){
    const orb=$('#orbWrap');
    if(orb){
      orb.addEventListener('click',()=>{
        // 拖拽松手后的 click 不算点击：不弹菜单、不弹对话框
        if(window.__bugbotJustDragged && performance.now()-window.__bugbotJustDragged<260) return;
        setTimeout(()=>{
          const m=$('#demo-menu');
          // 再点一次 BugBot：开着的收起，关着的展开
          if(m && m.classList.contains('is-open')) hideMenu();
          else showMenu();
        },120);
      });
    }
    // 点击页面任意空白处收起菜单（菜单内部、机器人、弹窗除外）
    document.addEventListener('click',(e)=>{
      if(e.target.closest('#demo-menu') || e.target.closest('#orbWrap') || e.target.closest('#demo-modal')) return;
      hideMenu();
    });
    bindFeatureCards();
    // 真实下载按钮（DMG 直链）：点击时放彩带庆祝；源码链接不放
    $$('a[href$=".dmg"]').forEach(a=>a.addEventListener('click',triggerDownload));
    // 语言切换时重绘已打开的菜单/面板标题
    const origToggle=window.__bugbotI18n && window.__bugbotI18n.toggle;
    document.getElementById('langBtn').addEventListener('click',()=>{
      setTimeout(()=>{
        const dm=$('#demo-menu');
        if(dm && dm.classList.contains('is-open'))renderMenu();
        // 表情面板开着时刷新预览文案与按钮标签
        const modal=$('#demo-modal');
        if(modal && modal.classList.contains('is-open') && $('.demo-face__bot',modal)){
          const body=$('.demo-modal__body',modal), t=T();
          $$('.demo-face__btn',body).forEach(b=>{ b.textContent=t[b.dataset.mood==='happy'?'faceHappy':b.dataset.mood==='thinking'?'faceThink':b.dataset.mood==='dizzy'?'faceDizzy':b.dataset.mood==='surprised'?'faceSurprise':b.dataset.mood==='sleepy'?'faceSleep':'faceLove']; });
          const mood=$('.demo-face__bot',body).dataset.mood;
          $('[data-face-line]',body).textContent=(FACE_LINE[lang()]||FACE_LINE.zh)[mood]||'～';
        }
      },80);
    });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',bind);
  else bind();

  /* ---------- 场景实验室：点场景卡 → 机器人变脸 + 预览球变脸 + 文案 ---------- */
  function playScene(s){
    const sceneEl=$('#labScene'), moodEl=$('#labMood'), descEl=$('#labDesc');
    const bot=$('#labBot');
    const i18n=window.__bugbotI18n||{};
    // 高亮当前卡
    $$('.lab-card').forEach(c=>c.classList.toggle('is-active',c.dataset.scene===s.id));
    if(sceneEl){ sceneEl.dataset.active='1'; sceneEl.textContent=(i18n.lang&&i18n.lang()==='en'?'Now · ':'现在 · ')+s.name; }
    if(moodEl) moodEl.textContent=s.label || s.name; // 本地化情绪标签，不暴露英文进度名
    if(descEl){ descEl.dataset.active='1'; descEl.textContent=s.desc; }
    // 主机器人：真实触发表情/装饰；庆祝走开心表情+彩带（球身与眼睛始终在）
    if(s.id==='celebrate'){
      // 庆祝场景只转圈，不放彩带；彩带仅属于真实下载按钮
      if(fx().celebrate) fx().celebrate();
      else if(fx().expression) fx().expression('happy', 3600);
      say((window.__bugbotLine&&window.__bugbotLine('celebrate'))||'');
    } else scene(s.id, 3600);
    // 预览小机器人：球身与认证眼形始终在，装饰以 SVG 叠加（grok 式）
    if(bot){
      bot.dataset.mood=s.id==='celebrate' ? 'celebrate' : s.mood;
      bot.dataset.deco=s.deco||'';
      const GE=window.GROK_EYES;
      const previewExpr = s.id==='celebrate' ? 'happy' : s.mood; // 庆祝用开心眼形，不再是黑圆
      const baked=GE&&GE.get(previewExpr);
      if(baked){
        const l=$('#lab-eye-l'), r=$('#lab-eye-r');
        const cl=$('#lab-clip-l-p'), cr=$('#lab-clip-r-p');
        if(l) l.setAttribute('d',baked.l);
        if(r) r.setAttribute('d',baked.r);
        if(cl) cl.setAttribute('d',baked.l);
        if(cr) cr.setAttribute('d',baked.r);
        const pl=baked.pupils&&baked.pupils[0], pr=baked.pupils&&baked.pupils[1];
        const visible=GE.hasPupil(previewExpr);
        const lp=$('#lab-pupil-l'), rp=$('#lab-pupil-r');
        if(lp){ if(pl){lp.setAttribute('x',pl.x);lp.setAttribute('y',pl.y);lp.setAttribute('width',pl.w);lp.setAttribute('height',pl.h);} lp.style.opacity=visible?'1':'0'; }
        if(rp){ if(pr){rp.setAttribute('x',pr.x);rp.setAttribute('y',pr.y);rp.setAttribute('width',pr.w);rp.setAttribute('height',pr.h);} rp.style.opacity=visible?'1':'0'; }
      }
    }
  }
  window.__bugbotScene = playScene;

  // 初始就给预览球一双眼睛，避免未点击场景时出现空白球
  (function initLabEyes(){
    const GE=window.GROK_EYES;
    if(!GE) return;
    const baked=GE.get('idle');
    if(!baked) return;
    const l=$('#lab-eye-l'), r=$('#lab-eye-r');
    const cl=$('#lab-clip-l-p'), cr=$('#lab-clip-r-p');
    if(l) l.setAttribute('d',baked.l);
    if(r) r.setAttribute('d',baked.r);
    if(cl) cl.setAttribute('d',baked.l);
    if(cr) cr.setAttribute('d',baked.r);
    const pl=baked.pupils&&baked.pupils[0], pr=baked.pupils&&baked.pupils[1];
    const visible=GE.hasPupil('idle');
    const lp=$('#lab-pupil-l'), rp=$('#lab-pupil-r');
    if(lp){ if(pl){lp.setAttribute('x',pl.x);lp.setAttribute('y',pl.y);lp.setAttribute('width',pl.w);lp.setAttribute('height',pl.h);} lp.style.opacity=visible?'1':'0'; }
    if(rp){ if(pr){rp.setAttribute('x',pr.x);rp.setAttribute('y',pr.y);rp.setAttribute('width',pr.w);rp.setAttribute('height',pr.h);} rp.style.opacity=visible?'1':'0'; }
  })();

  window.__bugbotDemo = { showMenu, hideMenu, openModal, closeModal };
})();
