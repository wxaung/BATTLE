#!/usr/bin/env node
/* 打包单文件 战斗.exe（Windows）：node scripts/build-exe.mjs
   流程：读取 server.js 的 ASSETS 列表 → 生成 sea-config.json → node --experimental-sea-config
        → 复制当前 node 可执行文件 → postject 注入 NODE_SEA_BLOB → 输出 战斗.exe
   需要 Node 22+；postject 通过 npx 获取（首次会自动下载）。产物 战斗.exe 已被 .gitignore 忽略。 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const BUILD = path.join(ROOT, '.build');
const OUT = path.join(ROOT, '战斗.exe');
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function die(msg) { console.error('[build-exe] ' + msg); process.exit(1); }

const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const m = serverSrc.match(/const ASSETS = \[([^\]]+)\]/);
if (!m) die('server.js 中未找到 ASSETS 列表');
const assets = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
for (const f of assets) if (!fs.existsSync(path.join(ROOT, f))) die('缺少资源文件：' + f);

fs.mkdirSync(BUILD, { recursive: true });
const blob = path.join(BUILD, 'sea-prep.blob');
const cfgPath = path.join(BUILD, 'sea-config.json');
const cfg = {
  main: 'server.js',
  output: blob,
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets: Object.fromEntries(assets.map(f => [f, f])),
};
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
console.log('[build-exe] 资源：' + assets.join(', '));

execFileSync(process.execPath, ['--experimental-sea-config', cfgPath], { cwd: ROOT, stdio: 'inherit' });
if (!fs.existsSync(blob)) die('未生成 sea-prep.blob');

fs.copyFileSync(process.execPath, OUT);
execFileSync('npx', ['--yes', 'postject@1.0.0-alpha.6', OUT, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE, '--overwrite'], {
  cwd: ROOT, stdio: 'inherit', shell: true,
});
const mb = (fs.statSync(OUT).size / 1048576).toFixed(1);
console.log(`[build-exe] 完成：${OUT}（${mb} MB）`);
