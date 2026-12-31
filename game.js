/* ============================================================
   战斗 — 核心玩法引擎
   ============================================================ */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const canvas = $('gameCanvas');
const ctx = canvas.getContext('2d');
const minimap = $('minimap');
const mctx = minimap.getContext('2d');
const tacCanvas = $('tacCanvas');
const tctx = tacCanvas.getContext('2d');

const UI = {
  hud: $('hud'), lobby: $('screenLobby'), pause: $('screenPause'), result: $('screenResult'),
  timer: $('timerValue'), difficultyTag: $('difficultyTag'), areaName: $('areaName'),
  exA: $('exAState'), exB: $('exBState'),
  toastStack: $('toastStack'), interactBox: $('interactBox'), interactTitle: $('interactTitle'),
  interactFill: $('interactFill'), extractBox: $('extractBox'), extractFill: $('extractFill'),
  extractHint: $('extractHint'), enemyCount: $('enemyCount'),
  lootValue: $('lootValue'), killCount: $('killCount'), itemCount: $('itemCount'),
  opAvatar: $('opAvatar'), opName: $('opName'), opStatus: $('opStatus'),
  hpFill: $('hpFill'), hpNum: $('hpNum'), armFill: $('armFill'), armNum: $('armNum'),
  staFill: $('staFill'), staNum: $('staNum'),
  grenadeNum: $('grenadeNum'), smokeNum: $('smokeNum'), medNum: $('medNum'), flashState: $('flashState'),
  slotG: $('slotG'), slotQ: $('slotQ'), slotH: $('slotH'), slotF: $('slotF'),
  weaponName: $('weaponName'), weaponMode: $('weaponMode'),
  ammoMag: $('ammoMag'), ammoReserve: $('ammoReserve'),
  reloadTrack: $('reloadTrack'), reloadFill: $('reloadFill'),
  tacticalMap: $('tacticalMap'), damageFlash: $('damageFlash'),
  statExtracts: $('statExtracts'), statEarnings: $('statEarnings'), statKills: $('statKills'),
  fundsValue: $('fundsValue'),
  secureCard: $('secureCard'), secureSlots: $('secureSlots'), secureItems: $('secureItems'), secureHint: $('secureHint'),
  interactKey: $('interactKey'),
  bossBar: $('bossBar'), bossName: $('bossName'), bossFill: $('bossFill'),
  alarmBanner: $('alarmBanner'), alarmText: $('alarmText'),
  keyCard: $('keyCard'), keyItems: $('keyItems'),
  downedOverlay: $('downedOverlay'), downedTimer: $('downedTimer'), downedFill: $('downedFill'), downedHint: $('downedHint')
};

let state = 'lobby';
let sel = { operator: 'assault', weapon: 'm4a1', difficulty: 'normal' };

let world, player, enemies, bullets, particles, decals, smokes, projectiles, pickups;
let bgCanvas, lobbyWorld;
let elapsed = 0, raidTime = CONFIG.raidDuration, kills = 0, boxesSearched = 0;
let lootValue = 0, lootItems = [], extractProgress = 0, extractZone = null;
let cam = { x: 0, y: 0, shake: 0 };
let keys = {}, mouse = { x: 0, y: 0, worldX: 0, worldY: 0, down: false, right: false };
let viewW = window.innerWidth, viewH = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
let lastTs = 0, hudAccum = 0, heartbeatAccum = 0, hitMarker = 0, tacOpen = false;

// 联机状态：solo | host | guest
let netMode = 'solo';
let teammates = [];        // host: 模拟中的队友玩家对象；guest: 快照中的队友数据
let netEvents = [];        // host 待广播的事件
let inputQueue = [];       // guest 待发送的离散动作
let netAccum = 0, snapAccum = 0;
let lastNetConfig = null;

// 战术标记（Ping）：中键或 M 打点，自动识别 敌人 / 物资 / 注意
let pings = [];            // { pid, x, y, kind, by, name, life, maxLife }
let pingSeq = 1;
const PING_TTL = 3, PING_CD = 1;
const PING_STYLE = {
  enemy: { color: '#ff5a4a', label: '敌人' },
  loot: { color: '#e6b35a', label: '物资' },
  care: { color: '#6fd3e0', label: '注意' }
};
const PING_KINDS = ['enemy', 'loot', 'care'];

// 门禁卡与 Boss 警戒（M5）
let keyCards = { red: 0, blue: 0 };
let alarm = 0;

/* ============================================================
   大厅配装
   ============================================================ */
function renderLobbyCards() {
  // 当前主武器若未解锁（例如清空了档案或被房主配装覆盖），回退到默认武器
  if (!WEAPONS[sel.weapon] || !Profile.isUnlocked(sel.weapon)) sel.weapon = 'm4a1';

  const opGrid = $('operatorGrid');
  opGrid.innerHTML = OPERATORS.map(o => `
    <button class="sel-card ${sel.operator === o.id ? 'selected' : ''}" data-type="op" data-id="${o.id}">
      <div class="sc-tag">${o.tag}</div>
      <div class="sc-name">${o.name} · ${o.role}</div>
      <div class="sc-desc">${o.desc}</div>
      <div class="sc-stats">
        <div class="stat-mini">生命 <i class="bar"><i style="width:${o.hp}%"></i></i></div>
        <div class="stat-mini">护甲 <i class="bar"><i style="width:${o.armor / 1.5}%"></i></i></div>
        <div class="stat-mini">机动 <i class="bar"><i style="width:${Math.round(o.speedMul * 80)}%"></i></i></div>
      </div>
    </button>`).join('');

  const wGrid = $('weaponGrid');
  wGrid.innerHTML = Object.values(WEAPONS).map(w => {
    const locked = !Profile.isUnlocked(w.id);
    return `
    <button class="sel-card ${sel.weapon === w.id ? 'selected' : ''} ${locked ? 'locked' : ''}" data-type="weapon" data-id="${w.id}">
      <div class="sc-tag">${w.tag}</div>
      <div class="sc-name">${w.name}</div>
      <div class="sc-desc">伤害 ${w.dmg} · 弹匣 ${w.mag} · 射速 ${w.rpm} RPM</div>
      <div class="sc-stats">
        <div class="stat-mini">伤害 <i class="bar"><i style="width:${w.stats[0]}%"></i></i></div>
        <div class="stat-mini">射速 <i class="bar"><i style="width:${w.stats[1]}%"></i></i></div>
        <div class="stat-mini">操控 <i class="bar"><i style="width:${w.stats[2]}%"></i></i></div>
      </div>${locked ? '<div class="sc-lock">未解锁 · 前往仓库解锁</div>' : ''}
    </button>`;
  }).join('');

  const dGrid = $('difficultyGrid');
  dGrid.innerHTML = DIFFICULTIES.map(d => `
    <button class="sel-card ${sel.difficulty === d.id ? 'selected' : ''}" data-type="diff" data-id="${d.id}">
      <div class="sc-tag">${d.tag}</div>
      <div class="sc-name">${d.name}</div>
      <div class="sc-desc">${d.desc}</div>
    </button>`).join('');

  document.querySelectorAll('.sel-card').forEach(el => {
    el.addEventListener('click', () => {
      SFX.init(); SFX.ui();
      const t = el.dataset.type, id = el.dataset.id;
      if (t === 'op') sel.operator = id;
      else if (t === 'weapon') {
        if (!Profile.isUnlocked(id)) {
          toast('「' + (WEAPONS[id] ? WEAPONS[id].short : id) + '」尚未解锁，请前往仓库解锁', 'warn');
          return;
        }
        sel.weapon = id;
      }
      else sel.difficulty = id;
      window.__loadout = sel;
      if (Net.inRoom()) Net.sendLoadout();
      renderLobbyCards();
    });
  });

  window.__loadout = sel;
  const pf = Profile.snapshot();
  UI.statExtracts.textContent = pf.extracts;
  UI.statEarnings.textContent = '¥' + fmtNum(pf.totalEarned);
  UI.statKills.textContent = pf.kills;
  UI.fundsValue.textContent = fmtNum(pf.funds);
}

function renderBriefMap() {
  const box = $('briefMap');
  box.innerHTML = '';
  const c = document.createElement('canvas');
  c.width = 600; c.height = 300;
  box.appendChild(c);
  const g = c.getContext('2d');
  const sx = 600 / WORLD.w, sy = 300 / WORLD.h;
  g.fillStyle = '#101817'; g.fillRect(0, 0, 600, 300);
  lobbyWorld.zones.forEach(z => {
    g.fillStyle = '#1e2a29'; g.fillRect(z.x * sx, z.y * sy, z.w * sx, z.h * sy);
    g.strokeStyle = '#314442'; g.strokeRect(z.x * sx, z.y * sy, z.w * sx, z.h * sy);
  });
  lobbyWorld.walls.forEach(w => {
    g.fillStyle = w.type === 'container' ? (w.color || '#6d7c5f') : (w.type === 'vehicle' ? '#4e5c60' : '#3b4849');
    g.fillRect(w.x * sx, w.y * sy, Math.max(1, w.w * sx), Math.max(1, w.h * sy));
  });
  // 撤离点
  [CONFIG.extractA, CONFIG.extractB].forEach(z => {
    g.strokeStyle = '#4dd29a'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(z.x * sx, z.y * sy, z.r * sx, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#4dd29a'; g.font = 'bold 9px sans-serif';
    g.fillText(z.name, z.x * sx - 24, z.y * sy + 3);
  });
  // 出生点
  g.fillStyle = '#e6b35a';
  g.beginPath(); g.arc(lobbyWorld.spawn.x * sx, lobbyWorld.spawn.y * sy, 4, 0, Math.PI * 2); g.fill();
  g.font = '10px sans-serif'; g.fillText('出生点', lobbyWorld.spawn.x * sx + 7, lobbyWorld.spawn.y * sy + 3);
}

/* ============================================================
   初始化战局
   ============================================================ */
function makeWeapon(def) {
  return Object.assign({}, def, { capacity: def.mag, mag: def.mag, reserve: def.reserve });
}

function createPlayer(opId = sel.operator, weaponId = sel.weapon, x = world.spawn.x, y = world.spawn.y, id = 'HOST', name = '') {
  const op = OPERATORS.find(o => o.id === opId) || OPERATORS[0];
  return {
    id, name: name || (id === 'HOST' ? (Net.myName() || '房主') : '干员'),
    x, y, r: CONFIG.playerRadius, vx: 0, vy: 0,
    angle: -Math.PI / 2, op,
    hp: op.hp, maxHp: op.hp, armor: op.armor, maxArmor: op.armor,
    stamina: CONFIG.staminaMax,
    primary: makeWeapon(WEAPONS[weaponId] || WEAPONS.m4a1),
    secondary: makeWeapon(PISTOL),
    active: 'primary', alive: true,
    fireCd: 0, reloadTimer: 0, reloadTotal: 0, recoil: 0,
    healTimer: 0, healTotal: 2.2,
    grenades: op.grenades, smokes: op.smokes, medkits: op.medkits,
    flashlight: true, crouching: false, sprinting: false, ads: false,
    moving: false, noise: 0, damageFlash: 0, stepAccum: 0, pingCd: 0,
    downed: false, downTimer: 0, reviveProgress: 0, invuln: 0,
    input: { mx: 0, my: 0, aim: -Math.PI / 2, sprint: false, crouch: false, ads: false, fire: false, search: false }
  };
}

function currentWeaponOf(p) { return p.active === 'primary' ? p.primary : p.secondary; }
function currentWeapon() { return currentWeaponOf(player); }
// 可战斗成员：存活且未倒地（敌人索敌、搜刮、撤离均只看这些成员）
function isActive(p) { return !!(p && p.alive && !p.downed); }
function allPlayers() {
  if (netMode === 'host') return [player, ...teammates].filter(isActive);
  if (netMode === 'guest') return [player, ...teammates].filter(isActive);
  return isActive(player) ? [player] : [];
}
// 小队全员（含倒地）：用于判定团灭与救援目标
function allMembers() {
  if (netMode === 'host' || netMode === 'guest') return [player, ...teammates].filter(t => t && t.alive);
  return player && player.alive ? [player] : [];
}
function nearestPlayer(x, y) {
  let best = null, bd = Infinity;
  for (const p of allPlayers()) {
    if (!isActive(p)) continue;
    const d = dist(x, y, p.x, p.y);
    if (d < bd) { bd = d; best = p; }
  }
  return best || player;
}

function spawnEnemies() {
  const diff = DIFFICULTIES.find(d => d.id === sel.difficulty);
  const spawns = world.enemySpawns.slice().sort(() => Math.random() - 0.5).slice(0, diff.enemies);
  const list = spawns.map(([x, y], idx) => {
    let type = 'scav';
    if (idx === 7 || idx === 8 || idx === 15) type = 'sniper';
    else if (Math.random() < diff.eliteChance) type = 'elite';
    const def = ENEMY_TYPES[type];
    const wps = [];
    for (let i = 0; i < 3; i++) {
      for (let tries = 0; tries < 12; tries++) {
        const wx = clamp(x + rand(-170, 170), 70, WORLD.w - 70);
        const wy = clamp(y + rand(-170, 170), 70, WORLD.h - 70);
        const test = { x: wx, y: wy, r: def.radius };
        resolveCircleWalls(test, world.walls);
        if (dist(wx, wy, x, y) > 25 && !circleRectCollide(wx, wy, def.radius + 2, { x: 0, y: 0, w: 0, h: 0 })) {
          wps.push({ x: test.x, y: test.y });
          break;
        }
      }
    }
    if (!wps.length) wps.push({ x, y });
    return {
      x, y, r: def.radius, type, def,
      hp: def.hp, armor: def.armor,
      angle: rand(0, Math.PI * 2), aim: 0,
      state: 'patrol', waypoints: wps, wpIndex: 0,
      target: null, lastSeen: null, searchTimer: 0, alert: 0, spotted: 0,
      fireCd: rand(0.3, 1.1), strafeDir: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: rand(0.8, 2.0), laser: 0, dead: false, hitFlash: 0
    };
  });
  // 大坝指挥官（Boss）：困难及以上投放，配 2 名精锐护卫
  if (sel.difficulty === 'hard' || sel.difficulty === 'extreme') {
    const bx = world.bossSpawn.x, by = world.bossSpawn.y;
    const bdef = ENEMY_TYPES.boss;
    const bwps = [{ x: bx - 130, y: by }, { x: bx + 110, y: by - 80 }, { x: bx + 10, y: by + 120 }].map(pt => {
      const t = { x: clamp(pt.x, 80, WORLD.w - 80), y: clamp(pt.y, 80, WORLD.h - 80), r: bdef.radius };
      resolveCircleWalls(t, world.walls);
      return { x: t.x, y: t.y };
    });
    list.push({
      x: bx, y: by, r: bdef.radius, type: 'boss', def: bdef,
      hp: bdef.hp, armor: bdef.armor, angle: Math.PI / 2, aim: 0,
      state: 'patrol', waypoints: bwps, wpIndex: 0,
      target: null, lastSeen: null, searchTimer: 0, alert: 0, spotted: 0,
      fireCd: rand(0.4, 1.0), strafeDir: 1, strafeTimer: 1.4, laser: 0, dead: false, hitFlash: 0
    });
    const gdef = ENEMY_TYPES.elite;
    for (let i = 0; i < 2; i++) {
      const t = {
        x: clamp(bx + (i ? 72 : -72), 80, WORLD.w - 80),
        y: clamp(by + (i ? 46 : 58), 80, WORLD.h - 80),
        r: gdef.radius
      };
      resolveCircleWalls(t, world.walls);
      list.push({
        x: t.x, y: t.y, r: gdef.radius, type: 'elite', def: gdef,
        hp: gdef.hp, armor: gdef.armor, angle: rand(0, Math.PI * 2), aim: 0,
        state: 'patrol', waypoints: [{ x: t.x, y: t.y }], wpIndex: 0,
        target: null, lastSeen: null, searchTimer: 0, alert: 0, spotted: 0,
        fireCd: rand(0.4, 1.1), strafeDir: i ? 1 : -1, strafeTimer: rand(0.9, 1.8), laser: 0, dead: false, hitFlash: 0
      });
    }
  }
  return list;
}

function startRaid(config = null) {
  SFX.init(); SFX.ui();
  const isNet = !!(config && config.net);
  netMode = isNet ? (config.isHost ? 'host' : 'guest') : 'solo';
  teammates = [];
  netEvents = [];
  inputQueue = [];
  netAccum = 0; snapAccum = 0;
  lastNetConfig = config;

  if (isNet) {
    sel.difficulty = config.difficulty || 'normal';
    if (netMode === 'guest') { sel.operator = config.operator; sel.weapon = config.weapon; }
  }
  // 未解锁的武器不能带入战局（联机 guest 由房主配装，不做限制）
  if (netMode !== 'guest' && !Profile.isUnlocked(sel.weapon)) sel.weapon = 'm4a1';

  world = buildWorld();
  prerenderMap();
  const spawnOffsets = [[0, 0], [42, 24], [-42, 24], [0, -42]];
  player = createPlayer(
    sel.operator, sel.weapon,
    world.spawn.x + (config && config.spawnIndex ? spawnOffsets[config.spawnIndex % 4][0] : 0),
    world.spawn.y + (config && config.spawnIndex ? spawnOffsets[config.spawnIndex % 4][1] : 0)
  );
  if (netMode === 'guest') player.name = Net.myName();

  enemies = spawnEnemies();
  bullets = []; particles = []; decals = []; smokes = []; projectiles = []; pickups = [];
  elapsed = 0; raidTime = CONFIG.raidDuration;
  kills = 0; boxesSearched = 0; lootValue = 0; lootItems = [];
  extractProgress = 0; extractZone = null; hitMarker = 0;
  pings = []; player.pingCd = 0;
  keyCards = { red: 0, blue: 0 };
  alarm = 0;

  if (netMode === 'host') {
    const members = config.members || [];
    members.forEach((m, i) => {
      if (m.id === Net.id) return;
      const off = spawnOffsets[(i + 1) % 4];
      const gp = createPlayer(m.op || 'assault', m.weapon || 'm4a1', world.spawn.x + off[0], world.spawn.y + off[1], m.id, m.name);
      teammates.push(gp);
    });
    toast('联机行动开始：全队 ' + (teammates.length + 1) + ' 人，共享物资与撤离', 'loot');
  } else if (netMode === 'guest') {
    toast('已进入 ' + (config.hostName || '房主') + ' 的小队，等待房主同步战况', 'loot');
  } else {
    toast('行动开始：搜刮物资并前往撤离点', '');
  }

  cam.x = clamp(player.x - viewW / 2, 0, Math.max(0, WORLD.w - viewW));
  cam.y = clamp(player.y - viewH / 2, 0, Math.max(0, WORLD.h - viewH));
  cam.shake = 0;
  keys = {}; mouse.down = false; mouse.right = false; tacOpen = false;
  UI.tacticalMap.classList.add('hidden');
  UI.lobby.classList.add('hidden');
  UI.pause.classList.add('hidden');
  UI.result.classList.add('hidden');
  UI.hud.classList.remove('hidden');
  UI.toastStack.innerHTML = '';
  UI.difficultyTag.textContent = DIFFICULTIES.find(d => d.id === sel.difficulty).name;
  UI.opAvatar.textContent = player.op.char;
  UI.opName.textContent = player.op.name + ' · ' + player.op.role + (netMode !== 'solo' ? ' · 联机' : '');
  state = 'playing';
  updateHUD(true);
}

function endRaid(success, reason) {
  if (state !== 'playing') return;
  if (netMode === 'host') {
    Net.endRaid({ success, reason, loot: Math.round(lootValue), kills, elapsed, boxes: boxesSearched, items: lootItems });
  }
  if (netMode === 'guest') return; // 由房主统一结算
  showResult(success, reason, { loot: Math.round(lootValue), kills, elapsed, boxes: boxesSearched, items: lootItems });
}

function showResult(success, reason, data) {
  state = 'result';
  mouse.down = false; mouse.right = false;
  keys = {};
  UI.hud.classList.add('hidden');
  UI.tacticalMap.classList.add('hidden');
  UI.result.classList.remove('hidden');
  const dialog = UI.result.querySelector('.dialog');
  dialog.classList.toggle('success', success);
  dialog.classList.toggle('fail', !success);
  $('resultTag').textContent = success ? 'MISSION COMPLETE · EXTRACTED' : 'MISSION FAILED · KIA';
  $('resultTitle').textContent = success ? '撤离成功' : '行动失败';
  $('resultDesc').textContent = reason;
  const items = Array.isArray(data.items) ? data.items : [];
  const totalLoot = Math.round(data.loot || 0);
  const secItems = items.filter(it => it && it.secured);
  const bagItems = items.filter(it => it && !it.secured);
  const securedValue = secItems.reduce((s, it) => s + (Number(it.value) || 0), 0);
  $('resLoot').textContent = '¥' + totalLoot;
  $('resKills').textContent = data.kills || 0;
  $('resTime').textContent = fmtTime(data.elapsed || 0);
  $('resBoxes').textContent = data.boxes || 0;

  // 入账到本地档案：联机时每个客户端各自记录本机档案
  const rec = Profile.recordResult({
    success, loot: totalLoot, items, kills: data.kills || 0, elapsed: data.elapsed || 0,
    boxes: data.boxes || 0, difficulty: sel.difficulty
  });
  $('resEarned').textContent = (rec.earned > 0 ? '+¥' : '¥') + fmtNum(rec.earned);
  $('resEarned').classList.toggle('pos', rec.earned > 0);
  $('resFunds').textContent = '¥' + fmtNum(rec.funds);

  if (success) SFX.extract();
  else SFX.hurt();

  const list = $('resLootList');
  if (!items.length) {
    list.innerHTML = `<div class="empty-note">${success ? '未搜刮到物资' : '未搜刮到物资 · 安全箱为空'}</div>`;
  } else if (success) {
    list.innerHTML =
      `<div class="rl-head">携带撤离物资 · ${items.length} 件 · ¥${fmtNum(totalLoot)}</div>` +
      items.map(it => `<div class="rl-row"><span>${it.name}${it.secured ? '<i class="rl-safe">安全箱</i>' : ''}</span><b>¥${fmtNum(it.value)}</b></div>`).join('');
  } else {
    let html = '';
    if (secItems.length) {
      html += `<div class="rl-head safe">安全箱保留 · ¥${fmtNum(securedValue)}</div>` +
        secItems.map(it => `<div class="rl-row kept"><span>${it.name}<i class="rl-safe">安全箱</i></span><b>+¥${fmtNum(it.value)}</b></div>`).join('');
    }
    if (bagItems.length) {
      html += `<div class="rl-head lost">背包物资丢失 · ¥${fmtNum(Math.max(0, totalLoot - securedValue))}</div>` +
        bagItems.map(it => `<div class="rl-row lost"><span>${it.name}</span><b>-¥${fmtNum(it.value)}</b></div>`).join('');
    }
    if (secItems.length) html += '<div class="rl-note">行动失败仅保留安全箱内物资，其余已丢失。</div>';
    list.innerHTML = html || '<div class="empty-note">未搜刮到物资</div>';
  }
  renderLobbyCards();
}

/* ============================================================
   提示与 HUD
   ============================================================ */
function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  UI.toastStack.appendChild(el);
  while (UI.toastStack.children.length > 4) UI.toastStack.removeChild(UI.toastStack.firstChild);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 2700);
}
function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function updateHUD(force = false) {
  if (state !== 'playing' && !force) return;
  UI.timer.textContent = fmtTime(raidTime);
  UI.timer.parentElement.classList.toggle('urgent', raidTime < 60);

  const inZone = world.zones.find(z => player.x >= z.x && player.x <= z.x + z.w && player.y >= z.y && player.y <= z.y + z.h);
  UI.areaName.textContent = inZone ? inZone.label : '外围通道';

  UI.exA.textContent = '开放';
  UI.exA.classList.remove('closed');
  const openB = elapsed >= CONFIG.extractB.openAt;
  UI.exB.textContent = openB ? '开放' : fmtTime(CONFIG.extractB.openAt - elapsed);
  UI.exB.classList.toggle('closed', !openB);

  UI.hpFill.style.width = (player.hp / player.maxHp * 100) + '%';
  UI.hpNum.textContent = Math.ceil(player.hp);
  UI.armFill.style.width = (player.armor / player.maxArmor * 100) + '%';
  UI.armNum.textContent = Math.ceil(player.armor);
  UI.staFill.style.width = (player.stamina / CONFIG.staminaMax * 100) + '%';
  UI.staNum.textContent = Math.ceil(player.stamina);

  const w = currentWeapon();
  UI.weaponName.textContent = w.name;
  UI.weaponMode.textContent = w.tag + ' · ' + (player.active === 'primary' ? '1 主武器' : '2 副武器') + (player.crouching ? ' · 蹲伏' : '') + (player.ads ? ' · 精准瞄准' : '');
  UI.ammoMag.textContent = w.mag;
  UI.ammoReserve.textContent = w.reserve;
  UI.ammoMag.style.color = w.mag <= Math.ceil(w.mag * 0.25) ? 'var(--red)' : 'var(--text)';
  const reloading = player.reloadTimer > 0;
  UI.reloadTrack.classList.toggle('show', reloading);
  if (reloading) UI.reloadFill.style.width = (100 - player.reloadTimer / player.reloadTotal * 100) + '%';

  UI.grenadeNum.textContent = player.grenades;
  UI.smokeNum.textContent = player.smokes;
  UI.medNum.textContent = player.medkits;
  UI.flashState.textContent = player.flashlight ? '开' : '关';
  UI.slotG.classList.toggle('empty', player.grenades <= 0);
  UI.slotQ.classList.toggle('empty', player.smokes <= 0);
  UI.slotH.classList.toggle('empty', player.medkits <= 0);
  UI.slotF.classList.toggle('active', player.flashlight);

  UI.lootValue.textContent = Math.round(lootValue);
  UI.killCount.textContent = '击杀 ' + kills;
  UI.itemCount.textContent = '物品 ' + lootItems.length;
  updateSecureHUD();
  UI.enemyCount.textContent = enemies.filter(e => !e.dead && (e.spotted > 0 || dist(player.x, player.y, e.x, e.y) < player.op.scanRange)).length + ' 敌情';

  let status = '状态正常';
  if (player.downed) status = '倒地 · 等待救援 ' + Math.ceil(player.downTimer || 0) + 's';
  else if (netMode !== 'solo' && !player.alive) status = '已阵亡 · 观战队友';
  else if (extractZone) status = '正在撤离 ' + Math.floor(extractProgress * 100) + '%';
  else if (player.healTimer > 0) status = '使用医疗包中…';
  else if (player.hp < 35) status = '危险 · 生命值偏低';
  else if (player.armor <= 0) status = '护甲已损毁';
  else if (alarm > 0) status = '全区警戒中';
  else if (enemies.some(e => !e.dead && e.state === 'combat')) status = '交战中';
  UI.opStatus.textContent = status + (netMode !== 'solo' ? ' · 小队 ' + allPlayers().length + '/' + (teammates.length + 1) : '');

  updateBossHUD();
  updateAlarmHUD();
  updateKeyHUD();
  updateDownedHUD();
  drawMinimap();
  if (tacOpen) drawTacticalMap();
}

// Boss 血条（房主与客端都从当前 enemies 中读取）
function updateBossHUD() {
  if (!UI.bossBar) return;
  const boss = enemies.find(e => !e.dead && e.type === 'boss');
  UI.bossBar.classList.toggle('hidden', !boss);
  if (!boss) return;
  const maxHp = boss.def ? boss.def.hp : (boss.maxHp || 1);
  UI.bossName.textContent = '大坝指挥官 · ' + Math.ceil(Math.max(0, boss.hp)) + ' / ' + maxHp;
  UI.bossFill.style.width = clamp(boss.hp / maxHp, 0, 1) * 100 + '%';
}

// 全区警戒倒计时横幅
function updateAlarmHUD() {
  if (!UI.alarmBanner) return;
  const on = alarm > 0 && state === 'playing';
  UI.alarmBanner.classList.toggle('hidden', !on);
  if (on) UI.alarmText.textContent = '全区警戒 · 敌人视距/移速提升 · 剩余 ' + Math.ceil(alarm) + 's';
}

// 门禁卡库存
function updateKeyHUD() {
  if (!UI.keyItems) return;
  const r = keyCards.red || 0, b = keyCards.blue || 0;
  UI.keyItems.innerHTML =
    '<span class="key-chip red' + (r > 0 ? '' : ' none') + '">红卡 <i>×' + r + '</i></span>' +
    '<span class="key-chip blue' + (b > 0 ? '' : ' none') + '">蓝卡 <i>×' + b + '</i></span>';
}

// 倒地遮罩与倒计时
function updateDownedHUD() {
  if (!UI.downedOverlay) return;
  const down = !!player.downed && state === 'playing';
  UI.downedOverlay.classList.toggle('hidden', !down);
  if (!down) return;
  UI.downedTimer.textContent = Math.ceil(player.downTimer || 0);
  const rp = clamp(player.reviveProgress || 0, 0, 1);
  UI.downedFill.style.width = rp * 100 + '%';
  UI.downedHint.textContent = rp > 0
    ? '队友正在扶起… ' + Math.round(rp * 100) + '%'
    : '等待队友靠近并按住 E 扶起 · 倒计时结束将阵亡';
}

function updateSecureHUD() {
  const cap = CONFIG.secureSlots;
  const used = secureUsed();
  const list = secureList();
  UI.secureSlots.textContent = used + '/' + cap;
  UI.secureItems.innerHTML = list.length
    ? list.map(it => `<span class="secure-chip">${it.name}<i>¥${it.value}</i></span>`).join('')
    : '<span class="secure-empty">空</span>';
  const plan = planSecure();
  UI.secureCard.classList.toggle('full', used >= cap);
  const hint = UI.secureHint;
  hint.classList.remove('can');
  if (used >= cap) {
    hint.textContent = '安全箱已满 · 撤离失败仍可带回';
  } else if (plan.items.length) {
    hint.textContent = '按 V 存入：' + plan.items.map(it => it.name).join(' + ') + '（¥' + plan.total + '）';
    hint.classList.add('can');
  } else {
    hint.textContent = '搜刮后可存入物资';
  }
}

/* ============================================================
   音效 / 噪音 / 粒子
   ============================================================ */
function emitNoise(x, y, radius, noiseMul = player.op.noiseMul) {
  if (netMode === 'guest') return;
  for (const e of enemies) {
    if (e.dead) continue;
    const d = dist(x, y, e.x, e.y);
    if (d < radius * noiseMul || (radius > 600 && d < radius)) {
      if (e.state !== 'combat') {
        e.state = 'suspicious';
        e.target = { x, y };
        e.alert = Math.max(e.alert, 0.55);
      }
    }
  }
}

function addParticle(x, y, vx, vy, life, size, color, kind = 'dot') {
  if (particles.length > 460) particles.shift();
  particles.push({ x, y, vx, vy, life, maxLife: life, size, color, kind });
}

function addDecal(x, y, r, color) {
  if (decals.length > 160) decals.shift();
  decals.push({ x, y, r, color });
}

function spawnImpact(x, y, color = '#ffcf8a') {
  for (let i = 0; i < 6; i++) {
    const a = rand(0, Math.PI * 2), s = rand(30, 130);
    addParticle(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.15, 0.35), rand(1.5, 3), color);
  }
}

function explode(x, y, radius, dmg, owner = 'player') {
  SFX.explosion();
  cam.shake = Math.max(cam.shake, 15);
  addDecal(x, y, radius * 0.55, 'rgba(12,10,8,0.62)');
  for (let i = 0; i < 42; i++) {
    const a = rand(0, Math.PI * 2), s = rand(40, 300);
    addParticle(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.25, 0.75), rand(2, 7),
      Math.random() < 0.55 ? '#ff9c43' : '#55504a', Math.random() < 0.4 ? 'smoke' : 'dot');
  }
  if (netMode === 'host') netEvents.push({ t: 'explode', x, y, r: radius });
  for (const e of enemies) {
    if (e.dead) continue;
    const d = dist(x, y, e.x, e.y);
    if (d < radius) damageEnemy(e, dmg * (1 - d / radius * 0.7), true);
  }
  for (const tp of allPlayers()) {
    const dp = dist(x, y, tp.x, tp.y);
    if (dp < radius) damagePlayer(dmg * 0.65 * (1 - dp / radius * 0.7), tp);
  }
  for (const b of world.barrels) {
    if (b.dead) continue;
    if (dist(x, y, b.x, b.y) < radius * 0.8 && dist(x, y, b.x, b.y) > 5) {
      b.dead = true;
      setTimeout(() => { if (state === 'playing' && netMode !== 'guest') explode(b.x, b.y, 125, 95, owner); }, 110);
    }
  }
  emitNoise(x, y, 1150);
}

/* ============================================================
   射击与伤害
   ============================================================ */
function firePlayer(p = player, isLocal = true) {
  if (p.downed) return;
  const w = currentWeaponOf(p);
  if (p.reloadTimer > 0 || p.fireCd > 0) return;
  if (w.mag <= 0) { if (isLocal) { SFX.dry(); startReload(p); } return; }
  const spread = (p.ads ? w.adsSpread : w.spread) + p.recoil + (p.crouching ? -0.008 : 0);
  for (let i = 0; i < w.pellets; i++) {
    const a = p.angle + rand(-spread, spread);
    const mx = p.x + Math.cos(p.angle) * 22;
    const my = p.y + Math.sin(p.angle) * 22;
    bullets.push({
      x: mx, y: my, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
      life: w.range / w.speed, maxLife: w.range / w.speed,
      dmg: w.dmg, owner: 'player', ownerId: p.id, color: w.color, width: w.id === 'awm' ? 3 : 2
    });
  }
  w.mag--;
  p.fireCd = 60 / w.rpm;
  p.recoil = Math.min(0.13, p.recoil + w.recoil * (p.ads ? 0.7 : 1));
  if (isLocal) {
    cam.shake = Math.max(cam.shake, w.id === 'awm' ? 8 : 2.2);
    for (let i = 0; i < 4; i++) {
      const a = p.angle + rand(-0.4, 0.4);
      addParticle(p.x + Math.cos(p.angle) * 22, p.y + Math.sin(p.angle) * 22,
        Math.cos(a) * rand(60, 180), Math.sin(a) * rand(60, 180), 0.09, rand(2, 4), '#ffd98a');
    }
    SFX.shot(w.id);
  } else if (netMode === 'host' && dist(p.x, p.y, player.x, player.y) < 700) {
    SFX.shot(w.id, 0.45);
  }
  if (netMode === 'host') netEvents.push({ t: 'shot', x: p.x + Math.cos(p.angle) * 22, y: p.y + Math.sin(p.angle) * 22, angle: p.angle, w: w.id });
  emitNoise(p.x, p.y, 760, p.op.noiseMul);
}

function fireEnemy(e, target = nearestPlayer(e.x, e.y)) {
  const p = target;
  const lead = (e.type === 'elite' || e.type === 'boss') ? 0.12 : 0;
  const tx = p.x + (p.vx || 0) * lead, ty = p.y + (p.vy || 0) * lead;
  const base = Math.atan2(ty - e.y, tx - e.x);
  const a = base + rand(-e.def.spread, e.def.spread);
  const spd = e.type === 'sniper' ? 1550 : 920;
  bullets.push({
    x: e.x + Math.cos(base) * 18, y: e.y + Math.sin(base) * 18,
    vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
    life: e.def.range / spd, maxLife: e.def.range / spd,
    dmg: e.def.dmg * DIFFICULTIES.find(d => d.id === sel.difficulty).dmgMul,
    owner: 'enemy', color: '#ff7365', width: e.type === 'sniper' ? 3 : 1.8
  });
  e.fireCd = e.def.fireRate * rand(0.85, 1.25);
  e.laser = 0;
  if (netMode !== 'guest') {
    const vol = clamp(1 - dist(e.x, e.y, player.x, player.y) / 900, 0.12, 0.7);
    SFX.enemyShot(vol);
    if (netMode === 'host') netEvents.push({ t: 'enemyshot', x: e.x, y: e.y, angle: base });
    emitNoise(e.x, e.y, 520);
  }
}

function damageEnemy(e, dmg, ignoreArmor = false, attacker = player) {
  if (e.dead) return;
  let actual = dmg;
  if (e.armor > 0 && !ignoreArmor) {
    const absorbed = actual * 0.45;
    e.armor = Math.max(0, e.armor - absorbed * 1.2);
    actual -= absorbed * 0.55;
  }
  e.hp -= actual;
  e.hitFlash = 0.12;
  e.state = 'combat';
  e.alert = 1;
  e.lastSeen = { x: attacker.x, y: attacker.y };
  e.spotted = 2.2;
  addDecal(e.x + rand(-6, 6), e.y + rand(-6, 6), rand(4, 9), 'rgba(120,20,18,0.5)');
  for (let i = 0; i < 5; i++) {
    const a = rand(0, Math.PI * 2);
    addParticle(e.x, e.y, Math.cos(a) * rand(30, 110), Math.sin(a) * rand(30, 110), 0.2, 2.5, '#c23c33');
  }
  if (e.hp <= 0) killEnemy(e);
  else { if (netMode === 'host') netEvents.push({ t: 'hit', x: e.x, y: e.y }); SFX.hit(); if (attacker === player) hitMarker = 0.14; }
}

function killEnemy(e) {
  e.dead = true;
  kills++;
  SFX.kill();
  hitMarker = 0.22;
  addDecal(e.x, e.y, e.type === 'boss' ? 24 : 15, 'rgba(95,16,14,0.52)');
  emitNoise(e.x, e.y, 300);
  if (e.type === 'boss') { onBossKilled(e); return; }
  toast('击杀 ' + e.def.name + '  +¥' + e.def.drop, 'kill');
  if (netMode === 'host') netEvents.push({ t: 'kill', text: '击杀 ' + e.def.name + '  +¥' + e.def.drop });
  pickups.push({ x: e.x + rand(-8, 8), y: e.y + rand(-8, 8), kind: 'cash', value: e.def.drop, name: '战利品 ¥' + e.def.drop, life: 90 });
  if (Math.random() < 0.55) pickups.push({ x: e.x + rand(-14, 14), y: e.y + rand(-14, 14), kind: 'ammo', value: 30, name: '弹药 +30', life: 90 });
  if (Math.random() < 0.22) pickups.push({ x: e.x + rand(-14, 14), y: e.y + rand(-14, 14), kind: 'med', value: 1, name: '医疗包 +1', life: 90 });
}

// 大坝指挥官被击毙：全区警戒 30 秒（敌人视距/移速提升）、撤离窗口 +60 秒、掉落高价值物品与门禁卡
function onBossKilled(e) {
  alarm = CONFIG.bossAlarm;
  raidTime += CONFIG.bossTimeBonus;
  const text = '大坝指挥官已被击毙！全区警戒 ' + CONFIG.bossAlarm + ' 秒 · 撤离窗口 +' + CONFIG.bossTimeBonus + ' 秒';
  toast(text, 'kill');
  if (netMode === 'host') netEvents.push({ t: 'bossdown', text, alarm: CONFIG.bossAlarm });
  pickups.push({
    x: e.x + rand(-12, 12), y: e.y + rand(-12, 12), kind: 'item',
    name: '指挥官密钥', item: { name: '指挥官密钥', value: 1600, size: 2 }, life: 150
  });
  pickups.push({ x: e.x + rand(-18, 18), y: e.y + rand(-18, 18), kind: 'key', key: 'red', name: '红色门禁卡', life: 150 });
  pickups.push({ x: e.x + rand(-8, 8), y: e.y + rand(-8, 8), kind: 'cash', value: e.def.drop, name: '战利品 ¥' + e.def.drop, life: 150 });
  if (Math.random() < 0.8) pickups.push({ x: e.x + rand(-14, 14), y: e.y + rand(-14, 14), kind: 'med', value: 1, name: '医疗包 +1', life: 150 });
}

function damagePlayer(dmg, target = player) {
  if (state !== 'playing' || dmg <= 0 || !target || !target.alive || target.downed) return;
  if (target.invuln > 0) return;   // 被扶起后的短暂无敌帧
  let actual = dmg;
  if (target.armor > 0) {
    const absorbed = Math.min(target.armor, actual * 0.6);
    target.armor -= absorbed;
    actual -= absorbed;
  }
  target.hp -= actual;
  target.damageFlash = 1;
  if (target === player) {
    cam.shake = Math.max(cam.shake, 6);
    SFX.hurt();
    if (target.healTimer > 0) { target.healTimer = 0; toast('治疗被打断！', 'warn'); }
  }
  if (target.hp <= 0) {
    target.hp = 0;
    if (netMode === 'solo') {
      target.alive = false;
      endRaid(false, '在交火中阵亡，仅安全箱内物资能够带回。');
      return;
    }
    // 联机：首次归零倒地等待救援；30 秒内无人扶起则转为阵亡
    target.downed = true;
    target.downTimer = CONFIG.downTimer;
    target.reviveProgress = 0;
    target.healTimer = 0; target.reloadTimer = 0;
    if (netMode === 'host') {
      netEvents.push({ t: 'downed', name: target.name });
      toast(target.name + ' 倒地！靠近按住 E 救援', 'warn');
      if (allMembers().every(m => !isActive(m))) {
        endRaid(false, '全队失去战斗能力，仅安全箱内物资能够带回。');
      }
    }
  }
}

/* ---------- 倒地与救援（M4） ---------- */
function reviveTargetFor(p) {
  if (!p || !isActive(p)) return null;
  let best = null, bd = CONFIG.reviveRange;
  for (const m of allMembers()) {
    if (m === p || (m.id && p.id && m.id === p.id)) continue;
    if (!m.downed || (m.reviveProgress || 0) >= 1) continue;
    const d = dist(p.x, p.y, m.x, m.y);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

function updateDowned(dt) {
  if (netMode === 'guest') return;
  for (const m of allMembers()) {
    if (!m.downed) continue;
    m.downTimer = Math.max(0, (m.downTimer || 0) - dt);
    if (m.downTimer <= 0) {
      m.downed = false; m.alive = false; m.hp = 0; m.reviveProgress = 0;
      if (netMode === 'host') {
        netEvents.push({ t: 'down', name: m.name });
        toast(m.name + ' 未能得到救援，已阵亡', 'warn');
        if (allMembers().every(x => !isActive(x))) {
          endRaid(false, '全队失去战斗能力，仅安全箱内物资能够带回。');
          return;
        }
      }
    }
  }
}

function updateRevive(dt) {
  if (netMode === 'guest') return;
  const actors = allPlayers();
  const busy = new Set();
  for (const a of actors) {
    if (!(a.input && a.input.search)) continue;
    const tgt = reviveTargetFor(a);
    if (!tgt) continue;
    busy.add(tgt);
    tgt.reviveProgress = Math.min(1, (tgt.reviveProgress || 0) + dt / CONFIG.reviveTime);
    if (tgt.reviveProgress >= 1) {
      tgt.downed = false;
      tgt.hp = Math.max(1, Math.round((tgt.maxHp || 100) * CONFIG.reviveHp));
      tgt.downTimer = 0;
      tgt.reviveProgress = 0;
      tgt.invuln = CONFIG.reviveInvuln;
      const msg = tgt.name + ' 已被扶起 · 恢复 ' + Math.round(tgt.hp) + ' 生命（' + CONFIG.reviveInvuln + ' 秒无敌）';
      if (netMode === 'host') { netEvents.push({ t: 'revive', name: tgt.name }); toast(msg, 'loot'); }
      if (tgt === player) SFX.loot();
    }
  }
  for (const m of allMembers()) {
    if (m.downed && !busy.has(m)) m.reviveProgress = Math.max(0, (m.reviveProgress || 0) - dt * 1.2);
  }
}

function startReload(p = player) {
  if (p.downed) return;
  const w = currentWeaponOf(p);
  if (p.reloadTimer > 0 || w.mag >= w.capacity || w.reserve <= 0) return;
  p.reloadTotal = w.reload * p.op.reloadMul;
  p.reloadTimer = p.reloadTotal;
  if (p === player) SFX.reload();
}

function throwProjectile(kind, p = player, aimX = mouse.worldX, aimY = mouse.worldY) {
  if (kind === 'grenade' && p.grenades > 0) p.grenades--;
  else if (kind === 'smoke' && p.smokes > 0) p.smokes--;
  else return;
  const d = clamp(dist(p.x, p.y, aimX, aimY), 90, 400);
  const a = Math.atan2(aimY - p.y, aimX - p.x);
  const speed = d / 0.55;
  projectiles.push({
    kind, x: p.x + Math.cos(a) * 20, y: p.y + Math.sin(a) * 20,
    vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
    fuse: kind === 'grenade' ? 1.5 : 1.1, spin: 0
  });
  if (p === player) SFX.ui();
  if (netMode === 'host') netEvents.push({ t: 'throw', kind, x: p.x, y: p.y, angle: a });
}

/* ============================================================
   战术标记（Ping）：自动识别 敌人 / 物资 / 注意，联机广播
   ============================================================ */
function classifyPing(x, y) {
  let bd = 110;
  for (const e of enemies) {
    if (e.dead) continue;
    const d = dist(x, y, e.x, e.y);
    if (d < bd) bd = d;
  }
  if (bd < 110) return 'enemy';
  let ld = 84;
  for (const c of world.lootSpots) {
    if (c.searched) continue;
    const d = dist(x, y, c.x, c.y);
    if (d < ld) ld = d;
  }
  if (ld < 84) return 'loot';
  return 'care';
}

function addPing(x, y, kind, by, name, pid) {
  x = clamp(Number(x) || 0, 0, WORLD.w);
  y = clamp(Number(y) || 0, 0, WORLD.h);
  if (PING_KINDS.indexOf(kind) < 0) kind = classifyPing(x, y);
  pid = pid || ('p' + (pingSeq++));
  const exist = pings.find(q => q.pid === pid);
  if (exist) {
    // 房主回传的权威分类 / 坐标覆盖本地预判，不刷新剩余时间
    exist.x = x; exist.y = y; exist.kind = kind;
    if (by) exist.by = by;
    if (name) exist.name = name;
    return exist;
  }
  const pg = { pid, x, y, kind, by: by || '', name: name || '', life: PING_TTL, maxLife: PING_TTL };
  pings.push(pg);
  while (pings.length > 12) pings.shift();
  return pg;
}

// 本地玩家打点（单人 / 房主立即生效并广播；客端本地先显示再经房主确认）
function pingAt(x, y) {
  if (state !== 'playing' || !player || !player.alive) return false;
  if ((player.pingCd || 0) > 0) return false;
  x = clamp(Number(x) || 0, 0, WORLD.w);
  y = clamp(Number(y) || 0, 0, WORLD.h);
  player.pingCd = PING_CD;
  const kind = classifyPing(x, y);
  const pid = 'p' + (pingSeq++);
  const by = netMode === 'guest' ? (Net.id || player.id) : player.id;
  const name = netMode === 'solo' ? '' : (player.name || '');
  addPing(x, y, kind, by, name, pid);
  SFX.ui();
  if (netMode === 'host') {
    netEvents.push({ t: 'ping', x, y, kind, by, name, pid });
  } else if (netMode === 'guest') {
    inputQueue.push({ a: 'ping', x: Math.round(x), y: Math.round(y), pid });
  }
  return true;
}

// 房主处理客端的打点请求：权威分类并广播给全队
function handleGuestPing(p, x, y, pid) {
  if (!p || !p.alive || (p.pingCd || 0) > 0) return;
  p.pingCd = PING_CD;
  x = clamp(Number(x) || 0, 0, WORLD.w);
  y = clamp(Number(y) || 0, 0, WORLD.h);
  const kind = classifyPing(x, y);
  const mid = pid || ('p' + (pingSeq++));
  addPing(x, y, kind, p.id, p.name || '', mid);
  netEvents.push({ t: 'ping', x, y, kind, by: p.id, name: p.name || '', pid: mid });
}

function updatePings(dt) {
  for (let i = pings.length - 1; i >= 0; i--) {
    pings[i].life -= dt;
    if (pings[i].life <= 0) pings.splice(i, 1);
  }
  if (player) player.pingCd = Math.max(0, (player.pingCd || 0) - dt);
  for (const gp of teammates) if (gp) gp.pingCd = Math.max(0, (gp.pingCd || 0) - dt);
}

function applyAction(p, action, aimX, aimY) {
  if (!p.alive || p.downed) return;
  switch (action) {
    case 'reload': startReload(p); break;
    case 'grenade': throwProjectile('grenade', p, aimX, aimY); break;
    case 'smoke': throwProjectile('smoke', p, aimX, aimY); break;
    case 'med':
      if (p.medkits > 0 && p.hp < p.maxHp && p.healTimer <= 0) {
        p.medkits--; p.healTimer = p.healTotal;
        if (p === player) toast('正在使用医疗包…');
      }
      break;
    case 'w1': if (p.active !== 'primary') { p.active = 'primary'; p.reloadTimer = 0; } break;
    case 'w2': if (p.active !== 'secondary') { p.active = 'secondary'; p.reloadTimer = 0; } break;
    case 'flash': p.flashlight = !p.flashlight; break;
    case 'secure': secureBest(p); break;
  }
}

/* ============================================================
   通用玩家步进（单人 / 房主 / 队友）
   ============================================================ */
function localInput() {
  return {
    mx: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0),
    my: (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0),
    aim: Math.atan2(mouse.worldY - player.y, mouse.worldX - player.x),
    sprint: !!(keys.ShiftLeft || keys.ShiftRight),
    crouch: !!(keys.ControlLeft || keys.KeyC),
    ads: mouse.right,
    fire: mouse.down,
    search: !!keys.KeyE
  };
}

function stepPlayer(p, input, dt, isLocal, allowFire) {
  if (!p || !p.alive) return;
  if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
  p.fireCd = Math.max(0, p.fireCd - dt);
  p.recoil = Math.max(0, p.recoil - dt * 0.22);
  p.damageFlash = Math.max(0, p.damageFlash - dt * 2.5);
  p.angle = input.aim;
  // 倒地状态：只能缓慢爬行，无法开火 / 换弹 / 治疗 / 搜刮
  if (p.downed) {
    p.crouching = false; p.ads = false; p.sprinting = false;
    const clen = Math.hypot(input.mx || 0, input.my || 0);
    p.moving = clen > 0;
    p.vx = 0; p.vy = 0;
    if (clen > 0) {
      const crawl = 46 * p.op.speedMul;
      p.vx = input.mx / clen * crawl; p.vy = input.my / clen * crawl;
      p.x += p.vx * dt; p.y += p.vy * dt;
      resolveCircleWalls(p, world.walls);
    }
    return;
  }
  p.crouching = !!input.crouch;
  p.ads = !!input.ads;
  const len = Math.hypot(input.mx || 0, input.my || 0);
  p.vx = 0; p.vy = 0; p.moving = len > 0;
  p.sprinting = p.moving && !p.crouching && !p.ads && !!input.sprint && p.stamina > 2;
  if (p.sprinting) p.stamina = Math.max(0, p.stamina - CONFIG.staminaDrain * dt);
  else p.stamina = Math.min(CONFIG.staminaMax, p.stamina + CONFIG.staminaRegen * dt);

  let spd = p.crouching ? CONFIG.crouchSpeed : (p.ads ? CONFIG.adsSpeed : (p.sprinting ? CONFIG.sprintSpeed : CONFIG.playerSpeed));
  spd *= p.op.speedMul;
  if (p.healTimer > 0) spd *= 0.45;
  if (len > 0) {
    p.vx = input.mx / len * spd; p.vy = input.my / len * spd;
    p.x += p.vx * dt; p.y += p.vy * dt;
    resolveCircleWalls(p, world.walls);
    p.stepAccum = (p.stepAccum || 0) + dt;
    if (p.stepAccum > (p.sprinting ? 0.26 : 0.42)) {
      p.stepAccum = 0;
      const nr = (p.sprinting ? 260 : (p.crouching ? 45 : 125)) * p.op.noiseMul;
      emitNoise(p.x, p.y, nr, p.op.noiseMul);
      if (p.sprinting && isLocal) addParticle(p.x, p.y + 8, rand(-10, 10), rand(-10, 10), 0.4, 3, 'rgba(160,150,120,0.4)', 'smoke');
    }
  }

  if (p.reloadTimer > 0) {
    p.reloadTimer -= dt;
    if (p.reloadTimer <= 0) {
      const w = currentWeaponOf(p);
      const amt = Math.min(w.capacity - w.mag, w.reserve);
      w.reserve -= amt; w.mag += amt; p.reloadTimer = 0;
    }
  }
  if (p.healTimer > 0) {
    if (p.moving && input.sprint) {
      p.healTimer = 0;
      if (isLocal) toast('移动过快，治疗中断', 'warn');
    } else {
      p.healTimer -= dt;
      if (p.healTimer <= 0) {
        p.hp = Math.min(p.maxHp, p.hp + 55);
        if (isLocal) toast('医疗包使用完成 · 生命恢复', 'loot');
      }
    }
  }
  if (allowFire && input.fire) firePlayer(p, isLocal);
}

/* ============================================================
   主更新循环
   ============================================================ */
function update(dt) {
  if (state !== 'playing') return;
  if (netMode !== 'guest') {
    elapsed += dt;
    raidTime -= dt;
    if (raidTime <= 0) { endRaid(false, '行动时间耗尽，未能及时撤离战区。'); return; }
  } else if (raidTime > 0) raidTime = Math.max(0, raidTime - dt);

  const p = player;
  if (hitMarker > 0) hitMarker -= dt;
  if (alarm > 0) alarm = Math.max(0, alarm - dt);
  const input = localInput();
  player.input = input;
  updatePings(dt);

  if (netMode === 'guest') {
    // 客端仅做本地移动预测，权威状态由房主快照覆盖
    if (p.alive) stepPlayer(p, input, dt, true, false);
    netAccum += dt;
    if (netAccum >= 0.05) {
      netAccum = 0;
      Net.sendInput({
        mv: { mx: input.mx, my: input.my }, aim: input.aim,
        sprint: input.sprint, crouch: input.crouch, ads: input.ads,
        fire: input.fire, search: input.search, actions: inputQueue.splice(0)
      });
    }
  } else {
    stepPlayer(p, input, dt, true, true);
    if (netMode === 'host') {
      for (const gp of teammates) {
        if (gp.actions && gp.actions.length) {
          const acts = gp.actions.splice(0);
          for (const a of acts) {
            if (a && typeof a === 'object') {
              if (a.a === 'ping') handleGuestPing(gp, a.x, a.y, a.pid);
              continue;
            }
            applyAction(gp, a, gp.input.aimX !== undefined ? gp.input.aimX : gp.x + Math.cos(gp.angle) * 200, gp.input.aimY !== undefined ? gp.input.aimY : gp.y + Math.sin(gp.angle) * 200);
          }
        }
        stepPlayer(gp, gp.input, dt, false, true);
      }
    }
    // 门禁 / 倒地救援（房主与单人；单人不会进入倒地状态）
    updateDoors(dt);
    updateDowned(dt);
    if (state !== 'playing') return;
    updateRevive(dt);
  }

  // 子弹
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    b.life -= dt;
    let remove = b.life <= 0;
    // 墙体（已打开的门禁不阻挡子弹）
    if (!remove) {
      for (const w of world.walls) {
        if (wallBlocks(w) && segmentRectIntersect(b.x, b.y, nx, ny, w)) {
          spawnImpact(nx, ny, '#d8d0b0');
          addDecal(nx, ny, 3, 'rgba(10,10,10,0.4)');
          remove = true; break;
        }
      }
    }
    // 油桶
    if (!remove) {
      for (const barrel of world.barrels) {
        if (!barrel.dead && dist(nx, ny, barrel.x, barrel.y) < barrel.r + b.width) {
          barrel.hp -= b.dmg;
          spawnImpact(nx, ny, '#ff9944');
          if (barrel.hp <= 0) { barrel.dead = true; explode(barrel.x, barrel.y, 130, 110, b.owner); }
          remove = true; break;
        }
      }
    }
    if (!remove && b.owner === 'player') {
      const shooter = allPlayers().find(tp => tp.id === b.ownerId) || player;
      for (const e of enemies) {
        if (!e.dead && dist(nx, ny, e.x, e.y) < e.r + b.width) {
          damageEnemy(e, b.dmg, false, shooter);
          spawnImpact(nx, ny, '#ff9b7a');
          remove = true; break;
        }
      }
    } else if (!remove && b.owner === 'enemy') {
      for (const tp of allPlayers()) {
        if (tp.alive && dist(nx, ny, tp.x, tp.y) < tp.r + b.width) {
          damagePlayer(b.dmg, tp);
          spawnImpact(nx, ny, '#ff6f5e');
          remove = true; break;
        }
      }
    }
    if (remove) bullets.splice(i, 1);
    else { b.x = nx; b.y = ny; }
    if (state !== 'playing') return;
  }

  // 投掷物
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    pr.fuse -= dt; pr.spin += dt * 12;
    const nx = pr.x + pr.vx * dt, ny = pr.y + pr.vy * dt;
    pr.vx *= Math.pow(0.08, dt); pr.vy *= Math.pow(0.08, dt);
    let bounce = false;
    const test = { x: nx, y: ny, r: 7 };
    for (const w of world.walls) {
      if (wallBlocks(w) && circleRectCollide(nx, ny, 7, w)) { bounce = true; break; }
    }
    if (bounce) { pr.vx *= -0.45; pr.vy *= -0.45; }
    else { pr.x = nx; pr.y = ny; }
    if (pr.fuse <= 0) {
      if (pr.kind === 'grenade') explode(pr.x, pr.y, 145, 125, 'player');
      else {
        smokes.push({ x: pr.x, y: pr.y, r: 118, maxR: 118, life: 9, maxLife: 9 });
        SFX.smoke();
        toast('烟雾弹已部署 · 遮蔽敌方视线');
        if (netMode === 'host') netEvents.push({ t: 'smoke', text: '烟雾弹已部署 · 遮蔽敌方视线' });
        emitNoise(pr.x, pr.y, 350);
      }
      projectiles.splice(i, 1);
      if (state !== 'playing') return;
    }
  }

  // 烟雾
  for (let i = smokes.length - 1; i >= 0; i--) {
    const s = smokes[i]; s.life -= dt;
    s.r = s.maxR * clamp((s.maxLife - s.life) / 0.6, 0.2, 1);
    if (s.life <= 0) smokes.splice(i, 1);
    else if (Math.random() < 0.35) addParticle(s.x + rand(-s.r * 0.6, s.r * 0.6), s.y + rand(-s.r * 0.6, s.r * 0.6),
      rand(-8, 8), rand(-8, 8), rand(0.7, 1.4), rand(12, 25), 'rgba(180,190,185,0.22)', 'smoke');
  }

  // 粒子与地面痕迹
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    pt.vx *= Math.pow(0.15, dt); pt.vy *= Math.pow(0.15, dt);
    if (pt.life <= 0) particles.splice(i, 1);
  }

  if (netMode === 'guest') {
    updateLootGuest(dt);
    updateExtractionGuest(dt);
  } else {
    updateEnemies(dt);
    if (state !== 'playing') return;
    updateLoot(dt);
    updatePickups(dt);
    updateExtraction(dt);
    if (state !== 'playing') return;
    if (netMode === 'host') {
      snapAccum += dt;
      if (snapAccum >= 0.05) { snapAccum = 0; sendSnapshot(); }
    }
  }

  // 低血量心跳
  if (p.hp < 35) {
    heartbeatAccum -= dt;
    if (heartbeatAccum <= 0) { SFX.heartbeat(); heartbeatAccum = clamp(p.hp / 90, 0.45, 0.95); }
  }
  UI.damageFlash.style.opacity = String(p.damageFlash * 0.75);

  // 相机
  const tx = clamp(p.x - viewW / 2, 0, Math.max(0, WORLD.w - viewW));
  const ty = clamp(p.y - viewH / 2, 0, Math.max(0, WORLD.h - viewH));
  cam.x = lerp(cam.x, tx, Math.min(1, dt * 8));
  cam.y = lerp(cam.y, ty, Math.min(1, dt * 8));
  cam.shake = Math.max(0, cam.shake - dt * 28);

  mouse.worldX = mouse.x + cam.x;
  mouse.worldY = mouse.y + cam.y;

  hudAccum += dt;
  if (hudAccum >= 0.09) { hudAccum = 0; updateHUD(); }
}

function losBlocked(x1, y1, x2, y2) {
  if (!hasLOS(world.walls, x1, y1, x2, y2)) return true;
  for (const s of smokes) {
    if (segmentCircleIntersect(x1, y1, x2, y2, s.x, s.y, s.r * 0.82)) return true;
  }
  return false;
}

function segmentCircleIntersect(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const fx = x1 - cx, fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-6) return fx * fx + fy * fy < r * r;
  let t = -(fx * dx + fy * dy) / a;
  t = clamp(t, 0, 1);
  const px = x1 + t * dx - cx, py = y1 + t * dy - cy;
  return px * px + py * py < r * r;
}

function updateEnemies(dt) {
  const alertMul = alarm > 0 ? 1.15 : 1;   // 全区警戒：视距 +15%
  for (const e of enemies) {
    if (e.dead) continue;
    const p = nearestPlayer(e.x, e.y);
    e.fireCd = Math.max(0, e.fireCd - dt);
    e.spotted = Math.max(0, e.spotted - dt);
    e.hitFlash = Math.max(0, e.hitFlash - dt);
    e.alert = Math.max(0, e.alert - dt * 0.12);
    e.strafeTimer -= dt;
    if (e.strafeTimer <= 0) { e.strafeDir *= -1; e.strafeTimer = rand(0.8, 2.1); }

    const d = dist(e.x, e.y, p.x, p.y);
    const sight = e.def.sight * alertMul * (p.crouching ? 0.78 : 1) * (p.sprinting ? 1.15 : 1);
    const canSee = d < sight && !losBlocked(e.x, e.y, p.x, p.y);
    if (canSee) {
      if (e.state !== 'combat') e.state = 'combat';
      e.lastSeen = { x: p.x, y: p.y };
      e.target = null;
      e.alert = 1;
      e.spotted = Math.max(e.spotted, 0.6);
    } else if (e.state === 'combat') {
      e.state = 'search';
      e.searchTimer = 5.5;
      e.laser = 0;
    }

    let vx = 0, vy = 0;
    if (e.state === 'combat' && canSee) {
      const aimTarget = Math.atan2(p.y - e.y, p.x - e.x);
      e.angle += angleDiff(e.angle, aimTarget) * Math.min(1, dt * 7);
      const optimal = e.type === 'sniper' ? 520 : (e.type === 'boss' ? 300 : (e.type === 'elite' ? 340 : 240));
      if (d > optimal * 1.15) { vx = Math.cos(aimTarget); vy = Math.sin(aimTarget); }
      else if (d < optimal * 0.55 && e.type !== 'sniper') { vx = -Math.cos(aimTarget); vy = -Math.sin(aimTarget); }
      else { vx = -Math.sin(aimTarget) * e.strafeDir; vy = Math.cos(aimTarget) * e.strafeDir; }
      if (e.fireCd <= 0) {
        if (e.type === 'sniper' && e.laser <= 0 && Math.abs(angleDiff(e.angle, aimTarget)) < 0.2) {
          e.laser = 0.9; e.fireCd = 0.9;
          toast('警告：狙击手锁定！寻找掩体', 'warn');
          if (netMode === 'host') netEvents.push({ t: 'toast', text: '警告：狙击手锁定！寻找掩体', kind: 'warn' });
        } else if (e.laser > 0) {
          e.laser -= dt;
          if (e.laser <= 0) fireEnemy(e, p);
        } else fireEnemy(e, p);
      }
    } else if (e.state === 'search' || e.state === 'suspicious') {
      const tgt = (e.state === 'search' ? e.lastSeen : e.target) || e.lastSeen;
      if (tgt) {
        const a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
        e.angle += angleDiff(e.angle, a) * Math.min(1, dt * 5);
        if (dist(e.x, e.y, tgt.x, tgt.y) > 22) {
          vx = Math.cos(a) * 0.75; vy = Math.sin(a) * 0.75;
        } else {
          if (e.state === 'search') { e.searchTimer -= dt; if (e.searchTimer <= 0) { e.state = 'patrol'; e.lastSeen = null; } }
          else { e.state = 'patrol'; e.target = null; }
        }
      } else e.state = 'patrol';
    } else {
      const wp = e.waypoints[e.wpIndex];
      const a = Math.atan2(wp.y - e.y, wp.x - e.x);
      e.angle += angleDiff(e.angle, a) * Math.min(1, dt * 4);
      if (dist(e.x, e.y, wp.x, wp.y) < 18) e.wpIndex = (e.wpIndex + 1) % e.waypoints.length;
      else { vx = Math.cos(a) * 0.52; vy = Math.sin(a) * 0.52; }
    }

    // 敌人分离
    for (const o of enemies) {
      if (o === e || o.dead) continue;
      const dd = dist(e.x, e.y, o.x, o.y);
      if (dd > 0.1 && dd < 34) { vx += (e.x - o.x) / dd * 0.6; vy += (e.y - o.y) / dd * 0.6; }
    }
    const vl = Math.hypot(vx, vy);
    if (vl > 0.01) {
      const spd = e.def.speed * (e.state === 'combat' ? 1.05 : 0.8) * (alarm > 0 ? 1.12 : 1);
      e.x += vx / vl * spd * dt;
      e.y += vy / vl * spd * dt;
      resolveCircleWalls(e, world.walls);
    }
  }
}

/* ---------- 门禁与密室（M5） ---------- */
function keyName(k) { return k === 'red' ? '红色门禁卡' : '蓝色门禁卡'; }
function doorName(w) { return w.lock === 'red' ? '红色门禁' : '蓝色门禁'; }
function lockedDoors() { return world.walls.filter(w => w.lock); }
function nearestLockedDoor(p) {
  if (!p) return null;
  let best = null, bd = 84;
  for (const w of world.walls) {
    if (!w.lock || w.open) continue;
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
    const d = dist(p.x, p.y, cx, cy);
    if (d < bd) { bd = d; best = w; }
  }
  return best;
}
function openDoor(w, p) {
  if (!w || !w.lock || w.open) return false;
  if ((keyCards[w.lock] || 0) <= 0) return false;
  keyCards[w.lock]--;
  w.open = true;
  const msg = (p && p !== player ? p.name + ' ' : '') + '使用' + keyName(w.lock) + '打开了' + (w.name || doorName(w));
  toast(msg, 'loot');
  if (p === player || !p) SFX.ui();
  for (let i = 0; i < 16; i++) {
    const a = rand(0, Math.PI * 2), s = rand(30, 140);
    addParticle(w.x + w.w / 2, w.y + w.h / 2, Math.cos(a) * s, Math.sin(a) * s, rand(0.2, 0.5), rand(2, 4), '#e6d2a0');
  }
  if (netMode === 'host') netEvents.push({ t: 'door', x: w.x + w.w / 2, y: w.y + w.h / 2, lock: w.lock, text: msg });
  return true;
}
// 结算玩家靠近倒地队友 / 锁门时的交互提示（返回 true 表示已占用交互框）
function updatePlayerPrompt() {
  const p = player;
  if (!isActive(p)) {
    if (p && (p.downed || !p.alive)) UI.interactBox.classList.add('hidden');
    return true;
  }
  if (UI.interactKey) UI.interactKey.innerHTML = '按住 <kbd>E</kbd> 搜刮';
  const tgt = reviveTargetFor(p);
  if (tgt) {
    UI.interactBox.classList.remove('hidden');
    UI.interactTitle.textContent = '扶起 ' + (tgt.name || '队友');
    UI.interactFill.style.width = Math.min(100, (tgt.reviveProgress || 0) * 100) + '%';
    if (UI.interactKey) UI.interactKey.innerHTML = (p.input && p.input.search) ? '正在扶起…' : '按住 <kbd>E</kbd> 扶起队友';
    return true;
  }
  const door = nearestLockedDoor(p);
  if (door) {
    const has = (keyCards[door.lock] || 0) > 0;
    UI.interactBox.classList.remove('hidden');
    UI.interactTitle.textContent = (door.name || doorName(door)) + (has ? ' · 可开启' : ' · 需要' + keyName(door.lock));
    UI.interactFill.style.width = has ? '100%' : '0%';
    if (UI.interactKey) UI.interactKey.innerHTML = has ? '按 <kbd>E</kbd> 使用门禁卡' : '缺少' + keyName(door.lock);
    return true;
  }
  return false;
}
function updateDoors(dt) {
  if (netMode === 'guest') return;
  for (const m of allPlayers()) {
    if (!(m.input && m.input.search)) continue;
    const door = nearestLockedDoor(m);
    if (door && (keyCards[door.lock] || 0) > 0) openDoor(door, m);
  }
}

/* ---------- 安全箱（M2）：撤离失败时仅安全箱内物资入账 ---------- */
function itemSize(it) {
  const raw = it && typeof it.size === 'number' ? it.size : 1;
  return clamp(Math.floor(raw) || 1, 1, CONFIG.secureSlots);
}
function secureUsed() {
  let used = 0;
  for (const it of lootItems) if (it && it.secured) used += itemSize(it);
  return used;
}
function secureList() { return lootItems.filter(it => it && it.secured); }
function secureRemaining() { return Math.max(0, CONFIG.secureSlots - secureUsed()); }
// 计算本次按 V 会存入的物品：在剩余格数内使总价值最高（2 格容量下即「最优单件大件」对比「两件小件」）
function planSecure() {
  const rem = secureRemaining();
  if (rem <= 0) return { items: [], total: 0 };
  const pool = lootItems.filter(it => it && !it.secured && itemSize(it) <= rem);
  const ones = pool.filter(it => itemSize(it) === 1).sort((a, b) => b.value - a.value);
  const bigs = pool.filter(it => itemSize(it) >= 2).sort((a, b) => b.value - a.value);
  const pair = ones.slice(0, rem);
  const pairTotal = pair.reduce((s, it) => s + it.value, 0);
  const big = bigs[0] || null;
  const bigTotal = big ? big.value : 0;
  if (big && bigTotal > pairTotal) return { items: [big], total: bigTotal };
  return { items: pair, total: pairTotal };
}
function secureBest(p = player) {
  const plan = planSecure();
  const isMe = p === player;
  if (!plan.items.length) {
    const msg = secureRemaining() <= 0 ? '安全箱已满（' + CONFIG.secureSlots + '/' + CONFIG.secureSlots + '）' : '背包中没有可存入安全箱的物资';
    if (isMe) toast(msg, 'warn');
    else if (netMode === 'host') netEvents.push({ t: 'toast', text: msg, kind: 'warn' });
    return 0;
  }
  for (const it of plan.items) { it.secured = true; it.slot = 'safe'; }
  const names = plan.items.map(it => it.name + ' ¥' + it.value).join(' + ');
  const msg = '安全箱存入：' + names + '（' + secureUsed() + '/' + CONFIG.secureSlots + '）';
  if (isMe) { toast(msg, 'loot'); SFX.loot(); }
  if (netMode === 'host') netEvents.push({ t: 'toast', text: msg, kind: 'loot' });
  return plan.total;
}

function completeLoot(c, p) {
  c.searched = true;
  boxesSearched++;
  const items = rollLoot(c.type);
  let sum = 0;
  const cards = [];
  for (const it of items) {
    // 门禁卡不占背包价值，直接计入队伍门禁卡库存
    if (it.key) {
      keyCards[it.key] = (keyCards[it.key] || 0) + 1;
      cards.push(it.name);
      continue;
    }
    it.value = Math.round(it.value * DIFFICULTIES.find(d => d.id === sel.difficulty).rewardMul);
    it.size = itemSize(it);
    it.secured = false;
    it.slot = 'bag';
    lootItems.push(it);
    sum += it.value;
    if (it.ammo) currentWeaponOf(p).reserve += it.ammo;
    if (it.med) p.medkits += it.med;
    if (it.grenade) p.grenades += it.grenade;
    if (it.smoke) p.smokes += it.smoke;
  }
  lootValue += sum;
  SFX.loot();
  let msg = c.cfg.name + ' 搜刮完成 +¥' + sum;
  if (cards.length) msg += ' · 获得' + cards.join('、');
  if (planSecure().items.length) msg += ' · 按 V 存入安全箱';
  toast(msg, 'loot');
  if (netMode === 'host') netEvents.push({ t: 'toast', text: msg, kind: 'loot' });
  if (c.cfg.alert) {
    emitNoise(c.x, c.y, 700);
    toast('情报终端触发警报，附近敌人已被惊动！', 'warn');
    if (netMode === 'host') netEvents.push({ t: 'toast', text: '情报终端触发警报，附近敌人已被惊动！', kind: 'warn' });
  }
}

function nearestLoot(p) {
  let near = null, best = CONFIG.interactRange;
  for (const c of world.lootSpots) {
    if (c.searched) continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d < best) { best = d; near = c; }
  }
  return near;
}

function updateLoot(dt) {
  const active = allPlayers();
  const searchingBoxes = new Set();
  // 正在救援队友或站在锁门前的玩家不参与搜刮
  const busy = p => !!reviveTargetFor(p) || !!nearestLockedDoor(p);
  for (const p of active) {
    if (p.input && p.input.search && p.healTimer <= 0 && !busy(p)) {
      const target = nearestLoot(p);
      if (target) searchingBoxes.add(target);
    }
  }
  for (const p of active) {
    const near = nearestLoot(p);
    const search = p.input && p.input.search;
    if (near && search && p.healTimer <= 0 && !busy(p)) {
      if (searchingBoxes.has(near) && near.progress < 1) near.progress += dt * p.op.searchMul / near.cfg.time;
      if (p === player) {
        UI.interactBox.classList.remove('hidden');
        UI.interactTitle.textContent = '搜索 ' + near.cfg.name;
        UI.interactFill.style.width = Math.min(100, near.progress * 100) + '%';
      }
      if (near.progress >= 1 && !near.searched) { completeLoot(near, p); if (p === player) UI.interactBox.classList.add('hidden'); }
    } else if (p === player) {
      if (near) {
        UI.interactBox.classList.remove('hidden');
        UI.interactTitle.textContent = '按住 E 搜索 ' + near.cfg.name;
        UI.interactFill.style.width = (near.progress * 100) + '%';
      } else UI.interactBox.classList.add('hidden');
    }
  }
  for (const c of world.lootSpots) {
    if (!c.searched && c.progress > 0 && !searchingBoxes.has(c)) c.progress = Math.max(0, c.progress - dt * 0.35);
  }
  updatePlayerPrompt();
}

function updateLootGuest(dt) {
  const p = player;
  if (updatePlayerPrompt()) return;
  let near = null, best = CONFIG.interactRange;
  for (const c of world.lootSpots) {
    if (c.searched) continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d < best) { best = d; near = c; }
  }
  if (near && isActive(p)) {
    UI.interactBox.classList.remove('hidden');
    UI.interactTitle.textContent = keys.KeyE ? '搜索 ' + near.cfg.name : '按住 E 搜索 ' + near.cfg.name;
    UI.interactFill.style.width = (near.progress * 100) + '%';
  } else UI.interactBox.classList.add('hidden');
}

function updatePickups(dt) {
  for (const p of allPlayers()) {
    for (let i = pickups.length - 1; i >= 0; i--) {
      const it = pickups[i];
      if (dist(p.x, p.y, it.x, it.y) < CONFIG.pickupRange) {
        if (it.kind === 'cash') {
          lootValue += it.value;
          if (p === player) toast('拾取 ' + it.name, 'loot');
          if (netMode === 'host') netEvents.push({ t: 'toast', text: (p.name || '干员') + ' 拾取 ' + it.name, kind: 'loot' });
        } else if (it.kind === 'ammo') {
          currentWeaponOf(p).reserve += it.value;
          if (p === player) toast('拾取 ' + it.name);
          if (netMode === 'host') netEvents.push({ t: 'toast', text: (p.name || '干员') + ' 拾取 ' + it.name, kind: '' });
        } else if (it.kind === 'med') {
          p.medkits += 1;
          if (p === player) toast('拾取 ' + it.name);
          if (netMode === 'host') netEvents.push({ t: 'toast', text: (p.name || '干员') + ' 拾取 ' + it.name, kind: '' });
        } else if (it.kind === 'item' && it.item) {
          const c = Object.assign({ size: 1, secured: false, slot: 'bag' }, it.item);
          c.size = itemSize(c);
          c.value = Math.round((Number(c.value) || 0) * DIFFICULTIES.find(d => d.id === sel.difficulty).rewardMul);
          lootItems.push(c);
          lootValue += c.value;
          const msg = '拾取 ' + c.name + ' +¥' + c.value;
          if (p === player) toast(msg, 'loot');
          if (netMode === 'host') netEvents.push({ t: 'toast', text: (p.name || '干员') + ' ' + msg, kind: 'loot' });
        } else if (it.kind === 'key') {
          keyCards[it.key] = (keyCards[it.key] || 0) + 1;
          const msg = '获得 ' + it.name + ' · 可开启对应门禁密室';
          if (p === player) toast(msg, 'loot');
          if (netMode === 'host') netEvents.push({ t: 'toast', text: (p.name || '干员') + ' 获得 ' + it.name, kind: 'loot' });
        }
        if (p === player) SFX.loot();
        pickups.splice(i, 1);
      }
    }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    pickups[i].life -= dt;
    if (pickups[i].life <= 0) pickups.splice(i, 1);
  }
}

function updateExtraction(dt) {
  const alive = allPlayers();
  let inside = null;
  // 倒地成员无法撤离：必须被队友扶起后全队存活成员一起进入撤离区
  if (isActive(player)) {
    for (const cfg of [CONFIG.extractA, CONFIG.extractB]) {
      if (elapsed < cfg.openAt) continue;
      if (dist(player.x, player.y, cfg.x, cfg.y) < cfg.r) { inside = cfg; break; }
    }
  }
  const allInside = inside && alive.length > 0 && alive.every(tp => dist(tp.x, tp.y, inside.x, inside.y) < inside.r);
  if (inside && allInside) {
    extractZone = inside;
    extractProgress += dt / inside.hold;
    UI.extractBox.classList.remove('hidden');
    UI.extractFill.style.width = Math.min(100, extractProgress * 100) + '%';
    UI.extractHint.textContent = extractProgress > 0.45 ? '警报：撤离点附近出现敌方增援！' : '保持在绿色烟雾区域内等待撤离';
    if (extractProgress > 0.45 && !inside.reinforced) {
      inside.reinforced = true;
      spawnReinforcements(inside);
      toast('撤离点附近发现敌方增援！', 'warn');
      if (netMode === 'host') netEvents.push({ t: 'toast', text: '撤离点附近发现敌方增援！', kind: 'warn' });
    }
    if (extractProgress >= 1) { endRaid(true, '成功携带 ¥' + Math.round(lootValue) + ' 物资撤离战区。'); return; }
  } else {
    extractZone = inside;
    extractProgress = Math.max(0, extractProgress - dt * 0.55);
    if (inside) {
      UI.extractBox.classList.remove('hidden');
      UI.extractFill.style.width = (extractProgress * 100) + '%';
      UI.extractHint.textContent = netMode === 'host' ? '等待所有队员进入撤离区（' + alive.filter(tp => dist(tp.x, tp.y, inside.x, inside.y) < inside.r).length + '/' + alive.length + '）' : '保持在撤离区域内等待撤离';
    } else UI.extractBox.classList.toggle('hidden', extractProgress <= 0.01);
  }
}

function updateExtractionGuest(dt) {
  if (extractZone) {
    UI.extractBox.classList.remove('hidden');
    UI.extractFill.style.width = (extractProgress * 100) + '%';
    UI.extractHint.textContent = extractProgress > 0.45 ? '警报：撤离点附近出现敌方增援！' : '全队集结撤离中，请保持警戒';
  } else UI.extractBox.classList.add('hidden');
}

function spawnReinforcements(zone) {
  const count = sel.difficulty === 'extreme' ? 3 : 2;
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 20; tries++) {
      const a = rand(0, Math.PI * 2), d = rand(180, 290);
      const x = clamp(zone.x + Math.cos(a) * d, 70, WORLD.w - 70);
      const y = clamp(zone.y + Math.sin(a) * d, 70, WORLD.h - 70);
      const def = ENEMY_TYPES[i === 0 ? 'elite' : 'scav'];
      const test = { x, y, r: def.radius };
      resolveCircleWalls(test, world.walls);
      if (dist(x, y, player.x, player.y) < 130) continue;
      enemies.push({
        x: test.x, y: test.y, r: def.radius, type: i === 0 ? 'elite' : 'scav', def,
        hp: def.hp, armor: def.armor, angle: Math.atan2(player.y - test.y, player.x - test.x),
        state: 'combat', waypoints: [{ x: test.x, y: test.y }], wpIndex: 0,
        target: null, lastSeen: { x: player.x, y: player.y }, searchTimer: 5,
        alert: 1, spotted: 2, fireCd: 0.5, strafeDir: 1, strafeTimer: 1.5, laser: 0, dead: false, hitFlash: 0
      });
      break;
    }
  }
}

/* ============================================================
   联机同步：房主快照 / 客端应用 / 事件表现
   ============================================================ */
function sendSnapshot() {
  const players = [player, ...teammates].map(tp => ({
    id: tp.id, name: tp.name, x: Math.round(tp.x * 10) / 10, y: Math.round(tp.y * 10) / 10,
    angle: tp.angle, vx: tp.vx, vy: tp.vy,
    hp: tp.hp, maxHp: tp.maxHp, armor: tp.armor, maxArmor: tp.maxArmor, stamina: tp.stamina,
    opId: tp.op.id, weaponId: tp.primary.id, mag: currentWeaponOf(tp).mag, reserve: currentWeaponOf(tp).reserve,
    active: tp.active, grenades: tp.grenades, smokes: tp.smokes, medkits: tp.medkits,
    flashlight: tp.flashlight, crouching: tp.crouching, sprinting: tp.sprinting,
    ads: tp.ads, healTimer: tp.healTimer, reloadTimer: tp.reloadTimer, reloadTotal: tp.reloadTotal,
    alive: tp.alive, downed: !!tp.downed, downTimer: tp.downTimer || 0,
    reviveProgress: tp.reviveProgress || 0, invuln: tp.invuln || 0
  }));
  // 安全箱内物资始终随快照下发，避免物品截断导致客端安全箱显示不同步
  const sendItems = lootItems.slice(-40);
  for (const it of lootItems) if (it && it.secured && sendItems.indexOf(it) < 0) sendItems.unshift(it);
  Net.sendSnap({
    elapsed, raidTime, kills, boxes: boxesSearched, lootTotal: Math.round(lootValue), items: sendItems,
    keys: { red: keyCards.red, blue: keyCards.blue },
    doors: lockedDoors().map(w => w.open ? 1 : 0),
    alarm: Math.round(alarm * 10) / 10,
    extract: {
      zone: extractZone ? { x: extractZone.x, y: extractZone.y, r: extractZone.r, name: extractZone.name } : null,
      progress: extractProgress
    },
    players,
    enemies: enemies.filter(e => !e.dead).map(e => ({
      x: Math.round(e.x * 10) / 10, y: Math.round(e.y * 10) / 10, angle: e.angle,
      type: e.type, hp: e.hp, maxHp: e.def.hp, armor: e.armor,
      state: e.state, spotted: e.spotted, laser: e.laser
    })),
    bullets: bullets.map(b => ({
      x: Math.round(b.x), y: Math.round(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy),
      life: b.life, maxLife: b.maxLife, color: b.color, width: b.width
    })),
    loot: world.lootSpots.map(c => [c.searched ? 1 : 0, Math.round(c.progress * 100) / 100]),
    barrels: world.barrels.map(b => b.dead ? 1 : 0),
    smokes: smokes.map(s => ({ x: s.x, y: s.y, r: s.r, life: s.life, maxLife: s.maxLife })),
    pickups: pickups.map(it => ({ x: it.x, y: it.y, kind: it.kind, value: it.value, name: it.name })),
    ev: netEvents.splice(0)
  });
}

function applySnapshot(msg) {
  elapsed = msg.elapsed || elapsed;
  raidTime = msg.raidTime !== undefined ? msg.raidTime : raidTime;
  kills = msg.kills || 0;
  boxesSearched = msg.boxes || 0;
  // loot 为容器状态数组；物资总价使用独立字段 lootTotal（兼容旧字段名）
  const lootNum = typeof msg.lootTotal === 'number' ? msg.lootTotal : (typeof msg.loot === 'number' ? msg.loot : lootValue);
  lootValue = lootNum || 0;
  lootItems = msg.items || [];
  extractZone = msg.extract && msg.extract.zone ? msg.extract.zone : null;
  extractProgress = msg.extract ? msg.extract.progress : 0;

  if (Array.isArray(msg.loot)) msg.loot.forEach((v, i) => {
    const c = world.lootSpots[i];
    if (c) { c.searched = !!v[0]; c.progress = v[1] || 0; }
  });
  // 门禁卡 / 密室门 / 全区警戒（M5）
  if (msg.keys) {
    keyCards = {
      red: Math.max(0, Math.floor(Number(msg.keys.red) || 0)),
      blue: Math.max(0, Math.floor(Number(msg.keys.blue) || 0))
    };
  }
  if (Array.isArray(msg.doors)) {
    let di = 0;
    for (const w of world.walls) {
      if (!w.lock) continue;
      w.open = di < msg.doors.length ? !!msg.doors[di] : w.open;
      di++;
    }
  }
  alarm = typeof msg.alarm === 'number' ? Math.max(0, msg.alarm) : 0;
  if (msg.barrels) msg.barrels.forEach((v, i) => { if (world.barrels[i]) world.barrels[i].dead = !!v; });
  smokes = (msg.smokes || []).map(s => Object.assign({}, s));
  pickups = (msg.pickups || []).map(it => Object.assign({ life: 90 }, it));
  enemies = (msg.enemies || []).map(e => ({
    x: e.x, y: e.y, angle: e.angle, type: e.type, hp: e.hp, maxHp: e.maxHp, armor: e.armor,
    state: e.state, spotted: e.spotted, laser: e.laser,
    r: (ENEMY_TYPES[e.type] || ENEMY_TYPES.scav).radius,
    def: ENEMY_TYPES[e.type] || ENEMY_TYPES.scav, dead: false, hitFlash: 0
  }));
  bullets = (msg.bullets || []).map(b => Object.assign({ owner: 'enemy' }, b));
  teammates = (msg.players || []).filter(p => p.id !== Net.id);

  const own = (msg.players || []).find(p => p.id === Net.id);
  if (own) {
    const d = dist(player.x, player.y, own.x, own.y);
    if (d > 90) { player.x = own.x; player.y = own.y; }
    else { player.x = lerp(player.x, own.x, 0.35); player.y = lerp(player.y, own.y, 0.35); }
    player.vx = own.vx || 0; player.vy = own.vy || 0;
    player.alive = !!own.alive;
    player.downed = !!own.downed;
    player.downTimer = own.downTimer || 0;
    player.reviveProgress = own.reviveProgress || 0;
    player.invuln = own.invuln || 0;
    player.hp = own.hp; player.maxHp = own.maxHp; player.armor = own.armor; player.maxArmor = own.maxArmor;
    player.stamina = own.stamina;
    player.op = OPERATORS.find(o => o.id === own.opId) || player.op;
    player.active = own.active;
    player.primary = makeWeapon(WEAPONS[own.weaponId] || WEAPONS.m4a1);
    player.primary.mag = own.mag; player.primary.reserve = own.reserve;
    player.grenades = own.grenades; player.smokes = own.smokes; player.medkits = own.medkits;
    player.flashlight = own.flashlight; player.crouching = own.crouching; player.sprinting = own.sprinting;
    player.ads = own.ads; player.healTimer = own.healTimer; player.reloadTimer = own.reloadTimer; player.reloadTotal = own.reloadTotal;
    player.reloadTimer = own.reloadTimer;
  }
  handleEvents(msg.ev || []);
}

function handleEvents(evs) {
  for (const ev of evs) {
    switch (ev.t) {
      case 'shot':
        SFX.shot(ev.w || 'm4a1', 0.45);
        if (dist(ev.x, ev.y, player.x, player.y) < 600) cam.shake = Math.max(cam.shake, 1.4);
        for (let i = 0; i < 4; i++) {
          const a = ev.angle + rand(-0.4, 0.4);
          addParticle(ev.x, ev.y, Math.cos(a) * rand(60, 180), Math.sin(a) * rand(60, 180), 0.09, rand(2, 4), '#ffd98a');
        }
        break;
      case 'enemyshot':
        if (dist(ev.x, ev.y, player.x, player.y) < 900) SFX.enemyShot(0.35);
        break;
      case 'hit': SFX.hit(); hitMarker = 0.14; break;
      case 'kill': SFX.kill(); toast(ev.text, 'kill'); break;
      case 'toast': toast(ev.text, ev.kind || ''); break;
      case 'down': toast(ev.name + ' 已阵亡', 'warn'); break;
      case 'downed': toast(ev.name + ' 倒地！靠近按住 E 救援', 'warn'); break;
      case 'revive': toast(ev.name + ' 已被扶起', 'loot'); SFX.loot(); break;
      case 'door': toast(ev.text, 'loot'); SFX.ui(); break;
      case 'bossdown':
        toast(ev.text, 'kill');
        SFX.kill();
        if (typeof ev.alarm === 'number') alarm = ev.alarm;
        cam.shake = Math.max(cam.shake, 10);
        break;
      case 'ping': {
        const isOwn = ev.by === Net.id;
        const existed = pings.some(q => q.pid === ev.pid);
        addPing(ev.x, ev.y, ev.kind, ev.by, ev.name, ev.pid);
        if (!existed && !isOwn) SFX.ui();
        break;
      }
      case 'smoke': SFX.smoke(); toast(ev.text); break;
      case 'explode':
        SFX.explosion();
        cam.shake = Math.max(cam.shake, clamp(16 - dist(ev.x, ev.y, player.x, player.y) / 60, 0, 16));
        addDecal(ev.x, ev.y, ev.r * 0.55, 'rgba(12,10,8,0.62)');
        for (let i = 0; i < 42; i++) {
          const a = rand(0, Math.PI * 2), s = rand(40, 300);
          addParticle(ev.x, ev.y, Math.cos(a) * s, Math.sin(a) * s, rand(0.25, 0.75), rand(2, 7),
            Math.random() < 0.55 ? '#ff9c43' : '#55504a', Math.random() < 0.4 ? 'smoke' : 'dot');
        }
        break;
    }
  }
}

function handleHostInput(msg) {
  if (netMode !== 'host' || state !== 'playing') return;
  const gp = teammates.find(t => t.id === msg.from);
  if (!gp) return;
  gp.input = {
    mx: clamp(msg.mv ? msg.mv.mx : 0, -1, 1),
    my: clamp(msg.mv ? msg.mv.my : 0, -1, 1),
    aim: Number.isFinite(msg.aim) ? msg.aim : gp.angle,
    sprint: !!msg.sprint, crouch: !!msg.crouch, ads: !!msg.ads,
    fire: !!msg.fire, search: !!msg.search
  };
  if (msg.actions && msg.actions.length) {
    gp.actions = gp.actions || [];
    gp.actions.push(...msg.actions.slice(0, 6));
  }
}

/* ============================================================
   静态地图预渲染
   ============================================================ */
function prerenderMap() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = WORLD.w;
  bgCanvas.height = WORLD.h;
  const g = bgCanvas.getContext('2d');
  g.fillStyle = '#171e1d';
  g.fillRect(0, 0, WORLD.w, WORLD.h);

  // 区域地板
  for (const z of world.zones) {
    g.fillStyle = z.floor;
    g.fillRect(z.x, z.y, z.w, z.h);
    g.strokeStyle = 'rgba(120,145,138,0.16)';
    g.lineWidth = 2;
    g.strokeRect(z.x, z.y, z.w, z.h);
    g.fillStyle = 'rgba(210,225,215,0.09)';
    g.font = 'bold 34px sans-serif';
    g.fillText(z.label, z.x + 22, z.y + 48);
  }

  // 地面网格与磨损细节（确定性伪随机）
  g.strokeStyle = 'rgba(255,255,255,0.018)';
  g.lineWidth = 1;
  for (let x = 0; x < WORLD.w; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, WORLD.h); g.stroke(); }
  for (let y = 0; y < WORLD.h; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(WORLD.w, y); g.stroke(); }
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 260; i++) {
    const x = rnd() * WORLD.w, y = rnd() * WORLD.h, r = 5 + rnd() * 28;
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(190,180,150,0.03)';
    g.beginPath(); g.ellipse(x, y, r, r * 0.55, rnd() * 3, 0, Math.PI * 2); g.fill();
  }

  // 撤离点地面涂装
  [CONFIG.extractA, CONFIG.extractB].forEach((z, idx) => {
    g.strokeStyle = 'rgba(77,210,154,0.5)';
    g.lineWidth = 4;
    g.setLineDash([14, 9]);
    g.beginPath(); g.arc(z.x, z.y, z.r, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(77,210,154,0.07)';
    g.beginPath(); g.arc(z.x, z.y, z.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(120,235,185,0.55)';
    g.font = 'bold 18px monospace';
    g.textAlign = 'center';
    g.fillText('EXTRACT ' + (idx === 0 ? 'A' : 'B'), z.x, z.y - 6);
    g.font = '13px sans-serif';
    g.fillText(z.name, z.x, z.y + 16);
    g.textAlign = 'left';
  });

  // 墙体与掩体（门禁为动态绘制，不写入静态底图）
  for (const w of world.walls) {
    if (w.lock) continue;
    drawWall(g, w);
  }
}

// 动态绘制门禁（关闭时为带警示条的门板，开启后仅保留虚框）
function drawDoors(g) {
  for (const w of world.walls) {
    if (!w.lock) continue;
    const col = w.lock === 'red' ? '#e25649' : '#5aa9e6';
    if (w.open) {
      g.save();
      g.strokeStyle = 'rgba(120,210,170,0.55)'; g.lineWidth = 2; g.setLineDash([6, 5]);
      g.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
      g.setLineDash([]);
      g.restore();
      continue;
    }
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 8;
    g.fillStyle = '#3a4448'; g.fillRect(w.x, w.y, w.w, w.h);
    g.shadowColor = 'transparent';
    g.globalAlpha = 0.85; g.fillStyle = col;
    for (let i = 0; i < 4; i++) g.fillRect(w.x + 6 + i * 16, w.y + 3, 8, w.h - 6);
    g.globalAlpha = 1;
    g.strokeStyle = col; g.lineWidth = 2; g.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    g.fillStyle = col;
    g.beginPath(); g.arc(w.x + w.w / 2, w.y + w.h / 2, 4, 0, Math.PI * 2); g.fill();
    g.restore();
    g.fillStyle = col; g.font = 'bold 11px sans-serif'; g.textAlign = 'center';
    g.fillText((w.lock === 'red' ? '红卡门禁' : '蓝卡门禁'), w.x + w.w / 2, w.y - 8);
    g.textAlign = 'left';
  }
}

function drawWall(g, w) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.5)';
  g.shadowBlur = 10; g.shadowOffsetX = 4; g.shadowOffsetY = 5;
  if (w.type === 'container') {
    g.fillStyle = w.color || '#6d7c5f';
    g.fillRect(w.x, w.y, w.w, w.h);
    g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2;
    g.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = 1;
    for (let x = w.x + 12; x < w.x + w.w - 6; x += 14) {
      g.beginPath(); g.moveTo(x, w.y + 5); g.lineTo(x, w.y + w.h - 5); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(w.x, w.y, 12, w.h); g.fillRect(w.x + w.w - 12, w.y, 12, w.h);
  } else if (w.type === 'crate') {
    g.fillStyle = '#6a593d'; g.fillRect(w.x, w.y, w.w, w.h);
    g.shadowColor = 'transparent';
    g.strokeStyle = '#3d3323'; g.lineWidth = 3; g.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    g.strokeStyle = 'rgba(215,190,140,0.25)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(w.x + 6, w.y + 6); g.lineTo(w.x + w.w - 6, w.y + w.h - 6);
    g.moveTo(w.x + w.w - 6, w.y + 6); g.lineTo(w.x + 6, w.y + w.h - 6); g.stroke();
  } else if (w.type === 'sandbag') {
    const horiz = w.w >= w.h;
    const n = Math.max(2, Math.floor((horiz ? w.w : w.h) / 28));
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? '#7b7657' : '#888263';
      if (horiz) {
        g.beginPath(); g.ellipse(w.x + 14 + i * ((w.w - 28) / Math.max(1, n - 1)), w.y + w.h / 2, 16, w.h / 2 + 1, 0, 0, Math.PI * 2); g.fill();
      } else {
        g.beginPath(); g.ellipse(w.x + w.w / 2, w.y + 14 + i * ((w.h - 28) / Math.max(1, n - 1)), w.w / 2 + 1, 16, 0, 0, Math.PI * 2); g.fill();
      }
    }
    g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1;
    g.strokeRect(w.x, w.y, w.w, w.h);
  } else if (w.type === 'vehicle') {
    g.fillStyle = w.color || '#5a6a70';
    g.beginPath(); g.roundRect(w.x, w.y, w.w, w.h, 12); g.fill();
    g.shadowColor = 'transparent';
    g.fillStyle = '#223034';
    if (w.w > w.h) {
      g.fillRect(w.x + w.w * 0.62, w.y + 9, w.w * 0.24, w.h - 18);
      g.fillStyle = '#1a2225';
      g.fillRect(w.x + 22, w.y - 4, 30, 7); g.fillRect(w.x + 22, w.y + w.h - 3, 30, 7);
      g.fillRect(w.x + w.w - 52, w.y - 4, 30, 7); g.fillRect(w.x + w.w - 52, w.y + w.h - 3, 30, 7);
    } else {
      g.fillRect(w.x + 9, w.y + w.h * 0.62, w.w - 18, w.h * 0.24);
    }
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(w.x + 4, w.y + 4, w.w - 8, w.h - 8, 9); g.stroke();
  } else {
    g.fillStyle = w.type === 'boundary' ? '#2c3536' : '#414d4f';
    g.fillRect(w.x, w.y, w.w, w.h);
    g.shadowColor = 'transparent';
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(w.x, w.y, w.w, Math.min(4, w.h));
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2;
    g.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
  }
  g.restore();
}

/* ============================================================
   渲染
   ============================================================ */
function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#101615';
  ctx.fillRect(0, 0, viewW, viewH);
  if (state === 'lobby') return;

  const sx = clamp(cam.x - 20, 0, WORLD.w);
  const sy = clamp(cam.y - 20, 0, WORLD.h);
  const sw = clamp(viewW + 40, 1, WORLD.w - sx);
  const sh = clamp(viewH + 40, 1, WORLD.h - sy);
  const shakeX = cam.shake > 0 ? rand(-cam.shake, cam.shake) : 0;
  const shakeY = cam.shake > 0 ? rand(-cam.shake, cam.shake) : 0;

  ctx.save();
  ctx.translate(-cam.x + shakeX, -cam.y + shakeY);

  ctx.drawImage(bgCanvas, sx, sy, sw, sh, sx, sy, sw, sh);

  // 门禁（动态：开启后不阻挡）
  drawDoors(ctx);

  // 地面痕迹
  for (const d of decals) {
    ctx.fillStyle = d.color;
    ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
  }

  // 撤离点动态烟雾与脉冲
  const t = performance.now() / 1000;
  [CONFIG.extractA, CONFIG.extractB].forEach((z, idx) => {
    const open = elapsed >= z.openAt;
    if (!open) return;
    const pulse = 0.5 + Math.sin(t * 3 + idx) * 0.2;
    ctx.strokeStyle = 'rgba(77,210,154,' + pulse + ')';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r + Math.sin(t * 2) * 4, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = t * 0.5 + i * Math.PI / 4;
      const px = z.x + Math.cos(a) * (z.r * 0.55);
      const py = z.y + Math.sin(a) * (z.r * 0.55);
      const grd = ctx.createRadialGradient(px, py, 2, px, py, 30);
      grd.addColorStop(0, 'rgba(100,235,180,0.22)');
      grd.addColorStop(1, 'rgba(100,235,180,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(px, py, 30, 0, Math.PI * 2); ctx.fill();
    }
  });

  // 物资容器
  for (const c of world.lootSpots) {
    ctx.save();
    if (!c.searched) {
      const glow = 0.18 + Math.sin(t * 2.5 + c.x * 0.01) * 0.08;
      ctx.fillStyle = c.cfg.color;
      ctx.globalAlpha = glow;
      ctx.beginPath(); ctx.arc(c.x, c.y, 26, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.translate(c.x, c.y);
    ctx.fillStyle = c.searched ? '#2c3533' : '#3a4440';
    ctx.strokeStyle = c.searched ? '#46524f' : c.cfg.color;
    ctx.lineWidth = 2;
    ctx.fillRect(-15, -12, 30, 24);
    ctx.strokeRect(-15, -12, 30, 24);
    ctx.fillStyle = c.searched ? '#5c6965' : c.cfg.color;
    ctx.fillRect(-15, -12, 30, 5);
    if (c.type === 'safe') {
      ctx.beginPath(); ctx.arc(0, 2, 5, 0, Math.PI * 2); ctx.stroke();
    } else if (c.type === 'intel') {
      ctx.fillStyle = '#69c7d0'; ctx.fillRect(-6, -3, 12, 8);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(-10, 0, 20, 3);
    }
    if (!c.searched && c.progress > 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(-17, -22, 34, 4);
      ctx.fillStyle = '#e6b35a'; ctx.fillRect(-17, -22, 34 * c.progress, 4);
    }
    ctx.restore();
  }

  // 油桶
  for (const b of world.barrels) {
    if (b.dead) continue;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.fillStyle = '#a83b32';
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e6b35a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, b.r - 4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
    ctx.fillText('!', 0, 4);
    ctx.restore();
  }

  // 掉落物
  for (const it of pickups) {
    ctx.save();
    ctx.translate(it.x, it.y);
    const pkCol = it.kind === 'cash' ? '#e6b35a'
      : it.kind === 'med' ? '#4dd29a'
      : it.kind === 'key' ? '#ff6f61'
      : it.kind === 'item' ? '#c99bff'
      : '#78b8d8';
    ctx.fillStyle = pkCol;
    ctx.globalAlpha = 0.7 + Math.sin(t * 5) * 0.25;
    ctx.beginPath(); ctx.arc(0, 0, it.kind === 'item' || it.kind === 'key' ? 8 : 6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.stroke();
    if (it.kind === 'key' || it.kind === 'item') {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // 烟雾云
  for (const s of smokes) {
    const a = clamp(s.life / 1.5, 0, 1) * 0.62;
    const grd = ctx.createRadialGradient(s.x, s.y, s.r * 0.15, s.x, s.y, s.r);
    grd.addColorStop(0, 'rgba(190,200,195,' + (a * 0.95) + ')');
    grd.addColorStop(0.65, 'rgba(150,162,157,' + (a * 0.7) + ')');
    grd.addColorStop(1, 'rgba(130,140,135,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }

  // 敌人
  for (const e of enemies) {
    if (e.dead) continue;
    ctx.save();
    ctx.translate(e.x, e.y);
    // 视野/警戒扇形
    if (e.spotted > 0 || dist(e.x, e.y, player.x, player.y) < player.op.scanRange) {
      ctx.fillStyle = e.state === 'combat' ? 'rgba(226,86,73,0.08)' : 'rgba(230,179,90,0.05)';
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.arc(0, 0, Math.min(140, e.def.sight * 0.35), e.angle - 0.42, e.angle + 0.42);
      ctx.closePath(); ctx.fill();
    }
    // 狙击激光
    if (e.laser > 0) {
      ctx.strokeStyle = 'rgba(255,60,50,0.8)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(Math.cos(e.angle) * 16, Math.sin(e.angle) * 16);
      ctx.lineTo(Math.cos(e.angle) * 640, Math.sin(e.angle) * 640); ctx.stroke();
    }
    ctx.rotate(e.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(-2, 4, e.r, e.r * 0.85, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.def.color;
    ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = e.armor > 0 ? '#3d5460' : '#3b3532';
    ctx.fillRect(-4, -e.r * 0.65, 10, e.r * 1.3);
    ctx.fillStyle = '#222a2c';
    ctx.fillRect(6, -2.5, 22, 5);
    ctx.restore();

    // Boss 外圈与名号
    if (e.type === 'boss') {
      ctx.strokeStyle = 'rgba(240,180,90,0.75)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#f0b45a'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('大坝指挥官', e.x, e.y - e.r - 22);
      ctx.textAlign = 'left';
    }
    // 血条与状态
    if (e.hp < e.def.hp || e.state === 'combat' || e.type === 'boss') {
      const bw = e.type === 'boss' ? 52 : 32;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - bw / 2, e.y - e.r - 12, bw, 4);
      ctx.fillStyle = e.type === 'boss' ? '#f0b45a' : '#e25649';
      ctx.fillRect(e.x - bw / 2, e.y - e.r - 12, bw * clamp(e.hp / e.def.hp, 0, 1), 4);
    }
    if (e.state === 'suspicious' || (e.state === 'combat' && e.spotted > 0)) {
      ctx.fillStyle = e.state === 'combat' ? '#e25649' : '#e6b35a';
      ctx.font = 'bold 15px monospace'; ctx.textAlign = 'center';
      ctx.fillText(e.state === 'combat' ? '!' : '?', e.x, e.y - e.r - 17);
      ctx.textAlign = 'left';
    }
  }

  // 玩家
  const p = player;
  ctx.save();
  ctx.translate(p.x, p.y);
  // 手电光锥
  if (p.flashlight) {
    ctx.save();
    ctx.rotate(p.angle);
    const grd = ctx.createRadialGradient(20, 0, 10, 20, 0, 330);
    grd.addColorStop(0, 'rgba(255,235,180,0.22)');
    grd.addColorStop(0.5, 'rgba(255,230,170,0.08)');
    grd.addColorStop(1, 'rgba(255,230,170,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 330, -0.34, 0.34); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.rotate(p.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath(); ctx.ellipse(-2, 4, p.r + 2, p.r, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4b6b5c';
  ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8fd0ae'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#263b36';
  ctx.fillRect(-5, -10, 11, 20);
  ctx.fillStyle = '#1a2224';
  ctx.fillRect(6, -2.5, currentWeapon().id === 'awm' ? 34 : 24, 5);
  if (p.ads) {
    ctx.strokeStyle = 'rgba(110,220,170,0.7)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(260, 0); ctx.stroke();
  }
  ctx.restore();

  // 倒地玩家：红色脉冲圈与提示
  if (p.downed) {
    const pulse = 0.55 + Math.sin(t * 6) * 0.35;
    ctx.save();
    ctx.strokeStyle = 'rgba(226,86,73,' + pulse + ')'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, 30 + Math.sin(t * 4) * 4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffb0a6'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('倒地 ' + Math.ceil(p.downTimer || 0) + 's', p.x, p.y - 38);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  // 联机队友
  for (const tm of teammates) {
    if (!tm || tm.alive === false) continue;
    if (tm.downed) {
      const pulse = 0.55 + Math.sin(t * 6) * 0.35;
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#5a2a26';
      ctx.beginPath(); ctx.arc(tm.x, tm.y, CONFIG.playerRadius, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e25649'; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(226,86,73,' + pulse + ')'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(tm.x, tm.y, 28 + Math.sin(t * 4) * 3, 0, Math.PI * 2); ctx.stroke();
      // 倒地剩余时间条
      const left = clamp((tm.downTimer || 0) / CONFIG.downTimer, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(tm.x - 20, tm.y - 34, 40, 5);
      ctx.fillStyle = '#e25649'; ctx.fillRect(tm.x - 20, tm.y - 34, 40 * left, 5);
      // 救援进度
      if ((tm.reviveProgress || 0) > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(tm.x - 20, tm.y + 26, 40, 5);
        ctx.fillStyle = '#4dd29a'; ctx.fillRect(tm.x - 20, tm.y + 26, 40 * clamp(tm.reviveProgress, 0, 1), 5);
      }
      ctx.fillStyle = '#ffb0a6'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText((tm.name || '队友') + ' 倒地 ' + Math.ceil(tm.downTimer || 0) + 's', tm.x, tm.y - 40);
      ctx.textAlign = 'left';
      ctx.restore();
      continue;
    }
    const tw = tm.active === 'secondary' ? PISTOL : (WEAPONS[tm.weaponId] || (tm.primary ? tm.primary : WEAPONS.m4a1));
    ctx.save();
    ctx.translate(tm.x, tm.y);
    if (tm.flashlight) {
      ctx.save(); ctx.rotate(tm.angle || 0);
      const grd = ctx.createRadialGradient(20, 0, 10, 20, 0, 280);
      grd.addColorStop(0, 'rgba(180,230,255,0.16)');
      grd.addColorStop(1, 'rgba(180,230,255,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 280, -0.3, 0.3); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.rotate(tm.angle || 0);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(-2, 4, CONFIG.playerRadius + 2, CONFIG.playerRadius, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d6a79';
    ctx.beginPath(); ctx.arc(0, 0, CONFIG.playerRadius, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#79d2e0'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#1e333b'; ctx.fillRect(-5, -10, 11, 20);
    ctx.fillStyle = '#1a2224'; ctx.fillRect(6, -2.5, tw.id === 'awm' ? 34 : 24, 5);
    ctx.restore();
    ctx.fillStyle = '#79d2e0'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(tm.name || '队友', tm.x, tm.y - 26);
    if (tm.hp < (tm.maxHp || 100)) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(tm.x - 16, tm.y - 24, 32, 4);
      ctx.fillStyle = '#69c7d0'; ctx.fillRect(tm.x - 16, tm.y - 24, 32 * clamp(tm.hp / (tm.maxHp || 100), 0, 1), 4);
    }
    ctx.textAlign = 'left';
  }

  // 子弹拖尾
  for (const b of bullets) {
    const tail = 0.028;
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width;
    ctx.globalAlpha = clamp(b.life / b.maxLife * 1.5, 0.15, 1);
    ctx.beginPath();
    ctx.moveTo(b.x - b.vx * tail, b.y - b.vy * tail);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 投掷物
  for (const pr of projectiles) {
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(pr.spin);
    ctx.fillStyle = pr.kind === 'grenade' ? '#6e7b56' : '#7a9aa4';
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
    if (pr.kind === 'grenade' && Math.sin(t * 28) > 0) {
      ctx.fillStyle = '#ff5a4a'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // 粒子
  for (const pt of particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.globalAlpha = pt.kind === 'smoke' ? a * 0.5 : a;
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * (pt.kind === 'smoke' ? (1.6 - a * 0.6) : 1), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 战术标记
  drawPings(ctx);

  // 战区暗角光照
  const light = ctx.createRadialGradient(p.x, p.y, 120, p.x, p.y, 640);
  light.addColorStop(0, 'rgba(0,0,0,0)');
  light.addColorStop(1, 'rgba(4,9,10,0.42)');
  ctx.fillStyle = light;
  ctx.fillRect(cam.x - 30, cam.y - 30, viewW + 60, viewH + 60);

  ctx.restore();

  // 准星（屏幕坐标）
  const cx = mouse.x, cy = mouse.y;
  const gap = 6 + player.recoil * 160 + (player.ads ? -3 : 0) + (player.sprinting ? 8 : 0);
  ctx.save();
  ctx.strokeStyle = hitMarker > 0 ? '#ff6b5a' : 'rgba(230,240,235,0.85)';
  ctx.lineWidth = 1.5;
  const seg = 7;
  [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(cx + dx * gap, cy + dy * gap);
    ctx.lineTo(cx + dx * (gap + seg), cy + dy * (gap + seg));
    ctx.stroke();
  });
  ctx.fillStyle = hitMarker > 0 ? '#ff6b5a' : '#e6b35a';
  ctx.fillRect(cx - 1, cy - 1, 2, 2);
  if (hitMarker > 0) {
    ctx.strokeStyle = '#ff6b5a'; ctx.lineWidth = 2;
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 5, cy + dy * 5);
      ctx.lineTo(cx + dx * 11, cy + dy * 11);
      ctx.stroke();
    });
  }
  ctx.restore();
}

/* ============================================================
   战术标记绘制（世界层 / 小地图与战术地图）
   ============================================================ */
function drawPings(g) {
  if (!pings.length) return;
  for (const pg of pings) {
    const st = PING_STYLE[pg.kind] || PING_STYLE.care;
    const age = pg.maxLife - pg.life;
    const fade = clamp(pg.life / 0.55, 0, 1);
    const intro = clamp(age / 0.22, 0, 1);
    const pulse = (age % 0.9) / 0.9;
    g.save();
    // 扩散波纹
    g.strokeStyle = st.color;
    g.lineWidth = 2.5;
    g.globalAlpha = fade * (1 - pulse) * 0.8;
    g.beginPath(); g.arc(pg.x, pg.y, 14 + pulse * 42, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = fade;
    // 固定细环
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(pg.x, pg.y, 17, 0, Math.PI * 2); g.stroke();
    // 中心菱形
    const s = Math.max(0.5, 6 * intro);
    g.fillStyle = st.color;
    g.beginPath();
    g.moveTo(pg.x, pg.y - s * 1.5); g.lineTo(pg.x + s, pg.y); g.lineTo(pg.x, pg.y + s * 1.5); g.lineTo(pg.x - s, pg.y);
    g.closePath(); g.fill();
    // 顶部指针
    const ty = pg.y - 30 - (1 - intro) * 10;
    g.beginPath(); g.moveTo(pg.x, ty + 9); g.lineTo(pg.x - 6, ty); g.lineTo(pg.x + 6, ty); g.closePath(); g.fill();
    // 标签
    const label = st.label + (pg.name ? ' · ' + pg.name : '');
    g.font = 'bold 12px sans-serif';
    g.textAlign = 'center';
    const tw = (g.measureText ? g.measureText(label).width : label.length * 12) + 14;
    const lx = clamp(pg.x - tw / 2, 4, Math.max(4, WORLD.w - tw - 4));
    const ly = ty - 24;
    g.fillStyle = 'rgba(8,14,14,0.78)';
    g.beginPath();
    if (g.roundRect) g.roundRect(lx, ly, tw, 18, 5); else g.rect(lx, ly, tw, 18);
    g.fill();
    g.strokeStyle = st.color; g.lineWidth = 1; g.stroke();
    g.fillStyle = st.color;
    g.fillText(label, lx + tw / 2, ly + 13);
    g.textAlign = 'left';
    g.restore();
  }
}

function drawMapPings(g, sx, sy, detailed) {
  if (!pings.length) return;
  for (const pg of pings) {
    const st = PING_STYLE[pg.kind] || PING_STYLE.care;
    const age = pg.maxLife - pg.life;
    const fade = clamp(pg.life / 0.55, 0, 1);
    const pulse = (age % 0.9) / 0.9;
    const px = pg.x * sx, py = pg.y * sy;
    g.save();
    g.globalAlpha = fade;
    g.strokeStyle = st.color;
    g.lineWidth = detailed ? 2 : 1.2;
    g.beginPath(); g.arc(px, py, (detailed ? 6 : 4) + pulse * (detailed ? 13 : 7), 0, Math.PI * 2); g.stroke();
    g.fillStyle = st.color;
    g.beginPath(); g.arc(px, py, detailed ? 3.5 : 2.2, 0, Math.PI * 2); g.fill();
    g.restore();
  }
}

/* ============================================================
   小地图 / 战术地图
   ============================================================ */
function drawMapTo(g, w, h, detailed) {
  const sx = w / WORLD.w, sy = h / WORLD.h;
  g.fillStyle = '#121b1a'; g.fillRect(0, 0, w, h);
  for (const z of world.zones) {
    g.fillStyle = '#1e2a28';
    g.fillRect(z.x * sx, z.y * sy, z.w * sx, z.h * sy);
    if (detailed) {
      g.fillStyle = 'rgba(200,215,210,0.35)';
      g.font = 'bold 11px sans-serif';
      g.fillText(z.label, z.x * sx + 6, z.y * sy + 16);
    }
  }
  for (const wall of world.walls) {
    if (wall.lock && wall.open) continue;   // 已开启的门禁不再显示
    g.fillStyle = wall.lock
      ? (wall.lock === 'red' ? '#e25649' : '#5aa9e6')
      : (wall.type === 'container' ? '#5b6a58' : (wall.type === 'vehicle' ? '#4e5c60' : '#3a484a'));
    g.fillRect(wall.x * sx, wall.y * sy, Math.max(1, wall.w * sx), Math.max(1, wall.h * sy));
  }
  [CONFIG.extractA, CONFIG.extractB].forEach(z => {
    if (elapsed < z.openAt) return;
    g.strokeStyle = '#4dd29a'; g.lineWidth = detailed ? 2 : 1.2;
    g.beginPath(); g.arc(z.x * sx, z.y * sy, z.r * sx, 0, Math.PI * 2); g.stroke();
    if (detailed) { g.fillStyle = '#4dd29a'; g.font = '10px sans-serif'; g.fillText(z.name, z.x * sx - 24, z.y * sy - z.r * sy - 4); }
  });
  for (const c of world.lootSpots) {
    if (c.searched) continue;
    g.fillStyle = c.cfg.color;
    g.fillRect(c.x * sx - 2, c.y * sy - 2, detailed ? 5 : 3, detailed ? 5 : 3);
  }
  for (const e of enemies) {
    if (e.dead) continue;
    if (e.spotted > 0 || dist(player.x, player.y, e.x, e.y) < player.op.scanRange) {
      g.fillStyle = '#e25649';
      g.beginPath(); g.arc(e.x * sx, e.y * sy, detailed ? 4 : 2.5, 0, Math.PI * 2); g.fill();
    }
  }
  // 队友（倒地队友以红色闪烁标记）
  for (const tm of teammates) {
    if (!tm || tm.alive === false) continue;
    if (tm.downed) {
      g.fillStyle = (performance.now() / 300 | 0) % 2 ? '#ff8f84' : '#e25649';
      g.beginPath(); g.arc(tm.x * sx, tm.y * sy, detailed ? 5 : 3.2, 0, Math.PI * 2); g.fill();
      if (detailed) {
        g.fillStyle = '#ff8f84'; g.font = 'bold 10px sans-serif';
        g.fillText('倒地 ' + Math.ceil(tm.downTimer || 0) + 's', tm.x * sx + 7, tm.y * sy + 3);
      }
      continue;
    }
    g.fillStyle = '#79d2e0';
    g.beginPath(); g.arc(tm.x * sx, tm.y * sy, detailed ? 4 : 2.5, 0, Math.PI * 2); g.fill();
  }
  // 战术标记
  drawMapPings(g, sx, sy, detailed);
  // 玩家
  const px = player.x * sx, py = player.y * sy;
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.beginPath(); g.moveTo(px, py); g.arc(px, py, detailed ? 52 : 22, player.angle - 0.45, player.angle + 0.45); g.closePath(); g.fill();
  g.save(); g.translate(px, py); g.rotate(player.angle);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(7, 0); g.lineTo(-5, -4.5); g.lineTo(-5, 4.5); g.closePath(); g.fill();
  g.restore();
}

function drawMinimap() {
  drawMapTo(mctx, minimap.width, minimap.height, false);
}
function drawTacticalMap() {
  drawMapTo(tctx, tacCanvas.width, tacCanvas.height, true);
}

/* ============================================================
   输入
   ============================================================ */
function resize() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(viewW * dpr);
  canvas.height = Math.floor(viewH * dpr);
}
window.addEventListener('resize', resize);

function toggleMute() {
  SFX.muted = !SFX.muted;
  toast(SFX.muted ? '音效已静音' : '音效已开启');
}

window.addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'KeyN') { toggleMute(); return; }
  if (state !== 'playing') {
    if (e.code === 'Escape') {
      if (WH.open) closeWarehouse();
      else if (state === 'paused') resumeGame();
    }
    return;
  }
  switch (e.code) {
    case 'Escape':
      if (netMode !== 'solo') toast('联机行动中无法暂停', 'warn');
      else pauseGame();
      break;
    case 'Tab':
      tacOpen = !tacOpen;
      UI.tacticalMap.classList.toggle('hidden', !tacOpen);
      if (tacOpen) drawTacticalMap();
      break;
    case 'KeyM': pingAt(mouse.worldX, mouse.worldY); break;
    case 'KeyR': if (netMode === 'guest') inputQueue.push('reload'); else startReload(); break;
    case 'KeyG': if (netMode === 'guest') inputQueue.push('grenade'); else throwProjectile('grenade'); break;
    case 'KeyQ': if (netMode === 'guest') inputQueue.push('smoke'); else throwProjectile('smoke'); break;
    case 'KeyH':
      if (netMode === 'guest') inputQueue.push('med');
      else if (player.medkits > 0 && player.hp < player.maxHp && player.healTimer <= 0) {
        player.medkits--; player.healTimer = player.healTotal;
        toast('正在使用医疗包…');
      } else if (player.medkits <= 0) toast('医疗包已用尽', 'warn');
      else if (player.hp >= player.maxHp) toast('生命值已满');
      break;
    case 'Digit1':
      if (netMode === 'guest') inputQueue.push('w1');
      else if (player.active !== 'primary') { player.active = 'primary'; player.reloadTimer = 0; SFX.ui(); }
      break;
    case 'Digit2':
      if (netMode === 'guest') inputQueue.push('w2');
      else if (player.active !== 'secondary') { player.active = 'secondary'; player.reloadTimer = 0; SFX.ui(); }
      break;
    case 'KeyF':
      if (netMode === 'guest') inputQueue.push('flash');
      else { player.flashlight = !player.flashlight; SFX.ui(); }
      break;
    case 'KeyV':
      if (netMode === 'guest') inputQueue.push('secure');
      else secureBest(player);
      break;
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { keys = {}; mouse.down = false; mouse.right = false; });

canvas.addEventListener('mousemove', e => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = e.clientX - rect.left;
  mouse.y = e.clientY - rect.top;
  mouse.worldX = mouse.x + cam.x;
  mouse.worldY = mouse.y + cam.y;
});
canvas.addEventListener('mousedown', e => {
  SFX.init();
  if (state !== 'playing') return;
  if (e.button === 0) mouse.down = true;
  if (e.button === 1) { e.preventDefault(); pingAt(mouse.x + cam.x, mouse.y + cam.y); return; }
  if (e.button === 2) mouse.right = true;
});
window.addEventListener('mouseup', e => {
  if (e.button === 0) mouse.down = false;
  if (e.button === 2) mouse.right = false;
});
canvas.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
canvas.addEventListener('contextmenu', e => e.preventDefault());

/* ============================================================
   流程按钮
   ============================================================ */
function pauseGame() {
  state = 'paused';
  mouse.down = false; mouse.right = false; keys = {};
  UI.pause.classList.remove('hidden');
}
function resumeGame() {
  state = 'playing';
  UI.pause.classList.add('hidden');
  lastTs = performance.now();
}
function toLobby() {
  if (netMode !== 'solo' && Net.inRoom()) Net.leaveRoom();
  netMode = 'solo';
  teammates = [];
  state = 'lobby';
  mouse.down = false; keys = {};
  UI.pause.classList.add('hidden');
  UI.result.classList.add('hidden');
  UI.hud.classList.add('hidden');
  UI.tacticalMap.classList.add('hidden');
  UI.lobby.classList.remove('hidden');
  renderLobbyCards();
  updateNetUI();
}

/* ============================================================
   仓库 / 本地档案界面
   ============================================================ */
const WH = { open: false, armedAt: 0 };

function fmtNum(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function diffName(id) {
  const d = DIFFICULTIES.find(x => x.id === id);
  return d ? d.name : '普通行动';
}
function fmtWhen(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function renderWarehouse() {
  const pf = Profile.snapshot();
  $('whFunds').textContent = fmtNum(pf.funds);
  $('whTotalEarned').textContent = fmtNum(pf.totalEarned);
  $('whRaids').textContent = pf.raids;
  $('whExtracts').textContent = pf.extracts;
  $('whFailures').textContent = pf.failures;
  $('whRate').textContent = pf.raids ? Math.round(pf.extracts / pf.raids * 100) + '%' : '0%';
  $('whKills').textContent = pf.kills;
  $('whBestLabel').textContent = pf.bestRaid ? '¥' + fmtNum(pf.bestRaid.loot) : '—';
  $('whBestLabel').title = pf.bestRaid ? (diffName(pf.bestRaid.difficulty) + ' · 击杀 ' + pf.bestRaid.kills) : '';

  $('whWeapons').innerHTML = Object.values(WEAPONS).map(w => {
    const unlocked = Profile.isUnlocked(w.id);
    const rule = Profile.unlockRule(w.id);
    const miss = unlocked ? null : Profile.missingRequirement(w.id);
    let action;
    if (unlocked) action = '<div class="wh-w-state ok">已解锁</div>';
    else if (miss) action = `<button class="btn tiny wh-unlock" data-unlock="${w.id}" disabled>${miss} · ¥${fmtNum(rule.price)}</button>`;
    else if (pf.funds < rule.price) action = `<button class="btn tiny wh-unlock" data-unlock="${w.id}" disabled>资金不足 · ¥${fmtNum(rule.price)}</button>`;
    else action = `<button class="btn tiny primary wh-unlock" data-unlock="${w.id}">解锁 ¥${fmtNum(rule.price)}</button>`;
    return `
      <div class="wh-weapon ${unlocked ? '' : 'locked'} ${sel.weapon === w.id ? 'equipped' : ''}">
        <div class="wh-w-info">
          <div class="wh-w-name">${w.name}${sel.weapon === w.id ? '<i class="wh-eq">当前主武器</i>' : ''}</div>
          <div class="wh-w-tag">${w.tag} · 伤害 ${w.dmg} · 弹匣 ${w.mag} · 射速 ${w.rpm} RPM</div>
        </div>
        ${action}
      </div>`;
  }).join('');

  const hist = $('whHistory');
  if (!pf.history.length) {
    hist.innerHTML = '<div class="empty-note">还没有行动记录，出击一次试试。</div>';
  } else {
    hist.innerHTML = pf.history.map(h => {
      const hasSecEarn = !h.success && h.earned > 0;
      const secMeta = h.secured > 0 ? ' · 安全箱 ¥' + fmtNum(h.secured) : '';
      return `
      <div class="wh-row ${h.success ? 'ok' : 'fail'}${hasSecEarn ? ' secured' : ''}">
        <span class="wh-row-tag">${h.success ? '撤离成功' : '行动失败'}</span>
        <span class="wh-row-diff">${diffName(h.difficulty)}</span>
        <span class="wh-row-when">${fmtWhen(h.at)}</span>
        <span class="wh-row-meta">击杀 ${h.kills} · 用时 ${fmtTime(h.elapsed)} · 搜刮 ${h.boxes}${secMeta}</span>
        <b>${h.earned > 0 ? '+¥' + fmtNum(h.earned) : '¥0'}</b>
      </div>`;
    }).join('');
  }
}

function openWarehouse() {
  if (state !== 'lobby') return;
  SFX.init(); SFX.ui();
  WH.open = true; WH.armedAt = 0;
  $('btnProfileReset').textContent = '清空本地存档';
  renderWarehouse();
  $('screenWarehouse').classList.remove('hidden');
}

function closeWarehouse() {
  if (!WH.open) return;
  WH.open = false;
  $('screenWarehouse').classList.add('hidden');
  renderLobbyCards();
}

function setupWarehouseUI() {
  $('btnWarehouse').addEventListener('click', openWarehouse);
  $('btnWarehouseClose').addEventListener('click', () => { SFX.ui(); closeWarehouse(); });
  $('whWeapons').addEventListener('click', e => {
    const btn = e.target.closest('[data-unlock]');
    if (!btn || btn.disabled) return;
    const id = btn.dataset.unlock;
    const res = Profile.unlock(id);
    if (!res.ok) { toast(res.reason || '无法解锁', 'warn'); return; }
    SFX.loot();
    toast('已解锁「' + WEAPONS[id].short + '」，可在配装中选用', 'loot');
    renderWarehouse();
    renderLobbyCards();
  });
  $('btnProfileReset').addEventListener('click', () => {
    const btn = $('btnProfileReset');
    const now = Date.now();
    if (!WH.armedAt || now - WH.armedAt > 4000) {
      WH.armedAt = now;
      btn.textContent = '再点一次确认清空';
      return;
    }
    WH.armedAt = 0;
    Profile.reset();
    sel.weapon = 'm4a1';
    SFX.ui();
    btn.textContent = '清空本地存档';
    toast('本地存档已清空，已恢复默认档案', 'loot');
    renderWarehouse();
    renderLobbyCards();
  });
}

/* ============================================================
   联机大厅交互
   ============================================================ */
let shareLinkSeq = 0;
const PUBLIC_SERVER = 'https://combat-extract-ops.app.workbuddy.host/?sharecode=YXAR4B4VKW';
const PUBLIC_HOST = 'combat-extract-ops.app.workbuddy.host';

function buildRoomLink(base, code) {
  const u = new URL(base, location.href);
  u.searchParams.set('room', code);
  return u.toString();
}
function isPublicServer(base) {
  try {
    const u = new URL(base, location.href);
    return u.hostname === PUBLIC_HOST && u.searchParams.has('sharecode');
  } catch (e) { return false; }
}

function copyText(text, okMsg) {
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast(okMsg);
    } catch (e) { toast(text); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast(okMsg)).catch(fallback);
  } else fallback();
}

async function refreshShareLink() {
  if (!Net.room) return;
  const seq = ++shareLinkSeq;
  const urlEl = $('shareLinkUrl'), hintEl = $('shareLinkHint');
  const code = Net.room;
  if (Net.serverBase) {
    urlEl.textContent = buildRoomLink(Net.serverBase, code);
    hintEl.textContent = isPublicServer(Net.serverBase)
      ? '公网链接 · 异地朋友打开即可直接加入房间'
      : '此链接指向已切换的服务器，朋友打开即可加入';
    return;
  }
  const params = new URLSearchParams(location.search);
  const isPublic = /^https?:$/.test(location.protocol) &&
    !['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname) &&
    params.has('sharecode');
  if (isPublic) {
    urlEl.textContent = buildRoomLink(location.href, code);
    hintEl.textContent = '朋友打开此链接即可直接加入房间（异地可用）';
    return;
  }
  try {
    const info = await fetch('/info').then(r => r.json());
    if (seq !== shareLinkSeq || !Net.room) return;
    const ip = (info.lanIps || [])[0];
    if (ip) {
      urlEl.textContent = 'http://' + ip + ':' + info.port + '/?room=' + code;
      hintEl.textContent = '局域网链接 · 异地联机请先点「公网」再建房并分享新链接';
      return;
    }
  } catch (e) {}
  urlEl.textContent = location.origin + '/?room=' + code;
  hintEl.textContent = '仅本机可访问；异地联机请点「公网」切换到公网服务器后建房';
}

function updateNetUI(st) {
  const blip = $('netBlip'), status = $('netStatus');
  blip.classList.toggle('on', Net.connected);
  status.textContent = Net.connected
    ? (Net.serverBase && isPublicServer(Net.serverBase) ? '已连接公网服务器 · 可与异地朋友联机' : '联机服务已连接')
    : (st && st.failed ? '联机服务连接失败 · 请检查分享码/服务器地址' : '未连接联机服务 · 单人模式可用');
  const onPublic = isPublicServer(Net.serverBase || location.origin + location.search);
  $('serverHint').textContent = onPublic
    ? '已连接公网：创建房间后把分享链接发给朋友，异地也能直接加入'
    : '异地联机：点「公网」切换到公网服务器后创建房间，再分享链接给朋友';
  $('btnCreateRoom').disabled = !Net.connected;
  $('btnJoinRoom').disabled = !Net.connected;
  const inRoom = Net.inRoom();
  $('roomInfo').classList.toggle('hidden', !inRoom);
  $('btnDeploy').disabled = inRoom;
  $('btnDeploy').querySelector('span').textContent = inRoom ? '单人行动' : '开始行动';

  if (!inRoom) return;
  $('roomCode').textContent = Net.room;
  refreshShareLink();
  const isHost = Net.isHost();
  const members = Net.members || [];
  $('roomMembers').innerHTML = members.map(m => `
    <div class="room-member ${m.id === Net.id ? 'me' : ''} ${m.id === Net.hostId ? 'host' : ''}">
      <span>${m.name || '干员'}</span>
      <span class="role-tag">${m.id === Net.hostId ? '房主' : (m.id === Net.id ? '我' : '队员')}</span>
    </div>`).join('');
  const btn = $('btnNetStart');
  btn.disabled = !isHost;
  btn.textContent = isHost ? '联机开始行动' : '等待房主开始行动';
  $('roomNote').textContent = isHost
    ? '房主统一决定难度与配装，全队共享物资、击杀与撤离。'
    : '房主开始行动后自动进入战场；难度与地图由房主决定。';
}

function netStart() {
  if (!Net.isHost()) return;
  SFX.init(); SFX.ui();
  const members = Net.members || [];
  const config = {
    net: true, isHost: true, hostId: Net.id, hostName: Net.myName(),
    difficulty: sel.difficulty, operator: sel.operator, weapon: sel.weapon,
    members, spawnIndex: 0
  };
  Net.startRaid(config);
  startRaid(config);
}

function setupNetUI() {
  const q = new URLSearchParams(location.search);
  const serverParam = q.get('server');
  const roomParam = (q.get('room') || '').trim().toUpperCase();
  let autoJoined = false;
  const tryAutoJoin = () => {
    if (autoJoined || !roomParam || !Net.connected || Net.inRoom()) return;
    if (!/^[A-Z0-9]{4}$/.test(roomParam)) return;
    autoJoined = true;
    Net.joinRoom(roomParam);
  };
  const ownSearch = new URLSearchParams(location.search).has('sharecode') ? location.search : '';
  $('serverUrl').value = serverParam || (location.origin + ownSearch);
  if (/^[A-Z0-9]{4}$/.test(roomParam)) $('joinCode').value = roomParam;

  let lastFailToast = 0;
  Net.on('status', st => {
    updateNetUI(st);
    if (st && st.failed && Date.now() - lastFailToast > 12000) {
      lastFailToast = Date.now();
      toast('联机服务连接失败，请检查分享码或服务器地址', 'warn');
    }
    tryAutoJoin();
    if (!Net.connected && state === 'playing' && netMode === 'guest') {
      showResult(false, '与房主的联机连接已中断，行动结束。', { loot: 0, kills, elapsed, boxes: boxesSearched, items: [] });
    }
  });
  Net.on('hello', tryAutoJoin);
  Net.on('joined', () => { updateNetUI(); toast('已加入房间 ' + Net.room, 'loot'); });
  Net.on('roster', updateNetUI);
  Net.on('promoted', () => { updateNetUI(); toast('你已成为房主', 'loot'); });
  Net.on('error', msg => toast(msg.text || '联机操作失败', 'warn'));
  Net.on('input', handleHostInput);
  Net.on('snap', msg => {
    if (state === 'playing' && netMode === 'guest') applySnapshot(msg);
  });
  Net.on('start', msg => {
    if (state === 'playing') return;
    const members = msg.members || [];
    const idx = Math.max(0, members.findIndex(m => m.id === Net.id));
    startRaid(Object.assign({}, msg, { net: true, isHost: false, spawnIndex: idx }));
  });
  Net.on('end', msg => {
    if (state === 'playing' && netMode === 'guest') showResult(msg.success, msg.reason, msg);
  });

  $('btnCreateRoom').addEventListener('click', () => { SFX.init(); SFX.ui(); Net.createRoom(); });
  $('btnJoinRoom').addEventListener('click', () => {
    SFX.init(); SFX.ui();
    const code = $('joinCode').value.trim().toUpperCase();
    if (code.length !== 4) { toast('请输入 4 位房间码', 'warn'); return; }
    Net.joinRoom(code);
  });
  $('btnLeaveRoom').addEventListener('click', () => { SFX.ui(); Net.leaveRoom(); updateNetUI(); });
  $('btnCopyCode').addEventListener('click', () => {
    if (Net.room) copyText(Net.room, '房间码已复制: ' + Net.room);
  });
  $('btnCopyLink').addEventListener('click', () => {
    const text = $('shareLinkUrl').textContent.trim();
    if (!text || text === '—') { toast('尚未生成分享链接', 'warn'); return; }
    copyText(text, '分享链接已复制');
  });
  $('btnConnectServer').addEventListener('click', () => {
    SFX.init(); SFX.ui();
    if (state === 'playing') { toast('行动中无法切换服务器', 'warn'); return; }
    const v = $('serverUrl').value.trim();
    if (v && Net.setServer(v)) toast('正在连接 ' + Net.serverOrigin() + '…');
    else toast('请输入服务器地址', 'warn');
  });
  $('btnUsePublic').addEventListener('click', () => {
    SFX.init(); SFX.ui();
    if (state === 'playing') { toast('行动中无法切换服务器', 'warn'); return; }
    $('serverUrl').value = PUBLIC_SERVER;
    if (Net.setServer(PUBLIC_SERVER)) toast('已切换公网服务器，创建房间后即可与异地朋友联机');
  });
  if (serverParam) Net.setServer(serverParam);
  $('btnNetStart').addEventListener('click', netStart);
  $('btnDeploy').addEventListener('click', () => startRaid());
}

$('btnResume').addEventListener('click', resumeGame);
$('btnRestart').addEventListener('click', () => startRaid());
$('btnToLobby').addEventListener('click', toLobby);
$('btnAgain').addEventListener('click', () => {
  if (netMode === 'host' && Net.isHost() && lastNetConfig) netStart();
  else if (netMode === 'guest') toast('等待房主重新部署…', 'warn');
  else startRaid();
});
$('btnResultLobby').addEventListener('click', toLobby);
$('btnMuteLobby').addEventListener('click', () => {
  SFX.init(); SFX.muted = !SFX.muted;
  $('btnMuteLobby').textContent = SFX.muted ? '✕' : '♪';
});

/* ============================================================
   启动
   ============================================================ */
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
  lastTs = ts;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

resize();
lobbyWorld = buildWorld();
renderLobbyCards();
renderBriefMap();
setupNetUI();
setupWarehouseUI();
updateNetUI();
Net.connect();
requestAnimationFrame(ts => { lastTs = ts; loop(ts); });
})();
