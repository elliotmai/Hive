/* Wren's house, drawn on a canvas: a painted-looking house at dusk or dawn with a real sky, lit windows and a little wren.
   Everything is drawn with fixed shapes and a seeded random (no user text goes in). The sky follows the viewer's clock; the lights follow
   where Wren is. Ported from the approved concept (/mnt/project-files/wren-house-redesign/wren-house-canvas.html). */
import { WIN, TINT, daylight, skyAt, mix, rgb, lightOf } from './wrenScene';

const ROOM_IDS = Object.keys(WIN).map((id) => ({ id }));
/* ---------- canvas world ---------- */

const SS=2; // supersample for the static world layer
const WB={x0:-700,y0:40,x1:1100,y1:760}; // world bounds drawn in layer
let worldDay,worldTint,tintKey='';
function rnd(seed){let s=seed>>>0||1;return()=>((s=(s*1664525+1013904223)>>>0)/4294967296)}
let noiseTile=null;
const noise=()=>noiseTile||(noiseTile=(()=>{const c=document.createElement('canvas');c.width=c.height=192;const x=c.getContext('2d'),id=x.createImageData(192,192),r=rnd(7);for(let i=0;i<id.data.length;i+=4){const v=120+r()*135;id.data[i]=id.data[i+1]=id.data[i+2]=v;id.data[i+3]=255}x.putImageData(id,0,0);return c})());

export function buildWorld(){
 if(worldDay)return;
 const W=(WB.x1-WB.x0)*SS,H=(WB.y1-WB.y0)*SS;
 worldDay=document.createElement('canvas');worldDay.width=Math.ceil(W);worldDay.height=Math.ceil(H);
 const g=worldDay.getContext('2d');g.scale(SS,SS);g.translate(-WB.x0,-WB.y0);
 const r=rnd(42);
 // ground
 let gr=g.createLinearGradient(0,430,0,WB.y1);gr.addColorStop(0,'#566b57');gr.addColorStop(.25,'#47594a');gr.addColorStop(1,'#33423a');
 g.fillStyle=gr;g.fillRect(WB.x0,428,WB.x1-WB.x0,WB.y1-428);
 g.globalAlpha=.1;g.fillStyle=g.createPattern(noise(),'repeat');g.save();g.scale(.5,.5);g.fillRect(WB.x0*2,856,(WB.x1-WB.x0)*2,(WB.y1-428)*2);g.restore();g.globalAlpha=1;
 for(let i=0;i<9000;i++){const x=WB.x0+r()*(WB.x1-WB.x0),y=430+Math.pow(r(),1.4)*(WB.y1-430),l=2+r()*4*(1+(y-430)/150);g.strokeStyle=r()<.5?'rgba(20,34,24,.28)':'rgba(150,180,140,.12)';g.lineWidth=.5+(y-430)/400;g.beginPath();g.moveTo(x,y);g.lineTo(x+(r()-.5)*2,y-l);g.stroke()}
 // path
 g.save();g.beginPath();g.moveTo(161,452);g.lineTo(184,452);g.lineTo(206,WB.y1);g.lineTo(130,WB.y1);g.closePath();g.clip();
 g.fillStyle='#7b7f84';g.fillRect(100,440,140,WB.y1-440);
 for(let y=452,row=0;y<WB.y1;row++){const hh=7+(y-452)*.045;for(let x=110;x<250;){const w=14+r()*14+(y-452)*.06;g.fillStyle=`rgb(${118+r()*28},${121+r()*26},${126+r()*24})`;g.fillRect(x+1,y+1,w-2,hh-2);x+=w}y+=hh}
 g.restore();
 // trees (conifers)
 function conifer(x,y,h,w,seed){const rr=rnd(seed);g.fillStyle='#2a2b24';g.fillRect(x-w*.05,y-h*.12,w*.1,h*.12);for(let t=0;t<9;t++){const f=t/9,ty=y-h*.1-f*h*.9,tw=w*(1-f)*(.95-.05*rr());const gg=g.createLinearGradient(x-tw/2,0,x+tw/2,0);gg.addColorStop(0,`rgb(${28+rr()*8},${52+rr()*10},${44+rr()*8})`);gg.addColorStop(.6,`rgb(${34+rr()*8},${62+rr()*12},${50+rr()*8})`);gg.addColorStop(1,'rgb(20,38,34)');g.fillStyle=gg;g.beginPath();g.moveTo(x,ty-h*.16);g.lineTo(x+tw/2,ty+h*.05);g.quadraticCurveTo(x,ty+h*.02,x-tw/2,ty+h*.05);g.closePath();g.fill()}}
 conifer(-18,452,260,110,3);conifer(-52,440,220,100,5);conifer(425,458,280,118,9);conifer(470,444,230,104,11);conifer(332,436,120,56,13);for(let i=0;i<14;i++){const L=i%2?-1:1,x=L>0?520+i*38:-90-i*38;conifer(x,440+(i%3)*6,170+((i*37)%70),78+((i*13)%26),40+i)}
 // fence
 g.fillStyle='#c8cdd2';for(const [a,b] of [[-130,128],[216,520]]){for(let x=a;x<b;x+=9){g.fillRect(x,466,5,28);g.beginPath();g.moveTo(x,466);g.lineTo(x+2.5,462);g.lineTo(x+5,466);g.fill()}g.fillStyle='#aab1b8';g.fillRect(a,472,b-a,3);g.fillRect(a,484,b-a,3);g.fillStyle='#c8cdd2'}
 // sapling by fence
 g.strokeStyle='#5a4a3c';g.lineWidth=1.6;g.beginPath();g.moveTo(240,470);g.quadraticCurveTo(241,448,238,430);g.stroke();
 for(let i=0;i<9;i++){g.fillStyle=`rgba(${110+r()*30},${150+r()*30},${100+r()*20},.9)`;g.beginPath();g.ellipse(238+(r()-.5)*18,430+r()*22,3.4,2,r()*3,0,6.3);g.fill()}
 // wall (main)
 function boards(x0,y0,x1,y1,base,seed){const rr=rnd(seed);g.fillStyle=base;g.fillRect(x0,y0,x1-x0,y1-y0);for(let x=x0;x<x1;x+=6.5){const t=rr();g.fillStyle=`rgba(${t<.5?'255,255,255':'0,0,0'},${.015+rr()*.04})`;g.fillRect(x,y0,6.5,y1-y0);g.strokeStyle='rgba(8,14,26,.28)';g.lineWidth=.6;g.beginPath();g.moveTo(x,y0);g.lineTo(x,y1);g.stroke();g.strokeStyle='rgba(255,255,255,.07)';g.beginPath();g.moveTo(x+.7,y0);g.lineTo(x+.7,y1);g.stroke()}
  g.save();g.globalAlpha=.1;g.fillStyle=g.createPattern(noise(),'repeat');g.scale(.5,.5);g.fillRect(x0*2,y0*2,(x1-x0)*2,(y1-y0)*2);g.restore()}
 // gable + wall
 g.save();g.beginPath();g.moveTo(24,430);g.lineTo(24,196);g.lineTo(154,92);g.lineTo(284,196);g.lineTo(284,430);g.closePath();g.clip();boards(24,92,284,430,'#7b8899',21);
 let sh=g.createLinearGradient(0,92,0,430);sh.addColorStop(0,'rgba(10,16,30,.18)');sh.addColorStop(.5,'rgba(0,0,0,0)');sh.addColorStop(1,'rgba(10,16,30,.2)');g.fillStyle=sh;g.fillRect(24,92,260,340);g.restore();
 // garage wall
 boards(284,282,392,430,'#738092',31);
 // base trim + corner
 g.fillStyle='#4e5a6a';g.fillRect(24,420,368,10);g.fillStyle='rgba(255,255,255,.08)';g.fillRect(24,420,368,1.4);
 // roof main
 function roof(pts,seed,base){const rr=rnd(seed);g.save();g.beginPath();pts.forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]));g.closePath();g.clip();g.fillStyle=base;g.fillRect(0,60,500,300);
  for(let y=70,row=0;y<320;y+=6.4,row++){for(let x=-6+(row%2)*7;x<420;x+=14){const v=rr();g.fillStyle=`rgb(${52+v*22},${61+v*22},${76+v*24})`;g.beginPath();g.moveTo(x,y);g.lineTo(x+14,y);g.lineTo(x+14,y+4);g.quadraticCurveTo(x+7,y+8.4,x,y+4);g.closePath();g.fill();g.strokeStyle='rgba(6,10,18,.35)';g.lineWidth=.5;g.stroke()}}
  g.restore()}
 roof([[8,202],[154,80],[300,202],[300,194],[154,72],[8,194]].slice(0,3),5,'#444e60');
 // roof edge highlight
 g.strokeStyle='#d6dce4';g.lineWidth=3;g.lineJoin='round';g.beginPath();g.moveTo(8,203);g.lineTo(154,80);g.lineTo(300,203);g.stroke();
 g.strokeStyle='rgba(0,0,0,.25)';g.lineWidth=1;g.beginPath();g.moveTo(8,205.5);g.lineTo(154,82.5);g.lineTo(300,205.5);g.stroke();
 // gable trim under roof
 g.strokeStyle='#d6dce4';g.lineWidth=2;g.beginPath();g.moveTo(24,198);g.lineTo(154,92);g.lineTo(284,198);g.stroke();
 // garage roof
 roof([[274,262],[404,284],[404,296],[274,296]],8,'#444e60');
 g.strokeStyle='#d6dce4';g.lineWidth=3;g.beginPath();g.moveTo(274,262);g.lineTo(404,284);g.stroke();
 // chimney
 g.fillStyle='#8a5f55';g.fillRect(214,98,18,60);for(let y=98;y<158;y+=6){g.fillStyle=`rgba(0,0,0,${.12+r()*.1})`;g.fillRect(214,y,18,.9)}g.fillStyle='#4a4f5a';g.fillRect(211,94,24,6);
 // roof re-clip: cover chimney base with shingles on right slope
 // window trims
 function trim(x,y,w,h,circ){g.fillStyle='#d6dce4';if(circ){g.beginPath();g.arc(x,y,h+3.5,0,6.3);g.fill();g.fillStyle='rgba(0,0,0,.2)';g.beginPath();g.arc(x,y,h+1,0,6.3);g.fill()}else{g.fillRect(x-4,y-4,w+8,h+8);g.fillStyle='rgba(0,0,0,.22)';g.fillRect(x-1,y-1,w+2,h+2);g.fillStyle='#e6ebf1';g.fillRect(x-6,y+h+3,w+12,4);g.fillStyle='rgba(0,0,0,.2)';g.fillRect(x-6,y+h+7,w+12,1.2)}}
 trim(154,150,0,21,1);for(const id of ['lib','bed','study','living','kit']){const w=WIN[id];trim(w.x,w.y,w.w,w.h)}
 // shutters
 g.fillStyle='#3d5c5e';for(const [x,y,w,h] of [[48,216,50,60],[210,216,50,60]]){g.fillRect(x-17,y-3,11,h+6);g.fillRect(x+w+6,y-3,11,h+6);g.strokeStyle='rgba(0,0,0,.28)';g.lineWidth=.6;for(let k=0;k<(h+6)/4.5;k++){for(const sx of [x-17,x+w+6]){g.beginPath();g.moveTo(sx+1,y-3+k*4.5);g.lineTo(sx+10,y-3+k*4.5);g.stroke()}}}
 // front door
 g.fillStyle='#d6dce4';g.fillRect(146,328,50,102);g.fillStyle='#34585a';g.fillRect(150,332,42,98);g.fillStyle='rgba(0,0,0,.2)';for(const [x,y,w,h] of [[155,338,14,28],[173,338,14,28],[155,372,14,50],[173,372,14,50]]){g.fillRect(x,y,w,h);g.strokeStyle='rgba(255,255,255,.12)';g.lineWidth=.8;g.strokeRect(x,y,w,h)}
 g.fillStyle='#c4cbd3';g.beginPath();g.arc(186,386,2.2,0,6.3);g.fill();
 // garage door (slats)
 g.fillStyle='#d6dce4';g.fillRect(292,328,88,102);g.fillStyle='#aab3be';g.fillRect(296,332,80,98);for(let y=332;y<430;y+=14){g.fillStyle='rgba(0,0,0,.22)';g.fillRect(296,y+12,80,1.6);g.fillStyle='rgba(255,255,255,.14)';g.fillRect(296,y,80,1)}g.fillStyle='rgba(60,70,84,.5)';for(let k=0;k<4;k++)g.fillRect(304+k*18,338,12,5);
 // porch roof, posts, deck
 g.fillStyle='#d6dce4';g.fillRect(133,320,76,5);roof([[128,322],[171,296],[214,322]],17,'#444e60');g.strokeStyle='#d6dce4';g.lineWidth=2.4;g.beginPath();g.moveTo(128,323);g.lineTo(171,297);g.lineTo(214,323);g.stroke();
 g.fillStyle='#dfe4ea';g.fillRect(136,322,5,114);g.fillRect(202,322,5,114);g.fillStyle='rgba(0,0,0,.18)';g.fillRect(139,322,2,114);g.fillRect(205,322,2,114);
 g.fillStyle='#8e969f';g.fillRect(130,430,82,8);for(let x=130;x<212;x+=7){g.fillStyle='rgba(0,0,0,.2)';g.fillRect(x,430,.8,8)}g.fillStyle='#7a828b';g.fillRect(126,438,90,7);g.fillStyle='#6e757d';g.fillRect(122,445,98,7);
 // lantern housing
 g.fillStyle='#2a2f38';g.fillRect(143,331,10,3);g.fillRect(142,346,12,3);
 // mailbox on post
 g.fillStyle='#4b3f37';g.fillRect(112,426,4,32);g.fillStyle='#8f9aa8';g.beginPath();g.moveTo(104,424);g.lineTo(104,414);g.quadraticCurveTo(110,406,122,414);g.lineTo(122,424);g.closePath();g.fill();g.fillStyle='rgba(0,0,0,.25)';g.fillRect(104,423,18,1.4);
 // foundation shrubs
 for(let i=0;i<46;i++){const x=28+r()*92,y=430+r()*6,s=5+r()*8;g.fillStyle=`rgba(${34+r()*20},${62+r()*26},${48+r()*14},.92)`;g.beginPath();g.ellipse(x,y,s,s*.8,0,0,6.3);g.fill()}
 for(let i=0;i<36;i++){const x=214+r()*80,y=430+r()*6,s=5+r()*7;g.fillStyle=`rgba(${34+r()*20},${62+r()*26},${48+r()*14},.92)`;g.beginPath();g.ellipse(x,y,s,s*.8,0,0,6.3);g.fill()}
 tintKey='';
}
function tintWorld(day,key,h){
 if(key===tintKey)return;tintKey=key;
 if(!worldTint){worldTint=document.createElement('canvas');worldTint.width=worldDay.width;worldTint.height=worldDay.height}
 const t=worldTint.getContext('2d');t.globalCompositeOperation='copy';t.drawImage(worldDay,0,0);t.globalCompositeOperation='source-atop';
 const night=1-day;const col=skyAt(h)[2];
 t.fillStyle=`rgba(8,14,32,${0.66*night})`;t.fillRect(0,0,worldTint.width,worldTint.height);
 t.fillStyle=`rgba(${col.map(Math.round).join(',')},${0.12+0.1*(1-Math.abs(day-.5)*2)})`;t.fillRect(0,0,worldTint.width,worldTint.height);
 t.globalCompositeOperation='source-over';
}


function rr(g,x,y,w,h,r){g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()}
function bird(g,x,y,s,asleep){g.save();g.translate(x,y);g.scale(s,s);
 g.fillStyle='#7d6a5b';g.beginPath();g.ellipse(0,0,6.2,4.8,-.15,0,6.3);g.fill();
 g.beginPath();g.moveTo(4.5,-1);g.lineTo(9,-9);g.lineTo(11,-8);g.lineTo(7,1);g.closePath();g.fill();
 g.beginPath();g.arc(-5.3,-3.2,3.4,0,6.3);g.fill();
 g.fillStyle='#b7a28f';g.beginPath();g.ellipse(-1.8,1.6,3.8,2.6,-.1,0,6.3);g.fill();
 g.fillStyle='#4f4238';g.beginPath();g.moveTo(-8.3,-3.6);g.lineTo(-11.4,-2.8);g.lineTo(-8.4,-2.2);g.fill();
 g.fillStyle='#16110d';if(asleep){g.fillRect(-6.8,-3.9,2.2,.7)}else{g.beginPath();g.arc(-6,-3.9,.75,0,6.3);g.fill()}
 g.restore()}
function interior(g,id,x,y,w,h,a){
 if(a<=.01)return;g.save();g.globalAlpha=a;

 if(id==='lib'){for(let s=0;s<3;s++){const yy=y+8+s*(h-10)/3;g.fillStyle='rgba(60,45,35,.55)';g.fillRect(x+3,yy+(h-10)/3-3,w-6,3);const rd=rnd(s+5);for(let bx=x+4;bx<x+w-6;){const bw=2.2+rd()*3.2,bh=(h-10)/3-8-rd()*5;g.fillStyle=`hsl(${160+rd()*140},${14+rd()*20}%,${34+rd()*22}%)`;g.fillRect(bx,yy+(h-10)/3-3-bh,bw,bh);bx+=bw+.6}}}
 else if(id==='bed'){g.fillStyle='rgba(70,60,95,.7)';g.fillRect(x+4,y+h*.58,w-8,h*.18);g.fillStyle='rgba(200,190,225,.55)';g.fillRect(x+5,y+h*.5,w*.34,h*.1);g.fillStyle='rgba(50,42,70,.8)';g.fillRect(x+4,y+h*.76,w-8,h*.24);g.fillStyle='rgba(30,24,44,.8)';g.fillRect(x+w-9,y+h*.4,5,h*.34)}
 else if(id==='study'){g.fillStyle='rgba(60,46,36,.85)';g.fillRect(x+4,y+h*.64,w-8,3);g.fillRect(x+7,y+h*.64,2,h*.36);g.fillRect(x+w-9,y+h*.64,2,h*.36);g.fillStyle='rgba(235,225,215,.7)';g.fillRect(x+w*.3,y+h*.54,w*.22,h*.1);g.fillStyle='rgba(30,24,20,.8)';g.fillRect(x+w*.64,y+h*.42,3,h*.22);g.beginPath();g.moveTo(x+w*.6,y+h*.42);g.lineTo(x+w*.76,y+h*.42);g.lineTo(x+w*.7,y+h*.32);g.lineTo(x+w*.66,y+h*.32);g.fill()}
 else if(id==='living'){g.fillStyle='rgba(88,70,76,.8)';rr(g,x+8,y+h*.52,w*.55,h*.34,4);g.fill();g.fillStyle='rgba(110,92,98,.8)';rr(g,x+8,y+h*.38,w*.55,h*.2,4);g.fill();g.fillStyle='rgba(50,42,46,.8)';g.fillRect(x+w*.7,y+h*.62,w*.22,h*.24);g.fillStyle='rgba(180,200,210,.35)';g.fillRect(x+w*.12,y+6,w*.22,h*.22)}
 else if(id==='kit'){g.fillStyle='rgba(70,64,60,.8)';g.fillRect(x+3,y+h*.55,w-6,h*.45);g.fillStyle='rgba(205,200,195,.5)';g.fillRect(x+3,y+h*.55,w-6,2.4);g.fillStyle='rgba(60,52,48,.9)';g.fillRect(x+w*.22,y+h*.3,w*.34,h*.25);g.fillRect(x+w*.2,y+h*.28,w*.38,2.4);g.strokeStyle='rgba(60,52,48,.9)';g.lineWidth=1;g.beginPath();g.moveTo(x+w*.7,y+4);g.lineTo(x+w*.7,y+h*.32);g.stroke();g.fillStyle='rgba(60,52,48,.9)';g.beginPath();g.arc(x+w*.7,y+h*.36,4,0,6.3);g.fill()}
 else if(id==='attic'){g.strokeStyle='rgba(30,36,50,.8)';g.lineWidth=1.2;for(const [a,b,c,d] of [[-.7,-.2,-.1,.1],[-.1,.1,.5,-.3],[.5,-.3,.7,.3],[-.1,.1,.0,.6],[-.7,-.2,-.6,.5]]){g.beginPath();g.moveTo(x+w/2+a*w/2,y+h/2+b*h/2);g.lineTo(x+w/2+c*w/2,y+h/2+d*h/2);g.stroke()}g.fillStyle='rgba(30,36,50,.85)';for(const [a,b] of [[-.7,-.2],[-.1,.1],[.5,-.3],[.7,.3],[0,.6],[-.6,.5]]){g.beginPath();g.arc(x+w/2+a*w/2,y+h/2+b*h/2,2.2,0,6.3);g.fill()}}
 g.restore()}
function glassRect(g,id,x,y,w,h,circ,L,day,zoomA,sky){
 g.save();g.beginPath();if(circ)g.arc(x,y,w/2,0,6.3);else g.rect(x,y,w,h);g.clip();
 const bx=circ?x-w/2:x,by=circ?y-w/2:y,bw=w,bh=circ?w:h;
 // glass reflecting sky
 const gg=g.createLinearGradient(bx,by,bx,by+bh);gg.addColorStop(0,rgb(mix(sky[0],[12,18,32],.55)));gg.addColorStop(1,rgb(mix(sky[2],[12,18,32],.6)));g.fillStyle=gg;g.fillRect(bx,by,bw,bh);
 // interior
 const ia=Math.min(1,.28+L*.7)*(0.35+0.65*zoomA);interior(g,id,bx,by,bw,bh,ia);
 // lamp light
 if(L>.01){const t=TINT[id];const lg=g.createRadialGradient(bx+bw/2,by+bh*.45,2,bx+bw/2,by+bh*.45,Math.max(bw,bh)*.9);lg.addColorStop(0,`rgba(${t},${.78*L})`);lg.addColorStop(1,`rgba(${t},${.2*L})`);g.fillStyle=lg;g.globalCompositeOperation='screen';g.fillRect(bx,by,bw,bh);g.globalCompositeOperation='source-over'}
 // daylight glare
 const gl=g.createLinearGradient(bx,by,bx+bw,by+bh);gl.addColorStop(0,`rgba(255,255,255,${.1+.12*day})`);gl.addColorStop(.45,'rgba(255,255,255,0)');g.fillStyle=gl;g.fillRect(bx,by,bw,bh);
 g._wren&&g._wren(bx,by,bw,bh);
 g.restore();
 // mullions
 g.strokeStyle='#d6dce4';g.lineWidth=1.8;g.beginPath();if(circ){g.moveTo(x-w/2,y);g.lineTo(x+w/2,y);g.moveTo(x,y-w/2);g.lineTo(x,y+w/2);g.stroke();g.beginPath();g.arc(x,y,w/2,0,6.3);g.stroke()}else{g.moveTo(x+w/2,y);g.lineTo(x+w/2,y+h);g.moveTo(x,y+h*.4);g.lineTo(x+w,y+h*.4);g.stroke()}
}
function bloom(g,id,cx,cy,rad,L,day){
 if(L<.02)return;const t=TINT[id];const a=.34*L*(1-day*.92);if(a<.01)return;g.save();g.globalCompositeOperation='screen';const rg=g.createRadialGradient(cx,cy,2,cx,cy,rad);rg.addColorStop(0,`rgba(${t},${a})`);rg.addColorStop(1,`rgba(${t},0)`);g.fillStyle=rg;g.fillRect(cx-rad,cy-rad,rad*2,rad*2);g.restore()}
function sunMoon(g,h,day,hy,VW){
 const sx=t=>VW*(.08+.84*t);
 let t=(h-6)/12;if(t>=0&&t<=1){const x=sx(t),y=hy-Math.sin(Math.PI*t)*hy*.78;const a=Math.max(0,Math.min(1,Math.sin(Math.PI*t)*3));const sg=g.createRadialGradient(x,y,2,x,y,150);sg.addColorStop(0,`rgba(255,244,230,${.5*a})`);sg.addColorStop(1,'rgba(255,244,230,0)');g.fillStyle=sg;g.fillRect(x-150,y-150,300,300);g.fillStyle=`rgba(255,248,238,${.95*a})`;g.beginPath();g.arc(x,y,13,0,6.3);g.fill()}
 let m=((h-18+24)%24)/12;if(m>=0&&m<=1){const x=sx(m),y=hy-Math.sin(Math.PI*m)*hy*.7,a=Math.max(0,Math.min(1,Math.sin(Math.PI*m)*3))*(1-day);const mg=g.createRadialGradient(x,y,4,x,y,110);mg.addColorStop(0,`rgba(205,220,240,${.28*a})`);mg.addColorStop(1,'rgba(205,220,240,0)');g.fillStyle=mg;g.fillRect(x-110,y-110,220,220);g.fillStyle=`rgba(232,238,246,${.92*a})`;g.beginPath();g.arc(x,y,11,0,6.3);g.fill();g.fillStyle=`rgba(150,165,190,${.35*a})`;for(const [dx,dy,r] of [[-3,-2,3],[3,3,2.2],[2,-4,1.6]]){g.beginPath();g.arc(x+dx,y+dy,r,0,6.3);g.fill()}}
}

/** Draw one frame. st = { VW, VH, DPR, cam, hour, at, asleep, paused, asks, wide }. */
export function drawFrame(g,st){
const {VW,VH,DPR,cam,paused,wide}=st;g.setTransform(DPR,0,0,DPR,0,0);
 const h=st.hour,day=daylight(h),sky=skyAt(h);
 // sky
 const hy=Math.max(120,cam.ry+(430-cam.wy)*cam.k);
 const sg=g.createLinearGradient(0,0,0,Math.max(hy,VH*.6));sg.addColorStop(0,rgb(sky[0]));sg.addColorStop(.55,rgb(sky[1]));sg.addColorStop(1,rgb(sky[2]));g.fillStyle=sg;g.fillRect(0,0,VW,VH);
 // stars
 const sa=Math.pow(1-day,2.2);if(sa>.03){const r=rnd(99);for(let i=0;i<150;i++){const x=r()*VW,y=r()*VH*.55,s=r();g.fillStyle=`rgba(235,240,255,${sa*(.25+.6*r())})`;g.fillRect(x,y,s<.9?1:1.8,s<.9?1:1.8)}}
 sunMoon(g,h,day,Math.min(hy,VH*.55),VW);
 // clouds
 const rc=rnd(12);for(let i=0;i<7;i++){const cx=rc()*VW*1.1,cy=40+rc()*hy*.55,cw=90+rc()*130;const cl=mix([18,24,44],[238,242,248],day);const a=.1+.2*day+.06*(1-day);for(let j=0;j<4;j++){const ox=(j-1.5)*cw*.22,oy=(rc()-.5)*14;const cg=g.createRadialGradient(cx+ox,cy+oy,2,cx+ox,cy+oy,cw*.4);cg.addColorStop(0,`rgba(${cl.map(Math.round)},${a})`);cg.addColorStop(1,`rgba(${cl.map(Math.round)},0)`);g.fillStyle=cg;g.fillRect(cx+ox-cw*.4,cy+oy-cw*.4,cw*.8,cw*.8)}}
 // hills (parallax)
 const par=.35+.0*cam.k,px=cam.rx-(cam.wx-200)*cam.k*par;const hz=cam.ry+(430-cam.wy)*cam.k;
 const hazeC=sky[2];
 for(const [lay,amp,dark] of [[0,46,.55],[1,34,.72]]){const base=hz-(lay?10:34)*Math.max(1,cam.k*.6);const col=mix(mix(hazeC,[34,48,62],dark),[10,16,30],1-day);g.fillStyle=rgb(mix(col,[8,12,24],lay?.1:.0));g.beginPath();g.moveTo(0,hz+4);for(let x=0;x<=VW;x+=8){const wx=(x-px)/ (1+lay);const y=base-amp*Math.max(1,cam.k*.5)*(.5+.3*Math.sin(wx*.008+lay*2)+.2*Math.sin(wx*.021+lay*5)+.1*Math.sin(wx*.05+1));g.lineTo(x,y)}g.lineTo(VW,hz+4);g.closePath();g.fill()}
 // world
 tintWorld(day,Math.round(h*30)+(paused?'p':''),h);
 g.save();g.translate(cam.rx,cam.ry);g.scale(cam.k,cam.k);g.translate(-cam.wx,-cam.wy);
 g.imageSmoothingQuality='high';g.drawImage(worldTint,WB.x0,WB.y0,worldTint.width/SS,worldTint.height/SS);
 // windows
 const zoomA=Math.max(0,Math.min(1,(cam.k-1.3)/1.3));
 const at=paused?null:st.at,L0={at:st.at,asleep:st.asleep,paused};
 for(const rm of ROOM_IDS){const w=WIN[rm.id];if(w.door||w.porch)continue;const L=lightOf(rm.id,h,L0);
  bloom(g,rm.id,w.c?w.x:w.x+w.w/2,w.c?w.y:w.y+w.h/2,w.c?70:(w.w+60)*.75,L,day);
  g._wren=null;if(at===rm.id){g._wren=(bx,by,bw,bh)=>{bird(g,bx+bw*.62,by+bh*.78-(w.c?bh*.2:0),w.c?1.15:Math.min(1.5,bw/32),rm.id==='bed'&&st.asleep)}}
  if(w.c)glassRect(g,rm.id,w.x,w.y,w.r*2,w.r*2,true,L,day,zoomA,sky);else glassRect(g,rm.id,w.x,w.y,w.w,w.h,false,L,day,zoomA,sky);g._wren=null}
 // hall door light + porch lantern + garage slits
 {const Lp=lightOf('porch',h,L0);
  const a=at;
  // lantern
  const lx=148,ly=340;bloom(g,'porch',lx,ly,70,Math.max(Lp,.3*(h>=17||h<6?1:0)),day);
  g.fillStyle=`rgba(${TINT.porch},${.4+.6*Math.max(Lp,.5)*(1-day*.85)})`;g.fillRect(144,334,8,12);g.strokeStyle='#2a2f38';g.lineWidth=1;g.strokeRect(144,334,8,12);
  if(a==='hall'){g.save();g.globalCompositeOperation='screen';g.fillStyle=`rgba(${TINT.hall},.38)`;g.fillRect(150,332,42,98);g.restore()}
  if(a==='gar'){g.save();g.globalCompositeOperation='screen';for(let y=332;y<430;y+=14){g.fillStyle=`rgba(${TINT.gar},${.5*(1-day*.9)})`;g.fillRect(296,y+9,80,2.2)}g.restore();bloom(g,'gar',336,340,90,.6,day)}
  if(a==='porch'||a==='hall'){bird(g,a==='porch'?172:171,a==='porch'?424:422,1.3,false)}
  // chimney smoke when kitchen active
  if(a==='kit'){for(let i=0;i<5;i++){const sg2=g.createRadialGradient(223+i*3,92-i*9,1,223+i*3,92-i*9,8+i*3);sg2.addColorStop(0,`rgba(200,206,216,${.2-.03*i})`);sg2.addColorStop(1,'rgba(200,206,216,0)');g.fillStyle=sg2;g.fillRect(205+i*3,60-i*9,36,40)}}
 }
 // porch ask badge (lantern pulse count)
 const open=st.asks|0;
 if(open){const bx=121,by=404,s=9/Math.max(1,cam.k*.55);g.fillStyle='rgba(232,238,246,.95)';g.beginPath();g.arc(bx,by,s,0,6.3);g.fill();g.fillStyle='#0b1020';g.font=`700 ${10/Math.max(1,cam.k*.55)}px "DM Sans",sans-serif`;g.textAlign='center';g.textBaseline='middle';g.fillText(open,bx,by+.5)}
 g.restore();
 // grain + vignette
 g.save();g.globalAlpha=.05;g.globalCompositeOperation='overlay';g.fillStyle=g.createPattern(noise(),'repeat');g.fillRect(0,0,VW,VH);g.restore();
 const vg=g.createRadialGradient(VW/2,VH*.5,Math.min(VW,VH)*.35,VW/2,VH*.5,Math.max(VW,VH)*.78);vg.addColorStop(0,'rgba(0,0,0,0)');vg.addColorStop(1,'rgba(4,8,18,.5)');g.fillStyle=vg;g.fillRect(0,0,VW,VH);
 // top legibility scrim
 const ts2=g.createLinearGradient(0,0,0,wide?200:230);ts2.addColorStop(0,'rgba(5,9,20,.45)');ts2.addColorStop(1,'rgba(5,9,20,0)');g.fillStyle=ts2;g.fillRect(0,0,VW,wide?200:230);
}
