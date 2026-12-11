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

  await check('单元', 'API 粘贴即识别：主流服务商前缀自动判定', () => {
    const P = loadCommonJs('src/api/api-profiles.js');
    assert.equal(P.detect('sk-ant-api03-xxxx').id, 'anthropic');
    assert.equal(P.detect('sk-proj-abc').id, 'openai-proj');
    assert.equal(P.detect('sk-' + 'a'.repeat(48)).id, 'openai');
    assert.ok(P.detect('sk-' + 'a'.repeat(48)).baseUrl.includes('openai.com'));
    assert.equal(P.detect('sk-or-v1-abc').id, 'openrouter');
    assert.equal(P.detect('abcdefghij1234567890.abcdefghij1234567890').id, 'zhipu');
    const unknown = P.detect('weird-key');
    assert.equal(unknown.confidence, 'guess');
    assert.equal(P.detect(''), null);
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

  await check('单元', 'Agent 应用白名单：中英别名精确与模糊命中', () => {
    const R = loadCommonJs('src/agent/app-registry.js');
    assert.ok(R.listApps().length >= 30, '白名单过窄');
    assert.equal(R.resolveApp('Safari').name, 'Safari');
    assert.equal(R.resolveApp('微信').name, 'WeChat');
    assert.equal(R.resolveApp('vscode').name, 'Visual Studio Code');
    assert.equal(R.resolveApp('Microsoft Word').name, 'Microsoft Word');
    assert.equal(R.resolveApp('一个不存在的软件'), null, '白名单外未拒绝');
  });

  await check('单元', 'Agent 工具注册表：schema / 风险分级 / 参数校验', () => {
    const T = loadCommonJs('src/agent/tool-registry.js');
    const names = T.toolNames();
    for (const must of ['open_app', 'open_url', 'web_search', 'write_report', 'write_code', 'set_reminder', 'apple_action', 'system_info']) {
      assert.ok(names.includes(must), '缺少工具 ' + must);
    }
    const schemas = T.openAiTools();
    assert.equal(schemas.length, names.length);
    assert.ok(schemas.every((s) => s.type === 'function' && s.function.parameters.type === 'object'));
    assert.equal(T.getTool('open_app').risk, 'low');
    assert.equal(T.getTool('write_code').risk, 'medium');
    assert.equal(T.getTool('apple_action').risk, 'high');
    assert.equal(T.validateArgs('open_url', { url: 'file:///etc/passwd' }).ok, false, '危险协议未拦截');
    assert.equal(T.validateArgs('open_url', { url: 'https://example.com' }).ok, true);
    assert.equal(T.validateArgs('write_code', { path: '' }).ok, false, '空路径未拦截');
    assert.equal(T.validateArgs('nope', {}).ok, false, '未注册工具未拦截');
  });

  await check('单元', 'Agent 循环：低风险直执 / 中风险确认 / 拒绝不重试', async () => {
    const R = require(path.join(ROOT, 'src/agent/runner.js'));
    let turn = 0;
    const callModel = async () => {
      turn++;
      if (turn === 1) return { content: '', tool_calls: [
        { id: 'c1', function: { name: 'open_app', arguments: '{"app":"Safari"}' } },
        { id: 'c2', function: { name: 'write_code', arguments: '{"path":"~/x.py","content":"print(1)"}' } }
      ] };
      return { content: '完成' };
    };
    const executed = [];
    let asks = 0;
    const result = await R.run({
      messages: [{ role: 'user', content: '打开Safari再写代码' }], lang: 'zh',
      callModel,
      executeTool: async (n) => { executed.push(n); return { ok: true, text: 'ok' }; },
      requestApproval: async (n) => { asks++; return n !== 'write_code'; }
    });
    assert.equal(result.ok, true);
    assert.deepEqual(executed, ['open_app'], '被拒工具仍被执行');
    assert.equal(asks, 1, '应只询问一次');
    assert.equal(result.reply, '完成');
    assert.ok(result.steps.some((s) => s.skipped), '缺少跳过记录');
  });

  await check('单元', '邮件兜底：模型只输出文字时仍补调 email_compose 并弹草稿', async () => {
    const R = require(path.join(ROOT, 'src/agent/runner.js'));
    const events = [];
    const executed = [];
    let asks = 0;
    const result = await R.run({
      messages: [{ role: 'user', content: '帮我给 yibo.xu26 写封邮件，明天下午三点开会' }],
      lang: 'zh',
      callModel: async () => ({ content: '**收件人**：Yibo.Xu26@student.xjtlu.edu.cn\n**主题**：Meeting\n\n> Dear Yibo,\n> Let us meet.\n' }),
      executeTool: async (n, a) => { executed.push([n, a]); return { ok: true, url: 'mailto:x', target: 'outlook-desktop' }; },
      requestApproval: async () => { asks++; return true; },
      emit: (e) => events.push(e)
    });
    assert.equal(asks, 1, '兜底起草仍需用户确认');
    assert.equal(executed.length, 1, '应补调一次工具');
    assert.equal(executed[0][0], 'email_compose');
    assert.equal(executed[0][1].to, 'Yibo.Xu26@student.xjtlu.edu.cn');
    assert.ok(events.some((e) => e.type === 'tool' && e.name === 'email_compose' && e.result.ok), '缺工具事件，草稿弹窗不会触发');
    assert.ok(result.steps.some((s) => s.name === 'email_compose'), '步骤里缺邮件起草');
  });

  await check('单元', '读邮件：Graph 查询构造 / HTML 正文清洗 / 只读权限', async () => {
    const M = require(path.join(ROOT, 'src/agent/mail-client.js'));
    const u = M.messagesUrl('chenwei.li26', 3);
    assert.ok(u.startsWith('https://graph.microsoft.com/v1.0/me/messages?$search='), '读邮件应走 Microsoft Graph');
    assert.ok(decodeURIComponent(u).includes('from:chenwei.li26 OR to:chenwei.li26'), '发件人和收件人都应搜索，才能找到“我发给他的邮件”');
    assert.ok(u.includes('$top=3') && u.includes('$select='), '应限制封数并只取必要字段');
    assert.ok(!M.SCOPE.includes('Mail.Send') && M.SCOPE.includes('Mail.Read'), '只能申请只读权限，禁止发送授权');
    const plain = M.stripHtml('<html><body><p>Hi Zihan,</p><br><p>Please send the report.</p><script>bad()</script></body></html>');
    assert.ok(plain.includes('Hi Zihan') && plain.includes('Please send the report'), 'HTML 正文应转成文字');
    assert.ok(!plain.includes('bad()'), '脚本不应进入正文');
    const m = M.formatMessage({ id: 'x', subject: 'Test', from: { emailAddress: { address: 'chenwei.li26@student.xjtlu.edu.cn', name: 'Chenwei Li' } }, receivedDateTime: '2026-12-11', body: { content: '<p>Hello</p>' } });
    assert.equal(m.from, 'chenwei.li26@student.xjtlu.edu.cn');
    assert.equal(m.body, 'Hello');
    const Tg = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    assert.ok(Tg.toolNames().includes('mail_login') && Tg.toolNames().includes('mail_read'), '缺读邮件工具');
    assert.equal(Tg.getTool('mail_read').risk, 'low', '读邮件是只读，不应要求确认');

    const O = require(path.join(ROOT, 'src/agent/outlook-client.js'));
    const script = O.readScript('chenwei.li26', 3);
    assert.ok(script.includes('tell application "Microsoft Outlook"'), '读邮件应直接操作 Outlook 桌面版');
    assert.ok(script.includes('sender of (contents of mm)) as text') && script.includes('"chenwei.li26"'), '人名应来自用户原话（地址对象转文本后匹配）');
    assert.ok(script.includes('every recipient of (contents of mm)') && script.includes('address of oneRecipient'), '收件人也必须参与匹配，否则找不到“我发给他的邮件”');
    assert.ok(script.includes('inbox') && (script.includes('"Sent Items"') || script.includes('已发送')), '必须同时搜索收件箱和已发送邮件');
    assert.ok(script.includes('plain text content') && script.includes('incoming message of'), '应只读邮件正文');
    assert.ok(script.includes('escapeJson'), '正文必须做 JSON 转义');
    assert.ok(!/send|delete|move/i.test(script.replace(/sender/g, '')), '脚本不得发送/删除/移动邮件');
    const oc = O.createOutlookClient({
      run: async () => ({ code: -10004, out: '', err: '权限违例 (-10004)' })
    });
    const denied = await oc.read({ sender: 'chenwei.li26' });
    assert.equal(denied.ok, false);
    assert.equal(denied.needAutomation, true, '自动化被拒应提示用户点允许，而不是让他再登录');
    assert.ok(denied.error.includes('允许'), '拒绝信息应给出明确操作');
  });

  await check('单元', 'DOCX 生成：ZIP 结构合法且正文含标题', () => {
    const D = require(path.join(ROOT, 'src/agent/docx.js'));
    const buf = D.buildDocx('# 测试报告\n\n- 条目一\n- 条目二', '测试');
    assert.equal(buf.readUInt32LE(0), 0x04034b50, '缺 ZIP 本地头');
    const s = buf.toString('latin1');
    assert.ok(s.includes('word/document.xml'), '缺主文档');
    assert.ok(s.includes('[Content_Types].xml'), '缺内容类型');
    assert.ok(D.mdToParagraphs('# 标题').includes('标题'));
  });

  await check('单元', 'Agent 执行器：路径展开 / 唯一文件名 / 相对时间解析', () => {
    const E = require(path.join(ROOT, 'src/agent/executor.js'));
    assert.ok(E.expandHome('~/x.txt').startsWith(require('os').homedir()));
    assert.equal(E.expandHome('/tmp/x.txt'), '/tmp/x.txt');
    const t = E.parseWhen('5 分钟后');
    assert.ok(t >= Date.now() + 4.9 * 60 * 1000 && t <= Date.now() + 5.1 * 60 * 1000, '相对时间解析错误');
    assert.ok(Number.isFinite(E.parseWhen('2030-01-01T09:00:00+08:00')));
    assert.equal(E.safeStem('a/b:c*d'), 'a_b_c_d');
  });

  await check('单元', 'Feed 工具注册：feed_list/feed_send 存在且收件码校验严格', () => {
    const T = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    assert.ok(T.toolNames().includes('feed_list'), '缺 feed_list');
    assert.ok(T.toolNames().includes('feed_send'), '缺 feed_send');
    assert.equal(T.getTool('feed_list').risk, 'low');
    assert.equal(T.getTool('feed_send').risk, 'medium');
    const ok = T.validateArgs('feed_send', { to: 'b9wmkf', source: 'received', name: '我的同桌' });
    assert.equal(ok.ok, true);
    assert.equal(ok.args.to, 'B9WMKF', '收件码应归一化为大写');
    assert.equal(T.validateArgs('feed_send', { to: 'abc', source: 'local', path: '/x' }).ok, false, '短码应被拒');
    assert.equal(T.validateArgs('feed_send', { to: 'ABC123', source: 'received' }).ok, false, '缺文件名应被拒');
    assert.equal(T.validateArgs('feed_send', { to: 'ABC123', source: 'local' }).ok, false, '缺路径应被拒');
    assert.ok(/外发/.test(T.confirmLabel('feed_send', 'zh')), '确认文案应提示外发');
  });

  await check('单元', '邮件工具：注册 / 收件人校验 / mailto 草稿编码 / 落款', () => {
    const T = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    assert.ok(T.toolNames().includes('email_compose'), '缺 email_compose');
    assert.equal(T.getTool('email_compose').risk, 'medium', '起草邮件需确认');
    const ok = T.validateArgs('email_compose', { to: 'zhw001128@gmail.com', body: 'Hi, meeting tomorrow at 3 PM.' });
    assert.equal(ok.ok, true);
    assert.equal(ok.args.signature, 'Zihan Wang', '默认落款应为 Zihan Wang');
    assert.equal(T.validateArgs('email_compose', { to: 'not-an-email', body: 'hi' }).ok, false, '非法邮箱应被拒');
    assert.equal(T.validateArgs('email_compose', { to: 'a@b.com', body: '   ' }).ok, false, '空正文应被拒');
    assert.ok(/邮件/.test(T.confirmLabel('email_compose', 'zh')), '确认文案应含邮件');

    const E = require(path.join(ROOT, 'src/agent/executor.js'));
    const url = E.mailtoUrl({ to: 'zhw001128@gmail.com', subject: 'Meeting', body: 'Hi,\nLet us meet.' });
    assert.ok(url.startsWith('mailto:zhw001128%40gmail.com?'), '收件人应 URL 编码');
    assert.ok(url.includes('subject=Meeting'), '缺主题');
    const decoded = decodeURIComponent(url);
    assert.ok(decoded.includes('Zihan Wang'), '缺默认落款');
    assert.ok(decoded.includes('\r\n'), '换行应归一为 CRLF');
    const noSig = decodeURIComponent(E.mailtoUrl({ to: 'a@b.com', body: 'x', signature: '' }));
    assert.ok(!noSig.includes('Zihan Wang'), '显式空落款应生效');

    const ow = E.outlookComposeUrl({ to: 'Yibo.Xu26@student.xjtlu.edu.cn', subject: 'Meeting', body: 'Hi Yibo,\nLet us meet.' });
    assert.ok(ow.startsWith('https://outlook.office.com/mail/deeplink/compose?'), '默认应走 Outlook 网页版');
    assert.ok(ow.includes('to=Yibo.Xu26%40student.xjtlu.edu.cn'), '收件人应编码进 deeplink');
    const owDecoded = decodeURIComponent(ow);
    assert.ok(owDecoded.includes('subject=Meeting') && owDecoded.includes('Zihan Wang'), '网页草稿应带主题与落款');
    assert.ok(ow.includes('%20'), '空格应按 %20 编码，避免登录后变加号');

    const Rr = require(path.join(ROOT, 'src/agent/runner.js'));
    assert.equal(Rr.isEmailRequest('帮我给 yibo.xu26 写封邮件'), true, '应识别邮件意图');
    assert.equal(Rr.isEmailRequest('把下载里的文件发给 B9WMKF'), false, 'Feed 不应误判为邮件');
    const parsed = Rr.parseEmailDraft(
      '**收件人**：Yibo.Xu26@student.xjtlu.edu.cn\n**主题**：Meeting Today at 1:00 PM\n\n' +
      '> Dear Yibo,\n>\n> Let us meet today.\n>\n> Best regards,\n> Zihan Wang\n\n' +
      '日期已锚定成 11 December 2026，确认无误后点「发送」就行～'
    );
    assert.ok(parsed, '应能从模型文字里解析出草稿');
    assert.equal(parsed.to, 'Yibo.Xu26@student.xjtlu.edu.cn');
    assert.equal(parsed.subject, 'Meeting Today at 1:00 PM');
    assert.ok(parsed.body.includes('Dear Yibo') && parsed.body.includes('Let us meet'), '正文应取引用块');
    assert.ok(!parsed.body.includes('日期已锚定'), '旁白不应混进正文');
    assert.equal(Rr.parseEmailDraft('你好'), null, '普通回复不应被当成草稿');
  });

  await check('单元', '列目录 + 批量发送：list_files 注册 / 中文目录解析 / 目录批量校验', () => {
    const T = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    assert.ok(T.toolNames().includes('list_files'), '缺 list_files 工具');
    assert.equal(T.getTool('list_files').risk, 'low', '列目录应为低风险');
    // 校验器：source=local 用 paths 数组也应通过
    const r = T.validateArgs('feed_send', { to: 'B9WMKF', source: 'local', paths: ['下载/a.pdf', '下载/b.pdf'] });
    assert.equal(r.ok, true, 'paths 数组应通过校验');
    assert.equal(T.validateArgs('feed_send', { to: 'B9WMKF', source: 'local' }).ok, false, '无路径应被拒');
    const E = require(path.join(ROOT, 'src/agent/executor.js'));
    assert.equal(E.resolveFolder('下载'), 'Downloads', '中文「下载」应映射');
    assert.equal(E.resolveFolder('桌面'), 'Desktop', '中文「桌面」应映射');
    assert.equal(E.resolveFolder('不存在的目录'), null, '未知目录名不臆造');
    assert.ok(E.expandHome('下载/BugBot 报告').endsWith(path.join('Downloads', 'BugBot 报告')), '相对目录应展开到主目录');
  });

  await check('单元', '联系人解析：口语别名 → 完整邮箱 / 自定义通讯录 / 注入校验器', () => {
    const C = require(path.join(ROOT, 'src/agent/contacts.js'));
    assert.equal(C.resolveContact('Yibo.Xu26'), 'Yibo.Xu26@student.xjtlu.edu.cn', '标准别名应解析');
    assert.equal(C.resolveContact('yibo.xu26 的账号'), 'Yibo.Xu26@student.xjtlu.edu.cn', '带「的账号」后缀应解析');
    assert.equal(C.resolveContact('帮我给 Yibo Xu 发邮件'), 'Yibo.Xu26@student.xjtlu.edu.cn', '带动词前缀应解析');
    assert.equal(C.resolveContact('Yibo.Xu26@student.xjtlu.edu.cn'), 'Yibo.Xu26@student.xjtlu.edu.cn', '已是邮箱应原样');
    assert.equal(C.resolveContact('完全陌生的人'), null, '未知联系人不臆造');
    // 自定义通讯录
    C.setCustom({ '张老师': 'zhang@xjtlu.edu.cn' });
    assert.equal(C.resolve('张老师'), 'zhang@xjtlu.edu.cn', '自定义通讯录应生效');
    assert.ok(C.contactHint().includes('zhang@xjtlu.edu.cn'), '提示词清单应含自定义联系人');
    C.setCustom({});
    // 校验器直接接住别名
    const T = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    const r = T.validateArgs('email_compose', { to: 'Yibo.Xu26的账号', body: 'Hi' });
    assert.equal(r.ok, true, '校验器应接受别名');
    assert.equal(r.args.to, 'Yibo.Xu26@student.xjtlu.edu.cn', '校验器应把别名解析成完整邮箱');
  });

  await check('单元', '音乐工具：注册 / 人名提取参数 / 搜索 URL（浏览器与音乐App）', () => {
    const T = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    assert.ok(T.toolNames().includes('play_music'), '缺 play_music');
    assert.equal(T.getTool('play_music').risk, 'low', '打开定位不需要确认');
    const bach = T.validateArgs('play_music', { artist: '巴赫', song: 'G弦上的咏叹调' });
    assert.equal(bach.ok, true);
    assert.equal(bach.args.artist, '巴赫', '艺术家应原样保留（不能写死卡拉扬）');
    assert.equal(bach.args.song, 'G弦上的咏叹调');
    const grape = T.validateArgs('play_music', { artist: '葡萄柚', song: '香榭丽舍' });
    assert.equal(grape.args.artist, '葡萄柚', '人名不能写死');
    assert.equal(grape.args.song, '香榭丽舍', '歌名不能写死');
    const empty = T.validateArgs('play_music', {});
    assert.equal(empty.ok, true);
    assert.equal(empty.args.artist, '卡拉扬', '无人名时才默认卡拉扬');
    assert.equal(T.validateArgs('play_music', { target: 'xxx' }).ok, false, '非法平台应被拒');

    const E = require(path.join(ROOT, 'src/agent/executor.js'));
    const b = E.musicSearchUrl({ artist: '巴赫', song: 'G弦上的咏叹调' });
    assert.ok(b.url.startsWith('https://search.bilibili.com/all?keyword='), '浏览器应走哔哩哔哩搜索');
    assert.ok(b.browserUrl && b.browserUrl.startsWith('https://search.bilibili.com/all?keyword='), 'Safari 降级页应指向哔哩哔哩');
    assert.ok(b.url.includes(encodeURIComponent('巴赫 G弦上的咏叹调')), '应按人名+歌名搜索');
    assert.ok(b.query.includes('巴赫'), '搜索词含人名');
    const m = E.musicSearchUrl({ artist: '卡拉扬', target: 'music' });
    assert.ok(m.url.startsWith('https://music.apple.com/cn/search?term='), '音乐App应走 Apple Music');
    assert.ok(m.browserUrl.startsWith('https://search.bilibili.com/all?keyword='), '音乐App失败降级的 Safari 页必须是免登录的哔哩哔哩');
    assert.ok(m.url.includes(encodeURIComponent('卡拉扬 经典')), '无人名歌名默认应取经典');
    const def = E.musicSearchUrl({});
    assert.ok(def.query.includes('卡拉扬'), '默认艺术家为卡拉扬');
  });

  await check('单元', 'Learning Mall 工具：注册 / 参数提取 / 作业状态与剩余时间解析', () => {
    const T = require(path.join(ROOT, 'src/agent/tool-registry.js'));
    assert.ok(T.toolNames().includes('learning_login'), '缺 learning_login');
    assert.ok(T.toolNames().includes('learning_assignments'), '缺 learning_assignments');
    assert.ok(T.toolNames().includes('learning_download'), '缺 learning_download');
    assert.ok(T.toolNames().includes('learning_materials'), '缺 learning_materials');
    assert.equal(T.getTool('learning_login').risk, 'low', '登录窗口不需要确认');
    assert.equal(T.getTool('learning_assignments').risk, 'low', '查询只读不需要确认');
    assert.equal(T.getTool('learning_download').risk, 'medium', '下载写文件需要确认');
    assert.equal(T.getTool('learning_materials').risk, 'low', '读材料总结不需要确认');

    const q = T.validateArgs('learning_assignments', { course: 'AIP403TC', id: 66249 });
    assert.equal(q.ok, true);
    assert.equal(q.args.course, 'AIP403TC');
    assert.equal(q.args.id, '66249', 'id 应归一为字符串');

    const d = T.validateArgs('learning_download', {
      keyword: 'Lecture',
      url: 'https://core.xjtlu.edu.cn/mod/assign/view.php?id=66249',
      extensions: ['pptx', '.pdf']
    });
    assert.equal(d.ok, true);
    assert.deepEqual(d.args.extensions, ['.pptx', '.pdf'], '扩展名应统一带点');
    assert.equal(T.validateArgs('learning_download', { keyword: 'Lecture', url: 'https://evil.com/x' }).ok, false, '非 Learning Mall 网址应被拒');
    assert.equal(T.validateArgs('learning_download', {}).ok, false, '无任何定位信息应被拒');
    const mat = T.validateArgs('learning_materials', { course: 'AIP402TC', keyword: 'Lecture', maxFiles: 99 });
    assert.equal(mat.ok, true);
    assert.equal(mat.args.course, 'AIP402TC');
    assert.equal(mat.args.maxFiles, 12, '读取课件数量应封顶');
    assert.equal(T.validateArgs('learning_materials', {}).ok, true, '读材料允许不填参数以扫描全部课程');
    assert.ok(/Learning Mall/.test(T.confirmLabel('learning_download', 'zh')), '确认文案缺 Learning Mall');

    const L = require(path.join(ROOT, 'src/agent/learning-client.js'));
    assert.equal(L.assignmentIdFrom('https://core.xjtlu.edu.cn/mod/assign/view.php?id=52120'), '52120');
    assert.equal(L.assignmentIdFrom('66249'), '66249');
    assert.equal(L.assignmentIdFrom('not a url'), '');
    assert.equal(L.isNotSubmitted('Not submitted'), true);
    assert.equal(L.isNotSubmitted('Draft (not submitted)'), true);
    assert.equal(L.isNotSubmitted('Submitted'), false);
    assert.equal(L.matchKeyword('Lecture Slides.pptx', 'Lecture PPT'), true, '关键词应按空格拆分匹配');
    assert.equal(L.matchKeyword('Group Coursework.pdf', 'Lecture'), false);
    assert.equal(L.formatRemaining('Due: Saturday, 13 December 2026, 11:59 PM 9 days 7 hours remaining'), '9 days 7 hours remaining', '倒计时必须原样保留');
    assert.ok(L.DEFAULT_ASSIGNMENT_IDS.includes('66249') && L.DEFAULT_ASSIGNMENT_IDS.includes('52120'), '示例作业 id 应作为保底种子');
    assert.ok(L.LOGIN_URL.includes('core.xjtlu.edu.cn') && L.LOGIN_URL.includes('saml2'), '登录入口应走学校 SSO');
    assert.ok(L.EXTRACT_MATERIALS.includes('document.body.innerText'), '材料读取应抓页面正文');
    assert.ok(L.EXTRACT_MATERIALS.includes('pluginfile') && L.EXTRACT_LINKS.includes('courseNames'), '应识别附件并发现课程名');
  });

  await check('单元', '课件文本提取：PDF/Word/PPTX/纯文本兜底', async () => {
    const X = require(path.join(ROOT, 'src/agent/text-extract.js'));
    const os = require('os');
    const tmp = path.join(os.tmpdir(), 'bugbot-extract-unit.txt');
    const source = 'Lecture 1\nMachine Learning basics';
    fs.writeFileSync(tmp, source);
    const r = await X.extractText(tmp, { maxChars: 10 });
    assert.equal(r.ok, true);
    assert.equal(r.chars, source.length);
    assert.equal(r.content.length, 10, '应按 maxChars 截断');
    assert.equal(r.truncated, true);
    assert.equal(X.decodeEntities('A &amp; B &lt; C'), 'A & B < C');
    assert.ok(X.pdfBinary().includes('PDFExtract'), 'PDF 提取器路径错误');
    fs.unlinkSync(tmp);
  });

  await check('单元', 'Token 节约：提示词按需加载 / 旧工具结果压缩', () => {
    const R = require(path.join(ROOT, 'src/agent/runner.js'));
    const now = '2026-12-11 10:25:00';
    const full = R.systemPrompt('zh', now);
    const learning = R.systemPrompt('zh', now, '总结 AIP402TC 的学习内容');
    const email = R.systemPrompt('en', now, 'email Yibo tomorrow');
    assert.ok(full.includes('葡萄柚') && full.includes('feed_list'), '全量提示词应保留所有模块源码');
    assert.ok(learning.includes('learning_materials') && !learning.includes('葡萄柚'), '课程请求不应加载音乐模块');
    assert.ok(learning.includes('9 days 7 hours remaining'), '课程模块仍需保留剩余时间要求');
    assert.ok(email.includes('Outlook') && !email.includes('learning_materials'), '邮件请求不应加载 Learning Mall 模块');

    const big = R.digestResult('learning_materials', {
      ok: true, count: 3, pages: 4, chars: 30000,
      files: [{ name: 'Lecture.pptx' }], text: 'X'.repeat(30000)
    });
    assert.ok(JSON.stringify(big).length < 300, '旧材料结果必须压缩');
    assert.equal(big.count, 3);
    assert.equal(big.files[0], 'Lecture.pptx');
    assert.ok(big.text.includes('省略'), '压缩后应说明原文已省略');
    assert.deepEqual(R.digestResult('system_info', { ok: true, text: 'short' }), { ok: true, text: 'short' }, '短结果不应被改动');
    assert.deepEqual(R.selectModules('把下载里的文件发给 B9WMKF'), ['feed'], 'Feed 请求应只选 feed 模块');
  });

  await check('单元', '语音模块：唤醒词识别 / 文本解析 / 前缀剥离', () => {
    const V = require(path.join(ROOT, 'src/voice/voice.js'));
    const events = [], texts = [], errors = [];
    const voice = V.createVoice({
      spawn: () => ({}), helperPath: '/tmp/fake',
      onEvent: (e) => events.push(e), onText: (t) => texts.push(t), onError: (e) => errors.push(e)
    });
    assert.equal(voice.isWakeCommand('嘿 BB 帮我发邮件'), true, '中文唤醒词应识别');
    assert.equal(voice.isWakeCommand('Hey BB, play music'), true, '英文唤醒词应识别');
    assert.equal(voice.isWakeCommand('帮我查天气'), false, '普通指令不应误判唤醒词');
    assert.equal(voice.stripWake('嘿 BB 帮我发邮件'), '帮我发邮件', '应剥掉中文唤醒词');
    assert.equal(voice.stripWake('Hey BB, play 香榭丽舍'), 'play 香榭丽舍', '应剥掉英文唤醒词');
    const o = voice.parseLine('{"t":"text","v":"你好"}');
    assert.deepEqual(o, { t: 'text', v: '你好' });
    assert.equal(voice.parseLine('not json'), null);
    voice.handleOutput('{"t":"status","v":"wake"}\n{"t":"text","v":"放首歌"}\n');
    assert.deepEqual(texts, ['放首歌'], '文本事件应回调');
    assert.equal(errors.length, 0);
  });

  await check('单元', 'Feed 客户端：API 拼接 / 房间码 / 列文件与转发结构', async () => {
    const F = require(path.join(ROOT, 'src/agent/feed-client.js'));
    assert.equal(F.isCode('B9WMKF'), true);
    assert.equal(F.isCode('b9wmkf!'), true);
    assert.equal(F.isCode('ABC'), false);
    assert.equal(F.normCode(' b9-wmkf '), 'B9WMKF');
    let room = 'ABC123';
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, method: (opts && opts.method) || 'GET' });
      if (url.includes('/api/drop/')) return { status: 200, ok: true, json: async () => ({ ready: true }) };
      if (url.includes('/files') && !url.includes('/send/')) return { status: 200, ok: true, json: async () => ({ files: [{ id: 'f1', name: '我的同桌.pdf', size: 2048 }] }) };
      return { status: 200, ok: true, json: async () => ({}) };
    };
    const c = F.createFeedClient({ getRoom: () => room, fetchImpl });
    assert.equal(c.currentRoom(), 'ABC123');
    assert.ok(c.api('/api/rooms').includes('sharecode=B62JPKXKBW'));
    const peer = await c.checkPeer('b9wmkf');
    assert.equal(peer.ready, true);
    const listed = await c.listFiles();
    assert.equal(listed.ok, true);
    assert.equal(listed.files[0].name, '我的同桌.pdf');
    const found = await c.findFile('同桌');
    assert.equal(found.file.id, 'f1');
    room = '';
    const noRoom = await c.listFiles();
    assert.equal(noRoom.ok, false, '无房间应报错');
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
          calls: window.__calls
        }));
        assert.ok(v.msgs.some((m) => m.includes('你好')), '用户消息未渲染');
        assert.ok(v.msgs.some((m) => m.includes('本地知识：你好呀')), '本地回答未渲染');
        assert.ok(v.calls.some((c) => c[0] === 'memory:list'), '本地记忆上下文未读取');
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
        // 粘贴一个 40 位 sk- 密钥 → 自动识别为 OpenAI 并填好 baseUrl/model
        const key = 'sk-' + 'a'.repeat(40);
        await page.type('#key', key);
        await sleep(80);
        const det = await page.evaluate(() => ({
          text: document.querySelector('#detectedText').textContent,
          base: document.querySelector('#baseUrl').value,
          model: document.querySelector('#model').value
        }));
        assert.ok(det.text.includes('OpenAI'), '应自动识别 OpenAI：' + det.text);
        assert.ok(det.base.includes('api.openai.com'), '应自动填 Base URL：' + det.base);
        assert.ok(det.model.length > 0, '应自动填模型');
        await page.click('#save');
        await sleep(100);
        const v = await page.evaluate(() => ({ calls: window.__calls, toast: document.querySelector('#toast').textContent }));
        const save = v.calls.find((c) => c[0] === 'settings:save');
        assert.ok(save, '未调用 settings:save');
        assert.equal(save[1].key, key, '密钥应原样提交');
        assert.ok(save[1].baseUrl.includes('api.openai.com'), '应提交识别出的 Base URL');
        assert.ok(v.toast.includes('保存'), '未提示保存成功');
      });
    });

    await check('集成', '聊天：Agent 确认条与执行轨迹 UI 接线', async () => {
      await withPage(browser, errors, function () {
        window.bugbot = {
          invoke: (ch, p) => {
            (window.__calls = window.__calls || []).push([ch, p]);
            if (ch === 'settings:get') return Promise.resolve({ api: { baseUrl: 'https://api.deepseek.com/v1', key: 'x', model: 'deepseek-chat' } });
            if (ch === 'memory:list') return Promise.resolve([]);
            if (ch === 'memory:count') return Promise.resolve(0);
            return Promise.resolve({ ok: true });
          },
          send: (ch, p) => { (window.__calls = window.__calls || []).push([ch, p]); },
          on: (ch, cb) => { (window.__subs = window.__subs || {})[ch] = cb; return () => {}; },
          emote: () => {}, pickTextFile: () => Promise.resolve(null), saveFile: () => Promise.resolve({ ok: true })
        };
      }, async (page) => {
        await page.goto(base + 'src/chat/chat.html?lang=zh', { waitUntil: 'networkidle0' });
        const hasApproval = await page.$('#approveBar');
        assert.ok(hasApproval, '缺 Agent 确认条');
        const subs = await page.evaluate(() => Object.keys(window.__subs || {}));
        assert.ok(subs.includes('voice:status'), '缺语音状态订阅（打开即监听）');
        assert.ok(subs.includes('agent:approval'), '未订阅 agent:approval');
        assert.ok(subs.includes('agent:event'), '未订阅 agent:event');
        // 模拟主进程推来的确认请求，验证确认条展示与回传
        await page.evaluate(() => window.__subs['agent:approval']({ id: 'ap-1', name: 'write_code', args: { path: '~/x.py' }, risk: 'medium', label: '写入代码文件' }));
        await page.click('#approveYes');
        const sent = await page.evaluate(() => window.__calls.find((c) => c[0] === 'agent:approve'));
        assert.ok(sent && sent[1].approved === true && sent[1].id === 'ap-1', '确认未回传');
        await page.evaluate(() => window.__subs['agent:event']({
          kind: 'step', type: 'tool', name: 'learning_materials',
          result: { ok: false, error: '请先登录 Learning Mall' }
        }));
        const stepText = await page.evaluate(() => document.querySelector('.agent-step.err')?.textContent || '');
        assert.ok(stepText.includes('请先登录 Learning Mall'), '失败步骤未显示具体原因');
        // 发送消息应走 agent:run
        await page.evaluate(() => { document.querySelector('#input').value = '打开 Safari'; document.querySelector('#form').dispatchEvent(new Event('submit')); });
        await sleep(400);
        const called = await page.evaluate(() => window.__calls.some((c) => c[0] === 'agent:run'));
        assert.ok(called, '未调用 agent:run');
      });
    });

    await check('集成', 'Feed 能力端到端接线：客户端 / 房间上报 / 确认卡 / 提示词', () => {
      const F = read('src/agent/feed-client.js');
      assert.ok(F.includes('/api/send/') && F.includes('/api/drop/') && F.includes('/api/rooms/'), 'Feed 客户端缺 API');
      assert.ok(F.includes('form.append(\'meta\''), '发送缺 meta 结构');
      const feedJs = read('src/feed/feed.js');
      assert.ok(feedJs.includes('feed:room'), 'Feed 窗口未上报收件码');
      assert.ok(feedJs.includes('roomCode'), 'Feed 窗口未读收件码');
      const main = read('main.js');
      assert.ok(main.includes("ipcMain.on('feed:room'"), '主进程未监听收件码');
      assert.ok(main.includes('feedRoom:'), 'data 缺 feedRoom 字段');
      assert.ok(/feedClient,\s*\n\s*openFeed/.test(main) || main.includes('feedClient,'), 'executor 未注入 feedClient');
      const chat = read('src/chat/chat.js');
      assert.ok(chat.includes("evt.name === 'feed_send'"), '确认卡缺 feed_send 专用文案');
      const runner = read('src/agent/runner.js');
      assert.ok(/feed_list/.test(runner) && /feed_send/.test(runner), '提示词缺 Feed 说明');
      const exec = read('src/agent/executor.js');
      assert.ok(exec.includes("case 'feed_list'") && exec.includes("case 'feed_send'"), '执行器缺 Feed 分支');
    });

    await check('集成', '邮件能力端到端接线：执行器 / 确认卡 / 提示词 / 零存储', () => {
      const exec = read('src/agent/executor.js');
      assert.ok(exec.includes("case 'email_compose'"), '执行器缺 email_compose 分支');
      assert.ok(exec.includes("case 'mail_login'") && exec.includes("case 'mail_read'"), '执行器缺读邮件分支');
      assert.ok(exec.includes('mailClient = null'), '执行器未注入 mailClient');
      const mainMail = read('main.js');
      assert.ok(mainMail.includes("require('./src/agent/mail-client')"), '主进程未引入邮件客户端');
      assert.ok(mainMail.includes('mailClient,') && mainMail.includes('safeStorage,'), '未把加密令牌能力注入邮件客户端');
      const mailSrc = read('src/agent/mail-client.js');
      assert.ok(mailSrc.includes('safeStorage.encryptString') && !/password\s*[:=]/.test(mailSrc), '邮件令牌必须加密且不得保存密码');
      assert.ok(mailSrc.includes('authorization_pending'), '缺设备码授权轮询');
      assert.ok(mainMail.includes("require('./src/agent/outlook-client')"), '主进程未引入 Outlook 桌面版读取器');
      assert.ok(mainMail.includes('const outlookClient = OutlookClient.createOutlookClient'), '未创建 Outlook 桌面版读取器');
      assert.ok(exec.includes('if (r && r.needLogin)'), 'mail_read 需要授权时未自动发起新授权');
      assert.ok(exec.includes('mailClient.login({ wait: 300 })'), '授权等待时间过短，用户来不及点同意');
      assert.ok(mainMail.includes("require('./src/agent/outlook-web-client')"), '主进程未引入 Outlook 网页版只读客户端');
      assert.ok(mainMail.includes('OutlookWeb.createOutlookWebClient'), '未创建 Outlook 网页版只读客户端');
      assert.ok(mainMail.includes('login: (opts) => outlookWebClient.login('), 'mail_login 未走网页登录（学校账号无法走设备码授权）');
      assert.ok(!/login: \(opts\) => graphMailClient\.login/.test(mainMail), 'mail_login 仍在走被管理员策略拦截的 Graph 设备码授权');
      assert.ok(mainMail.includes('if (desktop.ok && desktop.count > 0) return desktop;'), '读邮件未优先使用 Outlook 桌面版');
      assert.ok(mainMail.includes('const web = await outlookWebClient.read(args);'), '桌面版脚本读不到邮件时未降级到网页版会话');
      assert.ok(mainMail.includes('if (web.needLogin)'), '网页版未登录时未给出登录指引');
      const webSrc = read('src/agent/outlook-web-client.js');
      assert.ok(webSrc.includes('persist:bugbot-outlook-web'), '网页邮件客户端未用独立持久化分区保存登录态');
      assert.ok(/不接收|不保存密码|不存密码/.test(webSrc), '网页邮件客户端未声明不保存密码');
      assert.ok(webSrc.includes('INBOX_URL') && webSrc.includes('SENT_URL'), '网页读邮件未同时搜索收件箱与已发送');
      assert.ok(webSrc.includes('matchPerson') && webSrc.includes('toLowerCase'), '网页读邮件未按发件人/收件人匹配');
      assert.ok(!/Mail\.Send|sendMail|\/sendMessage|deleteMessage|\.remove\(\)/.test(webSrc), '网页邮件客户端不得包含发送/删除能力');
      const outlookSrc = read('src/agent/outlook-client.js');
      assert.ok(outlookSrc.includes('inbox') && outlookSrc.includes('已发送邮件'), '读邮件未同时搜索收件箱与已发送邮件');
      assert.ok(outlookSrc.includes('every recipient of (contents of mm)'), '读邮件未匹配收件人，找不到“我发给他的邮件”');
      const pkg = JSON.parse(read('package.json'));
      assert.ok(pkg.build.mac.extendInfo.NSAppleEventsUsageDescription, '缺自动化授权用途声明，系统会拒绝控制 Outlook');
      const runnerSrc = read('src/agent/runner.js');
      assert.ok(/网页登录|网页版会话|web sign-in/.test(runnerSrc), '提示词缺 Outlook 网页版登录指引');
      assert.ok(/设备码/.test(runnerSrc) && /管理员/.test(runnerSrc) && /不要/.test(runnerSrc), '提示词未明确禁止走设备码/找管理员');
      assert.ok(exec.includes("const desktopUrl = mailtoUrl({ ...args, to })"), '未构造 Outlook 桌面版撰写链接');
      assert.ok(exec.includes("['-a', OUTLOOK_APP, desktopUrl]"), '未在已登录的 Outlook 桌面版打开撰写窗口');
      assert.ok(exec.includes("outlookComposeUrl({ ...args, to })"), '缺 Outlook 网页版降级');
      assert.ok(exec.includes("'/usr/bin/open', ['-a', 'Safari', url]"), '降级时未在 Safari 打开 Outlook 网页草稿');
      assert.ok(exec.includes("target === 'outlook-desktop'"), '未区分桌面版/网页版草稿');
      assert.ok(exec.indexOf('const desktopUrl = mailtoUrl') < exec.indexOf('url = outlookComposeUrl({ ...args, to })'), '必须先试 Outlook 桌面版再降级网页版');
      const chat = read('src/chat/chat.js');
      assert.ok(chat.includes("evt.name === 'email_compose'"), '确认卡缺邮件专用文案');
      assert.ok(chat.includes("api.on('agent:draft-ready'"), '聊天窗缺草稿就绪弹窗');
      assert.ok(chat.includes('shell:open-safari'), '弹窗缺重新打开草稿入口');
      const mainSrc0 = read('main.js');
      assert.ok(mainSrc0.includes("chat.webContents.send('agent:draft-ready'"), '主进程未在起草完成后弹窗');
      assert.ok(mainSrc0.includes("ipcMain.handle('shell:open-safari'"), '主进程缺 Safari 重开草稿 IPC');
      const runner = read('src/agent/runner.js');
      assert.ok(/email_compose/.test(runner) && /Zihan Wang/.test(runner), '提示词缺邮件能力/落款说明');
      assert.ok(/mail_read/.test(runner) && /mail_login/.test(runner) && /Re:/.test(runner), '提示词缺读邮件与回复链路');
      assert.ok(runner.includes('zihan.wang2604@student.xjtlu.edu.cn'), '提示词缺发件账号身份');
      assert.ok(runner.includes('Yibo.Xu26@student.xjtlu.edu.cn'), '提示词缺已知联系人');
      assert.ok(/Microsoft Outlook/.test(runner) && /outlook\.office\.com/.test(runner) && /Apple Mail/.test(runner), '提示词未指明优先 Outlook 桌面版、降级网页版且绕开 Apple Mail');
      assert.ok(/MANDATORY|强制要求/.test(runner) && /NEVER merely print|绝对不能只在聊天里输出/.test(runner), '提示词缺必须调用工具的硬约束');
      assert.ok(runner.includes('forceEmailDraftFromText(') && runner.includes('parseEmailDraft('), '缺模型只输出邮件文字时的确定性兜底');
      assert.ok(/well-formatted|格式完整/.test(runner), '提示词缺邮件格式要求');
      const reg = read('src/agent/tool-registry.js');
      assert.ok(/email_compose: '起草邮件/.test(reg), '确认文案缺邮件');
      assert.ok(reg.includes("require('./contacts')"), '校验器未接入联系人模块');
      const mainSrc = read('main.js');
      assert.ok(mainSrc.includes("require('./src/agent/contacts').setCustom"), '主程序未注入自定义通讯录');
      assert.ok(mainSrc.includes('contacts: {}'), '默认数据结构缺 contacts');
      // 零凭据存储：不应把邮箱密码/授权码写入本地数据文件
      assert.ok(!/emailPassword|smtpPass|mailPassword/.test(mainSrc), '不应存储邮箱密码');
    });

    await check('集成', '音乐能力端到端接线：执行器 / 提示词人名提取 / 平台', () => {
      const exec = read('src/agent/executor.js');
      assert.ok(exec.includes("case 'play_music'"), '执行器缺 play_music 分支');
      assert.ok(exec.includes('search.bilibili.com/all?keyword=') && exec.includes('music.apple.com'), '缺浏览器(哔哩哔哩)/音乐App搜索链接');
      assert.ok(!exec.includes('y.qq.com'), '不应再用需要登录的 QQ音乐');
      assert.ok(exec.includes("'-a', 'Safari', browserUrl"), '本地放不了应降级到 Safari 的哔哩哔哩页');
      const runner = read('src/agent/runner.js');
      assert.ok(/play_music/.test(runner), '提示词缺音乐能力');
      assert.ok(/葡萄柚/.test(runner) && /香榭丽舍/.test(runner), '提示词缺人名+歌名原样提取示例');
      assert.ok(/Never hardcode an artist or song/.test(runner) || /不能写死人名或歌名/.test(runner), '缺禁止写死人名/歌名的约束');
      const reg = read('src/agent/tool-registry.js');
      assert.ok(/play_music: '打开并定位曲子/.test(reg), '确认文案缺音乐');
    });

    await check('集成', 'Learning Mall 端到端接线：登录 / 作业查询 / 下载 / 不存密码', () => {
      const client = read('src/agent/learning-client.js');
      assert.ok(client.includes("BASE = 'https://core.xjtlu.edu.cn'"), '缺 Learning Mall 域名');
      assert.ok(client.includes("PARTITION = 'persist:bugbot-learning-mall'"), '缺独立登录态分区');
      assert.ok(client.includes('loginWin.loadURL(LOGIN_URL)'), '缺手动登录窗口');
      assert.ok(!/password\s*[:=]/i.test(client), '客户端不应接收或保存密码字段');
      assert.ok(client.includes('login/logout.php'), '未用登出链接判定登录成功');
      assert.ok(client.includes('document.documentElement.outerHTML'), '未在页面上下文抓取');
      assert.ok(client.includes('pluginfile\\\\.php'), '未识别附件下载链接');
      assert.ok(client.includes('async function materials('), '缺课程材料读取函数');
      assert.ok(client.includes('TextExtract.extractText('), '材料读取未做文本提取');
      assert.ok(client.includes('document.body.innerText'), '材料读取未抓页面正文');
      assert.ok(client.includes('days?') && client.includes('hours?') && client.includes('remaining'), '未解析 Moodle 剩余时间原文');

      const exec = read('src/agent/executor.js');
      assert.ok(exec.includes("case 'learning_login'"), '执行器缺 learning_login 分支');
      assert.ok(exec.includes("case 'learning_assignments'"), '执行器缺 learning_assignments 分支');
      assert.ok(exec.includes("case 'learning_download'"), '执行器缺 learning_download 分支');
      assert.ok(exec.includes("case 'learning_materials'"), '执行器缺 learning_materials 分支');
      assert.ok(exec.includes('learningClient = null'), '执行器未注入 learningClient');

      const main = read('main.js');
      assert.ok(main.includes("require('./src/agent/learning-client')"), '主程序未引入 Learning Mall 客户端');
      assert.ok(main.includes('LearningClient.createLearningClient()'), '主程序未创建 Learning Mall 客户端');
      assert.ok(main.includes('learningClient,'), '主程序未把 Learning Mall 客户端传给执行器');
      assert.ok(!/learningPassword|learningPass|moodlePassword/.test(main), '不应存储 Learning Mall 密码');

      const runner = read('src/agent/runner.js');
      assert.ok(/learning_login/.test(runner) && /learning_assignments/.test(runner) && /learning_download/.test(runner) && /learning_materials/.test(runner), '提示词缺 Learning Mall 工具说明');
      assert.ok(/绝不能回答「我需要先看到材料/.test(runner), '提示词未禁止反问用户要材料');
      assert.ok(/9 days 7 hours remaining/.test(runner), '提示词缺剩余时间原样返回要求');
      assert.ok(/Lecture/.test(runner) && /AIP403TC/.test(runner), '提示词缺课程/关键词提取示例');
      assert.ok(/绝不要用 web_search|NEVER web_search/.test(runner), '提示词缺禁止用普通搜索代替 Learning Mall 的约束');
      assert.ok(runner.includes('function selectModules('), '缺按需提示词选择');
      assert.ok(runner.includes('function digestResult('), '缺旧工具结果压缩');
      assert.ok(runner.includes('systemPrompt(lang, now, recentUserText(messages))'), '提示词未接收用户话语');
      assert.ok(client.includes('maxChars: 6000') && client.includes('const total = 30000'), '材料原文未做长度上限');
      assert.ok(client.includes('attachments.sort('), '关键词材料未优先读取');
      assert.ok(client.includes('new Set(DEFAULT_ASSIGNMENT_IDS)'), '课程发现未用作业种子兜底');
      assert.ok(client.includes('tryNodeFallback') && client.includes('wc.setContent('), '缺 Node fetch 加载兜底');
      // 会话 cookie 持久化：否则重启应用登录态丢失，总结永远卡在「未登录」。
      assert.ok(client.includes('async function persistSessionCookies()'), '缺会话 cookie 持久化函数');
      assert.ok(client.includes('s.cookies.get({})') && client.includes('s.cookies.set(detail)'), '持久化未读写 Electron cookie 分区');
      assert.ok(client.includes('expirationDate') && client.includes('PERSIST_DAYS'), 'session cookie 未转成带过期时间的持久化 cookie');
      assert.ok((client.match(/await persistSessionCookies\(\)/g) || []).length >= 3, '登录成功/已登录/状态检查未固化会话 cookie');
      // 弹窗打不开：登录窗需 Chrome UA + Node fetch 兜底 + 置前
      assert.ok(client.includes('CHROME_UA') && client.includes('s.setUserAgent(CHROME_UA)'), '登录窗未伪装浏览器，学校 SSO 会白屏');
      assert.ok(client.includes("wc.on('did-fail-load', fallback)") && client.includes('loginWin.loadURL(LOGIN_URL).catch(fallback)'), '登录窗加载失败缺兜底，会显示空白');
      assert.ok(client.includes('loginWin.moveTop()'), '登录窗未置前，会被对话窗遮住');

      const reg = read('src/agent/tool-registry.js');
      assert.ok(/learning_login: '登录 Learning Mall/.test(reg), '确认文案缺 Learning Mall 登录');
      assert.ok(/learning_download: '从 Learning Mall 下载讲义/.test(reg), '确认文案缺下载');
    });

    await check('集成', '语音唤醒接线：全局快捷键 / helper / 状态 / 复用 Agent', () => {
      const main = read('main.js');
      assert.ok(main.includes("require('./src/voice/voice')"), '主进程未引入语音模块');
      assert.ok(main.includes("globalShortcut.register('Alt+Space'"), '缺全局快捷键');
      assert.ok(main.includes('BugBotVoice'), '未指向原生识别程序');
      assert.ok(/ipcMain\.handle\('voice:wake'/.test(main), '缺语音唤醒 IPC');
      assert.ok(main.includes('voice:status') && main.includes("w.webContents.send('voice:status'"), '未广播语音状态');
      assert.ok(/runAgent\(\[\{ role: 'user'/.test(main), '语音未复用 runAgent');
      const preload = read('preload.js');
      assert.ok(preload.includes('voiceWake:') && preload.includes('voiceStatus:'), 'preload 缺语音桥');
      const chat = read('src/chat/chat.js');
      assert.ok(chat.includes("api.on('voice:status'") && chat.includes('renderVoice'), '聊天窗缺语音状态 UI');
    });

    await check('集成', '语音权限：helper 为签名 app bundle（含麦克风/语音识别用途声明）', () => {
      const plist = read('native/BugBotVoice.app/Contents/Info.plist');
      assert.ok(/CFBundleIdentifier/.test(plist), 'helper app 缺 bundle ID（裸二进制无法弹授权窗）');
      assert.ok(/NSMicrophoneUsageDescription/.test(plist), '缺麦克风用途声明');
      assert.ok(/NSSpeechRecognitionUsageDescription/.test(plist), '缺语音识别用途声明');
      const main = read('main.js');
      assert.ok(main.includes("'BugBotVoice.app'") && main.includes("'Contents', 'MacOS', 'BugBotVoice'"), '主进程未指向 app bundle 内二进制');
      assert.ok(main.includes("createFileVoice"), 'macOS 未使用 LaunchServices 方式启动 helper（裸二进制无法弹授权窗）');
      assert.ok(/voice:open-settings/.test(main), '缺授权引导 IPC');
      assert.ok(fs.existsSync(path.join(ROOT, 'native/BugBotVoice.app/Contents/MacOS/BugBotVoice')), 'helper 二进制未编译');
    });

    await check('集成', '语音性能：wake 不逐词写盘 + 失败重启有节流', () => {
      const swift = read('native/BugBotVoice.swift');
      // onPartial 里不得再 emit("heard", text)：每个 partial 都 open/write/close 日志是卡顿根源，
      // 且主进程并不消费 heard 事件（main.js onEvent 只处理 status/error/text）。
      const partialBlock = swift.slice(swift.indexOf('onPartial: { text in'), swift.indexOf('}, onFinal:'));
      assert.ok(!/emit\(\s*"heard"/.test(partialBlock), 'wake 的 onPartial 仍在逐词 emit("heard") 写盘');
      // onFail 重启必须节流，避免识别器无语音/超时结束时紧密重开空转烧 CPU。
      assert.ok(/asyncAfter\(deadline: \.now\(\) \+ 0\.4\)/.test(swift), 'onFail 重启缺节流延迟');
      // 唤醒词剥离必须大小写不敏感：实测「嘿BB」大写 B 若不忽略大小写就剥不掉，
      // 会把整个唤醒词当指令发出，对话窗毫无反应。
      assert.ok(/NSRegularExpression\(pattern: p, options: \[\.caseInsensitive\]\)/.test(swift), '唤醒词剥离未忽略大小写（「嘿BB」剥不掉）');
      // 两段式唤醒：单独说「嘿BB」后应进入等待，下一句直接当指令。
      assert.ok(/awaitingCommand/.test(swift) && /awaitingCommand = true/.test(swift), '缺两段式唤醒（单独唤醒词后不接指令）');
      assert.ok(/awaitingSince\) > 8/.test(swift), '两段式等待缺超时取消，会误把随口一句当指令');
      const main = read('main.js');
      const onEvent = main.slice(main.indexOf('function onVoiceEvent'), main.indexOf('function initVoice'));
      // 即便 helper 仍发 heard，主进程也不应把它当指令执行（防误触发）
      assert.ok(!/onEvent[\s\S]{0,200}heard[\s\S]{0,80}voiceStatus/.test(main.slice(main.indexOf('createFileVoice'), main.indexOf('function setVoiceWake'))), '主进程不应基于 heard 事件触发状态更新');
    });

    await check('集成', 'Feed 发送本机文件：提示词区分来源 + 相对路径展开', () => {
      const runner = read('src/agent/runner.js');
      assert.ok(/绝对不要先调 feed_list|NEVER call feed_list/.test(runner), '提示词未禁止发本机文件时调 feed_list');
      assert.ok(/source=local/.test(runner) && /下载\//.test(runner), '提示词缺本机文件路径示例');
      const reg = read('src/agent/tool-registry.js');
      assert.ok(/发本机文件给收件码时不要调用本工具/.test(reg), 'feed_list 描述未 warn');
      const exec = read('src/agent/executor.js');
      assert.ok(/'下载': 'Downloads'/.test(exec) && /'桌面': 'Desktop'/.test(exec), 'expandHome 未映射中文目录');
      assert.ok(/enFolders\.includes\(first\)/.test(exec), 'expandHome 未处理英文目录');
      // 列目录 + 目录批量发送接线
      assert.ok(/case 'list_files'/.test(exec), '执行器缺 list_files 分支');
      assert.ok(/st\.isDirectory\(\)/.test(exec), 'feed_send 未处理目录批量');
      assert.ok(/list_files/.test(runner), '提示词缺列目录能力');
      assert.ok(/You CAN list and send|你自己能列目录/.test(runner), '提示词缺「自己能列目录」的明确指引');
    });

    await check('集成', 'Feed 稳定性：在线查询不误拒 / 房间码常驻同步 / 目录批量', () => {
      const exec = read('src/agent/executor.js');
      // checkPeer 只提示不阻断：不能有 ready=false 时直接 return 失败的旧逻辑
      assert.ok(!/peer\.ok && !peer\.ready\)\s*\{\s*return \{ ok: false/.test(exec), '在线查询误拒发送');
      assert.ok(/peerWarn/.test(exec), '缺在线状态提示但不阻断的降级');
      assert.ok(/st\.isDirectory\(\)/.test(exec) && /args\.paths/.test(exec), '缺目录/多路径批量发送');
      const feedJs = read('src/feed/feed.js');
      assert.ok(/setInterval\(reportRoom,\s*2000\)/.test(feedJs), '房间码非常驻同步，刷新后会失联');
    });

    await check('集成', 'API 窗口默认高度完整显示保存按钮，无需滚动', () => {
      const main = read('main.js');
      const m = main.match(/createWindow\('api',\s*'api\/api\.html',\s*(\d+),\s*(\d+)/);
      assert.ok(m, '未找到 API 窗口尺寸定义');
      assert.ok(Number(m[2]) >= 480, 'API 窗口默认高度不足以完整显示内容（需 ≥480）');
    });

    await check('集成', '文件附件上传分析：PDF/Word/文本提取 + 喂给 Agent', () => {
      const main = read('main.js');
      assert.ok(/ipcMain\.handle\('file:pick-attach'/.test(main), '缺附件选择 IPC');
      assert.ok(main.includes("ext === 'pdf'") && main.includes('PDFExtract'), 'PDF 未用原生提取');
      assert.ok(main.includes("'textutil'") && /\['doc', 'docx', 'rtf'\]/.test(main), 'Word 未用 textutil 提取');
      assert.ok(main.includes("'app.asar.unpacked', 'native', 'PDFExtract'"), '打包后 PDFExtract 路径不对');
      const preload = read('preload.js');
      assert.ok(preload.includes('pickAttachFile:'), 'preload 缺附件桥');
      const chat = read('src/chat/chat.js');
      assert.ok(chat.includes('pickAttachFile()'), '上传按钮未接附件流程');
      assert.ok(chat.includes('pendingAttachment'), '缺附件暂存状态');
      assert.ok(/renderAttachChip/.test(chat), '缺附件卡片渲染');
      assert.ok(!/await send\(q, \{ display: '📎/.test(chat), '选文件后不应自动发送（要等用户点发送）');
      assert.ok(/if \(pendingAttachment\)/.test(chat) && /q = prefix \+ q/.test(chat), '发送时未把附件内容拼进问题');
      assert.ok(fs.existsSync(path.join(ROOT, 'native/PDFExtract.swift')), 'PDFExtract 源码缺失');
      const pkg = JSON.parse(read('package.json'));
      assert.ok((pkg.build.files || []).includes('native/PDFExtract'), '打包 files 未含 PDFExtract');
      assert.ok((pkg.build.asarUnpack || []).includes('native/PDFExtract'), 'PDFExtract 未解包（asar 内无法执行）');
    });

    await check('集成', '对话窗：打开即自动开语音 + 极简（无麦克风按钮/快捷问题条）', () => {
      const main = read('main.js');
      assert.ok(/if \(!voiceWakeEnabled\) setVoiceWake\(true\)/.test(main), '打开对话窗未自动开启语音');
      assert.ok(!/w\.on\('closed'.*setVoiceWake\(false\)/.test(main), '关闭对话窗不应停止语音（会死锁唤醒词）');
      assert.ok(/data\.voiceWake = true/.test(main), '启动时未强制开启常驻语音唤醒');
      const html = read('src/chat/chat.html');
      assert.ok(!/id="voiceBtn"/.test(html), '麦克风按钮应已移除');
      assert.ok(!/id="quick"/.test(html), '快捷问题条应已移除');
      assert.ok(!/id="memory"/.test(html), '本地记忆文字应已从标题栏移除');
    });

    await check('集成', '内容分流：音乐走 play_music，动画视频走 Safari 搜索', () => {
      const reg = read('src/agent/tool-registry.js');
      assert.ok(/蜡笔小新/.test(reg) && /web_search/.test(reg), '工具描述缺动画走 Safari 的分流说明');
      const runner = read('src/agent/runner.js');
      assert.ok(/蜡笔小新/.test(runner), '提示词缺蜡笔小新示例');
      assert.ok(/do NOT use play_music/.test(runner) || /不要用 play_music/.test(runner), '缺禁止用音乐工具搜动画的约束');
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

  await check('回归', '四个功能面板标题栏均可拖动', () => {
    for (const f of ['src/chat/chat.css', 'src/api/api.css', 'src/feed/feed.css', 'src/xml/xml.css']) {
      const css = read(f);
      assert.ok(css.includes('-webkit-app-region: drag'), f + ' 标题栏缺少可拖拽声明');
    }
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

  await check('回归', '液态玻璃边缘不产生毛刺', () => {
    for (const f of ['src/pet/pet.html', 'landing/index.html']) {
      const html = read(f);
      const start = html.indexOf('<filter id="liquid-orb"');
      const end = html.indexOf('</filter>', start);
      assert.ok(start >= 0 && end > start, f + ' 缺少 liquid-orb 滤镜');
      const filter = html.slice(start, end);
      assert.ok(filter.includes('feComposite in="d" in2="SourceAlpha" operator="in" result="dSmooth"'),
        f + ' 置换后的像素未裁回原始圆形 alpha');
      assert.ok(filter.includes('feBlend in="dSmooth"'), f + ' 仍混合未裁剪的置换结果');
      assert.ok(!filter.includes('feBlend in="d" in2="orbSpecMask"'), f + ' 仍使用旧的无裁剪混合');
    }
  });

  await check('回归', '介绍页无交互气泡与提示条', () => {
    const html = read('landing/index.html');
    const css = read('landing/styles.css');
    const app = read('landing/app.js');
    assert.ok(!/class="speech"/.test(html), '首屏仍残留 speech 气泡');
    assert.ok(!/class="stage-hint"/.test(html), '首屏仍残留 stage-hint 提示条');
    assert.ok(!/^\.speech\s*\{/m.test(css), 'CSS 仍定义 speech 气泡');
    assert.ok(!/^\.stage-hint\s*\{/m.test(css), 'CSS 仍定义 stage-hint 提示条');
    assert.ok(/function say\(\)\s*\{\}/.test(app), '台词接口未改为空实现，气泡可能再次弹出');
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
