// Run: node tests/local-boat-tests.cjs index.html
// Two same-device file: windows, no sockets and one in-memory storage namespace.
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {createClient} = require('./reef-tests.cjs');
const gamePath = process.argv[2] || 'index.html';
const home = 'file:///game';
const saved = new Map();
const storage = {getItem:key => saved.get(key) ?? null, setItem:(key,value) => saved.set(key,value)};
let networkRequests = 0;
function offline() { networkRequests++; throw Error('The local pairing path must work offline'); }

// Deliver structured-cloned messages in posting order, after the sender returns.
// For a file: origin the target must be "*". event.origin is the string "null".
const queued = [];
function flush() {
  let count = 0;
  while (queued.length) {
    assert(++count < 100,'Unexpected window message loop');
    queued.shift()();
  }
}
let host, mate;
function proxy(target, source) {
  return {
    closed:false,
    focus() {},
    postMessage(payload,origin) {
      assert.equal(origin,'*');
      const data = structuredClone(payload);
      queued.push(() => target().receive({data, source:source(), origin:'null'}));
    },
  };
}
const opener = proxy(() => host, () => popup);
const popup = proxy(() => mate, () => opener);
function makeWindow(href,parent=null) {
  const location = new URL(href);
  assert.equal(location.origin,'null');
  const listeners = [];
  const browser = {
    location, crypto:webcrypto, opener:parent, fetch:offline,
    setInterval:() => 1, clearInterval() {},
    addEventListener(type,handler) { if(type==='message') listeners.push(handler); },
    open(url,target) {
      assert.equal(target,'_blank');
      assert.equal(url,home+'#mate');
      assert(!mate);
      mate = makeWindow(url,opener);
      return popup;
    },
  };
  const globals = {location, crypto:webcrypto, fetch:offline, localStorage:storage, URL};
  const context = createClient(gamePath,{globals,browser});
  const run = code => vm.runInContext(code,context,{timeout:3000});
  const el = id => context.document.getElementById(id);
  function click(id) {
    assert(!el(id).hidden, 'Expected a visible control: ' + id);
    el(id).click();
    flush();
  }
  return {run, el, click, receive:event => listeners.forEach(fn=>fn(event))};
}

host = makeWindow(home);
host.run("S.tutSeen=true; S.loc='reef'; S.kp=210; save()");
host.click('btn-start');
host.click('bt-start');
assert(host.el('boat-dialog').open);
host.el('bt-spot').value='lagoon';
host.click('bt-host');
const code = host.el('bt-pin').textContent;
assert.match(code,/^[A-HJ-NP-Z2-9]{6}$/);
host.click('bt-window');
assert(mate?.el('boat-dialog').open && mate.el('bt-host').disabled);
assert.equal(mate.run('S.kp'),0);
assert.equal(host.run('SAVE_KEY'),'biteTime.v1');
assert.equal(mate.run('SAVE_KEY'),'biteTime.mate.v1');
assert.equal(JSON.parse(saved.get('biteTime.v1')).kp,210);
console.log('PASS Player 2 opens in a local popup with an independent save.');

mate.el('bt-code').value = code === 'ABCDEF' ? 'BCDEFG' : 'ABCDEF';
mate.click('bt-join');
assert.match(mate.el('bt-error').textContent,/check.*code/i);
assert(host.el('bt-ask').hidden && !mate.el('bt-menu').hidden);
assert(!host.run('Boat.paired') && !mate.run('Boat.paired'));
assert.equal(host.run('Boat.code'),code);
mate.el('bt-code').value = code.toLowerCase();
mate.click('bt-join');
assert(!host.el('bt-ask').hidden);
assert(!host.run('Boat.paired') && !mate.run('Boat.paired'));
host.click('bt-yes');
for (const tab of [host,mate]) {
  assert(tab.run("Boat.paired && current==='plan' && S.loc==='reef' && plan.spot==='lagoon'"));
  assert(!tab.el('boat-dialog').open);
}
assert(host.run('Boat.captain') && !mate.run('Boat.captain'));
assert(!host.el('plan-drive-wrap').hidden && mate.el('plan-drive-wrap').hidden);
host.run("S.weatherSeed=309; advanceTime(60)");
flush();
for(const field of ['wx','wxMinutes','timeMin']){
  assert.equal(host.run('S.'+field),mate.run('S.'+field),'The skipper and guest share '+field);
}
console.log('PASS Wrong-code recovery, retry, host consent and shared water.');

host.click('plan-drive');
assert(host.run("current==='sail'") && mate.run("current==='sail'"));
assert(!host.el('sea-row').hidden && mate.el('sea-row').hidden);
host.click('sea-troll');
assert(host.run('Helm.trolling') && mate.run('Helm.trolling'));
host.click('sea-anchor');
for (const tab of [host,mate]) {
  assert(tab.run("current==='fight' && fight.phase==='aim' && plan.spot==='lagoon'"));
  tab.click('water-rig');
  assert(tab.run("current==='plan' && byId('plan-spots').hidden && plan.spot==='lagoon'"));
}

// Run each window's actual steering loop, with only the 3D background stubbed out.
const frames = [host,mate].map(tab => tab.run(`(() => {
  let frame, now=performance.now();
  performance.now=()=>now;
  paintSea=()=>{};
  requestAnimationFrame=fn=>{frame=fn;return 1};
  cancelAnimationFrame=()=>{frame=null};
  return () => {assert.equal(current,'sail');frame(now+=120)};
})()`));
function stepBoat() {
  for (const frame of frames) { frame(); flush(); }
}
host.click('plan-drive');
const picker = host.el('sea-target');
picker.value='bommies';
for (const change of picker.handlers.change) change({target:picker,currentTarget:picker});
flush();
stepBoat();
for (const tab of [host,mate]) {
  assert.equal(tab.el('sea-near').textContent,tab.run('SPOTS.bommies.name'));
  assert.match(tab.el('sea-bearing').textContent,/\d+ m/);
  assert(tab.el('sea-anchor').disabled);
  assert(tab.run("!fight && Boat.spot==='lagoon'"));
}
assert(mate.el('sea-route').hidden && mate.el('sea-row').hidden);
host.click('sea-auto');
for (let i=0;i<400 && host.el('sea-anchor').disabled;i++) stepBoat();
for (const tab of [host,mate]) {
  assert.match(tab.el('sea-bearing').textContent,/Arrived/i);
  assert.equal(tab.el('sea-speed').textContent,'0 kn');
  assert(tab.run("current==='sail' && !fight"),'Both anglers wait for the skipper to fish');
}
host.click('sea-anchor');
for (const tab of [host,mate]) {
  assert(tab.run("current==='fight' && fight.phase==='aim' && plan.spot==='bommies' && Boat.spot==='bommies'"));
  tab.click('water-rig');
  assert(tab.run("current==='plan' && byId('plan-spots').hidden && plan.spot==='bommies'"));
}
console.log('PASS Shared GPS, explicit arrival and both anglers aiming at the selected buoy.');

mate.run("addKp(7,'local test'); save()");
host.run('S=null; load(); assert.equal(S.kp,210)');
mate.run('S=null; load(); assert.equal(S.kp,7)');
mate.click('crew-summary');
mate.click('bt-leave');
assert(!host.run('Boat.paired') && !mate.run('Boat.paired'));
assert.equal(networkRequests,0);
console.log('PASS Skipper controls, passenger following, independent progress, disconnect and zero network requests.');
