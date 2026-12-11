/* 把课件/文档转成纯文本，供 Agent 直接阅读总结。
   - PDF：系统 PDFKit 提取器 native/PDFExtract（打包后在 app.asar.unpacked/native）
   - Word：macOS textutil
   - PPTX：unzip 读取 ppt/slides/slide*.xml 里的 <a:t>
   - 纯文本 / HTML：直接读，HTML 做轻量去标签
   只输出文字，不改动源文件。 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function run(cmd, args, timeout = 30000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 24 * 1024 * 1024, timeout }, (err, stdout) => {
      resolve(err ? null : String(stdout || ''));
    });
  });
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}

function pdfBinary() {
  try {
    const electron = require('electron');
    if (electron.app && electron.app.isPackaged) {
      return path.join(process.resourcesPath, 'app.asar.unpacked', 'native', 'PDFExtract');
    }
  } catch (_) { /* 单测或普通 Node 环境 */ }
  return path.join(__dirname, '..', '..', 'native', 'PDFExtract');
}

async function extractPptx(file) {
  const xml = await run('/usr/bin/unzip', ['-p', file, 'ppt/slides/slide*.xml']);
  if (!xml) return null;
  const chunks = [];
  const re = /<a:t[^>]*>([\s\S]*?)<\/a:t>/g;
  let m;
  while ((m = re.exec(xml)) !== null) chunks.push(decodeEntities(m[1]));
  return chunks.join('\n').trim();
}

async function extractText(file, opts = {}) {
  const target = String(file || '').trim();
  if (!target || !fs.existsSync(target)) return { ok: false, error: '文件不存在：' + target };
  const ext = path.extname(target).toLowerCase().replace('.', '');
  let content = null;

  if (ext === 'pdf') {
    const bin = pdfBinary();
    if (fs.existsSync(bin)) content = await run(bin, [target]);
    if (!content) return { ok: false, error: 'PDF 没有可提取的文字层（可能是扫描图片）' };
  } else if (['doc', 'docx', 'rtf'].includes(ext)) {
    content = await run('/usr/bin/textutil', ['-convert', 'txt', '-stdout', target]);
    if (!content) return { ok: false, error: 'Word 文档文字提取失败' };
  } else if (['pptx', 'ppsx'].includes(ext)) {
    content = await extractPptx(target);
    if (!content) return { ok: false, error: 'PPTX 文字提取失败' };
  } else if (ext === 'ppt') {
    content = await run('/usr/bin/strings', [target]);
    if (!content) return { ok: false, error: '旧版 PPT 文字提取失败，请另存为 pptx' };
  } else if (['html', 'htm', 'xml'].includes(ext)) {
    content = fs.readFileSync(target, 'utf8')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } else {
    content = fs.readFileSync(target, 'utf8');
  }

  content = String(content || '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (!content) return { ok: false, error: '文件没有可分析的文字内容' };
  const maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : 20000;
  const truncated = content.length > maxChars;
  return { ok: true, ext, content: truncated ? content.slice(0, maxChars) : content, chars: content.length, truncated };
}

module.exports = { extractText, pdfBinary, decodeEntities, run };
