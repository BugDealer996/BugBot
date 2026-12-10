/* BugBot 重构后的单元 / 集成 / 回归测试。
   运行：node scripts/test-refactor.js
   不需要 Electron 二进制；浏览器测试使用本机 Chrome + puppeteer-core。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function pass(name) { results.push(name); console.log('  ✓ ' + name); }

/* ---------------- 单元测试 ---------------- */
function loadCore() {
  const sandbox = { console, Math, Date };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('src/shared/bugbot-core.js'), sandbox);
  return sandbox;
}

function fakeEl() {
  return {
    attributes: {},
    style: {},
    setAttribute(k, v) { this.attributes[k] = String(v); }
  };
}

function unitTests() {
  console.log('\n[单元测试] 共享核心');
  const { BugBotCore: C } = loadCore();

  assert.equal(Object.keys(C.EXPR).length, 59);
  assert.equal(Object.keys(C.SCENE_EXPR).length, 31);
  assert.equal(C.FX_MAP.celebrate, '');
  pass('表情 59 个 / 场景 31 个 / celebrate 不再用 blank');

  for (const forbidden of ['thinking', 'searching', 'writing', 'progress', 'loading']) {
    assert.ok(!C.POOLS.IDLE.includes(forbidden), 'IDLE 不能混入 ' + forbidden);
  }
  pass('闲时池不混入工作态与装饰态');

  const s = new C.Spring(0, 0.11, 0.78);
  s.set(10);
  for (let i = 0; i < 200; i++) s.step();
  assert.ok(Math.abs(s.value - 10) < 0.01);
  pass('Spring 收敛到目标值');

  const blink = new C.BlinkEngine();
  blink.start(1000, 1, 1, false);
  let closed = false, ended = false;
  for (let t = 1000; t < 1400; t += 10) {
    const f = blink.step(t);
    if (f !== null && f < 0.05) closed = true;
    if (f === null) { ended = true; break; }
  }
  assert.ok(closed && ended);
  pass('BlinkEngine 完成一次真实眨眼');

  const rngA = C.createRng(42), rngB = C.createRng(42);
  assert.equal(rngA.next(), rngB.next());
  const a = rngA.draw(['a', 'b', 'c'], 'k');
  const b = rngA.draw(['a', 'b', 'c'], 'k');
  assert.notEqual(a, b);
  pass('createRng 可复现且不重复抽牌');

  assert.equal(C.resolveSceneExpression('humming'), 'calm');
  assert.equal(C.resolveSceneExpression('notifying'), 'surprised');
  assert.equal(C.resolveSceneExpression('dragging'), 'surprised');
  assert.equal(C.resolveSceneExpression('progress'), 'progress');
  assert.equal(C.resolveSceneExpression('writing'), 'writing');
  assert.equal(C.resolveSceneExpression('serious'), 'focused');
  const dizzy = new Set();
  for (let i = 0; i < 40; i++) dizzy.add(C.resolveSceneExpression('dizzy'));
  assert.deepEqual([...dizzy].sort(), ['confused', 'dizzy']);
  pass('场景映射：哼歌/通知/拖拽/提问/书写/认真/头晕二选一');

  const sandbox = loadCore();
  sandbox.GROK_EYES = {
    get: (name) => ({ l: 'L-' + name, r: 'R-' + name, pupils: [{ x: 10, y: 20, w: 3, h: 7 }, { x: 30, y: 20, w: 3, h: 7 }] }),
    hasPupil: (name) => name === 'neutral'
  };
  const art1 = C.bakedEyeFor('confused', 0, sandbox.GROK_EYES);
  const art2 = C.bakedEyeFor('confused', 850, sandbox.GROK_EYES);
  assert.equal(art1.expr, 'confused');
  assert.equal(art2.expr, 'neutral');
  assert.equal(art2.hasPupil, true);
  pass('烘焙眼形循环与瞳孔存在性');

  const wrap = { dataset: {} };
  assert.equal(C.applyFx(wrap, 'writing'), 'bang');
  assert.equal(wrap.dataset.fx, 'bang');
  assert.equal(C.applyFx(wrap, 'happy'), '');
  assert.equal(wrap.dataset.fx, undefined);
  pass('装饰态写入与清理');

  const L = { art: fakeEl(), artClip: fakeEl(), artPupil: fakeEl() };
  const R = { art: fakeEl(), artClip: fakeEl(), artPupil: fakeEl() };
  const returned = C.renderEyeArt(L, R, { dataset: {} }, art2, 5);
  assert.equal(returned, art2);
  assert.equal(L.art.attributes.d, 'L-neutral');
  assert.equal(R.artClip.attributes.d, 'R-neutral');
  assert.equal(L.artPupil.style.opacity, '1');
  pass('眼形渲染写入真实 path 与瞳孔位置');
}

/* ---------------- 浏览器集成测试 ---------------- */
function serveRoot() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'landing/index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function browserTests() {
  console.log('\n[集成测试] 浏览器页面');
  const server = await serveRoot();
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('response', (r) => { if (r.status() >= 400) errors.push('http ' + r.status() + ': ' + r.url()); });
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

    /* 网页版 */
    await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' });
    await sleep(500);
    await page.evaluate(() => window.__bugbotFx.expression('happy'));
    await sleep(120);
    const web = await page.evaluate(() => {
      const wrap = document.querySelector('#orbWrap');
      const art = document.querySelector('#eye-art-l');
      return {
        core: !!window.BugBotCore,
        fx: !!window.__bugbotFx,
        badge: !!document.querySelector('.mood-badge'),
        eyeart: wrap.dataset.eyeart || '',
        d: art.getAttribute('d') || '',
        expected: window.GROK_EYES.get('happy').l,
        expressionCount: window.__bugbotFx.expressionCount,
        sceneCount: window.__bugbotFx.scenes.length
      };
    });
    assert.equal(web.core, true);
    assert.equal(web.fx, true);
    assert.equal(web.badge, false, '用户要求取消状态徽章');
    assert.equal(web.eyeart, 'grok-happy');
    assert.equal(web.d, web.expected, '网页必须使用 Grok 烘焙路径，不能回退手绘椭圆');
    assert.equal(web.expressionCount, 59);
    assert.equal(web.sceneCount, 31);
    pass('网页：核心加载 / 徽章移除 / 认证眼形');

    await page.evaluate(() => window.__bugbotFx.emote('humming'));
    await sleep(120);
    assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.eyeart), 'grok-calm');
    pass('网页：humming → calm 场景表情');

    await page.evaluate(() => window.__bugbotFx.setBallColor(true));
    await sleep(150);
    const dark = await page.evaluate(() => ({
      ball: document.querySelector('#orbWrap').dataset.ball,
      eyes: getComputedStyle(document.querySelector('#orbWrap .eyes')).opacity,
      fill: getComputedStyle(document.querySelector('.hero-orb > circle')).fill
    }));
    assert.equal(dark.ball, 'dark');
    assert.equal(dark.eyes, '0');
    assert.equal(dark.fill, 'rgb(10, 13, 22)');
    pass('网页：黑球仍是纯黑圆且隐藏眼睛');

    await page.evaluate(() => window.__bugbotFx.setBallColor(false));
    await sleep(120);
    assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.ball), undefined);
    pass('网页：切回白球');

    await page.evaluate(() => window.__bugbotFx.celebrate());
    assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.spinning), 'true');
    await sleep(3300);
    const after = await page.evaluate(() => ({
      spinning: document.querySelector('#orbWrap').dataset.spinning,
      fx: document.querySelector('#orbWrap').dataset.fx,
      eyeart: document.querySelector('#orbWrap').dataset.eyeart
    }));
    assert.equal(after.spinning, undefined);
    assert.equal(after.fx, undefined);
    assert.equal(after.eyeart, 'grok-happy');
    pass('网页：庆祝结束回到有表情状态');

    /* 桌面版渲染层（IPC 缺席时仍可验证共享引擎） */
    const petPage = await browser.newPage();
    petPage.on('pageerror', (e) => errors.push('pet pageerror: ' + e.message));
    petPage.on('response', (r) => { if (r.status() >= 400) errors.push('pet http ' + r.status() + ': ' + r.url()); });
    petPage.on('console', (m) => { if (m.type() === 'error') errors.push('pet console: ' + m.text()); });
    await petPage.goto(base + 'src/pet/pet.html', { waitUntil: 'networkidle0' });
    await sleep(500);
    const pet = await petPage.evaluate(() => ({
      api: !!window.__bugbot,
      count: window.__bugbot && window.__bugbot.expressionCount,
      color: window.__bugbot && window.__bugbot.getBallColor(),
      core: !!window.BugBotCore
    }));
    assert.equal(pet.core, true);
    assert.equal(pet.api, true);
    assert.equal(pet.count, 59);
    assert.equal(pet.color, 'light');
    pass('桌面：共享核心与调试接口加载');

    await petPage.evaluate(() => window.__bugbot.emote('humming'));
    await sleep(120);
    assert.equal(await petPage.evaluate(() => document.querySelector('#orb-wrap').dataset.eyeart), 'grok-calm');
    pass('桌面：humming → calm 场景表情');

    await petPage.evaluate(() => window.__bugbot.setBallColor(true));
    await sleep(150);
    const petDark = await petPage.evaluate(() => ({
      ball: document.querySelector('#orb-wrap').dataset.ball,
      eyes: getComputedStyle(document.querySelector('#orb-wrap .eyes')).opacity,
      fill: getComputedStyle(document.querySelector('.hero-orb > circle')).fill
    }));
    assert.equal(petDark.ball, 'dark');
    assert.equal(petDark.eyes, '0');
    assert.equal(petDark.fill, 'rgb(10, 13, 22)');
    pass('桌面：黑球与网页一致');

    // 测试用静态服务器没有 favicon.ico；这不是应用错误。
    const realErrors = errors.filter((e) =>
      !e.includes('favicon.ico') &&
      !e.includes('Failed to load resource: the server responded with a status of 404'));
    assert.deepEqual(realErrors, [], '浏览器控制台不应有 JS 错误');
    pass('浏览器运行期间无 JS 错误');
  } finally {
    await browser.close();
    server.close();
  }
}

/* ---------------- 回归测试 ---------------- */
function regressionTests() {
  console.log('\n[回归测试] 单一事实源');
  assert.equal(read('src/shared/bugbot-core.js'), read('landing/bugbot-core.js'));
  assert.equal(read('src/pet/grok-eyes.js'), read('landing/grok-eyes.js'));
  pass('网页副本与共享源完全一致');

  const web = read('landing/bugbot.js');
  const pet = read('src/pet/pet.js');
  for (const dead of ['const EXPR = {', 'const SCENE_EXPR = {', 'const FX_MAP = {', 'class Spring {']) {
    assert.ok(!web.includes(dead), '网页仍残留重复定义：' + dead);
    assert.ok(!pet.includes(dead), '桌面仍残留重复定义：' + dead);
  }
  pass('两版引擎不再重复定义共享数据');

  const menuJs = read('src/menu/menu.js');
  assert.ok(menuJs.includes("menu:ball-color"));
  assert.ok(read('src/menu/menu.html').includes('data-color="dark"'));
  assert.ok(read('main.js').includes("ipcMain.handle('menu:ball-color'"));
  pass('桌面菜单 White / Black 换色链路完整');
}

(async () => {
  unitTests();
  regressionTests();
  await browserTests();
  console.log('\n全部通过：' + results.length + ' 项');
})().catch((err) => {
  console.error('\n测试失败：', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
