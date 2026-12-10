/* 通过 GitHub Contents API 同步 BugBot 文件到 main 与 gh-pages。
   用法：GITHUB_TOKEN=xxx node scripts/push-github.js
   Token 只从环境变量读取，不写入仓库。 */
const fs = require('node:fs');
const path = require('node:path');

const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error('缺少 GITHUB_TOKEN 环境变量');

const ROOT = path.resolve(__dirname, '..');
const REPO = 'BugDealer996/BugBot';
const API = 'https://api.github.com/repos/' + REPO + '/contents';
const MESSAGE = process.argv[2] || 'refactor: shared BugBot core, desktop ball color, remove mood badge';

const MAIN_FILES = [
  'main.js',
  'package.json',
  'src/shared/bugbot-core.js',
  'src/pet/pet.js',
  'src/pet/pet.html',
  'src/pet/pet.css',
  'src/pet/grok-eyes.js',
  'src/menu/menu.html',
  'src/menu/menu.js',
  'src/menu/menu.css',
  'landing/app.js',
  'landing/bugbot.js',
  'landing/bugbot-core.js',
  'landing/demo.js',
  'landing/grok-eyes.js',
  'landing/qrcode.js',
  'landing/spark.js',
  'landing/wow.js',
  'landing/index.html',
  'landing/styles.css',
  'scripts/sync-core.js',
  'scripts/test-refactor.js',
  'scripts/test-delivery.js',
  'scripts/test-all.js',
  'scripts/check-download.js',
  'scripts/push-github.js'
];

const PAGES_FILES = [
  ['landing/index.html', 'index.html'],
  ['landing/styles.css', 'styles.css'],
  ['landing/app.js', 'app.js'],
  ['landing/bugbot.js', 'bugbot.js'],
  ['landing/bugbot-core.js', 'bugbot-core.js'],
  ['landing/grok-eyes.js', 'grok-eyes.js'],
  ['landing/demo.js', 'demo.js'],
  ['landing/qrcode.js', 'qrcode.js'],
  ['landing/spark.js', 'spark.js'],
  ['landing/wow.js', 'wow.js'],
  ['landing/assets/bugbot.svg', 'assets/bugbot.svg'],
  ['landing/assets/bugbot-light.svg', 'assets/bugbot-light.svg'],
  ['landing/assets/bugbot-dark.svg', 'assets/bugbot-dark.svg']
];

async function api(pathname, options = {}) {
  const res = await fetch(API + pathname, {
    ...options,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  return res;
}

async function putFile(branch, remotePath, localPath) {
  const local = path.join(ROOT, localPath);
  const content = fs.readFileSync(local).toString('base64');
  const target = '/' + remotePath + '?ref=' + encodeURIComponent(branch);
  const current = await api(target);
  let sha;
  if (current.status === 200) sha = (await current.json()).sha;
  else if (current.status !== 404) throw new Error(remotePath + ': GET ' + current.status);

  const body = { message: MESSAGE, content, branch };
  if (sha) body.sha = sha;
  const saved = await api('/' + remotePath, { method: 'PUT', body: JSON.stringify(body) });
  if (!saved.ok) {
    const detail = await saved.text();
    throw new Error(remotePath + ': PUT ' + saved.status + ' ' + detail);
  }
  console.log('  ✓ ' + branch + ':' + remotePath);
}

(async () => {
  console.log('[main]');
  for (const file of MAIN_FILES) await putFile('main', file, file);
  console.log('[gh-pages]');
  for (const [local, remote] of PAGES_FILES) await putFile('gh-pages', remote, local);
  console.log('同步完成：' + (MAIN_FILES.length + PAGES_FILES.length) + ' 个文件');
})().catch((err) => {
  console.error('推送失败：', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
