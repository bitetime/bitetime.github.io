/*
 * Run: node tests/reef-tests.cjs index.html
 * Only a trusted local game build should be passed to this script.
 * The DOM, timers and save storage are in memory. No browser or dependencies.
 */
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function createClient(gamePath, {globals = {}, browser = {}} = {}) {
  const html = fs.readFileSync(gamePath, 'utf8');
  const source = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert(source?.includes('const SPECIES'), 'Expected the self-contained Bite Time game');
  const baseline = new Set(`
    whiting bream flathead garfish squid tailor
    coraltrout footballer peacockcod redemperor nannygai redthroat spangled stripey
    gt mackerel coronation trigger wrasse groper
    king sockeye coho pink rainbow grayling dolly halibut lingcod yelloweye
    bonefish permit tarpon nassau yellowtail mutton barracuda mahi wahoo blackfin sailfish marlin
    portjackson bullshark blacktip tigershark salmonshark nurseshark hammerhead mako
  `.trim().split(/\s+/));

  // Minimal controls and draw-call checks, adapted from the game's existing headless QA.
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const context = new Proxy({
    createLinearGradient: gradient, createRadialGradient: gradient,
    createImageData: (width,height) => ({width,height,data:new Uint8ClampedArray(width*height*4)}),
    measureText: text => ({ width: text.length * 7 }),
    drawImage(image, ...coords) {
      assert(image, 'Missing canvas image');
      assert(coords.every(Number.isFinite), 'Non-finite image geometry');
    },
  }, { get: (obj, key) => obj[key] ?? noop });
  const ids = new Map();
  class Element {
    constructor(tag, attrs = {}) {
      this.tag = tag;
      this.attrs = attrs;
      this.id = attrs.id;
      this.value = attrs.value ?? '';
      this.open = false;
      if (this.id) ids.set(this.id, this);
      this.dataset = {};
      for (const [k,v] of Object.entries(attrs)) if (k.startsWith('data-')) this.dataset[k.slice(5)] = v;
      const classes = new Set((attrs.class || '').split(/\s+/));
      this.classList = {
        contains: k => classes.has(k),
        add: (...ks) => ks.forEach(k => classes.add(k)),
        remove: (...ks) => ks.forEach(k => classes.delete(k)),
        toggle(k, on = !classes.has(k)) {
          if (on) classes.add(k); else classes.delete(k);
          return on;
        },
      };
      this.style = { setProperty: noop };
      this.textContent = '';
      this.children = [];
      this.handlers = {};
      this.width = this.clientWidth = +attrs.width || 640;
      this.height = this.clientHeight = +attrs.height || 330;
    }
    addEventListener(type, fn) { (this.handlers[type] ??= []).push(fn); }
    click() {
      assert(!this.disabled, 'Disabled control ' + (this.id || this.dataset.id));
      const event = {target: this, currentTarget: this, preventDefault: noop, stopPropagation: noop};
      this.onclick?.(event);
      for (const fn of this.handlers.click || []) fn(event);
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() { document.activeElement = this; }
    select() {}
    getContext(kind) { return kind === '2d' ? context : null; }
    getBoundingClientRect() { return { width: 640, height: 330, left: 0, top: 0 }; }
    appendChild(n) {
      if(n.parentNode)n.parentNode.children=n.parentNode.children.filter(child=>child!==n);
      n.parentNode=this;
      this.children.push(n);
    }
    prepend(n) { this.children.unshift(n); }
    remove() {}
    get innerHTML() { return this.html || ''; }
    set innerHTML(s) {
      this.html = String(s);
      assert(!/(?:src|href)="undefined"/.test(this.html), 'Missing image in ' + this.id);
      const stack = [this];
      this.children = [];
      const empty = /^(img|input|br|hr|path|circle|ellipse|rect|image|stop|polyline|polygon|line)$/;
      for (const match of this.html.matchAll(/<(\/?)([\w:-]+)(\s[^<>]*?)?\s*(\/?)>/g)) {
        const [,end,tag,raw='',selfClosing] = match;
        if (end) {
          const index = stack.findLastIndex(x => x.tag === tag);
          if (index > 0) stack.length = index;
          continue;
        }
        const attrs = {};
        for (const [,k,v] of raw.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[k] = v;
        const child = new Element(tag,attrs);
        child.hidden = /\shidden(?:\s|=|$)/.test(raw);
        child.disabled = /\sdisabled(?:\s|=|$)/.test(raw);
        stack.at(-1).appendChild(child);
        if (!selfClosing && !empty.test(tag)) stack.push(child);
      }
    }
    querySelectorAll(selector) {
      const result = [];
      const [match,tag,cls,key,value] = selector.match(/^(\w+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/) || [];
      if (!match) return result;
      for (const el of this.children) {
        if ((!tag || el.tag === tag) && (!cls || el.classList.contains(cls))
            && (!key || (key in el.attrs && (!value || el.attrs[key] === value)))) result.push(el);
        result.push(...el.querySelectorAll(selector));
      }
      return result;
    }
    querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  }
  const root = new Element('html');
  root.innerHTML = html.split('<body>')[1].split('<script>')[0];
  const document = {
    documentElement: root, body: root, hidden: false,
    getElementById(id) { assert(ids.has(id), 'Missing element #' + id); return ids.get(id); },
    createElement: tag => new Element(tag),
    addEventListener: noop,
    querySelectorAll(s) {
      const [prefix,rest] = s.split(/ (.+)/);
      return prefix.startsWith('#') ? this.getElementById(prefix.slice(1)).querySelectorAll(rest) : root.querySelectorAll(s);
    },
    querySelector(s) { return this.querySelectorAll(s)[0] || null; },
  };
  class Image {
    constructor() {
      this.complete = true;
      this.width = this.naturalWidth = 400;
      this.height = this.naturalHeight = 200;
    }
    set src(v) { assert(v?.startsWith('data:image/'), 'Missing embedded image'); this.value = v; }
    get src() { return this.value; }
  }

  // A pre-expansion save. Its old numeric personal best must also migrate.
  const storage = new Map([['biteTime.v1',JSON.stringify({
    kp: 200, loc: 'reef', started: true, tutSeen: true, timeMin: 340, tideOffset: 0,
    day: 1, wx: 'sunny', sound: false,
    // Twelve species, two badges and 200 points unlock all saltwater tackle on migration.
    caught: {whiting:4, bream:3, flathead:1, garfish:1, squid:1, tailor:1,
      king:1, sockeye:1, coho:1, pink:1, rainbow:1, grayling:1},
    best: {whiting: 37, bream: 30}, badges: ['whiting','bream'], log: [],
  })]]);
  const timers = new Map();
  const sandbox = {
    assert, baseline, document, Image, console,
    window: {matchMedia: () => ({matches:false}), addEventListener:noop, scrollTo:noop, ...browser},
    getComputedStyle: () => ({objectPosition:'50% 48%'}),
    navigator: {}, performance: {now: () => 1000},
    localStorage: {getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v)},
    requestAnimationFrame: () => 1, cancelAnimationFrame:noop,
    setInterval: () => 1, clearInterval:noop,
    setTimeout(fn, ms) { timers.set(ms,fn); return ms; },
    clearTimeout: ms => timers.delete(ms),
    runTimer(ms) { const fn = timers.get(ms); timers.delete(ms); assert(fn, 'Missing timer ' + ms); fn(); },
  };
  Object.assign(sandbox, globals);
  const game = vm.createContext(sandbox);
  vm.runInContext(source, game, {timeout:15000, filename:'BiteTime.js'});
  return game;
}

function exerciseGame() {
  assert.equal(baseline.size,50);
  for (const id of baseline) assert(SPECIES[id], 'Original fish missing: ' + id);
  const additions = Object.keys(SPECIES).filter(id => !baseline.has(id));
  assert(additions.length, 'Found only the original 50 fish');
  assert.equal(S.best.whiting.size,37);
  assert(S.poolFish.whiting && S.badges.includes('bream'));
  Math.random = () => .5;
  const best = weights => Object.entries(weights).sort((a,b) => b[1]-a[1])[0][0];
  const clickTile = (group,id) => {
    const item = byId(group).querySelector('button[data-id="' + id + '"]');
    assert(item, group + ': missing ' + id);
    item.click();
  };
  // Verify the no-take rules with a complete rig, so an incomplete rig cannot mask a regression.
  for (const [loc,spot,bait] of [['reef','green','prawn'],['caribbean','turtle','shrimp']]) {
    S.loc = loc;
    renderPlan();
    clickTile('pick-bait',bait);
    clickTile('pick-hook','medium');
    clickTile('pick-line','medium');
    const before = S.kp;
    clickTile('pick-spot',spot);
    clickTile('pick-spot',spot);
    assert.equal(S.kp,before+5,'One knowledge bonus per protected spot');
    assert(byId('btn-cast').disabled && SPOTS[spot].block, 'Must not fish at ' + spot);
    assert(!localSpecies().some(id => SPECIES[id].spots[spot] > 0));
  }
  renderBook();
  for (const id of additions) {
    const sp = SPECIES[id];
    S.loc = sp.loc;
    assert(['reef','caribbean'].includes(sp.loc), id + ': unexpected region');
    assert(localSpecies().includes(id));
    for (const key of ['name','latin','whereTxt','dietTxt','secret']) assert(sp[key], id + ': missing ' + key);
    for (const key of ['fish-','dorsal-','sil-']) assert(PLATES[key + id]?.startsWith('data:image/'), 'Missing ' + key + id);
    assert(FISH_SHAPES[id] && poolZone(id));
    for (const [x,y] of [MOUTH[id],dorsalMouth[id]]) assert(x>.5 && x<1 && y>0 && y<1);
    for (const spot of Object.keys(sp.spots)) {
      assert.equal(SPOTS[spot]?.loc, sp.loc, id + ': wrong spot ' + spot);
      assert(!SPOTS[spot].block && ZONES[spot] && PLATES['top-' + spot] && PLATES['motion-top-' + spot]);
    }
    for (const [items,stock] of [[sp.baits,BAITS],[sp.lines,LINES]]) {
      for (const [k,v] of Object.entries(items)) {
        assert(stock[k], id + ': unknown tackle ' + k);
        if (v >= .7) assert(stock[k].locs.includes(sp.loc), id + ': unavailable ' + k);
      }
    }
    assert(topBaits(id).length && RETRIEVES[bestRetrieve(id)]);
    const card = byId('book-body').querySelector('.dex-card[data-id="' + id + '"]');
    assert(card, 'Missing notebook entry for ' + id);
    card.click();
    assert(byId('dex-detail-body').innerHTML.includes(PLATES['sil-'+id]));
    assert.equal(byId('btn-quiz').style.display,'none');
    const spot = best(sp.spots), bait = best(sp.baits), line = best(sp.lines);
    const hook = BAITS[bait].lure ? 'auto' : best(sp.hooks);
    // Use the actual controls, bite lottery and reel physics with deterministic random draws.
    for (let n=1; n<=3; n++) {
      S.timeMin = TIME_BLOCKS.find(b => b.id === best(sp.times)).from * 60 + 20;
      for (S.tideOffset=0; S.tideOffset<780 && tideState() !== best(sp.tides); S.tideOffset++) {}
      assert.equal(tideState(),best(sp.tides));
      renderPlan();
      clickTile('pick-spot',spot);
      clickTile('pick-bait',bait);
      if (hook !== 'auto') clickTile('pick-hook',hook);
      clickTile('pick-line',line);
      assert.equal(plan.hook, hook);
      byId('btn-cast').click();
      assert.equal(fight.phase,'aim');
      fight.marker = .5;
      drawFight();
      castTap();
      if (BAITS[bait].lure) clickTile('retr-tiles',bestRetrieve(id));
      assert.equal(fight.phase,'wait');
      const scores = factorScores(id);
      assert(tackleScore(scores) * condScore(scores) > 0, id + ': unreachable on best tackle');
      // Predict the first check using the same five-minute clock change as tickSoak.
      // Sample the weighted distribution without injecting a species into the game.
      S.timeMin += 5;
      const winners = [];
      for (let i=0;i<256;i++) {
        const draws = [.01, (i+.5)/256];
        Math.random = () => draws.shift() ?? .5;
        if (resolveCast().hooked === id) winners.push((i+.5)/256);
      }
      S.timeMin -= 5;
      const winner = winners[Math.floor(winners.length / 2)];
      assert(winner, id + ': impossible to hook');
      // New time for next check, bite probability, draw in weighted distribution, size.
      const draws = [.5,.01,winner,.8];
      Math.random = () => draws.shift() ?? .5;
      tickSoak(fight,fight.nextCheck);
      Math.random = () => .5;
      assert.equal(fight.spId,id);
      assert.equal(fight.phase,'bite');
      for (let i=0;i<60 && !fight.alarmed;i++) biteTick();
      assert(fight.alarmed, id + ': hook window did not open');
      attemptSet();
      assert.equal(fight.phase,'battle');
      let seen = false;
      for (let i=0; fight && i<6000; i++) {
        if (!seen && fight.dist<9) {
          drawFight();
          assert.equal(fight.approachArt.id,id);
          seen = true;
        }
        fight.holding = !fight.running && fight.tension < 65;
        fightTick();
      }
      assert.equal(current,'catch', id + ': failed to land');
      assert(seen);
      assert.equal(S.caught[id],n);
      assert.equal(S.best[id].spot,spot);
      assert(byId('catch-site').textContent.includes(SPOTS[spot].name));
      assert(byId('catch-art').innerHTML.includes(PLATES['fish-'+id]));
      const keepable = !sp.protected && !sp.shark && !sp.sport && S.best[id].size >= sp.legal;
      const keep = byId('catch-pool-choice').querySelector('button');
      if (n===1 && keepable) {
        assert.equal(keep?.id,'btn-pool-add');
        keep.click();
        assert(S.poolFish[id]);
      } else assert(!keep, id + ': unexpected keep prompt');
    }
    renderDexDetail(id);
    assert(byId('dex-detail-body').innerHTML.includes(sp.secret));
    assert.equal(byId('btn-quiz').style.display,'block');
    byId('btn-quiz').click();
    assert.equal(QUIZZES[id]?.length,3);
    for (const [q,opts,right] of QUIZZES[id]) {
      assert(q && new Set(opts).size===3 && opts[right], id + ': invalid quiz');
      const answers = byId('quiz-body').querySelectorAll('.qc');
      assert.equal(answers.length,3);
      answers[right].click();
      runTimer(1400);
    }
    assert(S.badges.includes(id));
    byId('btn-quiz-done').click();
    assert.equal(current,'book');
    console.log('PASS', sp.name, '·', SPOTS[spot].name, '·', BAITS[bait].name, '·', LINES[line].name);
  }
  S = null;
  load();
  assert.equal(S.caught.whiting,4);
  assert.equal(S.best.whiting.size,37);
  assert(S.poolFish.whiting && S.badges.includes('bream'));
  assert(S.zoneKp && S.turtleKp);
  for (const id of additions) {
    assert.equal(S.caught[id],3);
    assert(S.best[id] && S.badges.includes(id));
    const sp = SPECIES[id];
    if (!sp.protected && !sp.shark && !sp.sport && S.best[id].size >= sp.legal) {
      poolLoc = sp.loc;
      renderPool();
      const resident = poolFishes.find(fish => fish.id === id);
      assert(resident, id + ': missing from the Rockpool after reload');
      resident.el.click();
      assert(byId('pool-card').innerHTML.includes(PLATES['fish-'+id]));
    }
  }
  console.log('PASS', additions.length, 'new fish, 50 original fish retained, protected waters and save migration.');

  // Intercept only the two decisions at the first eligible shark encounter.
  // Four evenly distributed samples must yield three warnings and one pass.
  S.loc = 'reef';
  plan = {spot:'lagoon', bait:'prawn', hook:'medium', line:'medium'};
  let warnings = 0;
  for (const [index,gate] of [.125, .375, .625, .875, .749999, .75].entries()) {
    Math.random = () => .5;
    doCast();
    beginBite('stripey', null);
    startBattle(true);
    Object.assign(fight, {fightT:4, dist:50, runT:20});
    const rolls = [.00159,gate];
    Math.random = () => rolls.shift() ?? .5;
    fightTick();
    assert.equal(rolls.length,0,'Expected the normal arrival roll and one reduction roll');
    if (gate < .75) {
      assert(fight.tax && !fight.taxPassed, 'Expected a shark warning below the threshold');
      if (index < 4) warnings++;
    } else {
      assert(!fight.tax && fight.taxPassed, 'Expected the shark to pass at or above the threshold');
      Math.random = () => 0;
      for (let i=0; i<100; i++) fightTick();
      assert(!fight.tax && fight.taxPassed && fight.spId==='stripey', 'A passed visit must stay skipped for the whole fight');
    }
    stopFight();
  }
  assert.equal(warnings,3);
  console.log('PASS Shark warnings at three of four eligible draws, exact threshold and no second chance after a pass.');
}

module.exports = { createClient };
if (require.main === module) {
  const game = createClient(process.argv[2] || 'index.html');
  vm.runInContext('(' + exerciseGame.toString() + ')()', game, {timeout:45000, filename:'reef-tests'});
}
