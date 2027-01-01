// node tests/crew-tests.cjs index.html
// Two isolated browser contexts and the actual Node relay, entirely in memory.
// Anonymous test states only. No sockets, accounts, persisted saves or packages.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { webcrypto } = require('node:crypto');
const { setTimeout: pause } = require('node:timers/promises');
const { createClient } = require('./reef-tests.cjs');

const gamePath = path.resolve(process.argv[2] || 'index.html');
const { createBoatServer } = require(path.join(path.dirname(gamePath), 'boat-server.cjs'));
const relay = createBoatServer({pollMs:150});
const baseURL = 'http://test.local/play/';
const exchanges = [];
const tabs = [];

// Replace only HTTP transport. Server routing, checks, messages and long polls run unmodified.
function relayFetch(name, input, options = {}) {
  const url = new URL(input, baseURL);
  assert.equal(url.origin,'http://test.local');
  const headers = Object.fromEntries(new Headers(options.headers));
  const req = Object.assign(Readable.from(options.body ? [Buffer.from(options.body)] : []), {
    method: options.method || 'GET', url:url.pathname + url.search,
    headers: {...headers, origin:url.origin, host:url.host}, socket: {remoteAddress:'127.0.0.1'},
  });
  const action = url.pathname.slice(6);
  const sent = options.body && JSON.parse(options.body);
  return new Promise((resolve,reject) => {
    const res = new EventEmitter();
    let status = 200;
    const responseHeaders = new Headers();
    const abort = () => {
      res.destroyed = true;
      res.emit('close');
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    res.setHeader = (key,value) => responseHeaders.set(key,value);
    res.writeHead = (code,head) => {
      status = code;
      for (const [key,value] of Object.entries(head || {})) res.setHeader(key,value);
    };
    res.end = body => {
      res.writableEnded = true;
      options.signal?.removeEventListener('abort',abort);
      const data = JSON.parse(body);
      exchanges.push({name, action, status, state:data.status, type:sent?.data?.type, error:data.error,
        received:data.events?.map(event => event.data.type)});
      res.emit('close');
      resolve(new Response(body,{status, headers: responseHeaders}));
    };
    if (options.signal?.aborted) return abort();
    options.signal?.addEventListener('abort',abort, {once:true});
    relay.emit('request',req,res);
  });
}

function makeTab(name, home) {
  const timers = new Set();
  let now = 10000;
  const browser = {
    crypto:webcrypto, location:new URL(baseURL), performance:{now:()=>now}, AbortController,
    fetch:(input,opts) => relayFetch(name,input,opts),
    setInterval(fn,ms,...args) {
      const timer = setInterval(fn,ms,...args);
      timers.add(timer);
      return timer;
    },
    setTimeout(fn,ms,...args) {
      const timer = setTimeout(() => { timers.delete(timer); fn(...args); },ms);
      timers.add(timer);
      return timer;
    },
    clearInterval(timer) { clearInterval(timer); timers.delete(timer); },
    clearTimeout(timer) { clearTimeout(timer); timers.delete(timer); },
  };
  const globals = {crypto:webcrypto, location:browser.location, fetch:browser.fetch,
    performance:browser.performance, URL, URLSearchParams, AbortController, TextEncoder, TextDecoder,
    AbortSignal, atob, btoa, DOMException, structuredClone};
  const context = createClient(gamePath, {globals,browser});
  const run = script => vm.runInContext(script,context,{filename:name + '.test.js',timeout:4000});
  const tab = {
    name, run, advance(ms) { now += ms; },
    close() { for (const timer of timers) clearTimeout(timer); timers.clear(); },
  };
  tabs.push(tab);
  run('Math.random = () => .5; S.loc = ' + JSON.stringify(home) + '; save(); renderDock(); show("dock");');
  run(`
    function checkFishingView(){
      assert.equal(current,'fight');
      assert(!byId('scr-sail').classList.contains('active'));
      assert(byId('scr-fight').classList.contains('active'));
      const rod=photographRod, crank=drawReelCrank;
      let rods=0,reels=0;
      try {
        photographRod=(...args)=>{rods++; return rod(...args)};
        drawReelCrank=(...args)=>{reels++; return crank(...args)};
        drawFight();
        assert.equal(rods,1,'Expected the first-person rod in '+fight.phase);
        assert.equal(reels,1,'Expected the reel in '+fight.phase);
      } finally {
        photographRod=rod;
        drawReelCrank=crank;
      }
    }
  `);
  assert.equal(run('typeof Boat'),'object','Expected the game client to include Boat');
  return tab;
}

function sent(tab,type) {
  return exchanges.filter(e => e.name===tab.name && e.action==='send' && e.type===type && e.status===200).length;
}
async function waitFor(label,check) {
  const deadline = Date.now()+5000;
  while (!check()) {
    const failed = exchanges.find(e => e.status >= 400);
    if (failed) throw Error(label + ': ' + JSON.stringify(failed));
    if (Date.now()>deadline) throw Error('Timed out: ' + label);
    await pause(20);
    for (const tab of tabs) tab.advance(20);
  }
}

function startCast(tab) {
  tab.run(`
    assert.equal(S.loc,'reef');
    assert.equal(plan.spot,'lagoon');
    Object.assign(plan,{bait:'prawn',line:'medium',hook:'medium'});
    checkReady();
    assert(!byId('btn-cast').disabled);
    doCast();
    assert.equal(fight.phase,'aim');
    checkFishingView();
    fight.marker=.5;
    castTap();
    assert.equal(fight.phase,'wait');
    checkFishingView();
    Boat.tick();
  `);
}
function hookFish(tab) {
  tab.advance(1200);
  tab.run(`
    beginBite('stripey',null);
    checkFishingView();
    startBattle(true);
    assert.equal(fight.phase,'battle');
    fight.dist=7;
    checkFishingView();
    Boat.tick();
  `);
}
function landFish(tab) {
  tab.run(`
    for(let i=0; fight && i<1000; i++) {
      fight.holding=!fight.running && fight.tension<65;
      fightTick();
    }
    assert.equal(current,'catch');
    assert.equal(S.caught.stripey,1);
    assert.equal(S.best.stripey.spot,'lagoon');
    Boat.tick();
  `);
}

async function testHelm(host, guest) {
  // Both rods are out of the water. Only the skipper can ask to drive.
  for (const tab of tabs) {
    // Sailing broadcasts movement on animation frames. Only step the helm's
    // frames, leaving the main game's aim, bite and reel timing under test control.
    const frames = new Map();
    let nextFrame = 1;
    const advance = tab.advance;
    tab.advance = ms => {
      advance(ms);
      if (!frames.size) return;
      const now = tab.run('performance.now()');
      for (const [id,fn] of [...frames]) {
        if (frames.delete(id)) fn(now);
      }
    };
    const browser = tab.run('window');
    browser.requestAnimationFrame = fn => {
      const id = ++nextFrame;
      if (tab.run("current==='sail'")) frames.set(id,fn);
      return id;
    };
    browser.cancelAnimationFrame = id => frames.delete(id);
    tab.run(`
      assert.equal(typeof Helm.launch, 'function', 'Expected an integrated helm');
      requestAnimationFrame = window.requestAnimationFrame;
      cancelAnimationFrame = window.cancelAnimationFrame;
      renderPlan(true); show('plan'); Boat.tick();
    `);
  }
  await waitFor('both anglers are rigging up', () =>
    tabs.every(tab => tab.run("Boat.partner?.phase==='rig'")));
  assert(host.run('Boat.captain') && !guest.run('Boat.captain'));
  await guest.run('Boat.driveRequest()');
  assert(tabs.every(tab => tab.run("current==='plan' && !Boat.hold")));

  async function getUnderway() {
    const requests = sent(host,'signal'), replies = sent(guest,'ready'), drives = sent(host,'drive');
    await host.run('Boat.driveRequest()');
    await waitFor('skipper requests departure, mate confirms and follows', () =>
      tabs.every(tab => tab.run("current==='sail' && !fight && Boat.paired")));
    assert(sent(host,'signal') > requests);
    assert(sent(guest,'ready') > replies);
    assert(sent(host,'drive') > drives);
    assert.equal(sent(guest,'drive'),0,'Only the host controls the boat');
  }
  await getUnderway();
  await host.run("Helm.anchor('bommies')");
  await waitFor('both rigs move to the coral bommies', () =>
    tabs.every(tab => tab.run("current==='plan' && plan.spot==='bommies' && Boat.spot==='bommies' && S.loc==='reef'")));
  for (const tab of tabs) {
    tab.run(`
      const placesAfterMove = byId('pick-spot').querySelectorAll('button');
      assert.equal(placesAfterMove.length,1);
      assert.equal(placesAfterMove[0].dataset.id,'bommies');
      Boat.tick();
    `);
  }
  console.log('PASS Skipper handshake, passenger following, shared anchoring and spot switch.');

  await getUnderway();
  await host.run("Helm.setPower('troll')");
  await waitFor('both rods are trolling under skipper power', () =>
    tabs.every(tab => tab.run("current==='sail' && Helm.trolling")));
  // Run long enough to send multiple movement snapshots and let the
  // passenger follow at trolling speed before checking for a strike.
  for (let i=0; i<10; i++) {
    for (const tab of tabs) tab.advance(100);
    await pause(10);
  }
  const speeds = tabs.map(tab => tab.run("parseFloat(byId('sea-speed').textContent)"));
  assert(speeds.every(speed => speed>0), 'Both anglers should be moving');
  assert(Math.abs(speeds[0]-speeds[1]) <= 3,'Passenger speed tracks the skipper');
  assert.equal(host.run("byId('sea-near').textContent"),guest.run("byId('sea-near').textContent"));
  await guest.run("Helm.strike('stripey')");
  await waitFor('guest strike stops the skipper without interrupting the bite', () =>
    host.run("current==='plan' && !fight && Boat.partner?.phase==='bite'") &&
    guest.run("current==='fight' && fight?.phase==='bite' && fight.spId==='stripey'"));
  const sharedSpot = guest.run('plan.spot');
  guest.run('checkFishingView()');
  for (const tab of tabs) {
    assert(!tab.run('Helm.trolling'));
    assert.equal(tab.run('Boat.spot'), sharedSpot);
    assert.equal(tab.run('plan.spot'), sharedSpot);
    assert.equal(tab.run('Boat.total'),2,'A strike is not yet a catch');
  }
  await host.run('Boat.driveRequest()');
  assert(host.run("current==='plan' && !Boat.hold"));
  assert(guest.run("current==='fight' && fight?.phase==='bite'"));
  guest.run("stopFight(); renderPlan(true); show('plan'); Boat.tick()");
  console.log('PASS Guest trolling strike, engine stop, protected live bite and matching spots.');
}

async function test() {
  const host = makeTab('host','estuary');
  const guest = makeTab('guest','caribbean');
  // Prior to pairing, solo casting remains available and net messages cannot leave either tab.
  for (const tab of tabs) {
    assert(!tab.run('Boat.paired || Boat.netReady'));
    await tab.run('Boat.scoop()');
    assert.equal(sent(tab,'net'),0);
  }
  guest.run(`
    plan = {spot:'creef',bait:'shrimp',line:'medium',hook:'medium'};
    doCast();
    assert.equal(fight.phase,'aim');
    stopFight();
    show('dock');
  `);
  await host.run("Boat.host('reef','lagoon')");
  const code = host.run('Boat.code');
  assert.match(code,/^[A-Z2-9]{6}$/);
  await guest.run('Boat.join(' + JSON.stringify(code) + ')');
  await waitFor('host receives a pending invitation', () =>
    exchanges.some(e => e.name==='host' && e.action==='poll' && e.state==='pending'));
  await pause(0);
  for (const tab of tabs) assert(!tab.run('Boat.paired || Boat.netReady'));
  assert.equal(guest.run('S.loc'),'caribbean','A pending invite must not switch the guest to the host’s water');
  assert.notEqual(guest.run('current'),'plan');
  assert(!sent(host,'water'));
  await host.run('Boat.accept()');
  await waitFor('both clients enter the same water', () =>
    tabs.every(tab => tab.run("Boat.paired && Boat.spot==='lagoon' && S.loc==='reef' && plan.spot==='lagoon'")));
  assert.equal(guest.run('current'),'plan');
  console.log('PASS Solo mode, invitation, host consent and shared reef spot.');

  for (const tab of tabs) startCast(tab);
  await waitFor('both anglers share casting status', () => tabs.every(tab => sent(tab,'status')>0));
  assert(tabs.every(tab => !tab.run('Boat.netReady')));
  hookFish(host);
  await waitFor('guest can help land the host’s fish', () => guest.run('Boat.netReady'));
  assert(!host.run('Boat.netReady'));
  assert.equal(guest.run('fight.phase'),'wait');
  host.run('fight.dist=.02; fight.running=false; fight.runT=8; fight.holding=true; fightTick(); assert.equal(fight.netHold,44);');
  guest.run('checkFishingView()');
  host.run('for(let count=0;count<20;count++)fightTick(); assert.equal(fight.netHold,24);');
  for (let i=0; i<500 && !guest.run('Boat.inRange()'); i++) guest.advance(10);
  assert(guest.run('Boat.inRange()'),'Net timing window never opened');
  await guest.run('Boat.scoop()');
  await waitFor('net sent to partner', () => sent(guest,'net')===1);
  await waitFor('net received by partner', () =>
    exchanges.some(e => e.name==='host' && e.received?.includes('net')));
  await pause(0);
  if (host.run('fight !== null')) landFish(host);
  await waitFor('one assisted catch on both scoreboards', () =>
    tabs.every(tab => tab.run('Boat.total===1 && Boat.assists===1')));
  assert.equal(host.run('S.caught.stripey'),1);
  assert.equal(guest.run('S.caught.stripey || 0'),0,'Only the angler gets the personal catch');
  await guest.run('Boat.scoop()');
  assert.equal(sent(guest,'net'),1,'No duplicate scoop after the catch');
  assert(!guest.run('Boat.netReady'));
  console.log('PASS Simultaneous casts, one net assist, shared catch count and separate personal logbooks.');

  host.run('renderPlan(true); show("plan"); Boat.tick()');
  hookFish(guest);
  await waitFor('host sees guest fighting a fish', () => host.run("Boat.partner?.phase==='battle'"));
  const signals = sent(host,'signal');
  await host.run('Boat.driveRequest()');
  assert(host.run("current==='plan' && !Boat.hold"),'A fighting partner blocks departure');
  assert(guest.run("current==='fight' && fight.phase==='battle'"));
  assert.equal(sent(host,'signal'),signals);
  console.log('PASS Active fight prevents the skipper from driving away.');
  landFish(guest);
  await waitFor('unassisted catch is shared back to the host', () =>
    tabs.every(tab => tab.run('Boat.total===2 && Boat.assists===1')));
  for (const tab of tabs) assert.equal(tab.run('S.caught.stripey'),1);
  assert.equal(sent(host,'catch'),1);
  assert.equal(sent(guest,'catch'),1);
  await testHelm(host,guest);
  await guest.run('Boat.leave()');
  await waitFor('disconnect clears both clients', () => tabs.every(tab => !tab.run('Boat.paired || Boat.netReady')));
  await host.run('Boat.leave()');
  assert(!exchanges.some(e=>e.status>=400));
  for(const tab of tabs) {
    tab.run('S=null; load(); assert.equal(S.caught.stripey,1); assert.equal(S.best.whiting.size,37);');
  }
  console.log('PASS Return catch, disconnect, saved progress and original personal bests.');
}
test().catch(error => {
  console.error(error.stack || error);
  console.error('Recent relay events:', exchanges.slice(-15));
  process.exitCode = 1;
}).finally(async () => {
  for (const tab of tabs) {
    try { await tab.run('typeof Boat !== "undefined" && Boat.leave()'); } catch {}
    tab.close();
  }
  relay.close();
});
