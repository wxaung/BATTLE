/* ============================================================
   战斗 · 客户端联机模块（WebSocket 房间与消息分发）
   ============================================================ */
const Net = {
  ws: null,
  id: null,
  room: null,
  hostId: null,
  members: [],
  connected: false,
  retryTimer: null,
  serverBase: null,
  manualClose: false,
  handlers: {},

  on(type, fn) {
    (this.handlers[type] || (this.handlers[type] = [])).push(fn);
  },
  emit(type, data) {
    (this.handlers[type] || []).forEach(fn => fn(data));
  },

  wsUrl() {
    let base;
    try { base = new URL(this.serverBase || location.origin, location.href); }
    catch (e) { base = new URL(location.href); }
    const proto = base.protocol === 'https:' ? 'wss:' : 'ws:';
    const search = this.serverBase ? (base.search || '') : (location.search || '');
    return proto + '//' + base.host + '/ws' + search;
  },
  serverOrigin() {
    try { return new URL(this.serverBase || location.origin, location.href).origin; }
    catch (e) { return location.origin; }
  },
  connect() {
    if (!location.protocol || !location.protocol.startsWith('http')) return;
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    clearTimeout(this.retryTimer);
    const url = this.wsUrl();
    let ws;
    try { ws = new WebSocket(url); } catch (e) { return; }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      ws.__opened = true;
      if (this.id) this.send({ t: 'join', code: this.room, name: this.myName(), op: this.myOp(), weapon: this.myWeapon() });
      this.emit('status', { connected: true });
    };
    ws.onclose = () => {
      const failed = !ws.__opened;
      this.connected = false;
      this.id = null; this.room = null; this.hostId = null; this.members = [];
      this.emit('status', { connected: false, failed });
      this.emit('roster', { code: null, hostId: null, members: [] });
      clearTimeout(this.retryTimer);
      if (!this.manualClose) this.retryTimer = setTimeout(() => this.connect(), 3000);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
    ws.onmessage = ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.t === 'hello') { this.id = msg.id; this.emit('hello', msg); }
      else if (msg.t === 'welcome') {
        this.room = msg.code; this.hostId = msg.hostId; this.members = msg.members || [];
        this.emit('joined', msg);
        this.emit('roster', msg);
      } else if (msg.t === 'roster') {
        this.room = msg.code; this.hostId = msg.hostId; this.members = msg.members || [];
        this.emit('roster', msg);
      } else if (msg.t === 'promoted') {
        this.hostId = msg.hostId || this.id;
        this.emit('promoted', msg);
      } else {
        this.emit(msg.t, msg);
      }
    };
  },

  myName() { return (document.getElementById('playerName') && document.getElementById('playerName').value.trim()) || '干员'; },
  myOp() { return window.__loadout ? window.__loadout.operator : 'assault'; },
  myWeapon() { return window.__loadout ? window.__loadout.weapon : 'm4a1'; },

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify(obj)); } catch (e) {}
    }
  },
  createRoom() { this.send({ t: 'create', name: this.myName(), op: this.myOp(), weapon: this.myWeapon() }); },
  joinRoom(code) { this.send({ t: 'join', code, name: this.myName(), op: this.myOp(), weapon: this.myWeapon() }); },
  leaveRoom() { this.room = null; this.hostId = null; this.members = []; this.send({ t: 'leave' }); },
  sendLoadout() { this.send({ t: 'loadout', op: this.myOp(), weapon: this.myWeapon() }); },
  startRaid(config) { this.send(Object.assign({ t: 'start' }, config)); },
  endRaid(info) { this.send(Object.assign({ t: 'end' }, info)); },
  sendInput(data) { this.send(Object.assign({ t: 'input' }, data)); },
  sendSnap(data) { this.send(Object.assign({ t: 'snap' }, data)); },
  sendEvent(data) { this.send(Object.assign({ t: 'ev' }, data)); },
  isHost() { return !!this.room && this.id === this.hostId; },
  inRoom() { return !!this.room; },
  disconnect() {
    this.manualClose = true;
    clearTimeout(this.retryTimer);
    if (this.ws) { try { this.ws.onclose = null; this.ws.close(); } catch (e) {} }
    this.ws = null;
    this.connected = false;
    this.id = null; this.room = null; this.hostId = null; this.members = [];
    this.emit('status', { connected: false });
    this.emit('roster', { code: null, hostId: null, members: [] });
    this.manualClose = false;
  },
  setServer(url) {
    let u = String(url || '').trim();
    if (!u) u = location.origin;
    if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
    try {
      const parsed = new URL(u, location.href);
      let search = parsed.search || '';
      // 公网网关校验 sharecode：切换到公网域名时若地址未带，则沿用当前页面的分享码
      if (parsed.hostname === 'combat-extract-ops.app.workbuddy.host' &&
          !new URLSearchParams(search).has('sharecode')) {
        const sc = new URLSearchParams(location.search).get('sharecode');
        if (sc) search = '?sharecode=' + encodeURIComponent(sc);
      }
      u = parsed.origin + search;
    } catch (e) { return false; }
    this.serverBase = u;
    this.disconnect();
    this.connect();
    return true;
  }
};
