// The real travel camera and the no-WebGL rendering path must work with local game assets.
'use strict';
const vm=require('node:vm');
const {createClient}=require('./reef-tests.cjs');
const client=createClient(process.argv[2]||'index.html');
function check(){
  const ctx=byId('sea-canvas').getContext('2d');
  const drawn=[];
  const drawImage=ctx.drawImage;
  ctx.drawImage=(image,...args)=>{drawn.push(image);drawImage(image,...args)};
  for(const loc of Object.keys(LOCS)){
    const keys=Object.keys(SPOTS).filter(k=>SPOTS[k].loc===loc&&!SPOTS[k].block);
    const marks=keys.map((id,i)=>({id,name:SPOTS[id].name,x:.4+i*.03,y:.52-i*.07}));
    const boat={x:.4,y:.52,loc,heading:-.404,turn:.2,speed:.75,troll:true};
    for(let view=0;view<3;view++)for(const duo of [false,true]){
      Object.assign(boat,{view,duo,night:loc==='alaska'});
      const [w,h]=duo?[380,700]:[820,425];
      const g=travelCamera(w,h,7,boat);
      const dx=boat.x*1400-g.east,dy=boat.y*1400-g.south;
      const depth=dx*Math.sin(g.yaw)-dy*Math.cos(g.yaw);
      const pixel=g.f/depth;
      assert(Math.abs((dx*Math.cos(g.yaw)+dy*Math.sin(g.yaw))*pixel+w*.5-g.x)<.001);
      assert(Math.abs(g.horizon+g.eye*pixel-g.y)<.001);
      assert(g.horizon<g.y&&g.y<h);
      drawn.length=0;
      paintSea(ctx,w,h,7,boat,marks);
      const key='hull-'+travelRig[view].id+(duo?'-pair':'');
      assert(PLATES[key].startsWith('data:image/webp;base64,'));
      assert(drawn.includes(artImage(key)),key+' should be visible on the trip');
    }
  }
  console.log('PASS All four regions, three camera angles, solo and paired boats, wake alignment and Canvas fallback.');
}
vm.runInContext('('+check.toString()+')()',client,{timeout:45000});
