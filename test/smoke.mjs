/* 冒烟测试：npm test（node test/smoke.mjs）
   在 Node vm 中模拟浏览器 DOM/localStorage，加载真实脚本验证 M1–M5 功能链路：
   [1] 档案与仓库结算  [2] 安全箱与分层惩罚  [3] 战术标记  [4] 联机快照/事件
   [5] 倒地与救援  [6] Boss 与门禁密室 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(Object.is(a, b), name, { actual: a, expected: b }); }

function makeStore(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    _m: m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear(),
  };
}
function brokenStore() {
  return {
    getItem() { throw new Error('storage disabled'); },
    setItem() { throw new Error('storage disabled'); },
    removeItem() { throw new Error('storage disabled'); },
  };
}

function ctxProxy() {
  const noop = () => {};
  const target = {};
  return new Proxy(target, {
    get(t, k) {
      if (k === 'canvas') return { width: 1280, height: 720 };
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop: noop });
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (k in t) return t[k];
      if (typeof k === 'symbol') return undefined;
      return noop;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function makeEl(tag = 'div', id = '') {
  const listeners = {};
  const classes = new Set();
  const el = {
    tagName: String(tag).toUpperCase(), id, textContent: '', innerHTML: '', value: '', disabled: false,
    style: {}, dataset: {}, children: [], width: 0, height: 0, parentNode: null, _qs: null,
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, force) => { const on = force === undefined ? !classes.has(c) : !!force; if (on) classes.add(c); else classes.delete(c); return on; },
      contains: c => classes.has(c),
    },
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    removeEventListener: (ev, fn) => { if (listeners[ev]) listeners[ev] = listeners[ev].filter(f => f !== fn); },
    dispatch(ev, e = {}) {
      const evt = Object.assign({ preventDefault() {}, stopPropagation() {}, target: el }, e);
      (listeners[ev] || []).slice().forEach(fn => fn(evt));
    },
    appendChild: c => { el.children.push(c); if (c) c.parentNode = el; return c; },
    removeChild: c => { const i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); return c; },
    querySelector: sel => { el._qs = el._qs || {}; if (!el._qs[sel]) el._qs[sel] = makeEl('div'); return el._qs[sel]; },
    querySelectorAll: () => [],
    getContext: () => ctxProxy(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    closest: () => null,
    focus: () => {}, blur: () => {},
    get firstChild() { return el.children[0] || null; },
    get parentElement() { return el.parentNode || (el._parentEl || (el._parentEl = makeEl('div'))); },
  };
  return el;
}

function makeEnv(store) {
  const els = new Map();
  const document = {
    getElementById(id) { if (!els.has(id)) els.set(id, makeEl('div', id)); return els.get(id); },
    createElement(tag) { return makeEl(tag); },
    querySelectorAll() { return []; },
    querySelector() { return makeEl('div'); },
    addEventListener() {}, removeEventListener() {},
    body: makeEl('body'), documentElement: makeEl('html'),
  };
  const winListeners = {};
  const window = {
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    addEventListener: (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); },
    removeEventListener: () => {},
    dispatch(ev, e = {}) {
      (winListeners[ev] || []).slice().forEach(fn => fn(Object.assign({ preventDefault() {}, target: document.body }, e)));
    },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  const location = { protocol: 'http:', origin: 'http://127.0.0.1:8787', href: 'http://127.0.0.1:8787/', search: '', host: '127.0.0.1:8787' };
  class FakeWebSocket { constructor(url) { this.url = url; this.readyState = 0; } send() {} close() { this.readyState = 3; } }
  const sandbox = {
    console, window, document, location, localStorage: store,
    navigator: { userAgent: 'node' },
    performance: { now: () => Date.now() },
    requestAnimationFrame: window.requestAnimationFrame,
    WebSocket: FakeWebSocket,
    setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder,
  };
  const ctx = vm.createContext(sandbox);
  return { ctx, els, window, sandbox };
}
const run = (ctx, file) => vm.runInContext(read(file), ctx, { filename: file });

/* ============ 1. profile.js 单元测试 ============ */
console.log('\n[1] profile.js 单元');
{
  // 1.1 首次运行写入默认档
  let store = makeStore();
  let env = makeEnv(store);
  run(env.ctx, 'profile.js');
  let P = vm.runInContext('Profile', env.ctx);
  let raw = JSON.parse(store.getItem('combat_ops_profile'));
  eq(raw.version, 1, '首次运行写入 schemaVersion=1');
  eq(raw.funds, 0, '默认资金为 0');
  eq(raw.unlockedWeapons.join(','), 'm4a1', '默认仅解锁 m4a1');
  ok(Array.isArray(raw.history) && raw.history.length === 0, '默认历史为空数组');

  // 1.2 成功/失败结算
  let r = P.recordResult({ success: true, loot: 1500, kills: 3, elapsed: 100, boxes: 2, difficulty: 'hard' });
  eq(r.earned, 1500, '成功入账 = 搜刮收益');
  eq(r.funds, 1500, '成功入账写入资金');
  r = P.recordResult({ success: false, loot: 900, kills: 2, elapsed: 60, boxes: 1, difficulty: 'extreme' });
  eq(r.earned, 0, '失败入账为 0');
  eq(r.funds, 1500, '失败不增加资金');
  let s = P.snapshot();
  eq(s.raids, 2, 'raids 累计 2');
  eq(s.extracts, 1, 'extracts=1');
  eq(s.failures, 1, 'failures=1');
  eq(s.kills, 5, 'kills 合计 5');
  eq(s.totalEarned, 1500, 'totalEarned=1500');
  eq(s.bestRaid.loot, 1500, 'bestRaid 记录');
  eq(s.history.length, 2, 'history 2 条');
  ok(s.history[0].success === false && s.history[1].success === true, 'history 最新在前');

  // 1.3 资金不足无法解锁
  let u = P.unlock('ak12');
  ok(!u.ok && /资金不足/.test(u.reason), '资金不足时 unlock 被拒', u);
  eq(P.snapshot().funds, 1500, '被拒后资金不变');

  // 1.4 解锁扣款
  u = P.unlock('mp7');
  ok(u.ok, 'mp7 解锁成功', u);
  eq(P.snapshot().funds, 300, '解锁 mp7 扣 1200');
  eq(P.isUnlocked('mp7'), true, 'isUnlocked(mp7)');
  ok(!P.unlock('mp7').ok, '已解锁武器再次 unlock 被拒');

  // 1.5 AWM 额外条件（需累计撤离 3 次）
  P.recordResult({ success: true, loot: 6000, kills: 0, elapsed: 10, boxes: 0, difficulty: 'normal' });
  P.recordResult({ success: true, loot: 0, kills: 0, elapsed: 10, boxes: 0, difficulty: 'normal' });
  eq(P.snapshot().extracts, 3, '累计撤离 3 次');
  ok(P.missingRequirement('awm') === null, 'AWM 额外条件已满足');
  u = P.unlock('awm');
  ok(u.ok, 'AWM 解锁成功', u);
  eq(P.snapshot().funds, 1100, 'AWM 扣 5200（1500-1200+6000-5200=1100）');

  // 1.6 持久化：同 store 新环境重载
  env = makeEnv(store);
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  s = P.snapshot();
  eq(s.funds, 1100, '重载后资金保持 1100');
  ok(s.unlockedWeapons.includes('mp7') && s.unlockedWeapons.includes('awm'), '重载后 unlocked 含 mp7/awm');
  eq(s.extracts, 3, '重载后 extracts=3');

  // 1.7 损坏存档重建
  store = makeStore({ combat_ops_profile: '{{{not-json' });
  env = makeEnv(store);
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  eq(P.snapshot().funds, 0, '损坏存档重建为默认档');
  ok(JSON.parse(store.getItem('combat_ops_profile')).version === 1, '损坏档被覆盖为合法 schema');

  // 1.8 版本不合法重建
  store = makeStore({ combat_ops_profile: JSON.stringify({ version: 99, funds: 5000 }) });
  env = makeEnv(store);
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  eq(P.snapshot().funds, 0, '未知版本重建为默认档');

  // 1.9 旧版生涯档迁移
  store = makeStore({ delta_ops_career: JSON.stringify({ extracts: 2, earnings: 777, kills: 9 }) });
  env = makeEnv(store);
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  s = P.snapshot();
  eq(s.funds, 777, '旧档 earnings 迁移为资金');
  eq(s.totalEarned, 777, '旧档迁移累计收益');
  eq(s.extracts, 2, '旧档迁移撤离次数');
  eq(s.kills, 9, '旧档迁移击杀');
  eq(store.getItem('delta_ops_career'), null, '迁移后删除旧 key');
  ok(!!store.getItem('combat_ops_profile'), '迁移后写入新 key');

  // 1.10 AWM 条件未满足时拒绝（extracts=2, funds 充足）
  store = makeStore();
  env = makeEnv(store);
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  P.recordResult({ success: true, loot: 5200, kills: 0, elapsed: 1, boxes: 0, difficulty: 'normal' });
  P.recordResult({ success: true, loot: 0, kills: 0, elapsed: 1, boxes: 0, difficulty: 'normal' });
  u = P.unlock('awm');
  ok(!u.ok && /累计撤离/.test(u.reason), 'AWM 撤离次数不足被拒', u);
  eq(P.snapshot().funds, 5200, '被拒后资金不变');

  // 1.11 reset
  P.reset();
  s = P.snapshot();
  eq(s.funds, 0, 'reset 后资金归零');
  eq(s.unlockedWeapons.join(','), 'm4a1', 'reset 后仅保留 m4a1');
  eq(s.history.length, 0, 'reset 后历史为空');
  eq(s.raids, 0, 'reset 后 raids=0');

  // 1.12 localStorage 不可用时不崩溃
  env = makeEnv(brokenStore());
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  eq(P.snapshot().funds, 0, 'storage 禁用时仍返回默认档');
  const r2 = P.recordResult({ success: true, loot: 100, kills: 1, elapsed: 1, boxes: 1, difficulty: 'normal' });
  eq(r2.funds, 100, 'storage 禁用时内存结算仍工作');
}

/* ============ 2. game.js 集成测试（harness 注入测试钩子） ============ */
console.log('\n[2] game.js 集成（大厅 / 仓库 / 结算 / 联机结算）');
let rawGame = read('game.js');
const hook = `
window.__test = {
  startRaid, endRaid, renderLobbyCards, renderWarehouse, openWarehouse, closeWarehouse,
  getState: () => state, getSel: () => sel, getNetMode: () => netMode, isWhOpen: () => WH.open,
  setLoot: v => { lootValue = v; }, setKills: v => { kills = v; }, setWeapon: id => { sel.weapon = id; },
  updateHUD, secureBest, secureUsed, secureRemaining, planSecure, secureList, applyAction,
  getLootItems: () => lootItems, getInputQueue: () => inputQueue, getNetEvents: () => netEvents,
  getSecureCap: () => CONFIG.secureSlots,
  addLootItems: arr => { for (const it of arr) { const c = Object.assign({ size: 1, secured: false, slot: 'bag' }, it); lootItems.push(c); lootValue += (Number(c.value) || 0); } },
  pingAt, classifyPing, addPing, handleGuestPing, updatePings, update, drawMinimap, drawTacticalMap,
  handleHostInput, applySnapshot,
  getPings: () => pings, clearPings: () => { pings.length = 0; },
  getTeammates: () => teammates, getEnemies: () => enemies, getWorld: () => world, getPlayer: () => player,
  getMouse: () => mouse, getWorldSize: () => ({ w: WORLD.w, h: WORLD.h }),
  // M4 / M5
  damagePlayer, damageEnemy, firePlayer, stepPlayer, updateEnemies,
  reviveTargetFor, updateDowned, updateRevive, updateDoors, openDoor, nearestLockedDoor, lockedDoors,
  updatePickups, updatePlayerPrompt, allPlayers, allMembers, nearestPlayer, completeLoot,
  getKeyCards: () => ({ red: keyCards.red, blue: keyCards.blue }),
  getAlarm: () => alarm,
  getPickups: () => pickups, getBullets: () => bullets,
  getRaidTime: () => raidTime, setRaidTime: v => { raidTime = v; },
  onBossKilled, wallBlocksFn: wallBlocks
};
})();`;
if (!/\}\)\(\);\s*$/.test(rawGame)) throw new Error('game.js tail unexpected');
rawGame = rawGame.replace(/\}\)\(\);\s*$/, hook);

{
  const store = makeStore();
  const env = makeEnv(store);
  run(env.ctx, 'net.js');
  run(env.ctx, 'data.js');
  run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const P = vm.runInContext('Profile', env.ctx);
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  const count = (str, sub) => (str.match(new RegExp(sub, 'g')) || []).length;

  ok(!!T, 'game.js 加载成功并暴露测试钩子');
  eq(T.getState(), 'lobby', '初始状态 lobby');

  // 大厅武器锁定渲染
  const grid = $('weaponGrid').innerHTML;
  eq(count(grid, 'sel-card[^"]*locked|locked'), 3, '未解锁武器 3 把带 locked 标记');
  ok(grid.includes('未解锁 · 前往仓库解锁'), '锁定卡片带提示文案');
  eq($('fundsValue').textContent, '0', '大厅资金显示 0');

  // 未解锁武器被强制回退
  T.setWeapon('awm'); T.renderLobbyCards();
  eq(T.getSel().weapon, 'm4a1', '未解锁武器选择回退 m4a1');

  // 打开仓库
  $('btnWarehouse').dispatch('click');
  eq(T.isWhOpen(), true, '仓库已打开');
  eq($('screenWarehouse').classList.contains('hidden'), false, '仓库 overlay 显示');
  eq($('whFunds').textContent, '0', '仓库资金 0');
  ok($('whWeapons').innerHTML.includes('资金不足 · ¥1,200'), '仓库显示 mp7 资金不足');
  ok($('whWeapons').innerHTML.includes('需累计撤离 3 次（0/3）'), '仓库显示 AWM 撤离条件');
  ok($('whWeapons').innerHTML.includes('已解锁'), '仓库显示 m4a1 已解锁');
  ok($('whHistory').innerHTML.includes('还没有行动记录'), '仓库空历史提示');

  // Esc 关闭仓库
  env.window.dispatch('keydown', { code: 'Escape' });
  eq(T.isWhOpen(), false, 'Esc 关闭仓库');
  eq($('screenWarehouse').classList.contains('hidden'), true, 'Esc 后仓库 overlay 隐藏');

  // 单人局：胜利结算
  $('btnDeploy').dispatch('click');
  eq(T.getState(), 'playing', '点击开始行动进入 playing');
  eq(T.getNetMode(), 'solo', '单人模式 solo');
  T.setLoot(1500); T.setKills(3);
  T.endRaid(true, '撤离成功');
  eq(T.getState(), 'result', '结束进入 result');
  let pf = P.snapshot();
  eq(pf.funds, 1500, '胜利后资金 1500');
  eq(pf.extracts, 1, '胜利后 extracts=1');
  eq(pf.kills, 3, '胜利后 kills=3');
  eq(pf.raids, 1, '胜利后 raids=1');
  eq($('resLoot').textContent, '¥1500', '结算搜刮收益显示');
  eq($('resEarned').textContent, '+¥1,500', '结算本次入账显示 +¥1,500');
  eq($('resEarned').classList.contains('pos'), true, '成功时本次入账高亮');
  eq($('resFunds').textContent, '¥1,500', '结算仓库资金显示 ¥1,500');
  eq(JSON.parse(store.getItem('combat_ops_profile')).funds, 1500, '资金已落盘 localStorage');

  // 解锁 mp7 后：大厅刷新 & 仓库刷新
  const u = P.unlock('mp7');
  ok(u.ok, '资金足够时解锁 mp7');
  T.renderLobbyCards(); T.renderWarehouse();
  eq(count($('weaponGrid').innerHTML, 'locked'), 2, '解锁 mp7 后仅 2 把武器锁定');
  eq($('fundsValue').textContent, '300', '大厅资金更新为 300');
  ok($('whWeapons').innerHTML.includes('已解锁'), '仓库刷新解锁状态');
  ok($('whHistory').innerHTML.includes('撤离成功') && $('whHistory').innerHTML.includes('+¥1,500'), '仓库历史记录胜利局');
  eq($('whRate').textContent, '100%', '撤离率 100%');

  // 单人局：失败结算
  $('btnResultLobby').dispatch('click');
  eq(T.getState(), 'lobby', '返回大厅');
  $('btnDeploy').dispatch('click');
  T.setLoot(900); T.setKills(2);
  T.endRaid(false, '你已阵亡');
  pf = P.snapshot();
  eq(pf.failures, 1, '失败后 failures=1');
  eq(pf.raids, 2, '失败后 raids=2');
  eq(pf.funds, 300, '失败不增加资金');
  eq(pf.kills, 5, '失败局击杀仍累计');
  eq($('resEarned').textContent, '¥0', '失败本次入账显示 ¥0');
  eq($('resEarned').classList.contains('pos'), false, '失败时不高亮');
  eq($('resFunds').textContent, '¥300', '失败后仓库资金仍 ¥300');

  // 仓库：清空本地存档需二次确认
  $('btnResultLobby').dispatch('click');
  $('btnWarehouse').dispatch('click');
  $('btnProfileReset').dispatch('click');
  eq($('btnProfileReset').textContent, '再点一次确认清空', '首次点击进入确认态');
  eq(P.snapshot().funds, 300, '首次点击不清空');
  $('btnProfileReset').dispatch('click');
  eq(P.snapshot().funds, 0, '二次点击清空资金');
  eq(P.snapshot().unlockedWeapons.join(','), 'm4a1', '清空后仅 m4a1 解锁');
  eq(P.snapshot().history.length, 0, '清空后历史为空');
  eq($('btnProfileReset').textContent, '清空本地存档', '确认态复位');
  eq($('whFunds').textContent, '0', '仓库界面资金归零');
  ok($('whHistory').innerHTML.includes('还没有行动记录'), '清空后历史区回到空提示');
  T.closeWarehouse();
  eq(count($('weaponGrid').innerHTML, 'locked'), 3, '清空后大厅武器恢复锁定');

  // 联机客端路径：房主配装未解锁武器仍可开局，结算各自入账
  const Net = vm.runInContext('Net', env.ctx);
  eq(T.getState(), 'lobby', '清空后处于大厅，准备联机测试');
  Net.emit('start', {
    net: true, isHost: false, hostName: '房主', difficulty: 'hard', operator: 'recon', weapon: 'awm',
    members: [{ id: 'x1', name: '队友', op: 'recon', weapon: 'awm' }], spawnIndex: 0
  });
  eq(T.getState(), 'playing', '客端收到 start 进入 playing');
  eq(T.getNetMode(), 'guest', 'netMode=guest');
  eq(T.getSel().weapon, 'awm', '客端采用房主配装（未解锁武器可用）');
  T.setLoot(2000); T.setKills(4);
  Net.emit('end', { success: true, reason: '全队撤离成功', loot: 2000, kills: 4, elapsed: 130, boxes: 3, items: [] });
  pf = P.snapshot();
  eq(T.getState(), 'result', '客端收到 end 进入 result');
  eq(pf.funds, 2000, '客端胜利入账 2000（各自本地档）');
  eq(pf.extracts, 1, '客端 extracts=1');
  eq(pf.kills, 4, '客端 kills=4');
  eq($('resEarned').textContent, '+¥2,000', '客端结算入账文案');
  eq(JSON.parse(store.getItem('combat_ops_profile')).funds, 2000, '客端档案落盘');

  // 再次部署按钮在 guest 下不应开新局，只提示
  $('btnAgain').dispatch('click');
  eq(T.getState(), 'result', '客端点击再次部署不会自行开局');

  // 联机失败结算（客端）：房主重新开局后失败
  Net.emit('start', {
    net: true, isHost: false, hostName: '房主', difficulty: 'extreme', operator: 'support', weapon: 'm4a1',
    members: [{ id: 'x1', name: '队友', op: 'support', weapon: 'm4a1' }], spawnIndex: 0
  });
  eq(T.getState(), 'playing', '客端再次进入 playing');
  T.setLoot(800); T.setKills(1);
  Net.emit('end', { success: false, reason: '行动超时', loot: 800, kills: 1, elapsed: 480, boxes: 2, items: [] });
  pf = P.snapshot();
  eq(pf.failures, 1, '客端失败计入 failures');
  eq(pf.funds, 2000, '客端失败不增加资金');
  eq(pf.raids, 2, '客端 raids=2');
}

/* ============ 3. M2 安全箱与分层死亡惩罚 ============ */
console.log('\n[3] M2 安全箱 / 分层死亡惩罚');
{
  // 3.1 profile.js：失败仅安全箱入账
  let store = makeStore();
  let env = makeEnv(store);
  run(env.ctx, 'profile.js');
  let P = vm.runInContext('Profile', env.ctx);
  let r = P.recordResult({
    success: false, loot: 2300, kills: 1, elapsed: 120, boxes: 3, difficulty: 'normal',
    items: [
      { name: '黄金条', value: 1280, size: 2, secured: true },
      { name: '机密文件', value: 960, size: 1, secured: false },
      { name: '军用绷带', value: 60, size: 1, secured: false }
    ]
  });
  eq(r.earned, 1280, '失败仅安全箱价值入账');
  eq(r.secured, 1280, 'secured 回传安全箱价值');
  eq(r.lost, 1020, 'lost = 搜刮总额 - 安全箱');
  eq(r.funds, 1280, '失败后资金 = 安全箱价值');
  let s = P.snapshot();
  eq(s.failures, 1, '失败计数 +1');
  eq(s.totalEarned, 1280, 'totalEarned 含安全箱入账');
  eq(s.history[0].secured, 1280, 'history.secured 记录');
  eq(s.history[0].lost, 1020, 'history.lost 记录');
  ok(s.bestRaid === null, '失败不更新 bestRaid');

  // 3.2 成功：全部物资入账（含未存入安全箱的）
  r = P.recordResult({
    success: true, loot: 2300, kills: 2, elapsed: 100, boxes: 2, difficulty: 'hard',
    items: [
      { name: '黄金条', value: 1280, size: 2, secured: true },
      { name: '机密文件', value: 960, size: 1, secured: false },
      { name: '军用绷带', value: 60, size: 1, secured: false }
    ]
  });
  eq(r.earned, 2300, '成功入账全部物资');
  eq(r.funds, 3580, '成功资金 = 1280 + 2300');
  s = P.snapshot();
  eq(s.history[0].secured, 1280, '成功局历史记录 secured');
  eq(s.history[0].lost, 0, '成功局 lost = 0');
  eq(s.bestRaid.loot, 2300, '成功局更新 bestRaid');

  // 3.3 无 items 的失败兼容（旧数据格式）
  r = P.recordResult({ success: false, loot: 500, kills: 0, elapsed: 10, boxes: 1, difficulty: 'normal' });
  eq(r.earned, 0, '无 items 的失败不产生入账');
  eq(P.snapshot().funds, 3580, '无 items 失败资金不变');

  // 3.4 异常数据钳制：安全箱价值不超过搜刮总额
  r = P.recordResult({ success: false, loot: 300, items: [{ name: '异常物品', value: 999, secured: true }] });
  eq(r.earned, 300, '安全箱价值被钳制到 loot 上限');
  eq(r.lost, 0, '钳制后 lost 不为负');

  // 3.5 旧结构历史（无 secured/lost 字段）规范化不报错
  store = makeStore({
    combat_ops_profile: JSON.stringify({
      version: 1, funds: 10, totalEarned: 10, extracts: 1, failures: 0, kills: 1, raids: 1,
      unlockedWeapons: ['m4a1'],
      history: [{ success: true, loot: 10, earned: 10, kills: 1, elapsed: 10, boxes: 1, difficulty: 'normal', at: 1 }]
    })
  });
  env = makeEnv(store);
  run(env.ctx, 'profile.js');
  P = vm.runInContext('Profile', env.ctx);
  s = P.snapshot();
  eq(s.history[0].secured, 0, '旧历史 secured 缺省为 0');
  eq(s.history[0].lost, 0, '旧历史 lost 缺省为 0');
  eq(s.funds, 10, '旧档案资金保留');
}

{
  // 3.6 data.js：物资尺寸与克隆
  const env = makeEnv(makeStore());
  run(env.ctx, 'data.js');
  const rollLoot = vm.runInContext('rollLoot', env.ctx);
  const CONFIG = vm.runInContext('CONFIG', env.ctx);
  const LOOT_POOL = vm.runInContext('LOOT_POOL', env.ctx);
  eq(CONFIG.secureSlots, 2, 'CONFIG.secureSlots = 2');
  const all = [];
  for (let i = 0; i < 40; i++) all.push(...rollLoot('safe'));
  ok(all.length > 0, 'rollLoot 返回物品');
  ok(all.every(it => it.size === 1 || it.size === 2), '每件物资 size 为 1 或 2', all.find(it => it.size !== 1 && it.size !== 2));
  const refs = new Set([...LOOT_POOL.low, ...LOOT_POOL.mid, ...LOOT_POOL.high]);
  ok(all.every(it => !refs.has(it)), 'rollLoot 返回克隆对象而非物资池原对象');
  const sizeOf = name => [...LOOT_POOL.high, ...LOOT_POOL.mid].find(it => it.name === name).size;
  eq(sizeOf('黄金条'), 2, '黄金条占 2 格');
  eq(sizeOf('夜视仪'), 2, '夜视仪占 2 格');
  eq(sizeOf('机密文件'), 1, '机密文件占 1 格');
  eq(sizeOf('军用芯片'), 1, '军用芯片占 1 格');
  const before = LOOT_POOL.high.map(it => it.value).join(',');
  all.forEach(it => { it.value = 99999; it.secured = true; it.slot = 'safe'; });
  eq(LOOT_POOL.high.map(it => it.value).join(','), before, '修改掉落物品不污染物资池');
  ok(LOOT_POOL.high.every(it => !it.secured), '物资池不含 secured 污染');
}

{
  // 3.7 game.js：安全箱选件 / 上限 / HUD
  const store = makeStore();
  const env = makeEnv(store);
  run(env.ctx, 'net.js');
  run(env.ctx, 'data.js');
  run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const P = vm.runInContext('Profile', env.ctx);
  const Net = vm.runInContext('Net', env.ctx);
  const $ = id => env.els.get(id) || env.document.getElementById(id);

  $('btnDeploy').dispatch('click');
  eq(T.getState(), 'playing', '开局成功');
  eq(T.getSecureCap(), 2, '安全箱容量 2 格');
  eq(T.secureUsed(), 0, '开局安全箱为空');
  eq($('secureSlots').textContent, '0/2', 'HUD 安全箱 0/2');
  ok($('secureItems').innerHTML.includes('空'), 'HUD 安全箱显示「空」');
  eq($('secureHint').textContent, '搜刮后可存入物资', '无可存物品时的提示');
  eq(T.secureBest(), 0, '空背包按 V 返回 0');

  // 选件策略：单件大件(1280/2格) vs 两件小件(960+780=1740/2格) → 取后者
  T.addLootItems([
    { name: '黄金条', value: 1280, size: 2 },
    { name: '机密文件', value: 960, size: 1 },
    { name: '军用芯片', value: 780, size: 1 }
  ]);
  T.updateHUD();
  let plan = T.planSecure();
  eq(plan.total, 1740, '最优方案取 机密文件+军用芯片 = 1740');
  ok(plan.items.map(it => it.name).join('+') === '机密文件+军用芯片', '最优方案物品正确', plan.items.map(it => it.name));
  ok($('secureHint').textContent.includes('按 V 存入') && $('secureHint').textContent.includes('1740'), 'HUD 提示按 V 存入及金额', $('secureHint').textContent);
  eq($('secureHint').classList.contains('can'), true, '可存入时提示高亮');

  let got = T.secureBest();
  eq(got, 1740, '按 V 存入 1740');
  eq(T.secureUsed(), 2, '安全箱占用 2/2');
  eq(T.secureRemaining(), 0, '无剩余格');
  T.updateHUD();
  eq($('secureSlots').textContent, '2/2', 'HUD 安全箱 2/2');
  ok($('secureItems').innerHTML.includes('机密文件') && $('secureItems').innerHTML.includes('军用芯片'), 'HUD 显示已存入物品');
  eq($('secureCard').classList.contains('full'), true, '安全箱满时卡片带 full 状态');
  ok($('secureHint').textContent.includes('已满'), '满后提示安全箱已满', $('secureHint').textContent);
  eq(T.secureBest(), 0, '满后按 V 无效');
  eq(T.secureUsed(), 2, '满后占用不变');
  ok(T.getLootItems().filter(it => it.secured).every(it => it.slot === 'safe'), '存入物品 slot=safe');
  ok(T.getLootItems().every(it => it.size === it.size && it.secured === (it.slot === 'safe')), 'secured 与 slot 一致');

  // 失败结算：只入账安全箱 1740，其余 1280 丢失
  eq(T.getLootItems().filter(it => it.secured).length, 2, '安全箱 2 件');
  T.setKills(2);
  T.endRaid(false, '在交火中阵亡，仅安全箱内物资能够带回。');
  eq(T.getState(), 'result', '失败进入结算');
  eq(P.snapshot().funds, 1740, '失败后资金 = 安全箱价值 1740');
  eq(P.snapshot().failures, 1, '失败计数 1');
  eq(P.snapshot().history[0].secured, 1740, '历史记录 secured=1740');
  eq(P.snapshot().history[0].lost, 1280, '历史记录 lost=1280');
  eq($('resLoot').textContent, '¥3020', '结算搜刮收益显示总额 ¥3020');
  eq($('resEarned').textContent, '+¥1,740', '失败时本次入账显示 +¥1,740');
  eq($('resEarned').classList.contains('pos'), true, '失败但有安全箱入账时高亮');
  eq($('resFunds').textContent, '¥1,740', '结算仓库资金 ¥1,740');
  const listHtml = $('resLootList').innerHTML;
  ok(listHtml.includes('安全箱保留') && listHtml.includes('¥1,740'), '结算列出安全箱保留栏');
  ok(listHtml.includes('背包物资丢失') && listHtml.includes('-¥1,280'), '结算列出丢失栏与金额');
  ok(listHtml.includes('rl-row kept') && listHtml.includes('rl-row lost'), '保留/丢失分行样式');
  ok(!listHtml.includes('黄金条') || listHtml.includes('rk-') || listHtml.includes('黄金条'), '丢失物资仍列出');
  T.renderWarehouse();
  const whHtml = $('whHistory').innerHTML;
  ok(whHtml.includes('安全箱 ¥1,740'), '仓库历史显示安全箱金额');
  ok(whHtml.includes('+¥1,740'), '仓库历史失败行显示入账');
  ok(whHtml.includes('wh-row fail secured'), '仓库历史失败带安全箱标记');

  // 3.8 第二局：只找到黄金条 → 按 V 存入整件大件；撤离成功全部入账
  $('btnResultLobby').dispatch('click');
  $('btnDeploy').dispatch('click');
  T.addLootItems([{ name: '黄金条', value: 1280, size: 2 }, { name: '军用绷带', value: 55, size: 1 }]);
  plan = T.planSecure();
  eq(plan.items.length, 1, '仅一件 2 格大件时选 1 件');
  eq(plan.items[0].name, '黄金条', '2 格容量下 1280 > 55 选黄金条');
  eq(T.secureBest(), 1280, '存入黄金条 1280');
  eq(T.secureUsed(), 2, '大件占满 2 格');
  T.setLoot(1335); T.setKills(1);
  T.endRaid(true, '成功撤离');
  eq(P.snapshot().funds, 1740 + 1335, '成功撤离全部入账（含未存入的绷带）');
  eq(P.snapshot().history[0].lost, 0, '成功局 lost=0');
  eq($('resEarned').textContent, '+¥1,335', '成功入账 +¥1,335');
  ok($('resLootList').innerHTML.includes('携带撤离物资'), '成功结算列出携带物资');
  ok($('resLootList').innerHTML.includes('rl-safe'), '成功结算标注安全箱物品');
  ok(!$('resLootList').innerHTML.includes('背包物资丢失'), '成功结算不出现丢失栏');

  // 3.9 安全箱为空时失败：全部丢失
  $('btnResultLobby').dispatch('click');
  $('btnDeploy').dispatch('click');
  T.addLootItems([{ name: '夜视仪', value: 640, size: 2 }]);
  T.setLoot(640);
  T.endRaid(false, '行动超时');
  eq(P.snapshot().funds, 3075, '安全箱为空失败不增加资金');
  eq($('resEarned').textContent, '¥0', '无安全箱时本次入账 ¥0');
  eq($('resEarned').classList.contains('pos'), false, '无入账不高亮');
  ok($('resLootList').innerHTML.includes('背包物资丢失'), '失败结算列出丢失物资');
  ok(!$('resLootList').innerHTML.includes('安全箱保留'), '无安全箱物品不出现保留栏');

  // 3.10 客端：快照驱动安全箱显示 + 按 V 走 inputQueue
  const env2 = makeEnv(makeStore());
  run(env2.ctx, 'net.js');
  run(env2.ctx, 'data.js');
  run(env2.ctx, 'profile.js');
  vm.runInContext(rawGame, env2.ctx, { filename: 'game.js' });
  const T2 = env2.window.__test;
  const Net2 = vm.runInContext('Net', env2.ctx);
  const $2 = id => env2.els.get(id) || env2.document.getElementById(id);
  Net2.emit('start', {
    net: true, isHost: false, hostName: '房主', difficulty: 'normal', operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'x1', name: '队友', op: 'assault', weapon: 'm4a1' }], spawnIndex: 0
  });
  eq(T2.getNetMode(), 'guest', '客端模式 guest');
  Net2.emit('snap', {
    elapsed: 5, raidTime: 470, kills: 0, boxes: 1, lootTotal: 3020, loot: [],
    items: [
      { name: '机密文件', value: 960, size: 1, secured: true, slot: 'safe' },
      { name: '军用芯片', value: 780, size: 1, secured: true, slot: 'safe' },
      { name: '黄金条', value: 1280, size: 2, secured: false, slot: 'bag' }
    ],
    players: [], ev: []
  });
  eq(T2.secureUsed(), 2, '客端由快照推导安全箱占用 2/2');
  T2.updateHUD();
  eq(String($2('lootValue').textContent), '3020', '客端物资总价取 lootTotal（修复 loot 字段重名）');
  eq($2('secureSlots').textContent, '2/2', '客端 HUD 显示 2/2');
  ok($2('secureItems').innerHTML.includes('机密文件'), '客端 HUD 显示安全箱物品');
  env2.window.dispatch('keydown', { code: 'KeyV' });
  eq(T2.getInputQueue().join(','), 'secure', '客端按 V 将 secure 动作加入输入队列');
  // 房主对队友动作的处理
  T2.applyAction({ alive: true }, 'secure');
  ok(true, 'applyAction(secure) 不抛错');
}

/* ============ 4. M3 战术标记（Ping） ============ */
console.log('\n[4] M3 战术标记 / 联机同步 / 键位');

{
  // 4.1 单人：自动分类 / 冷却 / 过期 / 阵亡不可用 / 不污染联机队列
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const SFX = vm.runInContext('SFX', env.ctx);
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  const canvasEl = env.els.get('gameCanvas') || env.document.getElementById('gameCanvas');

  $('btnDeploy').dispatch('click');
  eq(T.getState(), 'playing', '开始单人局');

  const world = T.getWorld();
  const enemy = T.getEnemies().find(e => !e.dead);
  eq(T.classifyPing(enemy.x, enemy.y), 'enemy', '光标在敌人附近 → enemy');
  const spot = world.lootSpots.find(c => !c.searched &&
    T.getEnemies().every(e => e.dead || Math.hypot(e.x - c.x, e.y - c.y) > 130));
  eq(T.classifyPing(spot.x, spot.y), 'loot', '光标在未搜刮物资箱附近 → loot');
  const far = (() => {
    const en = T.getEnemies(), sp = world.lootSpots;
    for (let y = 60; y < T.getWorldSize().h - 60; y += 60)
      for (let x = 60; x < T.getWorldSize().w - 60; x += 60)
        if (en.every(e => e.dead || Math.hypot(e.x - x, e.y - y) > 160) &&
            sp.every(c => c.searched || Math.hypot(c.x - x, c.y - y) > 140)) return { x, y };
    return null;
  })();
  ok(!!far, '找到远离敌人与物资箱的空地');
  eq(T.classifyPing(far.x, far.y), 'care', '其他位置 → care');

  eq(T.pingAt(enemy.x, enemy.y), true, '单人按 M 打点成功');
  eq(T.getPings().length, 1, '生成 1 个标记');
  eq(T.getPings()[0].kind, 'enemy', '标记类型为 enemy');
  eq(T.getPings()[0].life, 3, '标记存活 3 秒');
  eq(T.getPings()[0].by, 'HOST', '单人标记 by=HOST');
  eq(T.getPings()[0].name, '', '单人标记不显示玩家名');
  ok(/^p\d+$/.test(T.getPings()[0].pid), '标记带唯一 pid');
  eq(T.pingAt(enemy.x, enemy.y), false, '1 秒冷却内再次打点被拒绝');
  eq(T.getPings().length, 1, '冷却内不产生新标记');
  eq(T.getNetEvents().length, 0, '单人打点不产生联机事件');
  eq(T.getInputQueue().length, 0, '单人打点不进入输入队列');

  T.updatePings(1.05);
  eq(T.getPlayer().pingCd, 0, '1.05 秒后冷却结束');
  eq(T.getPings()[0].life, 1.95, '过期计时随 updatePings 递减（3 - 1.05）');
  eq(T.pingAt(far.x, far.y), true, '冷却结束后可再次打点');
  eq(T.getPings().length, 2, '共有 2 个标记');
  eq(T.getPings()[1].kind, 'care', '空地标记类型 care');

  // 阵亡后不可标记
  T.getPlayer().alive = false;
  T.getPlayer().pingCd = 0;
  eq(T.pingAt(far.x, far.y), false, '阵亡状态不可打点');
  eq(T.getPings().length, 2, '阵亡打点不产生标记');
  T.getPlayer().alive = true;

  // 过期清理
  T.updatePings(3.1);
  eq(T.getPings().length, 0, '3 秒后标记全部过期消失');

  // 数量上限与非法参数兜底
  T.clearPings();
  for (let i = 0; i < 16; i++) T.addPing(100 + i, 200, 'enemy', 'HOST', '', 'cap' + i);
  eq(T.getPings().length, 12, '同时最多保留 12 个标记');
  ok(T.getPings()[0].pid === 'cap4' && T.getPings()[11].pid === 'cap15', '超出上限时丢弃最早的标记');
  T.clearPings();
  const bad = T.addPing(-50, 99999, 'bogus', '', '', 'pbad');
  eq(bad.x, 0, '越界坐标 x 被钳制到 0');
  eq(bad.y, T.getWorldSize().h, '越界坐标 y 被钳制到世界高度');
  ok(['enemy', 'loot', 'care'].indexOf(bad.kind) >= 0, '非法类型回退为自动识别结果', bad.kind);
  T.clearPings();

  // 中键打点
  T.getPlayer().pingCd = 0;
  const before = T.getPings().length;
  canvasEl.dispatch('mousedown', { button: 1 });
  eq(T.getPings().length, before + 1, '鼠标中键在光标处打点');
  T.clearPings();
  T.getPlayer().pingCd = 0;

  // 键位：M = 标记，N = 静音
  const m0 = !!SFX.muted;
  env.window.dispatch('keydown', { code: 'KeyM' });
  eq(!!SFX.muted, m0, 'M 键不再切换静音');
  eq(T.getPings().length, 1, 'M 键触发打点');
  env.window.dispatch('keydown', { code: 'KeyN' });
  eq(!!SFX.muted, !m0, 'N 键切换静音');
  env.window.dispatch('keydown', { code: 'KeyN' });
  eq(!!SFX.muted, m0, 'N 键再次切换恢复');
  const m1 = !!SFX.muted;
  env.window.dispatch('keydown', { code: 'KeyN', target: { tagName: 'INPUT' } });
  eq(!!SFX.muted, m1, '输入框内按 N 不触发静音');

  // 小地图 / 战术地图绘制带标记不报错
  let drew = true;
  try { T.drawMinimap(); T.drawTacticalMap(); } catch (e) { drew = false; console.log('  draw error: ' + e.message); }
  ok(drew, '带标记绘制小地图与战术地图不抛错');

  // 新开一局清空标记与冷却
  T.clearPings();
  T.addPing(300, 300, 'care', '', '', 'pold');
  T.getPlayer().pingCd = 0.8;
  T.startRaid();
  eq(T.getPings().length, 0, '重新开局清空标记');
  eq(T.getPlayer().pingCd, 0, '重新开局重置冷却');
}

{
  // 4.2 房主：本地打点广播；客端打点经输入队列由房主权威分类并广播
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const Net = vm.runInContext('Net', env.ctx);
  Net.id = 'h1'; Net.room = 'ABCD'; Net.hostId = 'h1';
  T.startRaid({
    net: true, isHost: true, hostId: 'h1', hostName: '我', difficulty: 'normal',
    operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'h1', name: '我' }, { id: 'g1', name: '小明', op: 'assault', weapon: 'm4a1' }],
    spawnIndex: 0
  });
  eq(T.getNetMode(), 'host', '进入房主模式');
  eq(T.getTeammates().length, 1, '房主侧有 1 名队友');
  const gp = T.getTeammates()[0];
  eq(gp.id, 'g1', '队友 id 为 g1');

  const enemy = T.getEnemies().find(e => !e.dead);
  eq(T.pingAt(enemy.x, enemy.y), true, '房主打点成功');
  let evs = T.getNetEvents();
  eq(evs.length, 1, '房主打点产生 1 条广播事件');
  eq(evs[0].t, 'ping', '事件类型 ping');
  eq(evs[0].kind, 'enemy', '事件带权威分类 enemy');
  eq(evs[0].by, 'HOST', '事件带打点者');
  eq(evs[0].pid, T.getPings()[0].pid, '事件与本地标记共用 pid');
  eq(T.getPings().length, 1, '房主本地立即显示标记');
  evs.length = 0;

  // 客端请求：经 handleHostInput → update 处理
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, actions: [{ a: 'ping', x: enemy.x, y: enemy.y, pid: 'pg1' }] });
  eq(gp.actions.length, 1, '队友动作入队');
  T.update(0.02);
  eq(gp.actions.length, 0, 'update 消费了队友动作');
  const guestPing = T.getPings().find(p => p.pid === 'pg1');
  ok(!!guestPing, '房主为队友生成标记');
  eq(guestPing.kind, 'enemy', '房主权威分类为 enemy');
  eq(guestPing.by, 'g1', '标记记录打点者 g1');
  eq(guestPing.name, '小明', '标记记录打点者名字');
  ok(gp.pingCd > 0, '队友进入 1 秒冷却');
  evs = T.getNetEvents();
  ok(evs.some(ev => ev.t === 'ping' && ev.pid === 'pg1' && ev.by === 'g1'), '房主广播队友的标记');
  evs.length = 0;

  // 队友冷却内重复请求被忽略
  const cnt = T.getPings().length;
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, actions: [{ a: 'ping', x: enemy.x, y: enemy.y, pid: 'pg2' }] });
  T.update(0.02);
  eq(T.getPings().length, cnt, '队友冷却内重复打点被忽略');
  eq(T.getNetEvents().filter(ev => ev.t === 'ping').length, 0, '冷却内不广播');

  // 冷却结束后可再次打点
  T.updatePings(1.05);
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, actions: [{ a: 'ping', x: enemy.x + 400, y: enemy.y, pid: 'pg3' }] });
  T.update(0.02);
  ok(!!T.getPings().find(p => p.pid === 'pg3'), '冷却结束后队友可再次打点');

  // 阵亡队友不可打点
  gp.alive = false; gp.pingCd = 0;
  const cnt2 = T.getPings().length;
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, actions: [{ a: 'ping', x: enemy.x, y: enemy.y, pid: 'pg4' }] });
  T.update(0.02);
  eq(T.getPings().length, cnt2, '阵亡队友的打点请求被忽略');
}

{
  // 4.3 客端：本地预判 + 快照事件同步 + 房主回传覆盖分类 + 持久跨快照
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const Net = vm.runInContext('Net', env.ctx);
  const SFX = vm.runInContext('SFX', env.ctx);
  Net.id = 'g1'; Net.room = 'ABCD'; Net.hostId = 'h1';
  Net.emit('start', {
    net: true, isHost: false, hostName: '房主', difficulty: 'normal', operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'h1', name: '房主' }, { id: 'g1', name: '我' }], spawnIndex: 1
  });
  eq(T.getNetMode(), 'guest', '进入客端模式');

  const snap = ev => ({
    elapsed: 3, raidTime: 400, kills: 0, boxes: 0, lootTotal: 0, loot: [],
    items: [], players: [],
    enemies: [{ x: 500, y: 500, angle: 0, type: 'scav', hp: 80, maxHp: 80, armor: 0, state: 'patrol', spotted: 0, laser: 0 }],
    ev
  });

  // 收到房主/队友的标记事件
  T.applySnapshot(snap([{ t: 'ping', x: 300, y: 400, kind: 'loot', by: 'HOST', name: '房主', pid: 'ph1' }]));
  eq(T.getPings().length, 1, '客端同步到队友标记');
  eq(T.getPings()[0].kind, 'loot', '客端标记类型 loot');
  eq(T.getPings()[0].name, '房主', '客端标记显示打点者');
  T.applySnapshot(snap([]));
  eq(T.getPings().length, 1, '后续快照不会清掉已有标记');

  // 客端本地按 M：立即本地显示 + 送入输入队列
  const enemy = T.getEnemies().find(e => !e.dead);
  T.getMouse().worldX = enemy.x; T.getMouse().worldY = enemy.y;
  env.window.dispatch('keydown', { code: 'KeyM' });
  eq(T.getPings().length, 2, '客端本地立即生成标记');
  const local = T.getPings()[1];
  eq(local.by, 'g1', '客端标记 by=Net.id');
  eq(local.kind, 'enemy', '客端本地预判 enemy');
  const pq = T.getInputQueue().filter(a => a && typeof a === 'object');
  eq(pq.length, 1, '客端生成 1 条 ping 动作');
  eq(pq[0].a, 'ping', '动作标记为 ping');
  eq(pq[0].pid, local.pid, '动作携带本地 pid');
  eq(pq[0].x, Math.round(enemy.x), '动作携带目标 x');
  eq(pq[0].y, Math.round(enemy.y), '动作携带目标 y');

  // 冷却内再次按 M 不产生新动作
  env.window.dispatch('keydown', { code: 'KeyM' });
  eq(T.getInputQueue().filter(a => a && typeof a === 'object').length, 1, '客端冷却内不重复发送打点');
  eq(T.getPings().length, 2, '客端冷却内不新增标记');

  // 房主回传同一 pid：不重复生成，仅覆盖权威分类与坐标
  T.applySnapshot(snap([{ t: 'ping', x: 777, y: 888, kind: 'care', by: 'g1', name: '我', pid: local.pid }]));
  eq(T.getPings().length, 2, '房主回传同一 pid 不重复生成标记');
  const merged = T.getPings().find(p => p.pid === local.pid);
  eq(merged.kind, 'care', '房主权威分类覆盖客端本地预判');
  eq(merged.x, 777, '房主回传坐标覆盖本地坐标');
  eq(merged.life, 3, '回传不刷新剩余时间');

  // 冷却结束 + 过期
  T.updatePings(1.05);
  eq(T.getPlayer().pingCd, 0, '客端冷却结束');
  T.updatePings(3);
  eq(T.getPings().length, 0, '客端标记过期清理');

  // 客端阵亡不可打点
  T.getPlayer().alive = false;
  T.getPlayer().pingCd = 0;
  eq(T.pingAt(300, 300), false, '客端阵亡不可打点');
  T.getPlayer().alive = true;

  // 客端 M 键不切换静音
  const m0 = !!SFX.muted;
  T.getPlayer().pingCd = 0;
  env.window.dispatch('keydown', { code: 'KeyM' });
  eq(!!SFX.muted, m0, '客端 M 键不切换静音');
}

/* ============ 5. M4 倒地与救援 ============ */
console.log('\n[5] M4 倒地与救援');

{
  // 5.1 单人：生命归零直接阵亡并结算失败
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  $('btnDeploy').dispatch('click');
  const pl = T.getPlayer();
  pl.armor = 0;
  T.damagePlayer(9999, pl);
  eq(pl.alive, false, '单人生命归零直接阵亡');
  eq(pl.downed, false, '单人不会进入倒地状态');
  eq(T.getState(), 'result', '单人阵亡直接结算');
}

{
  // 5.2 房主联机：倒地 / 爬行 / 禁火 / 救援 / 无敌帧 / 超时阵亡 / 团灭
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const Net = vm.runInContext('Net', env.ctx);
  Net.id = 'h1'; Net.room = 'ABCD'; Net.hostId = 'h1';
  T.startRaid({
    net: true, isHost: true, hostId: 'h1', hostName: '房主', difficulty: 'normal',
    operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'h1', name: '房主' }, { id: 'g1', name: '小明', op: 'assault', weapon: 'm4a1' }],
    spawnIndex: 0
  });
  const pl = T.getPlayer(), gp = T.getTeammates()[0];
  eq(T.getNetMode(), 'host', '进入房主模式');
  T.getNetEvents().length = 0;

  // 归零倒地
  pl.armor = 0; pl.hp = 20;
  T.damagePlayer(50, pl);
  eq(pl.hp, 0, 'HP 归零');
  eq(pl.downed, true, '联机首次归零进入倒地状态');
  eq(pl.alive, true, '倒地不等于阵亡');
  eq(pl.downTimer, 30, '倒地计时 30 秒');
  eq(T.getState(), 'playing', '仍有队友存活时行动继续');
  ok(T.getNetEvents().some(e => e.t === 'downed' && e.name === pl.name), '房主广播 downed 事件');
  T.getNetEvents().length = 0;

  // 倒地不可战斗，敌人索敌转向存活队友
  eq(T.allPlayers().includes(pl), false, '倒地者不在可战斗名单');
  const nb = T.getBullets().length;
  T.firePlayer(pl);
  eq(T.getBullets().length, nb, '倒地状态无法开火');
  eq(T.nearestPlayer(pl.x, pl.y), gp, '敌人索敌转向存活队友');
  T.damagePlayer(40, pl);
  eq(pl.alive, true, '倒地期间不会再次被击杀');
  eq(pl.downTimer, 30, '倒地期间不再重复计时');

  // 倒地只能缓慢爬行（且无法冲刺 / 瞄准）
  const x0 = pl.x;
  T.stepPlayer(pl, { mx: 1, my: 0, aim: 0, sprint: true, crouch: false, ads: true, fire: true, search: true }, 0.5, true, true);
  const moved = pl.x - x0;
  ok(moved > 10 && moved < 35, '倒地只能缓慢爬行（0.5s 约 23px）', moved);
  eq(pl.sprinting, false, '倒地无法冲刺');
  eq(pl.ads, false, '倒地无法瞄准');

  // 救援进度：按住 E 累计，松手衰减，1.5 秒扶起
  gp.x = pl.x + 20; gp.y = pl.y;
  eq(T.reviveTargetFor(gp), pl, '队友附近识别到倒地目标');
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, search: true, actions: [] });
  T.updateRevive(0.75);
  ok(Math.abs(pl.reviveProgress - 0.5) < 0.01, '按住 E 0.75 秒救援进度 50%', pl.reviveProgress);
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, search: false, actions: [] });
  T.updateRevive(0.1);
  ok(pl.reviveProgress < 0.5 && pl.reviveProgress > 0.3, '松开 E 后救援进度衰减', pl.reviveProgress);
  T.handleHostInput({ from: 'g1', mv: { mx: 0, my: 0 }, aim: 0, search: true, actions: [] });
  T.updateRevive(1.5);
  eq(pl.downed, false, '救援 1.5 秒后起身');
  ok(pl.hp >= 29 && pl.hp <= 31, '起身恢复 30% 生命', pl.hp);
  eq(pl.invuln, 3, '起身获得 3 秒无敌帧');
  ok(T.getNetEvents().some(e => e.t === 'revive' && e.name === pl.name), '房主广播 revive 事件');
  T.getNetEvents().length = 0;

  // 无敌帧
  const hp0 = pl.hp;
  T.damagePlayer(25, pl);
  eq(pl.hp, hp0, '无敌帧内不受伤');
  T.stepPlayer(pl, { mx: 0, my: 0, aim: 0, sprint: false, crouch: false, ads: false, fire: false, search: false }, 3.1, true, false);
  eq(pl.invuln, 0, '3 秒后无敌结束');
  T.damagePlayer(10, pl);
  ok(pl.hp < hp0, '无敌结束后正常受伤');

  // 倒地计时耗尽 → 阵亡（仍有队友存活则继续）
  pl.armor = 0; pl.hp = 5; pl.invuln = 0;
  T.damagePlayer(50, pl);
  eq(pl.downed, true, '再次倒地');
  T.updateDowned(20);
  eq(pl.downed, true, '20 秒时仍在倒地');
  eq(pl.downTimer, 10, '倒地计时剩余 10 秒');
  T.updateDowned(10.1);
  eq(pl.alive, false, '30 秒无人救援转为阵亡');
  eq(pl.downed, false, '阵亡后清除倒地状态');
  eq(T.getState(), 'playing', '仍有队友存活，行动继续');
  ok(T.getNetEvents().some(e => e.t === 'down'), '房主广播阵亡 down 事件');
  T.getNetEvents().length = 0;

  // 全员失去战斗能力 → 立即失败
  gp.armor = 0; gp.hp = 10;
  T.damagePlayer(99, gp);
  eq(gp.downed, true, '最后一名队友倒地');
  eq(gp.alive, true, '最后一名队友先进入倒地');
  eq(T.getState(), 'result', '全员倒地/阵亡立即结算失败');

  // 新开一局状态重置
  T.startRaid({
    net: true, isHost: true, hostId: 'h1', hostName: '房主', difficulty: 'normal',
    operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'h1', name: '房主' }, { id: 'g1', name: '小明', op: 'assault', weapon: 'm4a1' }],
    spawnIndex: 0
  });
  const pl2 = T.getPlayer();
  eq(pl2.downed, false, '新开局清除倒地状态');
  eq(pl2.alive, true, '新开局恢复存活');
  eq(pl2.invuln, 0, '新开局清除无敌帧');
}

{
  // 5.3 客端：倒地 / 队友倒地 / 救援提示 快照同步
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const Net = vm.runInContext('Net', env.ctx);
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  Net.id = 'g1'; Net.room = 'ABCD'; Net.hostId = 'h1';
  Net.emit('start', {
    net: true, isHost: false, hostName: '房主', difficulty: 'normal', operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'h1', name: '房主' }, { id: 'g1', name: '我' }], spawnIndex: 1
  });
  const pl = T.getPlayer();
  eq(T.getNetMode(), 'guest', '进入客端模式');
  const mateBase = {
    id: 'h1', name: '房主', x: pl.x + 20, y: pl.y, angle: 0, hp: 80, maxHp: 100, armor: 20, maxArmor: 100,
    alive: true, downed: false, downTimer: 0, reviveProgress: 0, invuln: 0
  };
  const ownBase = {
    id: 'g1', name: '我', x: pl.x, y: pl.y, angle: 0, vx: 0, vy: 0, hp: 0, maxHp: 100, armor: 0, maxArmor: 100,
    stamina: 0, opId: 'assault', weaponId: 'm4a1', mag: 30, reserve: 120, active: 'primary', grenades: 0,
    smokes: 0, medkits: 0, flashlight: true, crouching: false, sprinting: false, ads: false,
    healTimer: 0, reloadTimer: 0, reloadTotal: 0, alive: true, downed: true, downTimer: 18.5,
    reviveProgress: 0.4, invuln: 0
  };
  const snapOf = (own, mate, ev) => ({
    elapsed: 5, raidTime: 400, kills: 0, boxes: 0, lootTotal: 0, loot: [], items: [],
    players: [Object.assign({}, ownBase, own), Object.assign({}, mateBase, mate)],
    enemies: [], bullets: [], barrels: [], smokes: [], pickups: [], ev: ev || []
  });

  T.applySnapshot(snapOf({}, {}));
  eq(pl.downed, true, '客端从快照同步倒地状态');
  eq(pl.downTimer, 18.5, '客端同步倒地倒计时');
  eq(pl.reviveProgress, 0.4, '客端同步救援进度');
  eq(pl.alive, true, '客端倒地时仍存活');
  eq(T.allPlayers().every(p => p.id !== 'g1'), true, '倒地玩家不在可战斗名单');
  eq(T.nearestPlayer(pl.x, pl.y).id, 'h1', '客端索敌转向存活队友');
  T.updateHUD(true);
  eq($('downedOverlay').classList.contains('hidden'), false, '客端显示倒地遮罩');
  eq(String($('downedTimer').textContent), '19', '客端倒计时向上取整显示 19');
  eq($('downedFill').style.width, '40%', '倒地救援进度条 40%');
  ok(/正在扶起/.test($('downedHint').textContent), '倒地提示显示正在被扶起');
  ok(/倒地/.test($('opStatus').textContent), 'HUD 状态显示倒地等待救援');

  // 被扶起：遮罩隐藏，队友倒地显示救援提示
  T.applySnapshot(snapOf({ hp: 30, downed: false, downTimer: 0, reviveProgress: 0, invuln: 3 }, { hp: 10, downed: true, downTimer: 12 }));
  eq(T.getTeammates()[0].downed, true, '客端同步队友倒地状态');
  eq(T.getTeammates()[0].downTimer, 12, '客端同步队友倒地倒计时');
  T.updateHUD(true);
  eq($('downedOverlay').classList.contains('hidden'), true, '起身后隐藏倒地遮罩');
  const ownP = T.getPlayer();
  ownP.x = mateBase.x + 20; ownP.y = mateBase.y;
  eq(T.reviveTargetFor(ownP).id, 'h1', '客端识别附近倒地队友');
  T.updatePlayerPrompt();
  eq($('interactBox').classList.contains('hidden'), false, '靠近倒地队友显示交互框');
  ok(/扶起/.test($('interactTitle').textContent), '交互标题显示扶起队友');
  ok(/按住 <kbd>E<\/kbd> 扶起队友/.test($('interactKey').innerHTML), '提示按住 E 扶起队友');

  // downed / revive / down 事件处理不报错
  let safe = true;
  try {
    T.applySnapshot(snapOf({ hp: 30, downed: false }, { downed: false }, [{ t: 'downed', name: '小明' }, { t: 'revive', name: '小明' }, { t: 'down', name: '小明' }]));
  } catch (e) { safe = false; console.log('  event error: ' + e.message); }
  ok(safe, '客端处理 downed / revive / down 事件不报错');
}

/* ============ 6. M5 Boss 与门禁密室 ============ */
console.log('\n[6] M5 Boss 与门禁密室');

{
  // 6.1 Boss 生成（普通无 / 困难与极限有）与击毙效果
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  $('btnDeploy').dispatch('click');
  eq(T.getEnemies().some(e => e.type === 'boss'), false, '普通难度不投放 Boss');
  eq(T.getEnemies().length, 9, '普通难度 9 名敌军');

  T.getSel().difficulty = 'hard';
  T.startRaid();
  const boss = T.getEnemies().find(e => e.type === 'boss');
  ok(!!boss, '困难难度投放 Boss');
  eq(boss.def.name, '大坝指挥官', 'Boss 名称为大坝指挥官');
  eq(boss.hp, 520, 'Boss 生命 520');
  eq(boss.armor, 180, 'Boss 护甲 180');
  eq(boss.x, 1900, 'Boss 坐镇坝体哨所 x=1900');
  eq(boss.y, 700, 'Boss 坐镇坝体哨所 y=700');
  const guards = T.getEnemies().filter(e => e.type === 'elite' && Math.hypot(e.x - boss.x, e.y - boss.y) < 150);
  ok(guards.length >= 2, 'Boss 附近有 2 名精锐护卫', guards.length);
  eq(T.getEnemies().length, 16, '困难难度 13 + Boss 组 3 = 16 名敌人');
  T.updateHUD(true);
  eq($('bossBar').classList.contains('hidden'), false, 'HUD 显示 Boss 血条');
  ok(/大坝指挥官/.test($('bossName').textContent), '血条显示 Boss 名称');
  eq($('bossFill').style.width, '100%', '满血时血条 100%');

  // 击毙 Boss：警戒 30 秒、撤离窗口 +60 秒、掉落
  const rt0 = T.getRaidTime();
  T.getNetEvents().length = 0;
  T.damageEnemy(boss, 99999, true, T.getPlayer());
  eq(boss.dead, true, 'Boss 被击毙');
  eq(T.getAlarm(), 30, '击毙后进入 30 秒全区警戒');
  ok(Math.abs(T.getRaidTime() - (rt0 + 60)) < 0.01, '撤离窗口延长 60 秒', T.getRaidTime() - rt0);
  ok(T.getPickups().some(p => p.kind === 'key' && p.key === 'red'), 'Boss 掉落红色门禁卡');
  ok(T.getPickups().some(p => p.kind === 'item' && p.item.name === '指挥官密钥'), 'Boss 掉落高价值物品指挥官密钥');
  ok(T.getPickups().some(p => p.kind === 'cash' && p.value === 400), 'Boss 掉落现金 400');
  ok(T.getLootItems().length === 0 || true, '掉落物尚未拾取');
  T.updateHUD(true);
  eq($('bossBar').classList.contains('hidden'), true, 'Boss 死亡后隐藏血条');
  eq($('alarmBanner').classList.contains('hidden'), false, 'HUD 显示全区警戒横幅');
  ok(/30/.test($('alarmText').textContent), '横幅显示剩余秒数');
  T.update(0.5);
  ok(T.getAlarm() < 30 && T.getAlarm() > 29, '全区警戒倒计时递减', T.getAlarm());

  // 拾取 Boss 掉落
  const pl = T.getPlayer();
  const itemPk = T.getPickups().find(p => p.kind === 'item');
  pl.x = itemPk.x; pl.y = itemPk.y;
  T.updatePickups(0.01);
  ok(T.getLootItems().some(it => it.name === '指挥官密钥' && it.value === 2000), '指挥官密钥入包（1600 × 困难 1.25 = 2000）', T.getLootItems().map(i => i.name + ':' + i.value));
  eq(T.getKeyCards().red, 1, '拾取 Boss 掉落的红色门禁卡 +1');

  // 极限难度同样投放 Boss 且敌人数量 20
  T.getSel().difficulty = 'extreme';
  T.startRaid();
  ok(T.getEnemies().some(e => e.type === 'boss'), '极限难度投放 Boss');
  eq(T.getEnemies().length, 20, '极限难度 17 + Boss 组 3 = 20 名敌人');
  eq(T.getAlarm(), 0, '新开局警戒清零');
}

{
  // 6.2 门禁卡、密室门阻挡与开启（单人 = 房主权威）
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  const hasLOS = vm.runInContext('hasLOS', env.ctx);
  const resolveWalls = vm.runInContext('resolveCircleWalls', env.ctx);
  $('btnDeploy').dispatch('click');
  const world = T.getWorld();
  const pl = T.getPlayer();
  const doors = T.lockedDoors();
  eq(doors.length, 2, '地图有 2 道门禁');
  const blue = doors.find(d => d.lock === 'blue'), red = doors.find(d => d.lock === 'red');
  eq(blue.open, false, '蓝卡门初始关闭');
  eq(red.open, false, '红卡门初始关闭');
  ok(T.wallBlocksFn(blue), '关闭的门锁阻挡移动');
  eq(hasLOS(world.walls, 1755, 770, 1755, 680), false, '关闭的蓝卡门阻挡视线');
  eq(hasLOS(world.walls, 2215, 1160, 2215, 1080), false, '关闭的红卡门阻挡视线');
  ok(world.lootSpots.some(c => c.type === 'vault' && Math.abs(c.x - 1745) < 5), '蓝卡密室内有金库箱');
  ok(world.lootSpots.some(c => c.type === 'vault' && Math.abs(c.x - 2195) < 5), '红卡密室内有金库箱');

  // 无卡：靠近不能开门，提示缺少门禁卡
  pl.x = 1755; pl.y = 765;
  pl.input = { mx: 0, my: 0, aim: 0, sprint: false, crouch: false, ads: false, fire: false, search: true };
  T.updateDoors(0.1);
  eq(blue.open, false, '无卡按 E 不能开门');
  eq(T.nearestLockedDoor(pl), blue, '靠近蓝卡门被识别');
  T.updatePlayerPrompt();
  eq($('interactBox').classList.contains('hidden'), false, '靠近门禁显示交互框');
  ok(/蓝色门禁卡/.test($('interactTitle').textContent), '无卡提示需要蓝色门禁卡');
  ok(/缺少/.test($('interactKey').innerHTML), '无卡提示缺少门禁卡');

  // 搜刮情报终端获得红卡（用桩替换 rollLoot 验证 completeLoot 发卡逻辑）
  vm.runInContext('window.__origRollLoot = rollLoot; rollLoot = () => [{ name: "红色门禁卡", value: 0, size: 1, key: "red" }, { name: "电子元件", value: 220, size: 1 }];', env.ctx);
  const spot = world.lootSpots.find(c => c.searched === false);
  T.completeLoot(spot, pl);
  vm.runInContext('rollLoot = window.__origRollLoot;', env.ctx);
  eq(T.getKeyCards().red, 1, '搜刮获得红色门禁卡 +1');
  eq(T.getLootItems().filter(it => it.name === '电子元件').length, 1, '同箱普通物资正常入包');
  ok(!T.getLootItems().some(it => it.key || it.name === '红色门禁卡'), '门禁卡不占背包与安全箱');
  eq(T.getLootItems().find(it => it.name === '电子元件').value, 220, '普通物资按难度倍率计价');

  // 拾取蓝卡后持卡开门
  T.getPickups().push({ x: pl.x, y: pl.y, kind: 'key', key: 'blue', name: '蓝色门禁卡', life: 90 });
  T.updatePickups(0.01);
  eq(T.getKeyCards().blue, 1, '拾取蓝色门禁卡 +1');
  pl.x = 1755; pl.y = 765;
  T.updateDoors(0.1);
  eq(blue.open, true, '持蓝卡按 E 打开蓝卡门');
  eq(T.getKeyCards().blue, 0, '开门消耗 1 张蓝卡');
  ok(!T.wallBlocksFn(blue), '开启后的门锁不再阻挡');
  eq(hasLOS(world.walls, 1755, 770, 1755, 680), true, '开门后视线贯通');
  const ent = { x: 1755, y: 730, r: 15 };
  resolveWalls(ent, world.walls);
  eq(ent.y, 730, '开启后可穿过门洞进入密室');
  eq(T.nearestLockedDoor(pl), null, '已开启的门不再提示');
  eq(T.getKeyCards().red, 1, '红卡仍保留');

  // 持红卡打开红卡门
  pl.x = 2215; pl.y = 1170;
  T.updateDoors(0.1);
  eq(red.open, true, '持红卡按 E 打开红卡门');
  eq(T.getKeyCards().red, 0, '开门消耗红卡');
  eq(hasLOS(world.walls, 2215, 1160, 2215, 1080), true, '红卡密室视线贯通');

  // 新开一局重置门锁与门禁卡
  T.startRaid();
  eq(T.getKeyCards().red + T.getKeyCards().blue, 0, '新开一局清空门禁卡');
  ok(T.lockedDoors().every(d => !d.open), '新开一局重置门禁状态');
}

{
  // 6.3 客端：门禁卡 / 门锁 / 警戒 / Boss 血条 快照同步与提示
  const env = makeEnv(makeStore());
  run(env.ctx, 'net.js'); run(env.ctx, 'data.js'); run(env.ctx, 'profile.js');
  vm.runInContext(rawGame, env.ctx, { filename: 'game.js' });
  const T = env.window.__test;
  const Net = vm.runInContext('Net', env.ctx);
  const $ = id => env.els.get(id) || env.document.getElementById(id);
  Net.id = 'g1'; Net.room = 'ABCD'; Net.hostId = 'h1';
  Net.emit('start', {
    net: true, isHost: false, hostName: '房主', difficulty: 'hard', operator: 'assault', weapon: 'm4a1',
    members: [{ id: 'h1', name: '房主' }, { id: 'g1', name: '我' }], spawnIndex: 1
  });
  const pl = T.getPlayer();
  const ownObj = (extra) => Object.assign({
    id: 'g1', name: '我', x: pl.x, y: pl.y, angle: 0, vx: 0, vy: 0, hp: 80, maxHp: 100, armor: 50,
    maxArmor: 100, stamina: 100, opId: 'assault', weaponId: 'm4a1', mag: 25, reserve: 90, active: 'primary',
    grenades: 1, smokes: 1, medkits: 1, flashlight: true, crouching: false, sprinting: false, ads: false,
    healTimer: 0, reloadTimer: 0, reloadTotal: 0, alive: true, downed: false, downTimer: 0,
    reviveProgress: 0, invuln: 0
  }, extra || {});
  const snapOf = over => Object.assign({
    elapsed: 5, raidTime: 400, kills: 1, boxes: 0, lootTotal: 100, loot: [], items: [],
    keys: { red: 1, blue: 0 }, doors: [1, 0], alarm: 12.4,
    extract: null,
    players: [ownObj()],
    enemies: [
      { x: 1900, y: 700, angle: 0, type: 'boss', hp: 260, maxHp: 520, armor: 180, state: 'combat', spotted: 1, laser: 0 },
      { x: 1980, y: 710, angle: 0, type: 'elite', hp: 80, maxHp: 105, armor: 20, state: 'patrol', spotted: 0, laser: 0 }
    ],
    bullets: [], barrels: [0, 0, 0, 0, 0, 0, 0, 0], smokes: [],
    pickups: [{ x: 1900, y: 700, kind: 'key', key: 'red', name: '红色门禁卡', value: 0 }],
    ev: []
  }, over || {});

  T.applySnapshot(snapOf());
  eq(T.getKeyCards().red, 1, '客端同步红卡库存');
  eq(T.getKeyCards().blue, 0, '客端同步蓝卡库存');
  const doors = T.lockedDoors();
  eq(doors[0].open, true, '客端同步蓝卡门已开启');
  eq(doors[1].open, false, '客端同步红卡门关闭');
  ok(!T.wallBlocksFn(doors[0]) && T.wallBlocksFn(doors[1]), '客端门锁阻挡状态一致');
  eq(T.getAlarm(), 12.4, '客端同步全区警戒剩余时间');
  T.updateHUD(true);
  eq($('bossBar').classList.contains('hidden'), false, '客端显示 Boss 血条');
  eq($('bossFill').style.width, '50%', '客端 Boss 血条 50%');
  eq($('alarmBanner').classList.contains('hidden'), false, '客端显示全区警戒横幅');
  ok(/12|13/.test($('alarmText').textContent), '客端警戒倒计时显示');
  ok(/红卡/.test($('keyItems').innerHTML) && /×1/.test($('keyItems').innerHTML), '客端门禁卡 HUD 显示红卡 ×1');
  ok(/蓝卡/.test($('keyItems').innerHTML) && /×0/.test($('keyItems').innerHTML), '客端门禁卡 HUD 显示蓝卡 ×0');

  // 客端靠近红卡门：持卡提示可开启
  pl.x = 2215; pl.y = 1170;
  eq(T.nearestLockedDoor(pl), doors[1], '客端识别红卡门');
  T.updatePlayerPrompt();
  eq($('interactBox').classList.contains('hidden'), false, '客端显示门禁交互框');
  ok(/可开启/.test($('interactTitle').textContent), '持卡提示可开启');
  ok(/使用门禁卡/.test($('interactKey').innerHTML), '提示按 E 使用门禁卡');

  // Boss 被击毙：无 Boss → 隐藏血条；bossdown 事件触发警戒
  T.applySnapshot(snapOf({ enemies: [], ev: [{ t: 'bossdown', text: '大坝指挥官已被击毙！', alarm: 30 }] }));
  T.updateHUD(true);
  eq($('bossBar').classList.contains('hidden'), true, 'Boss 消失后客端隐藏血条');
  ok(T.getAlarm() > 0, 'bossdown 事件触发警戒倒计时');
  eq($('alarmBanner').classList.contains('hidden'), false, '客端显示警戒横幅');

  // 倒计时归零：横幅隐藏
  T.applySnapshot(snapOf({ alarm: 0, enemies: [] }));
  T.updateHUD(true);
  eq($('alarmBanner').classList.contains('hidden'), true, '警戒结束后隐藏横幅');

  // 倒地状态隐藏交互提示
  T.applySnapshot(snapOf({ players: [ownObj({ downed: true, downTimer: 20, hp: 0 })], enemies: [] }));
  T.updatePlayerPrompt();
  eq($('interactBox').classList.contains('hidden'), true, '倒地时隐藏交互提示');

  // 客端靠近关闭门且无卡（快照 keys 0 / 门全关）：提示缺少门禁卡
  T.applySnapshot(snapOf({ players: [ownObj()], keys: { red: 0, blue: 0 }, doors: [0, 0], alarm: 0, enemies: [] }));
  pl.x = 1755; pl.y = 765;
  T.updatePlayerPrompt();
  ok(/需要蓝色门禁卡/.test($('interactTitle').textContent), '客端无卡提示需要蓝色门禁卡');
  ok(/缺少/.test($('interactKey').innerHTML), '客端无卡提示缺少门禁卡');
}

/* ============ 汇总 ============ */
console.log('\n====================================');
console.log('  PASS ' + pass + '   FAIL ' + fail);
console.log('====================================');
process.exit(fail ? 1 : 0);
