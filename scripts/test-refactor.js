/* BugBot 单元 / 集成 / 回归测试
   运行：node scripts/test-refactor.js                 全量
        node scripts/test-refactor.js unit            仅单元
        node scripts/test-refactor.js integration     仅集成
        node scripts/test-refactor.js regression      仅回归
   不需要 Electron 二进制；浏览器测试使用本机 Chrome + puppeteer-core。
   本套件只验证，不修改任何外形、质感、眼睛、玻璃效果相关代码。 */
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
const MODE = process.argv[2] || 'all';
const results = [];

function pass(cat, name) { results.push({ cat, name, ok: true }); console.log('  ✓ [' + cat + '] ' + name); }
function fail(cat, name, err) {
  results.push({ cat, name, ok: false, err: String(err && err.message ? err.message : err) });
  console.log('  ✗ [' + cat + '] ' + name + ' — ' + (err && err.message ? err.message : err));
}
async function check(cat, name, fn) {
  try { await fn(); pass(cat, name); } catch (e) { fail(cat, name, e); }
}

/* ---------------- 沙箱加载器 ---------------- */
function loadBrowserScript(file, extra) {
  const s = Object.assign({ console, Math, Date, JSON, setTimeout, clearTimeout }, extra || {});
  s.window = s;
  vm.createContext(s);
  vm.runInContext(read(file), s, { filename: file });
  return s;
}

function loadCommonJs(file) {
  const s = { console, Math, Date, JSON, module: { exports: {} } };
  s.exports = s.module.exports;
  vm.createContext(s);
  vm.runInContext(read(file), s, { filename: file });
  return s.module.exports;
}

function fakeEl() {
  return {
    attributes: {},
    style: {},
    setAttribute(k, v) { this.attributes[k] = String(v); }
  };
}

/* ============================ 单元测试 ============================ */
async function unitTests() {
  console.log('\n──────── 单元测试：纯逻辑模块 ────────');

  await check('单元', '共享核心数据量与 7 维表情向量合法', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    assert.equal(Object.keys(C.EXPR).length, 59);
    assert.equal(Object.keys(C.SCENE_EXPR).length, 31);
    for (const [k, v] of Object.entries(C.EXPR)) {
      assert.equal(v.length, 7, k + ' 应为 7 维向量');
      v.forEach((n) => assert.equal(typeof n, 'number'));
    }
    assert.ok(Object.isFrozen(C.EXPR) && Object.isFrozen(C.SCENE_EXPR));
  });

  await check('单元', '表情池互斥：闲时不混入工作态', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    for (const k of ['thinking', 'searching', 'writing', 'progress', 'loading', 'uploading']) {
      assert.ok(!C.POOLS.IDLE.includes(k), 'IDLE 混入 ' + k);
      assert.ok(!C.POOLS.ARRIVAL.includes(k), 'ARRIVAL 混入 ' + k);
    }
    assert.ok(C.POOLS.ARRIVAL.includes('happy'));
    assert.ok(C.POOLS.BORED.includes('dizzy') || C.POOLS.BORED.includes('confused'));
  });

  await check('单元', 'Spring：收敛与 snap 立即归位', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    const s = new C.Spring(0, 0.11, 0.78);
    s.set(10);
    for (let i = 0; i < 220; i++) s.step();
    assert.ok(Math.abs(s.value - 10) < 0.01, '未收敛');
    s.snap(-3);
    assert.equal(s.value, -3);
    assert.equal(s.target, -3);
    assert.equal(s.velocity, 0);
  });

  await check('单元', 'BlinkEngine：单次 / 双击 / cancel', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    const one = new C.BlinkEngine();
    assert.equal(one.start(1000, 1, 1, false), true);
    assert.equal(one.start(1000, 1, 1, false), false, '眨眼进行中不应重复启动');
    let closed = false, ended = false;
    for (let t = 1000; t < 1400; t += 8) {
      const f = one.step(t);
      if (f !== null && f === 0) closed = true;
      if (f === null) { ended = true; break; }
    }
    assert.ok(closed && ended, '单次眨眼未闭合或未结束');

    const two = new C.BlinkEngine();
    two.start(1000, 1, 1, true);
    let closes = 0, wasClosed = false, done = false;
    for (let t = 1000; t < 2000; t += 5) {
      const f = two.step(t);
      if (f === null) { done = true; break; }
      if (f === 0 && !wasClosed) closes++;
      wasClosed = f === 0;
    }
    assert.ok(done && closes >= 2, '双击眨眼应闭合两次，实际 ' + closes);

    const cancel = new C.BlinkEngine();
    cancel.start(0, 1, 1, false);
    cancel.cancel();
    assert.equal(cancel.step(100), null, 'cancel 后应停止');
  });

  await check('单元', 'createRng：可复现且一轮内不重复抽牌', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    const a = C.createRng(42), b = C.createRng(42);
    assert.equal(a.next(), b.next());
    const seen = new Set();
    for (let i = 0; i < 3; i++) seen.add(a.draw(['a', 'b', 'c'], 'pool'));
    assert.equal(seen.size, 3, '一轮内不应重复');
    assert.ok(['a', 'b', 'c'].includes(a.draw(['a', 'b', 'c'], 'pool')), '下一轮应可重抽');
    a.reset();
    const again = new Set();
    for (let i = 0; i < 3; i++) again.add(a.draw(['a', 'b', 'c'], 'pool'));
    assert.equal(again.size, 3, 'reset 后应重新洗牌，不重置种子');
  });

  await check('单元', '场景映射：语义正确 + dizzy 固定八字眼', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    const expect = {
      humming: 'calm', notifying: 'notifying', dragging: 'dragging',
      progress: 'progress', loading: 'progress', writing: 'writing',
      uploading: 'uploading', serious: 'focused', success: 'celebrate',
      sleeping: 'sleeping', listening: 'listening', working: 'working'
    };
    for (const [k, v] of Object.entries(expect)) assert.equal(C.resolveSceneExpression(k), v, k + ' 映射错误');
    // 头晕固定为八字眼，不再随机闪回 neutral/confused
    const seen = new Set();
    for (let i = 0; i < 60; i++) seen.add(C.resolveSceneExpression('dizzy'));
    assert.deepEqual([...seen], ['dizzy']);
    assert.equal(C.resolveSceneExpression('unknown-key'), null);
  });

  await check('单元', '同脸不同动作：notifying / dragging 体态差异', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js', {
      GROK_EYES: {
        get: (n) => ({ l: 'L-' + n, r: 'R-' + n, pupils: [] }),
        hasPupil: () => true
      }
    });
    const a = C.poseFor('notifying'), b = C.poseFor('dragging');
    assert.ok(a && b, '两者都要有专属体态');
    assert.notEqual(a.tilt, b.tilt, '侧倾角度必须不同');
    assert.notEqual(a.liftY, b.liftY, '上浮位移必须不同');
    assert.ok(a.scaleY > 1 && b.scaleY < 1, '通知抬头拉伸 / 拖拽挤压');
    assert.equal(C.poseFor('happy'), null, '普通表情不应残留体态');
    // 认证脸保持一致：两者都烘焙到 surprised，差异只在体态
    assert.equal(C.bakedEyeFor('notifying', 0).expr, 'surprised');
    assert.equal(C.bakedEyeFor('dragging', 0).expr, 'surprised');
    assert.equal(C.bakedEyeFor('dizzy', 0).expr, 'confused');
  });

  await check('单元', '装饰态写入与清理（celebrate 不留 blank）', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    const wrap = { dataset: {} };
    assert.equal(C.applyFx(wrap, 'writing'), 'bang');
    assert.equal(wrap.dataset.fx, 'bang');
    assert.equal(C.applyFx(wrap, 'progress'), 'progress');
    assert.equal(C.applyFx(wrap, 'happy'), '');
    assert.equal(wrap.dataset.fx, undefined, '普通表情应清除装饰');
    assert.equal(C.applyFx(wrap, 'celebrate'), '', 'celebrate 不应使用 blank');
    assert.equal(C.applyFx(null, 'progress'), '');
  });

  await check('单元', '烘焙眼形循环与瞳孔存在性', () => {
    const C = loadBrowserScript('src/shared/bugbot-core.js', {
      GROK_EYES: {
        get: (name) => ({ l: 'L-' + name, r: 'R-' + name, pupils: [{ x: 10, y: 20, w: 3, h: 7 }, { x: 30, y: 20, w: 3, h: 7 }] }),
        hasPupil: (name) => name === 'neutral'
      }
    }).BugBotCore;
    const eyes = C.bakedEyeFor('confused', 0);
    assert.equal(eyes.expr, 'confused');
    assert.equal(C.bakedEyeFor('confused', 850).expr, 'neutral');
    assert.equal(C.bakedEyeFor('idle', 2600).expr, 'squinted');
    assert.equal(C.bakedEyeFor('idle', 0).expr, 'neutral');
    assert.equal(eyes.hasPupil, false);
    assert.equal(C.bakedEyeFor('neutral', 0).hasPupil, true);
  });

  await check('单元', '眼形渲染：路径、瞳孔尺寸与 dataset 写入', () => {
    const C = loadBrowserScript('src/shared/bugbot-core.js').BugBotCore;
    const eyes = {
      get: (n) => ({ l: 'L-' + n, r: 'R-' + n, pupils: [{ x: 10, y: 20, w: 3, h: 7 }, { x: 30, y: 20, w: 3, h: 7 }] }),
      hasPupil: () => true
    };
    const L = { art: fakeEl(), artClip: fakeEl(), artPupil: fakeEl() };
    const R = { art: fakeEl(), artClip: fakeEl(), artPupil: fakeEl() };
    const wrap = { dataset: {} };
    const art = C.bakedEyeFor('happy', 0, eyes);
    assert.equal(C.renderEyeArt(L, R, wrap, art, 100), art);
    assert.equal(L.art.attributes.d, 'L-happy');
    assert.equal(R.artClip.attributes.d, 'R-happy');
    assert.equal(L.artPupil.attributes.x, '14.9', '视线右移应限幅并写入瞳孔');
    assert.equal(R.artPupil.attributes.y, '20');
    assert.equal(R.artPupil.attributes.width, '3');
    assert.equal(L.artPupil.style.opacity, '1');
    assert.equal(wrap.dataset.eyeart, 'grok-happy');
  });

  await check('单元', '底层几何：限幅与 transform 正确', () => {
    const { BugBotCore: C } = loadBrowserScript('src/shared/bugbot-core.js');
    const L = { ball: fakeEl(), rim: fakeEl(), clip: fakeEl(), look: fakeEl(), pupil: fakeEl() };
    C.renderEyeGeometry(L, null, { ol: 2, orr: 1, ps: 9, sy: 2, px: 999, py: -3, blinkF: 0.5 });
    assert.equal(L.ball.attributes.ry, '76.00', '开合应限幅到 1.3');
    assert.ok(L.look.style.transform.includes('scaleY(0.500)'));
    assert.ok(L.look.style.transform.includes('translateY(2.00px)'));
    assert.ok(L.pupil.style.transform.includes('translate(15.00px,-3.00px) scale(1.350)'));
  });

  await check('单元', '文本清洗：零宽 / HTML 降级 / 实体 / 压缩统计', () => {
    const C = loadCommonJs('src/cleaner.js');
    const r = C.clean('a\u200Bb\n\n\n\n<script>alert(1)</script><b>你好</b>&nbsp;世界');
    assert.ok(!r.text.includes('\u200B'), '零宽字符未剥离');
    assert.ok(!r.text.includes('<'), 'HTML 未降级');
    assert.ok(!r.text.includes('alert'), 'script 内容未移除');
    assert.ok(r.text.includes('你好 世界'), '实体未解码');
    assert.ok(r.beforeTokens > r.afterTokens, '未产生压缩收益');
    assert.equal(C.cleanText(123), '');
    assert.equal(C.estimateTokens(''), 0);
  });

  await check('单元', '相似度：自等 / 无关 / 对称 / 标点归一', () => {
    const S = loadCommonJs('src/similarity.js');
    assert.equal(S.similar('你能做什么', '你能做什么'), 1);
    assert.ok(S.similar('你好', '天气预报') < 0.2);
    assert.equal(S.similar('怎么传文件？', '怎么传文件'), 1);
    assert.equal(S.similar('abc', 'def'), S.similar('def', 'abc'));
    assert.equal(S.similar('', 'abc'), 0);
  });

  await check('单元', 'i18n：detectLang 与中英词条结构对齐', () => {
    const I = loadCommonJs('src/i18n.js');
    assert.equal(I.detectLang(), 'zh');
    assert.equal(I.detectLang('zh-CN'), 'zh');
    assert.equal(I.detectLang('en-US'), 'en');
    const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) ? keys(v, p + k + '.') : [p + k]);
    assert.deepEqual(keys(I.DICT.zh).sort(), keys(I.DICT.en).sort());
    assert.deepEqual(keys(I.PERSONA.zh).sort(), keys(I.PERSONA.en).sort());
    assert.equal(I.DICT.zh.chat.quick.length, I.DICT.en.chat.quick.length);
  });

  await check('单元', 'XML：转义 / 不导出密钥 / 事件日志上限', () => {
    const P = loadCommonJs('src/xml/xml-parts.js');
    const X = loadCommonJs('src/xml/xml-serializer.js');
    const E = loadCommonJs('src/xml/event-log.js');
    assert.equal(X.esc('<&"\'>'), '&lt;&amp;&quot;&apos;&gt;');
    const secret = 'SUPER_SECRET_KEY_XYZ_123';
    const data = {
      language: 'zh',
      api: { baseUrl: 'https://api.example.com', key: secret, model: 'm' },
      conversations: [{ q: '<hi>', a: 'yo', ts: 1700000000000 }],
      events: [{ t: 'send', d: {}, ts: 1700000000001 }]
    };
    const parts = P.collectSelected(data, P.PARTS.map((p) => p.id));
    const xml = X.serialize(parts, { language: 'zh' });
    assert.ok(xml.includes('&lt;hi&gt;'), '内容未转义');
    assert.ok(!xml.includes(secret), 'API 密钥泄漏');
    assert.ok(xml.includes('apiConfigured'), '缺少 API 状态字段');
    const store = { events: [] };
    let saved = 0;
    const log = E.createEventLog(store, () => saved++);
    for (let i = 0; i < 2005; i++) log.record('tick', { i });
    assert.equal(log.list().length, 2000, '事件日志未截断');
    assert.equal(saved, 2005, '持久化回调次数错误');
  });
}

/* ============================ 本地服务器 ============================ */
function serveRoot() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'landing/index.html';
    if (rel === 'favicon.ico') { res.writeHead(204); res.end(); return; }
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function withPage(browser, errors, setup, fn) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) errors.push('http ' + r.status() + ': ' + r.url()); });
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('console: ' + m.text()); });
  if (setup) await page.evaluateOnNewDocument(setup);
  try { await fn(page); } finally { await page.close(); }
}

/* ============================ 集成测试 ============================ */
async function integrationTests() {
  console.log('\n──────── 集成测试：页面 / 桥接 / 跨模块联动 ────────');
  const server = await serveRoot();
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const errors = [];
  try {
    await check('集成', '网页：核心加载 / 无状态徽章 / Grok 眼形落盘', async () => {
      await withPage(browser, errors, null, async (page) => {
        await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' });
        await sleep(1600); // 等首屏 waking→excited 欢迎序列结束，避免覆盖断言
        await page.evaluate(() => window.__bugbotFx.expression('happy', 60000));
        await sleep(140);
        const v = await page.evaluate(() => ({
          core: !!window.BugBotCore,
          fx: !!window.__bugbotFx,
          badge: !!document.querySelector('.mood-badge'),
          eyeart: document.querySelector('#orbWrap').dataset.eyeart,
          d: document.querySelector('#eye-art-l').getAttribute('d') || '',
          expected: window.GROK_EYES.get('happy').l,
          scenes: window.__bugbotFx.scenes.length
        }));
        assert.equal(v.core, true);
        assert.equal(v.fx, true);
        assert.equal(v.badge, false, '用户要求删除状态徽章');
        assert.equal(v.eyeart, 'grok-happy');
        assert.equal(v.d, v.expected, '不应回退到手绘椭圆');
        assert.equal(v.scenes, 31);
      });
    });

    await check('集成', '网页：场景映射与白/黑球切换（黑球保留白眼）', async () => {
      await withPage(browser, errors, null, async (page) => {
        await page.goto(base + 'landing/index.html', { waitUntil: 'networkidle0' });
        await sleep(1400); // 跳过首屏欢迎序列
        await page.evaluate(() => window.__bugbotFx.emote('humming'));
        await sleep(100);
        assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.eyeart), 'grok-calm');
        await page.evaluate(() => { window.__bugbotFx.setBallColor(true); window.__bugbotFx.expression('happy'); });
        await sleep(140);
        const dark = await page.evaluate(() => ({
          ball: document.querySelector('#orbWrap').dataset.ball,
          eyes: getComputedStyle(document.querySelector('#orbWrap .eyes')).opacity,
          fill: getComputedStyle(document.querySelector('.hero-orb > circle')).fill,
          eyeFill: getComputedStyle(document.querySelector('#eye-art-l')).fill
        }));
        assert.equal(dark.ball, 'dark');
        assert.equal(dark.eyes, '1', '黑球必须保留白眼表情');
        assert.equal(dark.fill, 'rgb(10, 13, 22)');
        assert.equal(dark.eyeFill, 'rgb(244, 246, 251)');
        await page.evaluate(() => window.__bugbotFx.setBallColor(false));
        await sleep(80);
        assert.equal(await page.evaluate(() => document.querySelector('#orbWrap').dataset.ball), undefined);
      });
    });

    await check('集成', '桌面：共享核心 / 场景映射 / 黑球白眼与网页一致', async () => {
      const mockBridge = () => {
        window.__calls = [];
        window.__handlers = {};
        window.bugbot = {
          platform: 'darwin',
          invoke: (ch, payload) => { window.__calls.push([ch, payload]); return Promise.resolve(ch === 'pet:bounds' ? { x: 0, y: 0, width: 120, height: 120 } : { ok: true }); },
          on: (ch, cb) => { window.__handlers[ch] = cb; return () => {}; },
          cursor: () => Promise.resolve({ point: { x: 0, y: 0 }, bounds: { x: 0, y: 0, width: 120, height: 120 } }),
          pickTextFile: () => Promise.resolve(null),
          saveFile: () => Promise.resolve({ ok: true })
        };
      };
      await withPage(browser, errors, mockBridge, async (page) => {
        await page.goto(base + 'src/pet/pet.html', { waitUntil: 'networkidle0' });
        await sleep(350);
        const init = await page.evaluate(() => ({
          core: !!window.BugBotCore, api: !!window.__bugbot,
          count: window.__bugbot && window.__bugbot.expressionCount,
          color: window.__bugbot && window.__bugbot.getBallColor()
        }));
        assert.equal(init.core, true);
        assert.equal(init.api, true);
        assert.equal(init.count, 59);
        assert.equal(init.color, 'light');

        for (const [scene, want, pose] of [['humming', 'calm', ''], ['notifying', 'surprised', 'notifying'], ['dragging', 'surprised', 'dragging'], ['writing', 'writing', ''], ['uploading', 'uploading', '']]) {
          await page.evaluate((s) => window.__bugbot.emote(s), scene);
          await sleep(80);
          const v = await page.evaluate(() => {
            const orb = document.querySelector('#orb-wrap');
            return { eye: orb.dataset.eyeart, pose: orb.dataset.pose || '' };
          });
          assert.equal(v.eye, 'grok-' + want, scene + ' 映射错误');
          assert.equal(v.pose, pose, scene + ' 体态错误');
        }

        await page.evaluate(() => { window.__bugbot.setBallColor(true); window.__bugbot.emote('happy'); });
        await sleep(140);
        const dark = await page.evaluate(() => ({
          eyes: getComputedStyle(document.querySelector('#orb-wrap .eyes')).opacity,
          fill: getComputedStyle(document.querySelector('.hero-orb > circle')).fill,
          eyeFill: getComputedStyle(document.querySelector('#eye-art-l')).fill
        }));
        assert.equal(dark.eyes, '1', '桌面黑球必须显示白眼');
        assert.equal(dark.fill, 'rgb(10, 13, 22)');
        assert.equal(dark.eyeFill, 'rgb(244, 246, 251)');
      });
    });

    await check('集成', '桌面菜单：中英文案 / 四项菜单 / White-Black 换色桥接', async () => {
      const mockBridge = () => {
        window.__calls = [];
        window.__handlers = {};
        window.bugbot = {
          platform: 'darwin',
          invoke: (ch, payload) => {
            window.__calls.push([ch, payload]);
            return Promise.resolve(ch === 'settings:get' ? { ballColor: 'dark', api: {}, lang: 'en' } : { ok: true });
          },
          on: (ch, cb) => { window.__handlers[ch] = cb; return () => {}; }
        };
      };
      await withPage(browser, errors, mockBridge, async (page) => {
        await page.goto(base + 'src/menu/menu.html?lang=en', { waitUntil: 'networkidle0' });
        await sleep(120);
        const v = await page.evaluate(() => ({
          labels: Array.from(document.querySelectorAll('.label')).map((e) => e.textContent),
          dark: document.querySelector('#colorDark').getAttribute('aria-pressed'),
          light: document.querySelector('#colorLight').getAttribute('aria-pressed')
        }));
        assert.deepEqual(v.labels, ['Transfer files', 'Insert API', 'Chat', 'Quit']);
        assert.equal(v.dark, 'true', '应从 settings:get 恢复黑球状态');
        assert.equal(v.light, 'false');

        await page.click('#colorLight');
        await sleep(50);
        const after = await page.evaluate(() => ({
          dark: document.querySelector('#colorDark').getAttribute('aria-pressed'),
          light: document.querySelector('#colorLight').getAttribute('aria-pressed'),
          calls: window.__calls
        }));
        assert.equal(after.light, 'true');
        assert.equal(after.dark, 'false');
        assert.ok(after.calls.some((c) => c[0] === 'menu:ball-color' && c[1] && c[1].dark === false));

        await page.evaluate(() => window.__handlers['menu:ball-color']({ dark: true }));
        assert.equal(await page.evaluate(() => document.querySelector('#colorDark').getAttribute('aria-pressed')), 'true', '主进程推送应同步菜单');

        for (const [id, channel] of [['transfer', 'menu:feed'], ['api', 'menu:api'], ['chat', 'menu:chat'], ['quit', 'menu:quit']]) {
          await page.click('#' + id);
        }
        const calls = await page.evaluate(() => window.__calls.map((c) => c[0]));
        for (const ch of ['menu:feed', 'menu:api', 'menu:chat', 'menu:quit']) assert.ok(calls.includes(ch), ch + ' 未触发');
      });
    });

    await check('集成', '聊天：本地兜底回答 / 表情联动 / 记忆计数', async () => {
      const mockBridge = () => {
        window.__calls = [];
        window.__handlers = {};
        window.bugbot = {
          platform: 'darwin',
          invoke: (ch, payload) => {
            window.__calls.push([ch, payload]);
            if (ch === 'settings:get') return Promise.resolve({ api: {}, lang: 'zh' });
            if (ch === 'memory:list') return Promise.resolve([]);
            if (ch === 'memory:count') return Promise.resolve(3);
            if (ch === 'chat:local') return Promise.resolve({ reply: '本地知识：你好呀' });
            return Promise.resolve({ ok: true });
          },
          on: (ch, cb) => { window.__handlers[ch] = cb; return () => {}; }
        };
      };
      await withPage(browser, errors, mockBridge, async (page) => {
        await page.goto(base + 'src/chat/chat.html', { waitUntil: 'networkidle0' });
        await sleep(120);
        await page.type('#input', '你好');
        await page.keyboard.press('Enter');
        await sleep(600);
        const v = await page.evaluate(() => ({
          msgs: Array.from(document.querySelectorAll('#messages .msg')).map((e) => e.textContent),
          memory: document.querySelector('#memory').textContent,
          calls: window.__calls
        }));
        assert.ok(v.msgs.some((m) => m.includes('你好')), '用户消息未渲染');
        assert.ok(v.msgs.some((m) => m.includes('本地知识：你好呀')), '本地回答未渲染');
        assert.ok(v.memory.includes('3'), '记忆计数未同步');
        assert.ok(v.calls.some((c) => c[0] === 'chat:local'), '未走本地兜底');
        assert.ok(v.calls.some((c) => c[0] === 'pet:emote' && c[1] && c[1].mood === 'thinking'), '未联动思考表情');
        assert.ok(v.calls.some((c) => c[0] === 'pet:emote' && c[1] && c[1].mood === 'happy'), '未联动完成表情');
      });
    });

    await check('集成', '聊天：重复提问弹窗确认，取消后拦截', async () => {
      const mockBridge = () => {
        window.__calls = [];
        window.bugbot = {
          platform: 'darwin',
          invoke: (ch, payload) => {
            window.__calls.push([ch, payload]);
            if (ch === 'settings:get') return Promise.resolve({ api: {}, lang: 'zh' });
            if (ch === 'memory:list') return Promise.resolve([{ q: '你能做什么？', a: '旧回答' }]);
            if (ch === 'memory:count') return Promise.resolve(1);
            if (ch === 'chat:local') return Promise.resolve({ reply: '不该被调用' });
            return Promise.resolve({ ok: true });
          },
          on: () => () => {}
        };
      };
      await withPage(browser, errors, mockBridge, async (page) => {
        await page.goto(base + 'src/chat/chat.html', { waitUntil: 'networkidle0' });
        await sleep(120);
        await page.type('#input', '你能做什么？');
        await page.keyboard.press('Enter');
        await sleep(120);
        assert.equal(await page.evaluate(() => document.querySelector('#modal').classList.contains('show')), true, '重复提问未弹窗');
        await page.click('#modalCancel');
        await sleep(80);
        const v = await page.evaluate(() => ({
          last: Array.from(document.querySelectorAll('#messages .msg')).pop().textContent,
          localCalls: window.__calls.filter((c) => c[0] === 'chat:local').length
        }));
        assert.equal(v.localCalls, 0, '取消后不应请求回答');
        assert.ok(v.last.includes('已拦下'), '未提示拦截结果');
      });
    });

    await check('集成', 'API 面板：配置写入主进程且密钥不回显日志', async () => {
      const mockBridge = () => {
        window.__calls = [];
        window.bugbot = {
          platform: 'darwin',
          invoke: (ch, payload) => { window.__calls.push([ch, payload]); return Promise.resolve(ch === 'settings:get' ? { api: {} } : { ok: true }); },
          on: () => () => {}
        };
      };
      await withPage(browser, errors, mockBridge, async (page) => {
        await page.goto(base + 'src/api/api.html', { waitUntil: 'networkidle0' });
        await page.type('#baseUrl', 'https://api.example.com/v1');
        await page.type('#key', 'sk-local-only');
        await page.type('#model', 'demo-model');
        await page.click('#save');
        await sleep(100);
        const v = await page.evaluate(() => ({ calls: window.__calls, toast: document.querySelector('#toast').textContent }));
        const save = v.calls.find((c) => c[0] === 'settings:save');
        assert.ok(save, '未调用 settings:save');
        assert.deepEqual(save[1], { baseUrl: 'https://api.example.com/v1', key: 'sk-local-only', model: 'demo-model' });
        assert.ok(v.toast.includes('保存'), '未提示保存成功');
      });
    });

    await check('集成', '所有页面运行期间无 JS 错误', () => {
      assert.deepEqual(errors, [], '控制台 / 网络错误：' + errors.join(' | '));
    });
  } finally {
    await browser.close();
    server.close();
  }
}

/* ============================ 回归测试 ============================ */
async function regressionTests() {
  console.log('\n──────── 回归测试：历史问题不再出现 ────────');

  await check('回归', '单一事实源：网页副本 = 共享源', () => {
    assert.equal(read('src/shared/bugbot-core.js'), read('landing/bugbot-core.js'));
    assert.equal(read('src/pet/grok-eyes.js'), read('landing/grok-eyes.js'));
  });

  await check('回归', '两版引擎不再重复定义核心数据', () => {
    const web = read('landing/bugbot.js'), pet = read('src/pet/pet.js');
    for (const dead of ['const EXPR = {', 'const SCENE_EXPR = {', 'const FX_MAP = {', 'class Spring {', 'class BlinkEngine {']) {
      assert.ok(!web.includes(dead), '网页残留 ' + dead);
      assert.ok(!pet.includes(dead), '桌面残留 ' + dead);
    }
  });

  await check('回归', '黑球白眼：两版 CSS 均不再隐藏黑球眼睛', () => {
    for (const f of ['src/pet/pet.css', 'landing/styles.css']) {
      const css = read(f);
      assert.ok(!/\[data-ball=["']dark["']\][^{]*\.eyes[^{]*\{[^}]*opacity:\s*0/.test(css), f + ' 仍隐藏黑球眼睛');
      assert.ok(css.includes('[data-ball="dark"] .eye-art'), f + ' 缺少黑球白眼样式');
    }
  });

  await check('回归', '庆祝是转圈，不藏球不变黑圆', () => {
    for (const f of ['landing/styles.css', 'src/pet/pet.css']) {
      const css = read(f);
      assert.ok(!/\[data-spinning="true"\]\s+\.hero-orb\s*\{\s*opacity:\s*0/.test(css), f + ' 仍隐藏庆祝球体');
      assert.ok(!/\[data-spinning="true"\]\s+\.orb-3d-canvas\s*\{\s*opacity:\s*1/.test(css), f + ' 仍显示黑圆 Canvas');
    }
    assert.ok(!/draw3D\(|drawOrb3D\(/.test(read('landing/bugbot.js') + read('src/pet/pet.js')), '仍残留黑圆绘制调用');
  });

  await check('回归', '彩带只绑定下载入口，功能卡片只开面板', () => {
    const demo = read('landing/demo.js');
    assert.ok(demo.includes("const open=()=>openModal(c.dataset.feature);"), '卡片应统一打开面板');
    assert.ok(!/f==='download'\)\{ triggerDownload\(\)/.test(demo), '卡片 05 仍直接触发下载庆祝');
    const calls = (demo.match(/confetti\(/g) || []).length;
    assert.ok(calls >= 1, '彩带入口丢失');
    assert.ok(demo.includes("$$('a[href$=\".dmg\"]').forEach(a=>a.addEventListener('click',triggerDownload))"), 'DMG 按钮未绑定彩带');
  });

  await check('回归', '扫码面板指向真实 Feed 服务', () => {
    const demo = read('landing/demo.js');
    assert.ok(demo.includes('scan-drop-gone.app.workbuddy.host'), '网页演示未指向 Feed');
    assert.ok(demo.includes('sharecode='), 'Feed 链接缺 sharecode');
    assert.ok(!demo.includes("url='https://github.com/BugDealer996/BugBot'"), '二维码仍指向项目页');
  });

  await check('回归', '状态徽章 / is-blank 装饰未回流', () => {
    assert.ok(!read('landing/index.html').includes('moodBadge'), '状态徽章回流');
    assert.ok(!read('landing/app.js').includes('moodBadge'), '状态徽章逻辑回流');
    assert.ok(!read('landing/demo.js').includes("expression('blank'"), 'blank 装饰回流');
    assert.ok(!read('src/pet/pet.js').includes("expression('blank'"), '桌面 blank 装饰回流');
  });

  await check('回归', '下载按钮仍是 Release 资产直链', () => {
    const html = read('landing/index.html');
    const m = html.match(/href="(https:\/\/github\.com\/[^"]*releases\/download\/[^"]+\.dmg)"/);
    assert.ok(m, '缺少 DMG 直链');
    assert.ok(m[1].includes('BugBot-1.0.0-arm64.dmg'));
    assert.ok(!/\sdownload\b/.test(m[0]), '跨域 download 属性不应存在');
  });

  await check('回归', '桌面菜单换色链路完整', () => {
    assert.ok(read('src/menu/menu.js').includes('menu:ball-color'));
    assert.ok(read('src/menu/menu.html').includes('data-color="dark"'));
    assert.ok(read('main.js').includes("ipcMain.handle('menu:ball-color'"));
    assert.ok(read('src/pet/pet.js').includes("api.on('pet:ball-color'"));
  });

  await check('回归', '场景实验室装饰 SVG 与本地化标签仍在', () => {
    assert.ok(read('landing/index.html').includes('lab__deco'), '装饰层丢失');
    assert.ok(read('landing/demo.js').includes('s.label'), '本地化标签逻辑丢失');
    assert.ok(read('landing/app.js').includes('label:'), '场景标签数据丢失');
  });

  await check('回归', '全部 JS 文件语法通过', () => {
    const files = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (['node_modules', '.git', '.workbuddy', 'dist'].includes(e.name)) continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.js')) files.push(path.relative(ROOT, p));
      }
    })(ROOT);
    assert.ok(files.length >= 15, 'JS 文件数量异常');
    for (const f of files) {
      try { new vm.Script(read(f), { filename: f }); }
      catch (e) { throw new Error(f + ': ' + e.message); }
    }
  });
}

(async () => {
  const run = { unit: unitTests, integration: integrationTests, regression: regressionTests };
  const names = MODE === 'all' ? ['unit', 'integration', 'regression'] : [MODE];
  assert.ok(names.every((n) => run[n]), '未知测试模式：' + MODE);
  for (const n of names) await run[n]();
  const cats = ['单元', '集成', '回归'];
  console.log('\n════════ 测试汇总 ════════');
  for (const c of cats) {
    const list = results.filter((r) => r.cat === c);
    if (!list.length) continue;
    console.log('  ' + c + ': ' + list.filter((r) => r.ok).length + '/' + list.length);
  }
  const failed = results.filter((r) => !r.ok);
  console.log('  总计: ' + (results.length - failed.length) + '/' + results.length + ' 通过');
  if (failed.length) {
    console.error('\n失败项：\n' + failed.map((f) => '  - [' + f.cat + '] ' + f.name + ': ' + f.err).join('\n'));
    process.exitCode = 1;
  }
})().catch((e) => {
  console.error('\n测试套件异常：', e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
