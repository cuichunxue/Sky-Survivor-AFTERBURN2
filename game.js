import * as THREE from './vendor/three.module.js';
import {clamp,lerp,damp,smooth,segmentDistance,islandHeight} from './flight.js';
import {SoundEngine} from './audio.js';
import {createWorld,applyAtmos,atmos} from './world.js';
import {createPost} from './post.js';
import {createPlayer,createMissile,createEnemy,createBoss,createCockpit,hdr,mesh} from './jets.js';
import {Particles,Shockwaves,Ribbon} from './fx.js';

const $=id=>document.getElementById(id),V=THREE.Vector3,TAU=Math.PI*2;
const ui=Object.fromEntries([...document.querySelectorAll('[id]')].map(e=>[e.id,e]));
const coarse=matchMedia('(pointer:coarse)').matches;
let seed=704;const random=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296,spread=n=>(random()-.5)*2*n;

// ---------- renderer ----------
let renderer;
try{renderer=new THREE.WebGLRenderer({canvas:ui.world,antialias:false,powerPreference:'high-performance',alpha:false,stencil:false});}
catch(e){ui.error.hidden=false;ui.errorText.textContent='3D表示に対応したSafariまたはChromeで開いてください。';throw e;}
renderer.toneMapping=THREE.NoToneMapping;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(57,1,.3,16000);scene.add(camera);
const world=createWorld(scene,renderer,random),post=createPost(renderer);
const jet=createPlayer(),cockpit=createCockpit();scene.add(jet);camera.add(cockpit);cockpit.visible=false;
const flashLight=new THREE.PointLight(0xffa060,0,400,1.6);scene.add(flashLight);

// Rings: every fourth gate is gold.
const RINGS=9,RING_GAP=870,RING_R=39,rings=[];
const ringMats=[[hdr(.25,1,.9,2.4),[.12,.55,.6]],[hdr(1,.62,.16,3.2),[.8,.42,.08]]].map(([core,c])=>({core,halo:new THREE.MeshBasicMaterial({color:new THREE.Color(...c),transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending})}));
const ringGeo=new THREE.TorusGeometry(RING_R,.55,8,72),haloGeo=new THREE.TorusGeometry(RING_R,2.4,8,72),tabGeo=new THREE.BoxGeometry(1.2,6,1.2);
for(let i=0;i<RINGS;i++){const g=new THREE.Group(),core=[mesh(ringGeo,ringMats[0].core,g)],halo=mesh(haloGeo,ringMats[0].halo,g);for(let j=0;j<4;j++){const m=mesh(tabGeo,ringMats[0].core,g,Math.cos(j*Math.PI/2)*45,Math.sin(j*Math.PI/2)*45,0);m.rotation.z=j*Math.PI/2+Math.PI/2;core.push(m);}g.userData={core,halo};g.visible=false;scene.add(g);rings.push(g);}
let ringSerial=0;
const pathX=z=>Math.sin(-z*.0011)*230;
function placeRing(r,z,low=phase===2){const gold=ringSerial%4===3,m=ringMats[gold?1:0];r.position.set(pathX(z),low?56:315+Math.sin(z*.001)*85,z);r.userData.gold=gold;r.userData.serial=ringSerial++;r.userData.core.forEach(c=>c.material=m.core);r.userData.halo.material=m.halo;r.visible=true;}

// ---------- effects ----------
const fire=new Particles(2600,true),smoke=new Particles(2200,false),waves=new Shockwaves(scene,18);scene.add(smoke.points,fire.points);
const tips=[-1,1].map(()=>new Ribbon(scene,{points:40,life:.75,width:.07,grow:4,color:[1,1,1],alpha:.55}));
const heat=[-1,1].map(()=>new Ribbon(scene,{points:18,life:.22,width:.42,grow:-.7,color:[1.6,.55,.2],alpha:.2,additive:true}));
const trails=Array.from({length:16},()=>({r:new Ribbon(scene,{points:56,life:1.7,width:.55,grow:4.5,color:[1,.98,.95],alpha:.7}),busy:false}));
const sound=new SoundEngine();

// ---------- state ----------
const radar=ui.radar.getContext('2d'),ov=ui.overlay.getContext('2d');
const PHASES=[['第一空域','練習中は被弾しません'],['敵性空域','敵機とミサイル'],['岩門海峡','海面へ降りろ'],['最終空域','空中空母を撃て']],PHASE_AT=[0,15,38,56,1e9],LENGTH=90;
let mode='intro',elapsed=0,worldTime=0,bank=0,pitch=0,energy=100,hp=3,score=0,flareCd=0,rollCd=0,rollT=0,rollDir=1,invulnerable=0,spawnClock=0,phase=-1,boosting=false,boostHeld=false,boostLocked=false,cameraMode=0,shake=0,thrust=0,load=0,previousBank=0;
let combo=0,comboTimer=0,lowAcc=0,launch=0,timeScale=1,slowmo=0,endTimer=0,won=false,orbit=0,lastCount=-1,heartClock=0,fireworks=0,fireworkClock=0,hit=0,threatPan=0,lastBeep=0,lock=0,lockTarget=null,fireCd=0,lockBeep=0,lockHint=0,waveIndex=0,boss=null,bossSeen=false,cine=0,cineTarget=new V(),fade=1,resultAt=0,introShot=-1;
let stats={};const newStats=()=>({rings:0,near:0,evade:0,splash:0,kills:0,needle:0,boss:false,hits:0,maxCombo:0,low:0,steer:0,boost:0,flares:0,drone:false,reason:'',parts:{}});stats=newStats();
let titleTime=.6,introStart=0,remnants=0,subtle=matchMedia('(prefers-reduced-motion: reduce)').matches;
const velocity=new V(0,0,-190),oldPlayer=new V(),crash=new V(),camOffset=new V(),t1=new V(),t2=new V(),target=new V(),follow=new V(),rel=new V(),before=new V(),aim=new V(),dir=new V(),FWD=new V(0,0,1);
const missiles=[],shots=[],flares=[],enemies=[],keys=new Set(),stick={x:0,y:0,id:null};let pad=null;const padPrev={};
const STORE='sky-survivor-afterburn-v3';
const load_=(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:JSON.parse(v);}catch{return d;}},save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{}};
// v3 changed the scoring, so older scores are not comparable; medals and best start fresh.
let best={score:0,rank:'',medals:[],...load_(STORE,{})},soundPref=load_(STORE+'-sound',load_('sky-survivor-afterburn-v2-sound',1))!=0,qualityPref=load_(STORE+'-quality','auto');
const MEDALS=[['boss','空母撃沈',s=>s.boss],['clean','無傷の帰還',(s,w)=>w&&s.hits===0],['ace','エース',s=>s.kills>=4],['needle','針の穴',s=>s.needle>=3],['evade','紙一重',s=>s.evade>=4],['chain','途切れぬ翼',s=>s.maxCombo>=20],['low','海を裂く',s=>s.low>=12]];
const RANKS=[['S',80000],['A',62000],['B',40000],['C',0]];

// ---------- feedback ----------
let sayTimer=0,sayPrio=0;
function say(text,{who='管制 ヘイロー',prio=1,hold=3.4,radio=true}={}){if(sayTimer>0&&prio<sayPrio)return;ui.say.firstElementChild.textContent=who;ui.say.lastElementChild.textContent=text;ui.say.classList.add('on');sayTimer=hold;sayPrio=prio;if(radio)sound.radio();}
const hint=(text,hold=3)=>say(text,{who:'',prio:0,hold,radio:false});
function callout(text,kind=''){const el=document.createElement('div');el.className='callout '+kind;el.textContent=text;ui.callouts.prepend(el);while(ui.callouts.children.length>3)ui.callouts.lastChild.remove();setTimeout(()=>el.remove(),1400);}
let bannerTimer=0;
function banner(title,sub='',kind=''){ui.banner.innerHTML='<b></b><small></small>';ui.banner.firstChild.textContent=title;ui.banner.lastChild.textContent=sub;ui.banner.className='';void ui.banner.offsetWidth;ui.banner.className='show '+kind;clearTimeout(bannerTimer);bannerTimer=setTimeout(()=>ui.banner.className='',2500);}
const multiplier=()=>1+Math.min(3,Math.floor(combo/4));
function award(points,label,kind='',part=label){combo++;stats.maxCombo=Math.max(stats.maxCombo,combo);comboTimer=6;const p=Math.round(points*multiplier());score+=p;stats.parts[part]=(stats.parts[part]||0)+p;callout(`${label} +${p}`,kind);}
const vibrate=p=>{try{navigator.vibrate?.(p);}catch{}};
const slow=t=>{if(!subtle)slowmo=Math.max(slowmo,t);};
const camPan=p=>clamp((p.x-camera.position.x)/220,-.85,.85);

// ---------- sound wiring ----------
function musicLevel(){if(mode==='intro'||mode==='result')return [0,104];return elapsed<15?[0,120]:elapsed<56?[1,130]:elapsed<80?[2,136]:[3,140];}
function syncMusic(){if(!soundPref||!sound.ctx)return;const [l,b]=musicLevel();sound.setLevel(l,b);sound.startMusic(l,b);}
function chooseSound(on,click=true){
 soundPref=on;save(STORE+'-sound',on?1:0);ui.sound.textContent=on?'音 ON':'音 OFF';ui.sound.setAttribute('aria-label',on?'音声をオフにする':'音声をオンにする');ui.audioOn.setAttribute('aria-pressed',String(on));ui.audioOff.setAttribute('aria-pressed',String(!on));
 if(!click)return;if(on){sound.enabled=true;sound.setEnabled(true);syncMusic();sound.click();}else{sound.setEnabled(false);sound.stopMusic(.1);sound.silenceEngine();}
}
// Browsers only allow audio after a gesture, so the title theme starts on the first one.
const unlock=()=>{for(const e of ['pointerdown','keydown'])removeEventListener(e,unlock,true);if(soundPref){sound.enabled=true;if(sound.ensure()){sound.setEnabled(true);syncMusic();}}};
for(const e of ['pointerdown','keydown'])addEventListener(e,unlock,true);

// ---------- lifecycle ----------
function clearEntities(){
 for(const m of missiles)scene.remove(m.mesh);for(const s of shots)scene.remove(s.mesh);for(const e of enemies)scene.remove(e.mesh);chain.length=missiles.length=shots.length=flares.length=enemies.length=0;boss=null;
 for(const t of trails){t.busy=false;t.r.clear();}for(const r of [...tips,...heat])r.clear();fire.clear();smoke.clear();waves.clear();ui.callouts.textContent='';ui.bossBar.hidden=true;ui.warn.textContent='';flashLight.intensity=0;
}
function reset(){
 clearEntities();world.reset();stats=newStats();ringSerial=0;phase=-1;
 elapsed=bank=pitch=score=flareCd=rollCd=rollT=invulnerable=shake=load=previousBank=combo=comboTimer=lowAcc=slowmo=hit=lock=fireCd=heartClock=fireworks=waveIndex=cine=0;
 thrust=1;energy=100;hp=3;spawnClock=17;launch=2.3;timeScale=1;remnants=0;won=bossSeen=false;lastCount=-1;lastBeep=-9;lockTarget=null;boostHeld=boostLocked=false;keys.clear();resetStick();sayTimer=0;ui.say.classList.remove('on');
 jet.position.set(0,320,0);jet.rotation.set(0,0,0);jet.visible=true;velocity.set(0,0,-260);
 for(const id of ['result','pauseScreen','intro'])ui[id].hidden=true;ui.hud.hidden=ui.pause.hidden=false;ui.countdown.className='';document.body.className='playing cine';
 mode='play';rings.forEach((r,i)=>placeRing(r,-900-i*RING_GAP,false));fade=1;
 sound.resume();if(soundPref){sound.enabled=true;sound.ensure();sound.setEnabled(true);syncMusic();sound.boom();}
 waves.spawn(t1.set(0,320,8),0xffd9b0,2,46,.9,.5,FWD);shake=.7;updateView();applyViewOffset();
}
function finish(win){
 if(mode!=='play')return;mode='ending';won=win;sayTimer=0;ui.say.classList.remove('on');endTimer=win?4:3.2;orbit=Math.atan2(camera.position.x-jet.position.x,camera.position.z-jet.position.z);
 boostHeld=false;keys.clear();resetStick();ui.warn.textContent='';ui.bossBar.hidden=true;ui.countdown.className='';document.body.classList.add('cine');lockTarget=null;rollT=0;
 if(win){rings.forEach(r=>r.visible=false);score+=1000;stats.parts['生還']=1000;banner('MISSION COMPLETE','','win');say('全機、帰投を許可する。見事だった、ケストレル。',{prio:9,hold:4});sound.stopMusic(.3);sound.victory();fireworks=10;fireworkClock=.3;
  for(const m of missiles){explode(m.mesh.position,.8);scene.remove(m.mesh);}missiles.length=0;for(const e of enemies)e.leaving=true;slow(.9);}
 else{crash.copy(jet.position);jet.visible=false;explode(jet.position,2.2,true);for(let i=0;i<5;i++)debris(jet.position,velocity);banner('撃墜',stats.reason,'danger');sound.stopMusic(.6);sound.defeat();slow(1.3);vibrate([80,40,160]);}
 cockpit.visible=false;
}
let countUp=null;
function showResult(){
 mode='result';sound.silenceEngine();ui.hud.hidden=ui.pause.hidden=true;ui.result.hidden=false;document.body.className='';resultAt=performance.now();ui.result.scrollTop=0;
 const rank=won?RANKS.find(r=>score>=r[1])[0]:elapsed>=60?'C':'D',record=score>best.score,gained=MEDALS.filter(m=>m[2](stats,won)).map(m=>m[0]),fresh=gained.filter(m=>!best.medals.includes(m));
 best.score=Math.max(best.score,score);if(!best.rank||'DCBAS'.indexOf(rank)>'DCBAS'.indexOf(best.rank))best.rank=rank;best.medals=[...new Set([...best.medals,...gained])];save(STORE,best);
 ui.resultTag.textContent=won?'MISSION COMPLETE':`${elapsed.toFixed(1)}秒で撃墜`;ui.resultTitle.textContent=won?(stats.boss?'空母、沈む。':'空を、生き抜いた。'):'その旋回が、次につながる。';
 ui.rank.textContent=rank;ui.rank.dataset.rank=rank;ui.rank.className='';void ui.rank.offsetWidth;ui.rank.className='stamp';ui.newRecord.hidden=!record;ui.resultScore.textContent='0';countUp={t:0,to:score};
 const rows=[['撃墜',`${stats.kills+(stats.boss?1:0)}`],['リング',`${stats.rings}`],['回避（ロール・ニアミス・フレア）',`${stats.evade} · ${stats.near} · ${stats.splash}`],['最大コンボ',`${stats.maxCombo}`]];
 ui.breakdown.replaceChildren(...rows.map(([a,b])=>{const li=document.createElement('li'),s=document.createElement('span'),x=document.createElement('b');s.textContent=a;x.textContent=b;li.append(s,x);return li;}));
 ui.medals.replaceChildren(...MEDALS.map(([id,name])=>{const li=document.createElement('li');li.textContent=name;li.className=fresh.includes(id)?'new':best.medals.includes(id)?'have':'';return li;}));
 const up=RANKS[RANKS.findIndex(r=>r[0]===rank)-1];
 ui.nextGoal.textContent=!won?(stats.reason.includes('海面')||stats.reason.includes('地形')?'次は高度に余裕を。低空は「低空ボーナス」が出る範囲で十分です。':stats.flares?'ミサイルが迫ったら、引きつけてロール。一瞬だけ無敵になります。':'警告が出たらフレア。追尾をまとめて外せます。'):!stats.boss?'次は空母の炉心を照準に捉え続けて、撃沈を狙おう。':up?`ランク ${up[0]} まであと ${(up[1]-score).toLocaleString()} 点。コンボを切らさずに。`:'最高ランク達成。残りの勲章を集めよう。';
 if(soundPref){syncMusic();if(record)setTimeout(()=>sound.newRecord(),900);else if(fresh.length)setTimeout(()=>sound.medal(),900);}updateBest();
}
function toTitle(){mode='intro';document.body.className='';clearEntities();rings.forEach(r=>r.visible=false);world.placeArches([]);ui.result.hidden=true;ui.intro.hidden=false;jet.visible=true;jet.position.set(0,150,0);velocity.set(0,0,-170);bank=pitch=0;fade=1;introShot=-1;introStart=worldTime;applyViewOffset();syncMusic();}
function togglePause(){
 if(mode==='play'){mode='pause';ui.pauseScreen.hidden=false;boostHeld=boosting=false;keys.clear();resetStick();sound.silenceEngine();sound.pause();ui.resume.focus({preventScroll:true});}
 else if(mode==='pause'){mode='play';ui.pauseScreen.hidden=true;sound.resume();document.activeElement?.blur();}
}
function updateView(){const c=cameraMode===1&&mode==='play'&&launch<=0&&cine<=0;cockpit.visible=c;if(mode==='play')jet.visible=!c;ui.camera.querySelector('span').textContent=cameraMode?'操縦席':'追尾';}
function toggleView(){cameraMode=1-cameraMode;updateView();}
function updateBest(){ui.introBest.hidden=!best.score;ui.introBest.innerHTML=`自己ベスト <b>${Number(best.score).toLocaleString()}</b> · ランク <b>${best.rank}</b> · 勲章 ${best.medals.length}/${MEDALS.length}`;}

// ---------- combat ----------
function burst(p,n,speed,life,size,color,k=1,drag=2.4,gravity=0,vz=0){for(let i=0;i<n;i++){const a=random()*TAU,u=random()*2-1,q=Math.sqrt(1-u*u),s=speed*(.35+random()*.65);fire.spawn(p.x,p.y,p.z,q*Math.cos(a)*s,u*s,q*Math.sin(a)*s+vz,life*(.6+random()*.6),size*(.6+random()*.8),k>0?1.4:0,color[0],color[1],color[2],1,drag,gravity);}}
// `drift` carries the blast along with something that was moving, so it does not snap backwards.
function explode(p,scale=1,big=false,quiet=false,drift=0){
 const heatK=1/Math.max(1,scale*scale*.75);
 const x=p.x,y=p.y,z=p.z;for(let i=0;i<3;i++)fire.spawn(x,y,z,0,0,drift,.14,20*scale,.9,1.6,.85,.3,1);
 burst(p,Math.round(34*scale),62*Math.sqrt(scale),.95,7*scale,[.62*heatK,.2*heatK,.045*heatK],1,2.6,0,drift);burst(p,Math.round(24*scale),150,1.1,.9,[4,2.4,1.1],0,.9,45,drift);
 for(let i=0;i<16*scale;i++)smoke.spawn(x+spread(6)*scale,y+spread(6)*scale,z+spread(6)*scale,spread(16),4+random()*12,spread(16)+drift*.9,1.9+random()*1.6,(8+random()*7)*scale,2.4,.16,.15,.15,.7,.7,-2);
 if(!quiet)waves.spawn(p,0xffc890,2,(big?120:58)*scale,.5,.3,'camera',.07);const d=p.distanceTo(camera.position);if(d<700){flashLight.position.copy(p);flashLight.intensity=60000*scale;}
 if(!quiet){sound.explosion(clamp(380/(d+60),.08,1.1),camPan(p),big);if(d<260||big)shake=Math.max(shake,big?1.3:.5);}
}
// The carrier breaks up as a run of blasts along its span, drifting on with its momentum.
const chain=[];
function updateChain(dt){for(let i=chain.length-1;i>=0;i--){const c=chain[i];c.t-=dt;c.p.z+=velocity.z*.85*dt;c.p.y-=14*dt;if(c.t<=0){explode(c.p,c.s,c.big,!c.big&&i%3>0,velocity.z*.8);debris(c.p,velocity);chain.splice(i,1);}}}
const bits=[],bitGeo=new THREE.TetrahedronGeometry(.9);
function debris(p,v){if(bits.length>24)scene.remove(bits.shift().m);const m=mesh(bitGeo,jet.children[0].material,scene,p.x,p.y,p.z);m.scale.set(.4+random()*1.6,.2+random()*.5,.5+random()*2);bits.push({m,v:new V(spread(45),random()*45,v.z*.55+spread(45)),r:new V(spread(9),spread(9),spread(9)),life:2.4});}
function waterSplash(p){for(let i=0;i<34;i++)smoke.spawn(p.x+spread(5),1,p.z+spread(5),spread(14),26+random()*46,spread(14),1.3+random()*.7,4+random()*4,2,1,1,1,.8,.6,38);waves.spawn(t1.set(p.x,2.5,p.z),0xcfefff,3,46,.9,.35,new V(0,1,0));sound.splash(camPan(p));}
const takeTrail=()=>{const t=trails.find(t=>!t.busy&&t.r.pts.length===0)||null;if(t)t.busy=true;return t;};
function addMissile(m){m.trail=m.front?null:takeTrail();Object.assign(m,{age:0,min:1e9,diverted:false,done:false,decoy:null});scene.add(m.mesh);missiles.push(m);}
function spawnTail(){
 const m=createMissile(),behind=random()>.2;m.position.copy(jet.position).add(t1.set(spread(190),spread(80)+20,behind?520+random()*230:-900));m.position.y=Math.max(50,m.position.y);
 addMissile({mesh:m,v:jet.position.clone().sub(m.position).normalize().multiplyScalar(292),life:11,turn:.5+phase*.06});sound.missileLaunch(camPan(m.position),.8);
}
// Enemy shots close at a readable speed in the player's frame, so they can be seen, judged and dodged.
function spawnFront(from,ox=0,oy=0,speed=120){const m=createMissile();m.position.copy(from);addMissile({mesh:m,v:new V(ox,oy,velocity.z+speed),front:true,closing:speed,life:7,turn:46+phase*4});for(let i=0;i<6;i++)fire.spawn(from.x,from.y,from.z,spread(16),spread(16),velocity.z+40,.3,5,1,3,1.4,.6,1,2);sound.missileLaunch(camPan(from),1);}
function dropFlares(){
 if(mode!=='play'||flareCd>0)return;flareCd=7;stats.flares++;
 for(let i=0;i<12;i++){const s=i%2?1:-1,k=Math.floor(i/2);flares.push({p:jet.position.clone().add(t1.set(s*1.4,-.6,5)),v:new V(s*(26+k*15),14-k*9+random()*6,velocity.z*.9+random()*8),life:2+random()*.6});}
 let n=0;for(const m of missiles){if(m.diverted||m.mesh.position.distanceTo(jet.position)>900)continue;m.diverted=true;m.decoy=flares[flares.length-1-Math.floor(random()*12)];m.life=Math.min(m.life,1.3+random()*.5);n++;}
 if(!n)hint('ミサイルが来てから使うと、追尾をまとめて外せます');sound.flare();
}
function doRoll(d=0){
 if(mode!=='play'||rollCd>0||launch>0)return;
 if(!d){let near=null,b=1e9;for(const m of missiles){const q=m.mesh.position.distanceTo(jet.position);if(!m.diverted&&q<b){b=q;near=m;}}d=Math.abs(stick.x)>.2?Math.sign(stick.x):near?(near.mesh.position.x>jet.position.x?-1:1):bank<0?1:-1;}
 rollDir=d;rollT=.58;rollCd=1.9;sound.roll(d);for(let i=0;i<14;i++)smoke.spawn(jet.position.x+spread(6),jet.position.y+spread(1),jet.position.z+2,spread(12),spread(12),velocity.z*.75,.5,1.6,3,1,1,1,.5,1);
}
function damage(reason){
 if(invulnerable>0||mode!=='play')return;invulnerable=2.2;hit=1;shake=1.3;burst(jet.position,24,90,.6,1.4,[3,1.8,.8],0,1,30,velocity.z);waves.spawn(jet.position,0xff7a4a,2,26,.4,.6);sound.hit();vibrate(120);
 if(elapsed<PHASE_AT[1]){hint('練習中なので被弾しません。落ち着いて立て直そう。');return;}
 stats.reason=reason;stats.hits++;hp--;if(combo>=4)callout('COMBO BREAK','bad');combo=comboTimer=0;for(let i=0;i<2;i++)debris(jet.position,velocity);
 if(hp<=0)finish(false);else say(hp===1?'機体が限界だ！ もう一発も食らうな！':'被弾！ 飛べるか、ケストレル！',{prio:4});
}
const WAVES=[[8.5,'drone'],[18,'pair'],[27,'pair'],[33.5,'single'],[44,'single'],[57,'boss']];
function spawnEnemy(kind,slot=0){
 if(kind==='boss'){const g=createBoss();g.scale.multiplyScalar(1.9);scene.add(g);boss={mesh:g,kind,hp:12,max:12,t:0,relZ:260,x:0,y:90,fire:3.6,phase:0,slot:0,radius:.34,from:jet.position.x};enemies.push(boss);g.position.set(jet.position.x,jet.position.y+85,jet.position.z+260);sound.alarm();sound.flyby(0);return;}
 const g=createEnemy();g.scale.multiplyScalar(1.35);scene.add(g);const e={mesh:g,kind,hp:kind==='drone'?1:2,max:2,t:0,relZ:170,x:slot?slot*26:0,y:30,fire:kind==='drone'?1e9:3.2+random()*1.5+Math.abs(slot),phase:random()*6,slot,radius:.29,from:jet.position.x};
 g.position.set(jet.position.x+e.x,jet.position.y+e.y,jet.position.z+170);enemies.push(e);if(!slot||slot<0)sound.flyby(slot*.5);
}
function killEnemy(e){
 const p=e.mesh.position;scene.remove(e.mesh);enemies.splice(enemies.indexOf(e),1);if(lockTarget===e){lockTarget=null;lock=0;}
 if(e===boss){
  boss=null;stats.boss=true;ui.bossBar.hidden=true;score+=10000;stats.parts['空母']=(stats.parts['空母']||0)+10000;callout('空母撃沈 +10000','kill');combo++;comboTimer=6;remnants=2.6;slow(1.5);if(!subtle)cine=2.2;cineTarget.copy(p);explode(p,1.6,true,false,velocity.z*.85);for(let i=0;i<9;i++)chain.push({t:.09+i*.11,p:p.clone().add(new V(spread(80),spread(12)-i*2,spread(20))),s:i===8?2.6:.9+random()*.8,big:i===8});for(let i=0;i<8;i++)debris(p,velocity);
  for(const m of missiles)if(!m.diverted){m.diverted=true;m.life=.3+random()*.6;}say('ヴァルチャー、轟沈！ 信じられん、やったぞ！',{prio:8,hold:4});banner('VULTURE DOWN','','win');vibrate([60,40,60,40,220]);
 }else{explode(p,1.5,false,false,velocity.z*.85);for(let i=0;i<4;i++)debris(p,velocity);if(e.kind==='drone'){stats.drone=true;award(300,'標的命中','kill','撃墜');say('命中。照準に重ね続ければ、あとは機体が撃つ。',{prio:2});}else{stats.kills++;if(!best.learned){best.learned=true;save(STORE,best);}award(800,'撃墜','kill');slow(.22);if(stats.kills===1)say('一機撃墜！ その調子だ。',{prio:2});}}
}
function updateEnemies(dt){
 for(let i=enemies.length-1;i>=0;i--){
  const e=enemies[i],p=e.mesh.position,isBoss=e===boss,ox=p.x;e.t+=dt;const dist=isBoss?235:e.kind==='drone'?185:195+Math.abs(e.slot)*20,enter=isBoss?3.4:2.3,k=smooth(0,enter,e.t),life=isBoss?1e9:e.kind==='drone'?12:15;
  if(e.t>life)e.leaving=true;if(e.leaving)e.relZ-=(80+(e.gone=(e.gone||0)+dt)*160)*dt;else e.relZ=lerp(isBoss?260:170,-dist,k);
  const w=isBoss?.42:e.kind==='drone'?.55:.85,amp=isBoss?85:e.kind==='drone'?60:120,low=phase===2;
  // Enemies weave around the gate line, so chasing them and threading rings are compatible.
  const cx=lerp(e.from,pathX(p.z)*(low?1:.55)+Math.sin(e.t*w+e.phase)*(low?22:amp)+e.slot*46,k),cy=low?66+Math.sin(e.t*.9)*12:(isBoss?300:310)+Math.sin(e.t*w*1.3+e.phase)*(isBoss?32:58);
  p.x=damp(p.x,cx,isBoss?1.6:2.4,dt);p.y=damp(p.y,(k<1?lerp(jet.position.y+(isBoss?70:26),cy,k*k):cy)+(e.leaving?e.gone*e.gone*60:0),2.2,dt);p.z=jet.position.z+e.relZ;
  const vx=dt>0?(p.x-ox)/dt:0;e.bank=damp(e.bank||0,clamp(-vx*(isBoss?.004:.011),-1.1,1.1),4,dt);e.mesh.rotation.set(e.leaving?.35:0,-vx*.0016,e.bank,'YXZ');for(const q of e.mesh.userData.plumes)q.set(e.leaving||k<1?.9:.45);
  if(isBoss){const live=Math.ceil(e.hp/4);e.mesh.userData.cores.forEach((c,j)=>{const on=j<live,q=on?(j===live-1?7+Math.sin(worldTime*9)*3:3):.02;c.material.color.setRGB(q,q*.17,q*.05);});if(e.hp<=4&&random()<dt*26){const s=random()<.5?-1:1;smoke.spawn(p.x+s*(14+random()*26),p.y+1,p.z+14,spread(6),6,velocity.z*.55,1.6,7,2.6,.12,.11,.11,.7,.4);fire.spawn(p.x+s*(14+random()*26),p.y+1,p.z+14,0,3,velocity.z*.9,.4,6,1,2.4,1,.35,1);}}
  else if(e.hp<e.max&&random()<dt*40)smoke.spawn(p.x,p.y,p.z+7,spread(3),2,velocity.z*.5,1.3,3.2,3,.14,.13,.13,.7,.3);
  e.fire-=dt;if(e.fire<=0&&!e.leaving&&mode==='play'&&elapsed<LENGTH-3){
   if(isBoss){const n=e.hp<=4?4:3;e.salvo=(e.salvo||0)+1;const j=e.salvo%n;spawnFront(t2.set(p.x+(j-(n-1)/2)*24,p.y-3,p.z+16),(j-(n-1)/2)*26,-6,e.hp<=4?118:104);e.fire=j===0?3.4:.38;}
   else{spawnFront(t2.set(p.x,p.y-2,p.z+8),0,0,94);e.fire=4.6+random()*1.6;}}
  if(e.relZ<-1300||e.gone>4){scene.remove(e.mesh);enemies.splice(i,1);if(lockTarget===e)lockTarget=null;if(isBoss){boss=null;ui.bossBar.hidden=true;}}
 }
}
const aimPoint=(e,out)=>{out.copy(e.mesh.position);if(e===boss){const c=e.mesh.userData.cores[Math.max(0,Math.ceil(e.hp/4)-1)];c.getWorldPosition(out);}return out;};
function updateLock(dt){
 fireCd=Math.max(0,fireCd-dt);let bestE=null,b=1e9;
 for(const e of enemies){if(e.leaving||e.relZ>-90)continue;aimPoint(e,t1);const a=Math.hypot(t1.x-jet.position.x,t1.y-jet.position.y)/-(t1.z-jet.position.z),q=a-(e===lockTarget?.06:0);if(a<e.radius&&q<b){b=q;bestE=e;}}
 if(bestE!==lockTarget){lockTarget=bestE;if(lock<1||!bestE)lock=0;lock=Math.min(lock,.25);}
 if(lockTarget){const was=lock;lock=Math.min(1,lock+dt/(lockTarget===boss?.95:.8));lockBeep-=dt;if(lock<1&&lockBeep<=0){sound.lockTick(lock);lockBeep=.11;}if(lock===1&&was<1)sound.locked();
  if(lock===1&&fireCd<=0){fireCd=1.15;lock=.35;const m=createMissile(),side=(shots.side=-(shots.side||1));m.position.copy(jet.position).add(t1.set(side*3.6,-.6,0).applyQuaternion(jet.quaternion));scene.add(m);shots.push({mesh:m,target:lockTarget,v:new V(velocity.x+side*26,velocity.y-14,velocity.z-60),t:0,trail:takeTrail()});sound.fire();shake=Math.max(shake,.25);}}
 else lock=Math.max(0,lock-dt*2);
}
function updateShots(dt){
 for(let i=shots.length-1;i>=0;i--){
  const s=shots[i],p=s.mesh.position;s.t+=dt;const live=enemies.includes(s.target);if(live)aimPoint(s.target,aim);else aim.copy(p).add(t1.set(0,0,-100));dir.copy(aim).sub(p);const d=dir.length(),sp=velocity.z-60-Math.min(1,s.t*2.2)*330;dir.normalize();
  t1.set(dir.x*-sp*.9,dir.y*-sp*.9,sp);const k=1-Math.exp(-dt*(3+s.t*16));s.v.lerp(t1,k);p.addScaledVector(s.v,dt);s.mesh.lookAt(t2.copy(p).sub(s.v));
  fire.spawn(p.x,p.y,p.z+2,0,0,s.v.z*.7,.12,2.6,-.4,3,1.6,.7,1);s.trail?.r.push(p.x,p.y,p.z+2);
  const over=live&&(d<14||p.z<aim.z);
  if(over){const e=s.target;e.hp--;if(e===boss){ui.bossHp.style.transform=`scaleX(${Math.max(0,e.hp)/e.max})`;explode(p,1.1,false,false,velocity.z*.9);shake=Math.max(shake,.55);if(e.hp>0){award(150,'命中','kill','空母');if(e.hp===8)say('炉心をひとつ潰した！ あと二つ！',{prio:3});if(e.hp===4)say('最後の炉心だ、叩き込め！',{prio:3});}}else if(e.hp>0){explode(p,.6,false,false,velocity.z*.9);award(150,'命中','','撃墜');}if(e.hp<=0)killEnemy(e);}
  if(over||s.t>3){if(!over)explode(p,.4,false,true);if(s.trail)s.trail.busy=false;scene.remove(s.mesh);shots.splice(i,1);}
 }
}
function updateMissiles(dt){
 let closest=1e9;
 for(let i=missiles.length-1;i>=0;i--){
  const m=missiles[i],p=m.mesh.position;m.life-=dt;m.age+=dt;before.copy(p).sub(oldPlayer);
  if(m.diverted&&m.decoy){aim.copy(m.decoy.p).sub(p).normalize();const s=m.front?Math.max(120,Math.abs(velocity.z)):300;m.v.lerp(t1.copy(aim).multiplyScalar(s),1-Math.exp(-dt*4));}
  else if(!m.diverted&&m.front){const tx=clamp((jet.position.x-p.x)*1.5,-m.turn,m.turn),ty=clamp((jet.position.y-p.y)*1.5,-m.turn,m.turn);m.v.x=damp(m.v.x,tx,2.6,dt);m.v.y=damp(m.v.y,ty,2.6,dt);m.v.z=velocity.z+m.closing;}
  else if(!m.diverted){aim.copy(jet.position).addScaledVector(velocity,.12).sub(p).normalize();dir.copy(m.v).normalize();dir.lerp(aim,Math.min(1,m.turn*dt/Math.max(dir.angleTo(aim),.001))).normalize();m.v.copy(dir).multiplyScalar(elapsed<40?292:306);}
  p.addScaledVector(m.v,dt);t1.copy(m.v);if(m.front&&!m.decoy)t1.z=m.closing;m.mesh.lookAt(t2.copy(p).sub(t1));t1.normalize();const bx=p.x-t1.x*2,by=p.y-t1.y*2,bz=p.z-t1.z*2;
  fire.spawn(bx,by,bz,0,0,m.front?velocity.z+m.closing*.6:m.v.z*.6,.13,3.4,-.4,3.2,1.3,.45,1);if(m.trail)m.trail.r.push(bx,by,bz);else if(random()<dt*46)smoke.spawn(bx,by,bz,spread(2),spread(2),velocity.z,1.1,1.5,3.2,.9,.86,.82,.5);
  rel.copy(p).sub(jet.position);const d=rel.length();let dead=false;
  if(!m.diverted&&!m.done){
   m.min=Math.min(m.min,d);closest=Math.min(closest,d);
   if(rollT>.08&&d<(m.front?95:120)){m.diverted=true;m.life=.7;stats.evade++;award(300,'紙一重','gold','回避');slow(.42);sound.evade();}
   else if(segmentDistance(before,rel)<(m.front?6.5:7.5)){explode(p,1,false,false,velocity.z*.8);damage('ミサイル被弾');dead=true;}
   else if((m.front?rel.z>14:d>m.min+14)&&m.min<42){m.done=m.front;if(!m.scored){m.scored=true;stats.near++;award(150,'ニアミス','','回避');sound.closeCall(clamp(rel.x/40,-.9,.9));slow(.18);}}
   if(m.front&&rel.z>14){m.done=true;m.life=Math.min(m.life,.8);}
  }
  if(!dead&&p.y<2){if(m.decoy&&mode==='play'){stats.splash++;award(80,'誘爆','','回避');}waterSplash(p);dead=true;}
  if(!dead&&m.life<=0){if(m.decoy&&mode==='play'){stats.splash++;award(80,'誘爆','','回避');}explode(p,m.decoy?.85:.5,false,d>900||m.done);dead=true;}
  if(dead||d>2300){if(m.trail)m.trail.busy=false;scene.remove(m.mesh);const at=missiles.indexOf(m);if(at>=0)missiles.splice(at,1);}
 }
 return closest;
}
function updateFlares(dt){for(let i=flares.length-1;i>=0;i--){const f=flares[i];f.life-=dt;f.v.y-=24*dt;f.v.multiplyScalar(Math.exp(-dt*.28));f.p.addScaledVector(f.v,dt);fire.spawn(f.p.x,f.p.y,f.p.z,0,0,f.v.z*.95,.06,2,-.3,2.6,1.6,.65,1);if(random()<.4)fire.spawn(f.p.x,f.p.y,f.p.z,spread(12),spread(12),f.v.z*.8,.4,.8,0,3,1.8,.7,1,1,10);if(random()<.55)smoke.spawn(f.p.x,f.p.y,f.p.z,spread(1.5),2,f.v.z*.55,1.3,1.2,3,.95,.92,.9,.4,.4);if(f.life<=0)flares.splice(i,1);}}

// ---------- simulation ----------
function readPad(){pad=null;for(const p of navigator.getGamepads?.()||[])if(p?.connected){pad=p;break;}if(!pad)return;const on=i=>!!pad.buttons[i]?.pressed,edge=i=>on(i)&&!padPrev[i];
 if(edge(0)){if(mode==='play')dropFlares();else if(mode==='intro'||mode==='result'&&performance.now()-resultAt>900)reset();}if(edge(2))doRoll();if(edge(4))doRoll(-1);if(edge(9))togglePause();if(edge(3))toggleView();for(const i of [0,2,3,4,9])padPrev[i]=on(i);}
function setPhase(){
 const p=PHASE_AT.findLastIndex(t=>elapsed>=t);if(elapsed>=80&&sound.level!==3){sound.setLevel(3,140);sound.riser(9.5);}
 if(p===phase)return;phase=p;const [name,sub]=PHASES[p];ui.phase.textContent=name;
 if(p===0)return;banner(name,sub,p===3?'danger':'');sound.stinger(p===1?1:2);syncMusic();
 if(p===1)say('敵の迎撃圏に入った。ここからは実弾だ。',{prio:3});
 if(p===2){const base=jet.position.z-1250;ringSerial=0;rings.forEach((r,i)=>placeRing(r,base-i*620,true));world.placeArches(rings.slice(0,6).map(r=>r.position));say('海面まで降りろ！ 岩門を抜ければ追っ手を振り切れる。',{prio:3,hold:4.2});}
 if(p===3)rings.forEach((r,i)=>placeRing(r,jet.position.z-1100-i*RING_GAP,false));
}
function coach(inX,inY,dt){
 if(Math.hypot(inX,inY)>.25)stats.steer+=dt;if(boosting&&launch<=0)stats.boost+=dt;const s=elapsed<2.3?-1:elapsed<5?0:elapsed<8.5?1:elapsed<15?2:3;
 ui.stick.classList.toggle('guided',s===0&&stats.steer<.35);ui.boost.classList.toggle('guided',s===1&&stats.boost<.4);if(s===coach.last)return;coach.last=s;
 if(s===0)say(coarse?'左のスティックで旋回と上昇。青いリングをくぐれ。':'WASDか矢印キーで旋回と上昇。青いリングをくぐれ。',{prio:2,hold:2.8});
 if(s===1)say(coarse?'右の「加速」を長押し。海面すれすれなら低空ボーナスだ。':'Shiftで加速。海面すれすれなら低空ボーナスだ。',{prio:2,hold:3.2});
 if(s===2)say('標的機を出した。丸い照準に重ね続けろ。ミサイルは自動で出る。',{prio:2,hold:4.5});
}
function simulate(dt){
 elapsed=Math.min(LENGTH,elapsed+dt);oldPlayer.copy(jet.position);setPhase();
 let inX=stick.x+(keys.has('ArrowRight')||keys.has('KeyD'))-(keys.has('ArrowLeft')||keys.has('KeyA')),inY=-stick.y+(keys.has('ArrowUp')||keys.has('KeyW'))-(keys.has('ArrowDown')||keys.has('KeyS')),padBoost=false;
 if(pad){const ax=pad.axes[0]||0,ay=pad.axes[1]||0;if(Math.abs(ax)>.15)inX+=ax;if(Math.abs(ay)>.15)inY-=ay;padBoost=(pad.buttons[7]?.value||0)>.3||!!pad.buttons[5]?.pressed||!!pad.buttons[1]?.pressed;}
 inX=clamp(inX,-1,1);inY=clamp(inY,-1,1);launch=Math.max(0,launch-dt);if(launch<=0&&document.body.classList.contains('cine')&&cine<=0)document.body.classList.remove('cine');
 bank=damp(bank,-inX*1.02,4.6,dt);pitch=damp(pitch,inY*.4,4,dt);
 const want=boostHeld||padBoost||keys.has('ShiftLeft')||keys.has('ShiftRight');if(!want)boostLocked=false;if(energy<=1&&want)boostLocked=true;const was=boosting;boosting=launch>.4||(want&&!boostLocked&&energy>1);
 if(boosting&&!was&&elapsed>1){waves.spawn(t1.copy(jet.position).add(t2.set(0,0,6)),0xdff2ff,2,18,.4,.16,FWD,.07);sound.boom();shake=Math.max(shake,.45);}
 if(launch<=0)energy=clamp(energy+(boosting?-26:17)*dt,0,100);
 rollCd=Math.max(0,rollCd-dt);rollT=Math.max(0,rollT-dt);const rx=rollT>0?rollDir*205:0;
 velocity.x=damp(velocity.x,inX*138+rx,rollT>0?9:2.9,dt);velocity.y=damp(velocity.y,inY*108,3.1,dt);velocity.z=damp(velocity.z,boosting?-345:-195,2.2,dt);
 jet.position.addScaledVector(velocity,dt);jet.position.x=clamp(jet.position.x,-2900,2900);jet.position.y=clamp(jet.position.y,12,1200);
 const rk=rollT>0?1-rollT/.58:0;jet.rotation.set(pitch+velocity.y*.0006,-velocity.x*.0022,bank-rollDir*TAU*rk*rk*(3-2*rk)*(rollT>0),'YXZ');
 if(jet.position.y<15){waterSplash(jet.position);damage('海面接触');jet.position.y=34;velocity.y=60;}
 for(const s of world.islands){const h=islandHeight(jet.position.x,jet.position.z,s);if(h+6>jet.position.y){damage('地形接触');jet.position.y=h+26;velocity.y=60;}}
 if(mode!=='play')return;
 for(const a of world.arches){const q=a.mesh.position;if(!a.mesh.visible||a.passed||jet.position.z>q.z)continue;a.passed=true;const d=Math.hypot(jet.position.x-q.x,jet.position.y-q.y);if(d>world.ARCH_R-world.ARCH_T*.8&&d<world.ARCH_R+world.ARCH_T)damage('岩に接触');else if(d<world.ARCH_R){stats.needle++;award(400,'岩門突破','gold');for(const m of missiles)if(!m.front&&!m.diverted){m.diverted=true;m.life=.5+random()*.5;}sound.closeCall(0);shake=Math.max(shake,.35);}}
 if(mode!=='play')return;
 const low=jet.position.y<52&&invulnerable<=0;if(low){stats.low+=dt;lowAcc+=60*dt*multiplier();const a=Math.floor(lowAcc);score+=a;lowAcc-=a;stats.parts['低空']=(stats.parts['低空']||0)+a;if(combo)comboTimer=Math.max(comboTimer,1.5);}ui.lowAlt.classList.toggle('on',low);
 for(const r of rings){
  if(r.visible&&oldPlayer.z>r.position.z&&jet.position.z<=r.position.z){const f=(oldPlayer.z-r.position.z)/(oldPlayer.z-jet.position.z),x=lerp(oldPlayer.x,jet.position.x,f),y=lerp(oldPlayer.y,jet.position.y,f);
   if(Math.hypot(x-r.position.x,y-r.position.y)<RING_R){const gold=r.userData.gold;stats.rings++;award(gold?600:250,gold?'ゴールド':'リング',gold?'gold':'','リング');energy=gold?100:Math.min(100,energy+20);if(gold&&hp<3){hp++;callout('機体修復','gold');}sound.ring(combo,gold);waves.spawn(r.position,gold?0xffb030:0x50ffe8,34,74,.55,.7,FWD,.1);const c=gold?[3,1.8,.5]:[.6,2.6,2.4];for(let i=0;i<44;i++){const a=i/44*TAU;fire.spawn(r.position.x+Math.cos(a)*RING_R,r.position.y+Math.sin(a)*RING_R,r.position.z,Math.cos(a)*24,Math.sin(a)*24,velocity.z*.75,.7,1.5,0,...c,1,1.2);}}
   r.visible=false;}
  if(r.position.z>jet.position.z+120)placeRing(r,r.position.z-RINGS*(phase===2?620:RING_GAP));
 }
 while(waveIndex<WAVES.length&&elapsed>=WAVES[waveIndex][0]){const k=WAVES[waveIndex++][1];if(k==='pair'){spawnEnemy('fighter',-1);spawnEnemy('fighter',1);say(waveIndex<3?'敵機、頭上を抜けた！ 丸い照準に重ねれば自動で撃つ！':'新手が二機、来るぞ！',{prio:3});}else if(k==='boss'){spawnEnemy('boss');bossSeen=true;ui.bossBar.hidden=false;ui.bossHp.style.transform='';say('なんだ、あの影は……空中空母だ！ 赤い炉心を狙え！',{prio:6,hold:4.6});}else spawnEnemy(k==='drone'?'drone':'fighter');}
 if(remnants>0&&(remnants-=dt)<=0&&elapsed<LENGTH-8){spawnEnemy('fighter',-1);spawnEnemy('fighter',1);say('残党が二機、向かってくる！ 仕上げだ！',{prio:7});}
 spawnClock-=dt;if(spawnClock<=0&&elapsed<LENGTH-3){spawnTail();spawnClock=phase===1?4.6:phase===2?6:5.8;}
 updateEnemies(dt);updateLock(dt);updateShots(dt);const closest=updateMissiles(dt);updateFlares(dt);if(mode!=='play')return;
 if(closest<280&&worldTime-lastBeep>(closest<130?.2:.5)){sound.lock(threatPan,closest<130);lastBeep=worldTime;}
 flareCd=Math.max(0,flareCd-dt);invulnerable=Math.max(0,invulnerable-dt);if(comboTimer>0&&(comboTimer-=dt)<=0)combo=0;if(hp===1&&(heartClock-=dt)<=0){sound.heartbeat();heartClock=.9;}
 const left=Math.ceil(LENGTH-elapsed);if(left<=10&&left!==lastCount&&left>0){lastCount=left;ui.countdown.textContent=left;ui.countdown.className='';void ui.countdown.offsetWidth;ui.countdown.className='tick'+(left<=3?' hot':'');sound.countdown(left);if(left===10)say('あと十秒！ 持ちこたえろ！',{prio:5});}
 coach(inX,inY,dt);if(elapsed>=LENGTH){sound.countdown(0);finish(true);}
}

// ---------- per-frame presentation ----------
const nozzle=[new V(-.98,-.2,7.1),new V(.98,-.2,7.1)];
function presentJet(dt,sim){
 const flying=mode==='play'||mode==='ending'&&won;thrust=damp(thrust,flying&&boosting?1:mode==='intro'?.6:.12,3.4,sim||dt);const rate=sim>0?(bank-previousBank)/sim:0;previousBank=bank;load=damp(load,flying?clamp(Math.abs(bank)*.6+Math.abs(pitch)*.7+Math.abs(rate)*.12+(rollT>0?.7:0),0,1):0,5,sim);
 const u=jet.userData;for(const p of u.plumes)p.set(clamp(thrust+Math.sin(worldTime*61)*.03,0,1.1));for(const b of u.burn)b.color.setRGB(1.2+thrust*9,.4+thrust*4,.12+thrust*1.8);for(const {hinge,sign} of u.flaps)hinge.rotation.x=-pitch*.4+bank*sign*.35;for(const {hinge,sign} of u.tails)hinge.rotation.x=-pitch*.8+bank*sign*.2;u.strobe.visible=worldTime%1.15<.07;
 cockpit.userData.bars.forEach((b,i)=>b.scale.y=.3+.7*(i<5?.3+thrust*.7*(.8+.2*Math.sin(worldTime*9+i)):load));if(!subtle){cockpit.position.set(-bank*.05,-thrust*.02,thrust*.05);cockpit.rotation.z=clamp(rate*.008,-.05,.05);}
 if(jet.visible&&sim>0){
  tips.forEach((r,i)=>{t1.set((i*2-1)*6.3,-.08,2.4).applyQuaternion(jet.quaternion).add(jet.position);r.push(t1.x,t1.y,t1.z,mode==='intro'?.5:clamp(load*1.6-.15,0,1));});
  heat.forEach((r,i)=>{t1.copy(nozzle[i]).applyQuaternion(jet.quaternion).add(jet.position);r.push(t1.x,t1.y,t1.z,clamp(thrust*1.3-.25,0,1));});
  // Vapour condenses over the wings under load.
  if(load>.62&&random()<sim*70)smoke.spawn(jet.position.x+spread(3),jet.position.y+.6,jet.position.z+spread(2),0,3,velocity.z*.82,.28,2.6,1.4,1,1,1,.34);
  if(mode==='play'&&hp<3&&random()<sim*(hp===1?60:26)){t1.copy(nozzle[hp===1?0:1]).applyQuaternion(jet.quaternion).add(jet.position);const d=hp===1?.1:.45;smoke.spawn(t1.x,t1.y,t1.z,spread(2),3,velocity.z*.45,hp===1?1.7:1.1,1.8,4,d,d,d,.65,.3);if(hp===1&&random()<.4)fire.spawn(t1.x,t1.y,t1.z,0,0,velocity.z*.93,.2,1.6,.5,2.6,1,.3,1);}
  const y=jet.position.y;if(y<52&&mode==='play'){const k=1-(y-12)/40;for(const s of [-1,1])if(random()<sim*(30+k*60))smoke.spawn(jet.position.x+s*(3+random()*3),2,jet.position.z+7+random()*8,s*(6+random()*12),8+random()*24*k,velocity.z*.25,.8+random()*.5,2.2,2.6,1,1,1,.35+k*.4,.8,30);}
 }
 const cam=camera.position;for(const r of tips)r.update(sim,cam);for(const r of heat)r.update(sim,cam);for(const t of trails)t.r.update(sim,cam);
 sound.updateEngine(soundPref&&flying,thrust,load,cameraMode===1,bank,Math.max(0,120-jet.position.y)/120);
}
// On the title screen the frustum is shifted so the aircraft sits clear of the copy.
function applyViewOffset(){const w=ui.game.clientWidth,h=ui.game.clientHeight;if(mode==='intro'){const portrait=h>w;camera.setViewOffset(w,h,portrait?0:-w*.19,portrait?h*.2:0,w,h);}else camera.clearViewOffset();}
const SHOTS=[(t,p)=>[-15+t*.7,-1.6+t*.1,17-t*1.1,50],(t,p)=>[13+t*.5,3.4-t*.12,-19+t*.9,46],(t,p)=>[5-t*.5,1.5+t*.35,-24+t*.5,40],(t,p)=>[-20+t*.6,7,8-t*1.4,48]];
function updateCamera(dt,sim){
 const portrait=camera.aspect<.8,amount=subtle?0:1;camera.up.set(0,1,0);let fov=camera.fov;
 if(mode==='play'||mode==='pause'){
  const rollLag=rollT>0?-rollDir*.16*Math.sin((1-rollT/.58)*Math.PI):0,back=(portrait?30:23.5)+thrust*4;
  follow.set(-velocity.x*.052,6.1+Math.abs(bank)*.9-velocity.y*.022,back);const k=1-Math.exp(-7*dt);camOffset.lerp(follow,k);
  if(cameraMode&&launch<=0&&cine<=0){camera.position.copy(jet.position).add(t1.set(0,1.15,-4.7));target.copy(jet.position).add(t1.set(velocity.x*.35,velocity.y*.35,-170));camera.up.set(-Math.sin(bank*.75),Math.cos(bank*.75),0);}
  else{camera.position.copy(jet.position).add(camOffset);target.copy(jet.position).add(t1.set(velocity.x*.05,2.2+velocity.y*.03,-60));const r=(bank*.3+rollLag)*amount;camera.up.set(-Math.sin(r),Math.cos(r),0);
   // Launch: start nose-on, sweep around the wing and settle behind the tail.
   if(launch>0){const q=smooth(0,1,1-launch/2.3),a=(1-q)*2.75,rad=lerp(portrait?27:15,back,q);t1.set(Math.sin(a)*rad,lerp(1.2,camOffset.y,q),Math.cos(a)*rad).add(jet.position);camera.position.copy(t1);target.lerpVectors(jet.position,target,q*q);}}
  if(cine>0){cine-=dt;const q=smooth(0,.35,2.2-cine)*smooth(0,.6,cine);cineTarget.z+=velocity.z*.8*sim;target.lerp(cineTarget,q);if(cine<=0)document.body.classList.remove('cine');else document.body.classList.add('cine');}
  camera.lookAt(target);fov=damp(fov,(portrait?74:60)+(subtle?0:thrust*13)+(cine>0?-10:0),4,dt);
  if(mode==='play'&&amount){const b=.004+thrust*.016+load*.02;camera.position.x+=Math.sin(worldTime*37)*b;camera.position.y+=Math.sin(worldTime*53)*b*.8;}
 }else if(mode==='ending'||mode==='result'){
  orbit+=dt*(mode==='result'?.1:won?.32:.4);const c=won?jet.position:crash,r=won?(portrait?34:27):95;follow.set(c.x+Math.sin(orbit)*r,Math.max(12,c.y+(won?5:30)),c.z+Math.cos(orbit)*r);if(won&&mode==='result')camera.position.copy(follow);else camera.position.lerp(follow,1-Math.exp(-(won?5:2.2)*dt));target.copy(c);if(mode==='result'&&!portrait){t1.subVectors(c,camera.position).cross(camera.up).normalize();target.addScaledVector(t1,-r*.3);}camera.lookAt(target);fov=damp(fov,portrait?62:46,2,dt);
 }else{const T=7,age=worldTime-introStart,s=Math.floor(age/T)%SHOTS.length,t=age%T;if(s!==introShot){introShot=s;fade=Math.max(fade,.8);}const [x,y,z,f]=SHOTS[s](t);const m=portrait?1.55:1.12;camera.position.copy(jet.position).add(t1.set(x*m,y*m,z*m));camera.lookAt(jet.position);fov=f;}
 if(shake>0&&amount){const s=shake*shake;camera.position.x+=spread(.42)*s;camera.position.y+=spread(.34)*s;camera.rotateZ(spread(.008)*s);}
 if(camera.position.y<5)camera.position.y=5;camera.fov=fov;camera.updateProjectionMatrix();
}
function updateWarning(){
 let near=null,d=1e9;for(const m of missiles){if(m.diverted||m.done)continue;const q=m.mesh.position.distanceTo(jet.position);if(q<d){d=q;near=m;}}let text='',hot=false;threatPan=0;
 if(near&&d<(near.front?240:560)){rel.copy(near.mesh.position).sub(jet.position);threatPan=clamp(rel.x/200,-.8,.8);hot=d<150;const where=(rel.z>0?'後方':'前方');text=hot?`${where}ミサイル　今だ、ロール！`:`${where}ミサイル　${d|0}m`;if(hot&&rollCd>0)text=flareCd<=0?`${where}ミサイル　フレア！`:`${where}ミサイル　旋回！`;}
 else if(jet.position.y<30&&velocity.y<-8)text='引き起こせ！';
 setText('warn',ui.warn,text);ui.warn.classList.toggle('hot',hot);ui.flare.classList.toggle('guided',!!near&&d<420&&flareCd<=0);ui.roll.classList.toggle('guided',hot&&rollCd<=0);
}
const cache={};
function setText(k,el,v){if(cache[k]!==v){cache[k]=v;el.textContent=v;}}
function setStyle(k,el,p,v){if(cache[k]!==v){cache[k]=v;el.style[p]=v;}}
function updateHUD(){
 const left=Math.ceil(LENGTH-elapsed);setText('timer',ui.timer,`${left/60|0}:${String(left%60).padStart(2,'0')}`);setStyle('prog',ui.progress,'transform',`scaleX(${(elapsed/LENGTH).toFixed(3)})`);setText('score',ui.score,score.toLocaleString());
 if(cache.hp!==hp){cache.hp=hp;[...ui.health.children].forEach((e,i)=>e.classList.toggle('lost',i>=hp));ui.health.classList.toggle('critical',hp===1);ui.health.setAttribute('aria-label',`機体耐久 ${hp}`);}
 setText('speed',ui.speed,String(Math.round(velocity.length()*3.6)));setText('alt',ui.altitude,String(Math.round(jet.position.y)));setStyle('energy',ui.energy,'strokeDashoffset',String(100-Math.round(energy)));
 setText('flareL',ui.flareLabel,flareCd>0?String(Math.ceil(flareCd)):'');ui.flare.classList.toggle('cooldown',flareCd>0);ui.roll.classList.toggle('cooldown',rollCd>0);ui.boost.classList.toggle('active',boosting);ui.boost.classList.toggle('locked',boostLocked);
 ui.combo.classList.toggle('on',combo>1);if(combo>1)setText('combo',ui.comboText,`${combo} COMBO ×${multiplier()}`);setStyle('cbar',ui.comboBar,'transform',`scaleX(${clamp(comboTimer/6,0,1).toFixed(2)})`);
}
let ovW=0,ovH=0,ovS=1,ovDirty=false;
function project(pos,m=46){
 t1.copy(pos).project(camera);const behind=t1.z>1;let x=(t1.x*.5+.5)*ovW,y=(-t1.y*.5+.5)*ovH;if(behind){x=ovW-x;y=ovH-y;}
 const top=ovH*.2,bottom=ovH-(coarse?Math.min(250,ovH*.36):ovH*.2),cx=ovW/2,cy=(top+bottom)/2;if(!behind&&x>m&&x<ovW-m&&y>top*.5&&y<bottom)return {on:true,x,y};
 let dx=x-cx,dy=y-cy;if(behind&&Math.hypot(dx,dy)<ovH*.2){dy=Math.max(Math.abs(dy),1)*4;}const k=Math.min((cx-m)/Math.max(Math.abs(dx),1e-3),(bottom-cy)/Math.max(Math.abs(dy),1e-3));return {on:false,x:cx+dx*k,y:cy+dy*k,a:Math.atan2(dy,dx)};
}
function arrow(q,color,label,s=12){ov.save();ov.translate(q.x,q.y);ov.rotate(q.a);ov.fillStyle=color;ov.beginPath();ov.moveTo(s,0);ov.lineTo(-s*.6,s*.8);ov.lineTo(-s*.25,0);ov.lineTo(-s*.6,-s*.8);ov.fill();ov.restore();if(label){ov.fillStyle=color;ov.fillText(label,q.x-Math.cos(q.a)*28,q.y-Math.sin(q.a)*24+4);}}
// Teaches the auto-fire: line up, hold, fired. Shown on every practice drone, and in combat until the first fighter kill.
let guiding=false;
function drawAimGuide(g,R){
 let foe=lockTarget;if(!foe){let b=1e9;for(const e of enemies){if(e.leaving||e.relZ>-90)continue;const p=e.mesh.position,a=Math.hypot(p.x-jet.position.x,p.y-jet.position.y)/-e.relZ;if(a<b){b=a;foe=e;}}}
 const fired=shots.some(s=>s.t<.9),on=g.on&&(foe||fired)&&(!best.learned||foe?.kind==='drone'||fired&&elapsed<PHASE_AT[1]);
 if(on!==guiding){guiding=on;ui.hud.classList.toggle('guiding',on);}if(!on)return;
 const text=fired?'自動発射！':lockTarget?'そのまま重ねる！':'敵を丸に重ねる',color=fired?'#ffce6b':lockTarget?'#ff8a5c':'#ffffff',size=ovW<700?20:24;
 if(!fired&&!lockTarget){const q=project(aimPoint(foe,t2)),a=Math.atan2(q.y-g.y,q.x-g.x);ov.strokeStyle='#ffce6b';ov.lineWidth=5;ov.lineCap='round';ov.lineJoin='round';
  for(let i=0;i<3;i++){const d=R+16+i*15;ov.globalAlpha=subtle?1:.6+.4*Math.max(0,Math.sin(worldTime*8-i*1.1));ov.save();ov.translate(g.x+Math.cos(a)*d,g.y+Math.sin(a)*d);ov.rotate(a);ov.beginPath();ov.moveTo(-6,-10);ov.lineTo(4,0);ov.lineTo(-6,10);ov.stroke();ov.restore();}ov.globalAlpha=1;ov.lineCap='butt';ov.lineJoin='miter';}
 ov.save();ov.font=`800 ${size}px -apple-system,"Hiragino Sans","Noto Sans JP",Arial,sans-serif`;const w=ov.measureText(text).width+32,h=size+18,x=clamp(g.x,w/2+8,ovW-w/2-8),y=g.y-R-(ovH<520?12:64)-h/2;
 ov.shadowBlur=0;ov.fillStyle='#050b12d9';ov.fillRect(x-w/2,y-h/2,w,h);if(lockTarget&&!fired){ov.fillStyle='#ff6a38';ov.fillRect(x-w/2,y+h/2-4,w*lock,4);}ov.fillStyle=color;ov.textBaseline='middle';ov.fillText(text,x,y);ov.restore();
}
function drawOverlay(){
 ov.setTransform(ovS,0,0,ovS,0,0);if(ovDirty){ov.clearRect(0,0,ovW,ovH);ovDirty=false;}if(mode!=='play'||launch>0||cine>0){if(guiding){guiding=false;ui.hud.classList.remove('guiding');}return;}ovDirty=true;ov.font='700 13px -apple-system,"Hiragino Sans","Noto Sans JP",Arial,sans-serif';ov.textAlign='center';ov.shadowColor='#000a';ov.shadowBlur=4;
 // Gun line: where the nose points at engagement range. Put this on a target to lock.
 const g=project(t2.copy(jet.position).add(t1.set(0,0,-215))),R=Math.min(ovW,ovH)*.052+10,foe=enemies.some(e=>!e.leaving&&e.relZ<-60);
 if(g.on){ov.strokeStyle=lockTarget?'#ff6a38':'#e9fff8';ov.globalAlpha=foe?1:.5;ov.lineWidth=2;ov.beginPath();for(let i=0;i<4;i++){const a=i*Math.PI/2+Math.PI/4;ov.moveTo(g.x+Math.cos(a-.42)*R,g.y+Math.sin(a-.42)*R);ov.arc(g.x,g.y,R,a-.42,a+.42);}ov.moveTo(g.x+2,g.y);ov.arc(g.x,g.y,2,0,TAU);ov.stroke();ov.globalAlpha=1;}
 let next=null;for(const r of rings)if(r.visible&&r.position.z<jet.position.z-20&&(!next||r.position.z>next.position.z))next=r;
 if(next){const q=project(next.position);if(!q.on)arrow(q,next.userData.gold?'#ffce6b':'#7ff5e2','',11);}
 for(const e of enemies){if(e.relZ>-60||e.leaving)continue;const q=project(aimPoint(e,t2)),d=Math.round(-e.relZ),on=e===lockTarget;if(!q.on){arrow(q,'#ff6a38',`${d}m`,14);continue;}const s=on?lerp(34,17,lock):22;ov.strokeStyle='#ff6a38';ov.lineWidth=on?3:2;ov.beginPath();for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){ov.moveTo(q.x+a*s,q.y+b*s*.45);ov.lineTo(q.x+a*s,q.y+b*s);ov.lineTo(q.x+a*s*.45,q.y+b*s);}ov.stroke();
  if(on){ov.beginPath();ov.arc(q.x,q.y,s+9,-Math.PI/2,-Math.PI/2+TAU*lock);ov.stroke();}else if(g.on&&Math.hypot(q.x-g.x,q.y-g.y)>R){ov.globalAlpha=.55;ov.setLineDash([4,6]);ov.lineWidth=1.5;const a=Math.atan2(q.y-g.y,q.x-g.x);ov.beginPath();ov.moveTo(g.x+Math.cos(a)*R,g.y+Math.sin(a)*R);ov.lineTo(q.x-Math.cos(a)*s*1.4,q.y-Math.sin(a)*s*1.4);ov.stroke();ov.setLineDash([]);ov.globalAlpha=1;}}
 drawAimGuide(g,R);
 for(const m of missiles){if(m.diverted||m.done)continue;const p=m.mesh.position,d=p.distanceTo(jet.position);if(d>900)continue;const hot=d<150,c=hot&&(worldTime*10|0)%2?'#ffffff':'#ff3d24',q=project(p);if(q.on){const s=clamp(1500/(d+30),7,22);ov.strokeStyle=c;ov.lineWidth=2.5;ov.beginPath();ov.moveTo(q.x,q.y-s);ov.lineTo(q.x+s,q.y);ov.lineTo(q.x,q.y+s);ov.lineTo(q.x-s,q.y);ov.closePath();ov.stroke();}else arrow(q,c,`${d|0}m`,hot?19:14);}
 ov.shadowBlur=0;
}
function drawRadar(){
 radar.clearRect(0,0,180,180);radar.fillStyle='#050b1280';radar.strokeStyle='#ffffff40';radar.lineWidth=2;radar.beginPath();radar.arc(90,90,86,0,TAU);radar.fill();radar.stroke();radar.beginPath();radar.arc(90,90,43,0,TAU);radar.stroke();
 const dot=(p,c,r)=>{const dx=(p.x-jet.position.x)*.13,dz=(p.z-jet.position.z)*.13,l=Math.hypot(dx,dz),s=l>80?80/l:1;radar.fillStyle=c;radar.beginPath();radar.arc(90+dx*s,90+dz*s,r,0,TAU);radar.fill();};
 for(const r of rings)if(r.visible&&r.position.z<jet.position.z)dot(r.position,r.userData.gold?'#ffce6b':'#7ff5e299',3.5);for(const e of enemies)dot(e.mesh.position,'#ff9a6a',e===boss?10:6);for(const m of missiles)dot(m.mesh.position,m.diverted?'#ffffff66':'#ff3d24',5);
 radar.fillStyle='#fff';radar.beginPath();radar.moveTo(90,80);radar.lineTo(83,99);radar.lineTo(90,94);radar.lineTo(97,99);radar.fill();
}
function tick(dt){
 worldTime+=dt;readPad();if(slowmo>0){slowmo-=dt;timeScale=damp(timeScale,.28,16,dt);}else timeScale=damp(timeScale,1,6,dt);sound.setMuffle(mode==='pause'?0:(1-timeScale)*.9);
 const sim=mode==='pause'?0:dt*timeScale;
 if(mode==='play'){const n=clamp(Math.ceil(sim*60),1,6);for(let i=0;i<n&&mode==='play';i++)simulate(sim/n);if(mode==='play')updateWarning();}
 else if(mode==='ending'){endTimer-=dt;oldPlayer.copy(jet.position);if(won){boosting=true;velocity.z=damp(velocity.z,-300,2,sim);velocity.x=damp(velocity.x,0,2,sim);velocity.y=damp(velocity.y,20,1,sim);jet.position.addScaledVector(velocity,sim);bank=damp(bank,Math.sin(worldTime)*.12,3,sim);pitch=damp(pitch,.06,2,sim);jet.rotation.set(pitch,0,bank,'YXZ');}
  updateEnemies(sim);updateShots(sim);updateMissiles(sim);updateFlares(sim);if(fireworks>0&&(fireworkClock-=dt)<=0){fireworks--;fireworkClock=.18+random()*.25;t2.copy(jet.position).add(t1.set(spread(150),20+random()*90,-150-random()*220));const c=new THREE.Color().setHSL(random(),.9,.55);burst(t2,90,85,1.6,2,[c.r*3.4,c.g*3.4,c.b*3.4],0,1.2,20,velocity.z*.9);waves.spawn(t2,c.getHex(),4,60,.5,.12);sound.firework(camPan(t2));}
  if(endTimer<=0)showResult();}
 else if(mode!=='pause'){velocity.set(0,0,mode==='result'&&!won?0:-170);jet.position.addScaledVector(velocity,dt);if(mode==='intro'){jet.position.y=150+Math.sin(worldTime*.4)*2;jet.rotation.set(.03,0,Math.sin(worldTime*.5)*.10,'YXZ');}}
 if(mode!=='pause'){
  updateChain(sim);presentJet(dt,sim);fire.update(sim);smoke.update(sim);waves.update(sim,camera);flashLight.intensity*=Math.exp(-dt*11);
  for(let i=bits.length-1;i>=0;i--){const b=bits[i];b.life-=sim;b.v.y-=30*sim;b.m.position.addScaledVector(b.v,sim);b.m.rotation.x+=b.r.x*sim;b.m.rotation.y+=b.r.y*sim;if(random()<sim*30)smoke.spawn(b.m.position.x,b.m.position.y,b.m.position.z,0,0,b.v.z*.6,.8,1.1,3,.15,.14,.14,.6);if(b.life<=0){scene.remove(b.m);bits.splice(i,1);}}
  for(const r of rings)if(r.visible){r.userData.halo.scale.setScalar(1+Math.sin(worldTime*4+r.userData.serial)*.02);r.rotation.z=worldTime*.25;}
  shake=Math.max(0,shake-dt*1.7);hit=Math.max(0,hit-dt*1.8);if(sayTimer>0&&(sayTimer-=dt)<=0)ui.say.classList.remove('on');
 }
 fade=Math.max(0,fade-dt*1.7);world.setTime(mode==='intro'?titleTime:mode==='result'?Math.min(.72,elapsed/LENGTH):clamp(.1+.9*Math.pow(elapsed/LENGTH,1.1),0,1));
 updateView();updateCamera(dt,sim);const y=jet.position.y;world.update(jet.position,camera,worldTime,jet.visible||cockpit.visible?smooth(56,16,y):0);
 const px=renderer.domElement.height/(2*Math.tan(camera.fov*Math.PI/360));fire.material.uniforms.scale.value=smoke.material.uniforms.scale.value=px;
 const u=post.u;u.time.value=worldTime%97;u.speed.value=subtle?0:mode==='play'?thrust*(launch>0?.3:.75)+(rollT>0?.5:0):0;u.hit.value=hit*(subtle?.35:.8);u.slow.value=subtle?0:1-timeScale;u.dusk.value=world.time;u.fade.value=fade;
 if(mode==='play'){updateHUD();drawRadar();}camera.updateMatrixWorld();drawOverlay();
 if(countUp){countUp.t=Math.min(1,countUp.t+dt/1.1);ui.resultScore.textContent=Math.round(countUp.to*(1-Math.pow(1-countUp.t,3))).toLocaleString();if(countUp.t>=1)countUp=null;}
}
renderer.info.autoReset=false;
const draw=()=>{renderer.info.reset();post.render(scene,camera,atmos.uSun.value,atmos.uSunCol.value);};

// ---------- input ----------
function resetStick(){stick.x=stick.y=0;stick.id=null;ui.knob.style.transform='';}
function moveStick(e){const r=ui.stick.getBoundingClientRect(),range=r.width*.36;let x=(e.clientX-r.left-r.width/2)/range,y=(e.clientY-r.top-r.height/2)/range;const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}stick.x=x;stick.y=y;ui.knob.style.transform=`translate(${x*range}px,${y*range}px)`;}
ui.stick.addEventListener('pointerdown',e=>{if(mode!=='play'||stick.id!==null)return;stick.id=e.pointerId;ui.stick.setPointerCapture(e.pointerId);moveStick(e);e.preventDefault();});
ui.stick.addEventListener('pointermove',e=>{if(stick.id===e.pointerId)moveStick(e);});
for(const t of ['pointerup','pointercancel','lostpointercapture']){ui.stick.addEventListener(t,e=>{if(stick.id===e.pointerId)resetStick();});ui.boost.addEventListener(t,()=>boostHeld=false);}
ui.boost.addEventListener('pointerdown',e=>{if(mode==='play'){boostHeld=true;ui.boost.setPointerCapture(e.pointerId);e.preventDefault();}});
for(const [el,fn] of [[ui.flare,dropFlares],[ui.roll,()=>doRoll()]]){el.addEventListener('pointerdown',e=>{e.preventDefault();fn();});el.addEventListener('click',e=>{if(e.detail===0)fn();});}
addEventListener('contextmenu',e=>{if(coarse)e.preventDefault();});
addEventListener('keydown',e=>{
 if(mode==='play'&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();if(e.repeat)return;
 const onButton=document.activeElement?.tagName==='BUTTON';
 if(mode==='result'&&(e.code==='KeyR'||e.code==='Enter'&&!onButton)){if(performance.now()-resultAt>700)reset();return;}
 if(mode==='intro'&&e.code==='Enter'&&!onButton&&!ui.start.disabled){reset();return;}
 if(e.code==='KeyP'||e.code==='Escape')togglePause();else if(e.code==='KeyC')toggleView();else if(e.code==='KeyM')chooseSound(!soundPref);else if(e.code==='Space')dropFlares();else if(e.code==='KeyQ')doRoll(-1);else if(e.code==='KeyE')doRoll(1);keys.add(e.code);
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',()=>{if(mode==='play')togglePause();keys.clear();boostHeld=false;resetStick();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(mode==='play')togglePause();else if(mode!=='pause')sound.pause();}else if(mode!=='pause')sound.resume();});
const press=(el,fn)=>el.addEventListener('click',()=>{el.blur();fn();});
press(ui.start,reset);press(ui.restart,reset);press(ui.retryPause,reset);press(ui.pause,togglePause);press(ui.resume,togglePause);press(ui.back,toTitle);press(ui.camera,toggleView);press(ui.sound,()=>chooseSound(!soundPref));press(ui.audioOn,()=>chooseSound(true));press(ui.audioOff,()=>chooseSound(false));
const motionLabel=()=>{ui.motion.textContent=subtle?'揺れ：控えめ':'揺れ：標準';ui.motion.setAttribute('aria-pressed',String(subtle));};press(ui.motion,()=>{subtle=!subtle;motionLabel();});motionLabel();

// ---------- quality & loop ----------
const QUALITY={auto:'自動',high:'高',low:'軽量'};let tier=2,ratio=1,cap=1;
function applyQuality(){tier=qualityPref==='low'?0:qualityPref==='high'?2:coarse?1:2;cap=Math.min(devicePixelRatio,[1,1.5,1.75][tier]);ratio=cap;ui.quality.textContent='画質：'+QUALITY[qualityPref];world.setQuality(tier);resize();}
press(ui.quality,()=>{const k=Object.keys(QUALITY);qualityPref=k[(k.indexOf(qualityPref)+1)%k.length];save(STORE+'-quality',qualityPref);applyQuality();});
let lastAspect=0;
function resize(){
 const w=ui.game.clientWidth,h=ui.game.clientHeight,a=w/h;if(!w||!h)return;if(lastAspect&&(lastAspect>1)!==(a>1)&&mode==='play')togglePause();lastAspect=a;resetStick();boostHeld=false;
 renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);post.resize(renderer.domElement.width,renderer.domElement.height,tier);camera.aspect=a;applyViewOffset();camera.updateProjectionMatrix();
 ovS=Math.min(devicePixelRatio,2);ovW=w;ovH=h;ui.overlay.width=Math.round(w*ovS);ui.overlay.height=Math.round(h*ovS);
}
addEventListener('resize',resize);
ui.world.addEventListener('webglcontextlost',e=>{e.preventDefault();if(mode==='play')togglePause();ui.error.hidden=false;ui.errorText.textContent='3D表示が中断されました。再読み込みして飛行を再開してください。';});
// Automatic quality walks resolution down when frames run long, drops a tier at the floor, and climbs back when there is headroom.
let sum=0,frames=0,calm=0;
function govern(raw){
 if(qualityPref!=='auto'||raw>.25||mode==='pause')return;sum+=raw;if(++frames<75)return;const avg=sum/frames;sum=frames=0;
 if(avg>.0215){calm=0;if(ratio>.75){ratio=Math.max(.75,ratio*.85);resize();}else if(tier>0){tier--;world.setQuality(tier);resize();}}
 else if(avg<.0172&&ratio<cap&&++calm>=5){calm=0;ratio=Math.min(cap,ratio*1.12);resize();}
}
let last=performance.now(),manual=false;
function loop(now){const raw=(now-last)/1000;last=now;if(!manual)try{tick(raw>.35?0:Math.min(raw,.1));draw();govern(raw);}catch(e){console.error(e);ui.error.hidden=false;return;}requestAnimationFrame(loop);}

chooseSound(soundPref,false);updateBest();applyQuality();toTitle();
// Compile every program and touch every effect once behind the loading state, so nothing hitches in combat.
{const e=createEnemy(),b=createBoss(),m=createMissile();for(const o of [e,b,m]){o.position.set(0,150,-60);scene.add(o);}waves.spawn(t1.set(0,150,-60),0xffffff,1,2,.1,.01);smoke.spawn(0,150,-60,0,0,0,.1,1,0,1,1,1,.01);fire.spawn(0,150,-60,0,0,0,.1,1,0,1,1,1,.01);rings[0].visible=cockpit.visible=true;tick(1/60);cockpit.visible=true;renderer.compile(scene,camera);draw();scene.remove(e,b,m);rings[0].visible=cockpit.visible=false;clearEntities();fade=1;}
if(new URLSearchParams(location.search).has('debug'))window.__sky={
 get state(){return {mode,elapsed:+elapsed.toFixed(2),score,hp,combo,energy:energy|0,phase,missiles:missiles.length,enemies:enemies.length,boss:boss?.hp??null,tier,ratio,...stats,sunk:stats.boss,boss:boss?.hp??null};},
 manual(v=true){manual=v;},title(v){titleTime=v;},step(n=1,dt=1/60){for(let i=0;i<n;i++)tick(dt);},draw,info:()=>({calls:renderer.info.render.calls,tris:renderer.info.render.triangles,programs:renderer.info.programs.length}),
 peek(){let r=null;for(const q of rings)if(q.visible&&q.position.z<jet.position.z-15&&(!r||q.position.z>r.position.z))r=q;let md=1e9,mf=false;for(const m of missiles)if(!m.diverted&&!m.done){const d=m.mesh.position.distanceTo(jet.position);if(d<md){md=d;mf=!!m.front;}}const e=enemies.find(e=>!e.leaving&&e.relZ<-90);const a=e&&aimPoint(e,new V());return {x:jet.position.x,y:jet.position.y,vx:velocity.x,vy:velocity.y,ring:r&&{x:r.position.x,y:r.position.y,d:jet.position.z-r.position.z},foe:a&&{x:a.x,y:a.y},md,mf,flareCd,rollCd,energy,phase};},
 stick(x,y){stick.x=x;stick.y=-y;},boost(v){boostHeld=v;},flare:dropFlares,roll:doRoll,seed(s){seed=s;},reset,jump(t){elapsed=t;while(waveIndex<WAVES.length&&WAVES[waveIndex][0]<t-.5)waveIndex++;},hurt(){invulnerable=0;damage('テスト');}};
requestAnimationFrame(t=>{last=t;loop(t);});
window.skyReady=true;ui.start.disabled=false;ui.start.textContent='出撃する';ui.loading.textContent='';
