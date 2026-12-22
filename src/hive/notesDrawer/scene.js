/*
 * The Notes card drawer: a canvas that draws the real sky and hills (sun, moon
 * with its true phase, stars, clouds) with a steel drawer of index cards in
 * front of it. The front card stands readable on ruled paper, older cards peek
 * behind it as title strips, newer ones fall forward below. Plain canvas, no
 * React: Notes hands it cards and reads back what was touched.
 *
 * Gestures: drag up or down to flip through the cards, swipe sideways to change
 * drawer, tap a strip to bring it forward, tap the front card to open it, wheel
 * or arrow keys to flip. Notes.jsx gives every one of these a 44px button too.
 *
 * Ported from the approved concept
 * (/mnt/project-files/notes-redesign/notes-card-drawer-concept.html); the sky
 * code is the Calendar's (daylight/scene.js).
 */
import { dayAstro, moonAltAz, sunAltAz } from '../../lib/sky.js';

/** Muted paper, one per server color name (netlify/lib/hiveNotes.mjs). No bright yellow, no gold. */
export const PAPER = { yellow: [236, 231, 219], mint: [196, 212, 189], coral: [225, 192, 176], sky: [190, 208, 224], lilac: [209, 196, 220] };

const PPC = 26; // pixels of finger travel per card

export function createDrawer(cv, hooks = {}) {
const g=cv.getContext('2d');
const RM=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
let W=0,H=0,D=1;
const S={cards:[],a:0,at:0,spT:0,spread:false,gs:0,drag:false,fling:0,slide:0,clock:0,info:null,place:null,dayKey:'',drawer:'',kb:false,t:720,nowKey:''};
const ST={x:0,y:0,w:300,h:400};
const GEO={cw:330,ch:260,bk:104,fr:60,lip:56,x:0,yTop:0,yBot:0,trayX:0,trayW:300,pF:20,pB:26};
const altAz=(info,t)=>sunAltAz(info.astro,t);
const moonPos=(info,t)=>{const m=moonAltAz(info.astro,t);return{alt:m.alt,az:m.az,p:m.phase,k:m.lit}};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,ease=t=>1-Math.pow(1-clamp(t,0,1),3);
const mixc=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
const rgb=(c,a=1)=>`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const hex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
const TAU=Math.PI*2;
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
let SK={L:.6,sa:{alt:30,az:180},pal:skyPal(30)};
/* ---------- text ---------- */
const mc=document.createElement('canvas').getContext('2d');
const F_T=s=>`400 ${s}px "Instrument Serif",Georgia,serif`,F_B='400 13.5px "DM Sans",system-ui,sans-serif',F_BM='500 10.5px "DM Sans",system-ui,sans-serif';
function fitLine(t,font,maxW){mc.font=font;if(mc.measureText(t).width<=maxW)return t;while(t.length&&mc.measureText(t+'…').width>maxW)t=t.slice(0,-1);return t.replace(/\s+$/,'')+'…'}
function wrap(text,font,maxW,maxLines){mc.font=font;const out=[];
 for(const para of String(text).split('\n')){if(!para){out.push('');continue}const words=para.split(/\s+/);let line='';
  for(const w of words){const t=line?line+' '+w:w;if(mc.measureText(t).width<=maxW||!line)line=t;else{out.push(line);line=w}}out.push(line)}
 if(maxLines&&out.length>maxLines){out.length=maxLines;out[maxLines-1]=fitLine(out[maxLines-1]+' …',F_B,maxW)}
 return out}
const RULE0=58,RULE=22,FOOT=48,HEAD=34;
function layoutCard(n){const k=GEO.cw+'x'+GEO.ch;if(n._k===k)return n._l;
 const iw=GEO.cw-36,maxL=Math.max(2,Math.floor((GEO.ch-RULE0-FOOT+6)/RULE));
 const l={title:fitLine(n.title||'Untitled',F_T(21),GEO.cw-78)};
 if(n.list){const sh=n.lines.slice(0,maxL);l.items=sh.map(i=>fitLine(i.t,F_B,iw-22));l.more=Math.max(0,n.lines.length-maxL)}
 else l.body=n.body?wrap(n.body,F_B,iw,maxL):[];
 n._k=k;n._l=l;return l}
/* ---------- geometry ---------- */
function geo(){const w=ST.w,h=ST.h;GEO.cw=Math.min(w-28,560);GEO.lip=56;GEO.bk=h<440?78:104;GEO.fr=h<440?48:72;GEO.ch=clamp(h-GEO.bk-GEO.fr-GEO.lip-16,170,420);
 GEO.x=ST.x+(w-GEO.cw)/2;GEO.yTop=ST.y+GEO.bk;GEO.yBot=GEO.yTop+GEO.ch;GEO.trayW=Math.min(w+4,GEO.cw+36);GEO.trayX=ST.x+(w-GEO.trayW)/2;GEO.pF=GEO.fr/3;GEO.pB=GEO.bk/4}
const offB=d=>d<=4?GEO.pB*d:GEO.bk+(Math.min(d,8)-4)*5;
const offF=k=>GEO.yBot+4+Math.min(k-1,3)*GEO.pF+Math.max(0,Math.min(k,6)-4)*4;
function stackRect(i,a){const d=i-a;
 if(d>=0){const t=GEO.yTop-offB(d),w=GEO.cw*(1-.028*Math.min(d,6));return{x:GEO.x+(GEO.cw-w)/2,y:t,w,h:GEO.ch,al:d>7?clamp(8-d,0,1):1,face:clamp(1-d*1.3,0,1)}}
 const k=-d;if(k<1){const e=ease(k),top=lerp(GEO.yTop,GEO.yBot+4,e),bot=lerp(GEO.yBot,GEO.yBot+4+GEO.pF+4,e);return{x:GEO.x,y:top,w:GEO.cw,h:bot-top,al:1,face:1-e}}
 return{x:GEO.x,y:offF(k),w:GEO.cw,h:GEO.pF+5,al:k>6?clamp(7-k,0,1):1,face:0}}
const SPC=()=>ST.w<640?2:3;
const tile=()=>{const c=SPC(),gap=14,tw=(ST.w-gap*(c+1))/c;return{c,gap,tw,th:tw*.74}};
function gridRect(i){const{c,gap,tw,th}=tile(),col=i%c,row=Math.floor(i/c);return{x:ST.x+gap+col*(tw+gap),y:ST.y+gap+row*(th+gap)-S.gs,w:tw,h:th,al:1,face:1}}
const gridMax=()=>{const{c,gap,th}=tile(),rows=Math.ceil(S.cards.length/c);return Math.max(0,gap+rows*(th+gap)-(ST.h-GEO.lip-8))};
function rectOf(i){const sr=stackRect(i,S.a);if(S.spT<=.001)return sr;const gr=gridRect(i),t=ease(S.spT);return{x:lerp(sr.x,gr.x,t),y:lerp(sr.y,gr.y,t),w:lerp(sr.w,gr.w,t),h:lerp(sr.h,gr.h,t),al:lerp(sr.al,1,t),face:lerp(sr.face,1,t)}}
/* ---------- drawing ---------- */
const rr=(x,y,w,h,r)=>{g.beginPath();g.roundRect?g.roundRect(x,y,w,h,r):g.rect(x,y,w,h)};
let brush=null;
function makeBrush(){const c=document.createElement('canvas');c.width=256;c.height=64;const x=c.getContext('2d'),r=rngf(77);x.fillStyle='#808890';x.fillRect(0,0,256,64);
 for(let j=0;j<64;j++){const a=r()*.5;x.fillStyle=r()<.5?`rgba(255,255,255,${a*.25})`:`rgba(0,0,0,${a*.3})`;x.fillRect(0,j,256,1)}
 for(let i=0;i<900;i++){x.fillStyle=`rgba(255,255,255,${r()*.12})`;x.fillRect(r()*256,r()*64,r()*40+4,1)}brush=g.createPattern(c,'repeat')}
function lightVec(){const a0=SK.sa,x=clamp((a0.az-180)/90,-1,1),up=.55+clamp(a0.alt,0,60)/70;let lx=x*.8,ly=-up;const ll=Math.hypot(lx,ly);return{lx:lx/ll,ly:ly/ll}}
function drawTray(sk,lv){
 const L=sk.L,x=GEO.trayX,y=ST.y,w=GEO.trayW,h=ST.h,hang=Math.atan2(lv.ly,lv.lx);
 const steel=mixc([24,30,42],[70,80,96],L);
 g.fillStyle=rgb(steel);rr(x,y,w,h,16);g.fill();
 if(g.createConicGradient){const cg=g.createConicGradient(hang-Math.PI,x+w/2,y+h/2),hl=.08+.26*L;cg.addColorStop(0,'rgba(255,255,255,0)');cg.addColorStop(.38,'rgba(255,255,255,.03)');cg.addColorStop(.5,`rgba(235,242,255,${hl})`);cg.addColorStop(.62,'rgba(255,255,255,.03)');cg.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=cg;rr(x,y,w,h,16);g.fill()}
 if(brush){g.save();rr(x,y,w,h,16);g.clip();g.globalAlpha=.16;g.globalCompositeOperation='overlay';g.fillStyle=brush;g.fillRect(x,y,w,h);g.restore()}
 g.strokeStyle='rgba(255,255,255,.18)';g.lineWidth=1;rr(x+.5,y+.5,w-1,h-1,16);g.stroke();
 const ix=x+9,iy=y+9,iw=w-18,ih=h-9-GEO.lip;
 const ig=g.createLinearGradient(0,iy,0,iy+ih);ig.addColorStop(0,rgb(mixc([14,18,26],[40,48,60],L)));ig.addColorStop(1,rgb(mixc([8,11,17],[22,28,38],L)));g.fillStyle=ig;rr(ix,iy,iw,ih,9);g.fill();
 return{ix,iy,iw,ih}}
function drawLip(sk){const L=sk.L,x=GEO.trayX,w=GEO.trayW,y=ST.y+ST.h-GEO.lip,h=GEO.lip;
 const gr=g.createLinearGradient(0,y,0,y+h);gr.addColorStop(0,rgb(mixc([46,54,68],[120,130,146],L)));gr.addColorStop(.12,rgb(mixc([36,43,56],[92,102,118],L)));gr.addColorStop(1,rgb(mixc([26,32,43],[66,75,90],L)));
 g.save();g.beginPath();g.roundRect(x,y,w,h,[0,0,16,16]);g.fillStyle=gr;g.fill();g.clip();
 if(brush){g.globalAlpha=.28;g.globalCompositeOperation='overlay';g.fillStyle=brush;g.fillRect(x,y,w,h);g.globalAlpha=1;g.globalCompositeOperation='source-over'}
 g.fillStyle='rgba(255,255,255,.22)';g.fillRect(x,y,w,1.2);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(x,y+h-1,w,1);g.restore();
 const lw=Math.min(w-128,260),lh=h-18,lx=x+16,ly=y+9;
 g.fillStyle=rgb(mixc([30,36,48],[84,94,110],L));rr(lx,ly,lw,lh,4);g.fill();g.strokeStyle='rgba(255,255,255,.25)';g.lineWidth=1;rr(lx+.5,ly+.5,lw-1,lh-1,4);g.stroke();
 const pf=.62+.38*clamp(.2+L*.9,0,1);
 g.fillStyle=rgb(mixc(PAPER.yellow,[18,26,44],1-pf));rr(lx+3,ly+3,lw-6,lh-6,2);g.fill();g.fillStyle='rgba(0,0,0,.18)';g.fillRect(lx+3,ly+3,lw-6,1);
 const n=S.cards.length,ci=n?Math.round(S.at)+1:0,clip=S.cards.filter(q=>q.pinned).length;
 g.textBaseline='alphabetic';g.textAlign='left';g.fillStyle='#20252e';g.font=F_T(17);g.fillText(fitLine(S.drawer||'All notes',F_T(17),lw-24),lx+11,ly+16.5);
 g.font='500 11px "DM Sans",system-ui,sans-serif';g.fillStyle='#4a5160';g.fillText(S.spread?`${n} cards`:(n?`${ci} of ${n}`:'Empty')+(clip?` · ${clip} clipped`:''),lx+11,ly+lh-6.5);
 g.fillStyle='rgba(0,0,0,.25)';g.beginPath();g.arc(lx+lw-9,ly+lh/2,2.6,0,TAU);g.fill();g.fillStyle='rgba(255,255,255,.4)';g.beginPath();g.arc(lx+lw-9.4,ly+lh/2-.5,1.4,0,TAU);g.fill()}
function drawCard(n,r,o){
 const cw=GEO.cw,s=r.w/cw,pc=PAPER[n.color]||PAPER.yellow,pf=o.pf;
 const base=mixc(pc,[18,26,44],1-pf),lit=mixc(base,[255,255,255],.08),dark=mixc(base,[0,0,0],.07);
 if(r.h<3||r.al<=.01)return;
 g.save();g.globalAlpha=r.al;
 g.beginPath();g.roundRect(r.x,r.y,r.w,r.h,3);g.clip();
 g.translate(r.x,r.y);g.scale(s,s);const dh=r.h/s;
 const gr=g.createLinearGradient(0,0,o.lx*-60,dh);gr.addColorStop(0,rgb(lit));gr.addColorStop(1,rgb(dark));g.fillStyle=gr;g.fillRect(0,0,cw,dh);
 if(grain){g.globalAlpha=r.al*.22;g.globalCompositeOperation='overlay';g.fillStyle=g.createPattern(grain,'repeat');g.fillRect(0,0,cw,dh);g.globalCompositeOperation='source-over';g.globalAlpha=r.al}
 const ink=[34,38,46],ink2=[74,80,92],big=s>=.62,L=layoutCard(n);
 const stamp=(x,y)=>{g.fillStyle=n.who.c;g.beginPath();g.arc(x,y,9,0,TAU);g.fill();g.fillStyle='#10151f';g.font='600 11px "DM Sans",system-ui,sans-serif';g.textAlign='center';g.fillText(n.who.i,x,y+3.8);g.textAlign='left'};
 g.textBaseline='alphabetic';g.textAlign='left';
 if(!big){
  const fs=Math.round(clamp(15/s,21,34)),lines=wrap(n.title||'Untitled',F_T(fs),cw-44,3);g.font=F_T(fs);g.fillStyle=rgb(ink);lines.forEach((t,i)=>g.fillText(t,18,fs+8+i*fs*1.05));
  stamp(cw-20,dh-20)}
 else{
  g.font=F_T(21);g.fillStyle=rgb(ink);g.fillText(L.title,18,23);
  stamp(cw-20,17);
  const fa=r.face;
  if(fa>.01){g.globalAlpha=r.al*fa;
   g.strokeStyle='rgba(168,88,92,.5)';g.lineWidth=1;g.beginPath();g.moveTo(0,HEAD+.5);g.lineTo(cw,HEAD+.5);g.stroke();
   g.strokeStyle='rgba(72,104,140,.22)';for(let y=RULE0;y<dh-FOOT+4;y+=RULE){g.beginPath();g.moveTo(10,y+.5);g.lineTo(cw-10,y+.5);g.stroke()}
   g.strokeStyle='rgba(168,88,92,.3)';g.beginPath();g.moveTo(34,HEAD);g.lineTo(34,dh);g.stroke();
   g.font=F_B;
   if(n.list){(L.items||[]).forEach((t,i)=>{const it=n.lines[i],y=RULE0+i*RULE-5,bx=46;
     if(it.box){g.strokeStyle=rgb(ink2);g.lineWidth=1.1;rr(bx,y-9.5,11,11,2);g.stroke();
      if(it.done){g.strokeStyle=rgb(ink);g.lineWidth=1.6;g.beginPath();g.moveTo(bx+2.2,y-4);g.lineTo(bx+4.8,y-1.2);g.lineTo(bx+9,y-7.4);g.stroke()}}
     const tx=it.box?bx+19:bx;
     g.fillStyle=it.done?rgb(mixc(ink2,base,.3)):rgb(ink);g.fillText(t,tx,y);if(it.done){const tw=g.measureText(t).width;g.strokeStyle=rgb(ink2,.8);g.lineWidth=1;g.beginPath();g.moveTo(tx,y-4);g.lineTo(tx+tw,y-4);g.stroke()}});
    if(L.more){g.fillStyle=rgb(ink2);g.fillText('+ '+L.more+' more',65,RULE0+(L.items.length)*RULE-5)}}
   else{g.fillStyle=rgb(ink2);(L.body||[]).forEach((t,i)=>g.fillText(t,46,RULE0+i*RULE-5))}
   g.fillStyle=rgb(ink2);g.font=F_BM;g.fillText(fitLine(n.labels.join(' · ').toUpperCase(),F_BM,cw-250),18,dh-18);
   g.globalAlpha=r.al}}
 if(n.pinned){const px=cw-70;g.save();g.translate(px,-2);g.strokeStyle='rgba(60,68,80,.9)';g.lineWidth=1.7;g.lineJoin='round';
  g.beginPath();g.moveTo(0,16);g.lineTo(0,3);g.arc(5,3,5,Math.PI,0);g.lineTo(10,24);g.arc(5,24,5,0,Math.PI);g.lineTo(0,8);g.stroke();
  g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=.7;g.beginPath();g.moveTo(-.4,6);g.lineTo(-.4,14);g.stroke();g.restore()}
 if(o.occ&&s>.5){const og=g.createLinearGradient(0,0,0,GEO.pB/s*1.1);og.addColorStop(0,'rgba(8,12,20,0)');og.addColorStop(1,`rgba(8,12,20,${.26*o.occ})`);g.fillStyle=og;g.fillRect(0,0,cw,GEO.pB/s*1.1)}
 g.fillStyle='rgba(255,255,255,.4)';g.fillRect(0,0,cw,1/s);g.fillStyle='rgba(0,0,0,.2)';g.fillRect(0,dh-1/s,cw,1/s);
 g.restore()}
function drawStack(sk,lv){
 const pf=.6+.4*clamp(.2+sk.L*.9,0,1),n=S.cards.length;
 g.save();g.beginPath();g.rect(GEO.trayX+3,ST.y+9,GEO.trayW-6,ST.h-9-GEO.lip);g.clip();
 if(!n){g.fillStyle='rgba(220,228,240,.78)';g.font=F_T(24);g.textAlign='center';g.fillText(S.emptyTitle||'No cards here',ST.x+ST.w/2,GEO.yTop+60);g.font='400 14px "DM Sans",system-ui,sans-serif';g.fillStyle='rgba(220,228,240,.62)';g.fillText(S.emptyText||'Type in the bar below to add one.',ST.x+ST.w/2,GEO.yTop+86);g.restore();return}
 const items=S.cards.map((q,i)=>{const d=i-S.a;return{q,i,d,key:d>=0?-d:1000-d}}).sort((a,b)=>a.key-b.key);
 for(const it of items){const r=rectOf(it.i);
  if(r.y>ST.y+ST.h||r.y+r.h<ST.y)continue;
  drawCard(it.q,r,{pf,lx:lv.lx,ly:lv.ly,occ:S.spT>.5?0:(it.d>0?clamp(it.d,0,1):0)})}
 g.restore()}
function drawBoard(sk){const lv=lightVec();drawTray(sk,lv);drawStack(sk,lv);drawLip(sk);
 if(S.kb){g.strokeStyle='#a9d6d2';g.lineWidth=2;rr(GEO.trayX-2,ST.y-2,GEO.trayW+4,ST.h+4,18);g.stroke()}}
/* ---------- time and sky ---------- */
const nowMin=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()+d.getSeconds()/60};
const dayKeyOf=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
function ensureInfo(){const k=dayKeyOf();if(S.info&&S.nowKey===k&&S.infoPlace===S.place)return;
 S.nowKey=k;S.infoPlace=S.place;if(!S.place){S.info=null;return}
 const a=dayAstro(S.place,k),hh=Math.acos(clamp((Math.sin(-.833*Math.PI/180)-Math.sin(a.lat*Math.PI/180)*Math.sin(a.dec))/(Math.cos(a.lat*Math.PI/180)*Math.cos(a.dec)),-1,1))*180/Math.PI*4;
 S.info={astro:a,rise:a.noon-hh,set:a.noon+hh}}
/* ---------- view state for the page's buttons ---------- */
const cur=()=>S.cards[clamp(Math.round(S.at),0,S.cards.length-1)];
let lastView='';
function emitView(settled){
 const n=S.cards.length,i=Math.round(S.at),r=settled&&n&&!S.spread?stackRect(i,i):null;
 const v={index:n?i:-1,count:n,spread:S.spread,id:cur()?.id||null,rect:r?{x:r.x,y:r.y,w:r.w,h:r.h,foot:GEO.yBot-FOOT}:null,lip:{x:GEO.trayX+GEO.trayW-16-96,y:ST.y+ST.h-GEO.lip+6}};
 const k=JSON.stringify(v);if(k===lastView)return;lastView=k;hooks.onView?.(v)}
/* ---------- frame ---------- */
let raf=0,last=0,running=false,needDraw=true,lastDraw=0,tCache=0;
function frame(ts){const now=ts||performance.now(),dt=Math.min(.05,(now-(last||now))/1000);last=now;if(!RM)S.clock+=dt;
 if(now-tCache>5000){S.t=nowMin();tCache=now;needDraw=true}
 let anim=false;
 if(!S.drag){if(RM){S.a=S.at}else{const k=1-Math.exp(-dt*13);if(Math.abs(S.at-S.a)>.002){S.a+=(S.at-S.a)*k;anim=true;if(Math.abs(S.at-S.a)<.004)S.a=S.at}}}
 const sp=S.spread?1:0;if(Math.abs(S.spT-sp)>.002){S.spT=RM?sp:S.spT+(sp-S.spT)*(1-Math.exp(-dt*11));anim=true;if(Math.abs(S.spT-sp)<.01)S.spT=sp}
 if(S.fling&&!S.drag){S.gs=clamp(S.gs+S.fling,0,gridMax());S.fling*=.93;if(Math.abs(S.fling)<.3)S.fling=0;anim=true}
 if(Math.abs(S.slide)>.1){S.slide*=Math.exp(-dt*5);anim=true}else S.slide=0;
 emitView(!anim&&!S.drag&&!S.spread&&S.cards.length>0);
 if(running&&(anim||needDraw||now-lastDraw>66)){lastDraw=now;needDraw=false;draw()}
 if(running)raf=requestAnimationFrame(frame)}
function draw(){if(!W||!H)return;ensureInfo();if(!S.info)return;
 g.setTransform(D,0,0,D,0,0);g.globalAlpha=1;g.clearRect(0,0,W,H);
 const t=S.light==='dawn'?S.info.rise+25:S.light==='noon'?S.info.astro.noon:S.light==='dusk'?S.info.set-12:S.light==='night'?1320:S.t;
 const horizonY=H*.8;SK=drawSky(S.info,t,horizonY,null);drawHills(SK,horizonY);drawBoard(SK)}
/* ---------- gestures ---------- */
let gest=null;
const inStage=(x,y)=>x>=ST.x&&x<=ST.x+ST.w&&y>=ST.y&&y<=ST.y+ST.h-GEO.lip;
const local=e=>{const r=cv.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}};
function hitCard(x,y){if(!S.cards.length)return -1;const items=S.cards.map((q,i)=>({i,d:i-S.a}));items.sort((a,b)=>(b.d>=0?-b.d:1000-b.d)-(a.d>=0?-a.d:1000-a.d));
 for(const it of items){const r=rectOf(it.i);if(x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h)return it.i}return -1}
const maxIdx=()=>Math.max(0,S.cards.length-1);
function go(i){S.at=clamp(Math.round(i),0,maxIdx());needDraw=true}
function setSpread(v){if(S.spread===v)return;S.spread=v;if(v)S.gs=0;needDraw=true;hooks.onSpread?.(v)}
function tapCard(i){if(i<0)return;
 if(S.spread){S.at=i;S.a=Math.min(S.a,maxIdx());setSpread(false);return}
 if(i===Math.round(S.at)&&Math.abs(S.a-S.at)<.05)hooks.onOpen?.(i);else go(i)}
cv.addEventListener('pointerdown',e=>{S.kb=false;const p=local(e);if(!inStage(p.x,p.y))return;
 try{cv.setPointerCapture(e.pointerId)}catch{/* pointer gone */}
 S.fling=0;gest={id:e.pointerId,x0:p.x,y0:p.y,x:p.x,y:p.y,mode:'pending',vy:0,hit:hitCard(p.x,p.y),a0:S.a,gs0:S.gs,ly:p.y,lt:performance.now()}});
cv.addEventListener('pointermove',e=>{const p=local(e);
 if(!gest||e.pointerId!==gest.id){if(!gest&&e.pointerType==='mouse')cv.style.cursor=inStage(p.x,p.y)&&hitCard(p.x,p.y)>=0?'grab':'default';return}
 const dx=p.x-gest.x0,dy=p.y-gest.y0;gest.x=p.x;gest.y=p.y;
 if(gest.mode==='pending'&&Math.hypot(dx,dy)>8){gest.mode=Math.abs(dx)>Math.abs(dy)*1.6&&!S.spread?'side':'scrub';if(gest.mode==='scrub'){S.drag=true;cv.style.cursor='grabbing'}}
 if(gest.mode==='scrub'){needDraw=true;const now=performance.now(),dtm=Math.max(1,now-gest.lt);gest.vy=.6*gest.vy+.4*((p.y-gest.ly)/dtm);gest.ly=p.y;gest.lt=now;
  if(S.spread)S.gs=clamp(gest.gs0-dy,0,gridMax());
  else{S.a=clamp(gest.a0+dy/PPC,0,maxIdx());S.at=S.a}}});
function endG(e){if(!gest||e.pointerId!==gest.id)return;const g0=gest;gest=null;try{cv.releasePointerCapture(e.pointerId)}catch{/* already released */}cv.style.cursor='default';
 if(e.type==='pointercancel'){S.drag=false;S.at=Math.round(S.a);return}
 if(g0.mode==='pending'){S.drag=false;tapCard(g0.hit)}
 else if(g0.mode==='scrub'){S.drag=false;if(S.spread){S.fling=-g0.vy*14;return}
  const v=g0.vy*16/PPC*6;S.at=clamp(Math.round(S.a+clamp(v,-4,4)),0,maxIdx())}
 else if(g0.mode==='side'){const dx=g0.x-g0.x0;if(Math.abs(dx)>50)hooks.onDrawer?.(dx<0?1:-1)}
 needDraw=true}
cv.addEventListener('pointerup',endG);cv.addEventListener('pointercancel',endG);
cv.addEventListener('wheel',e=>{const p=local(e);if(!inStage(p.x,p.y))return;e.preventDefault();
 if(S.spread){S.gs=clamp(S.gs+e.deltaY,0,gridMax());needDraw=true;return}
 go(Math.round(S.at)+(Math.abs(e.deltaY)>20?Math.sign(e.deltaY):0))},{passive:false});
cv.addEventListener('keydown',e=>{S.kb=true;needDraw=true;const k=e.key;
 if(k==='ArrowUp'||k==='PageUp'){e.preventDefault();go(Math.round(S.at)+1)}else if(k==='ArrowDown'||k==='PageDown'){e.preventDefault();go(Math.round(S.at)-1)}
 else if(k==='Home')go(0);else if(k==='End')go(maxIdx());
 else if(k==='ArrowLeft'){e.preventDefault();hooks.onDrawer?.(-1)}else if(k==='ArrowRight'){e.preventDefault();hooks.onDrawer?.(1)}
 else if(k==='Enter'&&cur()){e.preventDefault();hooks.onOpen?.(Math.round(S.at))}else if(k==='Escape')setSpread(false)});
cv.addEventListener('blur',()=>{if(S.kb){S.kb=false;needDraw=true}});
/* ---------- the page's side ---------- */
makeAssets();makeBrush();
return{
 /** New state: cards (see cardOf in notesModel.js), place, drawer (its name), focus (a card id to bring forward), empty{Title,Text}, light, slide. */
 set(p){
  if('cards' in p){const keep=p.focus||cur()?.id;S.cards=p.cards;const i=S.cards.findIndex(c=>c.id===keep);
   if(i>=0){S.at=i;if(p.focus||Math.abs(S.a-i)>2)S.a=Math.min(S.a,i)}else{S.at=clamp(Math.round(S.at),0,maxIdx())}
   S.a=clamp(S.a,0,maxIdx());if(S.cards.length===0)S.spread=false}
  if('place' in p)S.place=p.place;
  if('drawer' in p)S.drawer=p.drawer;
  if('emptyTitle' in p)S.emptyTitle=p.emptyTitle;
  if('emptyText' in p)S.emptyText=p.emptyText;
  if('light' in p)S.light=p.light;
  if('slide' in p)S.slide=p.slide;
  needDraw=true;if(!running)draw()},
 layout({width,height,ratio,stage}){W=width;H=height;D=Math.min(ratio||1,2);cv.width=Math.round(W*D);cv.height=Math.round(H*D);Object.assign(ST,stage);ST.w=Math.max(80,ST.w);ST.h=Math.max(200,ST.h);geo();lastView='';needDraw=true;if(!running)draw()},
 start(){if(running)return;running=true;last=0;S.t=nowMin();raf=requestAnimationFrame(frame)},
 stop(){running=false;cancelAnimationFrame(raf)},
 step:d=>go(Math.round(S.at)+d),
 goTo:go,
 setSpread,
 geometry:()=>({...GEO,stage:{...ST}}),
 state:S,
};
}
