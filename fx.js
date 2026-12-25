// Pooled effects: noise-eroded point particles, ribbon trails and shockwave rings.
import * as THREE from './vendor/three.module.js';
import {atmos} from './world.js';

const VERT=`attribute float size,alpha,age;attribute vec3 tint;uniform float scale;varying float vA,vG,vS;varying vec3 vT;varying vec2 vR;
void main(){vA=alpha;vT=tint;vG=age;vS=fract(float(gl_VertexID)*.61803);float r=vS*6.28+age*(vS-.5)*2.2;vR=vec2(cos(r),sin(r));vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;float px=size*scale/max(-mv.z,.1);
 // Puffs dissolve before they can fill the lens.
 vA*=smoothstep(1.,.35,px/(scale*.9));gl_PointSize=alpha<=0.?0.:min(px,460.);if(alpha<=0.)gl_Position=vec4(2.,2.,2.,1.);}`;
const HEAD='uniform sampler2D uNoise;varying float vA,vG,vS;varying vec3 vT;varying vec2 vR;';
const ADD=HEAD+`void main(){vec2 p=(gl_PointCoord-.5)*2.;float d=length(p);if(d>1.)discard;vec2 q=vec2(p.x*vR.x-p.y*vR.y,p.x*vR.y+p.y*vR.x);float n=texture2D(uNoise,q*.16+vS*5.).g;
 float core=exp(-d*d*3.4)*smoothstep(1.,.7,d);core*=mix(1.,smoothstep(.15,.8,n+(1.-vG)*.55),.75);gl_FragColor=vec4(vT*mix(vec3(1.),vec3(1.,.42,.16),vG*vG)*core*2.6,vA);}`;
const SMOKE=HEAD+`uniform vec3 uSunCol,uHorizon,uZenith;void main(){vec2 p=(gl_PointCoord-.5)*2.;float d=length(p);if(d>1.)discard;vec2 q=vec2(p.x*vR.x-p.y*vR.y,p.x*vR.y+p.y*vR.x);float n=texture2D(uNoise,q*.17+vS*5.).r,m=texture2D(uNoise,q*.42+vS*3.).g;
 float a=smoothstep(1.,.2,d+(n-.5)*1.05+(m-.5)*.35);float lit=clamp(.5-p.y*.45+(n-.5)*.7,0.,1.);gl_FragColor=vec4(vT*(uHorizon*.55+uZenith*.4+uSunCol*lit*.75),vA*a);}`;

export class Particles{
 constructor(max,additive){
  this.max=max;this.cursor=0;this.active=0;const f=n=>new Float32Array(max*n);
  Object.assign(this,{pos:f(3),tint:f(3),vel:f(3),size:f(1),alpha:f(1),age:f(1),life:f(1),maxLife:f(1),size0:f(1),grow:f(1),alpha0:f(1),drag:f(1),gravity:f(1)});
  const g=new THREE.BufferGeometry();this.attrs=[['position',this.pos,3],['size',this.size,1],['alpha',this.alpha,1],['age',this.age,1],['tint',this.tint,3]].map(([n,a,k])=>{const b=new THREE.BufferAttribute(a,k).setUsage(THREE.DynamicDrawUsage);g.setAttribute(n,b);return b;});
  this.material=new THREE.ShaderMaterial({uniforms:{...atmos,scale:{value:400}},vertexShader:VERT,fragmentShader:additive?ADD:SMOKE,transparent:true,depthWrite:false,blending:additive?THREE.AdditiveBlending:THREE.NormalBlending});
  this.points=new THREE.Points(g,this.material);this.points.frustumCulled=false;this.points.renderOrder=additive?5:4;
 }
 spawn(x,y,z,vx,vy,vz,life,size,grow,r,g,b,alpha=1,drag=0,gravity=0){
  const i=this.cursor,k=i*3;this.cursor=(i+1)%this.max;
  this.pos[k]=x;this.pos[k+1]=y;this.pos[k+2]=z;this.vel[k]=vx;this.vel[k+1]=vy;this.vel[k+2]=vz;this.tint[k]=r;this.tint[k+1]=g;this.tint[k+2]=b;
  this.life[i]=this.maxLife[i]=life;this.size[i]=this.size0[i]=size;this.grow[i]=grow;this.alpha0[i]=alpha;this.alpha[i]=0;this.age[i]=0;this.drag[i]=drag;this.gravity[i]=gravity;this.active=1;
 }
 update(dt){
  if(!this.active)return;let alive=0;const P=this.pos,V=this.vel;
  for(let i=0;i<this.max;i++){
   if(this.life[i]<=0)continue;const l=this.life[i]-=dt;if(l<=0){this.alpha[i]=0;continue;}alive++;
   const k=i*3,e=this.drag[i]?Math.exp(-this.drag[i]*dt):1;V[k]*=e;V[k+1]=V[k+1]*e-this.gravity[i]*dt;V[k+2]*=e;P[k]+=V[k]*dt;P[k+1]+=V[k+1]*dt;P[k+2]+=V[k+2]*dt;
   const t=1-l/this.maxLife[i];this.age[i]=t;this.size[i]=this.size0[i]*(1+this.grow[i]*Math.sqrt(t));this.alpha[i]=this.alpha0[i]*Math.min(1,t*14+.25)*(1-t)*(1-t*.3);
  }
  for(const a of this.attrs)a.needsUpdate=true;if(!alive)this.active=0;
 }
 clear(){this.life.fill(0);this.alpha.fill(0);for(const a of this.attrs)a.needsUpdate=true;}
}

// Camera-facing ribbon. Points carry an age, so length is measured in time rather than frames.
export class Ribbon{
 constructor(scene,{points=48,life=.8,width=.2,grow=1,color=[1,1,1],alpha=.5,additive=false}={}){
  Object.assign(this,{n:points,life,width,grow,alpha,pts:[],gap:life/points,acc:0});
  this.pos=new Float32Array(points*6);this.a=new Float32Array(points*2);const uv=new Float32Array(points*2),idx=[];for(let i=0;i<points;i++){uv[i*2]=-1;uv[i*2+1]=1;if(i<points-1){const k=i*2;idx.push(k,k+1,k+2,k+1,k+3,k+2);}}
  const g=this.geo=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(this.pos,3).setUsage(THREE.DynamicDrawUsage));g.setAttribute('al',new THREE.BufferAttribute(this.a,1).setUsage(THREE.DynamicDrawUsage));g.setAttribute('sd',new THREE.BufferAttribute(uv,1));g.setIndex(idx);
  this.mesh=new THREE.Mesh(g,new THREE.ShaderMaterial({uniforms:{...atmos,tint:{value:new THREE.Vector3(...color)}},transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,
   vertexShader:'attribute float al,sd;varying float vA,vS;void main(){vA=al;vS=sd;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
   fragmentShader:`varying float vA,vS;uniform vec3 tint,uHorizon,uSunCol;void main(){float e=max(1.-vS*vS,0.);gl_FragColor=vec4(${additive?'tint':'tint*(uHorizon*.6+uSunCol*.6)'},vA*e*sqrt(e));}`}));
  this.mesh.frustumCulled=false;this.mesh.renderOrder=4;scene.add(this.mesh);
 }
 push(x,y,z,strength=1){this.head=[x,y,z,strength];}
 update(dt,cam){
  for(const p of this.pts)p[4]+=dt;while(this.pts.length&&this.pts[this.pts.length-1][4]>this.life)this.pts.pop();
  this.acc+=dt;if(this.head&&(this.acc>=this.gap||!this.pts.length)){this.acc=0;this.pts.unshift([...this.head,0]);if(this.pts.length>this.n)this.pts.pop();}else if(this.head&&this.pts.length)this.pts[0]=[...this.head,0];
  this.head=null;const P=this.pts,m=P.length;this.mesh.visible=m>1;if(m<2)return;
  for(let i=0;i<m;i++){const p=P[i],q=P[Math.min(m-1,i+1)],o=P[Math.max(0,i-1)];const dx=o[0]-q[0],dy=o[1]-q[1],dz=o[2]-q[2],vx=cam.x-p[0],vy=cam.y-p[1],vz=cam.z-p[2];let sx=dy*vz-dz*vy,sy=dz*vx-dx*vz,sz=dx*vy-dy*vx;const l=Math.hypot(sx,sy,sz)||1,t=p[4]/this.life,w=this.width*(1+this.grow*t)/l;sx*=w;sy*=w;sz*=w;
   const k=i*6;this.pos[k]=p[0]-sx;this.pos[k+1]=p[1]-sy;this.pos[k+2]=p[2]-sz;this.pos[k+3]=p[0]+sx;this.pos[k+4]=p[1]+sy;this.pos[k+5]=p[2]+sz;this.a[i*2]=this.a[i*2+1]=this.alpha*p[3]*(1-t)*(1-t);}
  this.geo.setDrawRange(0,(m-1)*6);this.geo.attributes.position.needsUpdate=this.geo.attributes.al.needsUpdate=true;
 }
 clear(){this.pts.length=0;this.head=null;this.mesh.visible=false;}
}

export class Shockwaves{
 constructor(scene,count=16){this.i=0;const geo=new THREE.PlaneGeometry(2,2);
  this.pool=Array.from({length:count},()=>{const u={c:{value:new THREE.Color()},o:{value:0},w:{value:.2}},m=new THREE.Mesh(geo,new THREE.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,vertexShader:'varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec2 vU;uniform vec3 c;uniform float o,w;void main(){float r=length(vU);float a=smoothstep(1.-w,.96,r)*smoothstep(1.,.97,r);gl_FragColor=vec4(c*a*2.2,o);}'}));m.visible=false;m.renderOrder=6;scene.add(m);return {m,u,life:0,max:1,from:1,to:2,op:1,face:null};});}
 // face: 'camera' to billboard, or the direction the ring's normal should follow.
 spawn(pos,color,from,to,life,opacity=.8,face='camera',width=.22){const s=this.pool[this.i++%this.pool.length];s.m.position.copy(pos);s.u.c.value.set(color);s.u.w.value=width;Object.assign(s,{life,max:life,from,to,op:opacity,face});s.m.visible=true;if(face!=='camera')s.m.lookAt(pos.x+face.x,pos.y+face.y,pos.z+face.z);}
 update(dt,camera){for(const s of this.pool){if(!s.m.visible)continue;s.life-=dt;if(s.life<=0){s.m.visible=false;continue;}const t=1-s.life/s.max,r=s.from+(s.to-s.from)*(1-Math.pow(1-t,3));s.m.scale.setScalar(r);const near=Math.min(1,s.m.position.distanceTo(camera.position)/(r*1.4));s.u.o.value=s.op*(1-t)*(1-t)*near*near;if(s.face==='camera')s.m.quaternion.copy(camera.quaternion);}}
 clear(){for(const s of this.pool)s.m.visible=false;}
}
