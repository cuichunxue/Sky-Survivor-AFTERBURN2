// Aircraft and missile models. Forward is -Z.
import * as THREE from './vendor/three.module.js';
import {applyAtmos,atmos} from './world.js';

const V=THREE.Vector3;
// Object-space panel lines, wear and camouflage, so untextured geometry still reads as an aircraft skin.
const skin=(a,b,key,opts={})=>applyAtmos(new THREE.MeshStandardMaterial({metalness:.55,roughness:.44,side:THREE.DoubleSide,...opts}),{key,surface:`
 {vec4 n=texture2D(uNoise,vOP.xz*.045+.2),g=texture2D(uNoise,vOP.xz*.31+vOP.y*.2);float camo=smoothstep(.49,.52,n.r+(n.b-.5)*.16);vec3 c=mix(vec3(${a}),vec3(${b}),camo);
 vec2 q=abs(fract(vec2(vOP.x*.62,vOP.z*.47)+vec2(0.,step(.5,fract(vOP.x*.31))*.4))-.5);float ln=smoothstep(.482,.497,max(q.x,q.y));diffuseColor.rgb=c*(1.-ln*.5)*(.86+g.g*.26);}`});
export const mats={
 body:skin('.19,.225,.25','.115,.145,.17','jet'),
 dark:applyAtmos(new THREE.MeshStandardMaterial({color:0x1a2126,metalness:.7,roughness:.4}),{key:'plain'}),
 edge:applyAtmos(new THREE.MeshStandardMaterial({color:0x8d999f,metalness:.85,roughness:.28}),{key:'plain'}),
 glass:applyAtmos(new THREE.MeshStandardMaterial({color:0x4a3312,metalness:1,roughness:.06,envMapIntensity:1.7}),{key:'plain'}),
 black:applyAtmos(new THREE.MeshStandardMaterial({color:0x050708,roughness:.8}),{key:'plain'}),
 enemy:skin('.060,.052,.058','.125,.030,.026','foe',{metalness:.6,roughness:.36}),
 boss:skin('.055,.060,.070','.030,.033,.042','boss',{metalness:.55,roughness:.42}),
 white:applyAtmos(new THREE.MeshStandardMaterial({color:0xd8d4c8,metalness:.2,roughness:.4}),{key:'plain'})};
export const hdr=(r,g,b,k=1)=>new THREE.MeshBasicMaterial({color:new THREE.Color(r*k,g*k,b*k)});
export function mesh(geo,mat,parent,x=0,y=0,z=0){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);parent.add(m);return m;}
// Lofted superellipse hull: sections are [z, rx, ry, cy, cx, squareness].
function hull(sections,n=32){
 const p=[],idx=[],sp=(v,e)=>Math.sign(v)*Math.pow(Math.abs(v),e);
 sections.forEach(([z,rx,ry,cy=0,cx=0,e=2],k)=>{for(let i=0;i<n;i++){const a=i/n*Math.PI*2;p.push(cx+sp(Math.cos(a),2/e)*rx,cy+sp(Math.sin(a),2/e)*ry,z);if(k){const a0=(k-1)*n+i,b0=(k-1)*n+(i+1)%n,c0=k*n+i,d0=k*n+(i+1)%n;idx.push(a0,b0,c0,b0,d0,c0);}}});
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setIndex(idx);g.computeVertexNormals();return g;
}
// Flat-shaded plate with a bevelled rim; root points are thicker than the tip.
function plate(points,thick,taper=.35){
 const n=points.length,x=points.map(p=>Math.abs(p[0])),lo=Math.min(...x),hi=Math.max(...x)||1,t=points.map((p,i)=>thick*(1-(1-taper)*(x[i]-lo)/((hi-lo)||1))/2),cx=points.reduce((s,p)=>s+p[0],0)/n,cy=points.reduce((s,p)=>s+p[1],0)/n,cz=points.reduce((s,p)=>s+p[2],0)/n;
 const vertical=Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1]))>1.2,o=vertical?[1,0]:[0,1];
 const inset=(p,i,s)=>[p[0]+(cx-p[0])*.10+o[0]*t[i]*s,p[1]+(cy-p[1])*.10+o[1]*t[i]*s,p[2]+(cz-p[2])*.10],tri=[],push=(...v)=>v.forEach(q=>tri.push(...q));
 const A=points.map((p,i)=>inset(p,i,1)),B=points.map((p,i)=>inset(p,i,-1));
 for(let i=1;i<n-1;i++){push(A[0],A[i],A[i+1]);push(B[0],B[i+1],B[i]);}
 for(let i=0;i<n;i++){const j=(i+1)%n;push(points[i],points[j],A[j]);push(points[i],A[j],A[i]);push(points[j],points[i],B[i]);push(points[j],B[i],B[j]);}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(tri,3));g.computeVertexNormals();return g;
}
const mirror=(pts,s)=>pts.map(p=>[p[0]*s,p[1],p[2]]);
const both=(parent,pts,thick,mat)=>[-1,1].map(s=>mesh(plate(mirror(pts,s),thick),mat,parent));

// Afterburner plume: a soft additive cone with shock diamonds, length driven by thrust.
const plumeGeo=new THREE.CylinderGeometry(.16,1,1,24,18,true);plumeGeo.translate(0,.5,0);plumeGeo.rotateX(Math.PI/2);
export function plume(parent,x,y,z,r,hot=[1,.42,.14],core=[.45,.65,1]){
 const u={uTime:atmos.uTime,uT:{value:0},uHot:{value:new V(...hot)},uCore:{value:new V(...core)}};
 const m=mesh(plumeGeo,new THREE.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
  vertexShader:'varying vec3 vN,vV;varying float vL;void main(){vL=position.z;vec4 m=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-m.xyz;gl_Position=projectionMatrix*m;}',
  fragmentShader:`varying vec3 vN,vV;varying float vL;uniform float uTime,uT;uniform vec3 uHot,uCore;void main(){float f=pow(abs(dot(normalize(vN),normalize(vV))),1.8);float fl=.88+.12*sin(uTime*90.+vL*30.);float dia=pow(.5+.5*cos(vL*34.-.6),5.)*(1.-vL)*uT;vec3 c=mix(uCore*1.4,uHot,smoothstep(0.,.55,vL))*(1.-vL)*(1.-vL);c+=vec3(1.,.8,.55)*dia*1.6;gl_FragColor=vec4(c*f*fl*(.7+uT*2.6),1.);}`}),parent,x,y,z);
 m.scale.set(r,r,1);m.renderOrder=3;return {mesh:m,set(t){u.uT.value=t;m.scale.set(r*(.8+t*.25),r*(.8+t*.25),1.6+t*7.5);}};
}
function nozzle(parent,x,y,z,r){
 const n=mesh(new THREE.CylinderGeometry(r*1.02,r*1.12,1.1,28,1,true),mats.dark,parent,x,y,z);n.rotation.x=Math.PI/2;n.material.side=THREE.DoubleSide;
 for(let i=0;i<14;i++){const a=i/14*Math.PI*2,p=mesh(new THREE.BoxGeometry(r*.34,.05,.7),mats.edge,parent,x+Math.cos(a)*r*1.07,y+Math.sin(a)*r*1.07,z+.35);p.rotation.z=a+Math.PI/2;}
 const glow=hdr(1,.42,.14,1);mesh(new THREE.CircleGeometry(r*.92,24),glow,parent,x,y,z+.1);return glow;
}

export function createPlayer(){
 const jet=new THREE.Group(),u=jet.userData={plumes:[],burn:[],flaps:[],tails:[]},M=mats;
 mesh(hull([[-9.6,.02,.02,-.05],[-8.9,.17,.15,-.03],[-7.6,.42,.37,.02],[-6.1,.66,.58,.08],[-4.6,.84,.74,.12],[-2.8,1.0,.80,.14,0,2.3],[-.6,1.15,.72,.12,0,2.6],[2.2,1.12,.60,.08,0,2.8],[4.6,.82,.42,.04,0,2.6],[6.3,.42,.20,0]]),M.body,jet);
 const cone=mesh(hull([[-9.62,.022,.022,-.05],[-8.9,.176,.156,-.03],[-8.1,.32,.285,0]]),M.dark,jet);cone.scale.setScalar(1.003);
 mesh(hull([[-6.7,.02,.02,.56],[-6.1,.34,.30,.58],[-5.1,.52,.58,.62],[-4.0,.53,.62,.66],[-2.8,.42,.46,.64],[-1.5,.14,.12,.68]],28),M.glass,jet);
 const bow=mesh(new THREE.TorusGeometry(.56,.035,6,24,Math.PI),M.dark,jet,0,.62,-5.0);bow.scale.set(.95,1.05,1);
 mesh(hull([[-2.4,.2,.12,.72],[0,.34,.2,.66],[3.2,.3,.16,.5],[5.6,.08,.05,.3]]),M.body,jet);
 for(const s of [-1,1]){
  mesh(hull([[-3.3,.50,.46,-.38,s*1.22,5],[-1.5,.60,.56,-.36,s*1.2,4.5],[1.4,.70,.62,-.28,s*1.08,3],[4.2,.72,.68,-.22,s*.98,2.2],[6.2,.64,.64,-.2,s*.98,2]]),M.body,jet);
  mesh(hull([[-3.32,.42,.38,-.38,s*1.22,5],[-2.6,.36,.32,-.38,s*1.22,5]]),M.black,jet);const cap=mesh(new THREE.PlaneGeometry(.8,.72),M.black,jet,s*1.22,-.38,-2.9);cap.rotation.y=Math.PI;
  u.burn.push(nozzle(jet,s*.98,-.2,6.6,.6));u.plumes.push(plume(jet,s*.98,-.2,6.95,.56));
  const flap=new THREE.Group();flap.position.set(s*3.9,.0,2.55);jet.add(flap);mesh(plate([[s*-1.7,.02,-.35],[s*1.7,-.05,.1],[s*1.7,-.05,.62],[s*-1.7,.02,.45]],.09,.6),M.body,flap);u.flaps.push({hinge:flap,sign:s});
  const tail=new THREE.Group();tail.position.set(s*1.5,-.08,5.2);jet.add(tail);mesh(plate([[0,0,-1.2],[s*2.5,-.06,.9],[s*2.5,-.06,1.9],[0,0,1.35]],.14),M.body,tail);u.tails.push({hinge:tail,sign:s});
  const pylon=mesh(new THREE.BoxGeometry(.07,.3,1.3),M.dark,jet,s*3.7,-.3,1.3);pylon.castShadow=true;const aam=createMissile(true);aam.scale.setScalar(.62);aam.position.set(s*3.7,-.52,1.1);jet.add(aam);
  const rail=createMissile(true);rail.scale.setScalar(.55);rail.position.set(s*6.35,-.13,2.1);jet.add(rail);
 }
 both(jet,[[.85,.22,-4.6],[1.75,.05,-1.9],[6.2,-.1,1.55],[6.25,-.1,2.75],[2.0,.06,2.5],[.9,.18,2.9]],.24,M.body);
 for(const s of [-1,1])mesh(plate([[s*1.12,.3,2.3],[s*1.62,2.75,4.7],[s*1.72,2.75,5.75],[s*1.3,.25,5.6]],.16),M.body,jet);
 u.nav=[mesh(new THREE.SphereGeometry(.09,8,6),hdr(1,.08,.04,9),jet,-6.3,-.05,1.6),mesh(new THREE.SphereGeometry(.09,8,6),hdr(.08,1,.45,7),jet,6.3,-.05,1.6)];
 u.strobe=mesh(new THREE.SphereGeometry(.10,8,6),hdr(1,1,1,16),jet,0,.85,.3);
 jet.traverse(o=>{if(o.isMesh&&o.material.isMeshStandardMaterial){o.castShadow=o.receiveShadow=true;}});return jet;
}
const mBody=new THREE.CylinderGeometry(.19,.19,4.2,12).rotateX(Math.PI/2),mNose=new THREE.ConeGeometry(.19,.75,12).rotateX(-Math.PI/2),mFin=new THREE.BoxGeometry(1.25,.04,.6),mTail=new THREE.CircleGeometry(.17,12);
const tailMat=hdr(1,.55,.2,14);
export function createMissile(cold=false){
 const m=new THREE.Group();mesh(mBody,mats.white,m);mesh(mNose,mats.dark,m,0,0,-2.45);for(let k=0;k<2;k++){for(const z of [1.7,-1.1]){const f=mesh(mFin,mats.dark,m,0,0,z);f.rotation.z=k*Math.PI/2+Math.PI/4;if(z<0)f.scale.setScalar(.7);}}
 if(!cold)mesh(mTail,tailMat,m,0,0,2.12);return m;
}
export function createEnemy(){
 const g=new THREE.Group(),u=g.userData={plumes:[],burn:[]},M=mats.enemy;
 mesh(hull([[-8.4,.02,.02],[-6.6,.38,.3,.02],[-4.2,.72,.56,.06],[-1,1.25,.6,.05,0,2.8],[3,1.5,.55,0,0,3],[5.6,1.1,.42,0,0,2.6]]),M,g);
 mesh(hull([[-5.6,.02,.02,.42],[-4.6,.4,.4,.46],[-3.3,.42,.42,.5],[-1.6,.1,.1,.55]],20),mats.glass,g);
 both(g,[[1.0,.05,-3.4],[5.9,-.25,4.1],[5.7,-.25,4.9],[3.1,-.05,3.9],[1.0,.05,5.0]],.24,M);both(g,[[.7,.1,-5.5],[2.5,.16,-3.9],[2.5,.16,-3.4],[.8,.1,-4.1]],.1,M);
 for(const s of [-1,1]){mesh(plate([[s*1.2,.3,2.6],[s*2.3,2.3,4.6],[s*2.4,2.3,5.4],[s*1.35,.3,5.3]],.14),M,g);u.burn.push(nozzle(g,s*.62,0,5.7,.5));u.plumes.push(plume(g,s*.62,0,6,.48,[1,.18,.08],[1,.35,.2]));mesh(new THREE.BoxGeometry(.06,.06,2.2),hdr(1,.07,.03,5),g,s*3.9,-.05,1.9).rotation.y=s*-.57;}
 g.scale.setScalar(1.55);return g;
}
// VULTURE: a flying-wing carrier with three exposed reactor cores.
export function createBoss(){
 const g=new THREE.Group(),u=g.userData={plumes:[],burn:[],cores:[]},M=mats.boss;
 mesh(hull([[-20,.3,.2],[-15,3.6,1.5,.1,0,2.4],[-6,6.8,2.9,.3,0,2.6],[4,7.2,2.7,.2,0,3],[11,5.6,1.6,0,0,3]],40),M,g);
 both(g,[[4.5,.3,-14],[17,.1,-3],[44,-.6,13],[43,-.6,16.5],[26,-.2,10.5],[15,0,13],[4.5,.2,11]],2.6,M);both(g,[[9,.9,3],[13,5.5,10],[14,5.5,13],[10,.9,12]],.7,M);
 mesh(hull([[-14,.1,.1,1.3],[-11,1.5,.9,1.7],[-7,1.6,1,2.5],[-3,.3,.3,3]],24),mats.glass,g);
 for(const x of [-15,-6,6,15]){const r=Math.abs(x)>10?1.5:1.9;u.burn.push(nozzle(g,x,.1,11.2,r));u.plumes.push(plume(g,x,.1,11.9,r*.95,[1,.22,.08],[1,.5,.3]));}
 for(const x of [0,-10.5,10.5]){const glow=hdr(1,.16,.05,6),c=mesh(new THREE.SphereGeometry(x?1.25:1.7,20,14),glow,g,x,x?.9:1.5,x?8.4:10.4);mesh(new THREE.TorusGeometry(x?1.5:2,.28,8,28),mats.edge,g,x,x?.9:1.5,(x?8.4:10.4)+.3);u.cores.push(c);}
 for(const s of [-1,1])for(let i=0;i<5;i++)mesh(new THREE.BoxGeometry(2.4,.12,.18),hdr(1,.09,.03,4.5),g,s*(17+i*5.2),.35-i*.12,-2.4+i*3.1).rotation.y=s*-.55;
 return g;
}
export function createCockpit(){
 const c=new THREE.Group(),m=mats.dark;
 // Glareshield, windscreen bow running down to the sills, and a tilted HUD glass with its bracket.
 const cowl=mesh(new THREE.CylinderGeometry(1.55,1.75,.9,48,1,false,0,Math.PI*2),m,c,0,-1.42,-1.95);cowl.rotation.x=Math.PI/2;cowl.scale.z=.36;
 const path=[[-2.5,-1.7,-1.2],[-2.02,-.55,-1.75],[-1.5,.5,-2.0],[-.75,1.1,-2.12],[0,1.24,-2.16],[.75,1.1,-2.12],[1.5,.5,-2.0],[2.02,-.55,-1.75],[2.5,-1.7,-1.2]].map(p=>new THREE.Vector3(...p));
 mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),72,.05,10),m,c);
 for(const s of [-1,1]){const post=mesh(new THREE.BoxGeometry(.025,.46,.05),m,c,s*.47,-.72,-1.9);post.rotation.set(-.3,0,s*.06);mesh(new THREE.PlaneGeometry(.42,.09),hdr(.05,.6,.46,1.1),c,s*.78,-.93,-1.48).rotation.x=-.5;}
 const glass=mesh(new THREE.PlaneGeometry(.94,.5),new THREE.MeshBasicMaterial({color:0x7fffd8,transparent:true,opacity:.045,depthWrite:false}),c,0,-.68,-1.9);glass.rotation.x=-.3;
 const bars=[];for(let i=0;i<8;i++)bars.push(mesh(new THREE.PlaneGeometry(.035,.16),i>5?hdr(1,.5,.15,2):hdr(.3,1,.8,1.6),c,-.175+i*.05,-.95,-1.44));
 c.userData.bars=bars;return c;
}
