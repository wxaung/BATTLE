/* ============================================================
   战斗 — 配置、地图数据与音效合成
   ============================================================ */
const WORLD = { w: 2400, h: 1700 };

const CONFIG = {
  raidDuration: 480,
  playerRadius: 15,
  playerSpeed: 196,
  sprintSpeed: 315,
  crouchSpeed: 112,
  adsSpeed: 128,
  staminaMax: 100,
  staminaDrain: 24,
  staminaRegen: 15,
  interactRange: 62,
  pickupRange: 38,
  extractA: { x: 1200, y: 112, r: 86, hold: 8, openAt: 0, name: '北门撤离点' },
  extractB: { x: 2250, y: 1530, r: 78, hold: 5, openAt: 60, name: '东南应急点' },
  secureSlots: 2,   // 安全箱容量（格）：撤离失败时仅安全箱内物资可带回
  // 倒地与救援（M4）
  downTimer: 30,        // 倒地后等待救援的时间（秒），归零转为阵亡
  reviveTime: 1.5,      // 队友按住 E 扶起所需时间（秒）
  reviveRange: 64,      // 可救援距离
  reviveHp: 0.3,        // 扶起后恢复的生命比例
  reviveInvuln: 3,      // 扶起后的无敌时间（秒）
  // Boss 与警戒（M5）
  bossAlarm: 30,        // 击毙大坝指挥官后的全区警戒时长（秒）
  bossTimeBonus: 60     // 击毙 Boss 后延长的撤离窗口（秒）
};

const OPERATORS = [
  {
    id: 'assault', name: '锋刃', role: '突击兵', tag: 'ASSAULT', char: '突',
    desc: '机动性强化，额外携带 1 枚破片手雷，适合快速突进与近距离压制。',
    hp: 100, armor: 100, speedMul: 1.14, reloadMul: 1, searchMul: 1,
    noiseMul: 1, scanRange: 240, grenades: 2, smokes: 1, medkits: 2
  },
  {
    id: 'recon', name: '鹰眼', role: '侦察兵', tag: 'RECON', char: '侦',
    desc: '战术雷达探测范围更广，搜刮速度 +35%，蹲伏与移动脚步声大幅降低。',
    hp: 95, armor: 75, speedMul: 1.04, reloadMul: 1, searchMul: 1.35,
    noiseMul: 0.68, scanRange: 520, grenades: 1, smokes: 2, medkits: 2
  },
  {
    id: 'support', name: '壁垒', role: '支援兵', tag: 'SUPPORT', char: '援',
    desc: '重型护甲 150，换弹速度 +20%，额外携带 1 个医疗包，续航能力最强。',
    hp: 110, armor: 150, speedMul: 0.95, reloadMul: 0.8, searchMul: 1,
    noiseMul: 1, scanRange: 260, grenades: 1, smokes: 1, medkits: 3
  }
];

const WEAPONS = {
  m4a1: {
    id: 'm4a1', name: 'M4A1 突击步枪', short: 'M4A1', tag: '均衡 · 全自动',
    dmg: 25, rpm: 650, mag: 30, reserve: 120, reload: 1.9,
    spread: 0.045, adsSpread: 0.016, recoil: 0.018, speed: 1180, range: 880,
    auto: true, pellets: 1, color: '#ffd98a', stats: [76, 82, 74]
  },
  ak12: {
    id: 'ak12', name: 'AK-12 突击步枪', short: 'AK-12', tag: '高伤 · 全自动',
    dmg: 33, rpm: 540, mag: 30, reserve: 120, reload: 2.2,
    spread: 0.062, adsSpread: 0.022, recoil: 0.028, speed: 1120, range: 920,
    auto: true, pellets: 1, color: '#ffb86b', stats: [92, 72, 68]
  },
  mp7: {
    id: 'mp7', name: 'MP7 冲锋枪', short: 'MP7', tag: '高射速 · 近战',
    dmg: 17, rpm: 920, mag: 35, reserve: 175, reload: 1.45,
    spread: 0.078, adsSpread: 0.035, recoil: 0.014, speed: 980, range: 560,
    auto: true, pellets: 1, color: '#ffe4a8', stats: [58, 95, 85]
  },
  awm: {
    id: 'awm', name: 'AWM 狙击步枪', short: 'AWM', tag: '一击致命 · 栓动',
    dmg: 98, rpm: 48, mag: 5, reserve: 25, reload: 2.9,
    spread: 0.008, adsSpread: 0.002, recoil: 0.055, speed: 1850, range: 1500,
    auto: false, pellets: 1, color: '#fff0c2', stats: [100, 20, 55]
  }
};

const PISTOL = {
  id: 'g18', name: 'G18 战术手枪', short: 'G18', tag: '副武器 · 全自动',
  dmg: 16, rpm: 720, mag: 15, reserve: 60, reload: 1.3,
  spread: 0.075, adsSpread: 0.03, recoil: 0.015, speed: 920, range: 460,
  auto: true, pellets: 1, color: '#ffd98a', stats: [40, 78, 92]
};

const DIFFICULTIES = [
  { id: 'normal', name: '普通行动', tag: 'NORMAL', desc: '9 名敌军 · 标准伤害，适合熟悉战区。', enemies: 9, dmgMul: 0.8, eliteChance: 0.22, rewardMul: 1 },
  { id: 'hard', name: '困难行动', tag: 'HARD', desc: '13 名敌军 · 大坝指挥官坐镇 · 收益 +25%。', enemies: 13, dmgMul: 1.0, eliteChance: 0.4, rewardMul: 1.25 },
  { id: 'extreme', name: '极限行动', tag: 'EXTREME', desc: '17 名敌军 · 指挥官与狙击手密集 · 收益 +60%。', enemies: 17, dmgMul: 1.25, eliteChance: 0.58, rewardMul: 1.6 }
];

const ENEMY_TYPES = {
  scav: { name: '巡逻兵', hp: 65, armor: 0, speed: 128, sight: 340, range: 390, dmg: 9, fireRate: 0.28, spread: 0.14, color: '#c46b5c', radius: 14, drop: 40 },
  elite: { name: '精锐兵', hp: 105, armor: 55, speed: 150, sight: 460, range: 560, dmg: 14, fireRate: 0.2, spread: 0.085, color: '#d9534f', radius: 15, drop: 95 },
  sniper: { name: '狙击手', hp: 75, armor: 20, speed: 96, sight: 680, range: 900, dmg: 38, fireRate: 1.45, spread: 0.018, color: '#b87333', radius: 14, drop: 130 },
  boss: { name: '大坝指挥官', hp: 520, armor: 180, speed: 118, sight: 560, range: 640, dmg: 18, fireRate: 0.17, spread: 0.065, color: '#c0392b', radius: 20, drop: 400 }
};

const CONTAINER_TYPES = {
  common: { name: '物资箱', time: 1.4, rolls: [2, 3], color: '#8c9a72', tier: 0 },
  weapon: { name: '武器箱', time: 1.7, rolls: [2, 3], color: '#7e91a3', tier: 1, ammo: true },
  safe: { name: '保险箱', time: 2.9, rolls: [2, 3], color: '#d6aa52', tier: 3 },
  med: { name: '补给箱', time: 1.1, rolls: [1, 2], color: '#6db38c', tier: 0, medical: true },
  intel: { name: '情报终端', time: 2.2, rolls: [2, 2], color: '#69c7d0', tier: 2, alert: true },
  vault: { name: '金库箱', time: 2.6, rolls: [2, 3], color: '#e0b45a', tier: 3 }
};

const LOOT_POOL = {
  low: [
    { name: '军用绷带', value: 55 }, { name: '螺丝刀套装', value: 45 },
    { name: '干电池组', value: 95 }, { name: '弹药盒', value: 90, ammo: 45 },
    { name: '燃料罐', value: 130 }, { name: '工业轴承', value: 165 }
  ],
  mid: [
    { name: '电子元件', value: 220, size: 1 }, { name: '战术头盔', value: 310, size: 2 },
    { name: '军用手表', value: 390, size: 1 }, { name: '加密硬盘', value: 470, size: 1 },
    { name: '医疗包', value: 150, med: 1, size: 1 }, { name: '破片手雷', value: 120, grenade: 1, size: 1 },
    { name: '烟雾弹', value: 80, smoke: 1, size: 1 }
  ],
  high: [
    { name: '夜视仪', value: 640, size: 2 }, { name: '军用芯片', value: 780, size: 1 },
    { name: '机密文件', value: 960, size: 1 }, { name: '黄金条', value: 1280, size: 2 },
    { name: '战术目镜', value: 720, size: 1 }
  ]
};

/* ============================================================
   工具函数
   ============================================================ */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const angleDiff = (a, b) => { let d = (b - a + Math.PI) % (Math.PI * 2); if (d < 0) d += Math.PI * 2; return d - Math.PI; };

function circleRectCollide(cx, cy, r, rect) {
  const nx = clamp(cx, rect.x, rect.x + rect.w);
  const ny = clamp(cy, rect.y, rect.y + rect.h);
  const dx = cx - nx, dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

function segmentRectIntersect(x1, y1, x2, y2, rect) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rect.x, rect.x + rect.w - x1, y1 - rect.y, rect.y + rect.h - y1];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-8) { if (q[i] < 0) return false; }
    else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
  }
  return t0 <= t1;
}

// 墙体是否阻挡：已损毁或已打开的门锁不阻挡
function wallBlocks(w) { return !!w && !w.dead && !(w.lock && w.open); }

function hasLOS(walls, x1, y1, x2, y2) {
  for (let i = 0; i < walls.length; i++) {
    if (!wallBlocks(walls[i])) continue;
    if (segmentRectIntersect(x1, y1, x2, y2, walls[i])) return false;
  }
  return true;
}

function resolveCircleWalls(ent, walls) {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (!wallBlocks(w)) continue;
      const nx = clamp(ent.x, w.x, w.x + w.w);
      const ny = clamp(ent.y, w.y, w.y + w.h);
      let dx = ent.x - nx, dy = ent.y - ny;
      let d2 = dx * dx + dy * dy;
      const r = ent.r;
      if (d2 < r * r) {
        if (d2 < 1e-6) {
          const left = ent.x - w.x, right = w.x + w.w - ent.x;
          const top = ent.y - w.y, bottom = w.y + w.h - ent.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) ent.x = w.x - r;
          else if (m === right) ent.x = w.x + w.w + r;
          else if (m === top) ent.y = w.y - r;
          else ent.y = w.y + w.h + r;
        } else {
          const d = Math.sqrt(d2);
          const push = r - d;
          ent.x += dx / d * push;
          ent.y += dy / d * push;
        }
      }
    }
  }
  ent.x = clamp(ent.x, 45 + ent.r, WORLD.w - 45 - ent.r);
  ent.y = clamp(ent.y, 45 + ent.r, WORLD.h - 45 - ent.r);
}

/* ============================================================
   地图构建
   ============================================================ */
function buildWorld() {
  const walls = [];
  const W = (x, y, w, h, type = 'concrete', color = null, opts = null) => walls.push(
    Object.assign({ x, y, w, h, type, color, dead: false }, opts || {})
  );

  // 外围边界
  W(0, 0, WORLD.w, 40, 'boundary');
  W(0, WORLD.h - 40, WORLD.w, 40, 'boundary');
  W(0, 0, 40, WORLD.h, 'boundary');
  W(WORLD.w - 40, 0, 40, WORLD.h, 'boundary');

  // 西北集装箱区
  W(140, 180, 260, 58, 'container', '#6d7c5f');
  W(450, 180, 300, 58, 'container', '#8c5c46');
  W(140, 340, 220, 58, 'container', '#4d6a78');
  W(430, 340, 320, 58, 'container', '#7a7450');
  W(160, 520, 300, 58, 'container', '#6d7c5f');
  W(540, 520, 230, 58, 'container', '#8c5c46');
  W(260, 270, 55, 55, 'crate');
  W(650, 270, 55, 55, 'crate');
  W(360, 460, 58, 58, 'crate');
  W(700, 680, 58, 58, 'crate');

  // 中部行政楼（带门洞）
  W(880, 520, 220, 24); W(1180, 520, 380, 24);
  W(880, 1096, 260, 24); W(1220, 1096, 340, 24);
  W(880, 520, 24, 240); W(880, 840, 24, 280);
  W(1536, 520, 24, 220); W(1536, 820, 24, 300);
  W(1200, 544, 24, 220); W(1200, 850, 24, 246);
  W(904, 820, 120, 24); W(1084, 820, 116, 24);
  W(1224, 760, 140, 24); W(1424, 760, 112, 24);
  W(960, 600, 80, 40, 'crate'); W(1060, 680, 60, 60, 'crate');
  W(1300, 600, 70, 45, 'crate'); W(1440, 660, 60, 60, 'crate');
  W(960, 940, 90, 45, 'crate'); W(1300, 960, 70, 50, 'crate');
  W(1420, 900, 55, 55, 'crate'); W(1100, 1010, 60, 40, 'crate');

  // 东北坝体哨所
  W(1640, 140, 24, 180); W(1640, 140, 180, 24); W(1640, 296, 120, 24);
  W(2120, 140, 180, 24); W(2276, 140, 24, 180); W(2120, 296, 120, 24);
  W(1700, 260, 180, 28, 'sandbag'); W(1980, 260, 180, 28, 'sandbag');
  W(1700, 520, 180, 28, 'sandbag'); W(1980, 520, 180, 28, 'sandbag');
  W(1860, 340, 160, 120, 'concrete');
  W(1760, 400, 55, 55, 'crate'); W(2060, 400, 55, 55, 'crate');
  W(1900, 620, 60, 40, 'crate'); W(2180, 640, 60, 60, 'crate');

  // 东南停车场
  W(1660, 1060, 170, 80, 'vehicle', '#5b6d72');
  W(1940, 1060, 180, 80, 'vehicle', '#7a6b55');
  W(1660, 1280, 170, 80, 'vehicle', '#4e5e6b');
  W(2020, 1300, 180, 80, 'vehicle', '#6d7464');
  W(1880, 1180, 50, 50); W(2180, 1180, 50, 50);
  W(1600, 1440, 260, 24, 'sandbag'); W(1940, 1440, 260, 24, 'sandbag');
  W(1880, 1000, 55, 55, 'crate'); W(1900, 1420, 55, 55, 'crate');

  // 南部出生区与障碍
  W(120, 1320, 220, 24, 'sandbag'); W(120, 1320, 24, 180, 'sandbag');
  W(340, 1400, 24, 100, 'sandbag');
  W(420, 1200, 160, 28, 'sandbag'); W(620, 1200, 160, 28, 'sandbag');
  W(500, 960, 60, 60, 'crate'); W(700, 900, 60, 60, 'crate');
  W(260, 1020, 60, 60, 'crate'); W(360, 800, 60, 60, 'crate');

  // 门禁密室（M5）：需要对应门禁卡按 E 开门才能进入，门锁阻挡移动 / 视线 / 子弹
  // 蓝卡密室：坝体哨所西侧（室内含普通箱 + 金库箱）
  W(1660, 560, 20, 160);
  W(1660, 560, 180, 20);
  W(1820, 560, 20, 160);
  W(1660, 720, 60, 20); W(1790, 720, 50, 20);
  W(1720, 720, 70, 20, 'door', null, { lock: 'blue', name: '蓝色门禁密室', open: false });
  // 红卡密室：停车场东北（室内含武器箱 + 金库箱）
  W(2140, 1000, 20, 140);
  W(2140, 1000, 160, 20);
  W(2280, 1000, 20, 140);
  W(2140, 1120, 40, 20); W(2250, 1120, 50, 20);
  W(2180, 1120, 70, 20, 'door', null, { lock: 'red', name: '红色门禁密室', open: false });

  const barrels = [
    { x: 1800, y: 320, r: 15, hp: 25, dead: false },
    { x: 2040, y: 320, r: 15, hp: 25, dead: false },
    { x: 1900, y: 690, r: 15, hp: 25, dead: false },
    { x: 1850, y: 1130, r: 15, hp: 25, dead: false },
    { x: 2230, y: 1420, r: 15, hp: 25, dead: false },
    { x: 560, y: 1160, r: 15, hp: 25, dead: false },
    { x: 820, y: 1300, r: 15, hp: 25, dead: false },
    { x: 740, y: 270, r: 15, hp: 25, dead: false }
  ];

  const lootSpots = [
    // 集装箱区
    [205, 285, 'common'], [620, 275, 'weapon'], [300, 650, 'med'], [720, 455, 'common'],
    // 行政楼
    [1010, 650, 'common'], [1120, 920, 'safe'], [1340, 640, 'weapon'],
    [1460, 1010, 'intel'], [970, 1030, 'med'], [1410, 570, 'common'],
    // 坝体
    [1720, 195, 'safe'], [2200, 195, 'weapon'], [1930, 475, 'intel'], [1780, 660, 'common'],
    // 停车场
    [1740, 1200, 'common'], [2100, 1465, 'med'], [2240, 1080, 'weapon'],
    // 南部 / 出生区附近
    [300, 1160, 'med'], [640, 1400, 'common'], [740, 1040, 'common'], [980, 1320, 'weapon'],
    // 门禁密室内的高价值容器（金库箱）
    [1745, 620, 'vault'], [1695, 690, 'vault'],
    [2195, 1050, 'vault'], [2250, 1040, 'vault']
  ].map(([x, y, type]) => ({
    x, y, type, searched: false, progress: 0, items: [],
    cfg: CONTAINER_TYPES[type], r: 17
  }));

  const zones = [
    { x: 120, y: 120, w: 700, h: 640, label: '集装箱区', floor: '#1a2422' },
    { x: 880, y: 520, w: 680, h: 600, label: '行政楼', floor: '#232b2c' },
    { x: 1600, y: 120, w: 700, h: 620, label: '坝体哨所', floor: '#242725' },
    { x: 120, y: 820, w: 700, h: 740, label: '南部集结地', floor: '#1e2520' },
    { x: 880, y: 1160, w: 680, h: 440, label: '中央广场', floor: '#202629' },
    { x: 1600, y: 980, w: 700, h: 580, label: '停车场', floor: '#22282a' }
  ];

  const enemySpawns = [
    [350, 420], [700, 250], [650, 700], [1030, 640], [1380, 940],
    [1470, 620], [1750, 220], [2180, 380], [1930, 500], [1720, 1150],
    [2120, 1200], [1900, 1480], [900, 1300], [1380, 1360], [480, 960],
    [2200, 650], [1250, 300], [1500, 1500]
  ];

  // 大坝指挥官（Boss）坐镇位置：坝体哨所南侧通道
  const bossSpawn = { x: 1900, y: 700 };

  return { walls, barrels, lootSpots, zones, enemySpawns, bossSpawn, spawn: { x: 225, y: 1460 } };
}

function rollLoot(type) {
  const cfg = CONTAINER_TYPES[type];
  const n = randInt(cfg.rolls[0], cfg.rolls[1]);
  const items = [];
  for (let i = 0; i < n; i++) {
    let pool;
    if (cfg.tier >= 3) pool = Math.random() < 0.62 ? LOOT_POOL.high : LOOT_POOL.mid;
    else if (cfg.tier === 2) pool = Math.random() < 0.45 ? LOOT_POOL.high : LOOT_POOL.mid;
    else if (cfg.tier === 1) pool = Math.random() < 0.35 ? LOOT_POOL.high : (Math.random() < 0.65 ? LOOT_POOL.mid : LOOT_POOL.low);
    else pool = Math.random() < 0.78 ? LOOT_POOL.low : LOOT_POOL.mid;
    items.push(Object.assign({}, pick(pool)));   // 克隆：避免改动物资池原始数据
  }
  if (cfg.medical && Math.random() < 0.55) items.push({ name: '医疗包', value: 150, med: 1, size: 1 });
  // 门禁卡：情报终端概率掉落红色门禁卡，保险箱概率掉落蓝色门禁卡（金库箱不掉卡，避免自锁）
  if (type === 'intel' && Math.random() < 0.6) items.push({ name: '红色门禁卡', value: 0, size: 1, key: 'red' });
  if (type === 'safe' && Math.random() < 0.35) items.push({ name: '蓝色门禁卡', value: 0, size: 1, key: 'blue' });
  return items;
}

/* ============================================================
   WebAudio 合成音效（无需外部资源）
   ============================================================ */
const SFX = {
  ctx: null,
  muted: false,
  noiseBuf: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (e) { this.ctx = null; }
  },
  noise(dur, freq, gain, q = 0.8, lowpass = true) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = lowpass ? 'lowpass' : 'highpass';
    flt.frequency.value = freq;
    flt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.ctx.destination);
    src.start(t); src.stop(t + dur + 0.02);
  },
  tone(f1, f2, dur, gain, type = 'sine') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  },
  shot(weapon, vol = 1) {
    const heavy = weapon === 'awm' || weapon === 'ak12';
    this.noise(heavy ? 0.2 : 0.11, heavy ? 1300 : 2200, 0.24 * vol);
    this.tone(heavy ? 130 : 180, 42, heavy ? 0.18 : 0.09, 0.22 * vol, 'triangle');
  },
  enemyShot(vol = 0.5) { this.noise(0.09, 1500, 0.12 * vol); this.tone(140, 45, 0.08, 0.1 * vol, 'triangle'); },
  hit() { this.tone(1200, 620, 0.045, 0.08, 'square'); },
  hurt() { this.noise(0.14, 450, 0.22); this.tone(110, 50, 0.16, 0.16, 'sawtooth'); },
  kill() { this.tone(660, 990, 0.09, 0.1, 'sine'); setTimeout(() => this.tone(990, 1320, 0.12, 0.08, 'sine'), 70); },
  reload() { this.tone(420, 260, 0.06, 0.07, 'square'); setTimeout(() => this.tone(300, 520, 0.05, 0.06, 'square'), 260); },
  dry() { this.tone(900, 700, 0.03, 0.05, 'square'); },
  explosion() {
    this.noise(0.65, 650, 0.42);
    this.tone(95, 26, 0.55, 0.32, 'sawtooth');
  },
  smoke() { this.noise(0.8, 900, 0.09, 1.2, false); },
  loot() { this.tone(520, 780, 0.09, 0.08, 'sine'); },
  ui() { this.tone(680, 880, 0.045, 0.045, 'sine'); },
  heartbeat() { this.tone(72, 40, 0.14, 0.14, 'sine'); },
  extract() { this.tone(440, 660, 0.18, 0.1); setTimeout(() => this.tone(660, 990, 0.3, 0.1), 150); }
};
