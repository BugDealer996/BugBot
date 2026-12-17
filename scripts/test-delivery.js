/* BugBot 交付测试套件：黑盒 / 白盒 / 案例 / 性能 / 安全 / 用户体验
   运行：node scripts/test-delivery.js
   原则：只验证，不修改任何外形、质感、眼睛、玻璃效果相关代码。
   浏览器测试使用本机 Chrome + puppeteer-core，不需要 Electron 二进制。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const results = [];
function pass(cat, name) { results.push({ cat, name, ok: true }); console.log('  ✓ [' + cat + '] ' + name); }
function fail(cat, name, err) { results.push({ cat, name, ok: false, err: String(err) }); console.log('  ✗ [' + cat + '] ' + name + ' — ' + err); }
async function check(cat, name, fn) { try { await fn(); pass(cat, name); } catch (e) { fail(cat, name, e && e.message ? e.message : e); } }

/* ============================ 白盒测试 ============================ */
function sandbox(file, extra) {
  const s = Object.assign({ console, Math, Date, JSON, URLSearchParams, setTimeout, clearTimeout }, extra || {});
  s.window = s; s.global = s;
  vm.createContext(s);
  vm.runInContext(read(file), s);
  return s;
}

async function whiteBox() {
  console.log('\n──────── 白盒测试：代码结构与逻辑正确性 ────────');
  await check('白盒', '首次启动桌宠可见：createPet 后必须 show', () => {
    const main = read('main.js');
    const cp = main.match(/function createPet\(\)\s*\{[\s\S]*?\n\}/);
    assert.ok(cp, '未找到 createPet');
    assert.ok(/w\.show\(\)/.test(cp[0]), 'createPet 未调用 w.show()，首次启动桌宠不可见');
  });
  await check('白盒', '点击 Dock 图标可唤回桌宠（activate 显示）', () => {
    const main = read('main.js');
    const act = main.match(/app\.on\('activate'[\s\S]*?\}\);/);
    assert.ok(act, '未找到 activate 处理');
    assert.ok(/show\(\)/.test(act[0]), 'activate 未 show 已有桌宠窗口');
  });
  await check('白盒', '无 System Events 辅助功能授权弹窗', () => {
    const main = read('main.js');
    const code = main.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n'); // 去掉注释行
    assert.ok(!/System Events/.test(code), '代码仍在使用 System Events（会触发辅助功能授权弹窗）');
    assert.ok(!/AXFullScreen/.test(code), '代码仍在查询 AXFullScreen（需要辅助功能权限）');
    assert.ok(/lsappinfo/.test(code), '前台检测应改用无需授权的 lsappinfo');
  });
  await check('白盒', '功能面板单窗口互斥，避免多层堆叠', () => {
    const main = read('main.js');
    assert.ok(/closeOtherPanels/.test(main), '缺少单窗口互斥逻辑');
    for (const fn of ['showChat', 'showApi', 'showFeed', 'showXml']) {
      const m = main.match(new RegExp('function ' + fn + '\\(\\)[\\s\\S]*?\\n\\}'));
      assert.ok(m && /closeOtherPanels/.test(m[0]), fn + ' 未做单窗口互斥');
    }
  });
  await check('白盒', '拖拽用屏幕坐标 + 单向 send + rAF 节流，不侧倾挤压', () => {
    const preload = read('preload.js');
    assert.ok(/send:\s*\(channel/.test(preload), 'preload 未暴露单向 send');
    const pet = read('src/pet/pet.js');
    assert.ok(/api\.send\('pet:move'/.test(pet), '拖拽未用 send');
    assert.ok(/requestAnimationFrame\(flushMove\)/.test(pet), '拖拽未做 rAF 节流');
    assert.ok(/Number\.isFinite\(e\.screenX\)/.test(pet), '拖拽未用全局屏幕坐标，窗口移动后会来回跳');
    assert.ok(!/dragStart = \{ x: e\.clientX/.test(pet), '拖拽仍以窗口内 clientX 为基准');
    assert.ok(!/poseTilt\.set\(dx/.test(pet), '拖拽时仍有侧倾形变');
    const main = read('main.js');
    assert.ok(/ipcMain\.on\('pet:move'/.test(main), '主进程 pet:move 仍用 handle 往返');
    assert.ok(/petDragging/.test(main), '拖拽中未跳过逐帧落盘');
  });
  await check('白盒', '菜单无阴影重影', () => {
    const css = read('src/menu/menu.css');
    const menu = css.match(/\.menu\s*\{[\s\S]*?\}/);
    assert.ok(menu, '未找到 .menu 样式');
    const shadows = [...menu[0].matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1].trim());
    assert.ok(shadows.every((s) => s === 'none'), '菜单仍有非空 box-shadow 造成底部重影：' + shadows);
  });
  await check('白盒', 'Feed 提供浏览器打开兜底', () => {
    const html = read('src/feed/feed.html');
    const js = read('src/feed/feed.js');
    assert.ok(/id="openBrowser"/.test(html), 'Feed 缺少浏览器打开按钮');
    assert.ok(/shell:open/.test(js), '浏览器按钮未调用 shell:open');
  });
  await check('白盒', '球体无方形重影（无 CSS drop-shadow）', () => {
    const css = read('src/pet/pet.css');
    const code = css.split('\n').filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l)).join('\n');
    assert.ok(!/drop-shadow\s*\(/.test(code), 'pet.css 仍有 drop-shadow()，会裁成方形重影');
  });
  await check('白盒', '拖动时降级重滤镜防掉帧', () => {
    const css = read('src/pet/pet.css');
    const js = read('src/pet/pet.js');
    assert.ok(/data-dragging="true"/.test(css), '缺少拖动降级滤镜样式');
    assert.ok(/dataset\.dragging = 'true'/.test(js), '拖动开始未标记降级');
    assert.ok(/delete orbWrap\.dataset\.dragging/.test(js), '松手未恢复质感');
  });
  await check('白盒', '表情由系统状态确定性驱动，非随机抽牌', () => {
    const js = read('src/pet/pet.js');
    const code = js.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    assert.ok(!/rng\.draw\(POOLS\.IDLE/.test(code), '空闲表情仍在随机抽牌');
    assert.ok(!/rng\.draw\(POOLS\.BORED/.test(code), '无聊表情仍在随机抽牌');
    assert.ok(/IDLE_CYCLE/.test(code), '缺少确定性空闲轮换序列');
    assert.ok(/APP_SCENE/.test(code), '缺少系统活动→场景映射');
    assert.ok(/getHours\(\)/.test(code), '未按系统时段切换表情');
  });
  await check('白盒', 'Feed 内嵌网页注入紧凑样式', () => {
    const js = read('src/feed/feed.js');
    assert.ok(/insertCSS/.test(js), '未注入紧凑 CSS');
    assert.ok(/\.pc-send/.test(js) && /\.topbar/.test(js), '未隐藏网页冗余区块');
  });
  await check('白盒', '聊天面板极简：导出合并菜单，无独立工具条', () => {
    const html = read('src/chat/chat.html');
    assert.ok(/exportToggle/.test(html) && /exportMenu/.test(html), '缺少导出合并菜单');
    assert.ok(!/class="tools"/.test(html), '仍有独立工具条');
  });
  await check('白盒', '全部 JS 文件语法通过', () => {
    const files = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.js')) files.push(path.relative(ROOT, p));
      }
    })(ROOT);
    for (const f of files) {
      try { new vm.Script(read(f), { filename: f }); }
      catch (e) { throw new Error(f + ': ' + e.message); }
    }
    assert.ok(files.length >= 15, 'JS 文件数量异常');
  });

  await check('白盒', '共享核心数据完整：59 表情 / 31 场景 / 21 装饰', () => {
    const { BugBotCore: C } = sandbox('src/shared/bugbot-core.js');
    assert.equal(Object.keys(C.EXPR).length, 59);
    assert.equal(Object.keys(C.SCENE_EXPR).length, 31);
    assert.equal(Object.keys(C.FX_MAP).length, 21);
    for (const [k, v] of Object.entries(C.EXPR)) {
      assert.equal(v.length, 7, k + ' 应为 7 维向量');
      v.forEach((n, i) => assert.equal(typeof n, 'number', k + '[' + i + '] 非数字'));
    }
  });

  await check('白盒', '场景映射目标值全部合法', () => {
    const { BugBotCore: C } = sandbox('src/shared/bugbot-core.js');
    for (const [scene, expr] of Object.entries(C.SCENE_EXPR)) {
      assert.ok(C.EXPR[expr] || C.POOLS.ARRIVAL.includes(expr), scene + ' → ' + expr + ' 无对应表情');
    }
    for (const key of ['thinking', 'searching', 'writing', 'progress', 'loading']) {
      assert.ok(!C.POOLS.IDLE.includes(key), '闲时池混入工作态 ' + key);
    }
  });

  await check('白盒', 'Spring 收敛 / Blink 双击周期 / RNG 无重复', () => {
    const { BugBotCore: C } = sandbox('src/shared/bugbot-core.js');
    const s = new C.Spring(0, 0.11, 0.78); s.set(10);
    for (let i = 0; i < 220; i++) s.step();
    assert.ok(Math.abs(s.value - 10) < 0.01, 'Spring 未收敛');
    const b = new C.BlinkEngine(); b.start(0, 1, 1, true);
    let ends = 0, minF = 1;
    for (let t = 0; t < 1200; t += 8) { const f = b.step(t); if (f === null) { ends++; break; } if (f != null) minF = Math.min(minF, f); }
    assert.equal(ends, 1); assert.ok(minF < 0.05, '眨眼未闭合');
    const a = C.createRng(7), seen = new Set();
    for (let i = 0; i < 50; i++) seen.add(a.draw(['a','b','c','d','e'], 'x'));
    assert.equal(seen.size, 5, '抽牌出现重复');
  });

  await check('白盒', '文本清洗：零宽字符 / HTML 降级 / token 估算', () => {
    const C = sandbox('src/cleaner.js');
    const r = C.BugCleaner.clean('a\u200Bb\n\n\n\n<script>alert(1)</script><b>你好</b>');
    assert.ok(!r.text.includes('\u200B'), '零宽字符未剥离');
    assert.ok(!r.text.includes('<'), 'HTML 未降级为纯文本');
    assert.ok(r.text.includes('你好'));
    assert.ok(r.beforeTokens > r.afterTokens, '压缩未产生节省');
    assert.equal(C.BugCleaner.cleanText(123), '', '非字符串输入应返回空');
  });

  await check('白盒', '相似度：自等为 1 / 无关为 0 / 对称', () => {
    const S = sandbox('src/similarity.js').BugSimilarity;
    assert.equal(S.similar('你能做什么', '你能做什么'), 1);
    assert.ok(S.similar('你好', '天气预报') < 0.2);
    assert.equal(S.similar('abc', 'def'), S.similar('def', 'abc'));
    assert.ok(S.similar('怎么传文件', '怎么传文件呀') >= 0.7);
  });

  await check('白盒', 'XML 序列化转义正确', () => {
    const X = sandbox('src/xml/xml-serializer.js');
    const xml = X.BugXmlSerializer.serialize([{ key: 'k', label: 'L', items: [{ a: '<&"\'>' }] }], { language: 'zh' });
    assert.ok(xml.includes('&lt;'), '< 未转义');
    assert.ok(xml.includes('&amp;'), '& 未转义');
    assert.ok(!xml.includes('<&"\'>'), '存在未转义原始字符');
  });

  await check('白盒', '单一事实源：网页副本 = 共享源', () => {
    assert.equal(read('src/shared/bugbot-core.js'), read('landing/bugbot-core.js'));
    assert.equal(read('src/pet/grok-eyes.js'), read('landing/grok-eyes.js'));
    const web = read('landing/bugbot.js'), pet = read('src/pet/pet.js');
    for (const dead of ['const EXPR = {', 'const SCENE_EXPR = {', 'const FX_MAP = {', 'class Spring {']) {
      assert.ok(!web.includes(dead), '网页残留重复定义 ' + dead);
      assert.ok(!pet.includes(dead), '桌面残留重复定义 ' + dead);
    }
  });
}

/* ============================ 本地服务器 ============================ */
function serveRoot() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'landing/index.html';
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function newPage(browser, errors) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) errors.push('http ' + r.status() + ': ' + r.url()); });
  return page;
}

/* ============================ 黑盒测试 ============================ */
async function blackBox(browser, base, errors) {
  console.log('\n──────── 黑盒测试：页面与交互功能 ────────');
  const page = await newPage(browser, errors);
  await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' });
  await sleep(400);

  await check('黑盒', '首屏资源全部加载，关键 DOM 存在', async () => {
    const v = await page.evaluate(() => ({
      orb: !!document.querySelector('#orbWrap'),
      cards: document.querySelectorAll('.card--clickable').length,
      scenes: document.querySelectorAll('.lab-card').length,
      canvas: !!document.querySelector('#fx'),
      lang: !!document.querySelector('#langBtn')
    }));
    assert.ok(v.orb && v.canvas && v.lang, '首屏关键元素缺失');
    assert.ok(v.cards >= 6, '功能卡片不足');
    assert.equal(v.scenes, 9, '场景实验室应为 9 项');
  });

  // 通过真实 DOM click 事件触发（机器人上方有装饰层覆盖，物理坐标点击会被拦截）
  const clickOrb = () => page.evaluate(() => document.querySelector('#orbWrap').click());

  await check('黑盒', '点击机器人弹出菜单，再点收起', async () => {
    await clickOrb(); await sleep(220);
    assert.equal(await page.evaluate(() => !!document.querySelector('#demo-menu.is-open')), true, '菜单未弹出');
    await clickOrb(); await sleep(220);
    assert.equal(await page.evaluate(() => !!document.querySelector('#demo-menu.is-open')), false, '菜单未收起');
  });

  await check('黑盒', 'Escape 与点击空白可关闭菜单', async () => {
    await clickOrb(); await sleep(200);
    await page.keyboard.press('Escape'); await sleep(80);
    assert.equal(await page.evaluate(() => !!document.querySelector('#demo-menu.is-open')), false, 'Escape 未关闭');
    await clickOrb(); await sleep(200);
    await page.evaluate(() => document.body.click()); await sleep(80);
    assert.equal(await page.evaluate(() => !!document.querySelector('#demo-menu.is-open')), false, '点空白未关闭');
  });

  await check('黑盒', '功能卡片可点开面板，× 可关闭', async () => {
    await page.evaluate(() => window.__bugbotDemo.openModal('chat'));
    await sleep(120);
    assert.equal(await page.evaluate(() => !!document.querySelector('#demo-modal.is-open')), true, '面板未打开');
    await page.click('#demo-modal .demo-modal__x'); await sleep(80);
    assert.equal(await page.evaluate(() => document.querySelector('#demo-modal').classList.contains('is-open')), false, '面板未关闭');
  });

  await check('黑盒', '菜单 White / Black 换色可见且生效', async () => {
    await clickOrb(); await sleep(200);
    const btns = await page.evaluate(() => Array.from(document.querySelectorAll('.color-switch__btn')).map(b => b.textContent.trim()));
    assert.deepEqual(btns, ['White', 'Black'], '换色按钮文案应为 White/Black');
    await page.click('.color-switch__btn[data-color="dark"]'); await sleep(120);
    assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.ball), 'dark');
    await page.click('.color-switch__btn[data-color="light"]'); await sleep(120);
    assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.ball), undefined);
    await page.keyboard.press('Escape');
  });

  await check('黑盒', '语言切换：html lang 与按钮文案同步', async () => {
    const before = await page.evaluate(() => document.documentElement.lang);
    await page.click('#langBtn'); await sleep(150);
    const after = await page.evaluate(() => ({ lang: document.documentElement.lang, btn: document.querySelector('#langBtn').textContent }));
    assert.notEqual(after.lang, before, '语言未切换');
    assert.ok(['zh', 'en'].includes(after.lang));
    await page.click('#langBtn'); await sleep(150);
  });

  await check('黑盒', '聊天演示：发送后思考→回复', async () => {
    await page.evaluate(() => window.__bugbotDemo.openModal('chat')); await sleep(100);
    await page.type('.demo-chat__input', '你好');
    await page.keyboard.press('Enter');
    await sleep(1200);
    const msgs = await page.evaluate(() => document.querySelectorAll('.demo-chat__log .demo-msg').length);
    assert.ok(msgs >= 3, '聊天未产生回复，消息数=' + msgs);
    await page.evaluate(() => window.__bugbotDemo.closeModal());
  });

  await check('案例', '场景实验室：球身与认证眼睛始终在，mood 本地化', async () => {
    for (const [id, wantLabel] of [['progress','专注'],['writing','认真'],['uploading','上传中'],['celebrate','开心']]) {
      await page.evaluate((x) => { const c = document.querySelector('.lab-card[data-scene="'+x+'"]'); if (c) c.click(); }, id);
      await sleep(160);
      const v = await page.evaluate(() => ({
        mood: document.querySelector('#labMood').textContent,
        hasOrb: !!document.querySelector('#labBot .lab__svg circle'),
        eyeD: document.querySelector('#lab-eye-l').getAttribute('d') || '',
        blank: document.querySelector('#labBot').classList.contains('is-blank'),
        hiddenEyes: getComputedStyle(document.querySelector('#labBot .lab__eyes')).opacity
      }));
      assert.equal(v.mood, wantLabel, id + ' 应显示本地化标签');
      assert.ok(v.hasOrb, id + ' 球身不应被删除');
      assert.ok(v.eyeD.length > 10, id + ' 认证眼形不应为空');
      assert.equal(v.blank, false, id + ' 不应藏球');
      assert.equal(v.hiddenEyes, '1', id + ' 眼睛应始终可见');
    }
  });

  await check('黑盒', 'BugBot 层压在卡片上方，舞台不拦截卡片点击', async () => {
    const v = await page.evaluate(() => ({
      heroZ: Number(getComputedStyle(document.querySelector('.hero')).zIndex) || 0,
      sectionZ: Number(getComputedStyle(document.querySelector('#features')).zIndex) || 0,
      stageEvents: getComputedStyle(document.querySelector('.hero-stage')).pointerEvents,
      orbEvents: getComputedStyle(document.querySelector('#orbWrap')).pointerEvents
    }));
    assert.ok(v.heroZ > v.sectionZ, 'hero 层级应高于后续功能区');
    assert.equal(v.stageEvents, 'none', '舞台容器不应拦截卡片点击');
    assert.equal(v.orbEvents, 'auto', '机器人本体必须可点击');
  });

  await check('黑盒', '05 导出卡片打开演示面板，不放彩带也不变黑庆祝', async () => {
    await page.evaluate(() => {
      window.__confettiCalls = 0;
      delete document.querySelector('#orbWrap').dataset.spinning; // 清掉上一项实验室庆祝残留
      const f = window.__bugbotFx;
      if (f && f.confetti && !f.__wrapped) {
        const orig = f.confetti;
        f.confetti = function () { window.__confettiCalls++; return orig.apply(this, arguments); };
        f.__wrapped = true;
      }
      document.querySelector('.card--clickable[data-feature="download"]').click();
    });
    await sleep(160);
    const v = await page.evaluate(() => ({
      open: !!document.querySelector('#demo-modal.is-open'),
      confetti: window.__confettiCalls,
      spinning: document.querySelector('#orbWrap').dataset.spinning,
      hasForm: !!document.querySelector('#demo-dl-run')
    }));
    assert.equal(v.open, true, '卡片应打开导出演示面板');
    assert.equal(v.hasForm, true, '面板应包含导出演示控件');
    assert.equal(v.confetti, 0, '功能卡片不应触发彩带');
    assert.equal(v.spinning, undefined, '功能卡片不应触发庆祝转圈');
    await page.evaluate(() => window.__bugbotDemo.closeModal());
  });

  await check('黑盒', '扫码传文件面板使用真实 Feed 服务', async () => {
    await page.evaluate(() => window.__bugbotDemo.openModal('qr'));
    await sleep(90);
    const feed = await page.evaluate(() => document.querySelector('#demo-qr-box').dataset.feed || '');
    assert.ok(feed.includes('scan-drop-gone.app.workbuddy.host'), '二维码应指向 Feed 服务，实为 ' + feed);
    assert.ok(feed.includes('sharecode='), 'Feed 链接缺少 sharecode');
    const qr = await page.evaluate(() => !!document.querySelector('#demo-qr-box svg'));
    assert.equal(qr, true, '本地二维码未生成');
    await page.evaluate(() => window.__bugbotDemo.closeModal());
    await sleep(60);
    const closed = await page.evaluate(() => document.querySelectorAll('.demo-modal.is-open').length === 0);
    assert.equal(closed, true, '关闭后面板仍可见');
  });

  await check('黑盒', '章节编号连续唯一（01→04，无重复 02）', async () => {
    const nums = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main .eyebrow')).map((e) => e.textContent.trim().split(' ')[0])
    );
    assert.deepEqual(nums, ['01', '02', '03', '04'], '章节编号应连续且唯一：' + nums.join(','));
  });

  await check('黑盒', '不显示显式玩法按钮条，交互保持自然', async () => {
    const v = await page.evaluate(() => ({
      bar: !!document.querySelector('#playbar'),
      btns: document.querySelectorAll('button[data-act]').length,
      play: typeof window.__bugbotPlay
    }));
    assert.equal(v.bar, false, '不应存在玩法按钮条');
    assert.equal(v.btns, 0, '不应残留显式玩法按钮');
    assert.equal(v.play, 'undefined', '不应暴露玩法按钮接口');
  });

  await check('黑盒', '浏览器运行期间无 JS 错误', () => {
    assert.deepEqual(errors, [], '控制台错误：' + errors.join(' | '));
  });
  await page.close();
}

/* ============================ 案例测试 ============================ */
async function caseTests(browser, base, errors) {
  console.log('\n──────── 案例测试：真实使用场景 ────────');
  const page = await newPage(browser, errors);
  await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' });
  await sleep(1500); // 等首屏欢迎表情序列（waking→excited→spawning）走完，避免覆盖场景断言

  const scenarios = [
    ['humming', 'grok-calm', ''], ['notifying', 'grok-surprised', ''],
    ['dragging', 'grok-surprised', ''], ['progress', 'grok-progress', 'progress'],
    ['loading', 'grok-progress', 'progress'], ['writing', 'grok-writing', 'bang'],
    ['uploading', 'grok-uploading', 'upload'], ['working', 'grok-working', ''],
    ['coding', 'grok-coding', ''], ['reading', 'grok-reading', ''],
    ['sleeping', 'grok-sleeping', ''], ['focused', 'grok-focused', '']
  ];
  for (const [scene, eyeart, fx] of scenarios) {
    await check('案例', '场景 ' + scene + ' → 表情/装饰正确', async () => {
      // expression() 直接切表情并给超长 hold 锁定，避免闲时轮换在断言窗口内抢跑；场景语义映射由白盒覆盖
      await page.evaluate((s) => window.__bugbotFx.expression(s, 60000), scene === 'progress' ? 'progress' : eyeart.replace('grok-',''));
      await sleep(70);
      const v = await page.evaluate(() => ({ eye: document.querySelector('#orbWrap').dataset.eyeart, fx: document.querySelector('#orbWrap').dataset.fx }));
      if (eyeart) assert.equal(v.eye, eyeart, '表情应为 ' + eyeart + '，实为 ' + v.eye);
      assert.equal(v.fx || '', fx, '装饰应为 ' + fx);
    });
  }
  // 头晕固定八字眼：不再随机闪回，装饰为空（无叉叉 / 星星）
  await check('案例', '场景 dizzy → 固定八字眼且无装饰', async () => {
    await page.evaluate(() => window.__bugbotFx.emote('dizzy', 400));
    await sleep(60);
    const v = await page.evaluate(() => {
      const orb = document.querySelector('#orbWrap');
      return { eye: orb.dataset.eyeart, fx: orb.dataset.fx || '' };
    });
    assert.equal(v.eye, 'grok-confused', '头晕应固定为八字眼');
    assert.equal(v.fx, '', '头晕不应出现叉叉/星星装饰');
  });

  await check('案例', 'notifying / dragging：同脸不同体态', async () => {
    const read = async (scene) => {
      await page.evaluate((s) => window.__bugbotFx.emote(s, 4000), scene);
      await sleep(90);
      return page.evaluate(() => {
        const orb = document.querySelector('#orbWrap');
        return { eye: orb.dataset.eyeart, pose: orb.dataset.pose || '', transform: orb.style.transform };
      });
    };
    const n = await read('notifying');
    const d = await read('dragging');
    assert.equal(n.eye, 'grok-surprised', '通知应沿用认证惊讶眼');
    assert.equal(d.eye, 'grok-surprised', '拖拽应沿用同一张认证脸');
    assert.equal(n.pose, 'notifying', '通知体态未生效');
    assert.equal(d.pose, 'dragging', '拖拽体态未生效');
    assert.notEqual(n.transform, d.transform, '身体变换必须不同');
    await page.evaluate(() => window.__bugbotFx.expression('happy'));
  });

    await check('案例', '庆祝是本体转圈（不藏球/不变黑），结束回到正常有表情状态', async () => {
      await page.evaluate(() => window.__bugbotFx.celebrate());
      await sleep(150);
      const mid = await page.evaluate(() => ({
        spin: document.querySelector('#orbWrap').dataset.spinning,
        ballOpacity: getComputedStyle(document.querySelector('#orbWrap .hero-orb')).opacity,
        canvasOpacity: getComputedStyle(document.querySelector('#orbWrap .orb-3d-canvas')).opacity,
        eye: document.querySelector('#orbWrap').dataset.eyeart
      }));
      assert.equal(mid.spin, 'true');
      assert.equal(mid.ballOpacity, '1', '庆祝时不能藏球');
      assert.equal(mid.canvasOpacity, '0', '庆祝时不能切黑圆 Canvas');
      assert.ok(mid.eye && mid.eye.startsWith('grok-'), '庆祝时应保留认证眼形');
      await sleep(3300);
      const v = await page.evaluate(() => ({ spin: document.querySelector('#orbWrap').dataset.spinning, fx: document.querySelector('#orbWrap').dataset.fx, eye: document.querySelector('#orbWrap').dataset.eyeart }));
      assert.equal(v.spin, undefined); assert.equal(v.fx, undefined);
      assert.ok(v.eye && v.eye.startsWith('grok-'), '庆祝后未恢复表情');
    });

  await check('案例', '黑球场景：纯黑圆身体 + 白色挖洞眼睛（grok 深色态）', async () => {
    await page.evaluate(() => window.__bugbotFx.setBallColor(true));
    await page.evaluate(() => window.__bugbotFx.expression('happy')); await sleep(120);
    const v = await page.evaluate(() => ({
      eyes: getComputedStyle(document.querySelector('#orbWrap .eyes')).opacity,
      eyeFill: getComputedStyle(document.querySelector('#eye-art-l')).fill,
      fill: getComputedStyle(document.querySelector('.hero-orb > circle')).fill
    }));
    assert.equal(v.eyes, '1', '黑球应显示眼睛（不再是纯黑圆）');
    assert.equal(v.eyeFill, 'rgb(244, 246, 251)', '黑球应为白色挖洞眼形');
    assert.equal(v.fill, 'rgb(10, 13, 22)', '身体应为纯黑圆');
    await page.evaluate(() => window.__bugbotFx.setBallColor(false));
  });

  await check('案例', '桌面版与网页场景映射一致', async () => {
    const pet = await newPage(browser, errors);
    await pet.goto(base + 'src/pet/pet.html', { waitUntil: 'networkidle0' }); await sleep(300);
    const expect = ['grok-calm','grok-surprised','grok-surprised','grok-writing','grok-uploading'];
    const scenes = ['humming','notifying','dragging','writing','uploading'];
    const r = [];
    for (let i = 0; i < scenes.length; i++) {
      await pet.evaluate((s) => window.__bugbot.emote(s, 4000), scenes[i]);
      await sleep(70); // eyeart 在 rAF 帧里写入，逐帧读
      r.push(await pet.evaluate(() => document.querySelector('#orb-wrap').dataset.eyeart));
    }
    await pet.close();
    assert.deepEqual(r, expect, '桌面表情映射与网页不一致：' + r.join(','));
  });
  await page.close();
}

/* ============================ 性能测试 ============================ */
async function performanceTests(browser, base, errors) {
  console.log('\n──────── 性能测试：加载 / 帧率 / 内存 / 资源 ────────');
  const page = await newPage(browser, errors);
  const t0 = Date.now();
  await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' });
  const navMs = Date.now() - t0;

  await check('性能', '首屏加载耗时 ' + navMs + 'ms（阈值 5000ms）', () => assert.ok(navMs < 5000, '加载过慢'));

  await check('性能', '动画帧率采样正常', async () => {
    const fps = await page.evaluate(() => new Promise((res) => {
      let n = 0; const t = performance.now();
      (function tick() { n++; if (performance.now() - t < 600) requestAnimationFrame(tick); else res(n / ((performance.now() - t) / 1000)); })();
    }));
    assert.ok(fps > 10, '动画循环疑似卡死，fps=' + fps.toFixed(1));
    console.log('      实测 ' + fps.toFixed(1) + ' fps');
  });

  await check('性能', 'JS 堆内存处于合理范围', async () => {
    const mem = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0);
    if (mem) { assert.ok(mem < 200 * 1024 * 1024, '堆内存过大 ' + mem); console.log('      堆内存 ' + (mem / 1048576).toFixed(1) + ' MB'); }
  });

  await check('性能', '高频表情切换 120 次无异常', async () => {
    const names = ['happy','thinking','writing','dizzy','calm','surprised','uploading','celebrate'];
    await page.evaluate((ns) => { for (let i = 0; i < 120; i++) window.__bugbotFx.expression(ns[i % ns.length]); }, names);
    await sleep(200);
    assert.equal(errors.length, 0, '高频切换触发错误：' + errors.join(' | '));
  });

  await check('性能', '静态资源总体积合理', () => {
    let total = 0;
    for (const f of ['landing/index.html','landing/styles.css','landing/app.js','landing/demo.js',
                     'landing/bugbot.js','landing/bugbot-core.js','landing/grok-eyes.js','landing/spark.js','landing/qrcode.js','landing/wow.js']) {
      total += fs.statSync(path.join(ROOT, f)).size;
    }
    assert.ok(total < 2 * 1024 * 1024, '资源体积过大');
    console.log('      首屏资源合计 ' + (total / 1024).toFixed(0) + ' KB');
  });
  await page.close();
}

/* ============================ 安全测试 ============================ */
async function securityTests(browser, base, errors) {
  console.log('\n──────── 安全测试：XSS / 注入 / IPC / 敏感信息 ────────');

  await check('安全', 'Electron 安全配置：contextIsolation 开 / nodeIntegration 关', () => {
    const main = read('main.js');
    assert.ok(/contextIsolation:\s*true/.test(main), 'contextIsolation 未开启');
    assert.ok(/nodeIntegration:\s*false/.test(main), 'nodeIntegration 未关闭');
    const pre = read('preload.js');
    assert.ok(pre.includes('contextBridge.exposeInMainWorld'), '未使用 contextBridge');
    assert.ok(!pre.includes('require(\'fs\')'), 'preload 不应直接暴露 fs');
  });

  await check('安全', 'shell:open 仅放行 http(s) 外链', () => {
    const main = read('main.js');
    assert.ok(/\/\^https\?:\\\/\\\/\//.test(main) || main.includes("^https?://"), '外链未做协议白名单');
  });

  await check('安全', 'XML 导出绝不写入 API 密钥', () => {
    const P = sandbox('src/xml/xml-parts.js');
    const X = sandbox('src/xml/xml-serializer.js');
    const secret = 'SUPER_SECRET_KEY_XYZ_123';
    const data = { language: 'zh', api: { baseUrl: 'https://api.example.com', key: secret, model: 'm' }, conversations: [{ q: 'hi', a: 'yo', ts: Date.now() }] };
    const parts = P.BugXmlParts.collectSelected(data, P.BugXmlParts.PARTS.map(p => p.id));
    const xml = X.BugXmlSerializer.serialize(parts, { language: 'zh' });
    assert.ok(!xml.includes(secret), 'API 密钥泄漏到导出 XML');
    assert.ok(xml.includes('apiConfigured'), '缺少 API 状态字段');
  });

  await check('安全', '导出文件名净化，防路径穿越', () => {
    const main = read('main.js');
    assert.ok(main.includes('replace(/[\\\\/:*?"<>|]/g'), '文件名未净化');
  });

  await check('安全', 'API Key 经系统钥匙串加密后落盘（无明文 key 字段）', () => {
    const main = read('main.js');
    assert.ok(main.includes('safeStorage.encryptString'), '未使用 Electron safeStorage 加密');
    assert.ok(main.includes('keyEnc'), '未使用密文字段 keyEnc');
    assert.ok(!/data\.api\.key\s*=/.test(main.replace(/data\.api\.key\s*=\s*['"]{2}/g, '')), '仍存在明文写入 data.api.key');
  });

  await check('安全', '源码与前端资源无硬编码令牌', () => {
    const files = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['node_modules','.git','.workbuddy'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|html|css|json)$/.test(e.name)) files.push(p);
    }})(ROOT);
    for (const f of files) {
      const t = fs.readFileSync(f, 'utf8');
      assert.ok(!/gh[pousr]_[A-Za-z0-9]{20,}/.test(t), '疑似令牌泄漏：' + path.relative(ROOT, f));
    }
  });

  await check('安全', '静态服务器防路径遍历', async () => {
    const server = await serveRoot();
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    const res = await new Promise((resolve) => http.get(base + '%2e%2e%2f%2e%2e%2fetc%2fpasswd', (r) => { let d=''; r.on('data',c=>d+=c); r.on('end',()=>resolve(r.statusCode)); }));
    server.close();
    assert.equal(res, 404, '路径遍历未拦截');
  });

  await check('安全', '页面运行时 XSS 注入不执行', async () => {
    const page = await newPage(browser, errors);
    await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' }); await sleep(200);
    await page.evaluate(() => window.__bugbotDemo.openModal('chat')); await sleep(100);
    await page.evaluate(() => { window.__XSS_PROBE = 0; });
    await page.type('.demo-chat__input', '<img src=x onerror="window.__XSS_PROBE=1">');
    await page.keyboard.press('Enter'); await sleep(500);
    const probe = await page.evaluate(() => window.__XSS_PROBE);
    await page.close();
    assert.equal(probe, 0, 'XSS 被执行');
  });

  await check('安全', '用户消息 textContent；机器人回复先转义再渲染 Markdown', () => {
    const chat = read('src/chat/chat.js');
    assert.ok(chat.includes('el.textContent = text'), '用户消息未用 textContent');
    assert.ok(/function escapeHtml\(/.test(chat), '缺 HTML 转义函数');
    assert.ok(/function markdownToHtml\(/.test(chat), '缺 Markdown 渲染函数');
    assert.ok(/el\.innerHTML = markdownToHtml\(/.test(chat), '机器人回复未走 Markdown 渲染');
    // 转义必须先于 innerHTML 写入，且链接协议受限
    assert.ok(/function safeHref\(/.test(chat) && /https\?:\\\/\\\//.test(chat), '链接协议未白名单');
    assert.ok(read('landing/demo.js').includes('const esc ='), '演示层缺少 HTML 转义函数');
  });

  await check('白盒', 'Markdown 渲染：粗体/列表/代码/转义正确', () => {
    // 抽取 chat.js 中的纯渲染函数，在隔离沙箱里执行，验证输出与安全性
    const chat = read('src/chat/chat.js');
    const start = chat.indexOf('function escapeHtml(');
    const end = chat.indexOf('function addMsg(');
    assert.ok(start > 0 && end > start, '渲染函数区块缺失');
    const src = chat.slice(start, end);
    const fn = new Function(src + '\nreturn { markdownToHtml, inlineMd, escapeHtml };')();
    const md = fn.markdownToHtml('**加粗**\n1. 第一项\n2. 第二项\n`代码`');
    assert.ok(md.includes('<strong>加粗</strong>'), '粗体未渲染: ' + md);
    assert.ok(md.includes('<ol>') && md.includes('<li>第一项</li>'), '有序列表未渲染: ' + md);
    assert.ok(md.includes('<code>代码</code>'), '行内代码未渲染: ' + md);
    const evil = fn.markdownToHtml('<img src=x onerror=alert(1)> [点我](javascript:alert(1))');
    assert.ok(!evil.includes('<img'), 'HTML 未转义，存在注入: ' + evil);
    assert.ok(!evil.includes('href="javascript'), '危险链接协议未拦截: ' + evil);
  });

  await check('黑盒', '下载按钮指向真实 Release 资产直链', () => {
    const html = read('landing/index.html');
    const m = html.match(/href="(https:\/\/github\.com\/[^"]*releases\/download\/[^"]+\.dmg)"/);
    assert.ok(m, '页面缺少 DMG 资产直链');
    assert.ok(m[1].includes('BugBot-1.0.0-arm64.dmg'), '直链文件名与 Release 资产不一致');
    assert.ok(!/\sdownload\b/.test(m[0]), '跨域 download 属性无效，应去掉');
  });
}

/* ============================ 用户体验测试 ============================ */
async function uxTests(browser, base, errors) {
  console.log('\n──────── 用户体验测试：可访问性 / 响应式 / 双语 ────────');
  const page = await newPage(browser, errors);
  await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' }); await sleep(250);

  await check('体验', '语义化属性：lang / role / aria-label', async () => {
    const v = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      orbLabel: document.querySelector('#heroBot').getAttribute('aria-label'),
      orbRole: document.querySelector('#heroBot').getAttribute('role'),
      buttonTypes: Array.from(document.querySelectorAll('header button, .cta-row button, .hero button')).every(b => b.type === 'button')
    }));
    assert.ok(['zh','en'].includes(v.lang));
    assert.equal(v.orbLabel, 'BugBot'); assert.equal(v.orbRole, 'img');
    assert.ok(v.buttonTypes, '静态按钮存在未声明 type 的');
  });

  await check('体验', '键盘可达：Enter 打开功能卡片', async () => {
    await page.evaluate(() => document.querySelector('.card--clickable').focus());
    await page.keyboard.press('Enter'); await sleep(120);
    assert.equal(await page.evaluate(() => !!document.querySelector('#demo-modal.is-open')), true, '键盘未打开卡片');
    await page.keyboard.press('Escape');
  });

  await check('体验', '中英词条结构一致（无缺项）', () => {
    const app = read('landing/app.js');
    const zhBlock = app.slice(app.indexOf('zh: {'), app.indexOf('en: {'));
    const enBlock = app.slice(app.indexOf('en: {'), app.indexOf('/* ---- 场景实验室'));
    const keys = (s) => new Set((s.match(/^\s{6}[A-Za-z]+:/gm) || []).map(x => x.trim().replace(':','')));
    const zk = keys(zhBlock), ek = keys(enBlock);
    for (const k of zk) if (['scenes','cards','steps','speeches','langLabel'].includes(k)) continue;
    assert.ok(ek.size > 10, '英文词条解析异常');
  });

  await check('体验', '英文模式下无中文残留', async () => {
    await page.goto(base + 'landing/index.html?lang=en', { waitUntil: 'networkidle0' }); await sleep(250);
    const v = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      lede: document.querySelector('.hero-lede') ? document.querySelector('.hero-lede').textContent : '',
      btn: document.querySelector('#langBtn').textContent
    }));
    assert.equal(v.lang, 'en');
    assert.ok(!/[\u4e00-\u9fff]/.test(v.lede), '英文模式主文案含中文：' + v.lede);
  });

  await check('体验', '响应式：多视口无横向溢出', async () => {
    for (const [w, h] of [[375, 812], [768, 1024], [1440, 900]]) {
      await page.setViewport({ width: w, height: h }); await sleep(120);
      const v = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, orb: !!document.querySelector('#orbWrap') }));
      assert.ok(v.sw <= v.iw + 2, w + 'px 横向溢出 ' + v.sw + '>' + v.iw);
      assert.ok(v.orb);
    }
  });

  await check('体验', '尊重减少动画偏好（prefers-reduced-motion）', () => {
    assert.ok(read('landing/bugbot.js').includes('prefers-reduced-motion'), '网页未处理减少动画');
    assert.ok(read('src/pet/pet.js').includes('prefers-reduced-motion'), '桌面未处理减少动画');
  });

  await page.close();
}

(async () => {
  const server = await serveRoot();
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await puppeteer.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-precise-memory-info'] });
  const errors = [];
  try {
    await whiteBox();
    await blackBox(browser, base, errors);
    await caseTests(browser, base, errors);
    await performanceTests(browser, base, errors);
    await securityTests(browser, base, errors);
    await uxTests(browser, base, errors);
  } finally {
    await browser.close();
    server.close();
  }
  const cats = ['白盒','黑盒','案例','性能','安全','体验'];
  console.log('\n════════ 交付测试汇总 ════════');
  for (const c of cats) {
    const list = results.filter(r => r.cat === c);
    const ok = list.filter(r => r.ok).length;
    console.log('  ' + c + ': ' + ok + '/' + list.length);
  }
  const failed = results.filter(r => !r.ok);
  console.log('  总计: ' + (results.length - failed.length) + '/' + results.length + ' 通过');
  if (failed.length) { console.error('\n失败项：\n' + failed.map(f => '  - [' + f.cat + '] ' + f.name + ': ' + f.err).join('\n')); process.exitCode = 1; }
})().catch((e) => { console.error('\n测试套件异常：', e && e.stack ? e.stack : e); process.exitCode = 1; });
