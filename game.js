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
  statExtracts: $('statExtracts'), statEarnings: $('statEarnings'), statKills: $('statKills')
};

let state = 'lobby';
let sel = { operator: 'assault', weapon: 'm4a1', difficulty: 'normal' };
let career = { extracts: 0, earnings: 0, kills: 0 };
try {
  const saved = JSON.parse(localStorage.getItem('delta_ops_career') || 'null');
  if (saved) career = Object.assign(career, saved);
} catch (e) {}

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

/* ============================================================
   大厅配装
   ============================================================ */
function renderLobbyCards() {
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
  wGrid.innerHTML = Object.values(WEAPONS).map(w => `
    <button class="sel-card ${sel.weapon === w.id ? 'selected' : ''}" data-type="weapon" data-id="${w.id}">
      <div class="sc-tag">${w.tag}</div>
      <div class="sc-name">${w.name}</div>
      <div class="sc-desc">伤害 ${w.dmg} · 弹匣 ${w.mag} · 射速 ${w.rpm} RPM</div>
      <div class="sc-stats">
        <div class="stat-mini">伤害 <i class="bar"><i style="width:${w.stats[0]}%"></i></i></div>
        <div class="stat-mini">射速 <i class="bar"><i style="width:${w.stats[1]}%"></i></i></div>
        <div class="stat-mini">操控 <i class="bar"><i style="width:${w.stats[2]}%"></i></i></div>
      </div>
    </button>`).join('');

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
      else if (t === 'weapon') sel.weapon = id;
      else sel.difficulty = id;
      window.__loadout = sel;
      if (Net.inRoom()) Net.sendLoadout();
      renderLobbyCards();
    });
  });

  window.__loadout = sel;
  UI.statExtracts.textContent = career.extracts;
  UI.statEarnings.textContent = '¥' + career.earnings;
  UI.statKills.textContent = career.kills;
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
    moving: false, noise: 0, damageFlash: 0, stepAccum: 0,
    input: { mx: 0, my: 0, aim: -Math.PI / 2, sprint: false, crouch: false, ads: false, fire: false, search: false }
  };
}

function currentWeaponOf(p) { return p.active === 'primary' ? p.primary : p.secondary; }
function currentWeapon() { return currentWeaponOf(player); }
function allPlayers() { return netMode === 'host' ? [player, ...teammates].filter(t => t && t.alive) : (player.alive ? [player] : []); }
function nearestPlayer(x, y) {
  let best = null, bd = Infinity;
  for (const p of allPlayers()) {
    if (!p.alive) continue;
    const d = dist(x, y, p.x, p.y);
    if (d < bd) { bd = d; best = p; }
  }
  return best || player;
}

function spawnEnemies() {
  const diff = DIFFICULTIES.find(d => d.id === sel.difficulty);
  const spawns = world.enemySpawns.slice().sort(() => Math.random() - 0.5).slice(0, diff.enemies);
  return spawns.map(([x, y], idx) => {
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
  const earned = success ? Math.round(data.loot || 0) : 0;
  $('resLoot').textContent = '¥' + earned;
  $('resKills').textContent = data.kills || 0;
  $('resTime').textContent = fmtTime(data.elapsed || 0);
  $('resBoxes').textContent = data.boxes || 0;
  if (success) {
    career.extracts++; career.earnings += earned; career.kills += (data.kills || 0);
    try { localStorage.setItem('delta_ops_career', JSON.stringify(career)); } catch (e) {}
    SFX.extract();
  } else SFX.hurt();

  const items = data.items || [];
  const list = $('resLootList');
  if (success && items.length) {
    list.innerHTML = items.map(it => `<div class="rl-row"><span>${it.name}</span><b>¥${it.value}</b></div>`).join('');
  } else {
    list.innerHTML = `<div class="empty-note">${success ? '未搜刮到物资' : '阵亡或超时，本局携带物资已丢失'}</div>`;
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
  UI.enemyCount.textContent = enemies.filter(e => !e.dead && (e.spotted > 0 || dist(player.x, player.y, e.x, e.y) < player.op.scanRange)).length + ' 敌情';

  let status = '状态正常';
  if (netMode !== 'solo' && !player.alive) status = '已阵亡 · 观战队友';
  else if (extractZone) status = '正在撤离 ' + Math.floor(extractProgress * 100) + '%';
  else if (player.healTimer > 0) status = '使用医疗包中…';
  else if (player.hp < 35) status = '危险 · 生命值偏低';
  else if (player.armor <= 0) status = '护甲已损毁';
  else if (enemies.some(e => !e.dead && e.state === 'combat')) status = '交战中';
  UI.opStatus.textContent = status + (netMode !== 'solo' ? ' · 小队 ' + allPlayers().filter(tp => tp.alive).length + '/' + (teammates.length + 1) : '');

  drawMinimap();
  if (tacOpen) drawTacticalMap();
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
  const lead = e.type === 'elite' ? 0.12 : 0;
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
  toast('击杀 ' + e.def.name + '  +¥' + e.def.drop, 'kill');
  if (netMode === 'host') netEvents.push({ t: 'kill', text: '击杀 ' + e.def.name + '  +¥' + e.def.drop });
  addDecal(e.x, e.y, 15, 'rgba(95,16,14,0.52)');
  pickups.push({ x: e.x + rand(-8, 8), y: e.y + rand(-8, 8), kind: 'cash', value: e.def.drop, name: '战利品 ¥' + e.def.drop, life: 90 });
  if (Math.random() < 0.55) pickups.push({ x: e.x + rand(-14, 14), y: e.y + rand(-14, 14), kind: 'ammo', value: 30, name: '弹药 +30', life: 90 });
  if (Math.random() < 0.22) pickups.push({ x: e.x + rand(-14, 14), y: e.y + rand(-14, 14), kind: 'med', value: 1, name: '医疗包 +1', life: 90 });
  emitNoise(e.x, e.y, 300);
}

function damagePlayer(dmg, target = player) {
  if (state !== 'playing' || dmg <= 0 || !target || !target.alive) return;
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
    target.hp = 0; target.alive = false;
    if (netMode === 'host') {
      netEvents.push({ t: 'down', name: target.name });
      toast(target.name + ' 已阵亡', 'warn');
    }
    if (netMode === 'solo' || allPlayers().every(p => !p.alive)) {
      endRaid(false, '在交火中阵亡，本局携带物资全部丢失。');
    }
  }
}

function startReload(p = player) {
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

function applyAction(p, action, aimX, aimY) {
  if (!p.alive) return;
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
  p.fireCd = Math.max(0, p.fireCd - dt);
  p.recoil = Math.max(0, p.recoil - dt * 0.22);
  p.damageFlash = Math.max(0, p.damageFlash - dt * 2.5);
  p.angle = input.aim;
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
  const input = localInput();
  player.input = input;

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
          for (const a of acts) applyAction(gp, a, gp.input.aimX !== undefined ? gp.input.aimX : gp.x + Math.cos(gp.angle) * 200, gp.input.aimY !== undefined ? gp.input.aimY : gp.y + Math.sin(gp.angle) * 200);
        }
        stepPlayer(gp, gp.input, dt, false, true);
      }
    }
  }

  // 子弹
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    b.life -= dt;
    let remove = b.life <= 0;
    // 墙体
    if (!remove) {
      for (const w of world.walls) {
        if (!w.dead && segmentRectIntersect(b.x, b.y, nx, ny, w)) {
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
      if (!w.dead && circleRectCollide(nx, ny, 7, w)) { bounce = true; break; }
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
    const sight = e.def.sight * (p.crouching ? 0.78 : 1) * (p.sprinting ? 1.15 : 1);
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
      const optimal = e.type === 'sniper' ? 520 : (e.type === 'elite' ? 340 : 240);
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
      const spd = e.def.speed * (e.state === 'combat' ? 1.05 : 0.8);
      e.x += vx / vl * spd * dt;
      e.y += vy / vl * spd * dt;
      resolveCircleWalls(e, world.walls);
    }
  }
}

function completeLoot(c, p) {
  c.searched = true;
  boxesSearched++;
  const items = rollLoot(c.type);
  let sum = 0;
  for (const it of items) {
    it.value = Math.round(it.value * DIFFICULTIES.find(d => d.id === sel.difficulty).rewardMul);
    lootItems.push(it);
    sum += it.value;
    if (it.ammo) currentWeaponOf(p).reserve += it.ammo;
    if (it.med) p.medkits += it.med;
    if (it.grenade) p.grenades += it.grenade;
    if (it.smoke) p.smokes += it.smoke;
  }
  lootValue += sum;
  SFX.loot();
  const msg = c.cfg.name + ' 搜刮完成 +¥' + sum;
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
  for (const p of active) {
    if (p.input && p.input.search && p.healTimer <= 0) {
      const target = nearestLoot(p);
      if (target) searchingBoxes.add(target);
    }
  }
  for (const p of active) {
    const near = nearestLoot(p);
    const search = p.input && p.input.search;
    if (near && search && p.healTimer <= 0) {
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
}

function updateLootGuest(dt) {
  const p = player;
  let near = null, best = CONFIG.interactRange;
  for (const c of world.lootSpots) {
    if (c.searched) continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d < best) { best = d; near = c; }
  }
  if (near && p.alive) {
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
        if (it.kind === 'cash') { lootValue += it.value; if (p === player) toast('拾取 ' + it.name, 'loot'); }
        else if (it.kind === 'ammo') { currentWeaponOf(p).reserve += it.value; if (p === player) toast('拾取 ' + it.name); }
        else if (it.kind === 'med') { p.medkits += 1; if (p === player) toast('拾取 ' + it.name); }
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
  for (const cfg of [CONFIG.extractA, CONFIG.extractB]) {
    if (elapsed < cfg.openAt) continue;
    if (dist(player.x, player.y, cfg.x, cfg.y) < cfg.r) { inside = cfg; break; }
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
    alive: tp.alive
  }));
  Net.sendSnap({
    elapsed, raidTime, kills, boxes: boxesSearched, loot: Math.round(lootValue), items: lootItems.slice(-40),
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
  lootValue = msg.loot || 0;
  lootItems = msg.items || [];
  extractZone = msg.extract && msg.extract.zone ? msg.extract.zone : null;
  extractProgress = msg.extract ? msg.extract.progress : 0;

  if (msg.loot) msg.loot.forEach((v, i) => {
    const c = world.lootSpots[i];
    if (c) { c.searched = !!v[0]; c.progress = v[1] || 0; }
  });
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

  // 墙体与掩体
  for (const w of world.walls) drawWall(g, w);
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
    ctx.fillStyle = it.kind === 'cash' ? '#e6b35a' : (it.kind === 'med' ? '#4dd29a' : '#78b8d8');
    ctx.globalAlpha = 0.7 + Math.sin(t * 5) * 0.25;
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.stroke();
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

    // 血条与状态
    if (e.hp < e.def.hp || e.state === 'combat') {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - 16, e.y - e.r - 12, 32, 4);
      ctx.fillStyle = '#e25649'; ctx.fillRect(e.x - 16, e.y - e.r - 12, 32 * clamp(e.hp / e.def.hp, 0, 1), 4);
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

  // 联机队友
  for (const tm of teammates) {
    if (!tm || tm.alive === false) continue;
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
    g.fillStyle = wall.type === 'container' ? '#5b6a58' : (wall.type === 'vehicle' ? '#4e5c60' : '#3a484a');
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
  // 队友
  for (const tm of teammates) {
    if (!tm || tm.alive === false) continue;
    g.fillStyle = '#79d2e0';
    g.beginPath(); g.arc(tm.x * sx, tm.y * sy, detailed ? 4 : 2.5, 0, Math.PI * 2); g.fill();
  }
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

window.addEventListener('keydown', e => {
  if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (state !== 'playing') {
    if (e.code === 'Escape' && state === 'paused') resumeGame();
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
    case 'KeyM': SFX.muted = !SFX.muted; toast(SFX.muted ? '音效已静音' : '音效已开启'); break;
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
  if (e.button === 2) mouse.right = true;
});
window.addEventListener('mouseup', e => {
  if (e.button === 0) mouse.down = false;
  if (e.button === 2) mouse.right = false;
});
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
updateNetUI();
Net.connect();
requestAnimationFrame(ts => { lastTs = ts; loop(ts); });
})();
