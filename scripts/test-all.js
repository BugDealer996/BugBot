/* 统一测试入口：依次运行交付测试与单元/集成/回归测试。
   使用 spawnSync 保证两组测试在同一个 Node 父进程内串行执行，
   避免部分 npm/shell 环境下链式命令在第一组结束后被提前终止。 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const suites = ['test-delivery.js', 'test-refactor.js'];

for (const file of suites) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', file)], {
    cwd: ROOT,
    stdio: 'inherit'
  });
  if (r.error) {
    console.error('测试启动失败：' + file + ' — ' + r.error.message);
    process.exit(1);
  }
  if (r.signal) {
    console.error('\n测试被信号中断：' + file + ' — ' + r.signal);
    process.exit(1);
  }
  if (r.status !== 0) {
    console.error('\n测试未通过：' + file + '（退出码 ' + r.status + '）');
    process.exit(r.status || 1);
  }
}

console.log('\n全部测试套件执行完毕。');
