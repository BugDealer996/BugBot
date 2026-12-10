/* 交付自检：核对 GitHub Release 资产是否存在、网页下载链接是否指向真实资产。
   运行：GITHUB_TOKEN=xxx node scripts/check-download.js
   （无 token 也能跑：会跳过 API 校验，仅解析页面链接。） */
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const REPO = 'BugDealer996/BugBot';
const DMG = 'BugBot-1.0.0-arm64.dmg';
const ZIP = 'BugBot-1.0.0-arm64-mac.zip';

async function main() {
  const html = fs.readFileSync(path.join(ROOT, 'landing/index.html'), 'utf8');
  const links = [...html.matchAll(/href="([^"]*releases[^"]*)"/g)].map((m) => m[1]);
  const dmgLink = links.find((u) => u.includes('.dmg'));
  console.log('网页下载链接:', dmgLink || '(未找到)');
  if (!dmgLink) throw new Error('页面缺少 DMG 下载链接');
  if (!dmgLink.includes('releases/download/')) throw new Error('下载链接不是资产直链');

  const TOKEN = process.env.GITHUB_TOKEN;
  if (!TOKEN) {
    console.log('提示：设置 GITHUB_TOKEN 可校验资产是否真实存在。当前跳过 API 校验。');
    console.log('自检完成（离线模式）。');
    return;
  }

  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Authorization: 'Bearer ' + TOKEN, Accept: 'application/vnd.github+json' }
  });
  if (!res.ok) throw new Error('读取 Release 失败 HTTP ' + res.status);
  const release = await res.json();
  const assets = release.assets || [];
  const names = assets.map((a) => a.name);
  console.log('Release:', release.tag_name, '| 资产:', names.join(', '));
  for (const f of [DMG, ZIP]) {
    const a = assets.find((x) => x.name === f);
    if (!a || a.state !== 'uploaded') throw new Error('资产缺失或未上传: ' + f);
    console.log('  ✓ ' + f + ' — ' + (a.size / 1048576).toFixed(1) + ' MB — ' + a.browser_download_url);
  }
  if (!dmgLink.endsWith(DMG)) throw new Error('页面链接与最新资产文件名不一致');
  console.log('自检通过：页面链接与 Release 资产一致。');
}

main().catch((e) => { console.error('自检失败：', e.message); process.exitCode = 1; });
