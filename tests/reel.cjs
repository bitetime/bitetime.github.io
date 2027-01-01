// Run the game controls with independent touch pointers and a simulated keyboard.
'use strict';
const vm = require('node:vm');
const {createClient} = require('./reef-tests.cjs');
const handlers = {};
const game = createClient(process.argv[2] || 'index.html', {browser: {
  handlers,
  addEventListener(type, fn) { (handlers[type] ??= []).push(fn); }
}});

function checkReel() {
  const reel = byId('reel-btn'), label = byId('reel-label');
  const load = byId('load-value');
  const style={};
  reel.style.setProperty=(name,value)=>{style[name]=value};
  assert.equal(reel.querySelector('[id="load-value"]'), load, 'Tension must be on the reel');
  function emit(node, type, detail) {
    const event = {target: reel, currentTarget: node, preventDefault() {}, ...detail};
    for (const fn of node.handlers[type] || []) fn(event);
  }
  function down(pointerId) {
    emit(reel, 'pointerdown', {pointerId, pointerType:'touch', button:0});
  }
  function up(pointerId) { emit(window, 'pointerup', {pointerId}); }
  function holding(expected) {
    assert.equal(fight.holding, expected);
    assert.equal(reel.classList.contains('held'), expected);
  }
  function checkLoad(value, strain) {
    assert.equal(load.textContent, value + '%');
    assert.equal(style['--load'],value+'%');
    assert.equal(reel.dataset.strain, strain);
    assert.equal(label.textContent, strain === 'high' || fight.running ? 'Ease off' : 'Hold to reel');
  }

  Math.random = () => .5;
  S.loc = 'reef';
  plan = {spot:'lagoon', bait:'prawn', hook:'medium', line:'medium'};
  doCast();
  assert.equal(label.textContent, 'Cast');
  down(1); up(1);
  assert.equal(fight.phase, 'wait');
  beginBite('stripey', null);
  for (let i=0; i<100 && !fight.alarmed; i++) biteTick();
  assert.equal(label.textContent, 'Set the hook');
  down(2);
  assert.equal(fight.phase, 'battle');
  holding(true); // Keep the hook-setting thumb down and start winding.
  up(2);
  holding(false);
  checkLoad(30, 'normal');
  fight.running = true;
  updateFightReadouts(fight);
  checkLoad(30, 'normal');
  fight.running = false;
  fight.runT = 3;
  updateFightReadouts(fight);
  checkLoad(30, 'normal');

  let captured;
  reel.setPointerCapture = id => { captured = id; };
  down(3);
  assert.equal(captured, 3);
  holding(true);
  byId('drag-toggle').click();
  byId('drag-row').querySelector('button[data-drag="2"]').click();
  assert.equal(fight.drag, 2);
  up(4); // The second thumb adjusting drag must not release the first.
  holding(true);
  fightTick();
  assert(fight.tension > 30);
  checkLoad(Math.round(fight.tension), 'normal');
  for (const [value, strain] of [[64,'normal'], [65,'rising'], [81,'rising'], [82,'high']]) {
    fight.tension = value;
    updateFightReadouts(fight);
    checkLoad(value, strain);
    holding(true);
  }
  emit(window, 'pointercancel', {pointerId:3});
  holding(false);
  fightTick();
  checkLoad(80, 'rising');
  for (let i=0; i<8; i++) fightTick();
  checkLoad(64, 'normal');
  down(5);
  holding(true);
  emit(reel, 'lostpointercapture', {pointerId:5});
  holding(false);
  down(6); up(6);
  holding(false);

  for (const key of [' ', 'Enter']) {
    emit(reel, 'keydown', {key});
    holding(true);
    emit(reel, 'keyup', {key});
    holding(false);
  }
  emit(reel, 'keydown', {key:' '});
  emit(window, 'blur');
  holding(false);
  stopFight();
  doCast();
  assert.equal(style['--load'],'0%');
  assert.equal(reel.getAttribute('aria-describedby'),null);
  assert.equal(label.textContent,'Cast');
  stopFight();
  console.log('PASS On-reel tension, warning and recovery, two-thumb drag, touch cancellation and keyboard holds.');
}
vm.runInContext('(' + checkReel.toString() + ')()', game, {timeout:15000, filename:'reel-test'});
