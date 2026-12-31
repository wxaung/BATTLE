/* ============================================================
   战斗 — 本地档案：仓库资金 / 生涯统计 / 武器解锁（M1）/ 分层结算（M2）
   存储：localStorage['combat_ops_profile']，带 schemaVersion。
   读取时做字段规范化：存档损坏或无法识别会自动重建默认档；
   首次升级时会从旧版生涯档（delta_ops_career）迁移数据。
   结算规则：撤离成功全部入账；失败仅安全箱（items 中 secured=true）内物资入账。
   ============================================================ */
const Profile = (() => {
  'use strict';

  const KEY = 'combat_ops_profile';
  const LEGACY_KEY = 'delta_ops_career';
  const VERSION = 1;
  const HISTORY_MAX = 10;

  // 武器解锁规则：price 为解锁花费（资金）；requires 为额外条件
  const UNLOCK_RULES = {
    m4a1: null,
    mp7: { price: 1200 },
    ak12: { price: 2400 },
    awm: { price: 5200, requires: { extracts: 3 } }
  };

  const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) && v >= 0 ? Math.floor(v) : d);

  function defaults() {
    return {
      version: VERSION,
      funds: 0,
      totalEarned: 0,
      extracts: 0,
      failures: 0,
      kills: 0,
      raids: 0,
      bestRaid: null,
      unlockedWeapons: ['m4a1'],
      history: []
    };
  }

  function normalize(raw) {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    d.funds = num(raw.funds);
    d.totalEarned = num(raw.totalEarned);
    d.extracts = num(raw.extracts);
    d.failures = num(raw.failures);
    d.kills = num(raw.kills);
    d.raids = Math.max(num(raw.raids), d.extracts + d.failures);
    if (raw.bestRaid && typeof raw.bestRaid === 'object') {
      d.bestRaid = {
        loot: num(raw.bestRaid.loot),
        kills: num(raw.bestRaid.kills),
        difficulty: String(raw.bestRaid.difficulty || 'normal'),
        at: num(raw.bestRaid.at)
      };
    }
    const list = Array.isArray(raw.unlockedWeapons) ? raw.unlockedWeapons : [];
    const unlocked = list.filter(id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(UNLOCK_RULES, id));
    d.unlockedWeapons = Array.from(new Set(['m4a1'].concat(unlocked)));
    if (Array.isArray(raw.history)) {
      d.history = raw.history
        .filter(h => h && typeof h === 'object')
        .slice(0, HISTORY_MAX)
        .map(h => ({
          success: !!h.success,
          loot: num(h.loot),
          earned: num(h.earned),
          kills: num(h.kills),
          elapsed: num(h.elapsed),
          boxes: num(h.boxes),
          secured: num(h.secured),
          lost: num(h.lost),
          difficulty: String(h.difficulty || 'normal'),
          at: num(h.at)
        }));
    }
    return d;
  }

  // 安全箱内物资价值：撤离失败时只有这部分能入账
  function securedValueOf(items) {
    if (!Array.isArray(items)) return 0;
    let sum = 0;
    for (const it of items) {
      if (it && it.secured) sum += Math.max(0, Math.round(Number(it.value) || 0));
    }
    return sum;
  }

  function readStored() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  function migrateLegacy() {
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
      if (!legacy || typeof legacy !== 'object') return null;
      const d = defaults();
      const earned = num(legacy.earnings);
      d.funds = earned;
      d.totalEarned = earned;
      d.extracts = num(legacy.extracts);
      d.kills = num(legacy.kills);
      d.raids = d.extracts;
      localStorage.removeItem(LEGACY_KEY);
      return d;
    } catch (e) { return null; }
  }

  function read() {
    const raw = readStored();
    if (raw && typeof raw === 'object' && raw.version === VERSION) return normalize(raw);
    const migrated = migrateLegacy();
    if (migrated) return migrated;
    return defaults();
  }

  let data = read();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
  }
  // 读取后立刻落盘一次：默认档 / 迁移档 / 修复后的档都会写入完整 schema
  save();

  /* ---------- 查询 ---------- */
  function snapshot() { return JSON.parse(JSON.stringify(data)); }
  function isUnlocked(id) { return data.unlockedWeapons.indexOf(id) >= 0; }
  function unlockRule(id) {
    const rule = UNLOCK_RULES[id];
    return rule ? { price: rule.price, requires: rule.requires || null } : null;
  }
  function missingRequirement(id) {
    const rule = UNLOCK_RULES[id];
    if (!rule || !rule.requires) return null;
    const req = rule.requires;
    if (typeof req.extracts === 'number' && data.extracts < req.extracts) {
      return '需累计撤离 ' + req.extracts + ' 次（' + data.extracts + '/' + req.extracts + '）';
    }
    return null;
  }

  /* ---------- 写入 ---------- */
  function unlock(id) {
    if (isUnlocked(id)) return { ok: false, reason: '该武器已解锁' };
    const rule = UNLOCK_RULES[id];
    if (!rule) return { ok: false, reason: '该武器无需解锁' };
    const missing = missingRequirement(id);
    if (missing) return { ok: false, reason: missing };
    if (data.funds < rule.price) return { ok: false, reason: '资金不足，还差 ¥' + (rule.price - data.funds) };
    data.funds -= rule.price;
    data.unlockedWeapons.push(id);
    save();
    return { ok: true, price: rule.price, funds: data.funds };
  }

  function recordResult(result) {
    const success = !!(result && result.success);
    const loot = Math.max(0, Math.round(Number(result && result.loot) || 0));
    const kills = Math.max(0, Math.floor(Number(result && result.kills) || 0));
    const elapsed = Math.max(0, Math.round(Number(result && result.elapsed) || 0));
    const boxes = Math.max(0, Math.floor(Number(result && result.boxes) || 0));
    const difficulty = String((result && result.difficulty) || 'normal');
    const items = Array.isArray(result && result.items) ? result.items : [];
    // 分层死亡惩罚：撤离成功全部入账；失败仅安全箱内物资入账，其余丢失
    const secured = Math.min(loot, securedValueOf(items));
    const earned = success ? loot : secured;
    const lost = success ? 0 : Math.max(0, loot - secured);
    const now = Date.now();

    data.raids += 1;
    data.kills += kills;
    if (success) {
      data.extracts += 1;
      if (!data.bestRaid || earned > data.bestRaid.loot) {
        data.bestRaid = { loot: earned, kills, difficulty, at: now };
      }
    } else {
      data.failures += 1;
    }
    if (earned > 0) {
      data.totalEarned += earned;
      data.funds += earned;
    }
    data.history.unshift({ success, loot, earned, secured, lost, kills, elapsed, boxes, difficulty, at: now });
    if (data.history.length > HISTORY_MAX) data.history.length = HISTORY_MAX;
    save();
    return { earned, secured, lost, funds: data.funds, totalEarned: data.totalEarned };
  }

  function reset() {
    data = defaults();
    try { localStorage.removeItem(KEY); localStorage.removeItem(LEGACY_KEY); } catch (e) {}
    save();
    return snapshot();
  }

  return {
    version: VERSION, key: KEY,
    snapshot, isUnlocked, unlockRule, missingRequirement, unlock, recordResult, reset, save
  };
})();
