// Sky, ocean, islands, clouds and rock arches. Everything is lit by one shared atmosphere, in linear HDR.
import * as THREE from './vendor/three.module.js';
import {clamp,lerp,noise2,islandHeight} from './flight.js';

const V=THREE.Vector3,C=(r,g,b)=>new THREE.Color(r,g,b);

// ---------- generated textures ----------
function dataTexture(size,fill){
 const d=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++)fill(x,y,d,(y*size+x)*4);
 const t=new THREE.DataTexture(d,size,size);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=8;t.needsUpdate=true;return t;
}
function tileNoise(size,cells,octaves,seed){
 // Periodic value noise: lattice points wrap, so the texture repeats without a seam.
 const out=new Float32Array(size*size);let amp=1,total=0;
 for(let o=0;o<octaves;o++){
  const n=cells<<o,lat=new Float32Array(n*n);let s=seed+o*7919;for(let i=0;i<n*n;i++){s=(Math.imul(s,1664525)+1013904223)>>>0;lat[i]=s/4294967296;}
  for(let y=0;y<size;y++){const fy=y/size*n,yi=fy|0,ty=fy-yi,v=ty*ty*(3-2*ty),y1=(yi+1)%n;
   for(let x=0;x<size;x++){const fx=x/size*n,xi=fx|0,tx=fx-xi,u=tx*tx*(3-2*tx),x1=(xi+1)%n;out[y*size+x]+=amp*lerp(lerp(lat[yi*n+xi],lat[yi*n+x1],u),lerp(lat[y1*n+xi],lat[y1*n+x1],u),v);}}
  total+=amp;amp*=.5;
 }
 let lo=9,hi=-9;for(const v of out){lo=Math.min(lo,v);hi=Math.max(hi,v);}for(let i=0;i<out.length;i++)out[i]=(out[i]-lo)/(hi-lo);return out;
}
// R: broad billows, G: finer billows, B: ridges, A: grain.
export const noiseTex=(()=>{const n=256,a=tileNoise(n,4,6,11),b=tileNoise(n,12,4,71),c=tileNoise(n,6,5,137),g=tileNoise(n,64,2,293);
 return dataTexture(n,(x,y,d,i)=>{const k=y*n+x;d[i]=a[k]*255;d[i+1]=b[k]*255;d[i+2]=(1-Math.abs(c[k]*2-1))*255;d[i+3]=g[k]*255;});})();
// Tileable wave slopes (RG) and height (B), summed from directional sines. Mipmaps remove the moiré a procedural sine would show.
const waveTex=(()=>{
 const n=256,waves=[];let s=5;const rnd=()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296;
 for(let i=0;i<44;i++){const k=2+Math.pow(rnd(),1.6)*24,a=(rnd()-.5)*3+.6,kx=Math.round(Math.cos(a)*k),ky=Math.round(Math.sin(a)*k);if(!kx&&!ky)continue;waves.push([kx,ky,rnd()*6.283,Math.pow(Math.hypot(kx,ky),-1.55)]);}
 const sx=new Float32Array(n*n),sy=new Float32Array(n*n),h=new Float32Array(n*n);let m=0,mh=0;
 for(const [kx,ky,p,a] of waves)for(let y=0;y<n;y++)for(let x=0;x<n;x++){const t=6.28318*(kx*x+ky*y)/n+p,i=y*n+x,c=Math.cos(t)*a;h[i]+=Math.sin(t)*a;sx[i]+=c*kx;sy[i]+=c*ky;}
 for(let i=0;i<n*n;i++){m=Math.max(m,Math.abs(sx[i]),Math.abs(sy[i]));mh=Math.max(mh,Math.abs(h[i]));}
 return dataTexture(n,(x,y,d,i)=>{const k=y*n+x;d[i]=127.5+127.5*sx[k]/m;d[i+1]=127.5+127.5*sy[k]/m;d[i+2]=127.5+127.5*h[k]/mh;d[i+3]=255;});
})();

// ---------- atmosphere ----------
export const atmos={uSun:{value:new V(.53,.3,-.7).normalize()},uZenith:{value:C()},uHorizon:{value:C()},uGlow:{value:C()},uSunCol:{value:C()},uTime:{value:0},uNoise:{value:noiseTex}};
export const ATMOS=`uniform vec3 uSun,uZenith,uHorizon,uGlow,uSunCol;uniform float uTime;uniform sampler2D uNoise;
vec3 skyBase(vec3 d){float h=max(d.y,0.),s=max(dot(d,uSun),0.);vec3 c=mix(uHorizon,uZenith,1.-exp(-h*3.4));c=mix(c,uGlow,pow(s,3.5)*exp(-h*4.5)*.7);return c+uGlow*pow(s,28.)*.45;}
vec3 aerial(vec3 c,vec3 wp){vec3 v=wp-cameraPosition;float l=length(v);vec3 d=v/l;float f=1.-exp(-l*.000085-pow(l*.000088,3.));return mix(c,skyBase(normalize(vec3(d.x,max(d.y,.012),d.z))),f);}`;
// Gives built-in materials the shared aerial perspective plus an optional surface snippet.
export function applyAtmos(mat,{surface='',normal='',key=''}={}){
 mat.onBeforeCompile=s=>{
  Object.assign(s.uniforms,atmos);
  s.vertexShader='varying vec3 vWP,vOP,vON;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;vOP=position;vON=normal;');
  s.fragmentShader='varying vec3 vWP,vOP,vON;\n'+ATMOS+'\n'+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+surface).replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+normal).replace('#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor.rgb=aerial(gl_FragColor.rgb,vWP);');
 };
 mat.customProgramCacheKey=()=>'atmos'+key;return mat;
}
// Afternoon → golden hour → dusk.
const STOPS=[
 {zenith:C(.055,.17,.42),horizon:C(.50,.62,.72),glow:C(1.05,.70,.38),sunCol:C(1,.84,.62),sunY:.36,sun:3.6,hemi:1.0,deep:C(.004,.030,.048),shallow:C(.02,.17,.18),env:.85},
 {zenith:C(.05,.11,.30),horizon:C(.72,.46,.31),glow:C(1.7,.68,.20),sunCol:C(1,.64,.34),sunY:.17,sun:3.6,hemi:.8,deep:C(.005,.020,.040),shallow:C(.03,.12,.14),env:.8},
 {zenith:C(.026,.036,.125),horizon:C(.44,.16,.17),glow:C(1.85,.40,.10),sunCol:C(1,.40,.17),sunY:.065,sun:3.0,hemi:.62,deep:C(.005,.010,.026),shallow:C(.03,.05,.08),env:.75}];

export function createWorld(scene,renderer,random){
 const world={palette:{},time:-1};
 const sunLight=new THREE.DirectionalLight(0xffffff,3.5),hemi=new THREE.HemisphereLight(0xffffff,0x1a2a33,1),rim=new THREE.DirectionalLight(0x8fc4ff,.7);rim.position.set(-500,250,700);
 sunLight.castShadow=true;sunLight.shadow.mapSize.set(1024,1024);Object.assign(sunLight.shadow.camera,{left:-11,right:11,top:11,bottom:-11,near:20,far:140});sunLight.shadow.bias=-.0012;sunLight.shadow.normalBias=.06;
 scene.add(sunLight,sunLight.target,hemi,rim);

 // Sky dome with a lit cloud layer projected from altitude.
 const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{...atmos,uClouds:{value:1}},
  vertexShader:'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 vDir;uniform float uClouds;${ATMOS}
  float cover(vec2 p){return texture2D(uNoise,p*.11).r*.62+texture2D(uNoise,p*.29+.3).r*.27+texture2D(uNoise,p*.83).g*.13;}
  void main(){vec3 d=normalize(vDir);vec3 c=skyBase(d);float s=max(dot(d,uSun),0.);
   float star=step(.985,texture2D(uNoise,d.xz/(d.y+.4)*3.).a)*smoothstep(.25,.6,d.y)*smoothstep(.2,.05,uSun.y);c+=star*.35;
   c+=uSunCol*(pow(s,420.)*1.4+smoothstep(.99955,.9998,s)*22.);
   if(d.y>0.&&uClouds>.5){vec2 p=d.xz/(d.y+.13)*.62+vec2(uTime*.0035,0.);float n=cover(p),n2=cover(p+uSun.xz*.22);float a=smoothstep(.50,.74,n)*smoothstep(.0,.16,d.y);float lit=exp(-max(n2-.44,0.)*5.);
    vec3 cc=mix(uZenith*.9+uHorizon*.28,uSunCol*1.25+uGlow*.2,lit*.8);cc+=uGlow*pow(s,8.)*lit*1.2;c=mix(c,cc,a*.88);}
   gl_FragColor=vec4(c,1.);}`});
 const sky=new THREE.Mesh(new THREE.SphereGeometry(14500,48,24),skyMat);sky.frustumCulled=false;sky.renderOrder=-10;scene.add(sky);

 // Ocean: camera-centred polar grid (dense near, sparse far), Gerstner swell plus filtered detail slopes.
 const seg=144,rows=92,pos=[],idx=[];
 for(let j=0;j<=rows;j++){const r=j?14*Math.pow(1000,j/rows):0;for(let i=0;i<seg;i++){const a=i/seg*Math.PI*2;pos.push(Math.cos(a)*r,0,Math.sin(a)*r);}}
 for(let j=0;j<rows;j++)for(let i=0;i<seg;i++){const a=j*seg+i,b=j*seg+(i+1)%seg,c=a+seg,d=b+seg;idx.push(a,b,c,b,d,c);}
 const og=new THREE.BufferGeometry();og.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));og.setIndex(idx);
 const oceanMat=new THREE.ShaderMaterial({side:THREE.DoubleSide,uniforms:{...atmos,uWave:{value:waveTex},uDeep:{value:C()},uShallow:{value:C()},uJet:{value:new V()},uWake:{value:0}},
  vertexShader:`uniform float uTime;varying vec3 wp;varying vec3 vSw;
  void wave(vec2 d,float len,float amp,float sp,vec2 p,float k,inout vec3 o,inout vec2 sl){float w=6.28318/len,f=dot(d,p)*w-uTime*sp*w;float a=amp*k;o.y+=sin(f)*a;o.xz+=d*cos(f)*a*.7;sl+=d*cos(f)*a*w;}
  void main(){vec4 w=modelMatrix*vec4(position,1.);float l=length(w.xz-cameraPosition.xz),k=exp(-l*.0011);vec3 o=vec3(0.);vec2 sl=vec2(0.);vec2 p=w.xz;
   wave(normalize(vec2(.8,.6)),190.,1.5,17.,p,k,o,sl);wave(normalize(vec2(-.3,.95)),117.,.95,13.5,p,k,o,sl);wave(normalize(vec2(.95,-.25)),71.,.6,10.5,p,k,o,sl);wave(normalize(vec2(.35,.9)),43.,.35,8.2,p,k,o,sl);
   w.xyz+=o;wp=w.xyz;vSw=vec3(sl,o.y);gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader:`varying vec3 wp;varying vec3 vSw;uniform sampler2D uWave;uniform vec3 uDeep,uShallow,uJet;uniform float uWake;${ATMOS}
  vec3 w3(vec2 p){return texture2D(uWave,p).xyz*2.-1.;}
  void main(){vec3 ev=cameraPosition-wp;float l=length(ev);vec3 v=ev/l;vec2 p=wp.xz;float far=smoothstep(200.,5200.,l);
   // Warping the lookups and fading each layer before its tile gets small keeps repetition out of banked views.
   vec4 wn=texture2D(uNoise,p*.0007),wm=texture2D(uNoise,p*.00019+.3);vec2 q0=p+(wn.rg-.5)*64.;float nearB=1.-smoothstep(350.,2100.,l),nearC=1.-smoothstep(110.,720.,l),calm=.45+1.1*smoothstep(.3,.7,wm.g*.6+wn.b*.4);
   vec3 a=w3(q0*.0021+uTime*vec2(.004,.0025)),b=w3(vec2(q0.x*.8-q0.y*.6,q0.x*.6+q0.y*.8)*.0083-uTime*vec2(.009,.004)),c=w3(vec2(p.x*.4+p.y*.917,p.y*.4-p.x*.917)*.031+uTime*vec2(.017,.012)),e=w3(p*.00041+3.);
   vec2 sl=vSw.xy+(a.xy*.15+b.xy*.19*nearB)*calm+c.xy*.19*nearC;
   vec3 n=normalize(vec3(-sl.x,1.,-sl.y));float nv=max(dot(n,v),.02);float f=.02+.98*pow(1.-nv,5.);f*=1.-far*.35;
   vec3 r=reflect(-v,n);r.y=abs(r.y)+.015;vec3 col=skyBase(normalize(r))*f;
   float hgt=vSw.z*.22+a.z*.25+b.z*.2*nearB;float gust=smoothstep(-.7,.9,e.z);
   vec3 body=uDeep*(.75+gust*.5)+uShallow*(.16+max(hgt,0.)*.55)*(.35+.65*pow(max(dot(-v,uSun),0.),2.));col+=body*(1.-f);
   float nh=max(dot(n,normalize(v+uSun)),0.);float q=mix(620.,110.,far);col+=uSunCol*pow(nh,q)*q*.017*(.25+.75*pow(1.-max(dot(v,normalize(v+uSun)),0.),2.))*1.15;
   float foam=smoothstep(.62,.95,hgt+texture2D(uNoise,p*.013).g*.42)*texture2D(uNoise,p*.05+uTime*.01).b*(1.-far);
   // Ground-effect wake: the jet tears a white track when it skims the surface.
   vec2 jd=p-uJet.xz;float wk=uWake*smoothstep(-6.,10.,jd.y)*exp(-max(jd.y,0.)*.011);foam+=wk*exp(-pow((abs(jd.x)-2.-jd.y*.09)/(2.+jd.y*.035),2.))*(.55+.9*texture2D(uNoise,p*.09).g);
   col=mix(col,(uHorizon*.55+uSunCol*.5),clamp(foam,0.,.92));
   gl_FragColor=vec4(aerial(col,wp),1.);}`});
 const ocean=new THREE.Mesh(og,oceanMat);ocean.frustumCulled=false;scene.add(ocean);

 // Islands: rock/forest/sand by slope and height; a translucent shoal supplies turquoise shallows and surf.
 const COUNT=22,GAP=480,islands=[],N=64;
 const terrainMat=applyAtmos(new THREE.MeshStandardMaterial({roughness:.96,metalness:0,envMapIntensity:.55}),{key:'terrain',surface:`
  {vec3 tn=normalize(vON);float slope=1.-tn.y;vec4 na=texture2D(uNoise,vWP.xz*.0045),nb=texture2D(uNoise,vWP.xz*.031),ns=texture2D(uNoise,vec2(vWP.x+vWP.z,vWP.y*1.7)*.012),nf=texture2D(uNoise,vWP.xz*.09+vWP.y*.07);
  vec3 rock=mix(vec3(.105,.088,.074),vec3(.30,.255,.21),ns.b*.6+nb.r*.15+nf.g*.25);vec3 green=mix(vec3(.018,.042,.016),vec3(.085,.105,.032),na.r*.6+nb.g*.5);vec3 sand=vec3(.50,.40,.27);
  float gk=smoothstep(.52,.24,slope+(nb.r-.5)*.16+(nf.g-.5)*.1)*smoothstep(3.,16.,vWP.y+(na.g-.5)*10.)*smoothstep(330.,170.,vWP.y+(na.r-.5)*130.);
  vec3 tc=mix(rock,green*(.5+nf.r*.9),gk);tc=mix(sand*(.8+nb.a*.3),tc,smoothstep(5.,13.,vWP.y+(nb.r-.5)*7.));tc*=mix(.4,1.,smoothstep(0.,4.5,vWP.y));diffuseColor.rgb=tc;}`,
  normal:`{vec2 q=vWP.xz*.022;float h0=texture2D(uNoise,q).b,hx=texture2D(uNoise,q+vec2(.012,0.)).b,hy=texture2D(uNoise,q+vec2(0.,.012)).b;normal=normalize(normal+(viewMatrix*vec4((h0-hx)*2.2,0.,(h0-hy)*2.2,0.)).xyz);}`});
 const shoalMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{...atmos,uShallow:oceanMat.uniforms.uShallow},
  vertexShader:'attribute float depth;varying float vD;varying vec3 wp;void main(){vD=depth;vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
  fragmentShader:`varying float vD;varying vec3 wp;uniform vec3 uShallow;${ATMOS}
  void main(){float n=texture2D(uNoise,wp.xz*.012).g,m=texture2D(uNoise,wp.xz*.05+uTime*.012).b;float a=smoothstep(-12.5,1.,vD);float surf=smoothstep(.55,.95,sin(vD*1.5+uTime*1.1+n*5.)*.5+.5)*smoothstep(-8.,-1.5,vD)+smoothstep(-2.6,-.2,vD);
   vec3 c=uShallow*1.5+uHorizon*.05;c=mix(c,uHorizon*.6+uSunCol*.45,clamp(surf*(.35+m*.8),0.,.95));gl_FragColor=vec4(aerial(c,wp),a*(.5+clamp(surf,0.,1.)*.45));}`});
 for(let k=0;k<COUNT;k++){
  const radius=200+random()*430,island={x:(k%2?-1:1)*(310+radius+Math.pow(random(),1.5)*1300),z:-k*GAP+600,radius,height:110+random()*250,seed:random()*90};
  const g=new THREE.PlaneGeometry(radius*2,radius*2,N,N);g.rotateX(-Math.PI/2);const p=g.attributes.position,depth=new Float32Array(p.count);
  for(let i=0;i<p.count;i++){depth[i]=islandHeight(p.getX(i)+island.x,p.getZ(i)+island.z,island);p.setY(i,depth[i]);}
  g.computeVertexNormals();island.mesh=new THREE.Mesh(g,terrainMat);
  const sg=new THREE.PlaneGeometry(radius*2,radius*2,N,N);sg.rotateX(-Math.PI/2);sg.setAttribute('depth',new THREE.BufferAttribute(depth,1));
  const shoal=new THREE.Mesh(sg,shoalMat);shoal.position.y=1.6;shoal.renderOrder=1;island.mesh.add(shoal);
  island.mesh.position.set(island.x,0,island.z);scene.add(island.mesh);islands.push(island);
 }

 // Rock arches for the strait run.
 const ARCH_R=96,ARCH_T=25,arches=[];
 for(let i=0;i<6;i++){
  const g=new THREE.TorusGeometry(ARCH_R,ARCH_T,26,72,Math.PI*1.12);g.rotateZ(-Math.PI*.06);const p=g.attributes.position;
  for(let j=0;j<p.count;j++){const x=p.getX(j),y=p.getY(j),z=p.getZ(j),a=Math.atan2(y,x),cx=Math.cos(a)*ARCH_R,cy=Math.sin(a)*ARCH_R,rr=1+noise2(a*5+i*9,z*.05+3)*.26+noise2(a*13+i,(x+z)*.09)*.13+(1-Math.sin(clamp(a,0,3.14)))*.42;p.setXYZ(j,cx+(x-cx)*rr,cy+(y-cy)*rr,z*rr*1.35);}
  g.computeVertexNormals();const m=new THREE.Mesh(g,terrainMat);m.visible=false;scene.add(m);arches.push({mesh:m,passed:false});
 }

 // Volumetric-looking cumulus: one instanced draw of lit, noise-eroded puffs that fade as the camera enters them.
 const CL=30,PUFFS=15,cg=new THREE.InstancedBufferGeometry(),quad=new THREE.PlaneGeometry(1,1);cg.index=quad.index;cg.attributes.position=quad.attributes.position;cg.attributes.uv=quad.attributes.uv;
 const cOff=new Float32Array(CL*PUFFS*3),cDat=new Float32Array(CL*PUFFS*4),cCen=[];
 for(let i=0;i<CL;i++){cCen.push(new V((random()-.5)*9500,560+random()*900,-i*430+800));const big=.7+random()*.9;
  for(let j=0;j<PUFFS;j++){const k=i*PUFFS+j,u=random()*2-1,h=random();cDat.set([u*330*big,(h*h*135*(1-u*u*.7))*big,(random()-.5)*210*big,(120+random()*150)*big*(1-Math.abs(u)*.45)],k*4);}}
 const cOffA=new THREE.InstancedBufferAttribute(cOff,3).setUsage(THREE.DynamicDrawUsage);cg.setAttribute('cen',cOffA);cg.setAttribute('dat',new THREE.InstancedBufferAttribute(cDat,4));cg.instanceCount=CL*PUFFS;
 const cloudMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:atmos,
  vertexShader:`attribute vec3 cen;attribute vec4 dat;varying vec2 vU;varying vec3 wp;varying float vS,vH,vF;void main(){vec3 c=cen+dat.xyz;vS=fract(dat.w*13.7+dat.x*.37);float a=vS*6.28;vec2 q=position.xy*dat.w*2.;vU=position.xy*2.;q=vec2(q.x,q.y*.82);
   vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);wp=c+rt*q.x+up*q.y;vH=clamp((dat.y+q.y+40.)/190.,0.,1.);vF=smoothstep(60.,420.,distance(c,cameraPosition));gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
  fragmentShader:`varying vec2 vU;varying vec3 wp;varying float vS,vH,vF;${ATMOS}
  void main(){float r=length(vU);vec4 n=texture2D(uNoise,vU*.17+vS*7.),m=texture2D(uNoise,vU*.4+vS*3.);float a=smoothstep(1.,.25,r+(n.r-.5)*1.1+(m.g-.5)*.4)*smoothstep(1.,.72,r);if(a<.01)discard;
   vec3 d=normalize(wp-cameraPosition);float s=max(dot(d,uSun),0.);float side=clamp(dot(normalize(vec3(vU,.6)),normalize((viewMatrix*vec4(uSun,0.)).xyz))*.5+.5,0.,1.);
   float lit=clamp(vH*.55+side*.55+(n.r-.5)*.5,0.,1.);vec3 c=mix(uZenith*.75+uHorizon*.34,uSunCol*1.15+uHorizon*.2,lit*lit);c+=uGlow*pow(s,7.)*(1.-a*.65)*1.3;
   gl_FragColor=vec4(aerial(c,wp),a*vF*.62);}`});
 const clouds=new THREE.Mesh(cg,cloudMat);clouds.frustumCulled=false;clouds.renderOrder=2;scene.add(clouds);
 const cloudWrite=()=>{for(let i=0;i<CL;i++)for(let j=0;j<PUFFS;j++)cCen[i].toArray(cOff,(i*PUFFS+j)*3);cOffA.needsUpdate=true;};cloudWrite();

 // Reflections: a few prefiltered skies made up front, so there is no hitch in flight.
 const envs=[],pm=new THREE.PMREMGenerator(renderer),es=new THREE.Scene(),eSky=new THREE.Mesh(new THREE.SphereGeometry(100,32,16),skyMat);
 const eSea=new THREE.Mesh(new THREE.CircleGeometry(99,32),new THREE.MeshBasicMaterial());eSea.rotation.x=-Math.PI/2;eSea.position.y=-6;es.add(eSky,eSea);
 const mix=(k,t)=>{const s=t*2,i=Math.min(1,s|0);return typeof STOPS[0][k]==='number'?lerp(STOPS[i][k],STOPS[i+1][k],s-i):STOPS[i][k].clone().lerp(STOPS[i+1][k],s-i);};
 world.setTime=t=>{
  if(Math.abs(t-world.time)<.0015)return;world.time=t;
  atmos.uZenith.value.copy(mix('zenith',t));atmos.uHorizon.value.copy(mix('horizon',t));atmos.uGlow.value.copy(mix('glow',t));atmos.uSunCol.value.copy(mix('sunCol',t));atmos.uSun.value.set(.5,mix('sunY',t),-.8).normalize();
  oceanMat.uniforms.uDeep.value.copy(mix('deep',t));oceanMat.uniforms.uShallow.value.copy(mix('shallow',t));
  sunLight.color.copy(atmos.uSunCol.value);sunLight.intensity=mix('sun',t);hemi.color.copy(atmos.uHorizon.value).lerp(atmos.uZenith.value,.3).multiplyScalar(1.6);hemi.groundColor.copy(oceanMat.uniforms.uDeep.value).multiplyScalar(4);hemi.intensity=mix('hemi',t);rim.intensity=.5;
  scene.environmentIntensity=mix('env',t);if(envs.length)scene.environment=envs[Math.round(t*(envs.length-1))];
 };
 for(let i=0;i<5;i++){world.setTime(i/4);eSea.material.color.copy(oceanMat.uniforms.uDeep.value).multiplyScalar(3).lerp(atmos.uHorizon.value,.12);envs.push(pm.fromScene(es,0,1,200).texture);}
 pm.dispose();world.time=-1;

 world.reset=()=>{islands.forEach((s,i)=>{s.z=-i*GAP+600;s.mesh.position.z=s.z;});cCen.forEach((c,i)=>c.z=-i*430+800);cloudWrite();arches.forEach(a=>{a.mesh.visible=false;});};
 world.update=(focus,camera,time,wake)=>{
  atmos.uTime.value=time;sky.position.copy(camera.position);ocean.position.set(camera.position.x,0,camera.position.z);oceanMat.uniforms.uJet.value.copy(focus);oceanMat.uniforms.uWake.value=wake;
  sunLight.target.position.copy(focus);sunLight.position.copy(focus).addScaledVector(atmos.uSun.value,80);
  for(const s of islands)if(s.z>focus.z+1500){s.z-=COUNT*GAP;s.mesh.position.z=s.z;}
  let dirty=false;for(const c of cCen)if(c.z>focus.z+1800){c.z-=CL*430;dirty=true;}if(dirty)cloudWrite();
 };
 world.terrainAt=(x,z)=>{let h=-14;for(const s of islands)h=Math.max(h,islandHeight(x,z,s));return h;};
 world.placeArches=(spots)=>arches.forEach((a,i)=>{const p=spots[i];a.mesh.visible=!!p;a.passed=false;if(p){a.mesh.position.set(p.x,-6,p.z);a.mesh.rotation.y=i%2?Math.PI:0;}});
 world.setQuality=q=>{skyMat.uniforms.uClouds.value=1;cg.instanceCount=CL*(q>0?PUFFS:9);sunLight.castShadow=q>0;};
 return Object.assign(world,{sunLight,islands,arches,ARCH_R,ARCH_T,sky});
}
