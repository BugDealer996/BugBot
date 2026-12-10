/* 同步共享逻辑到 GitHub Pages 目录。
   唯一事实源在 src/shared 与 src/pet；landing 中的副本由本脚本生成，请勿手改。 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const pairs = [
  ['src/shared/bugbot-core.js', 'landing/bugbot-core.js'],
  ['src/pet/grok-eyes.js', 'landing/grok-eyes.js']
];

for (const [from, to] of pairs) {
  const src = path.join(root, from);
  const dest = path.join(root, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`synced ${from} -> ${to}`);
}
