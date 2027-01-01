'use strict';

// node --test tests/boat-server.test.cjs
// Set BITE_TIME_TEST_TCP=1 to use a local TCP port instead of memory sockets.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Duplex } = require('node:stream');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { createBoatServer } = require('../boat-server.cjs');

const water = { type: 'water', loc: 'reef', spot: 'lagoon', timeMin: 330.2, day: 1,
  tideOffset: 34, lunarEpoch: 12.25, wx: 'sunny' };
const battle = { type: 'status', phase: 'battle', cast: 42, dist: 14, x: .4, net: true };

async function throughMemory(server, path, method, headers, body) {
  // Node's HTTP parser and response writer run just as on the network.
  const pieces = [];
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, cb) { pieces.push(chunk); cb(); }
  });
  socket.remoteAddress = '127.0.0.1';
  const finish = once(socket, 'finish');
  server.emit('connection', socket);
  const lines = Object.entries(headers).map(([name, value]) => name + ': ' + value);
  socket.push(Buffer.from([method + ' ' + path + ' HTTP/1.0', 'Host: localhost', 'Connection: close',
    ...lines, 'Content-Length: ' + Buffer.byteLength(body), '', body].join('\r\n')));
  await finish;
  socket.destroy();
  const response = Buffer.concat(pieces);
  const boundary = response.indexOf('\r\n\r\n');
  assert(boundary > 0);
  return { status: Number(response.toString('ascii', 0, 12).split(' ')[1]), text: response.toString('utf8', boundary + 4) };
}

async function setup(t, options = {}) {
  const server = createBoatServer({ pollMs: 400, ...options });
  t.after(() => server.close());
  let url;
  if (process.env.BITE_TIME_TEST_TCP === '1') {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port;
  }
  async function request(path, body, code = 200, headers = {}) {
    const method = body === undefined ? 'GET' : 'POST';
    headers = { 'Content-Type': 'application/json', ...headers };
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    let result;
    if (url) {
      const response = await fetch(url + path, { method, headers, body: text });
      result = { status: response.status, text: await response.text() };
    } else result = await throughMemory(server, path, method, headers, text || '');
    assert.equal(result.status, code, path + ' expected ' + code + ', got ' + result.status);
    return result.text.startsWith('{') ? JSON.parse(result.text) : result.text;
  }
  const post = (action, body = {}, code) => request('/boat/' + action, body, code);
  const poll = (token, after = 0, code) => post('poll', { token, after }, code);
  const send = (token, data, code) => post('send', { token, data }, code);
  async function pair() {
    const host = await post('create');
    const guest = await post('join', { code: host.code });
    const { requestId } = await poll(host.token);
    await post('accept', { token: host.token, requestId });
    return { host: host.token, guest: guest.token, code: host.code };
  }
  return { request, post, poll, send, pair };
}

test('Only the game and version endpoint are accessible by GET', async t => {
  const { request } = await setup(t);
  assert.deepEqual(await request('/boat/health'), { ok: true, version: 1 });
  const game = await request('/play/?invite=123456');
  assert(game.includes('Bite Time') && game.includes('const SPECIES'));
  assert((await request('/')) === game);
  for (const path of ['/boat/create', '/boat-server.cjs', '/.git/config', '/README.md', '/play/index.html']) {
    await request(path, undefined, 404);
  }
  await request('/boat/create', '{', 400);
  await request('/boat/create', null, 400);
  await request('/boat/create', 'x'.repeat(5200), 413);
  await request('/boat/create', {}, 415, { 'Content-Type': 'text/plain' });
  await request('/boat/create', {}, 403, { Origin: 'https://example.org' });
});

test('Approval required, stale and declined requests cannot control the next seat', async t => {
  const { post, poll, send } = await setup(t);
  const host = await post('create');
  assert.match(host.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(host.status, 'waiting');
  assert.equal(host.role, 'host');
  await post('join', { code: 'ZZ0ZZ0' }, 404);
  await poll(host.code, 0, 401);
  const waiting = await poll(host.token);
  const request = poll(host.token, waiting.seq);
  const guest = await post('join', { code: host.code.toLowerCase() });
  assert.notEqual(guest.token, host.token);
  assert.equal(guest.status, 'pending');
  assert.equal(guest.role, 'guest');
  const { requestId, status } = await request;
  assert.equal(status, 'pending');
  assert(requestId && requestId !== guest.token);
  assert.equal((await poll(guest.token)).requestId, null);
  await post('join', { code: host.code }, 409);
  await send(host.token, water, 409);
  await send(guest.token, battle, 409);
  await post('accept', { token: guest.token, requestId }, 403);
  await post('decline', { token: host.token, requestId });
  assert.equal((await poll(guest.token)).status, 'declined');
  assert.equal((await poll(host.token)).status, 'waiting');
  const replacement = await post('join', { code: host.code });
  await post('accept', { token: host.token, requestId }, 409);
  await post('accept', { token: host.token, requestId: (await poll(host.token)).requestId });
  assert.equal((await poll(replacement.token)).status, 'paired');
  await send(guest.token, battle, 410);
  await post('join', { code: host.code }, 409);
});

test('Boat, fight, partner net and cooperative catch events are ordered, replayable and private', async t => {
  const { post, poll, send, pair } = await setup(t);
  const { host, guest, code } = await pair();
  const other = await pair();
  assert.notEqual(other.code, code);
  const initial = await poll(guest);
  const onWater = poll(guest, initial.seq);
  await send(host, water);
  const ocean = await onWater;
  assert.deepEqual(ocean.events, [{ seq: initial.seq + 1, data: water }]);
  assert.deepEqual(await poll(guest, initial.seq), ocean);
  await send(host, battle);
  const closer = { ...battle, dist: 5 };
  await send(host, closer);
  const nearBoat = await poll(guest, ocean.seq);
  assert.deepEqual(nearBoat.events, [{ seq: nearBoat.seq, data: closer }]);
  const net = { type: 'net', cast: 42 };
  await send(guest, net);
  assert.deepEqual((await poll(host)).events.map(e => e.data), [net]);
  const landed = { type: 'catch', sp: 'wrasse', size: 67, net: true, cast: 42 };
  const signal = { type: 'signal', id: 'nice' };
  const ready = { type: 'ready', minutes: 15 };
  for (const event of [landed, signal, ready]) await send(host, event);
  const messages = await poll(guest, nearBoat.seq);
  assert.deepEqual(messages.events.map(e => e.data), [landed, signal, ready]);
  assert.deepEqual(messages.events.map(e => e.seq), [nearBoat.seq + 1, nearBoat.seq + 2, nearBoat.seq + 3]);
  assert.deepEqual((await poll(other.guest)).events, []);
  await post('leave', { token: guest });
  assert.equal((await poll(host)).status, 'waiting');
  const second = await post('join', { code });
  await post('accept', { token: host, requestId: (await poll(host)).requestId });
  assert.deepEqual((await poll(second.token)).events, []);
  assert.deepEqual((await poll(host)).events, []);
  await post('leave', { token: host });
  assert.equal((await poll(second.token)).status, 'closed');
  await post('join', { code }, 404);
});

test('No chat, protected waters, invalid payloads or guest steering', async t => {
  const { pair, poll, send } = await setup(t);
  const { host, guest } = await pair();
  await send(guest, water, 403);
  await poll(guest, -1, 400);
  for (const data of [null, 'text', [], { type: 'chat' }, { type: 'signal', id: 'hello' },
    { type: 'signal', id: 'nice', message: 'text' }, { type: 'net', cast: null },
    { ...water, loc: 'caribbean' }, { ...water, spot: 'green' }, { ...water, loc: { toString: null } },
    { ...water, wxMinutes: 91 }, { ...water, wxMinutes: -1 }, { ...water, wx: 'invalid' },
    { ...battle, phase: 'constructor' }, { ...battle, x: 2 }, { ...battle, cast: -1 },
    { type: 'catch', sp: '<b>', cast: 2, size: 31, net: false }, { type: 'ready', minutes: 100 },
    { type: 'signal', id: 'A'.repeat(4096) }]) await send(host, data, 400);
  assert.deepEqual((await poll(guest)).events, []);
});

test('Only the skipper can drive, and a reconnect sees the latest boat position', async t => {
  const { pair, poll, send } = await setup(t);
  const { host, guest } = await pair();
  const drive = { type: 'drive', x: 0, y: .25, heading: -3.12, spot: 'bommies', target: 'edge', moving: true };
  const sailing = { type: 'status', cast: 0, phase: 'sailing' };
  await send(guest, drive, 403);
  for (const bad of [{ x: 1.2 }, { y: -2 }, { heading: 8 }, { spot: '?' }, { moving: 0 },
    { target: 'green' }, { target: 'creef' }, { fishing: true }, { fishing: true, moving: false }]) {
    await send(host, { ...drive, ...bad }, 400);
  }
  await send(host, drive);
  await send(host, sailing);
  const anchored = { ...drive, x: .9, heading: 1.2, moving: false, spot: 'edge', fishing: true };
  await send(host, anchored);
  assert.deepEqual((await poll(guest)).events.map(e => e.data), [sailing, anchored]);
});

test('Poll heartbeat, stalled guest cleanup and host expiry', async t => {
  let ms = 0;
  const { post, poll, pair } = await setup(t, { now: () => ms, pollMs: 8, idleMs: 60 });
  const { host, guest, code } = await pair();
  const paired = await poll(host);
  assert.deepEqual(await poll(host, paired.seq), paired);
  ms = 45;
  await poll(host);
  ms = 75;
  await delay(90);
  assert.equal((await poll(host)).status, 'waiting');
  await poll(guest, 0, 401);
  const replacement = await post('join', { code });
  ms = 120;
  await poll(replacement.token);
  ms = 139;
  await delay(90);
  assert.equal((await poll(replacement.token)).status, 'closed');
  await post('join', { code }, 404);
});

test('Limits repeated guesses and excessive updates', async t => {
  const { post, send, pair } = await setup(t, { now: () => 1 });
  const { host } = await pair();
  for (let i = 0; i < 22; i++) await post('join', { code: '000000' }, 404);
  await post('join', { code: '000000' }, 429);
  for (let i = 0; i < 30; i++) await send(host, battle);
  await send(host, battle, 429);
});
