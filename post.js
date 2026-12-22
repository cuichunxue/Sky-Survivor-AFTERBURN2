// HDR post pipeline: bloom pyramid, sun shafts, lens response, speed blur and filmic grade.
import * as THREE from './vendor/three.module.js';

const VS='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const pass=(uniforms,fragmentShader,extra={})=>new THREE.ShaderMaterial({uniforms,vertexShader:VS,fragmentShader,depthTest:false,depthWrite:false,...extra});

export function createPost(renderer){
 const ok=renderer.extensions.has('EXT_color_buffer_float')||renderer.extensions.has('EXT_color_buffer_half_float');
 const type=ok?THREE.HalfFloatType:THREE.UnsignedByteType,MIPS=5;
 const cam=new THREE.OrthographicCamera(-1,1,1,-1,0,1),tri=new THREE.Mesh(new THREE.BufferGeometry()),fs=new THREE.Scene();
 tri.geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));tri.geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));tri.frustumCulled=false;fs.add(tri);
 const rt=(w,h,o={})=>new THREE.WebGLRenderTarget(Math.max(2,w),Math.max(2,h),{type,depthBuffer:false,...o});
 let main=null,mips=[],shaft=null,quality=2,W=2,H=2;
 const T=()=>({value:null}),px=()=>({value:new THREE.Vector2()});
 const down=pass({t:T(),px:px(),first:{value:0}},`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float first;
  // One bad pixel must never spread through the pyramid and black out the frame.
  vec3 s(vec2 o){vec3 c=texture2D(t,vUv+o*px).rgb;return c.r+c.g+c.b>=0.?clamp(c,0.,24.):vec3(0.);}
  vec3 k(vec3 c){return first>.5?c/(1.+max(c.r,max(c.g,c.b))*.25):c;}
  void main(){vec3 c=k(s(vec2(-1.,-1.)))+k(s(vec2(1.,-1.)))+k(s(vec2(-1.,1.)))+k(s(vec2(1.,1.)));c*=.25;if(first>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.75,2.2,l);}gl_FragColor=vec4(c,1.);}`);
 const up=pass({t:T(),px:px(),amt:{value:1}},`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float amt;void main(){vec3 c=texture2D(t,vUv).rgb*4.;
  for(int i=-1;i<=1;i+=2){c+=texture2D(t,vUv+vec2(float(i),0.)*px).rgb*2.+texture2D(t,vUv+vec2(0.,float(i))*px).rgb*2.;c+=texture2D(t,vUv+vec2(float(i),1.)*px).rgb+texture2D(t,vUv+vec2(float(i),-1.)*px).rgb;}gl_FragColor=vec4(c/16.*amt,1.);}`,{blending:THREE.AdditiveBlending,transparent:true});
 const shafts=pass({t:T(),sun:px(),amt:{value:0}},`varying vec2 vUv;uniform sampler2D t;uniform vec2 sun;uniform float amt;void main(){vec2 d=(sun-vUv)/22.,u=vUv;vec3 c=vec3(0.);float w=1.;for(int i=0;i<22;i++){u+=d*.92;c+=texture2D(t,u).rgb*w;w*=.94;}gl_FragColor=vec4(c/22.*amt,1.);}`);
 const comp=pass({t:T(),b:T(),sh:T(),sun:px(),sunVis:{value:0},sunCol:{value:new THREE.Color()},asp:{value:1},speed:{value:0},hit:{value:0},slow:{value:0},dusk:{value:0},time:{value:0},fade:{value:0},bloom:{value:.85},px:px(),aa:{value:1}},
 `varying vec2 vUv;uniform sampler2D t,b,sh;uniform vec2 sun,px;uniform vec3 sunCol;uniform float sunVis,asp,speed,hit,slow,dusk,time,fade,bloom,aa;
  float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  vec3 aces(vec3 x){x=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*x;vec3 a=x*(x+.0245786)-.000090537,c=x*(.983729*x+.432951)+.238081;return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/c),0.,1.);}
  float blob(vec2 p,vec2 c,float r){return smoothstep(r,r*.72,length((p-c)*vec2(asp,1.)));}
  // Edge softening for tiers without multisampling.
  vec3 fetch(vec2 u){vec3 c=texture2D(t,u).rgb;if(aa<.5)return c;vec3 n=texture2D(t,u+vec2(0.,px.y)).rgb,s=texture2D(t,u-vec2(0.,px.y)).rgb,e=texture2D(t,u+vec2(px.x,0.)).rgb,w=texture2D(t,u-vec2(px.x,0.)).rgb;vec3 l=vec3(.3,.6,.1);float gx=dot(e-w,l),gy=dot(n-s,l),k=clamp(length(vec2(gx,gy))*2.-.15,0.,.5);vec2 q=normalize(vec2(-gy,gx)+1e-5)*px;return mix(c,(texture2D(t,u+q).rgb+texture2D(t,u-q).rgb)*.5,k);}
  void main(){vec2 c=vUv-.5;float r=length(c*vec2(asp,1.)/max(asp,1.)*1.35);vec3 col;
   float bl=(speed*.055+slow*.03+hit*.05)*smoothstep(.12,.75,r);
   if(bl>.0015){col=vec3(0.);float j=hash(vUv*437.+time)*.5;for(int i=0;i<7;i++){float k=1.-bl*(float(i)+j)/6.;vec2 u=.5+c*k;float ca=bl*.10;col+=vec3(texture2D(t,.5+c*(k+ca)).r,texture2D(t,u).g,texture2D(t,.5+c*(k-ca)).b);}col/=7.;}else col=fetch(vUv);
   vec3 bb=texture2D(b,vUv).rgb;col+=bb*bloom+texture2D(sh,vUv).rgb;
   if(sunVis>.01){vec2 sc=sun-.5;vec3 g=vec3(0.);g+=sunCol*blob(vUv,.5-sc*.45,.05)*.035;g+=vec3(.3,.7,1.)*blob(vUv,.5-sc*.8,.09)*.022;g+=vec3(1.,.5,.3)*blob(vUv,.5+sc*.4,.03)*.05;g+=vec3(.4,1.,.7)*blob(vUv,.5-sc*1.25,.16)*.012;
    vec2 q=(vUv-sun)*vec2(asp,1.);g+=sunCol*exp(-abs(q.y)*70.)*exp(-abs(q.x)*1.7)*.16;g+=sunCol*exp(-length(q)*5.)*.14;col+=g*sunVis;}
   if(!(col.r+col.g+col.b>=0.))col=vec3(0.);col*=1.-smoothstep(.45,1.15,r)*.5;
   col=aces(col*1.12);
   float l=dot(col,vec3(.2126,.7152,.0722));col=mix(vec3(l),col,1.13-slow*.45-hit*.3);
   col=mix(col,col*vec3(.90,1.0,1.10)+vec3(0.,.004,.012),smoothstep(.45,0.,l)*(1.-dusk*.3));col=mix(col,col*vec3(1.05,1.,.93),smoothstep(.35,1.,l));
   col+=vec3(.5,.05,.01)*hit*smoothstep(.3,.95,r);
   col=mix(col*12.92,1.055*pow(max(col,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,col));
   col+=(hash(vUv*vec2(1231.,917.)+fract(time)*7.)-.5)*.022;gl_FragColor=vec4(col*(1.-fade),1.);}`);
 const black=new THREE.DataTexture(new Uint8Array([0,0,0,255]),1,1);black.needsUpdate=true;
 const run=(mat,target)=>{tri.material=mat;renderer.setRenderTarget(target);renderer.render(fs,cam);};
 function build(){
  for(const r of [main,shaft,...mips])r?.dispose();mips=[];
  main=rt(W,H,{depthBuffer:true,samples:quality>1?4:0});let w=W>>1,h=H>>1;for(let i=0;i<MIPS;i++){mips.push(rt(w,h));w>>=1;h>>=1;}shaft=quality>0?rt(W>>2,H>>2):null;
 }
 const sp=new THREE.Vector3();
 return {
  u:comp.uniforms,
  resize(w,h,q){if(w===W&&h===H&&q===quality&&main)return;W=w;H=h;quality=q;build();},
  render(scene,camera,sunDir,sunCol){
   const auto=renderer.autoClear;renderer.setRenderTarget(main);renderer.clear();renderer.render(scene,camera);renderer.autoClear=false;
   let src=main;for(let i=0;i<MIPS;i++){down.uniforms.t.value=src.texture;down.uniforms.px.value.set(.5/mips[i].width,.5/mips[i].height);down.uniforms.first.value=i?0:1;run(down,mips[i]);src=mips[i];}
   sp.copy(sunDir).multiplyScalar(5000).add(camera.position).project(camera);const sx=sp.x*.5+.5,sy=sp.y*.5+.5,vis=sp.z<1?Math.max(0,1-Math.max(0,Math.abs(sx-.5)-.5,Math.abs(sy-.5)-.5)*2.5):0;
   if(shaft){shafts.uniforms.t.value=mips[1].texture;shafts.uniforms.sun.value.set(sx,sy);shafts.uniforms.amt.value=vis*.5;run(shafts,shaft);}
   for(let i=MIPS-1;i>0;i--){up.uniforms.t.value=mips[i].texture;up.uniforms.px.value.set(1/mips[i].width,1/mips[i].height);up.uniforms.amt.value=.82;run(up,mips[i-1]);}
   const c=comp.uniforms;c.t.value=main.texture;c.b.value=mips[0].texture;c.sh.value=shaft?shaft.texture:black;c.sun.value.set(sx,sy);c.sunVis.value=vis;c.sunCol.value.copy(sunCol);c.asp.value=W/H;c.px.value.set(1/W,1/H);c.aa.value=quality>1?0:1;run(comp,null);
   renderer.autoClear=auto;
  }};
}
