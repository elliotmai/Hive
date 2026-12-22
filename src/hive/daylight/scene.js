/*
 * The Calendar's daylight scene: a canvas that draws the real sky for the
 * selected day (sun, moon with its true phase, stars, clouds, rain or snow from
 * the saved weather, three ridges and the barn) and the 24-hour dial on top of
 * it. Noon is at the top, midnight at the bottom. Plain canvas, no React: the
 * Calendar hands it state and reads back what was touched.
 *
 * Ported from the approved concept
 * (/mnt/project-files/calendar-redesign/calendar-daylight-dial.html).
 */
import { dayAstro, moonAltAz, sunAltAz } from '../../lib/sky.js';

export function createScene(cv) {
const g=cv.getContext('2d');
const RM=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
let W=0,H=0,D=1;
const S={tS:720,t:720,selEv:null,hover:null,age:0,clock:0,slide:0,R:150,cx:0,cy:0,horizonY:0,evs:[],lanes:[],info:null,hourly:null,isToday:false,nowMin:0,handle:null,dayKey:'',dragging:false,place:null};
const altAz=(info,t)=>sunAltAz(info.astro,t);
const moonPos=(info,t)=>{const m=moonAltAz(info.astro,t);return{alt:m.alt,az:m.az,p:m.phase,k:m.lit}};
const RINGC={};
function ringColors(){const k=S.dayKey+S.place?.key;if(RINGC[k])return RINGC[k];const out=[];
 for(let t=0;t<1440;t+=10){const p=skyPal(altAz(S.info,t+5).alt);out.push(mixc(p.top,p.hor,.5))}return RINGC[k]=out}
const wxEntry=h=>{const a=S.hourly;if(!a)return null;return a[clamp(h,0,23)]||null};
function wxAt(t){const h0=Math.floor(t/60),f=t/60-h0;let e0=wxEntry(h0)||wxEntry(h0-1),e1=wxEntry(h0+1)||e0;if(!e0)e0=e1;if(!e0)return null;
 const am=e=>e[2]&&'TSRD'.includes(e[2])?AMT[e[3]]:0,fg=e=>e[2]==='F'?1:e[2]==='B'?.3:0,tp=(a,b)=>lerp(a??b??0,b??a??0,f);
 const amt=lerp(am(e0),am(e1),f),fog=lerp(fg(e0),fg(e1),f),pk=am(e0)>=am(e1)?e0:e1;
 return{temp:tp(e0[0],e1[0]),c:lerp(CVR[e0[1]],CVR[e1[1]],f),amt,fog,kind:amt>.05?pk[2]:fog>.1?(e0[2]==='F'||e1[2]==='F'?'F':'B'):null}}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,ease=t=>1-Math.pow(1-clamp(t,0,1),3);
const mixc=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
const rgb=(c,a=1)=>`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const hex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const TAU=Math.PI*2;
const fmtT=m=>{m=Math.round(m)%1440;const h=Math.floor(m/60),mi=m%60;return{s:((h%12)||12)+':'+String(mi).padStart(2,'0'),ap:h>=12?'PM':'AM'}};
const tt=m=>{const f=fmtT(m);return f.s+' '+f.ap};
const range=(s,e)=>{const a=fmtT(s),b=fmtT(e);return a.ap===b.ap?`${a.s}–${b.s} ${b.ap}`:`${a.s} ${a.ap}–${b.s} ${b.ap}`};
const dur=m=>{m=Math.round(m);const h=Math.floor(m/60),mi=m%60;return(h?h+'h':'')+(h&&mi?' ':'')+(mi?mi+'m':'')||'0m'};
const PAL=[[-18,'#070b16','#101a2c'],[-12,'#0c1530','#1c2a48'],[-6,'#1d2f5a','#4e5a84'],[-1,'#34507f','#b98a86'],[4,'#3c6797','#d2b09b'],[12,'#3f7099','#b6cdd8'],[35,'#3a6c9c','#a9c6d6']].map(p=>[p[0],hex(p[1]),hex(p[2])]);
function skyPal(alt){if(alt<=PAL[0][0])return{top:PAL[0][1],hor:PAL[0][2]};
 for(let i=1;i<PAL.length;i++)if(alt<=PAL[i][0]){const a=PAL[i-1],b=PAL[i],t=(alt-a[0])/(b[0]-a[0]);return{top:mixc(a[1],b[1],t),hor:mixc(a[2],b[2],t)}}
 const l=PAL[PAL.length-1];return{top:l[1],hor:l[2]}}
const rngf=seed=>{let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}};
function noise1(seed){const r=rngf(seed),v=Array.from({length:256},r);return x=>{const i=Math.floor(x),f=x-i,s=f*f*(3-2*f);return lerp(v[i&255],v[(i+1)&255],s)}}
const n1=noise1(7),n2=noise1(19),n3=noise1(31);
const fb=(n,x)=>n(x)*.55+n(x*2.1+11)*.3+n(x*4.3+23)*.15;
function noise2(seed,N){const r=rngf(seed),v=new Float32Array(N*N);for(let i=0;i<N*N;i++)v[i]=r();
 return(x,y)=>{const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,sx=xf*xf*(3-2*xf),sy=yf*yf*(3-2*yf);const a=((xi%N)+N)%N,b=(a+1)%N,c=((yi%N)+N)%N,d=(c+1)%N;
  return lerp(lerp(v[c*N+a],v[c*N+b],sx),lerp(v[d*N+a],v[d*N+b],sx),sy)}}
function cloudCanvas(seed,w,h){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d'),id=x.createImageData(w,h),nz=noise2(seed,16);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){const u=i/w*16,v=j/h*5;let f=0,a=.5,fr=1;for(let o=0;o<4;o++){f+=a*nz(u*fr,v*fr);fr*=2;a*=.5}
  const edge=Math.min(1,Math.min(j,h-1-j)/(h*.25)),m=Math.max(0,Math.min(1,(f-.5)*3.4))*edge,k=(j*w+i)*4;id.data[k]=255;id.data[k+1]=255;id.data[k+2]=255;id.data[k+3]=m*255}
 x.putImageData(id,0,0);return c}
let clouds=[],grain=null;const stars=[];
function makeAssets(){clouds=[cloudCanvas(3,720,240),cloudCanvas(8,720,240)];
 grain=document.createElement('canvas');grain.width=grain.height=128;const x=grain.getContext('2d'),id=x.createImageData(128,128);
 for(let i=0;i<128*128;i++){const v=110+Math.random()*60;id.data[i*4]=id.data[i*4+1]=id.data[i*4+2]=v;id.data[i*4+3]=255}x.putImageData(id,0,0);
 const r=rngf(5);for(let i=0;i<260;i++)stars.push({x:r(),y:Math.pow(r(),1.4),a:.3+r()*.7,s:.5+r()*1.1,p:r()*6.3})}
const CVR=[0,.12,.38,.72,1],AMT=[0,.3,.6,1];
const PRN=Array.from({length:260},(_,i)=>{const r=rngf(900+i);return{x:r(),y:r(),v:r()}});
function drawPrecip(w,horizonY,pal){if(!w)return;
 if(w.fog>.05){const y0=horizonY-H*.28,fg=g.createLinearGradient(0,y0,0,H);fg.addColorStop(0,rgb(pal.hor,0));fg.addColorStop(.5,rgb(pal.hor,.6*w.fog));fg.addColorStop(1,rgb(pal.hor,.4*w.fog));g.fillStyle=fg;g.fillRect(0,y0,W,H-y0)}
 if(w.amt>.04&&!RM){const snow=w.kind==='S',n=Math.round((30+w.amt*190)*Math.min(1.3,W/500+.4));
  if(snow){g.fillStyle=`rgba(245,248,255,${.35+.4*w.amt})`;for(let i=0;i<n;i++){const q=PRN[i],y=((q.y*H+S.clock*(30+q.v*40))%(H+10))-5,x=q.x*W+Math.sin(S.clock*.8+q.v*9)*14;g.fillRect(x,y,1.2+q.v*1.4,1.2+q.v*1.4)}}
  else{g.strokeStyle=`rgba(205,216,232,${.14+.2*w.amt})`;g.lineWidth=1;g.beginPath();for(let i=0;i<n;i++){const q=PRN[i],H2=H*1.15,y=((q.y*H2+S.clock*(560+q.v*360))%H2)-H*.1,x=q.x*W-y*.18,l=9+q.v*9;g.moveTo(x,y);g.lineTo(x-l*.18,y+l)}g.stroke()}}}
const wxWord=w=>{const k=w.kind,lv=w.amt>.75?'Heavy ':w.amt<.4?'Light ':'';
 if(k==='T')return'Thunderstorms';if(k==='R')return lv+'rain';if(k==='D')return'Drizzle';if(k==='S')return lv+'snow';if(k==='F')return'Fog';if(k==='B')return'Haze';
 return w.c<.06?'Clear':w.c<.25?'Mostly clear':w.c<.55?'Partly cloudy':w.c<.85?'Mostly cloudy':'Overcast'};
function drawSky(info,t,horizonY,w){
 const sa=altAz(info,t),cv_=w?w.c:0,pr_=w?Math.min(1,w.amt+w.fog*.4):0;let pal=skyPal(sa.alt);
 {const wth=c=>{const l=c[0]*.3+c[1]*.59+c[2]*.11,gv=mixc(c,[l,l,l],cv_*.5);return mixc(gv,[l*.72,l*.74,l*.8],pr_*.4)};pal={top:wth(pal.top),hor:wth(pal.hor)}}
 const dayF=clamp((sa.alt+6)/22,0,1),nightF=clamp((-sa.alt-4)/12,0,1)*(1-cv_*.85);
 const gr=g.createLinearGradient(0,0,0,horizonY);gr.addColorStop(0,rgb(pal.top));gr.addColorStop(1,rgb(pal.hor));g.fillStyle=gr;g.fillRect(0,0,W,horizonY+2);
 g.fillStyle=rgb(pal.hor);g.fillRect(0,horizonY,W,H-horizonY);
 const pos=a=>{const A=a.az-180;return{x:W*.5+clamp(A/110,-1.3,1.3)*W*.55,y:horizonY-clamp(a.alt/62,-.3,1.05)*(horizonY-H*.1)}};
 const sp=pos(sa);
 if(sa.alt>-9&&sa.alt<16){const k=1-Math.abs(sa.alt-1)/12;if(k>0){const gg=g.createRadialGradient(sp.x,horizonY,0,sp.x,horizonY,W*.7);gg.addColorStop(0,`rgba(255,185,140,${.2*k*(1-cv_*.7)})`);gg.addColorStop(1,'rgba(255,185,140,0)');g.fillStyle=gg;g.fillRect(0,0,W,horizonY)}}
 if(nightF>0){for(const s of stars){const y=s.y*horizonY*.95;g.globalAlpha=nightF*s.a*(RM?1:.82+.18*Math.sin(S.clock*1.3+s.p));g.fillStyle='#e8eeff';g.fillRect(s.x*W,y,s.s,s.s)}g.globalAlpha=1}
 const R0=clamp(Math.min(W,H)*.022,9,15);
 const ma=moonPos(info,t),mp=pos(ma);
 if(ma.alt>-2){const dark=clamp(.3+nightF*.7+(1-dayF)*.2,.3,1);drawMoon(mp.x,mp.y,R0,ma.p,dark*clamp((ma.alt+2)/6,0,1)*(1-cv_*.75),pal)}
 if(sa.alt>-3){const k=clamp((sa.alt+3)/5,0,1)*(1-cv_*.8),warm=clamp(1-sa.alt/18,0,1),c=mixc([255,250,238],[255,196,150],warm);
  const gg=g.createRadialGradient(sp.x,sp.y,R0*.7,sp.x,sp.y,R0*5);gg.addColorStop(0,rgb(c,.28*k));gg.addColorStop(1,rgb(c,0));g.fillStyle=gg;g.fillRect(sp.x-R0*5,sp.y-R0*5,R0*10,R0*10);
  g.fillStyle=rgb(c,k);g.beginPath();g.arc(sp.x,sp.y,R0,0,TAU);g.fill()}
 const cl=clamp((.05+.34*dayF)*(.3+cv_*1.15),0,.9);
 for(let i=0;i<2;i++){const c=clouds[i],sc=i?1.35:1,w=720*sc,hh=240*sc,sp2=(i?7:3)*(RM?0:1);
  let ox=-((S.clock*sp2+S.slide*(i?.16:.1))%w);if(ox>0)ox-=w;g.globalAlpha=cl*(i?.8:1);
  const y=horizonY*(i?.2:.4)-hh*.3;for(let x=ox;x<W;x+=w)g.drawImage(c,x,y,w,hh)}
 g.globalAlpha=1;
 return{sa,pal,dayF,nightF,L:clamp((sa.alt+8)/30,0,1)}}
function drawMoon(x,y,R,p,alpha,pal){g.save();g.translate(x,y);g.globalAlpha=alpha;
 const wax=p<.5,pp=wax?p:1-p,phi=TAU*pp,cp=Math.cos(phi);
 g.fillStyle=rgb(mixc(pal.top,pal.hor,.5),1);g.beginPath();g.arc(0,0,R,0,TAU);g.fill();
 g.globalAlpha=alpha*.1;g.fillStyle='#cfd8ea';g.beginPath();g.arc(0,0,R,0,TAU);g.fill();g.globalAlpha=alpha;
 if(!wax)g.scale(-1,1);
 g.save();g.beginPath();g.moveTo(0,-R);g.arc(0,0,R,-Math.PI/2,Math.PI/2,false);
 if(cp>=0)g.ellipse(0,0,Math.max(.01,R*cp),R,0,Math.PI/2,-Math.PI/2,true);else g.ellipse(0,0,R*-cp,R,0,Math.PI/2,Math.PI*1.5,false);
 g.closePath();g.clip();
 const mg=g.createRadialGradient(-R*.3,-R*.3,0,0,0,R*1.1);mg.addColorStop(0,'#f1eee6');mg.addColorStop(1,'#bdb9ae');g.fillStyle=mg;g.fillRect(-R,-R,R*2,R*2);
 g.fillStyle='rgba(120,118,112,.35)';for(const[a,b,r]of[[-.3,-.2,.3],[.25,.1,.22],[-.1,.4,.18],[.35,-.35,.14]]){g.beginPath();g.arc(a*R,b*R,r*R,0,TAU);g.fill()}
 g.restore();g.restore()}
function ridge(n,x,freq,amp,seed){return fb(n,x*freq+seed)*amp}
function drawHills(sk,horizonY){const L=sk.L,hor=sk.pal.hor;
 const far=mixc(hor,[92,116,124],.35+.3*L),mid=mixc(mixc([12,18,30],[84,110,96],L),hor,.14),near=mixc([9,13,21],[54,80,60],L);
 const layers=[[n1,.0016,.07,0,far,.1,0],[n2,.0022,.06,.02,mid,.22,.012],[n3,.003,.045,.055,near,.38,.03]];
 const ys=[];
 layers.forEach(([n,fq,am,off,col,par,seed],li)=>{g.fillStyle=rgb(col);g.beginPath();g.moveTo(0,H);const ox=S.slide*par;ys[li]=[];
  for(let x=-8;x<=W+8;x+=6){const y=horizonY+H*off-ridge(n,x-ox+2000,fq,H*am,seed*100)+H*am*.35;if(li===1)ys[li].push([x,y]);g.lineTo(x,y)}
  g.lineTo(W+8,H);g.closePath();g.fill();
  if(li===1){const bx=W*.76+ox,pt=ys[1].reduce((a,p)=>Math.abs(p[0]-bx)<Math.abs(a[0]-bx)?p:a,ys[1][0]),by=pt[1]+2,s=clamp(W*.034,22,44),dk=mixc(col,[0,0,0],.38);
   g.fillStyle=rgb(dk);g.beginPath();g.moveTo(bx-s,by);g.lineTo(bx-s,by-s*.55);g.lineTo(bx-s*.72,by-s*.9);g.lineTo(bx-s*.2,by-s*.9);g.lineTo(bx+0,by-s*.55);g.lineTo(bx+0,by);g.closePath();g.fill();
   g.fillRect(bx+s*.12,by-s*1.25,s*.26,s*1.25);g.beginPath();g.arc(bx+s*.25,by-s*1.25,s*.13,Math.PI,0);g.fill();
   const night=clamp((-sk.sa.alt-2)/6,0,1);if(night>0){g.fillStyle=`rgba(240,184,120,${.85*night})`;g.fillRect(bx-s*.62,by-s*.42,s*.18,s*.18)}}});
}
const angOf=t=>-Math.PI/2+(t/1440-.5)*TAU;
const tOf=a=>{let t=((a+Math.PI/2)/TAU+.5)*1440;t%=1440;if(t<0)t+=1440;return t};
const laneOuter=i=>.79-i*.095,LANEW=.082;
let SK={L:.6,sa:{alt:30,az:180},pal:skyPal(30)};
function laneGeom(e){const i=e.lane,w=LANEW/(e.cnt||1),outer=laneOuter(i)-(e.sub||0)*w;return{outer,inner:outer-w,c:outer-w/2,w}}
function drawDial(day,cx,cy,R,o){
 const L=SK.L,Lp=clamp(.2+L*.9,0,1),detail=1,info=S.info,evs=S.evs;
 const plate=mixc([33,42,60],[236,231,220],Lp),inkC=mixc([226,232,244],[34,40,52],Lp),ink=(a)=>rgb(inkC,a);
 g.save();g.globalAlpha*=o.alpha;
 /* light direction from the sun (or moon) */
 const a0=SK.sa,x=clamp((a0.az-180)/90,-1,1),up=.55+clamp(a0.alt,0,60)/70;let lx=x*.8,ly=-up;const ll=Math.hypot(lx,ly);lx/=ll;ly/=ll;
 const hang=Math.atan2(ly,lx);
 /* bezel */
 const bz=mixc([22,28,40],[50,58,72],L);g.fillStyle=rgb(bz);g.beginPath();g.arc(cx,cy,R,0,TAU);g.fill();
 if(g.createConicGradient){const cg=g.createConicGradient(hang-Math.PI,cx,cy),hl=.1+.3*L;cg.addColorStop(0,'rgba(255,255,255,0)');cg.addColorStop(.38,'rgba(255,255,255,.03)');cg.addColorStop(.5,`rgba(235,242,255,${hl})`);cg.addColorStop(.62,'rgba(255,255,255,.03)');cg.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=cg;g.beginPath();g.arc(cx,cy,R,0,TAU);g.arc(cx,cy,R*.9,0,TAU,true);g.fill()}
 g.strokeStyle='rgba(255,255,255,.16)';g.lineWidth=1;g.beginPath();g.arc(cx,cy,R-.5,0,TAU);g.stroke();
 /* plate */
 g.fillStyle=rgb(plate);g.beginPath();g.arc(cx,cy,R*.9,0,TAU);g.fill();
 g.save();g.beginPath();g.arc(cx,cy,R*.9,0,TAU);g.clip();
 const pg=g.createRadialGradient(cx+lx*R*.35,cy+ly*R*.35,R*.05,cx,cy,R*.95);pg.addColorStop(0,`rgba(255,255,255,${.1+.08*L})`);pg.addColorStop(1,'rgba(0,0,0,.1)');g.fillStyle=pg;g.fillRect(cx-R,cy-R,R*2,R*2);
 if(detail>0&&grain){g.globalAlpha*=.1*detail;g.globalCompositeOperation='overlay';g.fillStyle=g.createPattern(grain,'repeat');g.fillRect(cx-R,cy-R,R*2,R*2);g.globalCompositeOperation='source-over'}
 g.restore();
 const ig=g.createRadialGradient(cx,cy,R*.83,cx,cy,R*.9);ig.addColorStop(0,'rgba(0,0,0,0)');ig.addColorStop(1,'rgba(0,0,0,.3)');g.fillStyle=ig;g.beginPath();g.arc(cx,cy,R*.9,0,TAU);g.fill();
 /* sky ring */
 const rc=ringColors(),rw=R*(detail>.5?.055:.1),rr=R*(detail>.5?.845:.79);
 g.lineCap='butt';const step=detail>.4?1:3;
 for(let i=0;i<144;i+=step){const a=angOf(i*10),b=angOf((i+step)*10);g.strokeStyle=rgb(rc[i]);g.lineWidth=rw;g.beginPath();g.arc(cx,cy,rr,a,b+.012);g.stroke()}
 g.strokeStyle='rgba(0,0,0,.25)';g.lineWidth=1;g.beginPath();g.arc(cx,cy,rr+rw/2,0,TAU);g.stroke();
 if(detail>0){g.save();g.globalAlpha*=detail;fullDial(day,cx,cy,R,o,evs,info,ink,inkC,Lp,plate,lx,ly);g.restore()}
 if(o.mark){g.strokeStyle=o.mark.col;g.lineWidth=o.mark.w;g.beginPath();g.arc(cx,cy,R+o.mark.w,0,TAU);g.stroke()}
 g.restore()}
function fullDial(day,cx,cy,R,o,evs,info,ink,inkC,Lp,plate,lx,ly){
 /* hour ticks across the lanes */
 g.lineWidth=1;g.strokeStyle=ink(.07);g.beginPath();for(let h=0;h<24;h++){const a=angOf(h*60);g.moveTo(cx+Math.cos(a)*R*.42,cy+Math.sin(a)*R*.42);g.lineTo(cx+Math.cos(a)*R*.8,cy+Math.sin(a)*R*.8)}g.stroke();
 g.strokeStyle=ink(.13);g.beginPath();for(let h=0;h<24;h+=6){const a=angOf(h*60);g.moveTo(cx+Math.cos(a)*R*.42,cy+Math.sin(a)*R*.42);g.lineTo(cx+Math.cos(a)*R*.8,cy+Math.sin(a)*R*.8)}g.stroke();
 /* lane grooves */
 S.lanes.forEach((c,i)=>{const mid=laneOuter(i)-LANEW/2,off=false;g.strokeStyle=off?ink(.03):ink(.065);g.lineWidth=R*LANEW;g.beginPath();g.arc(cx,cy,R*mid,0,TAU);g.stroke();
  g.strokeStyle='rgba(0,0,0,.14)';g.lineWidth=1;g.beginPath();g.arc(cx,cy,R*(mid+LANEW/2),0,TAU);g.stroke();g.strokeStyle='rgba(255,255,255,.1)';g.beginPath();g.arc(cx,cy,R*(mid-LANEW/2),0,TAU);g.stroke()});
 /* events as enamel inlays */
 let idx=0;const growBase=o.big?S.age:9;
 for(const e of evs){if(e.allDay||false){continue}const lg=laneGeom(e),k=RM?1:ease((growBase-.25-idx*.045)/.5);idx++;if(k<=0)continue;
  const sel=o.big&&S.selEv===e.id,hov=o.big&&S.hover===e.id,col=hex(e.color),w=R*lg.w*(sel?1:hov?.92:.8),r=R*lg.c;
  const cap=(w/2)/r,sa=angOf(e.s),ea=sa+(angOf(e.e)-angOf(e.s))*k,half=(ea-sa)/2-cap,mid=(sa+ea)/2,a1=mid-Math.max(0,half),a2=mid+Math.max(0,half);
  g.lineCap='round';
  g.strokeStyle=rgb(mixc(col,[0,0,0],.38));g.lineWidth=w+2;g.beginPath();g.arc(cx,cy,r,a1,a2);g.stroke();
  g.strokeStyle=rgb(mixc(col,[255,255,255],sel?.12:0));g.lineWidth=w;g.beginPath();g.arc(cx,cy,r,a1,a2);g.stroke();
  g.strokeStyle=rgb(mixc(col,[255,255,255],.45),.55);g.lineWidth=Math.max(1,w*.22);g.beginPath();g.arc(cx,cy,r+w*.28,a1,a2);g.stroke();
  if(sel){g.strokeStyle=ink(.95);g.lineWidth=2;g.beginPath();g.arc(cx,cy,r,a1,a2);g.stroke()}
  g.lineCap='butt'}
 /* span guides for the selected event */
 const se=o.big&&evs.find(e=>e.id===S.selEv);
 if(se&&!false){g.strokeStyle=ink(.35);g.lineWidth=1;g.setLineDash([2,4]);g.beginPath();for(const t of[se.s,se.e]){const a=angOf(t);g.moveTo(cx+Math.cos(a)*R*.4,cy+Math.sin(a)*R*.4);g.lineTo(cx+Math.cos(a)*R*.97,cy+Math.sin(a)*R*.97)}g.stroke();g.setLineDash([])}
 /* bezel ticks and numerals */
 g.strokeStyle='rgba(255,255,255,.4)';g.lineWidth=1;g.beginPath();
 for(let m=0;m<1440;m+=30){const a=angOf(m),hr=m%60===0,r1=R*(hr?.955:.972),r2=R*.99;if(R<90&&!hr)continue;g.moveTo(cx+Math.cos(a)*r1,cy+Math.sin(a)*r1);g.lineTo(cx+Math.cos(a)*r2,cy+Math.sin(a)*r2)}g.stroke();
 g.fillStyle='rgba(236,241,250,.88)';g.textAlign='center';g.textBaseline='middle';
 const fs=Math.max(9.5,R*.052);g.font=`500 ${fs}px 'DM Sans',system-ui,sans-serif`;
 for(let h=0;h<24;h+=3){const a=angOf(h*60),lab=h===0?'12a':h===12?'12p':String(h%12||12);if(R<110&&h%6)continue;const rl=R*.925;
  if(h%12===0||h%6===0||true){g.fillText(lab,cx+Math.cos(a)*rl,cy+Math.sin(a)*rl+.5)}}
 /* sunrise and sunset ticks, drawn across the sky ring so they never touch the numerals */
 g.strokeStyle=ink(.95);g.lineWidth=Math.max(1.5,R*.012);g.beginPath();for(const t of[info.rise,info.set]){const a=angOf(t),ux=Math.cos(a),uy=Math.sin(a);g.moveTo(cx+ux*R*.805,cy+uy*R*.805);g.lineTo(cx+ux*R*.885,cy+uy*R*.885)}g.stroke();
 /* real now marker */
 if(S.isToday){const a=angOf(S.nowMin),r=R*.955;g.fillStyle='#a9d6d2';g.beginPath();g.arc(cx+Math.cos(a)*r,cy+Math.sin(a)*r,Math.max(2.2,R*.014),0,TAU);g.fill()}
 /* center well */
 const wr=R*.385,wg=g.createRadialGradient(cx-lx*wr*.5,cy-ly*wr*.5,wr*.1,cx,cy,wr);
 wg.addColorStop(0,rgb(mixc(plate,[255,255,255],.1)));wg.addColorStop(1,rgb(mixc(plate,[0,0,0],.12)));g.fillStyle=wg;g.beginPath();g.arc(cx,cy,wr,0,TAU);g.fill();
 g.strokeStyle='rgba(0,0,0,.2)';g.lineWidth=1.5;g.beginPath();g.arc(cx,cy,wr,0,TAU);g.stroke();g.strokeStyle='rgba(255,255,255,.18)';g.beginPath();g.arc(cx,cy,wr+1.2,0,TAU);g.stroke();
 if(o.big)wellText(day,cx,cy,R,evs,ink);
 /* needle and handle */
 if(o.big){const a=angOf(S.tS),ux=Math.cos(a),uy=Math.sin(a),r0=R*.4,r1=R*.935;
  g.lineCap='round';g.strokeStyle='rgba(0,0,0,.35)';g.lineWidth=Math.max(2.5,R*.016);g.beginPath();g.moveTo(cx+ux*r0,cy+uy*r0);g.lineTo(cx+ux*r1,cy+uy*r1);g.stroke();
  g.strokeStyle='#cdd5e2';g.lineWidth=Math.max(1.5,R*.009);g.beginPath();g.moveTo(cx+ux*r0,cy+uy*r0);g.lineTo(cx+ux*r1,cy+uy*r1);g.stroke();g.lineCap='butt';
  const hx=cx+ux*R*.945,hy=cy+uy*R*.945,hr=Math.max(9,R*.052);
  const hg=g.createRadialGradient(hx+lx*-hr*.4,hy+ly*-hr*.4,hr*.1,hx,hy,hr);hg.addColorStop(0,'#f5f8fc');hg.addColorStop(.55,'#9aa5b8');hg.addColorStop(1,'#475266');
  g.fillStyle=hg;g.beginPath();g.arc(hx,hy,hr,0,TAU);g.fill();g.strokeStyle='rgba(0,0,0,.4)';g.lineWidth=1;g.stroke();
  if(document.activeElement===cv){g.strokeStyle='#a9d6d2';g.lineWidth=2;g.beginPath();g.arc(hx,hy,hr+4,0,TAU);g.stroke()}
  S.handle={x:hx,y:hy,r:hr}}
}
function context(day,t,evs){const vis=evs.filter(e=>!e.allDay&&!false).sort((a,b)=>a.s-b.s);
 const nowL=vis.filter(e=>e.s<=t&&t<e.e),now=nowL[0];if(now)return{k:nowL.length>1?'Now, '+nowL.length+' at once':'Now',v:nowL.length>1?nowL.map(e=>e.title).join(' + '):now.title,e:now};
 const nx=vis.find(e=>e.s>t);if(nx)return{k:nx.s-t<1?'Starting now':'Next, in '+dur(nx.s-t),v:nx.title,e:nx};return{k:'',v:vis.length?'Done for the day':'Nothing planned',e:null}}
function wrapT(txt,mw,max){const ws=String(txt).split(/\s+/),ls=[];let c='';for(const w of ws){const n=c?c+' '+w:w;if(g.measureText(n).width<=mw||!c)c=n;else{ls.push(c);c=w}}if(c)ls.push(c);
 if(ls.length>max){ls.length=max;let l=ls[max-1];while(g.measureText(l+'…').width>mw&&l.length>1)l=l.slice(0,-1);ls[max-1]=l+'…'}return ls}
function wellText(day,cx,cy,R,evs,ink){const se=evs.find(e=>e.id===S.selEv)||evs.find(e=>e.id===S.hover),wr=R*.385,mw=wr*1.6;g.textAlign='center';g.textBaseline='middle';
 const sans="'DM Sans',system-ui,sans-serif",serif="'Instrument Serif',Georgia,serif";
 if(se){g.fillStyle=ink(.97);g.font=`400 ${Math.max(16,R*.108)}px ${serif}`;const ls=wrapT(se.title,mw,2),lh=Math.max(17,R*.11);
  const y0=cy-(ls.length-1)*lh/2-R*.05;ls.forEach((l,i)=>g.fillText(l,cx,y0+i*lh));
  g.font=`500 ${Math.max(10.5,R*.066)}px ${sans}`;g.fillStyle=ink(.78);g.fillText(range(se.s,se.e),cx,y0+(ls.length-1)*lh/2+lh*.9+R*.03);return}
 const f=fmtT(S.tS),ctx=context(day,S.tS,evs);
 g.font=`400 ${Math.max(26,R*.2)}px ${serif}`;g.fillStyle=ink(.97);const w=g.measureText(f.s).width;g.textAlign='left';g.fillText(f.s,cx-w/2-R*.02,cy-R*.07);
 g.font=`500 ${Math.max(9.5,R*.056)}px ${sans}`;g.fillStyle=ink(.7);g.fillText(f.ap,cx+w/2+R*.0,cy-R*.07+R*.04);g.textAlign='center';
 g.font=`500 ${Math.max(10,R*.062)}px ${sans}`;g.fillStyle=ink(.72);if(ctx.k)g.fillText(ctx.k,cx,cy+R*.06);
 g.font=`400 ${Math.max(11.5,R*.08)}px ${sans}`;g.fillStyle=ink(.95);const ls=wrapT(ctx.v,mw,2);ls.forEach((l,i)=>g.fillText(l,cx,cy+R*(ctx.k?.15:.1)+i*R*.09))}
/* ---------- frame ---------- */
let raf=0,last=0,running=false;
function frame(ts){const dt=Math.min(.05,(ts-last)/1000||0);last=ts;S.clock+=dt;S.age+=dt;
 S.tS+=(S.t-S.tS)*(S.dragging||RM?1:1-Math.exp(-dt*4));
 draw();if(running)raf=requestAnimationFrame(frame)}
function draw(){if(!S.info||!W)return;
 g.setTransform(D,0,0,D,0,0);g.globalAlpha=1;
 const horizonY=S.horizonY||H*.74,wthr=wxAt(S.tS);
 SK=drawSky(S.info,S.tS,horizonY,wthr);drawHills(SK,horizonY);drawPrecip(wthr,horizonY,SK.pal);
 const sg=g.createLinearGradient(0,0,0,Math.min(H*.3,240));sg.addColorStop(0,'rgba(5,10,24,.5)');sg.addColorStop(1,'rgba(5,10,24,0)');g.fillStyle=sg;g.fillRect(0,0,W,Math.min(H*.3,240));
 drawDial(null,S.cx,S.cy,S.R,{alpha:1,big:true})}
S.wx=null;
const ro={
  /** Hand the scene new state: day (dayKey, place, hourly weather, isToday, nowMin), events, t (the needle), selEv, hover, lanes. */
  set(p){
    const dayChanged=p.dayKey!==undefined&&(p.dayKey!==S.dayKey||p.place!==S.place);
    Object.assign(S,p);
    if(dayChanged||!S.info){S.info=null;if(S.dayKey&&S.place){const astro=dayAstro(S.place,S.dayKey);S.info={astro,rise:0,set:0};
      // sunrise and sunset come from the same numbers the almanac stores
      const a=astro,hh=Math.acos(clamp((Math.sin(-.833*Math.PI/180)-Math.sin(a.lat*Math.PI/180)*Math.sin(a.dec))/(Math.cos(a.lat*Math.PI/180)*Math.cos(a.dec)),-1,1))*180/Math.PI*4;
      S.info.rise=a.noon-hh;S.info.set=a.noon+hh;S.age=0}}
    if(!running)draw()},
  /** CSS size, device ratio and where the dial sits. */
  layout({width,height,ratio,cx,cy,R,horizonY}){W=width;H=height;D=Math.min(ratio||1,2);cv.width=Math.round(W*D);cv.height=Math.round(H*D);S.cx=cx;S.cy=cy;S.R=R;S.horizonY=horizonY;if(!running)draw()},
  start(){if(running)return;running=true;last=0;raf=requestAnimationFrame(frame)},
  stop(){running=false;cancelAnimationFrame(raf)},
  /** What is at a canvas point: the needle handle, an event arc, or the ring (with its minute). */
  hit(x,y){const dx=x-S.cx,dy=y-S.cy,r=Math.hypot(dx,dy),u=r/S.R;
    if(S.handle&&Math.hypot(x-S.handle.x,y-S.handle.y)<=Math.max(22,S.handle.r+10))return{type:'handle'};
    if(u>.4&&u<.96){const t=tOf(Math.atan2(dy,dx));
      for(const e of S.evs){if(e.allDay)continue;const lg=laneGeom(e);if(u>=lg.inner-.01&&u<=lg.outer+.01&&t>=e.s&&t<e.e)return{type:'event',id:e.id};}
      if(u>=.42&&u<=.9)return{type:'ring',minute:t}}
    return null},
  /** The minute of the day for a drag at a canvas point. */
  minuteAt(x,y){return tOf(Math.atan2(y-S.cy,x-S.cx))},
  /** Weather the scene is showing at the needle, for the header. */
  weather(){return wxAt(S.tS)},
  moonAt(){return S.info?moonPos(S.info,S.tS):null},
  state:S,
};
makeAssets();
return ro;
}
