// Run an unmodified build with a fresh angler, an animation clock and a repeatable bite roll.
'use strict';
const vm = require('node:vm');
const {createClient}=require('./reef-tests.cjs');
const client=createClient(process.argv[2] || 'index.html', {globals:{
  localStorage:{getItem:()=>null,setItem:()=>{}}
}});
function check(){
  S.tutSeen=true;S.started=true;S.timeMin=430;S.wx='sunny';S.day=2;
  let frame=null,clock=100;
  requestAnimationFrame=fn=>{frame=fn;return 1};
  cancelAnimationFrame=()=>{frame=null};
  performance.now=()=>clock;
  // Test the controls and game lottery, with the expensive background painter disabled.
  paintSea=()=>{};
  let rods=0;
  const rod=photographRod;
  photographRod=(...args)=>{rods++;return rod(...args)};
  Math.random=()=>0.000001;
  const openSpots=loc=>Object.keys(SPOTS).filter(id=>SPOTS[id].loc===loc&&!SPOTS[id].block);
  const destination=byId('sea-target'),anchor=byId('sea-anchor');
  const heading=()=>byId('sea-bearing').textContent;
  const step=()=>frame(clock+=120);
  function select(id){
    destination.value=id;
    for(const fn of destination.handlers.change)fn({target:destination,currentTarget:destination});
    step();
    assert(byId('sea-near').textContent.includes(SPOTS[id].name));
    assert.match(heading(),/\d+\s*m\b/i);
    assert.match(heading(),/\d+°/);
    assert.match(heading(),/left|right|straight ahead/i);
    assert(anchor.disabled,'Cannot fish a distant GPS destination');
  }
  let count=0;
  for(const loc of Object.keys(LOCS)){
    S.loc=loc;
    for(const id of openSpots(loc)){
      plan={spot:id};show('plan');byId('plan-drive').click();
      assert.equal(current,'sail');
      assert.equal(destination.value,'');
      assert.deepEqual(Array.from(destination.querySelectorAll('option'),o=>o.value).sort(),['',...openSpots(loc)].sort());
      byId('sea-troll').click();
      assert(Helm.trolling);
      for(let i=0;i<75 && current==='sail';i++)frame(clock+=120);
      assert(fight && fight.phase==='bite',id+' should be able to produce a trolling strike');
      assert.equal(plan.spot,id);
      assert.equal(SPECIES[fight.spId].loc,loc);
      assert(SPECIES[fight.spId].spots[id]);
      assert(!lineLock(plan.line)&&!baitLock(plan.bait));
      assert(!Helm.trolling);
      assert(!byId('scr-sail').classList.contains('active'));
      assert(byId('scr-fight').classList.contains('active'));
      drawFight();
      assert.equal(rods,count+1,'The trolling bite should return to the first-person rod');
      stopFight();
      count++;
    }
  }
  assert.equal(count,21);
  console.log('PASS Trolling into live bites with starter gear at every open spot in all four regions.');
  let visits=0;
  for(const loc of Object.keys(LOCS)){
    S.loc=loc;
    const spots=openSpots(loc);
    for(const [i,target] of spots.entries()){
      const start=spots.at(i-1);
      const carry=target==='bommies'?{bait:'prawn',line:'light',hook:'small'}:{};
      plan={spot:start,...carry};show('plan');byId('plan-drive').click();
      if(target==='bommies'){
        select('edge');
        // Turn a full circle by hand. The relative cue should change even at rest.
        const cues=[];
        for(let j=0;j<36;j++){byId('sea-right').click();step();cues.push(heading())}
        assert(cues.some(s=>/left/i.test(s))&&cues.some(s=>/right/i.test(s)));
        byId('sea-power').click();
        for(let j=0;j<10;j++)step();
        assert.notEqual(byId('sea-speed').textContent,'0 kn');
      }
      select(target);
      byId('sea-auto').click();
      for(let j=0;j<700 && current==='sail' && anchor.disabled;j++)step();
      assert.equal(current,'sail','Arrival must wait for a decision at '+target);
      assert(!anchor.disabled,'GPS failed to arrive at '+target);
      for(let j=0;j<10;j++)step();
      assert.equal(current,'sail');
      assert.equal(byId('sea-speed').textContent,'0 kn');
      assert(byId('sea-near').textContent.includes(SPOTS[target].name));
      assert.match(heading(),/arrived/i);
      anchor.click();
      assert.equal(current,'fight');
      assert.equal(fight.phase,'aim');
      assert.equal(plan.spot,target);
      assert(!byId('scr-sail').classList.contains('active'));
      assert(BAITS[plan.bait].locs.includes(loc)&&!baitLock(plan.bait));
      assert(LINES[plan.line].locs.includes(loc)&&!lineLock(plan.line));
      assert(BAITS[plan.bait].lure?plan.hook==='auto':HOOKS[plan.hook]);
      for(const [key,value] of Object.entries(carry))assert.equal(plan[key],value);
      drawFight();
      assert.equal(rods,count+(++visits),'The first cast after arrival should show the rod');
      assert(!byId('water-rig').hidden);
      byId('water-rig').click();
      assert.equal(current,'plan');
      assert(byId('plan-spots').hidden,'Rig changes should skip the spot picker');
      assert.equal(plan.spot,target);
      assert(!byId('btn-cast').disabled);
      goDock();byId('btn-fish').click();
      assert(!byId('plan-spots').hidden,'The dock must still offer every spot');
    }
  }
  assert.equal(visits,21);
  console.log('PASS Manual GPS cues, retargeting, arrival and first-person fishing at every open spot.');
  // A new reef trip faces the nearest buoy. Steer straight there without auto-drive.
  S.loc='reef';plan={spot:'lagoon'};show('plan');byId('plan-drive').click();
  const chart=byId('chart-canvas'),box=chart.getBoundingClientRect();
  for(const fn of chart.handlers.click)fn({
    clientX:box.left+box.width*(.5+(.23-.5)*211/300),
    clientY:box.top+box.height*(.5+(.46-.5)*211/300)
  });
  assert.equal(destination.value,'bommies');
  assert.match(heading(),/straight ahead/i);
  byId('sea-power').click();
  for(let j=0;j<350&&anchor.disabled;j++)step();
  assert.equal(current,'sail');assert.match(heading(),/arrived/i);
  assert.equal(byId('sea-speed').textContent,'0 kn');
  byId('sea-power').click();step();
  assert.equal(destination.value,'','Cruising after arrival frees the helm');
  select('edge');
  byId('sea-auto').click();step();
  destination.value='';
  for(const fn of destination.handlers.change)fn({target:destination});
  for(let j=0;j<35;j++)step();
  assert.equal(byId('sea-speed').textContent,'0 kn');
  assert(!anchor.disabled&&byId('sea-auto').disabled);
  console.log('PASS Chart tap, manual arrival, departing again and cancelling a GPS route.');
}
vm.runInContext('('+check.toString()+')()',client,{timeout:40000,filename:'trolling-test'});
