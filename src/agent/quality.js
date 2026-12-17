/* BugBot 轻量质量校验：不迷信模型自评，用外部信号 + 清单复核。
   1) 代码：抽出 js 代码块做 node --check 语法检查，不执行代码。
   2) 文本：按用户要求逐项核对是否遗漏；最多 2 轮修订，避免无限空转。
   3) 用户配置了外部 API 时，复核走外部 API（本地生成 + 外部复核）；未配置则仍用当前模型。 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const CODE_CHECKS = [
  '语法与测试是否真的跑通，而不是只写在文字里',
  '高内聚低耦合：模块职责单一，依赖清晰',
  '没有重复代码或明显冗余',
  '可读、可维护、可扩展：命名清楚、边界明确',
  '是否想到用户没说但实用的情况，并给出建议（不擅自实现）'
];

const TEXT_CHECKS = [
  '用户提出的每一点是否都覆盖，没有漏项',
  '是否把不确定或没做到的事明确说出来，而不是含糊带过',
  '涉及发送的文本：是否保留完整信息，且不宣称已发送',
  '表达是否极简但自然，没有多余套话'
];

function checkCodeBlocks(text) {
  const re = /```(?:js|javascript|mjs|cjs)\s*\n([\s\S]*?)```/gi;
  const blocks = [];
  let match;
  while ((match = re.exec(String(text || ''))) !== null && blocks.length < 5) blocks.push(match[1]);
  if (!blocks.length) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bugbot-quality-'));
  const issues = [];
  try {
    blocks.forEach((code, i) => {
      const file = path.join(dir, 'snippet-' + i + '.js');
      fs.writeFileSync(file, code, 'utf8');
      try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe', timeout: 8000 });
      } catch (e) {
        const msg = (e && e.stderr ? String(e.stderr) : String(e && e.message ? e.message : e)).trim().split(/\r?\n/).slice(-2).join(' ');
        issues.push('代码块 ' + (i + 1) + ' 语法未通过：' + msg.slice(0, 200));
      }
    });
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
  return issues;
}

function reviewPrompt(userText, answer, checks, lang) {
  const list = checks.map((c, i) => (i + 1) + '. ' + c).join('\n');
  return [
    {
      role: 'system',
      content: lang === 'en'
        ? 'You are a strict reviewer. Only list concrete missing items from the checklist. If nothing is missing, reply exactly: NONE. Do not rewrite the answer.'
        : '你是严格校验员。只按清单列出确实遗漏或做错的点；没有就只回复：NONE。不要重写全文。'
    },
    {
      role: 'user',
      content: (lang === 'en' ? 'User request:\n' : '用户要求：\n') + String(userText || '') +
        '\n\n' + (lang === 'en' ? 'Checklist:\n' : '检查清单：\n') + list +
        '\n\n' + (lang === 'en' ? 'Answer to review:\n' : '待核对回复：\n') + String(answer || '').slice(0, 12000)
    }
  ];
}

function revisePrompt(userText, answer, issues, lang) {
  return [
    {
      role: 'system',
      content: lang === 'en'
        ? 'Revise the answer to address every listed issue. Keep it concise. Do not claim anything was executed or sent unless it actually was.'
        : '根据列出的问题修订回复，逐项补齐，保持简洁。不要声称已执行或已发送任何未真实发生的事。'
    },
    {
      role: 'user',
      content: (lang === 'en' ? 'User request:\n' : '用户要求：\n') + String(userText || '') +
        '\n\n' + (lang === 'en' ? 'Issues:\n' : '待修问题：\n') + issues.map((x) => '- ' + x).join('\n') +
        '\n\n' + (lang === 'en' ? 'Original answer:\n' : '原回复：\n') + String(answer || '').slice(0, 12000)
    }
  ];
}

function parseIssues(content, fallbackIssues) {
  const text = String(content || '').trim();
  if (/^NONE$/i.test(text) || /^无缺失$/.test(text) || /没有(遗漏|问题)/.test(text)) return [];
  const lines = text.split(/\r?\n/)
    .filter((line) => /^\s*(?:[-*]|\d+[.)、])\s+/.test(line))
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)、])\s*/, '').trim())
    .filter((line) => line.length > 2 && line.length < 400);
  return lines.length ? lines.slice(0, 8) : fallbackIssues;
}

/* reviewModel 可传外部 API 调用器：用户配置了外部 API 时用它做第二双眼睛。 */
function createVerifier(opts = {}) {
  const reviewModel = opts.reviewModel;
  const maxRounds = Math.max(1, Math.min(3, opts.maxRounds || 2));

  async function verify(userText, answer, lang = 'zh') {
    let text = String(answer || '');
    if (!text.trim()) return { text, issues: [], rounds: 0, provider: 'skipped' };
    const isCode = /```(?:js|javascript|mjs|cjs)/i.test(text);
    const checks = isCode ? CODE_CHECKS : TEXT_CHECKS;
    const allIssues = checkCodeBlocks(text);
    let rounds = 0;

    for (let i = 0; i < maxRounds; i++) {
      if (typeof reviewModel !== 'function') break;
      let review;
      try { review = await reviewModel(reviewPrompt(userText, text, checks, lang), []); }
      catch (_) { break; }
      const issues = parseIssues(review && review.content, []);
      if (!issues.length && !allIssues.length) break;
      const combined = allIssues.concat(issues).slice(0, 8);
      let revised;
      try { revised = await reviewModel(revisePrompt(userText, text, combined, lang), []); }
      catch (_) { break; }
      if (revised && revised.content && String(revised.content).trim()) text = String(revised.content);
      rounds++;
      allIssues.length = 0;
      if (!issues.length) break;
    }

    return { text, issues: allIssues.slice(), rounds, provider: typeof reviewModel === 'function' ? 'checked' : 'static-only' };
  }

  return { verify, CODE_CHECKS, TEXT_CHECKS, checkCodeBlocks };
}

module.exports = { createVerifier, checkCodeBlocks, reviewPrompt, revisePrompt, parseIssues, CODE_CHECKS, TEXT_CHECKS };
