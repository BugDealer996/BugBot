/* BugBot Agent 压力测试
   运行：node scripts/test-stress.js
   目的：在无网络、无 Electron 的前提下，用确定性 mock 对真实 Agent 循环施压，
        验证高频请求、长对话、多工具调用、并发、异常注入下的稳定性与资源边界。
   关注：延迟分布(avg/p95/max)、内存增长、步数上限、上下文不无限膨胀、错误可恢复。
   本脚本只做压力验证，不修改产品代码。 */
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const R = require(path.join(ROOT, 'src/agent/runner.js'));
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pass(name, detail) { results.push({ name, ok: true }); console.log('  ✓ ' + name + (detail ? ' — ' + detail : '')); }
function fail(name, err) {
  results.push({ name, ok: false });
  console.log('  ✗ ' + name + ' — ' + (err && err.message ? err.message : err));
}
async function check(name, fn) {
  try { const d = await fn(); pass(name, d); }
  catch (e) { fail(name, e); }
}
function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}
function memMB() { return process.memoryUsage().rss / 1024 / 1024; }
function forceGC() { if (global.gc) global.gc(); }

/* 构造一轮“带工具调用”的模型应答序列：第1轮调 N 个低风险工具，第2轮收敛出最终答复。 */
function toolHeavyModel(toolCount) {
  let turn = 0;
  return async () => {
    turn++;
    if (turn === 1) {
      const calls = [];
      for (let i = 0; i < toolCount; i++) {
        calls.push({ id: 'call_' + i, function: { name: 'list_files', arguments: '{}' } });
      }
      return { content: '', tool_calls: calls };
    }
    return { content: '已完成 ' + toolCount + ' 个工具调用。' };
  };
}

async function main() {
  console.log('════════ BugBot Agent 压力测试 ════════');
  console.log('Node ' + process.version + ' | MAX_ROUNDS=' + R.MAX_ROUNDS + ' MAX_STEPS=' + R.MAX_STEPS + '\n');
  const startMem = memMB();

  /* 1) 高频请求：200 轮纯对话，测延迟分布与内存漂移 */
  await check('高频请求 200 轮：延迟与稳定性', async () => {
    const lat = [];
    let errs = 0;
    for (let i = 0; i < 200; i++) {
      const t0 = process.hrtime.bigint();
      try {
        const r = await R.run({
          messages: [{ role: 'user', content: '第' + i + '轮问题' }], lang: 'zh',
          callModel: async () => ({ content: '回复' + i }),
          executeTool: async () => ({ ok: true, text: 'ok' })
        });
        if (!r.ok) errs++;
      } catch (_) { errs++; }
      lat.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    lat.sort((a, b) => a - b);
    assert.equal(errs, 0, '出现 ' + errs + ' 次异常');
    assert.ok(pct(lat, 0.95) < 50, 'p95 延迟过高：' + pct(lat, 0.95).toFixed(2) + 'ms');
    return 'avg ' + (lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(2) + 'ms, p95 ' + pct(lat, 0.95).toFixed(2) + 'ms, max ' + lat[lat.length - 1].toFixed(2) + 'ms, 错误 ' + errs;
  });

  /* 2) 长对话累积：模拟 100 轮多轮对话，验证消息数组不无限膨胀（切片上限 + 结果压缩） */
  await check('长对话累积 100 轮：上下文有界', async () => {
    let history = [{ role: 'user', content: '开始' }];
    let maxLen = 0;
    for (let i = 0; i < 100; i++) {
      history.push({ role: 'user', content: '问题' + i });
      const slice = history.slice(-20); // 与 chat.js 一致
      maxLen = Math.max(maxLen, slice.length);
      // 模拟每轮工具结果被压缩：大文本不应原样累积
      const big = 'x'.repeat(5000);
      const dig = R.digestResult('write_code', { ok: true, text: big });
      assert.ok(JSON.stringify(dig).length < 1000, '大结果未被压缩');
      history.push({ role: 'assistant', content: '回答' + i });
    }
    assert.ok(maxLen <= 20, '对话切片超过 20 条：' + maxLen);
    return '对话切片上限 ' + maxLen + ' 条；5000 字工具结果压缩到 <1KB';
  });

  /* 3) 工具风暴：单轮 16 个工具调用，验证步数上限与并发执行完整性 */
  await check('工具风暴：单轮 16 工具调用', async () => {
    const executed = [];
    const t0 = process.hrtime.bigint();
    const r = await R.run({
      messages: [{ role: 'user', content: '批量操作' }], lang: 'zh',
      callModel: toolHeavyModel(16),
      executeTool: async (n) => { executed.push(n); return { ok: true, text: 'ok' }; }
    });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(r.ok, true);
    assert.equal(executed.length, 16, '工具执行数不符：' + executed.length);
    assert.ok(r.steps.length <= R.MAX_STEPS, '步数超过上限');
    return '16/16 工具完成，耗时 ' + ms.toFixed(2) + 'ms，steps ' + r.steps.length;
  });

  /* 4) 并发请求：20 个 Agent.run 同时发起，验证无串扰、无崩溃 */
  await check('并发 20 个 Agent.run', async () => {
    const runs = [];
    for (let i = 0; i < 20; i++) {
      runs.push(R.run({
        messages: [{ role: 'user', content: '并发' + i }], lang: 'zh',
        callModel: async () => ({ content: 'R' + i }),
        executeTool: async () => ({ ok: true, text: 'ok' })
      }));
    }
    const rs = await Promise.all(runs);
    assert.equal(rs.length, 20);
    rs.forEach((r, i) => { assert.equal(r.ok, true); assert.equal(r.reply, 'R' + i, '并发串扰：' + i); });
    return '20/20 并发回复无串扰';
  });

  /* 5) 异常注入：模型抛错、工具抛错、非法工具名，验证优雅降级不崩溃 */
  await check('异常注入：模型/工具/非法参数', async () => {
    const modelErr = await R.run({
      messages: [{ role: 'user', content: 'x' }], lang: 'zh',
      callModel: async () => { throw new Error('network down'); },
      executeTool: async () => ({ ok: true })
    });
    assert.equal(modelErr.ok, false, '模型异常应返回 ok:false');

    const toolErr = await R.run({
      messages: [{ role: 'user', content: 'x' }], lang: 'zh',
      callModel: (() => { let t = 0; return async () => ++t === 1
        ? { content: '', tool_calls: [{ id: 'a', function: { name: 'list_files', arguments: '{}' } }] }
        : { content: '工具失败但已恢复' }; })(),
      executeTool: async () => { throw new Error('tool crash'); }
    });
    assert.equal(toolErr.ok, true, '工具异常应被捕获后继续');
    assert.ok(/恢复/.test(toolErr.reply), '工具异常后未收敛出答复');

    const badTool = await R.run({
      messages: [{ role: 'user', content: 'x' }], lang: 'zh',
      callModel: (() => { let t = 0; return async () => ++t === 1
        ? { content: '', tool_calls: [{ id: 'b', function: { name: 'not_a_tool', arguments: '{}' } }] }
        : { content: 'done' }; })(),
      executeTool: async () => ({ ok: true })
    });
    assert.equal(badTool.ok, true);
    assert.ok(badTool.steps.some((s) => s.skipped), '非法工具未标记跳过');
    return '模型异常→ok:false；工具异常→恢复；非法工具→跳过';
  });

  /* 6) 死循环防护：模型永远要求调工具，验证 MAX_ROUNDS/MAX_STEPS 硬性收敛 */
  await check('死循环防护：无限工具调用被硬性截断', async () => {
    let calls = 0;
    const t0 = process.hrtime.bigint();
    const r = await R.run({
      messages: [{ role: 'user', content: '一直调' }], lang: 'zh',
      callModel: async () => {
        calls++;
        return { content: '', tool_calls: [{ id: 'loop' + calls, function: { name: 'list_files', arguments: '{}' } }] };
      },
      executeTool: async () => { return { ok: true, text: 'loop data ' + 'z'.repeat(2000) }; }
    });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.ok(calls <= R.MAX_ROUNDS + 1, '模型轮次失控：' + calls);
    assert.ok(r.steps.length <= R.MAX_STEPS, '步数失控：' + r.steps.length);
    return calls + ' 轮后截断（上限 ' + R.MAX_ROUNDS + '），耗时 ' + ms.toFixed(2) + 'ms';
  });

  /* 7) 内存压力：500 轮后强制 GC，RSS 增长应在合理范围 */
  await check('内存压力：500 轮后 RSS 增长受控', async () => {
    forceGC();
    const before = memMB();
    for (let i = 0; i < 500; i++) {
      await R.run({
        messages: [{ role: 'user', content: 'm' + i }], lang: 'zh',
        callModel: (() => { let t = 0; return async () => ++t === 1
          ? { content: '', tool_calls: [{ id: 'm' + i, function: { name: 'list_files', arguments: '{}' } }] }
          : { content: 'ok' }; })(),
        executeTool: async () => ({ ok: true, text: 'data' })
      });
    }
    forceGC();
    await sleep(100);
    const after = memMB();
    const growth = after - before;
    assert.ok(growth < 120, '内存增长过大：' + growth.toFixed(1) + 'MB');
    return '500 轮，RSS ' + before.toFixed(1) + 'MB → ' + after.toFixed(1) + 'MB (+' + growth.toFixed(1) + 'MB)';
  });

  /* 8) 提示词开销：普通闲聊只发基础指令，不回退到全量模块（否则每次对话 token 最高、最慢） */
  await check('提示词按需加载：普通闲聊不回退全量', async () => {
    const now = new Date().toISOString();
    const plain = R.systemPrompt('zh', now, '你好');
    const mail = R.systemPrompt('zh', now, '读一下 chenwei 的邮件');
    const introspect = R.systemPrompt('zh', now); // 不传话语：兼容旧调用，仍全量
    assert.ok(plain.length < 500, '普通闲聊提示词过长（疑似回退全量）：' + plain.length);
    assert.ok(!plain.includes('葡萄柚') && !plain.includes('feed_list'), '普通闲聊不应加载音乐/Feed 模块');
    assert.ok(mail.includes('Outlook') && mail.length > plain.length, '读邮件应增量加载邮件模块');
    assert.ok(introspect.includes('葡萄柚'), '不传话语时应保留全量以兼容工具内省');
    return '普通 ' + plain.length + '字 / 读邮件 ' + mail.length + '字 / 全量 ' + introspect.length + '字';
  });

  const endMem = memMB();
  console.log('\n════════ 汇总 ════════');
  const ok = results.filter((r) => r.ok).length;
  const bad = results.filter((r) => !r.ok).length;
  console.log('通过 ' + ok + ' / 失败 ' + bad + ' / 总计 ' + results.length);
  console.log('进程 RSS：' + startMem.toFixed(1) + 'MB → ' + endMem.toFixed(1) + 'MB');
  if (bad) { console.log('\n存在失败项，Agent 稳定性不达标。'); process.exit(1); }
  console.log('\nAgent 压力测试全部通过，稳定性达标。');
}

main().catch((e) => { console.error('压力测试异常终止：', e); process.exit(2); });
