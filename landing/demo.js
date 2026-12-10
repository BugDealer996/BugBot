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
      qrHint: '演示二维码 · 指向 BugBot 项目', qrScan: '用手机扫一扫',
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
      qrHint: 'Demo QR · points to the BugBot project', qrScan: 'Scan with your phone',
      xmlT: 'Export XML · digital twin', xmlSub: 'Pick the parts to export and see what structured memory looks like. Real exports never include your API key.',
      xmlPreview: 'XML preview', xmlCopy: 'Copy', xmlCopied: 'Copied',
      faceT: '56 moods', faceSub: 'Tap a mood and watch me change.', faceHint: 'Tap me again — 5 quick taps trigger a surprise~',
      faceHappy: 'Happy', faceThink: 'Thinking', faceDizzy: 'Dizzy', faceSurprise: 'Surprised', faceSleep: 'Sleepy', faceLove: 'Love',
      close: 'Close', tryIt: 'Try it',
      demoOnly: 'Web demo · real in the desktop app'
    }
  };

  const lang = () => (window.__bugbotI18n && window.__bugbotI18n.lang()) || 'zh';
  const T = () => I18N[lang()];
  const say = (s) => { if (typeof window.__bugbotSay === 'function') window.__bugbotSay(s); };
  const fx = () => window.__bugbotFx || {};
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

  const FEATURES = [
    { id:'chat', ico:'✧', key:'mChat', desc:'mChatD' },
    { id:'clean', ico:'✦', key:'mClean', desc:'mCleanD' },
    { id:'dup', ico:'◈', key:'mDup', desc:'mDupD' },
    { id:'qr', ico:'⇪', key:'mQr', desc:'mQrD' },
    { id:'xml', ico:'{ }', key:'mXml', desc:'mXmlD' },
    { id:'face', ico:'☺', key:'mFace', desc:'mFaceD' },
    { id:'download', ico:'⤓', key:'mDownload', desc:'mDownloadD', accent:true }
  ];

  function renderMenu(){
    const t=T(), menu=$('#demo-menu');
    menu.innerHTML =
      '<div class="demo-menu__head"><strong>'+esc(t.menuTitle)+'</strong><span>'+esc(t.menuSub)+'</span></div>'+
      '<div class="demo-menu__grid">'+FEATURES.map(f=>
        '<button class="demo-menu__item'+(f.accent?' is-accent':'')+'" data-feature="'+f.id+'" role="menuitem">'+
          '<span class="demo-menu__ico">'+f.ico+'</span>'+
          '<span class="demo-menu__txt"><b>'+esc(t[f.key])+'</b><small>'+esc(t[f.desc])+'</small></span>'+
        '</button>').join('')+'</div>'+
      '<div class="demo-menu__foot">'+esc(t.demoOnly)+'</div>';
    $$('.demo-menu__item',menu).forEach(b=>b.addEventListener('click',()=>{
      const id=b.dataset.feature; hideMenu();
      if(id==='download'){ triggerDownload(); return; }
      openModal(id);
    }));
  }

  function showMenu(){
    ensureDom(); renderMenu();
    const menu=$('#demo-menu'), orb=$('#orbWrap')||$('#heroBot');
    let x=innerWidth/2, y=innerHeight/2;
    if(orb){ const r=orb.getBoundingClientRect(); x=r.left+r.width/2; y=r.top+r.height*0.5; }
    menu.classList.add('is-open');
    const mw=menu.offsetWidth, mh=menu.offsetHeight;
    let left=x-mw/2, top=y+40;
    if(left<16)left=16; if(left+mw>innerWidth-16)left=innerWidth-mw-16;
    if(top+mh>innerHeight-16) top=Math.max(16, y-mh-40);
    menu.style.left=left+'px'; menu.style.top=top+'px';
    say(T().menuTitle);
  }
  function hideMenu(){ const m=$('#demo-menu'); if(m)m.classList.remove('is-open'); }

  function openModal(id){
    ensureDom();
    const modal=$('#demo-modal'), body=$('.demo-modal__body',modal);
    const views={ chat:viewChat, clean:viewClean, dup:viewDup, qr:viewQr, xml:viewXml, face:viewFace };
    body.innerHTML=(views[id]||viewChat)();
    modal.classList.add('is-open'); modal.setAttribute('aria-hidden','false');
    const init={ chat:initChat, clean:initClean, dup:initDup, qr:initQr, xml:initXml, face:initFace }[id];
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
      if(fx().expression) fx().expression('thinking',700);
      const thinking=document.createElement('div'); thinking.className='demo-msg bot thinking'; thinking.textContent='…'; log.appendChild(thinking);
      setTimeout(()=>{
        thinking.classList.remove('thinking');
        thinking.textContent=t.chatEcho[Math.floor(Math.random()*t.chatEcho.length)];
        log.scrollTop=log.scrollHeight;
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
        if(fx().expression && inp.value) fx().expression('thinking',600);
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
        $('#demo-dup-yes',res).addEventListener('click',()=>{res.textContent=t.dupGoOn; if(fx().confetti)fx().confetti(null,null,60);});
        $('#demo-dup-no',res).addEventListener('click',()=>{res.textContent=t.dupBlocked;});
        if(fx().expression)fx().expression('surprised',1600);
      } else {
        res.innerHTML='<div class="demo-dup__low">'+esc(t.dupLow.replace('{n}',score))+'</div>';
      }
    });
  }

  function viewQr(){ const t=T(); return head(t.qrT,t.qrSub)+
    '<div class="demo-qr"><div class="demo-qr__box" id="demo-qr-box"></div><div class="demo-qr__side"><div class="demo-qr__scan">'+esc(t.qrScan)+'</div><span>'+esc(t.qrHint)+'</span></div></div>'; }
  function initQr(body){
    // 纯前端二维码：用在线 API 生成指向项目页的二维码（离线时显示占位）
    const box=$('#demo-qr-box',body), url='https://github.com/BugDealer996/BugBot';
    const img=document.createElement('img');
    img.alt='QR'; img.src='https://api.qrserver.com/v1/create-qr-code/?size=200x200&data='+encodeURIComponent(url);
    img.onerror=()=>{ box.innerHTML='<div class="demo-qr__ph">QR</div>'; };
    box.appendChild(img);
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

  function viewFace(){ const t=T(); const moods=[['faceHappy','happy'],['faceThink','thinking'],['faceDizzy','dizzy'],['faceSurprise','surprised'],['faceSleep','sleepy'],['faceLove','loving']];
    return head(t.faceT,t.faceSub)+'<div class="demo-face__grid">'+moods.map(m=>'<button class="demo-face__btn" data-mood="'+m[1]+'">'+esc(t[m[0]])+'</button>').join('')+'</div><p class="demo-face__hint">'+esc(t.faceHint)+'</p>'; }
  function initFace(body){
    $$('.demo-face__btn',body).forEach(b=>b.addEventListener('click',()=>{
      const mood=b.dataset.mood;
      if(fx().expression) fx().expression(mood,2600);
      else if(fx().celebrate) fx().celebrate();
      const sayMap={happy:'嘿嘿～',thinking:'让我想想…',dizzy:'转晕啦～',surprised:'哇！',sleepy:'困…',loving:'最喜欢你了 ♥'};
      say(lang()==='zh'?(sayMap[mood]||'～'):mood);
    }));
  }

  /* ---------- 彩带：只在下载时触发 ---------- */
  function triggerDownload(){ if(fx().confetti) fx().confetti(null,null,140); }

  /* ---------- 绑定：点击 BugBot 弹菜单 + 下载按钮彩带 ---------- */
  function bind(){
    const orb=$('#orbWrap');
    if(orb){ orb.addEventListener('click',(e)=>{ setTimeout(()=>showMenu(),120); }); }
    $$('a[href*="releases"]').forEach(a=>a.addEventListener('click',triggerDownload));
    // 语言切换时重绘已打开的菜单/面板标题
    const origToggle=window.__bugbotI18n && window.__bugbotI18n.toggle;
    document.getElementById('langBtn').addEventListener('click',()=>{
      setTimeout(()=>{ if($('#demo-menu').classList.contains('is-open'))renderMenu(); },80);
    });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',bind);
  else bind();

  window.__bugbotDemo = { showMenu, hideMenu, openModal, closeModal };
})();
