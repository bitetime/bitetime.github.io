'use strict';

// Run with Node 20+ using "node boat-server.cjs". Serve the same origin for
// the game and API. Use one instance behind HTTPS for internet play.
const http = require('node:http');
const { createReadStream } = require('node:fs');
const { join } = require('node:path');
const { networkInterfaces } = require('node:os');
const { randomBytes, randomInt } = require('node:crypto');

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const fishingSpots = {
  estuary: ['flats', 'weed', 'drop', 'racks', 'channel'],
  reef: ['lagoon', 'bommies', 'edge', 'wall', 'open'],
  alaska: ['rivermouth', 'riffle', 'pool', 'kelpforest', 'grounds'],
  caribbean: ['bflats', 'mangrove', 'creef', 'blueedge', 'weedline', 'bluewater']
};
const secret = () => randomBytes(24).toString('base64url');
const roomCode = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
const identifier = value => typeof value === 'string' && /^[a-z][a-z0-9]{0,31}$/i.test(value) &&
  !Object.hasOwn(Object.prototype, value);
const routes = new Set(['create', 'join', 'poll', 'accept', 'decline', 'send', 'leave']);
const isObject = obj => obj !== null && typeof obj === 'object' && !Array.isArray(obj);

function reply(res, code, body) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function validData(data) {
  if (!isObject(data) || Buffer.byteLength(JSON.stringify(data)) > 4096) return false;
  const only = (...fields) => Object.keys(data).every(key => key === 'type' || fields.includes(key));
  const range = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
  const cast = Number.isSafeInteger(data.cast) && data.cast >= 0;
  switch (data.type) {
    case 'water':
      return only('loc', 'spot', 'timeMin', 'day', 'tideOffset', 'lunarEpoch', 'wx', 'wxMinutes') &&
        (data.wxMinutes === undefined || range(data.wxMinutes,0,90)) &&
        typeof data.loc === 'string' && Object.hasOwn(fishingSpots, data.loc) &&
        fishingSpots[data.loc].includes(data.spot) && range(data.timeMin, 0, 1440) &&
        range(data.day, 0, 10000000) && range(data.tideOffset, -1440, 1440) &&
        Number.isFinite(data.lunarEpoch) && ['sunny', 'cloudy', 'falling', 'storm', 'snow', 'clearing'].includes(data.wx);
    case 'status':
      return only('phase', 'cast', 'dist', 'x', 'net') && cast &&
        ['aim', 'wait', 'bite', 'battle', 'retrieve', 'rig', 'dock', 'catch', 'sailing'].includes(data.phase) &&
        (data.dist == null || range(data.dist, -1, 250)) && (data.x == null || range(data.x, 0, 1)) &&
        (data.net == null || typeof data.net === 'boolean');
    case 'drive':
      return only('x', 'y', 'heading', 'spot', 'moving', 'power', 'speed', 'target', 'fishing') &&
        Object.values(fishingSpots).some(list => list.includes(data.spot) &&
          (data.target == null || list.includes(data.target))) &&
        (data.fishing === undefined || typeof data.fishing === 'boolean' &&
          (!data.fishing || (!data.moving && (!data.target || data.target === data.spot)))) &&
        (data.power===undefined || ['stop','cruise','troll'].includes(data.power)) &&
        (data.speed===undefined || range(data.speed,0,1)) &&
        range(data.x, 0, 1) && range(data.y, 0, 1) && range(data.heading, -6.4, 6.4) &&
        typeof data.moving === 'boolean';
    case 'catch':
      return only('cast', 'sp', 'size', 'net') && cast &&
        identifier(data.sp) &&
        Number.isInteger(data.size) && range(data.size, 1, 2000) && typeof data.net === 'boolean';
    case 'net':
      return only('cast') && cast;
    case 'signal':
      return only('id') && ['nice', 'ready', 'help', 'together', 'tip'].includes(data.id);
    case 'ready':
      return only('minutes') && [0, 5, 10, 15, 60].includes(data.minutes);
    default:
      return false;
  }
}

function createBoatServer({ now = Date.now, pollMs = 12000, idleMs = 180000 } = {}) {
  // Secrets stay in POST bodies. The invite code can only request a seat.
  const rooms = new Map(), users = new Map(), limits = new Map();

  function rateOK(key, burst, perSecond) {
    const time = now();
    if (!limits.has(key) && limits.size >= 10000) return false;
    const entry = limits.get(key) || { credits: burst, time };
    entry.credits = Math.min(burst, entry.credits + (time - entry.time) * perSecond / 1000);
    entry.time = time;
    limits.set(key, entry);
    if (entry.credits < 1) return false;
    entry.credits--;
    return true;
  }

  function newSeat(room, role, status) {
    const user = { room, role, status, token: secret(), lastSeen: now(), seq: 1, events: [], poll: null };
    users.set(user.token, user);
    room[role] = user;
    return user;
  }
  function flush(user) {
    if (!user.poll) return;
    const { res, timer } = user.poll;
    user.poll = null;
    clearTimeout(timer);
    reply(res, 200, {
      status: user.status, seq: user.seq, events: user.events,
      requestId: user.role === 'host' && user.status === 'pending' ? user.room.requestId : null
    });
  }
  function change(user, status) {
    user.status = status;
    user.events = [];
    user.seq++;
    flush(user);
  }
  function endSeat(user, status) {
    user.room = null;
    user.lastSeen = now();
    change(user, status);
  }
  function leave(user, status = 'closed') {
    const room = user.room;
    if (!room) return;
    if (user === room.host) {
      rooms.delete(room.code);
      if (room.guest) endSeat(room.guest, 'closed');
    } else {
      room.guest = null;
      room.requestId = null;
      change(room.host, 'waiting');
    }
    // Keep terminal states briefly so a reconnecting client sees the reason.
    endSeat(user, status);
  }
  function sweep() {
    for (const [token, user] of users) {
      if (now() - user.lastSeen >= idleMs) {
        leave(user);
        users.delete(token);
      }
    }
    for (const [key, entry] of limits) {
      if (now() - entry.time > 120000) limits.delete(key);
    }
  }

  function route(action, body, ip, res) {
    const fail = (code, error) => reply(res, code, { error });
    const ok = () => reply(res, 200, { ok: true });
    if (!isObject(body)) return fail(400, 'Expected a JSON object.');
    if (action === 'create' || action === 'join') {
      if (!rateOK('invite:' + ip, 24, 0.4)) return fail(429, 'Too many invites. Try again shortly.');
      if (users.size >= 2500) return fail(503, 'All boats are busy. Try again soon.');
      let user;
      if (action === 'create') {
        let code;
        do { code = roomCode(); } while (rooms.has(code));
        const room = { code, host: null, guest: null, requestId: null };
        rooms.set(code, room);
        user = newSeat(room, 'host', 'waiting');
      } else {
        const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
        const room = rooms.get(code);
        if (!room) return fail(404, 'Check the code or ask for a new invite.');
        if (room.guest) return fail(409, 'That boat already has a second angler.');
        room.requestId = secret();
        user = newSeat(room, 'guest', 'pending');
        change(room.host, 'pending');
      }
      return reply(res, 200, { token: user.token, role: user.role, status: user.status, code: user.room.code });
    }

    const user = users.get(body.token);
    if (!user) return fail(401, 'Boat session expired. Rejoin with a new invite.');
    const room = user.room;
    if (room) user.lastSeen = now();
    if (action === 'poll') {
      const after = body.after ?? 0;
      if (!Number.isSafeInteger(after) || after < 0 || after > user.seq) return fail(400, 'Invalid event sequence.');
      // Acknowledge only events the client has processed. Repeating a poll after
      // a network interruption delivers the same events again, in order.
      flush(user);
      user.events = user.events.filter(event => event.seq > after);
      const timer = setTimeout(() => flush(user), pollMs);
      user.poll = { res, timer };
      res.on('close', () => {
        clearTimeout(timer);
        if (user.poll?.res === res) user.poll = null;
      });
      if (after < user.seq || !room) flush(user);
      return;
    }
    if (action === 'leave') {
      leave(user);
      return ok();
    }
    if (!room) return fail(410, 'That boat session has ended.');
    if (action === 'accept' || action === 'decline') {
      if (user !== room.host) return fail(403, 'Only the host can accept or decline a request.');
      if (user.status !== 'pending' || body.requestId !== room.requestId) {
        return fail(409, 'That join request is no longer active.');
      }
      if (action === 'decline') leave(room.guest, 'declined');
      else {
        room.requestId = null;
        change(room.guest, 'paired');
        change(user, 'paired');
      }
      return ok();
    }
    if (user.status !== 'paired') return fail(409, 'Wait for both anglers to join.');
    if (!validData(body.data)) return fail(400, 'Invalid game event.');
    if (['water', 'drive'].includes(body.data.type) && user !== room.host) return fail(403, 'Only the skipper can steer.');
    if (!rateOK('send:' + user.token, 30, 12)) return fail(429, 'Too many game events.');
    const peer = user === room.host ? room.guest : room.host;
    // Coalesce snapshots when a player briefly backgrounds the app. Keep
    // catches, net attempts and other one-off messages in order.
    const snapshots = ['status', 'water', 'drive'];
    if (snapshots.includes(body.data.type)) {
      for (let i = peer.events.length - 1; i >= 0; i--) {
        const type = peer.events[i].data.type;
        if (!snapshots.includes(type)) break;
        if (type === body.data.type) {
          peer.events.splice(i, 1);
          break;
        }
      }
    }
    if (peer.events.length >= 256) return fail(429, 'Waiting for your fishing partner to reconnect.');
    peer.events.push({ seq: ++peer.seq, data: body.data });
    flush(peer);
    return ok();
  }

  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const path = req.url.split('?')[0];
    if (req.method === 'GET' && ['/', '/play/', '/play'].includes(path)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const file = createReadStream(join(__dirname, 'index.html'));
      file.on('error', () => reply(res, 500, { error: 'Game file unavailable.' }));
      res.on('close', () => file.destroy());
      file.pipe(res);
      return;
    }
    if (req.method === 'GET' && path === '/boat/health') return reply(res, 200, { ok: true, version: 1 });
    const action = path.slice(6);
    if (req.method !== 'POST' || !path.startsWith('/boat/') || !routes.has(action)) {
      return reply(res, 404, { error: 'Unknown route.' });
    }
    const origin = req.headers.origin;
    if (origin && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host) {
      return reply(res, 403, { error: 'Please open the game on the boat server.' });
    }
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return reply(res, 415, { error: 'Use application/json.' });
    }
    const ip = req.socket.remoteAddress;
    if (!rateOK('requests:' + ip, 150, 60)) return reply(res, 429, { error: 'Too many requests. Try again soon.' });
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= 5120) chunks.push(chunk);
      else if (!res.writableEnded) reply(res, 413, { error: 'Message too large.' });
    });
    req.on('error', () => res.destroy());
    req.on('end', () => {
      if (res.writableEnded || req.aborted) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString()); }
      catch { return reply(res, 400, { error: 'Invalid JSON.' }); }
      route(action, body, ip, res);
    });
  });
  const cleanup = setInterval(sweep, Math.min(10000, idleMs)).unref();
  server.once('close', () => clearInterval(cleanup));
  server.requestTimeout = 20000;
  return server;
}

module.exports = { createBoatServer };
if (require.main === module) {
  const host = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT || 8123);
  const server = createBoatServer();
  server.on('error', error => {
    console.error('Unable to start the boat server (' + error.code + '). Try another HOST or PORT.');
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    const port = server.address().port;
    const local = host === '0.0.0.0' ? 'localhost' : host.includes(':') ? '[' + host + ']' : host;
    console.log('Bite Time is ready at http://' + local + ':' + port + '/play/');
    if (host === '0.0.0.0') {
      const localAddresses = Object.values(networkInterfaces()).flat().filter(nic =>
        nic.family === 'IPv4' && !nic.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(nic.address));
      if (localAddresses.length) {
        console.log('Open the same address on both devices on your trusted Wi-Fi network.');
        for (const nic of localAddresses) console.log('  http://' + nic.address + ':' + port + '/play/');
      }
    }
  });
}
