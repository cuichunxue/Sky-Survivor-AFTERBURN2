// Pure flight and terrain maths, shared by rendering and collision.
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const lerp=(a,b,t)=>a+(b-a)*t;
export const damp=(a,b,k,dt)=>a+(b-a)*(1-Math.exp(-k*dt));
export const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
// Closest distance from the origin to the segment a→b (swept collision between two moving points).
export function segmentDistance(a,b){
 const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,q=dx*dx+dy*dy+dz*dz;
 const t=q?clamp(-(a.x*dx+a.y*dy+a.z*dz)/q,0,1):0;
 return Math.hypot(a.x+dx*t,a.y+dy*t,a.z+dz*t);
}
function hash(x,y){let h=Math.imul(x,374761393)+Math.imul(y,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}
export function noise2(x,y){
 const xi=Math.floor(x),yi=Math.floor(y);let u=x-xi,v=y-yi;u=u*u*(3-2*u);v=v*v*(3-2*v);
 return lerp(lerp(hash(xi,yi),hash(xi+1,yi),u),lerp(hash(xi,yi+1),hash(xi+1,yi+1),u),v)*2-1;
}
export const SEABED=-14;
// Height of an island at a world position. The mesh is built from the same function, so what you see is what you hit.
export function islandHeight(x,z,island){
 const dx=(x-island.x)/island.radius,dz=(z-island.z)/island.radius,r2=dx*dx+dz*dz;
 if(r2>=1)return SEABED;
 const s=island.seed||0,warp=noise2(dx*2.1+s,dz*2.1-s)*.16,base=clamp(1-Math.sqrt(r2)*(1+warp),0,1);
 const ridge=1-Math.abs(noise2(dx*3.1+s*1.7,dz*3.1+s)),fine=1-Math.abs(noise2(dx*7.3-s,dz*7.3+s*2)),grain=noise2(dx*17+s,dz*17);
 const peak=Math.pow(base,1.45)*(.42+.5*ridge*ridge+.16*fine*fine);
 return Math.max(SEABED,peak*island.height*1.35+(grain*9+fine*8)*Math.min(1,base*3)-13*Math.pow(1-base,3)-3);
}
