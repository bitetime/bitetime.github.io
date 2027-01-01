// Check the actual game's offline weather and the passage of fishing time.
'use strict';
const vm=require('node:vm');
const {createClient}=require('./reef-tests.cjs');
const client=createClient(process.argv[2]||'index.html');
function checks(){
  const wet=id=>id==='storm'||id==='snow';
  for(const loc of Object.keys(LOCS))for(const month of [0,7,10]){
    let wetCount=0,wetMinutes=0,flakes=0;
    const days=420;
    for(let d=0;d<days;d++){
      let rainy=false,prev=null;
      for(let min=0;min<1440;min+=5){
        const {id,minutes}=weatherAt(loc,d,min,month,12941);
        assert(Object.hasOwn(WX,id));
        if(id==='snow'){flakes++;assert.equal(loc,'alaska');assert(snowDays[month]>0)}
        if(wet(id)){
          assert(minutes>0&&minutes<=(loc==='alaska'?90:55));
          assert(prev==='falling'||prev===id);
          rainy=true;wetMinutes+=5;
        }else if(wet(prev))assert.equal(id,'clearing');
        if(id==='clearing'&&prev!=='clearing')assert(wet(prev));
        prev=id;
        // On dry stretches, a 20-minute stride still samples every visible shower.
        if(id==='sunny'||id==='cloudy')min+=15;
      }
      if(rainy)wetCount++;
    }
    assert(Math.abs(wetCount/days-wetDays[loc][month]/daysPerMonth[month])<.08,loc+' seasonal day frequency');
    assert(wetMinutes<days*1440*.12,'Shower lengths are bounded');
    if(loc==='alaska'&&month===0)assert(flakes);
  }
  const seed=12941;
  S.weatherSeed=seed;S.loc='reef';S.day=1;S.timeMin=0;S.wx='storm';
  wx();
  assert(!wet(S.wx),'A legacy storm flag must not force a rainy day');
  // Find a scheduled shower in this calendar month, using game time only.
  const month=new Date().getMonth();
  let rainStart=0;
  for(let t=1440;t<1440*90;t+=5){
    if(weatherAt(S.loc,Math.floor(t/1440),t%1440,month,seed).id==='storm'){rainStart=t;break}
  }
  assert(rainStart);
  advanceTime(rainStart-absoluteMinute()-5);
  assert.equal(S.wx,'falling');
  advanceTime(5);
  assert.equal(S.wx,'storm');
  const duration=S.wxMinutes;
  assert(duration>0&&duration<60);
  renderDock();
  assert(byId('cond-wx-sub').textContent.includes(duration+' min'));
  const sameTime=absoluteMinute();
  S=null;load();
  assert.equal(absoluteMinute(),sameTime);
  assert.equal(wx().name,WX.storm.name);
  assert.equal(S.wxMinutes,duration);
  advanceTime(duration-5);assert.equal(S.wx,'storm');
  advanceTime(5);assert.equal(S.wx,'clearing');
  advanceTime(30);assert(['cloudy','sunny'].includes(S.wx));
  const oldDay=S.day;
  S.timeMin=1435;advanceTime(15);
  assert.equal(S.day,oldDay+1);assert.equal(S.timeMin,10);
  for(const loc of ['caribbean','alaska','estuary','reef']){
    travelTo(loc);
    assert.equal(S.loc,loc);
    assert.equal(S.wx,weatherAt(loc,S.day,S.timeMin,month,seed).id);
    assert.equal(S.weatherSeed,seed)
  }
  console.log('PASS Regional weather, shower duration, clearing, Alaska snow, reloads, travel and midnight.');
}
vm.runInContext('('+checks.toString()+')()',client,{timeout:30000,filename:'weather-test'});
