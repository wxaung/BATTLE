/* ============================================================
   战斗 · 联机服务器（零外部依赖：HTTP 静态托管 + RFC6455 WebSocket）
   运行：node server.js  或双击打包后的 战斗.exe
   可选环境变量：PORT=8787  HOST=0.0.0.0  NO_BROWSER=1
   ============================================================ */
'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let sea = null;
try { sea = require('node:sea'); } catch (e) {}
const IN_SEA = !!(sea && sea.isSea());
const ASSETS = ['index.html', 'style.css', 'data.js', 'profile.js', 'game.js', 'net.js'];
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
let actualPort = PORT;
const ROOT = __dirname;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const rooms = new Map();       // code -> { code, hostId, members: Map<id, client> }
let nextId = 1;

function sendText(sock, str) {
  if (!sock || sock.destroyed || !sock.writable) return;
  try {
    const payload = Buffer.from(str, 'utf8');
    const n = payload.length;
    let header;
    if (n < 126) header = Buffer.from([0x81, n]);
    else if (n < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(n, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(n, 6); }
    sock.write(Buffer.concat([header, payload]));
  } catch (e) {}
}
function sendJSON(sock, obj) { sendText(sock, JSON.stringify(obj)); }
function sendControl(sock, opcode, payload = Buffer.alloc(0)) {
  if (!sock || sock.destroyed) return;
  try { sock.write(Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload])); } catch (e) {}
}

function parseFrames(buf) {
  const frames = [];
  let offset = 0;
  while (buf.length - offset >= 2) {
    const b0 = buf[offset], b1 = buf[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (buf.length - pos < 2) break;
      len = buf.readUInt16BE(pos); pos += 2;
    } else if (len === 127) {
      if (buf.length - pos < 8) break;
      const hi = buf.readUInt32BE(pos), lo = buf.readUInt32BE(pos + 4);
      len = hi * 4294967296 + lo; pos += 8;
    }
    if (len > 4 * 1024 * 1024) return { error: true, frames, rest: Buffer.alloc(0) };
    const need = len + (masked ? 4 : 0);
    if (buf.length - pos < need) break;
    let mask = null;
    if (masked) { mask = buf.subarray(pos, pos + 4); pos += 4; }
    let payload = buf.subarray(pos, pos + len);
    if (masked) {
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
      payload = out;
    }
    frames.push({ fin, opcode, payload });
    offset = pos + len;
  }
  return { frames, rest: buf.subarray(offset) };
}

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += chars[crypto.randomInt(chars.length)];
  } while (rooms.has(code));
  return code;
}

function roster(room) {
  return Array.from(room.members.values()).map(c => ({ id: c.id, name: c.name, op: c.op, weapon: c.weapon }));
}
function broadcastRoster(room) {
  const msg = JSON.stringify({ t: 'roster', code: room.code, hostId: room.hostId, members: roster(room) });
  for (const c of room.members.values()) sendText(c.ws, msg);
}
function relayToOthers(room, fromId, obj) {
  const msg = JSON.stringify(obj);
  for (const c of room.members.values()) if (c.id !== fromId) sendText(c.ws, msg);
}

function handleMessage(client, str) {
  let msg;
  try { msg = JSON.parse(str); } catch (e) { return; }
  if (!msg || typeof msg.t !== 'string') return;

  if (msg.t === 'create') {
    leaveRoom(client);
    const code = genCode();
    const room = { code, hostId: client.id, members: new Map([[client.id, client]]) };
    rooms.set(code, room);
    client.room = code;
    client.name = String(msg.name || '干员').slice(0, 12);
    client.op = msg.op || 'assault';
    client.weapon = msg.weapon || 'm4a1';
    sendJSON(client.ws, { t: 'welcome', id: client.id, code, hostId: room.hostId, members: roster(room) });
    broadcastRoster(room);
    return;
  }

  if (msg.t === 'join') {
    const code = String(msg.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) { sendJSON(client.ws, { t: 'error', text: '房间不存在或已关闭' }); return; }
    if (room.members.size >= 4) { sendJSON(client.ws, { t: 'error', text: '房间人数已满（最多 4 人）' }); return; }
    leaveRoom(client);
    room.members.set(client.id, client);
    client.room = code;
    client.name = String(msg.name || '干员').slice(0, 12);
    client.op = msg.op || 'assault';
    client.weapon = msg.weapon || 'm4a1';
    sendJSON(client.ws, { t: 'welcome', id: client.id, code, hostId: room.hostId, members: roster(room) });
    broadcastRoster(room);
    return;
  }

  if (msg.t === 'loadout') {
    client.op = msg.op || client.op;
    client.weapon = msg.weapon || client.weapon;
    const room = rooms.get(client.room);
    if (room) broadcastRoster(room);
    return;
  }

  if (msg.t === 'leave') { leaveRoom(client); return; }

  const room = rooms.get(client.room);
  if (!room) return;

  if (msg.t === 'start') {
    if (room.hostId !== client.id) return;
    const payload = Object.assign({}, msg, { t: 'start', hostId: client.id });
    for (const c of room.members.values()) if (c.id !== client.id) sendJSON(c.ws, payload);
    return;
  }
  if (msg.t === 'end') {
    if (room.hostId !== client.id) return;
    const payload = Object.assign({}, msg, { t: 'end' });
    for (const c of room.members.values()) if (c.id !== client.id) sendJSON(c.ws, payload);
    return;
  }
  // 其余消息（input / snap / event）转发给房间内其他成员
  relayToOthers(room, client.id, Object.assign({}, msg, { from: client.id }));
}

function leaveRoom(client) {
  const code = client.room;
  if (!code) return;
  const room = rooms.get(code);
  client.room = null;
  if (!room) return;
  room.members.delete(client.id);
  if (room.members.size === 0) { rooms.delete(code); return; }
  if (room.hostId === client.id) {
    room.hostId = room.members.keys().next().value;
    sendJSON(room.members.get(room.hostId).ws, { t: 'promoted', code: room.code });
  }
  broadcastRoster(room);
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  if (req.url.split('?')[0] === '/info') {
    const ips = [];
    for (const list of Object.values(require('os').networkInterfaces())) {
      for (const it of list || []) {
        if (it.family === 'IPv4' && !it.internal && ips.indexOf(it.address) < 0) ips.push(it.address);
      }
    }
    const score = ip => {
      const p = ip.split('.').map(Number);
      if (p[0] === 192 && p[1] === 168) return 0;
      if (p[0] === 10) return 1;
      if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return 2;
      return 3;
    };
    ips.sort((a, b) => score(a) - score(b));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ ok: true, port: actualPort, lanIps: ips, sea: IN_SEA }));
    return;
  }
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { res.writeHead(400); res.end(); return; }
  if (urlPath === '/') urlPath = '/index.html';
  const rel = urlPath.replace(/^\/+/, '');
  // 白名单：只对外提供 ASSETS 中的游戏文件（SEA 与普通 Node 模式一致），项目内其他文件一律 404
  if (!ASSETS.includes(rel)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
  if (IN_SEA) {
    const data = Buffer.from(sea.getAsset(rel));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
    return;
  }
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  if (req.url.split('?')[0] !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  socket.setNoDelay(true);
  const client = { id: 'P' + (nextId++).toString(36).padStart(5, '0'), ws: socket, room: null, name: '干员', op: 'assault', weapon: 'm4a1', buf: Buffer.alloc(0), frag: [] };
  sendJSON(socket, { t: 'hello', id: client.id });
  socket.on('data', chunk => {
    client.buf = Buffer.concat([client.buf, chunk]);
    const { frames, rest, error } = parseFrames(client.buf);
    client.buf = rest;
    if (error) { socket.destroy(); return; }
    for (const f of frames) {
      if (f.opcode === 0x8) { socket.end(); return; }
      if (f.opcode === 0x9) { sendControl(socket, 0xA, f.payload); continue; }
      if (f.opcode === 0xA) continue;
      if (f.opcode === 0x1 || f.opcode === 0x2 || f.opcode === 0x0) {
        client.frag.push(f.payload);
        if (f.fin) {
          const full = Buffer.concat(client.frag).toString('utf8');
          client.frag = [];
          handleMessage(client, full);
        }
      }
    }
  });
  const cleanup = () => {
    leaveRoom(client);
    try { socket.destroy(); } catch (e) {}
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

const keepAlive = setInterval(() => {
  for (const room of rooms.values()) {
    for (const c of room.members.values()) sendControl(c.ws, 0x9);
  }
}, 25000);

function openBrowser(url) {
  if (process.env.NO_BROWSER) return;
  try {
    const cp = require('child_process');
    if (process.platform === 'win32') cp.exec('start "" "' + url + '"', { windowsHide: true });
    else if (process.platform === 'darwin') cp.exec('open "' + url + '"');
    else cp.exec('xdg-open "' + url + '"');
  } catch (e) {}
}

function portFree(port, host) {
  return new Promise(resolve => {
    const probe = require('net').createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
}

async function listen() {
  let port = PORT;
  if (!process.env.PORT) {
    for (let i = 0; i < 10; i++) {
      if (await portFree(port, HOST)) break;
      port++;
    }
  }
  server.once('error', err => {
    console.error('服务启动失败：' + err.message);
    process.exit(1);
  });
  server.listen(port, HOST, () => {
    actualPort = port;
    const url = 'http://' + (HOST === '0.0.0.0' ? '127.0.0.1' : HOST) + ':' + port;
    console.log('战斗联机服务已启动: ' + url);
    if (IN_SEA) openBrowser(url);
  });
}
listen();
process.on('SIGINT', () => { clearInterval(keepAlive); server.close(() => process.exit(0)); });
