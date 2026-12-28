(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))t(e);new MutationObserver(e=>{for(let n of e)if(n.type===`childList`)for(let e of n.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&t(e)}).observe(document,{childList:!0,subtree:!0});function t(e){var t;if(e.ep)return;e.ep=!0;let n=(t={},e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t);fetch(e.href,n).catch(()=>{})}})();var ie=`struct View {
 eye:vec3f, time:f32, right:vec3f, fov:f32, up:vec3f, aspect:f32, back:vec3f, quality:f32,
 light:vec3f, width:f32, lx:vec3f, height:f32, ly:vec3f, frame:f32,
 jitter:vec4f, near:vec4f,
 oldEye:vec3f, oldTime:f32, oldRight:vec3f, oldFov:f32, oldUp:vec3f, oldAspect:f32, oldBack:vec3f, reset:f32,
 contacts:array<vec4f,16>,
 visor:vec4f, lens:vec4f
}
@group(0) @binding(0) var<uniform> cam:View;
const SUN=vec3f(6.6,5.0,3.35);
const PI=3.14159265;
const NEAR=.022;
// Keep the panorama's own sun aligned with the directional light.
const SKY_TURN=.4346;
fn skyUV(d:vec3f)->vec2f{
 return vec2f(SKY_TURN+atan2(d.x,-d.z)*.159155,.5-asin(clamp(d.y,-1.,1.))*.31831);
}
// Mip level whose footprint matches the width of the reflection lobe.
fn lobe(rough:f32)->f32{return clamp(8.2+1.3*log2(max(rough,.01)),0.,8.2);}
fn luma(c:vec3f)->f32{return dot(c,vec3f(.2126,.7152,.0722));}
fn hash(p:vec2f)->f32{
 var q=fract(vec3f(p.xyx)*vec3f(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
// Value noise baked once at load time; it repeats every 64 units.
@group(0) @binding(13) var noises:texture_2d<f32>;
@group(0) @binding(14) var tiled:sampler;
fn noise(p:vec2f)->f32{return textureSampleLevel(noises,tiled,p/64.,0.).r;}
fn fbm(p:vec2f)->f32{
 let r=mat2x2f(.8,.6,-.6,.8);
 let a=r*p*2.03+17.1;let b=r*a*2.01+9.2;
 return noise(p)*.54+noise(a)*.29+noise(b)*.17;
}
// Interleaved gradient noise, shifted every frame for temporal accumulation.
fn dither(p:vec2f)->f32{
 let q=p+5.588238*(cam.frame%64.);
 return fract(52.9829189*fract(dot(q,vec2f(.06711056,.00583715))));
}
const disk=array<vec2f,16>(
 vec2f(.11,.09),vec2f(-.39,.29),vec2f(.06,-.68),vec2f(.52,.67),
 vec2f(-.92,-.16),vec2f(.41,-.25),vec2f(-.15,.63),vec2f(-.39,-.74),
 vec2f(.91,.33),vec2f(-.25,-.08),vec2f(.28,-.93),vec2f(.12,.87),
 vec2f(-.79,.48),vec2f(.79,-.48),vec2f(.45,.21),vec2f(-.5,-.39)
);
// Cascade 0 follows the camera, cascade 1 covers the whole arena.
fn sunClip(p:vec3f,layer:i32)->vec3f{
 let q=vec2f(dot(p,cam.lx),dot(p,cam.ly));
 let z=.5-dot(p,cam.light)/90.;
 if(layer==0){return vec3f((q-cam.near.xy)/cam.near.z,z);}
 return vec3f(q/31.,z);
}
`,et=`@group(0) @binding(1) var lin:sampler;
@group(0) @binding(2) var depths:texture_depth_2d;
@group(0) @binding(3) var surface:texture_2d<f32>;
@group(0) @binding(4) var shadow:texture_depth_2d_array;
@group(0) @binding(5) var pcf:sampler_comparison;
@group(0) @binding(6) var src:texture_2d<f32>;
@group(0) @binding(7) var aux:texture_2d<f32>;
@group(0) @binding(8) var fogs:texture_2d<f32>;
@group(0) @binding(9) var occl:texture_2d<f32>;
@group(0) @binding(10) var panorama:texture_2d<f32>;
@group(0) @binding(11) var wrap:sampler;
@group(0) @binding(12) var motion:texture_2d<f32>;
struct Quad { @builtin(position) p:vec4f, @location(0) uv:vec2f }
@vertex fn quad(@builtin(vertex_index) i:u32)->Quad{
 let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return Quad(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
}
// The first-person equipment occupies the first 12% of the depth range.
fn meters(d:f32)->f32{return NEAR/max(.00005,1.-select(d,d/.12,d<.15)/1.00018);}
fn ray(uv:vec2f)->vec3f{
 let q=uv*2.-1.-cam.jitter.xy;
 return cam.right*q.x*cam.aspect*cam.fov-cam.up*q.y*cam.fov-cam.back;
}
fn project(p:vec3f)->vec3f{
 let r=p-cam.eye;let z=-dot(r,cam.back);
 return vec3f(vec2f(dot(r,cam.right)/cam.aspect,-dot(r,cam.up))/(cam.fov*z)*.5+.5+cam.jitter.xy*.5,z);
}
fn unoct(e:vec2f)->vec3f{
 let f=e*2.-1.;var n=vec3f(f,1.-abs(f.x)-abs(f.y));
 let t=max(-n.z,0.);n.x+=select(t,-t,n.x>=0.);n.y+=select(t,-t,n.y>=0.);
 return normalize(n);
}
struct Half { @location(0) occ:vec4f, @location(1) fog:vec4f }
fn lit(p:vec3f)->f32{
 let q=sunClip(p,0);
 if(max(abs(q.x),abs(q.y))<.98){return textureSampleCompareLevel(shadow,pcf,q.xy*vec2f(.5,-.5)+.5,0,q.z-.0002);}
 let r=sunClip(p,1);
 if(max(abs(r.x),abs(r.y))>.99){return .5;}
 return textureSampleCompareLevel(shadow,pcf,r.xy*vec2f(.5,-.5)+.5,1,r.z-.0003);
}
// Half resolution: horizon occlusion, contact shadow and volumetric light.
@fragment fn half(v:Quad)->Half{
 let size=vec2f(textureDimensions(depths));
 let pixel=vec2i(v.p.xy)*2;
 let d=textureLoad(depths,pixel,0);
 let uv=(vec2f(pixel)+.5)/size;
 let dir=ray(uv);
 let sky=d>=1.;let front=d<.15;
 let z=select(meters(d),60.,sky);
 let p=cam.eye+dir*z;
 let grain=dither(v.p.xy);
 var o:Half;
 var ao=1.;var contact=1.;
 if(!sky && z<45.){
  let s=textureLoad(surface,pixel,0);let n=unoct(s.xy);
  let radius=select(.85,.05,front);
  let reach=clamp(radius/(z*2.*cam.fov)*size.y,3.,size.y*.22);
  var sum=0.;var total=0.;
  let slices=select(2,3,cam.quality>1.5);
  for(var i=0;i<slices;i++){
   let a=(f32(i)+grain)*PI/f32(slices);let axis=vec2f(cos(a),sin(a));
   for(var side=-1.;side<2.;side+=2.){
    var peak=0.;
    for(var j=0;j<5;j++){
     let t=(f32(j)+.35+.65*fract(grain*7.13+f32(j)*.37))/5.;
     let q=vec2i(vec2f(pixel)+axis*side*max(1.5,t*t*reach));
     if(any(q<vec2i(0)) || any(vec2f(q)>=size)){continue;}
     let e=textureLoad(depths,q,0);
     if((e<.15)!=front || e>=1.){continue;}
     let w=cam.eye+ray((vec2f(q)+.5)/size)*meters(e)-p;
     let len=length(w);
     let fall=clamp(1.-len*len/(radius*radius),0.,1.);
     peak=max(peak,(dot(w,n)/max(len,1e-4)-.09)*fall);
    }
    sum+=clamp(peak,0.,1.);total+=1.;
   }
  }
  ao=clamp(1.-1.18*sum/total,0.,1.);ao=ao*ao*.25+ao*.75;
  ao=mix(mix(ao,1.,.35*s.w),1.,smoothstep(30.,45.,z));
  // Short march towards the sun closes the gap left by shadow bias.
  if(dot(n,cam.light)>0. && z<26.){
   let span=select(.10+.012*z,.03,front);
   for(var i=0;i<10;i++){
    let w=p+n*.004+cam.light*span*(f32(i)+.3+.7*grain)/10.;
    let q=project(w);
    if(any(abs(q.xy-.5)>vec2f(.5))){break;}
    let e=textureLoad(depths,vec2i(q.xy*size),0);
    if((e<.15)!=front){continue;}
    let gap=q.z-meters(e);
    if(gap>.003+.0012*z && gap<select(.09,.02,front)){contact=mix(.0,1.,f32(i)/14.);break;}
   }
   if(s.w>.5){contact=mix(contact,1.,.5);}
  }
 }
 o.occ=vec4f(ao,contact,0.,1.);
 // Height fog with drifting density, lit through the shadow cascades.
 let look=normalize(dir);let end=min(length(dir)*z,58.);
 let steps=select(select(10,16,cam.quality>.5),28,cam.quality>1.5);
 let mu=dot(look,cam.light);let g=.72;
 let phase=.27*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)+.10;
 var trans=1.;var light=vec3f(0.);
 if(!front){
  var last=0.;
  for(var i=0;i<steps;i++){
   let t=(f32(i)+grain)/f32(steps);let at=end*t*t;let len=max(end*(f32(i+1)/f32(steps))*(f32(i+1)/f32(steps))-last,0.);
   last+=len;
   let w=cam.eye+look*at;
   let drift=noise(w.xz*.21+vec2f(cam.time*.09,cam.time*.03)+w.y*.35);
   let density=(.00125*exp(-max(w.y,0.)*.07)+.0012*exp(-max(w.y,0.)*.9))*(.55+.95*drift);
   let depth=exp(-density*len);
   let shade=lit(w);
   let glow=SUN*phase*shade+vec3f(.15,.19,.225);
   light+=trans*(1.-depth)*glow;trans*=depth;
  }
 }
 o.fog=vec4f(light,trans);
 return o;
}
fn hit(p:vec3f,r:vec3f,grain:f32)->vec4f{
 let size=vec2f(textureDimensions(depths));
 var t=.06;var prev=t;
 for(var i=0;i<36;i++){
  let w=p+r*t;let q=project(w);
  if(q.z<.05 || any(abs(q.xy-.5)>vec2f(.499))){return vec4f(0.);}
  let e=textureLoad(depths,vec2i(q.xy*size),0);
  if(e>=.15 && e<1.){
   let gap=q.z-meters(e);
   if(gap>0. && gap<.12+t*.12){
    var a=prev;var b=t;
    for(var j=0;j<5;j++){
     let m=.5*(a+b);let s=project(p+r*m);
     if(s.z>meters(textureLoad(depths,vec2i(s.xy*size),0))){b=m;}else{a=m;}
    }
    let s=project(p+r*b).xy;let fade=smoothstep(.5,.38,max(abs(s.x-.5),abs(s.y-.5)));
    return vec4f(min(textureSampleLevel(src,lin,s,0.).rgb,vec3f(9.)),fade);
   }
  }
  prev=t;t+=(.05+t*.13)*(.8+.4*grain);
 }
 return vec4f(0.);
}
@fragment fn compose(v:Quad)->@location(0) vec4f{
 let pixel=vec2i(v.p.xy);let d=textureLoad(depths,pixel,0);
 let base=textureLoad(src,pixel,0).rgb;
 let z=meters(d);let front=d<.15;
 // Depth-aware upsample of the half-resolution buffers.
 let half=textureDimensions(occl);
 let c=(v.p.xy-1.)*.5;let i0=vec2i(floor(c));let f=fract(c);
 var occ=vec2f(0.);var fog=vec4f(0.);var total=0.;
 for(var j=0;j<4;j++){
  let o=vec2i(j&1,j>>1);let q=clamp(i0+o,vec2i(0),vec2i(half)-1);
  let e=textureLoad(depths,q*2,0);
  let near=select(0.,1.,(e<.15)==front && (e>=1.)==(d>=1.));
  let w=(select(1.-f.x,f.x,o.x==1)*select(1.-f.y,f.y,o.y==1)+.01)*(near/(1.+18.*abs(meters(e)-z)/z)+1e-4);
  occ+=textureLoad(occl,q,0).xy*w;fog+=textureLoad(fogs,q,0)*w;total+=w;
 }
 occ/=total;fog/=total;
 if(d>=1.){return vec4f(base*fog.a+fog.rgb,1.);}
 let ambient=textureLoad(aux,pixel,0);
 var color=max(base-ambient.rgb,vec3f(0.))*mix(1.,occ.y,.9)+ambient.rgb*occ.x;
 if(ambient.a>.02 && cam.quality>.5){
  let s=textureLoad(surface,pixel,0);
  let dir=normalize(ray(v.uv));let p=cam.eye+ray(v.uv)*z;
  let r=reflect(dir,unoct(s.xy));
  if(!front){
   let h=hit(p+unoct(s.xy)*.02,r,dither(v.p.xy));
   color+=ambient.a*h.a*(h.rgb-min(textureSampleLevel(panorama,wrap,skyUV(r),lobe(s.z)).rgb,vec3f(9.))*.35);
  }
 }
 return vec4f(max(color,vec3f(0.))*fog.a+fog.rgb,1.);
}
// Dust motes near the camera, visible only where sunlight reaches them.
struct Mote { @builtin(position) p:vec4f, @location(0) uv:vec2f, @location(1) @interpolate(flat) light:vec3f, @location(2) z:f32 }
@vertex fn moteVS(@builtin(vertex_index) k:u32,@builtin(instance_index) i:u32)->Mote{
 let s=f32(i);let cell=vec3f(9.,4.,9.);
 let seed=vec3f(hash(vec2f(s,1.3)),hash(vec2f(s,7.1)),hash(vec2f(s,3.7)));
 let q=seed*cell+vec3f(.16*sin(cam.time*.23+s),-.035*cam.time+.1*sin(cam.time*.4+s*2.),.05*cam.time+.12*cos(cam.time*.3+s));
 let w=cam.eye+(fract((q-cam.eye)/cell+.5)-.5)*cell;
 let v=project(w);
 let corner=vec2f(f32(k&1u),f32(k>>1u))*2.-1.;
 let r=(.0011+.0016*seed.x*seed.y)/(max(v.z,.3)*2.*cam.fov)+.45/cam.height;
 var o:Mote;
 o.uv=corner;o.z=v.z;
 let q2=(v.xy*2.-1.)*vec2f(1.,-1.)+corner*r*2.*vec2f(1./cam.aspect,1.);
 o.p=vec4f(q2,0.,select(1.,-1.,v.z<.35));
 let mu=max(0.,dot(normalize(w-cam.eye),cam.light));
 o.light=SUN*lit(w)*(.02+.34*pow(mu,6.))*smoothstep(4.4,2.6,v.z)*smoothstep(.35,.8,v.z);
 return o;
}
@fragment fn moteFS(o:Mote)->@location(0) vec4f{
 if(o.z>meters(textureLoad(depths,vec2i(o.p.xy),0))){discard;}
 return vec4f(o.light*pow(max(0.,1.-dot(o.uv,o.uv)),2.),0.);
}
fn ycocg(c:vec3f)->vec3f{return vec3f(dot(c,vec3f(.25,.5,.25)),dot(c,vec3f(.5,0.,-.5)),dot(c,vec3f(-.25,.5,-.25)));}
fn unycocg(c:vec3f)->vec3f{return vec3f(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
fn squash(c:vec3f)->vec3f{return c/(1.+luma(c));}
fn expand(c:vec3f)->vec3f{return c/max(.004,1.-luma(c));}
// src = current, aux = history.
@fragment fn resolve(v:Quad)->@location(0) vec4f{
 let pixel=vec2i(v.p.xy);let size=vec2f(textureDimensions(src));let top=vec2i(size)-1;
 var m1=vec3f(0.);var m2=vec3f(0.);var sum=vec3f(0.);var weight=0.;
 var closest=2.;var at=pixel;
 for(var y=-1;y<2;y++){for(var x=-1;x<2;x++){
  let q=clamp(pixel+vec2i(x,y),vec2i(0),top);
  let c=ycocg(squash(textureLoad(src,q,0).rgb));
  let o=vec2f(f32(x),f32(y))-cam.jitter.xy*size*.5;
  let w=exp(-2.1*dot(o,o));
  m1+=c;m2+=c*c;sum+=c*w;weight+=w;
  let e=textureLoad(depths,q,0);if(e<closest){closest=e;at=q;}
 }}
 let c=sum/weight;
 if(cam.reset>.5){return vec4f(expand(unycocg(c)),1.);}
 let vel=textureLoad(motion,at,0).xy;let uv=v.uv-vel;
 if(any(abs(uv-.5)>vec2f(.5))){return vec4f(expand(unycocg(c)),1.);}
 // Catmull-Rom history fetch in five bilinear taps.
 let pos=uv*size;let ctr=floor(pos-.5)+.5;let f=pos-ctr;
 let w0=f*(-.5+f*(1.-.5*f));let w1=1.+f*f*(-2.5+1.5*f);let w2=f*(.5+f*(2.-1.5*f));let w3=f*f*(-.5+.5*f);
 let w12=w1+w2;let t0=(ctr-1.)/size;let t3=(ctr+2.)/size;let t12=(ctr+w2/w12)/size;
 var h=textureSampleLevel(aux,lin,vec2f(t12.x,t0.y),0.).rgb*w12.x*w0.y+textureSampleLevel(aux,lin,vec2f(t0.x,t12.y),0.).rgb*w0.x*w12.y
  +textureSampleLevel(aux,lin,t12,0.).rgb*w12.x*w12.y+textureSampleLevel(aux,lin,vec2f(t3.x,t12.y),0.).rgb*w3.x*w12.y
  +textureSampleLevel(aux,lin,vec2f(t12.x,t3.y),0.).rgb*w12.x*w3.y;
 h/=w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y;
 let old=ycocg(squash(max(h,vec3f(0.))));
 let mean=m1/9.;let dev=sqrt(max(m2/9.-mean*mean,vec3f(0.)))*1.25+.0015;
 let e=(old-mean)/dev;let far=max(abs(e.x),max(abs(e.y),abs(e.z)));
 let kept=select(old,mean+(old-mean)/far,far>1.);
 let speed=length(vel*size);
 let k=mix(.93,.84,clamp(speed*.05,0.,1.));
 return vec4f(max(expand(unycocg(mix(c,kept,k))),vec3f(0.)),1.);
}
// Bloom pyramid: 13-tap reduction, tent expansion.
@fragment fn down(v:Quad)->@location(0) vec4f{
 let t=1./vec2f(textureDimensions(src));var c=vec3f(0.);var w=0.;
 for(var y=-1;y<2;y++){for(var x=-1;x<2;x++){
  let s=min(textureSampleLevel(src,lin,v.uv+vec2f(f32(x),f32(y))*t*1.5,0.).rgb,vec3f(24.));
  let k=1./(1.+luma(s)*.35);c+=s*k;w+=k;
 }}
 return vec4f(c/w,1.);
}
@fragment fn up(v:Quad)->@location(0) vec4f{
 let t=1./vec2f(textureDimensions(src));var c=vec3f(0.);
 for(var y=-1;y<2;y++){for(var x=-1;x<2;x++){
  c+=textureSampleLevel(src,lin,v.uv+vec2f(f32(x),f32(y))*t,0.).rgb*f32((2-abs(x))*(2-abs(y)))/16.;
 }}
 return vec4f(c,.62);
}
// AgX (Troy Sobotka), polynomial fit by Benjamin Wrensch.
fn agx(c:vec3f)->vec3f{
 let into=mat3x3f(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
 let out=mat3x3f(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
 let x=(clamp(log2(max(into*c,vec3f(1e-10))),vec3f(-12.47393),vec3f(4.026069))+12.47393)/16.5;
 let x2=x*x;let x4=x2*x2;
 var y=15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232;
 // Restrained look: a touch of contrast, warm lights and cool shade.
 let l=luma(y);
 y=pow(max(y,vec3f(0.)),vec3f(1.30))*1.06;
 y=mix(vec3f(luma(y)),y,1.13);
 y*=mix(vec3f(.975,1.,1.03),vec3f(1.02,1.,.965),smoothstep(.15,.7,l));
 return clamp(out*y,vec3f(0.),vec3f(1.));
}
// One texel that remembers how bright the view has been.
@fragment fn meter(v:Quad)->@location(0) vec4f{
 var sum=0.;var w=0.;
 for(var y=0;y<7;y++){for(var x=0;x<9;x++){
  let q=vec2f((f32(x)+.5)/9.,(f32(y)+.5)/7.);let e=(q-.5)*2.;
  let k=1.2-.45*dot(e,e);
  sum+=log(max(.003,luma(textureSampleLevel(src,lin,q,0.).rgb)))*k;w+=k;
 }}
 // Only part of the difference is corrected: shade must still read as shade.
 let goal=clamp(pow(.17/exp(sum/w),.42),.72,1.75);
 let old=textureLoad(aux,vec2i(0),0).x;
 if(cam.reset>.5 || old<=0.){return vec4f(goal);}
 let rate=select(1.3,3.2,goal<old);
 return vec4f(old+(goal-old)*(1.-exp(-rate*clamp(cam.time-cam.oldTime,0.,.2))));
}
fn bend(uv:vec2f)->vec2f{
 let a=vec2f(cam.aspect,1.);let q=(uv-.5)*a;
 return .5+(uv-.5)*(1.+cam.lens.x*4.*dot(q,q)/dot(a,a))/(1.+cam.lens.x);
}
fn tap(uv:vec2f,vel:vec2f,grain:f32)->vec3f{
 var c=textureSampleLevel(src,lin,uv,0.).rgb;
 if(dot(vel,vel)==0.){return c;}
 for(var i=0;i<6;i++){c+=textureSampleLevel(src,lin,uv+vel*((f32(i)+grain)/6.-.5),0.).rgb;}
 return c/7.;
}
// The rim of the goggles, a hand's breadth from the eye and so out of focus.
struct Rim { d:f32, q:vec2f }
fn rim(uv:vec2f)->Rim{
 let q=(uv-.5)*vec2f(cam.aspect,1.)+cam.visor.yz;
 let a=vec2f(cam.aspect*.5+.055,.54);
 let nose=.10*exp(-pow(q.x/.15,2.));
 let y=q.y+select(-.012,nose,q.y>0.);
 let r=pow(pow(abs(q.x/a.x),4.6)+pow(abs(y/a.y),3.8),.24);
 return Rim((r-1.)*.5,q);
}
@fragment fn present(v:Quad)->@location(0) vec4f{
 let size=vec2f(textureDimensions(src));let px=1./size;
 let grain=dither(v.p.xy);let helmet=cam.visor.x;
 let uv=bend(v.uv);
 var vel=textureSampleLevel(motion,lin,uv,0.).xy*cam.lens.y*.42;
 let run=length(vel*size);
 if(run<1.2 || cam.reset>.5){vel=vec2f(0.);}else{vel*=min(1.,46./run);}
 var c=tap(uv,vel,grain);
 var lo=c;var hi=c;var ring=vec3f(0.);
 if(dot(vel,vel)==0.){
  for(var i=0;i<4;i++){
   let o=vec2f(select(0.,f32(1-2*(i&1)),i<2),select(f32(1-2*(i&1)),0.,i<2));
   let s=textureSampleLevel(src,lin,uv+o*px,0.).rgb;lo=min(lo,s);hi=max(hi,s);ring+=s;
  }
  // Contrast-adaptive sharpening limited to the local range.
  c=clamp(c+(c-ring*.25)*mix(.42,.62,helmet),lo,hi);
 }
 let bloom=textureSampleLevel(aux,lin,uv,0.).rgb;
 let q=v.uv-.5;
 var x=c;
 if(helmet>0.){
  // Polycarbonate splits colours slightly, only towards the edge.
  let split=q*dot(q,q)*.0062*helmet;
  x=vec3f(textureSampleLevel(src,lin,uv+split,0.).r-textureSampleLevel(src,lin,uv,0.).r+c.r,c.g,
   textureSampleLevel(src,lin,uv-split,0.).b-textureSampleLevel(src,lin,uv,0.).b+c.b);
  x=max(x,vec3f(0.));
 }
 x=mix(x,bloom,.055);
 x*=1.-.32*dot(q,q);
 if(helmet>0.){
  let e=rim(v.uv);
  // Dust, wiped smears and fine scratches light up against the sun.
  let g=e.q;
  let smear=smoothstep(.46,.80,fbm(vec2f(g.x*2.3+g.y*1.6,g.y*6.-g.x*2.)+3.));
  let cell=g*21.;let id=floor(cell);let at=fract(cell)-.2-.6*vec2f(hash(id+4.),hash(id+9.));
  let speck=smoothstep(.085*hash(id+2.)+.02,0.,length(at))*step(.72,hash(id));
  let line=abs(noise(vec2f(g.x*3.1-g.y*5.3,g.x*1.7+g.y*1.1)*2.3)-.5);
  let scratch=smoothstep(.0035,0.,line)*smoothstep(.55,.72,noise(g*5.+31.));
  let glare=max(bloom-vec3f(.05),vec3f(0.));
  x+=glare*(.045*smear+.10*speck+.07*scratch)*helmet;
  x*=1.-.10*speck*helmet;
  // Breath condenses from the bottom up.
  let wet=cam.visor.w*smoothstep(-.12,.5,g.y+.16*(fbm(g*5.)-.5)+.12*abs(g.x));
  x=mix(x,bloom*.9+vec3f(.018,.02,.022),clamp(wet*.8,0.,.8));
  // Foam and rubber around the opening, lit by whatever lies behind it.
  var seen=vec3f(0.);
  for(var i=0;i<8;i++){seen+=textureSampleLevel(aux,lin,clamp(.5+(v.uv-.5)*.72+disk[i]*vec2f(.10,.17),vec2f(0.),vec2f(1.)),0.).rgb*.125;}
  seen=min(seen,vec3f(2.));
  let foam=.55+.5*fbm(g*46.)+.35*noise(g*150.);
  let lip=smoothstep(-.034,-.012,e.d)*(1.-smoothstep(-.012,.006,e.d));
  let shell=(mix(seen,vec3f(luma(seen)),.6)*.062+vec3f(.003,.0031,.0034))*foam*(1.-.65*smoothstep(.01,.09,e.d));
  x*=1.-.5*smoothstep(-.11,.0,e.d)*helmet;
  x+=seen*lip*.09*helmet;
  x=mix(x,shell,smoothstep(-.013,.013,e.d)*helmet);
 }
 let film=agx(x*1.62*textureLoad(occl,vec2i(0),0).x);
 return vec4f(film+(grain-.5)*(.010+.006*helmet-.006*luma(film)),1.);
}
`,V=`rgba16float`,tt=6,i=class e{device;uniform;shared;passes={};groups={};images={};views={};linear;wrap;flip=0;constructor(e,t,n){this.device=e,this.uniform=t,this.shared=n,this.linear=e.createSampler({minFilter:`linear`,magFilter:`linear`}),this.wrap=e.createSampler({minFilter:`linear`,magFilter:`linear`,mipmapFilter:`linear`,addressModeU:`repeat`})}static async create(t,n,r,i){let a=new e(t,n,r),o=t.createShaderModule({code:ie+et}),s={srcFactor:`one`,dstFactor:`one`},c={srcFactor:`src-alpha`,dstFactor:`one-minus-src-alpha`},l=async(e,n,r,i=`quad`,s=`triangle-list`)=>{a.passes[e]={bindings:n,pipe:await t.createRenderPipelineAsync({layout:`auto`,vertex:{module:o,entryPoint:i},fragment:{module:o,entryPoint:e===`mote`?`moteFS`:e,targets:r},primitive:{topology:s}})}};return await Promise.all([l(`half`,[0,2,3,4,5,13,14],[{format:`rgba8unorm`},{format:V}]),l(`compose`,[0,1,2,3,6,7,8,9,10,11],[{format:V}]),l(`mote`,[0,2,4,5],[{format:V,blend:{color:s,alpha:s}}],`moteVS`,`triangle-strip`),l(`resolve`,[0,1,2,6,7,12],[{format:V}]),l(`down`,[1,6],[{format:V}]),l(`up`,[1,6],[{format:V,blend:{color:c,alpha:s}}]),l(`meter`,[0,1,6,7],[{format:`r16float`}]),l(`present`,[0,1,6,7,9,12,13,14],[{format:i}])]),a}resize(e,t,n,r){for(let e of Object.values(this.images))e.destroy();this.images={},this.views={},this.groups={};let i=(n,r,i=e,a=t)=>{this.images[n]=this.device.createTexture({size:[Math.max(1,i),Math.max(1,a)],format:r,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}),this.views[n]=this.images[n].createView()},a=Math.ceil(e/2),o=Math.ceil(t/2);i(`color`,V),i(`ambient`,V),i(`surface`,`rgba8unorm`),i(`motion`,`rg16float`),i(`occlusion`,`rgba8unorm`,a,o),i(`fog`,V,a,o),i(`lit`,V),i(`history0`,V),i(`history1`,V);for(let n=0;n<tt;n++)i(`bloom`+n,V,e>>n+1,t>>n+1);i(`light0`,`r16float`,1,1),i(`light1`,`r16float`,1,1),this.views.depth=n,this.views.shadow=r}get targets(){return[`color`,`ambient`,`surface`,`motion`].map(e=>this.views[e])}draw(e,t,n,r,i=`clear`,a=3,o=1){let{pipe:s,bindings:c}=this.passes[t],l=t+Object.values(r),u={0:{buffer:this.uniform},1:this.linear,...this.shared,11:this.wrap};this.groups[l]??=this.device.createBindGroup({layout:s.getBindGroupLayout(0),entries:c.map(e=>({binding:e,resource:u[e]??this.views[r[e]]}))});let d=e.beginRenderPass({colorAttachments:n.map(e=>({view:typeof e==`string`?this.views[e]:e,loadOp:i,storeOp:`store`}))});d.setPipeline(s),d.setBindGroup(0,this.groups[l]),d.draw(a,o),d.end()}run(e,t,n){let r=`history`+this.flip,i=`history`+(1-this.flip);this.flip=1-this.flip;let a={2:`depth`,3:`surface`,4:`shadow`};this.draw(e,`half`,[`occlusion`,`fog`],a),this.draw(e,`compose`,[`lit`],{...a,6:`color`,7:`ambient`,8:`fog`,9:`occlusion`}),n&&this.draw(e,`mote`,[`lit`],a,`load`,4,n),this.draw(e,`resolve`,[r],{2:`depth`,6:`lit`,7:i,12:`motion`});for(let t=0;t<tt;t++)this.draw(e,`down`,[`bloom`+t],{6:t?`bloom`+(t-1):r});let o=`light`+r.at(-1);this.draw(e,`meter`,[o],{6:`bloom5`,7:`light`+i.at(-1)});for(let t=5;t>0;t--)this.draw(e,`up`,[`bloom`+(t-1)],{6:`bloom`+t},`load`);this.draw(e,`present`,[t],{6:r,7:`bloom0`,9:o,12:`motion`})}},a=`@group(0) @binding(1) var smp:sampler;
@group(0) @binding(2) var bigA:texture_2d_array<f32>;
@group(0) @binding(3) var bigB:texture_2d_array<f32>;
@group(0) @binding(4) var smallA:texture_2d_array<f32>;
@group(0) @binding(5) var smallB:texture_2d_array<f32>;
@group(0) @binding(6) var panorama:texture_2d<f32>;
@group(0) @binding(7) var probeR:texture_3d<f32>;
@group(0) @binding(8) var probeG:texture_3d<f32>;
@group(0) @binding(9) var probeB:texture_3d<f32>;
@group(0) @binding(10) var edge:sampler;
struct Influence { joints:vec4f, weights:vec4f }
@group(0) @binding(11) var<storage,read> influences:array<Influence>;
@group(0) @binding(12) var<storage,read> palette:array<mat4x4f>;
@group(1) @binding(0) var shadow:texture_depth_2d_array;
@group(1) @binding(1) var pcf:sampler_comparison;
struct Vertex {
 @builtin(vertex_index) index:u32,
 @location(0) pos:vec3f, @location(1) normal:vec3f, @location(2) uv:vec2f,
 @location(3) x:vec4f,@location(4) y:vec4f,@location(5) z:vec4f,
 @location(6) origin:vec4f,@location(7) color:vec4f,@location(8) fx:vec4f,@location(9) motion:vec4f
}
struct Output {
 @builtin(position) @invariant clip:vec4f,@location(0) wp:vec3f,@location(1) normal:vec3f,@location(2) uv:vec2f,
 @location(3) @interpolate(flat) tint:vec4f,@location(4) @interpolate(flat) info:vec4f,@location(5) @interpolate(flat) effect:vec4f,
 @location(6) local:vec3f,@location(7) @interpolate(flat) dims:vec3f,
 @location(8) @interpolate(flat) ax:vec3f,@location(9) @interpolate(flat) ay:vec3f,
 @location(10) now:vec3f,@location(11) before:vec3f,@location(12) @interpolate(flat) fade:f32,@location(13) face:vec3f
}
// Alpha-tested layers of the small atlas; -1 for opaque materials.
fn cutout(k:i32)->i32{
 switch k {case 7:{return 0;} case 8:{return 1;} case 9:{return 2;} case 27:{return 3;} case 29:{return 4;} default:{return -1;}}
}
fn wind(mat:i32,q:vec3f,v:vec3f,root:vec3f,uv:vec2f,t:f32)->vec3f{
 var p=q;
 if(mat==7 || mat==8 || mat==29){
   let g=sin(t*1.6+p.x*.95+p.z)+.4*sin(t*3.7+p.z*2.1+root.x*3.);
   p.x+=g*max(p.y-root.y,0.)*.055;p.z+=g*max(p.y-root.y,0.)*.02;
 }
 if(mat==9 || mat==27 || mat==3){
   let gust=sin(t*1.36+dot(root.xz,vec2f(.28,.09)));
   p.x+=.12*gust*pow(max(0.,v.y/15.),2.);
   if(mat!=3){
    let tip=smoothstep(.4,4.,length(v.xz));
    p.y+=tip*(.048*gust+.019*sin(3.2*t+dot(p.xz,vec2f(.84,1.5))));
   }
 }
 if(mat==26){p.x+=.054*uv.y*uv.y*sin(dot(p.xz,vec2f(1.5,.68))+t*1.6);}
 return p;
}
fn skin(i:u32,base:f32,shift:u32)->mat4x4f{
 let s=influences[i];
 let j=vec4u(s.joints)+vec4u(u32(base)+shift);
 return palette[j.x]*s.weights.x+palette[j.y]*s.weights.y+palette[j.z]*s.weights.z+palette[j.w]*s.weights.w;
}
fn vertex(v:Vertex,layer:i32)->Output{
 var o:Output;
 let mat=i32(v.x.w);
 let m=mat3x3f(v.x.xyz,v.y.xyz,v.z.xyz);
 var position=v.pos;var past=v.pos;
 var normal=v.normal;
 if(mat==18){
   let pose=skin(v.index,v.z.w,0u);
   position=(pose*vec4f(v.pos,1.)).xyz;
   normal=(pose*vec4f(normal,0.)).xyz;
   past=(skin(v.index,v.z.w,384u)*vec4f(v.pos,1.)).xyz;
 }
 let size=vec3f(length(m[0]),length(m[1]),length(m[2]));
 let norm=normalize(m*(normal/(size*size)));
 var p=wind(mat,m*position+v.origin.xyz,v.pos,v.origin.xyz,v.uv,cam.time);
 var q=wind(mat,m*past+v.origin.xyz,v.pos,v.origin.xyz,v.uv,cam.oldTime)-v.motion.xyz;
 if(mat==13){
   let t=cam.time-v.z.w;let s=cam.oldTime-v.z.w;
   p+=v.fx.xyz*t-vec3f(0,6.*t*t,0);
   q+=v.fx.xyz*s-vec3f(0,6.*s*s,0);
 }
 if(layer>=0){
   o.clip=vec4f(sunClip(p,layer),1.);
 }else{
   let rel=p-cam.eye;
   let z=-dot(rel,cam.back);
   let xy=vec2f(dot(rel,cam.right)/cam.aspect,dot(rel,cam.up))/cam.fov;
   o.clip=vec4f(xy+cam.jitter.xy*vec2f(1,-1)*z,(z-NEAR)*1.00018,z);
   o.now=vec3f(xy,z);
   let old=q-cam.oldEye;
   o.before=vec3f(vec2f(dot(old,cam.oldRight)/cam.oldAspect,dot(old,cam.oldUp))/cam.oldFov,-dot(old,cam.oldBack));
   if(v.origin.w>0.){
    // Held equipment turns with the view: carry the offset in camera space.
    let part=p-v.origin.xyz;let c=v.origin.xyz-v.motion.xyz-cam.oldEye;
    let s=vec3f(dot(c,cam.oldRight)+dot(part,cam.right),dot(c,cam.oldUp)+dot(part,cam.up),-dot(c,cam.oldBack)-dot(part,cam.back));
    o.clip.z*=.12;o.before=vec3f(s.xy/vec2f(cam.oldAspect,1.)/cam.oldFov,s.z);}
 }
 o.effect=v.fx;o.wp=p;o.normal=norm;o.uv=v.uv;o.tint=v.color;o.info=vec4f(v.x.w,v.y.w,v.z.w,v.origin.w);
 o.fade=v.motion.w;o.local=v.pos*size;o.dims=size;o.ax=m[0]/size.x;o.ay=m[1]/size.y;o.face=v.normal;
 let shift=vec2f(v.z.w,v.z.w*1.7);
 if(mat==1){o.uv=p.xz;}
 else if(mat==3){o.uv=vec2f(v.uv.x*select(1.,2.,size.x>.45),-o.local.y*.5)+shift;}
 else if(mat>=2 && mat<=6){
   let l=o.local;let f=abs(v.normal);
   var a=l.y;var b=l.x;var long=size.y;
   if(v.color.w>1.5){
     // Barrel surfaces wrap a whole number of tiles; lids map flat.
     if(f.y>.5){a=l.x;b=l.z;}else{b=v.uv.x*max(1.,round(size.x*3.14*.46))/.46;}
   }else{
     if(f.x>.5){b=l.z;}else if(f.y>.5){a=l.x;b=l.z;long=size.x;}
     let other=select(select(size.x,size.z,f.x>.5),size.z,f.y>.5);
     if(other>long){let t=a;a=b;b=t;}
   }
   // The grain follows the longest side of every board.
   o.uv=select(vec2f(a,-b),vec2f(b,-a),mat==6)*.46+shift;
 }
 return o;
}
@vertex fn vs(v:Vertex)->Output{return vertex(v,-1);}
@vertex fn nearVS(v:Vertex)->Output{return vertex(v,0);}
@vertex fn farVS(v:Vertex)->Output{return vertex(v,1);}
@fragment fn depthFS(f:Output){
 let layer=cutout(i32(f.info.x));
 if(layer>=0 && textureSampleLevel(smallA,smp,f.uv,layer,1.).a<.4){discard;}
}
// Coverage is settled here, so the lit pass shades every pixel only once.
fn covered(k:i32,uv:vec2f,ux:vec2f,uy:vec2f,fade:f32,grain:f32)->bool{
 if((fade>=0. && grain>fade && fade<1.) || (fade<0. && grain<=-fade)){return false;}
 let layer=cutout(k);
 if(layer<0){return true;}
 let lod=log2(max(length(ux),length(uy))*1024.+.001);
 let crown=k==9 || k==27;let bias=select(.75,.45,crown);
 let a=textureSampleGrad(smallA,smp,uv,layer,ux*bias,uy*bias).a;
 return a*(1.+max(0.,lod)*select(.2,.07,crown))>=select(.32,.38,crown)+.3*grain;
}
@fragment fn preFS(f:Output){
 if(!covered(i32(f.info.x),f.uv,dpdx(f.uv),dpdy(f.uv),f.fade,dither(f.clip.xy))){discard;}
}
fn skyColor(d:vec3f,lod:f32)->vec3f{return textureSampleLevel(panorama,smp,skyUV(d),lod).rgb;}

struct Lit { @location(0) color:vec4f, @location(1) ambient:vec4f, @location(2) surface:vec4f, @location(3) motion:vec2f }
fn oct(n:vec3f)->vec2f{
 let p=n.xy/(abs(n.x)+abs(n.y)+abs(n.z));
 let s=select(vec2f(-1.),vec2f(1.),p>=vec2f(0.));
 return select((1.-abs(p.yx))*s,p,n.z>=0.)*.5+.5;
}
@vertex fn skyVS(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,1.,1.);
}
@fragment fn skyFS(@builtin(position) p:vec4f)->Lit{
 let ndc=p.xy/vec2f(cam.width,cam.height)*2.-1.-cam.jitter.xy;
 let d=normalize(cam.right*ndc.x*cam.aspect*cam.fov-cam.up*ndc.y*cam.fov-cam.back);
 var o:Lit;
 o.color=vec4f(min(skyColor(d,0.),vec3f(14.)),1.);
 let z=-dot(d,cam.oldBack);
 let old=vec2f(dot(d,cam.oldRight)/cam.oldAspect,-dot(d,cam.oldUp))/(cam.oldFov*max(z,.001));
 o.motion=(ndc-old)*.5;
 o.surface=vec4f(.5,.5,1.,0.);
 return o;
}

// Baked irradiance: first-order spherical harmonics on a regular grid.
fn irradiance(p:vec3f,n:vec3f)->vec3f{
 let uvw=((p+n*.32-vec3f(-16.,.2,-22.))/vec3f(1.,.8,1.)+.5)/vec3f(33.,6.,45.);
 let a=vec4f(1.,n);
 let r=textureSampleLevel(probeR,edge,uvw,0.);let g=textureSampleLevel(probeG,edge,uvw,0.);let b=textureSampleLevel(probeB,edge,uvw,0.);
 return max(vec3f(dot(r,a),dot(g,a),dot(b,a)),vec3f(r.x,g.x,b.x)*.16);
}
fn pcss(p:vec3f,n:vec3f,phase:f32,cheap:bool,layer:i32)->f32{
 let extent=select(31.,cam.near.z,layer==0);
 let dims=vec2f(textureDimensions(shadow));
 let texel=2.*extent/dims.x;
 let q=sunClip(p+n*(texel*1.1+.004),layer);
 let uv=q.xy*vec2f(.5,-.5)+.5;
 let receiver=q.z-select(.00018,.00007,layer==0);
 let rot=mat2x2f(cos(phase),sin(phase),-sin(phase),cos(phase));
 if(cheap){
   var sum=0.;
   for(var i=0;i<6;i++){sum+=textureSampleCompareLevel(shadow,pcf,uv+rot*disk[i]*(.035/texel)/dims,layer,receiver);}
   return sum/6.;
 }
 let gradient=clamp(vec2f(dot(n,cam.lx),-dot(n,cam.ly))/max(.18,dot(n,cam.light)),vec2f(-2.5),vec2f(2.5))*texel/90.;
 var gap=0.;var hits=0.;
 let search=.24/texel;
 for(var i=0;i<12;i++){
  let offset=rot*disk[i]*search;
  let dz=receiver+dot(gradient,offset)-textureLoad(shadow,vec2i(uv*dims+offset),layer,0);
  if(dz>.0002){gap+=dz*90.;hits+=1.;}
 }
 if(hits<.5){return 1.;}
 let radius=clamp(gap/hits*.0125/texel,.8,.3/texel);
 let count=select(12,16,cam.quality>1.5);
 var sum=0.;
 for(var i=0;i<count;i++){
  let offset=rot*disk[i]*radius;
  sum+=textureSampleCompareLevel(shadow,pcf,uv+offset/dims,layer,receiver+dot(gradient,offset));
 }
 return sum/f32(count);
}
fn visibility(p:vec3f,n:vec3f,phase:f32,cheap:bool)->f32{
 let a=abs(sunClip(p,0).xy);
 let k=smoothstep(.84,.97,max(a.x,a.y));
 var s=1.;
 if(k<1.){s=pcss(p,n,phase,cheap,0);}
 if(k>0.){
  let b=abs(sunClip(p,1).xy);
  var far=.6;
  if(max(b.x,b.y)<.995){far=pcss(p,n,phase,cheap,1);}
  s=mix(s,far,k);
 }
 return s;
}
struct Tap { color:vec3f, height:f32, normal:vec2f, rough:f32, ao:f32 }
fn big(uv:vec2f,layer:i32,dx:vec2f,dy:vec2f)->Tap{
 let a=textureSampleGrad(bigA,smp,uv,layer,dx,dy);let b=textureSampleGrad(bigB,smp,uv,layer,dx,dy);
 return Tap(a.rgb,a.a,b.xy*2.-1.,b.z,b.w);
}
fn blend(a:Tap,b:Tap,k:f32)->Tap{
 return Tap(mix(a.color,b.color,k),mix(a.height,b.height,k),mix(a.normal,b.normal,k),mix(a.rough,b.rough,k),mix(a.ao,b.ao,k));
}
// Two rotated copies at unrelated scales hide the tile without blurring it.
fn varied(uv:vec2f,layer:i32,dx:vec2f,dy:vec2f,mask:f32)->Tap{
 let r=mat2x2f(.7986,.6018,-.6018,.7986)*.83;
 let a=big(uv,layer,dx,dy);
 var b=big(r*uv+.37,layer,r*dx,r*dy);
 b.normal=transpose(mat2x2f(.7986,.6018,-.6018,.7986))*b.normal;
 let k=clamp((mask-.5)*5.+(b.height-a.height)*1.4+.5,0.,1.);
 return blend(a,b,k);
}
fn over(a:Tap,b:Tap,w:f32)->Tap{
 let k=clamp((w*2.4-1.2)+(b.height-a.height)*1.1+(w-.5)*.6+.5,0.,1.)*smoothstep(0.,.12,w);
 return blend(a,b,k);
}
// Noise projected along the three object axes, for sculpted parts without UVs.
fn solid(l:vec3f,g:vec3f,s:f32)->f32{
 let w=pow(abs(g),vec3f(6.));let q=l*s;
 return (noise(q.yz)*w.x+noise(q.zx+17.)*w.y+noise(q.xy+31.)*w.z)/max(1e-4,w.x+w.y+w.z);
}
struct Paint { d:f32, thick:f32 }
fn paint(uv:vec2f,s:f32,age:f32)->Paint{
 var p=uv*2.-1.;
 p+=.05*(vec2f(noise(p*5.+s),noise(p*5.+s+31.))-.5);
 let a=atan2(p.y,p.x);let r=length(p);
 let spike=pow(.5+.5*sin(a*(9.+floor(fract(s)*5.))+s+2.2*sin(a*3.+s*2.)),5.);
 let edge=.27+.33*spike*noise(vec2f(a*3.+s,s))+.17*(fbm(p*7.+s)-.45)+.07*sin(a*3.+s);
 var d=edge-r;
 // Jittered droplets thrown outwards.
 for(var j=0;j<2;j++){
  let f=select(5.,11.,j==1);let c=floor(p*f);
  let h=hash(c+s+f32(j)*7.);let o=vec2f(hash(c+s*1.3+3.),hash(c+s*1.7+9.));
  let q=(fract(p*f)-.25-.5*o);let dir=normalize(p+.001);
  let e=vec2f(dot(q,dir)*.62,dot(q,vec2f(-dir.y,dir.x)));
  if(h>.63+r*.22 && r<.92){d=max(d,((h-.6)*.52-length(e))/f*2.);}
 }
 let col=floor(p.x*7.+s);let run=hash(vec2f(col,s));
 let line=.055*run-abs(fract(p.x*7.+s)-.5+.12*sin(p.y*9.+s))/7.*2.;
 if(p.y>0. && run>.55 && abs(p.x)<.3){d=max(d,min(line,(.2+.62*clamp(age*.68,0.,1.)*run)-p.y));}
 return Paint(d,smoothstep(0.,.11,d)*(.6+.4*noise(p*6.+s)));
}
@fragment fn fs(f:Output,@builtin(front_facing) front:bool)->Lit{
 let k=i32(f.info.x);
 var uv=f.uv;
 let p=f.wp;
 let eye=cam.eye-p;
 let v=normalize(eye);
 let dist=length(eye);
 let grain=dither(f.clip.xy);
 let dx=dpdx(p);let dy=dpdy(p);let ux=dpdx(uv);let uy=dpdy(uv);
 let geo=normalize(f.normal);
 var n=geo;
 var albedo=pow(f.tint.rgb,vec3f(2.2));
 var rough=f.info.y;
 var metal=0.;
 var ao=1.;
 var bump=vec2f(0.);
 var through=vec3f(0.);
 var glow=vec3f(0.);
 let layer=cutout(k);
 let plant=layer>=0 || k==26;
 let crown=k==9 || k==27;
 let boxy=f.tint.w>.5 && f.tint.w<1.5;
 // Distance to the nearest box edge drives both rounded corners and wear.
 var rim=1.;
 if(boxy){
  let half=f.dims*.5-abs(f.local);let g=abs(f.face);
  let e=half+g*9.;
  rim=min(e.x,min(e.y,e.z));
  let r=select(.007,.016,k==5);
  if(min(f.dims.x,min(f.dims.y,f.dims.z))>.012){
   let s=sign(f.local)*(1.-smoothstep(vec3f(0.),vec3f(r),e));
   n=normalize(n+(f.ax*s.x+f.ay*s.y+cross(f.ax,f.ay)*s.z)*.85);
  }
 }
 if(layer>=0){
  let bias=select(.75,.45,crown);
  let c=textureSampleGrad(smallA,smp,uv,layer,ux*bias,uy*bias);
  if(!front && !crown){n=-n;}
  albedo*=mix(c.rgb,vec3f(luma(c.rgb)),select(.12,.34,crown))*select(1.,1.08,crown);
  rough=.62;
  if(crown){
   let mid=normalize(vec3f(f.local.x,(f.local.y-f.dims.y*8.)*.35,f.local.z)+.001);
   n=normalize(mix(n*sign(dot(n,v)+.0001),normalize(f.ax*mid.x+vec3f(0,1,0)*mid.y+cross(f.ax,f.ay)*mid.z),.62)+vec3f(0,.18,0));
   ao=.34+.66*smoothstep(.6,3.4,length(f.local.xz));
   albedo*=mix(vec3f(.82,.80,.80),vec3f(1.18,1.02,.86),noise(p.xz*.9+f.info.z*40.));
   through=albedo*vec3f(1.05,.90,.50);
  }else{
   ao=smoothstep(-.05,.3,f.wp.y)*.6+.4;
   n=normalize(n+vec3f(0,.75,0));
   through=albedo*vec3f(1.5,1.5,.55);
  }
 }else if(k==1){
  let q=p.xz;
  let wide=fbm(q*.13+3.);let mid=fbm(q*.55+20.);let fine=noise(q*2.7);
  let trail=exp(-pow((abs(q.x+1.6*sin(q.y*.23))-4.4)/1.5,2.))+.8*exp(-pow((q.x-1.5*sin(q.y*.3))/1.25,2.));
  let gu=q*.42;let gx=dpdx(gu);let gy=dpdy(gu);
  var t=varied(gu,0,gx,gy,fine);
  let shift=v.xz/max(.35,v.y)*(t.height-.5)*.022*(1.-smoothstep(5.,11.,dist));
  if(dist<11.){t=varied(gu+shift,0,gx,gy,fine);}
  t.color=mix(t.color,vec3f(luma(t.color)),.28)*vec3f(.84,.80,.74);
  let mossy=smoothstep(.42,.72,wide*.55+mid*.5-trail*.16);
  t=over(t,varied(gu*.9+shift+.31,1,gx*.9,gy*.9,mid),mossy);
  let dirt=smoothstep(.36,.86,trail*.62+mid*.42);
  t=over(t,varied(gu*1.1+shift+.7,2,gx*1.1,gy*1.1,mid),dirt);
  let low=smoothstep(.57,.74,fbm(q*.31+71.)+trail*.09);
  t=over(t,varied(gu*.95+shift+.13,3,gx*.95,gy*.95,fine),low);
  albedo*=t.color*(.72+.56*wide);
  bump=t.normal*1.25;rough=clamp(t.rough*1.04-.12*low,.3,1.);ao=t.ao*mix(.72,1.,t.height);
  // Damp hollows; only the deepest ones hold a little water.
  let pool=smoothstep(.635,.70,fbm(q*.31+71.)+trail*.05-t.height*.09+.02*fine);
  albedo*=1.-.45*smoothstep(.55,.66,fbm(q*.31+71.)+trail*.09);
  rough=mix(rough,.07,pool);bump*=1.-.94*pool;albedo*=1.-.45*pool;ao=mix(ao,1.,pool);
 }else if(k>=2 && k<=6){
  let id=select(select(select(7,6,k==5),5,k==3),4,k==2);
  let t=big(uv,id,ux,uy);
  bump=t.normal*select(1.15,1.5,k==3);rough=t.rough;ao=t.ao;
  let q=select(vec2f(p.x+p.z,p.y),p.xz,abs(geo.y)>.6);
  let stain=fbm(q*1.3+f.info.z*9.);let speck=fbm(q*9.+4.);
  if(k==5){
   // Grey cast concrete under patchy moss instead of a uniform green wall.
   let stone=mix(vec3f(.20,.19,.17),vec3f(.33,.31,.275),speck)*(.7+.6*t.height);
   let grown=smoothstep(.34,.66,stain*.72+.3*speck+.22*(1.-smoothstep(0.,.8,p.y))+.16*max(0.,geo.y));
   albedo=mix(stone,t.color*vec3f(1.0,.92,.95),grown);
   rough=mix(.82,.93,grown);
   albedo*=mix(1.,.62,smoothstep(.5,.75,fbm(vec2f(q.x*3.4,q.y*.45)+8.))*step(abs(geo.y),.6));
  }else{
   albedo*=mix(t.color,vec3f(luma(t.color)),select(.2,0.,k==3))*(.78+.5*stain);
   if(k==3){
    albedo*=1.35*mix(vec3f(.9,.95,1.),vec3f(1.12,.98,.84),stain);
    let side=.5+.5*dot(geo,normalize(vec3f(-.6,.1,.8)));
    let green=smoothstep(.55,.95,side*.55+.42*speck+.5*(1.-smoothstep(.1,2.2,p.y)))*t.height;
    albedo=mix(albedo,vec3f(.055,.075,.022),.75*green);
   }else{
    // Silvered timber, dark water runs and pale worn arrises.
    let sun=smoothstep(.35,.75,stain*.8+.25*max(0.,geo.y)+.1);
    albedo=mix(albedo,vec3f(luma(albedo))*vec3f(1.16,1.1,1.02)*1.35,.5*sun);
    let runs=smoothstep(.5,.78,fbm(vec2f(q.x*5.,q.y*.6)+2.))*step(abs(geo.y),.6);
    albedo*=1.-.42*runs;
    if(boxy){
     let worn=1.-smoothstep(.002,.013,rim+.012*(speck-.45));
     albedo=mix(albedo,albedo*1.7+vec3f(.035,.026,.017),worn*.6);
     ao*=mix(.62,1.,smoothstep(0.,.012,rim+.5*worn*.02));
    }
   }
  }
  // Splashed soil and damp rise from the ground, broken up by noise.
  if(k!=3 || p.y<.6){
   let h=p.y+.22*(speck-.5)+.12*(stain-.5);
   let soil=1.-smoothstep(.02,.34,h);
   albedo=mix(albedo,vec3f(.052,.037,.022)*(.7+.7*speck),soil*.72);
   albedo*=1.-.22*(1.-smoothstep(.25,.7,h));
  }
  if(geo.y>.7 && p.y>.5){
   let dust=smoothstep(.42,.7,speck*.6+stain*.5);
   albedo=mix(albedo,vec3f(.10,.075,.038),.5*dust);
  }
 }else if(k==18 || (k>=30 && k<=32)){
  let id=select(5,k-24,k>=30);
  let c=textureSampleGrad(smallA,smp,uv,id,ux,uy).rgb;
  let b=textureSampleGrad(smallB,smp,uv,id,ux,uy);
  bump=b.xy*2.-1.;rough=clamp(b.z,.42,.97);ao=b.w;
  if(k==18){
   albedo*=mix(c,vec3f(luma(c)),.5)*1.55;
   let dirt=fbm(vec2f(f.local.x*7.+f.local.z*5.,f.local.y*7.)+f.info.z);
   let low=1.-smoothstep(.12,.75,p.y+.35*(dirt-.5));
   albedo=mix(albedo,vec3f(.085,.06,.036),.55*low+.16*smoothstep(.55,.7,dirt));
   rough=max(rough,.7);
  }else{albedo*=c*select(1.3,1.,k==30);}
 }else if(k==10 || k==17){
  let tile=vec2f(f32(i32(f.info.z)%4),floor(f.info.z/4.));
  let c=textureSampleGrad(smallA,smp,(uv+tile)*.25,select(9,10,k==17),ux*.25,uy*.25);
  let wear=fbm(p.xy*vec2f(3.,21.)+p.z*3.)*.6+.4*fbm((p.xy+p.zz)*34.);
  if(k==10){
   if(c.a<.5 || wear>.64){discard;}
   albedo=vec3f(.44,.40,.30)*(.55+.62*fbm(p.xy*7.+p.z*7.))*smoothstep(.66,.5,wear);
   rough=.72;
  }else{
   if(c.a<.42){discard;}
   albedo=c.rgb*(.62+.3*noise(uv*40.));rough=.8;
  }
 }else if(k==12){
  let age=select(9.,cam.time-f.effect.x,f.effect.x>0.);
  let d=paint(uv,f.info.z,age);
  if(d.d<.004*grain){discard;}
  let gx=dpdx(d.thick);let gy=dpdy(d.thick);
  let slope=(cross(dy,geo)*gx+cross(geo,dx)*gy)*sign(dot(cross(dx,dy),geo))/max(1e-9,length(cross(dx,dy)));
  n=normalize(geo-clamp(slope*.0045,vec3f(-1.2),vec3f(1.2)));
  let fresh=f.effect.x>0.;
  let grime=fbm(uv*9.+f.info.z);
  if(fresh){rough=.16+.2*(1.-d.thick);albedo*=.8+.3*d.thick;}
  else{albedo=mix(albedo,vec3f(luma(albedo)),.18)*(.42+.38*grime)*(.7+.4*d.thick);rough=.55+.3*grime;if(grime>.63){discard;}}
 }else if(k==34){
  albedo=mix(albedo,vec3f(.09,.07,.045),.35+.3*fbm(p.xz*60.));rough=.42;
 }else if(k==13){
  rough=.18;glow=albedo*.1;
 }else if(k==14){
  // Moulded rubber and coarse nylon.
  let g=fbm(uv*vec2f(90.,60.));let dust=fbm(p.xy*11.+p.z*7.);
  albedo*=.72+.5*g;rough=clamp(rough+.12*(g-.4)+.1*dust,.56,.95);albedo+=.011;
  albedo=mix(albedo,vec3f(.09,.07,.048),.16*smoothstep(.45,.72,dust));
 }else if(k==15 || k==33){
  // Anodised shell; bare metal shows through on edges and scratches.
  let g=noise(uv*vec2f(210.,34.)+f.info.z*70.);let w=fbm(uv*13.+f.info.z*50.);
  let scratch=smoothstep(.93,.99,noise(vec2f(uv.x*23.+uv.y*140.,uv.y*19.-uv.x*31.)+f.info.z*31.))*step(.5,w);
  var bare=scratch*.6;
  if(boxy){bare=max(bare,(1.-smoothstep(.0002,.0011,rim+.0012*(w-.4)))*.8);}
  if(k==33){
   metal=1.;albedo=mix(vec3f(.43,.42,.40),vec3f(.30,.285,.26),w);rough=.3+.24*w+.08*g;
   if(f.tint.r>f.tint.b*1.3){let rust=smoothstep(.38,.6,w);albedo=mix(albedo,vec3f(.13,.055,.022),rust);metal=1.-rust;rough=mix(rough,.9,rust);}
  }else{
   rough=clamp(rough*1.02+.15*(w-.4)+.05*g,.34,.8);albedo+=.006;
   metal=step(.5,bare);albedo=mix(albedo*(.85+.25*w),vec3f(.46,.45,.43),metal);
  }
 }else if(k==22){
  // Mirrored polycarbonate lens.
  metal=1.;albedo=mix(albedo*1.7,vec3f(.42,.37,.28),.25);rough=.09+.09*smoothstep(.5,.75,fbm(uv*vec2f(9.,5.)));
 }else if(k>=35 && k<=42){
  // Sculpted equipment: UV carries baked occlusion and convex edge wear.
  let l=f.local;let g=f.face;let cavity=f.uv.x;let ridge=f.uv.y;
  let px=length(dpdx(l))+length(dpdy(l));
  let broad=solid(l,g,28.);let mid=solid(l+.31,g,110.);let fine=solid(l+.7,g,420.);
  ao=cavity;var relief=0.;var depth=0.;
  let near=1.-smoothstep(.0005,.0016,px);
  if(k==35){
   // Matte anodising, rubbed to bare aluminium on the arrises.
   let bare=smoothstep(.62,.80,ridge*.62+.34*mid+.28*fine)*step(.12,ridge);
   let nick=smoothstep(.95,.99,solid(l*vec3f(1.,1.,.10)+.2,g,520.))*step(.70,broad)*.5;
   metal=max(bare,nick);
   rough=clamp(rough+.16*(broad-.5)+.10*(fine-.5),.28,.8);
   albedo=mix(albedo*(.8+.4*broad),vec3f(.50,.49,.47),metal);rough=mix(rough,.34,metal);
   relief=fine;depth=.00006;
  }else if(k==36){
   // Moulded polymer: fine grain, pale scuffs on the edges.
   relief=solid(l,g,1300.);depth=.00016;
   albedo*=.78+.44*broad;
   albedo+=vec3f(.030,.029,.027)*smoothstep(.45,.85,ridge*.7+.45*mid);
   rough=clamp(rough+.14*(mid-.5)-.10*ridge,.3,.92);
  }else if(k==37){
   metal=1.;albedo*=.75+.5*mid;rough=clamp(rough+.2*(broad-.4)+.1*fine,.2,.6);
  }else if(k==38){
   // Loader shell with dried paint and dull scuffs.
   let spot=solid(l+.011*broad,g,150.)*.72+.28*solid(l,g,390.);
   let dried=smoothstep(.80,.815,spot);let scuff=smoothstep(.55,.8,solid(l*vec3f(1.,1.,.3),g,190.));
   relief=dried*2.+.12*fine;depth=.0004;
   albedo=albedo*(.75+.45*broad)+vec3f(.022)*smoothstep(.4,.8,ridge*.8+.4*mid);
   albedo*=1.+.45*scuff;rough=clamp(rough+.14*(broad-.5)+.14*scuff,.36,.85);
   albedo=mix(albedo,vec3f(.50,.27,.012)*(.6+.6*broad),dried);rough=mix(rough,.38,dried);
  }else if(k==41){
   let chip=step(.66,ridge*.4+.5*mid+.25*fine);
   albedo=mix(albedo*(.75+.35*broad),vec3f(.03),chip);rough=mix(rough,.6,chip);
  }else{
   // Cloth: thread relief along two object directions.
   let t=(l.z+l.x*.6)*select(1500.,900.,k==40);let r=(l.y+l.x*.35)*select(1500.,900.,k==40);
   let cloth=1.-smoothstep(.0004,.0011,px);
   relief=sin(t)*sin(r)*cloth;depth=select(.00012,.0002,k==40);
   albedo*=(.72+.5*broad)*(1.+.16*relief)*(.55+.45*cavity);
   if(k==42){
    let c=solid(l+.02*mid,g,24.);let d=solid(l*vec3f(1.,1.,.8)+3.,g,31.);
    let camo=mix(mix(vec3f(.62,.68,.42),vec3f(1.25,1.08,.72),smoothstep(.47,.5,c)),vec3f(.2,.21,.17),smoothstep(.60,.625,d));
    albedo*=camo;
   }
   if(k==39){
    // Grip side of the glove is smoother and darker leather.
    albedo*=mix(1.,.62,smoothstep(.5,.62,solid(l+9.,g,17.)));
   }
   albedo+=vec3f(.020,.018,.014)*ridge;rough=clamp(rough+.1*(mid-.5),.7,.96);
  }
  let hx=dpdx(relief)*depth*near;let hy=dpdy(relief)*depth*near;
  let area=cross(dx,dy);
  let slope=(cross(dy,geo)*hx+cross(geo,dx)*hy)*sign(dot(area,geo))/max(1e-10,length(area));
  n=normalize(geo-clamp(slope,vec3f(-.5),vec3f(.5)));
  // Dust settles in recesses and on upward faces.
  let dust=(.30*(1.-cavity)+.16*max(0.,geo.y))*smoothstep(.35,.75,broad*.6+mid*.5);
  albedo=mix(albedo,vec3f(.115,.088,.055),dust*(1.-metal));rough=mix(rough,.9,dust*(1.-metal));
 }else if(k==28){
  albedo=mix(albedo,vec3f(luma(albedo)),.35)*(.1+.45*uv.x+.1*uv.y);rough=.85;
 }else if(k==26){
  if(!front){n=-n;}
  albedo*=.25+1.0*uv.y;rough=.6;n=normalize(n+vec3f(0,.8,0));
  ao=.4+.6*uv.y;through=albedo*vec3f(1.3,1.35,.4);
 }else{
  albedo*=.85+.3*fbm(p.xy*9.+p.z*9.);
  if(boxy && f.info.w<.5){
   // Painted boards chip along the arrises.
   let chip=fbm((p.xy+p.zz)*23.);
   if(chip>.56+min(.2,rim*3.)){albedo=vec3f(.12,.085,.055);rough=.9;}
  }
 }
 if(any(bump!=vec2f(0.))){
  let t=cross(dy,n)*ux.x+cross(n,dx)*uy.x;
  let bi=cross(dy,n)*ux.y+cross(n,dx)*uy.y;
  let inv=inverseSqrt(max(max(dot(t,t),dot(bi,bi)),1e-16));
  n=normalize(n+bump.x*t*inv-bump.y*bi*inv);
 }
 if(f.effect.w>.5){
   let rel=p-f.effect.xyz;
   let radius=.13+.11*fbm(p.xy*17.+p.z*9.);
   if(length(rel)<radius){
    albedo=select(vec3f(.01,.27,.58),vec3f(.78,.38,.006),f.effect.w>1.5);rough=.2;metal=0.;
   }
 }
 // Geometric specular antialiasing.
 let nx=dpdx(n);let ny=dpdy(n);
 let alpha=clamp(rough*rough+min(.18,.35*(dot(nx,nx)+dot(ny,ny))),.004,1.);
 rough=sqrt(alpha);
 let l=cam.light;
 let h=normalize(l+v);
 let nv=clamp(abs(dot(n,v)),.02,1.);
 let raw=dot(n,l);
 let nl=clamp(raw,0.,1.);
 let nh=max(dot(n,h),0.);
 let a2=alpha*alpha;
 let den=nh*nh*(a2-1.)+1.;
 let F0=mix(vec3f(.04),albedo,metal);
 let F=F0+(1.-F0)*pow(1.-clamp(dot(v,h),0.,1.),5.);
 let V=.5/max(.001,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
 let spec=F*(a2/(den*den))*V;
 let diffuse=albedo*(1.-metal);
 // Held equipment must not be darkened by the player's own shadow body.
 let vis=visibility(p+cam.light*select(0.,1.1,f.info.w>.5),select(geo,n,plant),2.*PI*grain,plant || k==28)*select(1.,smoothstep(0.,.45,f.uv.x),k>=35 && k<=42);
 // The sun term omits 1/pi because the light is given as reflected radiance.
 var color=(diffuse*(1.-F*.6)*select(nl,.25+.65*nl,plant)+spec*nl*select(1.,.35,plant))*SUN*vis;
 if(plant){
  let forward=pow(max(0.,dot(-v,l)),3.);
  color+=through*SUN*vis*(.08+.34*forward)*(1.-.6*nl);
 }
 // Baked light inside the arena; panorama above the barricades.
 let open=smoothstep(4.,13.,p.y);
 let probe=irradiance(p,n);
 let above=skyColor(n,8.5)*.52;
 var fill=mix(probe,above,open);
 if(plant){fill=mix(fill,mix(irradiance(p,-n),above,open),.35);}
 if(k==1){
  var occlusion=1.;
  for(var i=0;i<16;i++){
   let c=cam.contacts[i];let d=p.xz-c.xz;
   occlusion*=1.-c.w*max(0.,1.-c.y)*.62*pow(max(0.,1.-dot(d,d)*1.5),2.);
  }
  ao*=occlusion;
 }
 let ambient=diffuse*fill*ao;
 // Split-sum environment reflection with occlusion taken from the probes.
 let r=reflect(-v,n);
 let env=vec4f(-1.,-.0275,-.572,.022)*rough+vec4f(1.,.0425,1.04,-.04);
 let a004=min(env.x*env.x,exp2(-9.28*nv))*env.x+env.y;
 let brdf=(F0*(-1.04*a004+env.z)+(1.04*a004+env.w))*select(1.,.3,plant);
 let around=mix(irradiance(p,r),skyColor(r,8.5)*.52,open);
 let wide=skyColor(r,8.5);
 let shade=clamp(mix(vec3f(luma(around)/max(.02,luma(wide))),around/max(vec3f(.02),wide),.8),vec3f(0.),vec3f(1.));
 let mirror=min(skyColor(r,lobe(rough)),vec3f(9.))*shade*mix(.6,1.,ao);
 color+=mirror*brdf;
 var o:Lit;
 o.color=vec4f(min(color+ambient+glow,vec3f(60.)),1.);
 o.ambient=vec4f(ambient,luma(brdf)*(1.-smoothstep(.22,.42,rough)));
 o.surface=vec4f(oct(n),rough,select(0.,1.,plant));
 o.motion=vec2f(1,-1)*(f.now.xy/f.now.z-f.before.xy/max(f.before.z,.001))*.5;
 return o;
}
`,o=(e,t)=>[e[0]+t[0],e[1]+t[1],e[2]+t[2]],s=(e,t)=>[e[0]-t[0],e[1]-t[1],e[2]-t[2]],c=(e,t)=>[e[0]*t,e[1]*t,e[2]*t],l=(e,t)=>e[0]*t[0]+e[1]*t[1]+e[2]*t[2],u=(e,t)=>[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]],d=e=>Math.sqrt(l(e,e)),f=e=>c(e,1/(d(e)||1)),p=(e,t=0,n=1)=>Math.max(t,Math.min(n,e)),m=(e,t,n,r)=>e+(t-e)*(1-Math.exp(-n*r)),h=(e,t=0)=>[Math.sin(e)*Math.cos(t),Math.sin(t),-Math.cos(e)*Math.cos(t)],g=[0,1,0],_=[[1,0,0],g,[0,0,1]];function v(e,t=g){let n=f(u(e,t));return[n,u(n,e),c(e,-1)]}function y(e=0,t=0,n=0){let[r,i,a]=v(h(e,t));return[o(c(r,Math.cos(n)),c(i,Math.sin(n))),s(c(i,Math.cos(n)),c(r,Math.sin(n))),a]}function b(e,t){return o(o(c(e[0],t[0]),c(e[1],t[1])),c(e[2],t[2]))}function x(e){return()=>(e=Math.imul(1664525,e)+0x3c6ef35f>>>0)/4294967296}var S=function(e){return e[e.Box=0]=`Box`,e[e.Cylinder=1]=`Cylinder`,e[e.Sphere=2]=`Sphere`,e[e.Card=3]=`Card`,e[e.Fern=4]=`Fern`,e[e.Grass=5]=`Grass`,e[e.Sprig=6]=`Sprig`,e[e.Pod=7]=`Pod`,e[e.Athlete=8]=`Athlete`,e[e.Blade=9]=`Blade`,e[e.Litter=10]=`Litter`,e[e.FirWood=11]=`FirWood`,e[e.FirLeaf=12]=`FirLeaf`,e[e.FirWoodLow=13]=`FirWoodLow`,e[e.FirLeafLow=14]=`FirLeafLow`,e[e.SpruceWood=15]=`SpruceWood`,e[e.SpruceLeaf=16]=`SpruceLeaf`,e[e.SpruceWoodLow=17]=`SpruceWoodLow`,e[e.SpruceLeafLow=18]=`SpruceLeafLow`,e[e.Rock=19]=`Rock`,e[e.RockB=20]=`RockB`,e[e.RockC=21]=`RockC`,e[e.Branch=22]=`Branch`,e[e.BranchB=23]=`BranchB`,e[e.BranchC=24]=`BranchC`,e[e.Debris=25]=`Debris`,e[e.DebrisB=26]=`DebrisB`,e[e.FernWide=27]=`FernWide`,e[e.FernSmall=28]=`FernSmall`,e[e.DryGrass=29]=`DryGrass`,e[e.DryGrassSmall=30]=`DryGrassSmall`,e[e.GunMetal=31]=`GunMetal`,e[e.GunMetalFar=32]=`GunMetalFar`,e[e.GunRubber=33]=`GunRubber`,e[e.GunRubberFar=34]=`GunRubberFar`,e[e.GunSteel=35]=`GunSteel`,e[e.GunSteelFar=36]=`GunSteelFar`,e[e.GunAccent=37]=`GunAccent`,e[e.GunAccentFar=38]=`GunAccentFar`,e[e.GunLoader=39]=`GunLoader`,e[e.GunLoaderFar=40]=`GunLoaderFar`,e[e.HandRight=41]=`HandRight`,e[e.HandRightFar=42]=`HandRightFar`,e[e.GuardRight=43]=`GuardRight`,e[e.GuardRightFar=44]=`GuardRightFar`,e[e.HandLeft=45]=`HandLeft`,e[e.HandLeftFar=46]=`HandLeftFar`,e[e.GuardLeft=47]=`GuardLeft`,e[e.GuardLeftFar=48]=`GuardLeftFar`,e[e.HandOpen=49]=`HandOpen`,e[e.HandOpenFar=50]=`HandOpenFar`,e[e.GuardOpen=51]=`GuardOpen`,e[e.GuardOpenFar=52]=`GuardOpenFar`,e[e.Helmet=53]=`Helmet`,e[e.HelmetFar=54]=`HelmetFar`,e[e.HelmetLens=55]=`HelmetLens`,e[e.HelmetLensFar=56]=`HelmetLensFar`,e[e.HelmetSeal=57]=`HelmetSeal`,e[e.HelmetSealFar=58]=`HelmetSealFar`,e[e.HelmetBadge=59]=`HelmetBadge`,e[e.HelmetBadgeFar=60]=`HelmetBadgeFar`,e[e.Pods=61]=`Pods`,e[e.PodsFar=62]=`PodsFar`,e[e.Harness=63]=`Harness`,e[e.HarnessFar=64]=`HarnessFar`,e[e.Armband=65]=`Armband`,e[e.ArmbandFar=66]=`ArmbandFar`,e[e.Sleeve=67]=`Sleeve`,e[e.Gauntlet=68]=`Gauntlet`,e[e.Cuff=69]=`Cuff`,e[e.Piping=70]=`Piping`,e[e.PodTube=71]=`PodTube`,e}({}),C=class{items=[];view=!1;bones=[];put(e,t,n,r,i=0,a=_,o=.76,s=0,l=!0,u=120){let d=[...c(a[0],n[0]),i,...c(a[1],n[1]),o,...c(a[2],n[2]),s,...t,+this.view,(r>>16)/255,(r>>8&255)/255,(r&255)/255,e===0?1:e===1?2:0,0,0,0,0,0,0,0,1],f={shape:e,p:t,r:Math.max(...n)*(e>=4?1.3:.88),data:d,shadow:l&&!this.view,range:u};return this.items.push(f),f}beam(e,t,n,r,i=0,a=n,l=.7,p=1){let m=f(s(t,e)),h=f(u(m,Math.abs(m[1])>.99?[0,0,1]:g));return this.put(p,c(o(e,t),.5),[n,d(s(t,e)),a],r,i,[h,m,u(h,m)],l)}};function w(e,t,n,r={v:[],i:[]}){let i=r.v.length/8;for(let a=0;a<=t;a++)for(let o=0;o<=e;o++){r.v.push(...n(o/e,a/t));let s=i+a*(e+1)+o;o<e&&a<t&&r.i.push(s,s+1,s+e+1,s+1,s+e+2,s+e+1)}return r}function T(e){return{vertices:new Float32Array(e.v),indices:new Uint32Array(e.i)}}function E(e=!1){let t={v:[],i:[]};for(let n of e?[[0,0,1]]:[[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]]){let r=u(n[1]?[0,0,-1]:g,n),i=u(n,r);w(1,1,(t,a)=>[...o(c(n,e?0:.5),o(c(r,t-.5),c(i,.5-a))),...n,t,a],t)}return T(t)}function D(e){let t=e===0,n=[[0,-.5,0,-1],[.48,-.5,0,-1],[.5,-.48,1,0],[.5,.48,1,0],[.48,.5,0,1],[0,.5,0,1]];return T(w(t?20:18,t?5:12,(r,i)=>{let a=r*Math.PI*2,o=Math.sin(a),s=Math.cos(a),c=(i-.5)*Math.PI,[l,u,d,p]=t?n[Math.round(i*5)]:[.5*Math.cos(c),.5*Math.sin(c),Math.cos(c),Math.sin(c)],m=e===2?1+.32*u:1;return[o*l*m,u,s*l*m,...f([o*d,p,s*d]),r,1-i]}))}async function O(e){let t=new Float32Array(await(await fetch(`assets/`+e+`.mesh`)).arrayBuffer()),n=1+8*t[0];return{vertices:t.slice(1,n),indices:new Uint32Array(t.slice(n))}}async function k(){let{vertices:e,indices:t}=await O(`grass_medium_0111`),n={v:[],i:[]},r=x(714);for(let i=0;i<10;i++){let i=r()*6.28,a=(r()-.5)*.105,o=(r()-.5)*.105,s=.52+r()*.67,c=n.v.length/8;for(let t=0;t<e.length;t+=8){let[r,c,l,u,d,f,p,m]=e.subarray(t,t+8);n.v.push(r*Math.cos(i)+l*Math.sin(i)+a,c*s,l*Math.cos(i)-r*Math.sin(i)+o,u,d,f,p,m)}for(let e of t)n.i.push(c+e)}return T(n)}async function A(){return Promise.all([E(),D(0),D(1),E(!0),O(`fern_022`),O(`grass_medium_014`),k(),D(2),O(`athlete`),...function(){let e={v:[],i:[]},t=x(38);for(let n=0;n<52;n++){let n=t()*6.28,r=t()-.5,i=t()-.5,a=.26+t()*.74,o=.04+t()*.32,s=.007+t()*.008;w(1,3,(e,t)=>{let c=o*t*t;return[r+c*Math.sin(n)+(e-.5)*s*(1.05-t)*Math.cos(n),t*a,i+c*Math.cos(n)-(e-.5)*s*(1.05-t)*Math.sin(n),Math.sin(n),.5+t,Math.cos(n),e,t]},e)}let n={v:[],i:[]};for(let e=0;e<64;e++){let r=t()*Math.PI*2,i=t()-.5,a=t()-.5,o=t()*.008,s=e%5==0,c=s?.003:.008+t()*.01,l=s?.066+t()*.094:.025+t()*.04,u=Math.cos(r),d=Math.sin(r),f=t();w(2,2,(e,t)=>{let n=(t-.5)*l,r=(e-.5)*c*(s?1:1-.93*Math.abs(t*2-1)),p=s?.004:Math.abs(e-.5)*.009+.008*t*t;return[i+u*n-d*r,o+p,a+d*n+u*r,-d*(.5-e),.8,u*(.5-e),f,s?0:e]},n)}return[T(e),T(n)]}(),...[`fir`,`spruce`].flatMap(e=>[0,1].flatMap(t=>[`wood`,`leaf`].map(n=>O(e+t+n)))),...[`rock0`,`rock1`,`rock2`,`branch0`,`branch1`,`branch2`,`debris0`,`debris1`,`fern_a`,`fern_b`,`grass_dry`,`grass_dry_low`].map(O),...j.flatMap(e=>[O(e),O(e+`-far`)]),...M.map(O)])}var j=[`gun-metal`,`gun-rubber`,`gun-steel`,`gun-accent`,`gun-loader`,`hand-right`,`guard-right`,`hand-left`,`guard-left`,`hand-open`,`guard-open`,`helmet`,`helmet-lens`,`helmet-seal`,`helmet-badge`,`pods`,`harness`,`armband`],M=[`sleeve`,`gauntlet`,`cuff`,`piping`,`pod`];async function N(e){let t=await fetch(`assets/`+e);if(!t.ok)throw Error(e);return createImageBitmap(await t.blob(),{colorSpaceConversion:`none`,premultiplyAlpha:`none`})}function P(e=1024){let t=document.createElement(`canvas`);return t.width=t.height=e,t.getContext(`2d`)}var F=`
struct V{@builtin(position) p:vec4f,@location(0) uv:vec2f}
@vertex fn vs(@builtin(vertex_index) i:u32)->V{
 let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));return V(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);}
@group(0) @binding(0) var s:sampler;
@group(0) @binding(1) var t:texture_2d<f32>;`;function I(e,t,n){let r=e.createShaderModule({code:F+`@fragment fn fs(v:V)->@location(0) vec4f{return textureSampleLevel(t,s,v.uv,0.);}`}),i=e.createRenderPipeline({layout:`auto`,vertex:{module:r},fragment:{module:r,targets:[{format:n}]}}),a=e.createSampler({minFilter:`linear`,magFilter:`linear`}),o=e.createCommandEncoder();for(let r=0;r<t.depthOrArrayLayers;r++){let s=e=>t.createView({dimension:`2d`,format:n,baseArrayLayer:r,arrayLayerCount:1,baseMipLevel:e,mipLevelCount:1});for(let n=1;n<t.mipLevelCount;n++){let t=o.beginRenderPass({colorAttachments:[{view:s(n),loadOp:`clear`,storeOp:`store`}]});t.setPipeline(i),t.setBindGroup(0,e.createBindGroup({layout:i.getBindGroupLayout(0),entries:[{binding:0,resource:a},{binding:1,resource:s(n-1)}]})),t.draw(3),t.end()}}e.queue.submit([o.finish()])}var L=()=>GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT;function R(e,t,n){let{width:r,height:i}=t[0],a=n?`rgba8unorm-srgb`:`rgba8unorm`,o=e.createTexture({size:[r,i,t.length],format:a,mipLevelCount:1+Math.floor(Math.log2(Math.min(r,i))),usage:L()});return t.forEach((t,n)=>{e.queue.copyExternalImageToTexture({source:t},{texture:o,origin:[0,0,n]},[r,i]),t instanceof ImageBitmap&&t.close()}),I(e,o,a),o}var ee=6e4,te=12.5,ne=384,re=class e{canvas;device;context;constructor(e,t,n){this.canvas=e,this.device=t,this.context=n}batches=[];data=new Float32Array(28*ee);buffer;uniform;bones;depth;shadow;compare;globals;light;lightLayout;post;main;decal;pre;suns;sky;frame=0;old;jitter=[0,0];lastItems=[];lastBones=new Float32Array(ne*16);instances=0;scale=1;quality=1;static async create(t,n){let r=await navigator.gpu?.requestAdapter({powerPreference:`high-performance`}),o=t.getContext(`webgpu`);if(!r||!o)throw Error(`WebGPU is unavailable. Open the game in Chrome with graphics acceleration, on localhost or HTTPS.`);let s=await r.requestDevice(),c=new e(t,s,o);s.pushErrorScope(`validation`);let l=s.createShaderModule({code:`diagnostic(off,derivative_uniformity);`+ie+a}),u=(await l.getCompilationInfo()).messages.filter(e=>e.type===`error`);if(u.length)throw Error(u.map(e=>e.lineNum+`: `+e.message).join(`
`));let[d,f,p]=await Promise.all([n,A(),fetch(`assets/athlete.skin`).then(e=>e.arrayBuffer())]),m=function(e,t){let n=[t.width,t.height],r=e.createTexture({size:n,format:`rgba8unorm`,usage:L()});e.queue.copyExternalImageToTexture({source:t},{texture:r},n),t.close();let i=e.createTexture({size:n,format:`rgba16float`,mipLevelCount:1+Math.floor(Math.log2(n[1])),usage:L()}),a=e.createShaderModule({code:F+`@fragment fn fs(v:V)->@location(0) vec4f{
 let c=textureLoad(t,vec2i(v.p.xy),0);return vec4f(pow(c.rgb,vec3f(2.2))*exp2(c.a*16.-6.),1.);}`}),o=e.createRenderPipeline({layout:`auto`,vertex:{module:a},fragment:{module:a,targets:[{format:`rgba16float`}]}}),s=e.createCommandEncoder(),c=s.beginRenderPass({colorAttachments:[{view:i.createView({mipLevelCount:1}),loadOp:`clear`,storeOp:`store`}]});return c.setPipeline(o),c.setBindGroup(0,e.createBindGroup({layout:o.getBindGroupLayout(0),entries:[{binding:1,resource:r.createView()}]})),c.draw(3),c.end(),e.queue.submit([s.finish()]),I(e,i,`rgba16float`),i}(s,d.sky).createView(),h=[R(s,d.bigA,!0),R(s,d.bigB,!1),R(s,d.smallA,!0),R(s,d.smallB,!1)].map(e=>e.createView({dimension:`2d-array`})),g=function(e,t){let n=[33,6,45];return[0,1,2].map(r=>{let i=e.createTexture({size:n,dimension:`3d`,format:`rgba16float`,usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});return e.queue.writeTexture({texture:i},t,{offset:r*71280,bytesPerRow:264,rowsPerImage:6},n),i})}(s,d.probes),_=function(e){let t=e.createTexture({size:[1024,1024],format:`r16float`,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}),n=e.createShaderModule({code:`
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(f32((i<<1u)&2u)*2.-1.,f32(i&2u)*2.-1.,0.,1.);}
fn hash(c:vec2f)->f32{let p=c-64.*floor(c/64.);
 var q=fract(vec3f(p.xyx)*vec3f(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{
 let q=p.xy/16.;let i=floor(q);let f=fract(q);let u=f*f*f*(f*(f*6.-15.)+10.);
 return vec4f(mix(mix(hash(i),hash(i+vec2f(1,0)),u.x),mix(hash(i+vec2f(0,1)),hash(i+1.),u.x),u.y));}`}),r=e.createRenderPipeline({layout:`auto`,vertex:{module:n},fragment:{module:n,targets:[{format:`r16float`}]}}),i=e.createCommandEncoder(),a=i.beginRenderPass({colorAttachments:[{view:t.createView(),loadOp:`clear`,storeOp:`store`}]});return a.setPipeline(r),a.draw(3),a.end(),e.queue.submit([i.finish()]),t}(s).createView(),v=s.createSampler({minFilter:`linear`,magFilter:`linear`,addressModeU:`repeat`,addressModeV:`repeat`}),y=navigator.gpu.getPreferredCanvasFormat();function b(e,t){return s.createBuffer({size:e,usage:t|GPUBufferUsage.COPY_DST})}o.configure({device:s,format:y,alphaMode:`opaque`}),c.batches=f.map(e=>{let t=b(e.vertices.byteLength,GPUBufferUsage.VERTEX),n=b(e.indices.byteLength,GPUBufferUsage.INDEX);return s.queue.writeBuffer(t,0,e.vertices.buffer),s.queue.writeBuffer(n,0,e.indices.buffer),{vertex:t,index:n,count:e.indices.length,items:[],casters:[]}}),c.buffer=b(c.data.byteLength,GPUBufferUsage.VERTEX),c.uniform=b(512,GPUBufferUsage.UNIFORM);let x=b(p.byteLength,GPUBufferUsage.STORAGE);s.queue.writeBuffer(x,0,p),c.bones=b(ne*2*64,GPUBufferUsage.STORAGE);let S=GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,C=GPUShaderStage.FRAGMENT,w=(e,t)=>({binding:e,visibility:C,texture:{viewDimension:t}}),T=s.createBindGroupLayout({entries:[{binding:0,visibility:S,buffer:{}},{binding:1,visibility:C,sampler:{}},...[2,3,4,5].map(e=>w(e,`2d-array`)),w(6,`2d`),...[7,8,9].map(e=>w(e,`3d`)),{binding:10,visibility:C,sampler:{}},...[11,12].map(e=>({binding:e,visibility:GPUShaderStage.VERTEX,buffer:{type:`read-only-storage`}})),w(13,`2d`),{binding:14,visibility:C,sampler:{}}]});c.lightLayout=s.createBindGroupLayout({entries:[{binding:0,visibility:C,texture:{sampleType:`depth`,viewDimension:`2d-array`}},{binding:1,visibility:C,sampler:{type:`comparison`}}]});let E={minFilter:`linear`,magFilter:`linear`,mipmapFilter:`linear`};c.compare=s.createSampler({...E,compare:`less-equal`}),c.globals=s.createBindGroup({layout:T,entries:[{buffer:c.uniform},s.createSampler({...E,addressModeU:`repeat`,addressModeV:`repeat`,maxAnisotropy:8}),...h,m,...g.map(e=>e.createView()),s.createSampler(E),{buffer:x},{buffer:c.bones},_,v].map((e,t)=>({binding:t,resource:e}))});let D=[{arrayStride:32,attributes:[{shaderLocation:0,offset:0,format:`float32x3`},{shaderLocation:1,offset:12,format:`float32x3`},{shaderLocation:2,offset:24,format:`float32x2`}]},{arrayStride:112,stepMode:`instance`,attributes:Array.from({length:7},(e,t)=>({shaderLocation:t+3,format:`float32x4`,offset:t*16}))}],O=s.createPipelineLayout({bindGroupLayouts:[T]}),k={format:`depth24plus`,depthWriteEnabled:!0,depthCompare:`less`},j=[`rgba16float`,`rgba16float`,`rgba8unorm`,`rg16float`].map(e=>({format:e})),M=e=>s.createRenderPipelineAsync({layout:O,vertex:{module:l,entryPoint:e,buffers:D},fragment:{module:l,entryPoint:`depthFS`,targets:[]},depthStencil:{format:`depth32float`,depthWriteEnabled:!0,depthCompare:`less`,depthBias:2,depthBiasSlopeScale:1.6}}),N=e=>s.createRenderPipelineAsync({layout:s.createPipelineLayout({bindGroupLayouts:[T,c.lightLayout]}),vertex:{module:l,entryPoint:`vs`,buffers:D},fragment:{module:l,entryPoint:`fs`,targets:j},depthStencil:{...k,depthWriteEnabled:!1,depthCompare:e}});[c.suns,c.pre,c.main,c.decal,c.sky,c.post]=await Promise.all([Promise.all([M(`nearVS`),M(`farVS`)]),s.createRenderPipelineAsync({layout:O,vertex:{module:l,entryPoint:`vs`,buffers:D},fragment:{module:l,entryPoint:`preFS`,targets:j.map(e=>({...e,writeMask:0}))},depthStencil:k}),N(`equal`),N(`less-equal`),s.createRenderPipelineAsync({layout:O,vertex:{module:l,entryPoint:`skyVS`},fragment:{module:l,entryPoint:`skyFS`,targets:j},depthStencil:{...k,depthWriteEnabled:!1,depthCompare:`less-equal`}}),i.create(s,c.uniform,{5:c.compare,10:m,13:_,14:v},y)]);let P=await s.popErrorScope();if(P)throw Error(P.message);return s.lost.then(()=>t.dispatchEvent(new Event(`gpulost`))),c}resize(e,t,n){let{canvas:r,device:i}=this;if(this.shadow?.width!==n)this.shadow?.destroy(),this.shadow=i.createTexture({size:[n,n,2],format:`depth32float`,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}),this.light=i.createBindGroup({layout:this.lightLayout,entries:[{binding:0,resource:this.shadow.createView()},{binding:1,resource:this.compare}]});else if(this.depth&&r.width===e&&r.height===t)return;r.width=e,r.height=t,this.depth?.destroy(),this.depth=i.createTexture({size:[e,t],format:`depth24plus`,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}),this.post.resize(e,t,this.depth.createView(),this.shadow.createView()),this.old=void 0}halton(e,t){let n=1,r=0;for(;e>0;e=Math.floor(e/t))r+=(n/=t)*(e%t);return r}render(e,t,n,r=!1,i=[]){let{device:a,context:o}=this,c=r?448:Math.round(Math.min(devicePixelRatio,1920/innerWidth)*innerWidth*this.scale),u=r?252:Math.round(c*innerHeight/innerWidth),d=[1536,2048,3072][this.quality];this.resize(c,u,d);let{eye:p,yaw:m,pitch:h,fov:g}=e,_=c/u,b=Math.tan(g*Math.PI/360),[x,C,w]=y(m,h,e.roll),T=f([.61,.69,-.83]),[E,D]=v(T),O=2*te/d,k=[p[0]-w[0]*7,0,p[2]-w[2]*7],A=[E,D].map(e=>Math.round(l(k,e)/O)*O),j=this.frame%16+1;this.jitter=[(this.halton(j,2)-.5)*2/c,(this.halton(j,3)-.5)*2/u];let M=this.old&&Math.hypot(...s(p,this.old.eye))>1.5,N=this.old&&!M?this.old:{eye:p,axes:[x,C,w],t:b,ratio:_,time:t};a.queue.writeBuffer(this.uniform,0,new Float32Array([...p,t,...x,b,...C,_,...w,this.quality,...T,c,...E,u,...D,this.frame%4096,...this.jitter,0,0,...A,te,0,...N.eye,N.time,...N.axes[0],N.t,...N.axes[1],N.ratio,...N.axes[2],+(!this.old||!!M),...Array.from({length:16},(e,t)=>i[t]?[...i[t],1]:[0,0,0,0]).flat(),...e.visor??[0,0,0,0],...e.lens??[0,0,0,0]])),this.old={eye:p,axes:[x,C,w],t:b,ratio:_,time:t},this.frame++;for(let e of this.batches)e.items.length=e.casters.length=0;a.queue.writeBuffer(this.bones,ne*64,this.lastBones);let P=0;for(let e of n)this.lastBones.set(e.bones,P*16),P+=e.bones.length/16;a.queue.writeBuffer(this.bones,0,this.lastBones);let F=n.length>1?n[n.length-1].items:[],I=e=>e.filter(e=>e.data[15]),L=e=>e.filter(e=>!e.data[15]);for(let e of[I,L]){let t=e(this.lastItems);e(F).forEach((e,n)=>{if(t[n]?.shape!==e.shape)return;let r=s(e.p,t[n].p);l(r,r)<.36&&e.data.splice(24,3,...r)})}this.lastItems=F,P=0;let R=r?.72:[.6,1.1,1.75][this.quality],re=[.8,1.15,1.6][this.quality];for(let e of n){for(let t of e.items){if(t.palette!==void 0&&(t.data[11]=P+t.palette),t.shadow&&Math.abs(t.p[0])<=32&&Math.abs(t.p[2])<=32&&this.batches[t.lod?.shape??t.shape].casters.push(t),t.ghost)continue;let e=s(t.p,p),n=Math.sqrt(l(e,e)),r=t.range<100?t.range*re:t.range,i=t.lod??t.thin;if(i&&n<r*.78){let e=i.distance*R,r=Math.min(5,e*.4),a=Math.min(1,Math.max(0,(e-n)/r+.5));a>0&&this.batches[t.shape].items.push({item:t,fade:a}),a<1&&this.batches[i.shape].items.push({item:t,fade:a>0?-a:1});continue}let a=Math.min(1,(r-n)/(r*.22));a>0&&this.batches[i?.shape??t.shape].items.push({item:t,fade:a})}P+=e.bones.length/16}let ie=Math.hypot(1,b*_),ae=Math.hypot(1,b),oe=a.createCommandEncoder(),se=0;for(let e of[0,1,-1]){let t=e>=0,n=oe.beginRenderPass({colorAttachments:t?[]:this.post.targets.map(e=>({view:e,loadOp:`clear`,storeOp:`store`})),depthStencilAttachment:{view:t?this.shadow.createView({dimension:`2d`,baseArrayLayer:e,arrayLayerCount:1}):this.depth.createView(),depthLoadOp:`clear`,depthClearValue:1,depthStoreOp:`store`}});n.setBindGroup(0,this.globals),n.setPipeline(t?this.suns[e]:this.pre),n.setVertexBuffer(1,this.buffer);let r=[],i=([e,t,r])=>{n.setVertexBuffer(0,e.vertex),n.setIndexBuffer(e.index,`uint32`),n.drawIndexed(e.count,t,0,0,r)};this.batches.forEach((n,a)=>{let o=se,c=t?n.casters.length:n.items.length;for(let r=0;r<c;r++){let i=t?n.casters[r]:n.items[r].item,a=i.center??i.p,o=i.r;if(t){let t=Math.max(Math.abs(l(a,E)-A[0]),Math.abs(l(a,D)-A[1]));if(e?t+o<te*.84:t-o>te)continue}else{let e=s(a,p),t=-l(e,w);if(t<-o||Math.abs(l(e,x))>t*b*_+o*ie||Math.abs(l(e,C))>t*b+o*ae)continue}if(se>=ee)throw Error(`Instance budget exceeded`);let c=se++*28;this.data.set(i.data,c),this.data[c+28-1]=t?1:n.items[r].fade}se>o&&(r.push([n,se-o,o]),a!==S.Card&&i(r[r.length-1]))}),t||(n.setPipeline(this.main),n.setBindGroup(1,this.light),r.filter(([e])=>e!==this.batches[S.Card]).forEach(i),n.setPipeline(this.decal),r.filter(([e])=>e===this.batches[S.Card]).forEach(i),n.setPipeline(this.sky),n.draw(3)),n.end()}this.post.run(oe,o.getCurrentTexture().createView(),r?0:[0,260,420][this.quality]),this.instances=se,a.queue.writeBuffer(this.buffer,0,this.data,0,se*28),a.queue.submit([oe.finish()])}},e=class{ctx;master;noise;reverb;wind;start(){if(this.ctx){this.ctx.resume();return}let e=this.ctx=new AudioContext;this.master=e.createGain();let t=e.createDynamicsCompressor();this.master.connect(t).connect(e.destination),this.noise=e.createBuffer(1,e.sampleRate*4,e.sampleRate);let n=this.noise.getChannelData(0);for(let e=0;e<n.length;e++)n[e]=Math.random()*2-1;let r=e.createBuffer(2,e.sampleRate*.8,e.sampleRate);for(let e=0;e<2;e++){let t=r.getChannelData(e);for(let e=650;e<t.length;e++)t[e]=(Math.random()*2-1)*Math.exp(-10*e/t.length)}this.reverb=e.createConvolver(),this.reverb.buffer=r;let i=e.createGain();i.gain.value=.135,this.reverb.connect(i).connect(this.master);let a=e.createBufferSource();a.buffer=this.noise,a.loop=!0;let o=e.createBiquadFilter();o.type=`lowpass`,o.frequency.value=640,this.wind=e.createGain(),this.wind.gain.value=.04,a.connect(o).connect(this.wind).connect(this.master),a.start()}set volume(e){this.master&&this.master.gain.setTargetAtTime(e,this.ctx.currentTime,.03)}listen(e,t,n,r){if(!this.ctx)return;let i=this.ctx.listener;i.positionX.value=e[0],i.positionY.value=e[1],i.positionZ.value=e[2],i.forwardX.value=t[0],i.forwardY.value=t[1],i.forwardZ.value=t[2],this.wind.gain.value=.04+.016*Math.cos(n*1.6)+(.024+.072*r)*Math.max(0,Math.sin(n*3))}pulse(e,t,n,r,i,a=!1,o=0){if(!this.ctx)return;let s=this.ctx,c=s.currentTime+o,l=s.createGain();l.gain.setValueAtTime(1e-4,c),l.gain.linearRampToValueAtTime(r,c+.003),l.gain.exponentialRampToValueAtTime(1e-4,c+n);let u=a?s.createBufferSource():s.createOscillator();if(u instanceof AudioBufferSourceNode){u.buffer=this.noise;let r=s.createBiquadFilter();r.type=`bandpass`,r.Q.value=.8,r.frequency.setValueAtTime(e,c),r.frequency.exponentialRampToValueAtTime(t,c+n),u.connect(r).connect(l),u.start(c,Math.random()*2)}else u.frequency.setValueAtTime(e,c),u.frequency.exponentialRampToValueAtTime(t,c+n),u.connect(l),u.start(c);u.stop(c+n+.01);let d=l;if(i){let e=s.createPanner();e.panningModel=`HRTF`,e.refDistance=3,e.rolloffFactor=.92,e.positionX.value=i[0],e.positionY.value=i[1],e.positionZ.value=i[2],d=l.connect(e)}d.connect(this.master),d.connect(this.reverb)}},ae=[0xffc610,1097967],oe=[0xfebd15,499672];function se(e,t,n,r,i,a){let s=v(c(n,-1),Math.abs(n[1])>.9?[0,0,-1]:[0,1,0]);return e.put(S.Card,o(t,c(n,.004+a%1*.002)),[r,r,1],i,12,s,.25,a,!1)}var ce=[`litter`,`moss`,`dirt`,`mud`],le=[`planks`,`bark`,`concrete`,`timber`];async function ue(){let e=[...ce,...le],t=[`fern_02.webp`,`grass_medium_01.webp`,`fir.webp`,`spruce.webp`,`grass-dry.avif`],n=[`uniform2`,`rock`,`branch`,`debris`],[r,i,a,o,s,c,l]=await Promise.all([N(`sky-hdr.avif`),fetch(`assets/probes.bin`).then(e=>e.arrayBuffer()),Promise.all(e.map(e=>N(e+`-a.avif`))),Promise.all(e.map(e=>N(e+`-b.avif`))),Promise.all(t.map(N)),Promise.all(n.map(e=>N(e+`-a.avif`))),Promise.all(n.map(e=>N(e+`-b.avif`)))]),u=P();u.font=`800 202px "Barlow Condensed"`,u.textAlign=`center`,u.fillStyle=`#fff`;for(let e=0;e<8;e++)u.fillText(`0`+(e+1),e%4*256+128,Math.floor(e/4)*256+202);let d=P(),f=x(318);for(let e=0;e<27e3;e++){let e=f()*1024,t=f()*1024,n=.5+f()**5*5;d.fillStyle=`rgba(255,255,255,`+f()+`)`,d.fillRect(e,t,n,n*.73)}let p=P();p.textAlign=`center`;for(let e=0;e<10;e++){let t=e%4*256+128,n=Math.floor(e/4)*256;p.fillStyle=e<5?`#f5be16`:`#07afea`,p.font=`800 184px "Barlow Condensed"`,p.fillText(String(e+1).padStart(2,`0`),t,n+180),p.font=`700 34px "Barlow Condensed"`,p.fillText(`PAINTFIELD`,t,n+226,210)}p.globalCompositeOperation=`destination-out`,p.drawImage(d.canvas,0,0);let m=P();m.fillStyle=`rgb(128,128,160)`,m.fillRect(0,0,1024,1024);let h=m.canvas;return{sky:r,probes:i,bigA:a,bigB:o,smallA:[...s,...c,u.canvas,p.canvas],smallB:[h,h,h,h,h,...l,h,h]}}var z=e=>document.getElementById(e);function B(e,t,n,r=0){let i;e:for(let a of n){let n=0,o=i?.t??1,s=1;for(let i=0;i<3;i++){let c=a.p[i]-e[i],l=a.half[i]+r,u=t[i];if(Math.abs(u)<1e-8){if(Math.abs(c)>l)continue e;continue}let d=(c-Math.sign(u)*l)/u,f=(c+Math.sign(u)*l)/u;if(d>n&&(n=d,s=i),o=Math.min(o,f),n>o)continue e}let c=[0,0,0];c[s]=-Math.sign(t[s])||1,i={box:a,n:c,t:n}}return i}function de(e,t,n,r,i=.31,a=1.75){let o=e[1];for(let r=0;r<3;r++)e[r]+=t[r]*n;e[1]<=0&&(e[1]=0,t[1]=Math.max(t[1],0));for(let n of r){let r=n.p[1]+n.half[1];if(e[1]>=r||e[1]+a<=n.p[1]-n.half[1])continue;let s=e[0]-n.p[0],c=e[2]-n.p[2],l=s-p(s,-n.half[0],n.half[0]),u=c-p(c,-n.half[2],n.half[2]),d=Math.hypot(l,u);d>=i||(o>=r-.001&&t[1]<=0?(e[1]=r,t[1]=0):d>0&&(e[0]+=l*(i/d-1),e[2]+=u*(i/d-1)))}}var t=[3,15,1,15],n=[-4,15,-1,15],r=[2,9,0,9],nt=[-3,7,-1,7],rt=[-11,13,-8.5,13],it=[11,13,8.5,13],at=[-11,5,-8,5],ot=[11,5,8,5],st=[-1,2.5,-3,2.5],ct=[6,7,5,7],lt=[[t,n,r,nt,st,ot],[rt,at,nt,st,r],[it,ot,ct,r,st],[n,nt,at,st,r],[t,r,ct,ot,st]],ut=class{role;post=0;peek=!1;timer=0;deadline=0;shots=0;aimMemory=-1;noise;noiseTime=0;exposure=0;prone=0;constructor(e){this.role=e,this.deadline=[22,11,9,14,8][e]+Math.random()*5,this.timer=1.6+Math.random()*1.4}};function dt(e,t,n,r){let i=t-e.yaw,a=Math.atan2(Math.sin(i),Math.cos(i));return e.yaw+=p(a*r*13,-r*5.4,r*5.4),e.pitch=m(e.pitch,n,10,r),Math.abs(a)}function en(e,t,n,r,i,a,u,p,g,_=()=>{}){let v=Math.random,y=e.brain,b=e.team?-1:1,x=lt[y.role],S=u<22||e.aliveTime>53+y.role*3,C=(e,t)=>[b*e,0,b*t],w=e.team===1?[.65,1.4,1.51][a]:.45;y.noiseTime-=t,e.think-=t,e.reaction-=t,e.search-=t,e.aliveTime>=y.deadline&&(!e.target||e.aliveTime>y.deadline+3)&&(y.post++,y.peek=!1,y.timer=1.2+v()*1.4,y.deadline=e.aliveTime+7+v()*7,e.route=[]);let[T,E,D,O]=x[y.post%x.length],k=C(T,E),A=C(D,O),j=y.peek?A:k,M=d(s(e.p,j))<.57;!S&&M&&(y.timer-=t,y.timer<=0&&(y.peek=!y.peek,y.timer=y.peek?1.45+v()*1.53:1.52+v()*2.78,e.route=[],j=y.peek?A:k));let N=!S&&!y.peek&&d(s(e.p,k))<1.22;e.stance(N?1.08:1.56,10,t),e.down&&e.dive<=0&&(y.prone-=t,y.prone<=0&&(e.down=!1));let P=(t,n)=>{B(o(e.p,[0,.45,0]),c(t,2.6),i,.3)||e.dash(t)&&(y.prone=n,e.route=[],_())};if(e.think<=0){e.think=.11+v()*.093;let t=25+w*3.4,c,u=o(e.head,[0,-.065,0]);for(let r of n){if(r.out||r.team===e.team)continue;let n=s(o(r.head,[0,-.085,0]),u),a=d(n);a>t||a>2.6&&l(n,e.forward)<.25*a||B(u,n,i,.02)||(c=r,t=a)}if(c){if(e.target!==c){let n=y.aimMemory===c.id&&e.search>0;e.reaction=(n?.27:.79)+v()*.44-w*(n?.063:.248),y.shots=0,S&&t>8&&v()<[.1,.22,.32][a]&&P(h(e.yaw+(v()<.5?1:-1)*Math.PI*.5),1.8+v()*1.8)}e.lastSeen=[...c.p],y.aimMemory=c.id,e.search=4.4}if(e.target=c,!e.route.length){if(S){let t=e.search>0?e.lastSeen:y.noiseTime>0?y.noise:void 0;e.route=r.path(e.p,t??C(v()*23-11.5,-(5+v()*12)))}else d(s(e.p,j))>.57&&(e.route=r.path(e.p,j),e.route.length&&(e.route[e.route.length-1]=j))}}let F=[0,0,0];if(e.route.length){let t=s(e.route[0],e.p);t[1]=0,d(t)<.265?e.route.shift():F=c(f(t),y.peek&&!S?2.44:3.13+w*.18)}let I=e.target,L=o(e.head,[0,-.065,0]),R=I&&!I.out&&!B(L,s(I.head,L),i,.009);if(I&&R){y.exposure+=t;let i=s(o(I.head,[0,-.139,0]),L),l=d(i),u=Math.expm1(.016*l)/(.016*p),m=o(o(i,c(I.v,u*(.28+.23*w))),[0,4.3*u*u,0]);if(dt(e,Math.atan2(m[0],-m[2]),Math.asin(f(m)[1]),t)<.092&&e.reaction<=0&&e.cool<=0&&!e.reload&&!N&&!B(L,i,n.filter(t=>t!==e&&!t.out&&t.team===e.team).map(e=>e.box),.044)){let t=(.147-w*.042)*(1+3/Math.max(.8,l))*(1+.12*e.speed);g(h(e.yaw+(v()-.5)*t,e.pitch+(v()-.5)*t)),y.shots++,e.cool=y.shots%3?.196:1.2+v()*.81}if(S)F=c(h(e.yaw+Math.PI*.5),Math.sin(e.aliveTime*2+e.id)*1.7);else if(y.peek&&(y.shots>=3||y.exposure>2.45)){y.peek=!1,y.timer=1.65+v()*2.83,y.shots=0,y.exposure=0,e.route=r.path(e.p,k);let t=s(k,e.p),n=d(t);n>1.5&&n<3.8&&v()<[.14,.26,.34][a]&&P(f(t),.7+v()*1.3)}}else{y.exposure=0;let n=e.search>0?e.lastSeen:y.noiseTime>0?y.noise:void 0,r=n?s(n,e.p):d(F)>.4&&!y.peek?F:C(-T*.45,-14);dt(e,Math.atan2(r[0],-r[2])+.24*Math.sin(e.aliveTime*1.45+e.id)*!n,0,t)}if(!(e.dive>0)){e.prone>.4&&(F=c(F,.3));for(let n of[0,2])e.v[n]=m(e.v[n],F[n],11,t)}}var tn=class{boxes;nodes=[];links=[];constructor(e,t,n){this.boxes=e;let r=new Map;for(let i=-t;i<=t;i++)for(let t=-n;t<=n;t++){let n=[i,.65,t];if(B(n,[0,.62,0],e,.39))continue;let a=this.nodes.length;this.nodes.push(n),this.links.push([]),r.set([i,t].join(),a);for(let[o,s]of[[-1,0],[0,-1],[-1,-1],[-1,1]]){let c=r.get([i+o,t+s].join());c!==void 0&&!B(n,[o,0,s],e,.37)&&(this.links[c].push(a),this.links[a].push(c))}}}nearest(e){let t=0,n=1/0;return this.nodes.forEach((r,i)=>{let a=d(s(e,r));a<n&&(t=i,n=a)}),t}path(e,t){let n=this.nearest(e),r=this.nearest(t),i=[n],a=new Int32Array(this.nodes.length).fill(-1);a[n]=n;for(let e=0;e<i.length&&a[r]<0;e++){let t=i[e];for(let e of this.links[t])a[e]<0&&(a[e]=t,i.push(e))}if(a[r]<0)return[];let c=[],l=r;for(;l!==n;)c.push(this.nodes[l]),l=a[l];c.push(this.nodes[n]);let u=o(e,[0,.65,0]);for(;c.length>1&&!B(u,s(c[c.length-2],u),this.boxes,.34);)c.pop();return c.reverse()}},nn=[`나`,`Mason`,`Reed`,`Cole`,`Hayes`,`Brooks`,`Carter`,`Quinn`,`Blake`,`Stone`],rn=.95,an=class{id;p=[0,0,0];v=[0,0,0];yaw=0;pitch=0;eye=1.6;stride=0;cycle=0;lowerYaw=0;gait=0;recoilVelocity=0;recoil=0;landing=0;landingVelocity=0;speed=0;ammo=100;reserve=300;reload=0;cool=0;kick=0;sprint=0;down=!1;prone=0;dive=0;bodyYaw=0;heldLow=!1;ads=0;energy=1;out=!1;outAt=-1/0;impact=[0,0,0];tags=0;shots=0;aliveTime=0;route=[];think=0;reaction=0;target;search=0;lastSeen;brain;constructor(e){this.id=e,this.brain=new ut(e%5)}get name(){return nn[this.id]}get team(){return this.id<5?0:1}get head(){return o(this.p,[0,this.eye,0])}get forward(){return h(this.yaw,this.pitch)}dash(e){return this.down||this.v[1]!==0||(this.down=!0,!e||d(e)<.5||this.energy<.16)?!1:(this.energy-=.16,this.dive=rn,this.v=[e[0]*5.9,2.5,e[2]*5.9],!0)}stance(e,t,n){this.prone=m(this.prone,+!!this.down,this.down?9:5.5,n),this.eye=m(this.eye,this.down?.4:e,this.down?8:this.prone>.05?5.5:t,n)}get parts(){if(this.prone<.35)return[this.box];let e=h(this.bodyYaw+Math.PI);return[this.box,...[.52,1.02].map(t=>({p:o(this.p,[e[0]*t,.16,e[2]*t]),half:[.23,.16,.23],material:14}))]}get box(){return{p:o(this.p,[0,(this.eye+.16)/2,0]),half:[.255,(this.eye+.16)/2,.225],material:14}}},on=9.81,sn=.016,cn=class{boxes;options;players=Array.from({length:10},(e,t)=>new an(t));hero=this.players[0];balls=[];score=[0,0];round=1;remaining=0;phase=`ready`;delay=0;winner=-1;clock=0;nav;onEvent=e=>{};constructor(e,t){this.boxes=e,this.options=t,this.nav=new tn(e,14,20),this.reset()}reset(){this.remaining=this.options.duration,this.phase=`ready`,this.delay=3,this.balls=[];for(let e of this.players){let t=e.team?-1:1;Object.assign(e,new an(e.id),{tags:e.tags,shots:e.shots}),e.target=void 0,e.lastSeen=void 0,e.p=[[0,-9,9,-2.65,2.65][e.id%5]*t,0,t*(e.id%5==0?19.4:16.25)],e.yaw=e.team?Math.PI:0,e.think=Math.random()*.2}}count(e){return this.players.filter(t=>t.team===e&&!t.out).length}shoot(e,t){if(e.cool>0||e.reload>0||!e.ammo)return;e.cool=.117,e.kick=1,e.recoilVelocity+=22,e.shots++,e.ammo--;let n=o(e.head,[0,-.065,0]);this.balls.push({p:n,v:c(t,this.options.velocity),owner:e});for(let t of this.players){if(t.team===e.team||t.out||t===this.hero)continue;let r=d(s(t.p,n));if(r<25){let e=1.1+r*.16;t.brain.noise=o(n,[(Math.random()-.5)*e,0,(Math.random()-.5)*e]),t.brain.noiseTime=2.7}}this.onEvent({kind:`fire`,player:e,p:n})}refill(e){!e.reload&&e.reserve&&e.ammo<100&&(e.reload=1.75,this.onEvent({player:e,p:e.head,kind:`reload`}))}rise(e){e.down=!1,this.onEvent({kind:`rise`,player:e,p:e.p})}human(e,t,n){let r=e=>t.keys.has(e),i=+r(`KeyD`)-r(`KeyA`),a=+r(`KeyW`)-r(`KeyS`),s=r(`KeyC`)||r(`ControlLeft`),l=r(`ShiftLeft`)&&a>0&&!s&&!e.down&&e.prone<.3&&!t.aim&&!t.fire&&e.energy>(e.sprint>.45?.01:.24);e.energy=p(e.energy+(l?-.14:.1)*n),e.ads=m(e.ads,t.aim&&!e.reload?1:0,14,n),e.sprint=m(e.sprint,+!!l,9,n);let u=f(o(c(h(e.yaw),a),c(h(e.yaw+Math.PI/2),i))),d=s&&!e.heldLow;e.heldLow=s,r(`KeyX`)?(t.keys.delete(`KeyX`),e.down&&e.dive<=0?this.rise(e):e.down||e.dash(i||a?u:void 0)&&this.onEvent({kind:`dive`,player:e,p:e.p})):e.down&&e.dive<=0&&(r(`Space`)||d||r(`ShiftLeft`)&&a>0)&&(t.keys.delete(`Space`),this.rise(e)),e.stance(s?1.04:1.61,13,n);let g=e.prone>.4?.95:s?1.95:l?6.6:t.aim?2.6:4.25;if(e.dive<=0)for(let t of[0,2])e.v[t]=m(e.v[t],u[t]*g,13,n);if(r(`Space`)&&e.prone<.2&&e.p[1]===0&&e.v[1]===0&&!s&&(e.v[1]=4.5,t.keys.delete(`Space`)),(r(`KeyR`)||!e.ammo)&&this.refill(e),t.fire&&e.sprint<.42){let t=(.006+.0013*e.speed)*(1-.55*e.ads)*(e.dive>0?4:1-.35*e.prone);this.shoot(e,h(e.yaw+(Math.random()-.5)*t,e.pitch+.008+(Math.random()-.5)*t))}}bot(e,t){en(e,t,this.players,this.nav,this.boxes,this.options.difficulty,this.remaining,this.options.velocity,t=>this.shoot(e,t),()=>this.onEvent({kind:`dive`,player:e,p:e.p})),e.ammo||this.refill(e)}projectile(e,t){let{velocity:n,delta:r}=function(e,t,n,r){let i=s(c(e,1/(1+n*d(e)*t)),[0,r*t,0]);return{velocity:i,delta:c(o(e,i),t*.5)}}(e.v,t,sn,on),i=this.players.filter(t=>!t.out&&t!==e.owner),a=[],l=[];for(let e of i)for(let t of e.parts)a.push(e),l.push(t);let u=B(e.p,r,this.boxes,.009),f=B(e.p,r,l,.009),p=f&&(!u||f.t<u.t)?f:u;if(p){let t=o(e.p,c(r,p.t)),n=a[l.indexOf(p.box)];return n&&n.team!==e.owner.team&&(n.out=!0,n.impact=t,n.outAt=this.clock,e.owner.tags++,this.onEvent({p:t,kind:`out`,player:e.owner,target:n})),this.onEvent({p:t,kind:`hit`,player:e.owner,material:p.box.material,normal:p.n,target:n}),!1}return e.p=o(e.p,r),e.v=n,d(e.p)<62}align(e,t){if(e.prone<.04){e.bodyYaw=e.yaw;return}let n=e=>Math.atan2(Math.sin(e),Math.cos(e)),r=e.yaw;if(e.dive>0){let t=n(Math.atan2(e.v[0],-e.v[2])-e.yaw);Math.cos(t)>-.2&&(r=e.yaw+p(t,-1.15,1.15))}let i=n(r-e.bodyYaw);e.bodyYaw+=i*(1-Math.exp(-(e.dive>0?9:4.5)*t)),e.bodyYaw=e.yaw+p(n(e.bodyYaw-e.yaw),-1.3,1.3)}settle(e){let t=h(e.bodyYaw+Math.PI);for(let n of[.62,1.2]){let r=[e.p[0]+t[0]*n,e.p[1],e.p[2]+t[2]*n],i=[...r];de(i,[0,0,0],0,this.boxes,.17,.35),e.p[0]+=(i[0]-r[0])*.5,e.p[2]+=(i[2]-r[2])*.5}de(e.p,[0,0,0],0,this.boxes,.31,e.eye+.15)}step(e,t){if(this.clock+=e,this.phase===`over`)return;if(this.phase!==`live`){this.delay-=e,this.delay<=0&&(this.phase===`ready`?this.phase=`live`:Math.max(...this.score)>=2||this.round===3?this.phase=`over`:(this.round++,this.reset()));return}this.remaining-=e;for(let n of this.players){if(n.out)continue;if(n.aliveTime+=e,n.cool-=e,n.kick*=Math.exp(-16*e),n.recoilVelocity+=(-980*n.recoil-39*n.recoilVelocity)*e,n.recoil+=n.recoilVelocity*e,n.landingVelocity+=(-210*n.landing-23*n.landingVelocity)*e,n.landing+=n.landingVelocity*e,n.reload>0&&(n.reload=Math.max(0,n.reload-e),n.reload===0)){let e=Math.min(100-n.ammo,n.reserve);n.reserve-=e,n.ammo+=e}if(n===this.hero?this.human(n,t,e):this.bot(n,e),n.dive>0&&(n.dive-=e,n.v[1]===0))for(let t of[0,2])n.v[t]=m(n.v[t],0,5.2,e);this.align(n,e),n.v[1]-=13*e;let r=[...n.p];for(let e of this.players){if(n===e||e.out)continue;let t=n.p[0]-e.p[0],r=n.p[2]-e.p[2],i=Math.hypot(t,r);if(i>=.68||!i)continue;let a=(.68-i)*.5/i;n.p[0]+=t*a,n.p[2]+=r*a,n!==this.hero&&i<.61&&(n.p[0]-=r*.012/i,n.p[2]+=t*.012/i)}let i=n.v[1];de(n.p,n.v,e,this.boxes,.31,n.eye+.15),i<-1.8&&n.v[1]===0&&(n.landingVelocity+=i*.31),n.dive>0&&i<-.9&&n.v[1]===0&&this.onEvent({kind:`land`,player:n,p:n.p}),n.prone>.3&&this.settle(n);let a=s(n.p,r);a[1]=0,n.speed=m(n.speed,d(a)/e,12,e);let o=n.stride,c=Math.atan2(a[0],-a[2])-n.yaw,l=Math.cos(c)<-.18,u=l?c+Math.PI:c,f=d(a)>.001?p(Math.atan2(Math.sin(u),Math.cos(u)),-1.28,1.28):0;n.gait=m(n.gait,p(n.speed/1.28),12,e),n.lowerYaw=m(n.lowerYaw,f,10,e);let h=1.61+1.04*p((n.speed-1.7)/1.4);n.cycle+=d(a)*(l?-1:1)/h,n.stride+=d(a)*Math.PI*2/h,Math.floor(o/Math.PI)!==Math.floor(n.stride/Math.PI)&&n.v[1]===0&&this.onEvent({p:n.p,player:n,kind:`step`})}this.balls=this.balls.filter(t=>this.projectile(t,e));let n=this.count(0),r=this.count(1);(!n||!r||this.remaining<=0)&&(this.winner=n===r?-1:n>r?0:1,this.winner>=0&&this.score[this.winner]++,this.phase=`point`,this.delay=3.2,this.balls=[],this.onEvent({kind:`point`,player:this.hero,p:this.hero.p}))}},ln={pivot:[[.003667,.958559,.021417],[-.082848,.868631,.021417],[-.121027,.50893,-.029866],[-.150369,.138498,.051659],[-.175116,.042845,-.039253],[.090183,.868631,.021417],[.128363,.508923,-.029868],[.154036,.142182,.051651],[.176898,.042855,-.039443],[.003667,1.068692,.021722],[.003667,1.178819,.022027],[.003667,1.292285,.022341],[-.030074,1.312104,.022428],[-.165033,1.312103,.050928],[-.275062,1.121388,.045992],[-.410762,.945347,.015092],[.003667,1.356847,.02252],[.003667,1.435306,.022737],[-.012952,1.687986,-.009458],[.003667,1.435305,-.053747],[.035942,1.31577,.022375],[.165041,1.315771,.050903],[.278736,1.121387,.046693],[.418106,.941679,.013792]],run:[[[.067514,-.022069,.092466,-.050457,-.046801,.039049,.996865],[.042815,.12882,-.469358,.290569,-.021131,.018182,.956448],[.063485,.438701,.263222,-.605766,.102435,-.028327,.788513],[.058634,.487488,.303792,.759248,-.097395,.067245,-.63995],[.053337,.477024,.325731,-.689427,.068713,-.108815,.712831],[-.147798,.020536,.173068,-.107528,-.09776,-.07956,.98618],[-.130334,.081332,.337368,-.257242,-.023523,-.070626,.963476],[-.112663,.077308,.39476,-.340874,.066127,-.008622,.937741],[-.112149,.026877,.380293,.039355,.08055,.001094,.995973]],[[.035869,-.002124,.087072,-.057421,-.038318,.021237,.997388],[.061264,.238538,-.583575,.367771,-.070371,.008586,.92721],[.055355,.220077,.011056,-.28898,.084214,-.004442,.953613],[.037747,.236259,.098594,-.522163,.06026,-.079855,.846958],[.030409,.215084,.109452,-.430198,.041385,-.122447,.893434],[-.172203,.133584,.41732,-.267487,-.094363,-.080757,.955523],[-.113371,.141409,.471892,-.291838,-.006084,-.046007,.955341],[-.124261,.217332,.549296,-.621299,438e-6,-.093796,.77794],[-.127389,.171368,.571657,-.326191,.003085,-.053661,.943774]],[[.025312,.020988,.108645,-.069422,-.029166,.013876,.997064],[.065963,.211617,-.523123,.32876,-.091573,.00516,.939949],[.069498,.136621,-.201906,-.035101,.050939,.027624,.997702],[.059039,.114604,-.146104,-.211837,.046696,-.01967,.975991],[.053969,.090615,-.15144,-.106494,.046975,-.062654,.991225],[-.168235,.164329,.436854,-.280862,-.098942,-.077781,.951461],[-.104867,.292601,.598784,-.452087,-.006467,-.042801,.890923],[-.127898,.404054,.625875,.776944,.05141,.131962,-.613433],[-.131715,.394177,.647885,.715769,.043389,.094113,-.690605]],[[.024766,.022988,.096829,-.059229,-.012345,.011257,.998105],[.066003,.15419,-.426949,.266377,-.061201,.018153,.961753],[.096937,.129744,-.330194,.150598,.005216,.061687,.986655],[.0991,.11198,-.299947,.032119,-.00238,.062533,.997523],[.09839,.093035,-.316467,.139607,.016297,.026138,.989728],[-.164775,.140232,.388713,-.243399,-.074644,-.085659,.963249],[-.099656,.48452,.649013,-.627677,632e-6,-.050699,.776821],[-.119479,.59431,.629299,.883816,.061966,.12093,-.447667],[-.12326,.593334,.654261,.834384,.047723,.086352,-.542281]],[[-.004688,658e-6,.070079,-.039478,.027399,-.004603,.998834],[.082739,.114323,-.366433,.22647,.017681,.052157,.97246],[.116793,.124445,-.357138,.200784,.070348,.096165,.972363],[.130761,.108655,-.321069,.054534,.053313,.129712,.988614],[.130732,.089671,-.339855,.172893,.080945,.086361,.977803],[-.146195,.069438,.28723,-.168832,-.019765,-.085044,.98177],[-.095013,.634464,.584862,.772989,.036251,.010045,-.633303],[-.112407,.729304,.546163,.950174,.082859,.043973,-.297272],[-.113514,.736678,.570205,.916447,.056007,.01239,-.396022]],[[-.060122,-.019003,.097028,-.04454,.060892,-.032868,.996608],[.087283,.091971,-.331613,.213504,.041291,.064405,.973942],[.138627,.074794,-.165802,.031747,.074704,.109126,.990708],[.126922,.037139,-.12482,-.103205,.062367,.03681,.99202],[.123568,.013922,-.135958,.010389,.072756,-.008175,.997262],[-.09707,-.011996,.078984,-.035652,.004935,-.053562,.997916],[-.095627,.700811,.452173,.842665,.06821,-.015799,-.533867],[-.09327,.784893,.43286,.958148,.040347,-.023443,-.282443],[-.090425,.793213,.45627,.924142,.006233,-.049653,-.378758]],[[-.116302,-.025347,.169301,-.065747,.068501,-.061786,.993563],[.044597,.016278,-.146888,.117298,.066966,.042853,.989909],[.140025,.061715,.079828,-.121054,.072118,.126327,.98193],[.120347,.032017,.0902,-.10522,.040248,.030506,.993166],[.117228,.008116,.078198,.018756,.049806,-.012287,.998507],[-.078536,.043238,-.296308,.210301,.045975,-.027293,.976174],[-.077823,.640013,.355513,.782155,.063972,-.032237,-.618953],[-.061628,.726963,.368661,.911835,.003677,-.072232,-.404135],[-.055495,.72894,.392936,.863041,-.032155,-.098176,-.494457]],[[-.104524,-.026228,.190373,-.082679,.069334,-.056651,.992546],[.015789,-.02471,.108107,-.041727,.136783,.014805,.989611],[.136735,.080891,.287885,-.240565,.103882,.125225,.956899],[.118965,.05594,.321944,-.230619,.011374,.026934,.972605],[.116367,.022892,.310245,-.019506,.012738,-.011468,.999663],[-.112597,.178636,-.50193,.351555,.095703,-.024118,.93095],[-.047065,.47122,.282881,-.615184,-.054043,.066033,.783752],[-.036972,.51958,.320613,.741855,.029251,-.101536,-.662183],[-.029191,.507168,.341326,-.665903,69e-5,.137285,.733298]],[[-.061626,-.017508,.15618,-.088631,.072685,-.032624,.992873],[.047293,.056824,.382093,-.234668,.205833,-.00638,.950012],[.133005,.124216,.427603,-.307037,.185392,.077257,.930263],[.137585,.134842,.492527,-.477611,.143343,.04649,.865551],[.134072,.100411,.499579,-.276206,.13701,-.016098,.951146],[-.123403,.244798,-.594219,.392253,.113555,-.019864,.912605],[-.038178,.294933,.116643,-.414433,-.066867,.06703,.905141],[-.042398,.323023,.157465,-.567721,-.090444,.068964,.815326],[-.035678,.302618,.1708,-.479818,-.071901,.114861,.86684]],[[-.042723,.011063,.144675,-.090309,.074098,-.020804,.992936],[.087694,.150164,.478766,-.306324,.181715,.009994,.934369],[.129908,.254869,.568622,-.43935,.190289,.027918,.877486],[.143935,.324567,.650665,.721949,-.146933,-.01648,-.675965],[.142859,.311411,.671607,-.652139,.128589,-.031646,.746443],[-.120364,.265102,-.59839,.385562,.122079,-.013919,.914464],[-.060172,.181829,-.089575,-.180959,-.033541,.017516,.982762],[-.064787,.191407,-.042881,-.370989,-.07528,.00569,.925564],[-.060368,.166527,-.040163,-.271673,-.072055,.052046,.958276]],[[-.038137,.030863,.139052,-.086243,.069664,-.017838,.993675],[.097389,.171235,.477099,-.298911,.122144,.032553,.945872],[.142664,.484829,.658947,-.611003,.079921,.087037,.78276],[.138329,.592585,.691882,.866542,-.034652,-.083287,-.490884],[.139637,.589681,.716701,.810349,-.016871,-.051697,-.583419],[-.125557,.200406,-.492822,.315128,.14199,-.019602,.938163],[-.093755,.128231,-.268731,.054469,.035995,-.019808,.99767],[-.105005,.132418,-.231068,-.131917,-.004608,-.076789,.988271],[-.105175,.108607,-.241577,-.020116,-.020525,-.038124,.99886]],[[-.036476,.030338,.117812,-.072036,.061862,-.015474,.995361],[.09276,.136792,.416395,-.25573,.103885,.039096,.960355],[.136748,.672026,.627742,.755985,-.072649,-.092185,-.643981],[.125846,.781272,.617225,.945884,-.024353,-.085608,-.312059],[.126852,.788074,.641138,.908583,-.001954,-.060817,-.413248],[-.143426,.132713,-.361564,.235612,.145633,-.040909,.960002],[-.123024,.147882,-.417644,.265134,.055881,-.03016,.962118],[-.13442,.127022,-.355054,-.036397,.023235,-.099119,.994138],[-.136975,.100325,-.380133,.180712,-.004032,-.065211,.981364]],[[-.038076,.012225,.108793,-.061132,.037057,-.014281,.997339],[.09776,.084625,.338213,-.196334,.051251,.057401,.977513],[.123605,.80246,.52452,.858213,-.060285,-.092789,-.501225],[.103038,.885651,.506999,.965865,.009452,-.070312,-.249141],[.102316,.895428,.529914,.933558,.034643,-.051308,-.35304],[-.137865,.080603,-.265659,.174321,.079146,-.057353,.979826],[-.122551,.142107,-.419367,.306753,-.015744,-.055113,.950062],[-.141888,.094542,-.307783,-.181231,-.02562,-.115037,.976353],[-.143698,.056354,-.330635,.114439,-.05205,-.065986,.989869]],[[-.006238,-.007576,.11809,-.063403,-.010675,.002505,.997928],[.025726,.006011,.184695,-.103371,.055606,.016623,.992948],[.124474,.817568,.39841,.901077,-.115797,-.050384,-.414866],[.109991,.864601,.401383,.945483,-.040797,-.035889,-.321108],[.1094,.871111,.425324,.907549,-.013119,-.009352,-.419636],[-.141215,.094364,-.317211,.2025,.003767,-.077458,.976207],[-.13406,.061161,-.141202,.026237,.011667,-.070289,.997113],[-.123366,.036202,-.098899,-.115093,.020293,-.026137,.992803],[-.122021,.01112,-.11253,.022978,.0093,.008706,.999655]],[[.0474,-.018712,.121969,-.058941,-.042679,.029592,.99691],[.005009,-.006223,-.145178,.092249,.042275,.009173,.994796],[.091491,.710682,.356401,.844064,-.123869,.026015,-.521091],[.097404,.739976,.350495,.896937,-.13121,.020136,-.421762],[.096402,.741483,.37523,.851487,-.099931,.059003,-.511373],[-.132317,.038994,-.173589,.114087,-.047679,-.083243,.988828],[-.131357,.059699,.097608,-.143176,.006699,-.081787,.986289],[-.116103,.041005,.12541,-.182477,.04904,-.018965,.981803],[-.11561,.008803,.10949,.028539,.04324,.008272,.998623]],[[.067221,-.022135,.099667,-.051631,-.047152,.039094,.996786],[.034031,.102881,-.427606,.264478,-.008706,.017169,.9642],[.065873,.490689,.294195,-.657553,.106809,-.031324,.745141],[.063782,.538779,.323982,.790531,-.105159,.061408,-.600193],[.059138,.530524,.347012,.724906,-.075448,.102735,-.676952],[-.142039,.010409,.105817,-.063734,-.091292,-.080265,.990536],[-.130532,.073534,.298619,-.24339,-.021708,-.073772,.966875],[-.113379,.065749,.350403,-.311833,.064105,-.010623,.947912],[-.112954,.018703,.335105,.037287,.074354,.002916,.99653]]],walk:[[[29e-5,.038596,-.010378,.001815,.016968,.001708,.999853],[.019259,.108652,-.308345,.174636,.092238,.03197,.979782],[.089821,.139319,.041922,-.182132,.081074,.073824,.977141],[.099309,.151359,.093022,-.360728,.070894,.091528,.925458],[.099406,.118973,.092595,-.192419,.079521,.040722,.977238],[-.128703,.066198,-.062613,.029597,-.039886,-.076479,.995833],[-.086047,.050158,-.040395,.014926,-.019155,-.033191,.999154],[-.087166,.040376,-.007142,-.097219,-.013893,-.032124,.994647],[-.084903,.014921,-.022712,.052514,-.026014,.007475,.998253]],[[-.004159,.04532,.007158,-.004835,.010537,129e-6,.999933],[.039055,.123738,-.313962,.181681,.080999,.043228,.979062],[.081768,.107534,-.130119,-.00812,.089802,.070304,.993442],[.097279,.106726,-.078925,-.196825,.080011,.107273,.971262],[.096914,.077817,-.088749,-.041975,.097048,.055699,.992833],[-.135022,.070184,.053043,-.037426,-.060862,-.076072,.994539],[-.085488,.049573,.019144,.011672,-.019144,-.029676,.999308],[-.086964,.041027,.04986,-.091361,-.013906,-.030293,.99526],[-.084618,.015963,.034283,.055311,-.026003,.009209,.998088]],[[.005972,.041072,.023625,-.011037,.001616,.006607,.999916],[.062204,.119478,-.301837,.178865,.061932,.053429,.980468],[.063484,.119475,-.300545,.168725,.091142,.058639,.979687],[.084113,.103935,-.248944,-.037269,.077454,.112281,.989952],[.082885,.079856,-.266902,.113825,.101137,.062137,.986384],[-.131274,.069216,.115274,-.074331,-.090825,-.069779,.990634],[-.084589,.04765,.080336,-.018651,-.036351,-.029491,.99873],[-.086015,.040378,.108584,-.095861,-.016962,-.024524,.994948],[-.083302,.015262,.093347,.049788,-.028024,.015386,.998248]],[[.033157,.026787,.032095,-.014317,-.012873,.022126,.99957],[.078145,.124749,-.344319,.209543,.032554,.058017,.975534],[.042835,.156274,-.42883,.287606,.074127,.036457,.95418],[.063365,.135114,-.38703,.110883,.056988,.09585,.987558],[.061012,.117066,-.412756,.274443,.084179,.049314,.956642],[-.11842,.056295,.143937,-.092577,-.122988,-.058954,.98632],[-.077694,.04003,.136859,-.069604,-.088784,-.022632,.993358],[-.086027,.039453,.168858,-.109481,-.021395,-.02309,.99349],[-.083091,.013699,.154022,.039494,-.031622,.017611,.998564]],[[.047349,.008271,.036515,-.016561,-.025852,.03106,.999046],[.088451,.143746,-.413758,.256454,.008559,.060376,.964631],[.033118,.178897,-.500163,.337171,.052533,.018493,.939795],[.046934,.163541,-.475404,.231866,.038509,.061065,.970065],[.04336,.152494,-.505539,.398713,.064321,.019277,.914614],[-.110008,.042399,.188119,-.119853,-.146858,-.04802,.980695],[-.070232,.029707,.196474,-.117238,-.133844,-.009034,.984002],[-.086867,.03773,.228614,-.12055,-.024896,-.022505,.99214],[-.083728,.010992,.21351,.037984,-.034361,.01898,.998507]],[[.038749,-.006757,.031262,-.014705,-.030832,.028666,.999005],[.085904,.130959,-.418552,.256909,.013229,.063101,.964283],[.042354,.160283,-.491889,.328815,.036566,.026867,.943304],[.054976,.137943,-.461045,.192378,.023029,.064384,.978936],[.052487,.124537,-.490715,.365369,.048284,.024494,.929287],[-.11518,.039764,.246407,-.156529,-.160262,-.0416,.973696],[-.064479,.025393,.259711,-.156473,-.149583,.008967,.976248],[-.088255,.041874,.29137,-.153195,-.027293,-.026411,.987466],[-.085128,.012646,.27628,.026319,-.035522,.016162,.998892]],[[.017329,-.016094,.001945,-.005015,-.026948,.02042,.999416],[.087582,.103342,-.391502,.231718,.015889,.068589,.970232],[.056831,.122223,-.449543,.295047,.006491,.036196,.954775],[.061101,.077905,-.396288,.051214,.0042,.045291,.997651],[.05918,.056381,-.422485,.243712,.020932,.007186,.969595],[-.136969,.056321,.312117,-.206043,-.171295,-.040715,.962573],[-.062315,.031353,.31768,-.186371,-.139505,.027419,.972138],[-.091512,.055692,.356572,-.23587,-.03758,-.03426,.970453],[-.08825,.020028,.342405,.002989,-.041181,.010733,.99909]],[[-.002137,-.019657,-.026538,.0028,-.020522,.014375,.999682],[.081953,.099563,-.401231,.229194,.017175,.070878,.970645],[.064431,.09298,-.402117,.234877,-.002678,.049173,.970777],[.061103,.042202,-.326701,-.081195,288e-6,.03067,.996226],[.058932,.014994,-.345838,.107588,.00963,-.007111,.994123],[-.140255,.062701,.329897,-.225858,-.174734,-.033412,.957778],[-.068311,.055414,.370509,-.235572,-.109535,.027962,.96526],[-.099926,.091812,.413213,-.370761,-.069075,-.058343,.924317],[-.096407,.044387,.405928,-.05212,-.067158,.002998,.996376]],[[-.0141,-.022389,-.049221,.009543,-.013741,.012332,.999784],[.058855,.11833,-.454382,.256049,.02434,.064943,.964173],[.068455,.07651,-.328342,.131252,.00483,.068738,.988951],[.06099,.038051,-.26697,-.105388,.00261,.030798,.993951],[.058843,.011133,-.283138,.064658,.0117,-.007399,.997811],[-.095458,.019211,.234063,-.167485,-.156197,-.014286,.973318],[-.078779,.110843,.409728,-.337429,-.079001,.003456,.938024],[-.11257,.168149,.441015,-.552982,-.117184,-.102427,.818528],[-.113582,.123667,.453508,-.273368,-.121249,-.030804,.95374]],[[-.02543,-.019336,-.062172,.01511,-.0058,.010194,.999817],[.045964,.110614,-.440985,.244777,.032375,.063228,.966974],[.069943,.069041,-.255116,.061647,.009757,.08002,.994837],[.059818,.037449,-.208675,-.105382,.003197,.030798,.99395],[.05765,.01055,-.224816,.064363,.012287,-.007498,.997823],[-.056696,-.013381,.078914,-.072706,-.123783,-.003125,.989637],[-.076794,.158128,.3845,-.412864,-.115496,.017314,.903274],[-.118153,.230354,.408985,-.654535,-.166757,-.10195,.730331],[-.120744,.20079,.430584,-.487272,-.166436,-.032097,.856641]],[[-.039768,-.010302,-.066996,.01965,.00213,.00496,.999792],[.047388,.09455,-.38753,.212376,.038749,.066812,.974131],[.069968,.064582,-.186185,.016516,.012028,.08201,.996422],[.059125,.038018,-.149962,-.105386,.003091,.030775,.99395],[.056952,.010977,-.166292,.066546,.01211,-.007513,.997682],[-.045125,-.008046,-.076195,.021241,-.094057,-.003487,.995334],[-.079584,.174322,.317242,-.423603,-.147532,.029852,.893254],[-.11781,.23423,.343668,-.635453,-.18849,-.069962,.745504],[-.117565,.203414,.364408,-.462009,-.181396,.004932,.868112]],[[-.051036,.004974,-.067912,.023107,.010548,-597e-6,.999677],[.05934,.078487,-.303421,.163115,.044292,.07282,.982919],[.068567,.061227,-.120793,-.010904,.012765,.075735,.996987],[.058903,.039772,-.091315,-.10538,.003286,.030803,.993949],[.056727,.012788,-.107569,.065675,.012335,-.007514,.997737],[-.042266,.030279,-.216633,.106675,-.077988,-.007115,.991205],[-.092803,.174819,.225355,-.379842,-.134707,.002693,.915187],[-.122862,.223024,.256289,-.56908,-.159992,-.078925,.802696],[-.122629,.191257,.271085,-.403081,-.158624,-.011422,.90124]],[[-.059341,.019145,-.068452,.025479,.019268,-.00616,.999471],[.073318,.066687,-.20958,.10707,.056976,.078375,.989519],[.066654,.058095,-.05695,-.031919,.013127,.066699,.997176],[.058915,.041715,-.033067,-.105352,.00381,.030925,.993947],[.056735,.014874,-.049127,.063463,.012941,-.007471,.997872],[-.048041,.085878,-.337542,.181427,-.065126,-.01502,.981131],[-.105146,.166891,.11805,-.302577,-.101302,-.0305,.947235],[-.12692,.201064,.149771,-.460182,-.113275,-.096217,.875296],[-.127312,.168133,.155862,-.295207,-.120596,-.037586,.947046]],[[-.066736,.02896,-.065877,.024737,.028262,-.011436,.999229],[.08948,.060156,-.107764,.044395,.077802,.083996,.992432],[.064134,.054029,.005347,-.047287,.012923,.05638,.997205],[.058704,.042349,.024931,-.105353,.003784,.030813,.99395],[.056529,.015669,.009085,.060998,.012972,-.007565,.998025],[-.056597,.144138,-.433705,.242699,-.051918,-.022246,.968456],[-.103615,.144556,-.01831,-.191205,-.088489,-.039329,.976762],[-.123364,.167459,.005419,-.302967,-.094299,-.105899,.942393],[-.123366,.135587,758e-6,-.140344,-.109575,-.050851,.982706]],[[-.070491,.03145,-.056421,.020441,.036823,-.014876,.999002],[.102563,.057956,-.008927,-.015427,.09789,.085688,.991381],[.060441,.048936,.064563,-.063309,.024924,.044566,.996687],[.059141,.042674,.08384,-.105355,.001861,.030764,.993957],[.057042,.016125,.068155,.059092,.011126,-.007288,.998164],[-.069322,.192012,-.500373,.288479,-.037488,-.02958,.956295],[-.092503,.128703,-.173526,-.056787,-.080799,-.035245,.994487],[-.11141,.144087,-.151224,-.147051,-.079181,-.100015,.980869],[-.110322,.115819,-.165122,.013581,-.099447,-.048422,.993771]],[[-.079654,.027788,-.040721,.012805,.046727,-.021688,.99859],[.106491,.05804,.081913,-.071506,.128008,.080018,.98595],[.052011,.042198,.114554,-.080144,.070932,.02804,.993861],[.059526,.042905,.144043,-.109939,772e-6,.029025,.993514],[.057385,.016205,.128576,.054776,.009588,-.008845,.998413],[-.10033,.20244,-.511916,.300007,-.013706,-.042582,.952888],[-.075127,.124177,-.329043,.095196,-.064536,-.016231,.993232],[-.09423,.128713,-.298684,-.013991,-.056878,-.078428,.995198],[-.092054,.10531,-.319392,.146233,-.078818,-.031829,.985591]],[[-.09193,.017873,-.022961,.003632,.058223,-.030547,.99783],[.105964,.056489,.15268,-.116249,.160512,.070137,.977652],[.040728,.034892,.165489,-.108516,.131076,.007012,.98539],[.06043,.044411,.205744,-.120735,734e-6,.025602,.992354],[.058111,.017057,.190432,.048988,.00841,-.012259,.998689],[-.126659,.16333,-.464178,.269903,.001788,-.054671,.961333],[-.065768,.132557,-.443761,.230399,-.050118,-.002588,.971801],[-.084811,.127515,-.411771,.116597,-.036471,-.063838,.990454],[-.082186,.110287,-.438448,.280173,-.061044,-.022062,.957753]],[[-.091654,.005211,-.006086,-.00493,.063312,-.0333,.997426],[.126148,.066118,.237105,-.169303,.180443,.068943,.966449],[.03029,.027553,.223362,-.128454,.160226,-.020494,.978472],[.061383,.046385,.268492,-.137259,-879e-6,.024424,.990234],[.05903,.01774,.253139,.043967,.005538,-.013178,.998931],[-.12838,.104103,-.380537,.215504,-.002695,-.058682,.974734],[-.07202,.138918,-.483093,.314426,-.031317,-.009975,.948713],[-.090296,.119524,-.44286,.156634,-.013977,-.068093,.985207],[-.088797,.104609,-.470682,.317068,-.040944,-.030722,.94702]],[[-.072305,-.009657,-.01912,-.001872,.061141,-.026538,.997775],[.154677,.077001,.294527,-.213236,.19696,.071288,.954283],[.02569,.027852,.288205,-.164769,.157938,-.047326,.972454],[.063011,.055288,.335592,-.195026,286e-6,.024422,.980494],[.060503,.022604,.321376,.017407,.002825,-.013374,.999755],[-.131163,.099134,-.397492,.22332,.002729,-.063918,.972644],[-.078396,.110997,-.460817,.280073,-.021908,-.01606,.959594],[-.087359,.078931,-.415129,.086441,-.0164,-.041759,.995246],[-.084724,.059632,-.44366,.27796,-.036041,-.00247,.959913]],[[-.044499,-.019466,-.042231,.004131,.054292,-.015858,.998391],[.164853,.079449,.317287,-.237004,.211891,.064648,.945913],[.036284,.045152,.349043,-.215261,.123852,-.047399,.967511],[.065984,.076534,.406934,-.329082,.016079,.020177,.943949],[.061961,.032677,.397011,-.015175,.002512,-.018666,.999707],[-.11875,.11441,-.449588,.250535,.004046,-.062275,.966094],[-.084642,.084067,-.408938,.199956,-.014303,-.029957,.979242],[-.086705,.050212,-.353947,-.01787,-.012909,-.030755,.999284],[-.083922,.024925,-.379214,.189691,-.026319,.008926,.98145]],[[-.022907,-.024378,-.052474,.005676,.047564,-.008726,.998814],[.08711,.023148,.231138,-.177412,.21069,.025131,.960991],[.06099,.099751,.396777,-.324915,.109465,-.00214,.939385],[.078885,.143175,.459888,-.512598,.051354,.039286,.856191],[.075118,.094203,.468046,-.177472,.03129,-.010424,.983573],[-.097511,.119895,-.474843,.261881,-.003318,-.057205,.963397],[-.090474,.071121,-.344904,.123875,-.012508,-.049122,.991002],[-.087902,.041018,-.288688,-.084361,-.009578,-.031585,.995889],[-.085651,.014581,-.30712,.088808,-.021809,.00745,.995782]],[[-.012052,-.018825,-.051229,.004655,.040403,-.007326,.999146],[.041191,-.007658,.094068,-.089283,.178957,.013131,.979709],[.075775,.167943,.392387,-.407671,.096017,.026576,.907678],[.096906,.233498,.442261,-.651007,.092807,.083418,.748744],[.09834,.202654,.463942,-.462565,.087502,.029785,.881754],[-.083176,.109215,-.449003,.243262,-.016949,-.056818,.968147],[-.093632,.065526,-.274242,.064299,-.018,-.063272,.99576],[-.087672,.039344,-.228666,-.096404,-.012867,-.031953,.994746],[-.085388,.013228,-.245289,.064228,-.024877,.007598,.997596]],[[-.002413,-.008345,-.039274,.002814,.033989,-.004606,.999408],[.025533,-.003962,-.050473,.003599,.139841,.01598,.990039],[.083673,.203649,.343554,-.432608,.101145,.033903,.895249],[.103233,.262399,.384801,-.653687,.109759,.084667,.743961],[.104779,.236091,.405546,-.504349,.104544,.030613,.856601],[-.08292,.093624,-.387149,.209289,-.023084,-.05975,.975754],[-.094524,.062221,-.206633,.027756,-.019151,-.066591,.99721],[-.08745,.039824,-.17019,-.09569,-.012921,-.031961,.994814],[-.085163,.01374,-.186839,.064822,-.02496,.007593,.997556]],[[.001899,.007705,-.026261,.0011,.027838,-.001751,.99961],[.016065,.030047,-.176681,.084546,.118509,.019809,.989149],[.092538,.2026,.26171,-.390822,.098195,.053419,.913653],[.106827,.246551,.306202,-.587386,.095978,.088708,.798685],[.108085,.21712,.322104,-.428993,.094577,.035662,.897635],[-.098325,.076558,-.288786,.155317,-.024307,-.066542,.985321],[-.092052,.05601,-.144122,.011664,-.019159,-.056436,.998154],[-.087247,.039004,-.111966,-.095279,-.012897,-.031955,.994854],[-.084979,.013178,-.128275,.061339,-.025003,.007549,.997775]],[[.001031,.025995,-.015834,513e-6,.021708,142e-6,.999764],[.012937,.077513,-.269778,.145869,.106078,.025842,.983261],[.096959,.175114,.15209,-.293994,.086277,.073935,.94903],[.107193,.20224,.20217,-.480071,.076271,.095844,.868636],[.108294,.170243,.210092,-.314503,.080908,.044844,.944739],[-.118439,.067122,-.167974,.088433,-.028904,-.074,.992909],[-.08824,.051159,-.084992,.009004,-.019048,-.041326,.998924],[-.087197,.039488,-.053668,-.095524,-.013306,-.032045,.994822],[-.084935,.013899,-.069601,.057182,-.025457,.007484,.998011]]]},H=(e,t=_)=>({p:e,b:t}),U=(e,t)=>o(e.p,b(e.b,t)),un=(e,t)=>H(U(e,t.p),t.b.map(t=>b(e.b,t))),W=(e,t,n)=>H(s(t,b(n,e)),n),G=(e,t,n)=>o(c(e,1-n),c(t,n));function dn(e){let t=p(e);return t*t*(3-2*t)}function er(e,t){let n=f(e),r=f(t),i=u(n,r),a=1/Math.max(1e-5,1+l(n,r));return _.map(e=>o(o(e,u(i,e)),c(u(i,u(i,e)),a)))}function tr(e,t,n=[0,1,0]){let r=f(s(t,e)),i=f(u(n,r));return[i,u(r,i),r]}function nr(e,t,n,r,i){let a=s(t,e),u=f(a),m=p(d(a),Math.abs(r-i)+1e-4,r+i-.001),h=(r*r-i*i+m*m)/(2*m),g=f(s(n,c(u,l(u,n))));return o(e,o(c(u,h),c(g,Math.sqrt(Math.max(0,r*r-h*h)))))}function rr(e,t){e.push(...t.b[0],0,...t.b[1],0,...t.b[2],0,...t.p,1)}function ir(e,t,n){let r=e.length-1,i=(n-Math.floor(n))*r,a=Math.floor(i),o=e[a][t],s=e[a+1][t],c=i-a,l=o[3]*s[3]+o[4]*s[4]+o[5]*s[5]+o[6]*s[6]<0?-1:1,u=[3,4,5,6].map(e=>o[e]*(1-c)+s[e]*l*c),d=Math.hypot(...u),[f,p,m,h]=u.map(e=>e/d),g=[[1-2*(p*p+m*m),2*(f*p+m*h),2*(f*m-p*h)],[2*(f*p-m*h),1-2*(f*f+m*m),2*(p*m+f*h)],[2*(f*m+p*h),2*(p*m-f*h),1-2*(f*f+p*p)]];return H([0,1,2].map(e=>o[e]*(1-c)+s[e]*c),g)}function K(e,t,n,r){let i=f(G(e.b[0],t.b[0],r)),a=f(u(i,G(e.b[1],t.b[1],r)));return W(n,G(U(e,n),U(t,n),r),[i,u(a,i),a])}function q(e,t,n,r,i,a,o,{seed:s=0,middle:c,detail:l=!1,far:u=!0}={}){let d=e.put(t,n.p,[1,1,1],r,i,n.b,a,s,!l,l?34:120);return d.r=o,c&&(d.center=U(n,c)),u&&!e.view&&(d.lod={shape:t+1,distance:5.5}),d}var J={Metal:35,Polymer:36,Steel:37,Shell:38,Glove:39,Nylon:40,Paint:41,Camo:42};function ar(e,t,n){q(e,S.GunMetal,t,3093301,J.Metal,.42,.52),q(e,S.GunRubber,t,1776926,J.Polymer,.68,.42),q(e,S.GunLoader,t,2830128,J.Shell,.5,.26),q(e,S.GunSteel,t,9210500,J.Steel,.3,.5,{detail:!0}),q(e,S.GunAccent,t,oe[n],J.Paint,.45,.24,{detail:!0})}var or=H([0,-.083,.038],y(0,.22)),sr=H([0,-.085,-.126]),cr=e=>[e*.066,-.044,.082];function lr(e,t,n){q(e,n,t,5592652,J.Glove,.86,.14),q(e,n+2,t,1908769,J.Polymer,.6,.14,{detail:!0})}var Y=ln.pivot,ur=[1,1,1];function dr(e,t,n){let r=e.items.length,i=t.out?n-t.outAt:0,a=t.out?dn((i-.16)/.52):0,m=t.prone,h=dn(m*3.5),g=t.gait*(1-a)*(1-m),_=t.v[1]!==0&&!t.out?p(t.p[1]/.3)*(1-m):0,v=p(t.speed/.9)*m*(1-a),x=l(t.v,b(y(t.yaw),[1,0,0]))*(1-a),C=t.out?.42*Math.exp(-5.5*i)*dn(i/.07):0,w=f(s(t.impact,o(t.p,[0,t.eye*.75,0]))),T=[l(w,b(y(t.yaw),[1,0,0]))*C,l(w,b(y(t.yaw),[0,0,1]))*C],E=dn((t.speed-1.5)/1.85),D=t.cycle+t.id*.287,O=Array.from({length:24},()=>H([0,0,0])),k=H(o(t.p,[0,-.009,0]),y(t.yaw)),A=H([0,0,0],y(t.lowerYaw));for(let e=0;e<=8;e++){let t=H([0,0,0]),n=K(ir(ln.walk,e,D),ir(ln.run,e,D-.016),Y[e],E);O[e]=un(A,K(t,n,Y[e],g))}let j=p((1.56-t.eye)/.48)*(1-a)*(1-h),M=o(U(O[0],Y[0]),[0,-j*.397,j*.074]);if(j>.001||_>.001){O[0]=W(Y[0],M,O[0].b);for(let e of[1,5]){let n=U(O[0],Y[e]),r=o(U(O[e+2],Y[e+2]),[0,_*(e===1?.2:.11),_*.12]),i=s(Y[e+1],Y[e]),a=s(Y[e+2],Y[e+1]),c=nr(n,r,b(A.b,[e===1?-.28:.28,.03,-1]),d(i),d(a)),l=dn(Math.max(j,_)*5);if(O[e]=K(O[e],W(Y[e],n,er(i,s(c,n))),Y[e],l),O[e+1]=K(O[e+1],W(Y[e+1],c,er(a,s(r,c))),Y[e+1],l),_>.001)for(let n of[e+2,e+3])O[n]=W(Y[e+2],r,y(t.lowerYaw,-.45*_))}}let N=Math.atan2(Math.sin(t.bodyYaw-t.yaw),Math.cos(t.bodyYaw-t.yaw)),P=y(N),F=b(P,[0,0,1]),I=Math.sin(D*Math.PI*2),L=0;if(h>0){let e=d(s(Y[16],Y[0])),n=t.eye-.17,r=Y[0][1]+(.15-Y[0][1])*dn(m);L=Math.acos(p((n-r)/e,.05,.995));let i=o([0,r,.02],c(F,Math.sin(L)*e));O[0]=K(O[0],W(Y[0],i,y(N,-L,.16*I*v)),Y[0],h);for(let e of[1,5]){let n=e===1?-1:1,r=U(O[0],Y[e]),i=s(Y[e+1],Y[e]),a=s(Y[e+2],Y[e+1]),l=(d(i)+d(a))*.985,u=Math.max(0,n*I)*.34*v,f=.11+(t.dive>0&&t.v[1]!==0?.1:0),p=Math.max(0,r[1]-f),g=Math.sqrt(Math.max(.01,l*l-p*p))*dn(m*1.6)-u,_=o(o([r[0],f,r[2]],c(F,g)),b(P,[n*(.09*m+u*.6),0,0])),x=nr(r,_,b(P,G([n*.25,-.1,-1],[n,-.12,-.35],dn(m))),d(i),d(a));O[e]=K(O[e],W(Y[e],r,er(i,s(x,r))),Y[e],h),O[e+1]=K(O[e+1],W(Y[e+1],x,er(a,s(_,x))),Y[e+1],h);let S=W(Y[e+2],_,y(N,-1.3*dn(m)));for(let t of[e+2,e+3])O[t]=K(O[t],S,Y[e+2],h)}}let R=Math.sin(D*Math.PI*2)*g,ee=Math.sin(n*2.53+t.id)*.007,te=-.157-.136*E*g+a*.19-.26*j,ne=W(Y[0],o(M,[0,ee,0]),y(.07*R+.14+t.lowerYaw*.19,te-T[1],.039*R-p(x*.026,-.12,.12)+T[0]+.013*Math.sin(n*.71+t.id*2))),re=h>0?K(ne,W(Y[0],U(O[0],Y[0]),y(N*.6+T[0],.1-L,.2*I*v)),Y[0],h):ne;O[9]=K(O[0],re,Y[9],.54),O[10]=K(O[0],re,Y[10],.86);for(let e of[11,12,16,17,18,19,20])O[e]=re;let ie=U(re,Y[16]),ae=o(ie,[.016,.14,-.045]),se=t.pitch-.095*E*g-.93*a+.031*t.recoil,ce=t.reload>0&&!t.out?1-t.reload/1.75:0,le=(e,t)=>dn((ce-e)/t),ue=ce?le(0,.16)-le(.8,.2):0,z=ce?le(.2,.2)-le(.72,.14):0,B=H(o(ie,[.067+.015*R,.014-.028*E*g-.148*a+.05*m-.05*ue+.02*I*v,-.281+.038*t.recoil-.07*(t.dive>0?m:0)]),y(t.lowerYaw*.05-.1+.07*I*v,se+.16*ue,-.14-.16*a+.42*ue)),de=un(k,B);for(let n of[-1,1]){let r=n<0?13:21,l=U(re,Y[r]),d=n<0?sr:or,p=U(B,U(d,cr(n))),h=n<0?G(G(p,G(o(ie,[-.2,-.46+.36*m,.06]),U(B,[-.05,.27,-.02]),z),ue),o(ie,[-.326+.05*Math.sin(i*7),.436-.12*m,0]),a):p;if(n<0&&z>.02){let t=U(B,[0,.215,.003]),n=o(h,c(f(s(h,t)),.13));e.beam(U(k,t),U(k,n),.062,6777696,14)}let g=nr(l,h,G([n*.65,-1,.26],[n,-.22,.45],m),.241,.249),_=W(Y[r],l,er(s(Y[r+1],Y[r]),s(g,l))),v=W(Y[r+1],g,er(s(Y[r+2],Y[r+1]),s(h,g)));O[r]=_,O[r+1]=v,O[r+2]=v;let y=n<0?Math.max(ue,a):0,x=tr(h,g),C=H(s(h,b(x,cr(n))),x);lr(e,un(k,K(un(B,d),C,[0,0,0],y)),n>0?S.HandRight:y>.5?S.HandOpen:S.HandLeft);let w=f(s(g,l)),T=f(u(w,[0,0,1]));q(e,S.Armband,un(k,H(G(l,g,.48),[T,w,u(T,w)])),t.team?2202054:0xe5ac1a,J.Nylon,.8,.1)}let et=e.put(S.Athlete,k.p,ur,t.team?8885922:0xb5b6a1,18,k.b);et.palette=e.bones.length/16,et.r=1.88;for(let t of O)rr(e.bones,t);let V=un(k,H(ae,y(.045*R,t.pitch*.68-.07,.035*R)));q(e,S.Helmet,V,3158835,J.Polymer,.52,.24),q(e,S.HelmetSeal,V,1382168,J.Polymer,.78,.22),q(e,S.HelmetLens,V,t.team?3303288:0xa5723b,22,.18,.2,{detail:!0}),q(e,S.HelmetBadge,V,oe[t.team],J.Paint,.5,.2,{detail:!0});let tt=un(k,re),nt=[0,1.13,.13];q(e,S.Pods,tt,4869708,J.Polymer,.4,.3,{middle:nt}),q(e,S.Harness,tt,3816499,J.Nylon,.86,.34,{middle:nt});let rt=e.put(S.Card,U(tt,[0,1.265,.1672]),[.182,.162,1],0xffffff,17,tt.b);if(rt.data[11]=t.id,rt.shadow=!1,ar(e,de,t.team),t.out)for(let n=r;n<e.items.length;n++)e.items[n].data.splice(20,4,...t.impact,1+t.team)}function ei(e,t,n,r){let i=H(n,tr(t,n,[0,0,-1]));q(e,S.Sleeve,i,5921354,J.Camo,.9,.45,{far:!1}),q(e,S.Gauntlet,i,4934723,J.Glove,.86,.12,{far:!1}),q(e,S.Cuff,i,1776926,J.Polymer,.7,.1,{far:!1}),q(e,S.Piping,i,oe[r],J.Nylon,.7,.13,{far:!1})}var ti=class{decals=new C;spray=new C;hit(e,t){let n=e.normal,r=ae[e.player.team];if(!e.target){let i=se(this.decals,e.p,n,.29+Math.random()*.23,r,Math.random()*99);i.data[20]=t}for(let i=0;i<19;i++){let i=.007+Math.random()*.022,a=this.spray.put(S.Sphere,e.p,[i,i,i],r,13,_,.24,t,!1),s=o(c(n,Math.random()*2),[Math.random()*3-1.5,Math.random()*3-.5,Math.random()*3-1.5]);a.data.splice(20,3,...s),a.r=2}}frame(e,t,n,r){let i=new C;for(let n of e.players)n!==t&&(!n.out||e.clock-n.outAt<2.15)&&dr(i,n,e.clock);for(let t of e.balls)i.put(S.Sphere,t.p,[.035,.035,.035],ae[t.owner.team],13,_,.2,e.clock,!1);this.spray.items=this.spray.items.filter(t=>e.clock-t.data[11]<.32);let a=i.items.length;t.out||dr(i,t,e.clock);for(let e of i.items.slice(a))e.ghost=!0;return t.out||function(e,t,n,r,i){let a=n.sprint,s=n.ads,l=p(n.speed/3.8)*(1-.81*s),u=Math.sin(n.stride-.41)*l,d=Math.cos(n.stride*2-.45)*l,[m,h]=t.aim??[t.yaw,t.pitch],g=H(t.rest?G(t.rest,t.eye,.62):t.eye,y(t.yaw+(m-t.yaw)*.8,t.pitch+(h-t.pitch)*.8,(t.roll??0)*.55)),v=n.reload>0?1-n.reload/1.75:0,x=(e,t)=>dn((v-e)/t),C=x(0,.28)-x(.76,.24),w=x(.01,.145)-x(.82,.17),T=x(.18,.254)-x(.696,.18),E=x(.245,.238)-x(.644,.121),D=Math.sin(r*2.15-.23)*.0035*(2-n.energy),O=p(n.v[1]*-.005,-.026,.026),k=n.dive>0?Math.sin(Math.PI*p(1-n.dive/.95)):0,A=p(n.speed/.9)*n.prone*(1-s)*(1-k),j=Math.sin(n.stride*1.5)*A,M=un(g,H([.19-.099*s+.013*u+a*.028*u+i[0]-.047*C-.05*k+.022*j,-.212+.139*s+D+.009*d+.014*a*d+.009*n.recoil-a*.085-C*.074+i[1]+O+n.landing*.33+.05*k+.012*Math.abs(j),-.525+.048*s+.041*n.recoil+.029*a+.007*d-.041*C-.09*k-.03*j],y(-.314+.174*s-.36*a-.112*C+.017*u+.1*k+.09*j,.222-.108*s+.055*n.recoil-.15*a+.021*a*d-.18*C+.008*d,-.305-.34*s-.39*a+.73*C+u*.032+.4*k+.13*j)));e.view=!0,ar(e,M,n.team);let N=un(M,or);ei(e,U(g,[.406,-.406,-.087]),U(N,cr(1)),n.team),lr(e,N,S.HandRight);let P=un(M,sr),F=U(M,[0,.208,.003]),I=U(g,[-.274,-.476,-.36]),L=f(b(g.b,[-.89+.42*E,-.55+1.43*E,.13])),R=G(I,o(F,b(g.b,[-.136*(1-E),.032+.061*(1-E),.02])),T),ee=o(R,c(L,.126)),te=G(P.p,ee,w),ne=U(g,[-.308-.155*T,-.409+.139*T,-.113]),re=K(P,H(te,tr(te,o(te,b(g.b,[0,.04,1])),L)),[0,0,0],w);if(ei(e,ne,U(re,cr(-1)),n.team),lr(e,re,w>.5?S.HandOpen:S.HandLeft),v>.14&&v<.9){let t=tr(R,o(R,c(L,.248)),b(g.b,[0,0,1]));if(q(e,S.PodTube,H(R,t),5988440,J.Polymer,.42,.28,{far:!1}),v>.44&&v<.68)for(let t=0;t<9;t++){let i=(v*21+t*.213)%1;e.put(S.Sphere,o(G(R,F,i*i),[Math.sin(t*13)*.014,0,.016*Math.cos(t*23)]),[.017,.017,.017],ae[n.team],13,_,.26,r,!1)}}e.view=!1}(i,n,t,e.clock,r),[this.decals,this.spray,i]}},ni=e=>Math.atan2(Math.sin(e),Math.cos(e)),ri=class{stiffness;friction;x=0;v=0;constructor(e,t){this.stiffness=e,this.friction=t}step(e,t=0){let n=Math.ceil(e/.008);for(let r=0;r<n;r++)this.v+=((t-this.x)*this.stiffness-this.v*this.friction)*(e/n),this.x+=this.v*(e/n);return this.x}},ii=class e{who;yaw=0;pitch=0;tilt=new ri(110,15);nod=new ri(190,17);frameX=new ri(130,13);frameY=new ri(130,13);lastYaw=0;lastPitch=0;shots=0;strides=0;airborne=!1;haze=0;look(t,n,r,i){let a=i.motion;this.who!==t&&(Object.assign(this,new e,{who:t}),this.yaw=this.lastYaw=t.yaw,this.pitch=this.lastPitch=t.pitch,this.shots=t.shots,this.strides=Math.floor(t.stride/Math.PI));let c=1-.72*t.ads,u=.052*a*c;this.yaw+=ni(t.yaw-this.yaw)*(1-Math.exp(-17*r)),this.pitch=m(this.pitch,t.pitch,19,r),this.yaw=t.yaw-p(ni(t.yaw-this.yaw),-u,u),this.pitch=t.pitch-p(t.pitch-this.pitch,-u,u);let d=ni(t.yaw-this.lastYaw)/r,f=(t.pitch-this.lastPitch)/r;this.lastYaw=t.yaw,this.lastPitch=t.pitch;let h=b(y(t.yaw),[1,0,0]),g=l(t.v,h),_=Math.floor(t.stride/Math.PI);_!==this.strides&&t.v[1]===0&&t.prone<.3&&(this.nod.v-=(.05+.2*t.sprint)*p(t.speed/3)*c*a,this.tilt.v+=(_%2?1:-1)*(.05+.15*t.sprint)*c*a),this.strides=_,t.shots!==this.shots&&(this.nod.v+=.085*a,this.tilt.v+=.16*Math.sin(t.shots*12.9898)*a*c),this.shots=t.shots;let v=t.v[1]!==0;this.airborne&&!v&&(this.nod.v-=(t.dive>0?2.5:.6)*a,t.dive>0&&(this.tilt.v+=2.1*a*(g<0?-1:1))),this.airborne=v;let x=(p(-g*.0075,-.034,.034)+p(-d*.0095,-.05,.05))*c,S=this.tilt.step(r,x*a),C=this.nod.step(r),w=p(t.speed/3)*c*(1-t.prone),T=t.sprint,E=t.stride,D=1+1.6*(1-t.energy),O=(.0021+8e-4*w)*D*(1-.6*t.ads)*a,k=this.yaw+O*(Math.sin(n*.83)+.6*Math.sin(n*1.91+1.3))+Math.sin(E)*(.0035+.009*T)*w*a,A=this.pitch+t.recoil*.0075+C+O*(Math.sin(n*2.15)+.5*Math.sin(n*1.27+.4))+Math.cos(E*2+.5)*(.003+.0085*T)*w*a;if(S+=O*.8*Math.sin(n*.61+2)+Math.sin(E+.3)*(.004+.012*T)*w*a,t.prone>.02){let e=p(t.speed/.9)*t.prone*a;if(S+=Math.sin(E*1.5)*.034*e,k+=Math.cos(E*1.5)*.013*e,t.dive>0){let e=p(1-t.dive/rn);A-=.17*Math.sin(Math.PI*p(e*2.1))*a,S+=p(g*.03,-.17,.17)*Math.sin(Math.PI*e)*a}}A=p(A,-1.5,1.5);let j=Math.sin(n*2.15)*.0024*D,M=b(y(t.yaw),[Math.sin(E)*(.013+.011*T)*w,j-Math.abs(Math.cos(E))*(.021+.026*T)*w+t.landing,0]),N=s(b(y(t.yaw,A,S),[0,.075,-.085]),[0,.075,0]),P=o(o(t.head,M),N);P[1]=Math.max(P[1],t.p[1]+.17);let F=this.frameX.step(r,p(-d*.0042,-.026,.026)*a),I=this.frameY.step(r,p(f*.004,-.02,.02)*a-C*.2),L=Math.max(0,Math.sin(n*2.15))**3;this.haze=m(this.haze,p(1.05-t.energy)*(.55+.45*L),1.7,r);let R=.21*i.helmet,ee=i.fov-11*t.ads+4*t.sprint;return{eye:P,yaw:k,pitch:A,roll:S,fov:Math.atan(Math.tan(ee*Math.PI/360)*(1+R))*360/Math.PI,lens:[R,i.helmet,0,0],visor:[i.helmet,F,I,this.haze*i.helmet],aim:[t.yaw,t.pitch],rest:t.head}}},ai=0,oi=0;function si(e,t){let n=z(e);n.textContent!==String(t)&&(n.textContent=String(t))}function ci(){ai=oi=0,z(`splash`).replaceChildren()}{let e=x(701),t=document.createElement(`canvas`);t.width=920,t.height=440;let n=t.getContext(`2d`);n.fillRect(0,0,920,440),n.globalCompositeOperation=`destination-out`;for(let t=0;t<22e3;t++){let t=.5+e()**8*4;n.globalAlpha=e()*.96,n.fillRect(e()*920,e()*440,t,t*(.35+e()*.65))}for(let t=0;t<145;t++){n.save(),n.translate(e()*920,e()*440),n.rotate(e()*Math.PI);for(let t=0;t<70;t++)n.globalAlpha=e(),n.fillRect((e()-.5)*e()*56,(e()-.5)*e()*14,e()*4,e()*1.95);n.restore()}z(`home`).style.setProperty(`--worn`,`url(`+t.toDataURL()+`)`);for(let t=0;t<96;t++){let t=document.createElement(`i`),n=.8+e()**3*2.5;t.style.cssText=`left:`+e()*97+`%;top:`+e()*100+`%;width:`+n+`px;height:`+n+`px;animation-duration:`+(6+e()*13)+`s;animation-delay:-`+e()*20+`s`,z(`dust`).append(t)}}var{world:li,boxes:ui}=function(){let e=new C,t=[],n=x(249),r=x(23394),i=x(8817),a=e.put.bind(e),s=e.beam.bind(e);function l(e,n,r){t.push({p:e,half:c(n,.5),material:r})}let u=(e,t,r=2,i=0xffffff)=>a(S.Box,e,t,i,r,_,.78,n());a(S.Box,[0,-.12,0],[110,.24,110],0xf0f4ea,1,_,.88,0,!1),l([0,-.12,0],[110,.24,110],1);function d(t,i,d,f,p=!1,m=0,h=!1){let g=(e,n,r)=>p?[t+r,n,i+e]:[t+e,n,i+r],_=(e,t,n)=>p?[n,t,e]:[e,t,n],y=h?5:2,b=h?.52:.18;if(l(g(0,f/2,0),_(d,f,b),y),h)u(g(0,f/2,0),_(d,f,b),y,0xe5dfcc),u(g(0,f-.026,0),_(d+.008,.058,b+.035),5,0xfff4dd);else{let e=Math.ceil(f/.208);for(let t=0;t<e;t++){let n=f/e;u(g(0,(t+.5)*n,0),_(d+r()*.045,n-.005,b-r()*.009),2,r()<.48?0xffebd9:0xe2d1bd)}u(g(0,f*.5,0),_(d-.05,f-.01,.085),2,4012082),u(g(0,f+.012,0),_(d+.046,.042,b+.024),6,0xefd9bf)}for(let t of[-1,1]){if(!h){u(g(t*(d*.5-.18),f*.5,0),_(.16,f+.14,.28),6,0xdecdb7);for(let e=0;e<2;e++)u(g(0,.08+e*(f-.16),0),_(d,.034,.196),6,0xcdbeaf)}let i=p?[t,0,0]:[0,0,t];if(!h){for(let e of[-1,1])for(let n=0;n<5;n++){let r=g(e*(d*.5-.18),.09+n*(f-.16)*.25,t*.142);s(r,o(r,c(i,.009)),.039,7036231,33,.039,.49)}let e=d*.5-.26,n=g(-e,.125,t*.125),r=g(-e+Math.min(1.22,d*.27),f-.114,t*.125);s(n,r,.066,0xd3bea0,6,.116,.75,S.Box)}if(m){let e=v(c(i,-1));a(S.Card,g(0,f*.54,t*(b/2+.013)),[f*.68,f*.68,1],0xffffff,10,e,.8,Math.floor(r()*8),!1),u(g(d*.5-.46,f/2,0),_(.09,f,b+.008),0,9926974)}for(let r=0;r<d*3.5;r++){let r=(n()-.5)*(d-.68),a=.22+n()*(f-.44);se(e,g(r,a,b*.5*t),i,.065+n()**3*.45,[0xce9d36,3241610,9015879,0xb47e46][Math.floor(n()*4)],n()*50)}}}function f(e,t){l([e,.64,t],[1.52,1.28,1.52],2);for(let n of[.065,1.215])a(S.Cylinder,[e,n,t],[1.8,.13,1.8],0xeadcca,2);a(S.Cylinder,[e,.64,t],[1.22,1.07,1.22],0xdbcbb7,6);for(let n=0;n<10;n++){let r=n*.628;a(S.Cylinder,[e+Math.sin(r)*.73,1.28,t+Math.cos(r)*.73],[.048,.025,.048],6246722)}}function p(e,t,i){let o=11+n()*13,c=.28+n()*.52;i&&l([e,o/2,t],[c,o,c],3);let u=n(),d=r()*6.28,f=!i&&u>.26,p=f?S.SpruceWood:S.FirWood,m=i?.63+c*.38:.44+.38*u,h=[m,o/15,m],g=[e,-.095,t],_=y(d),v=a(p,g,h,0xc7b699,3,_,.89,u),b=a(p+1,g,h,u<.4?0xacc19b:0xc6c69c,f?27:9,_,.86,u);for(let n of[v,b])n.shadow=e>=-21&&t<=27,n.center=[e,o*.5,t],n.r=Math.hypot(o*.55,m*6.9),n.lod={shape:n.shape+2,distance:i?23:16};if(i){a(S.Cylinder,[e,1.29,t],[c*1.036,.072,c*1.036],0xa0873c,14);for(let n=0;n<9;n++){let i=n*.698+d,a=Math.sin(i),o=Math.cos(i),l=c*(.91+r()*.55),u=[e+a*c*.2,c*.87,t+o*c*.2],f=[e+a*c*.72,.076,t+o*c*.72];s(u,f,c*.24,0xb09e82,3,c*.28),s(f,[e+a*l,-.07,t+o*l],c*.19,0xaa9b82,3,c*.2)}}}for(let e of[-1,1]){for(let t=-3;t<=3;t++)u([e*15.25,1.02,t*6],[.19,2.04,6],2,0xbfbcaf),u([e*15.18,1.9,t*6-3],[.22,3.8,.2],6);l([e*15.25,1.6,0],[.22,3.2,43],2),u([0,1.18,e*21.2],[30.5,2.36,.2],2,0xc6beb0),l([0,1.5,e*21.2],[30.5,3,.2],2);for(let t=-3;t<=3;t++)u([t*4.4,1.6,e*21.06],[.18,3.2,.16],6);for(let t of[-1,1])d(t*4,e*14,4.8,t===e?2.05:1.28,!1,1),d(t*11.1,e*11.5,4.1,1.47,!1,0,!0),d(t*7.65,e*8.7,3.8,1.9,!0),d(t*11.2,e*3.8,4.2,2.05,!1,1),f(t*12.5,e*16.5),t===e?p(7*t,16.9*e,!0):p(13.4*t,8*e,!0);d(e*2,e*7.8,4.3,1.46,!1,0,!0),d(-e*3.3,e*6.5,3.2,1.95,!1,1),d(e*7.7,0,2.85,1.25,!0),f(-e*2,e*10.8),f(e*6.2,e*6.6),f(e*11.2,-e*.35),d(0,e*1.65,5.1,1.19),u([0,2.67,e*1.65],[5.16,.63,.19]);for(let t of[-2.43,0,2.43]){let n=[t,1.5,e*1.65],r=[.18,3.08,.28];u(n,r,6),l(n,r,6)}l([0,2.67,e*1.65],[5.16,.63,.19],2),u([0,2.69,e*1.77],[1.7,.36,.02],0,0xcea328);for(let t=0;t<3;t++)a(S.Box,[t*.195-.19,2.69,e*1.79],[.12,.24,.02],2171684,0,y(0,0,-.36));for(let t=0;t<16;t++)p(e*(20.5+n()*12),(t+n())*3.9-31,!1),t<9&&p((t+n())*4.4-20,e*(26.5+n()*9),!1)}u([0,3.05,0],[5.75,.16,4.08],6),l([0,3.05,0],[5.75,.16,4.08],6);for(let e=0;e<2300;e++){let t=n()*35-17.5,r=n()*47-23.5,o=Math.sin(t*1.6+r*.21)+Math.cos(r*1.47-t*.52)>.84;if(!o&&n()<.52)continue;let s=o&&(Math.abs(t)>12.2||Math.abs(r)>18.2)&&n()<.42,c=(s?1.4:1)*(.55+n()),l=s?[S.Fern,S.FernWide,S.FernSmall][e%3]:n()<.47?S.Grass:S.Sprig,u=l===S.FernWide?.72:1,d=a(l,[t,-.012,r],l===S.Sprig?[6,2.5,6]:[c*1.6*u,c*u,c*1.6*u],[0xe2d492,0xb3c29a,0xd8c9a0,0xc4cf9c][Math.floor(i()*4)],s?7:8,y(e),.8,e,s,s?28:17);l===S.FernWide&&(d.thin={shape:S.Fern,distance:5})}for(let e=0;e<800;e++){let t=i()*31-15.5,n=i()*43-21.5;if(Math.sin(t*.9+2)+Math.cos(n*.8-t*.35)+i()*.9<.75)continue;let r=.55+i()*.75,o=a(i()<.35?S.DryGrass:S.DryGrassSmall,[t,-.01,n],[r*1.25,r*.8,r*1.25],[0xe8dcb4,0xcfc79a,0xf0e2c0][e%3],29,y(i()*6.28),.8,e,!1,20);o.thin={shape:S.DryGrassSmall,distance:4}}for(let e=0;e<150;e++){let t=i()*30-15,n=i()*42-21,r=i(),o=.5+i()*.75;if(r<.42)a(S.Debris+e%2,[t,.008,n],[o,o,o],0xffffff,32,y(i()*6.28),.9,e,!0,22);else if(r<.8)a(S.Branch+e%3,[t,.012,n],[o*.62,o*.5,o],0xffffff,31,y(i()*6.28),.9,e,!0,30);else{let r=.05+i()**2*.14;a(S.Rock+e%3,[t,-.012,n],[r,r*.8,r],0xffffff,30,y(i()*6.28),.9,e,!0,30)}}for(let e=0;e<2e3;e++){let t=r()*34-17,n=r()*46-23,i=Math.abs(t)>14||Math.abs(n)>19,o=Math.sin(t*1.6+n*.21)+Math.cos(n*1.47-t*.52);if(!i&&o<.28)continue;let s=.075+r()*.13+(i?.14:.035)*Math.max(0,o);a(S.Blade,[t,-.008,n],[.78,s,.76],r()<.5?8749891:6646837,26,y(e),.91,e,!1,16)}for(let e of t){if(e.p[1]<0)continue;let[t,,n]=e.p,[i,,o]=e.half;for(let e=0;e<Math.min(30,6+(i+o)*3);e++){let s=r()>.5?1:-1,c=t+(i>o?(r()-.5)*2*i:(i+r()*.4)*s),l=n+(i>o?(o+r()*.4)*s:(r()-.5)*2*o),u=.13+r()*.255;a(S.Blade,[c,-.007,l],[.67,u,.66],r()<.5?9605202:6581561,26,y(e),.87,e,!1,18),r()<.23&&a(S.Fern,[c,-.029,l],[u*6,u*4,u*6],0xe0d288,7,y(r()*6),.91,e,!1,22),r()<.34&&a(S.Rock+e%3,[c,-.015,l],[u*.42,u*.36,u*.42],0xffffff,30,y(e),.9,e,!0,30)}}for(let e=0;e<200;e++){let t=r()*30-15,n=r()*42-21,i=1.22+r()*1.12;a(S.Litter,[t,.001,n],[i,1,i],r()>.45?8413247:7492660,28,y(e),.92,e,!1,12)}let m=x(5120),h=t.filter(e=>e.p[1]>0&&e.half[1]<1.3);for(let e=0;e<64;e++){let{p:t,half:n}=h[Math.floor(m()*h.length)],r=m()<.5?-1:1,i=.12+m()**2*.9,l=(m()-.5)*2,u=n[0]>n[2],d=t[0]+(u?l*n[0]:r*(n[0]+i)),f=t[2]+(u?r*(n[2]+i):l*n[2]);if(Math.abs(d)>14.7||Math.abs(f)>20.6)continue;let p=[0xd9a21c,2785184,0xc7742c][e%3];if(e%4==0){let e=m()*6.28,t=[Math.sin(e)*.082,0,Math.cos(e)*.082],n=[d-t[0],.024,f-t[2]],r=[d+t[0],.027,f+t[2]];s(n,r,.05,4935763,14,.05,.6),s(r,o(r,c(t,.16)),.056,p,14,.056,.6)}else for(let e=0;e<3+m()*7;e++){let t=.0165+m()*.001;a(S.Sphere,[d+(m()-.5)*.5,t*(.25+m()*.6),f+(m()-.5)*.5],[t*2,t*1.9,t*2],p,34,_,.5,e,!1,9)}}return{world:e,boxes:t}}(),di=z(`field`),X=z(`modal`),ea=new e,Z={keys:new Set,fire:!1,aim:!1},ta={quality:1,sensitivity:40,volumeLevel:68,stats:0,fov:68,difficulty:1,duration:120,velocity:84,muted:0,helmet:1,motion:70},Q={...ta};try{Object.assign(Q,JSON.parse(localStorage.getItem(`paintfield.v1`)||`{}`))}catch{}var $,na=new ti,ra=!1,ia=0,aa=!1,oa=``,sa,ca=``,la=0,ua=-1,da=0,eo=60,to=0,no=[0,0,0],ro=new ii;function io(e,t,n){let r=z(e);r.title=n,r.setAttribute(`aria-label`,n),r.querySelector(`use`).setAttribute(`href`,`#`+t)}function ao(){try{localStorage.setItem(`paintfield.v1`,JSON.stringify(Q))}catch{}z(`game`).classList.toggle(`helmet`,!!Q.helmet),ea.volume=Q.muted?0:Q.volumeLevel/100,io(`audio`,Q.muted||!Q.volumeLevel?`muted`:`volume`,Q.muted||!Q.volumeLevel?`Unmute audio`:`Mute audio`),sa&&(sa.quality=Q.quality,sa.scale=[.69,.91,1][Q.quality])}for(let e of Object.keys(ta)){if(e===`muted`)continue;let t=z(e);t.value=String(Q[e]),t.checked=!!Q[e];let n=()=>{t.type===`range`&&(t.nextElementSibling.textContent=t.value+(e===`fov`?`°`:e===`velocity`?` m/s`:`%`))};n(),t.oninput=()=>{Q[e]=t.type===`checkbox`?+t.checked:+t.value,e===`volumeLevel`&&(Q.muted=0),n(),ao()}}ao();function oo(e){oa=e;for(let t of X.querySelectorAll(`section`))t.hidden=t.id!==e;z(`modal`).querySelector(`.close`).hidden=[`results`,`pause`].includes(e),X.open||X.showModal()}function so(){oa===`results`?uo():oa===`pause`?ts():ra&&$?oo(`pause`):X.close()}var co=!1;function lo(){co=!1,Z.keys.clear(),Z.aim=Z.fire=!1}function uo(){$=void 0,ra=!1,ia=0,lo(),ci(),document.exitPointerLock(),X.close(),z(`preview`).append(di),z(`menu`).hidden=!1,z(`game`).hidden=!0,ua=-1}function es(){$&&!ra&&$.phase!==`over`&&(ra=!0,lo(),document.exitPointerLock(),oo(`pause`))}function ts(){ra=!1,X.close(),la=performance.now(),ns()}async function ns(){try{await document.body.requestPointerLock()}catch{}}function rs(e){console.error(e),ca=e instanceof Error?e.message:String(e),z(`error`).querySelector(`p`).textContent=ca,(aa||$)&&(uo(),oo(`error`))}var is=(async()=>{await document.fonts.load(`800 24px "Barlow Condensed"`),sa=await re.create(di,ue()),ao()})().catch(rs);function as(){if($&&$.hero.out){for(let e=0;e<5;e++)if(ia=ia%4+1,!$.players[ia].out)return;ia=0}}di.addEventListener(`gpulost`,()=>rs(`GPU 연결이 끊어졌습니다. 경기장을 다시 시작하세요.`)),z(`start`).onclick=z(`again`).onclick=async function(){if(aa)return;if(ca){oo(`error`);return}if(aa=!0,X.close(),ea.start(),ao(),z(`start`).querySelector(`span`).textContent=`준비 중…`,ns(),await is,aa=!1,z(`start`).querySelector(`span`).textContent=`플레이`,!sa||ca){document.exitPointerLock(),oo(`error`);return}$=new cn(ui,Q);let e=$;e.onEvent=t=>{(function(e,t){let n=t.player.id===0&&t.kind!==`hit`?void 0:t.p,r=e.pulse.bind(e),i=.91+Math.random()*.18;switch(t.kind){case`fire`:r(354*i,74,.095,.45,n),r(2250*i,310,.118,.65,n,!0),r(4300,1100,.048,.19,n,!0,.029);break;case`step`:r(117*i,43,.15,.103,n),r(1300*i,175,.185,.132,n,!0),r(2850,680,.13,.057,n,!0,.051);break;case`dive`:r(420*i,160,.2,.16,n,!0);break;case`land`:r(92*i,34,.24,.42,n),r(760*i,130,.3,.34,n,!0);for(let e=0;e<6;e++)r(1500*i,420,.16,.09,n,!0,.05+e*.055);break;case`rise`:r(620*i,1150,.22,.09,n,!0),r(980*i,300,.16,.08,n,!0,.16);break;case`hit`:{let e=t.material===1?124:t.material===5?780:t.material===14?183:372;r(e*i,e*.48,.079,.23,n),r(1370*i,240,.175,.42,n,!0);for(let e=0;e<5;e++)r(900+1e3*Math.random(),420,.04,.084,n,!0,.009*e);break}case`reload`:for(let e=0;e<15;e++)r(900+Math.random()*1300,320,.12,.134,n,!0,.77+e*.028);r(680,245,.094,.24,n,!1,1.53);break;case`out`:t.player.id===0&&r(1340,970,.14,.11);break;case`point`:r(1810,1750,.32,.08)}})(ea,t),function(e,t){if(e.kind===`out`&&(e.player===t.hero&&(si(`notice`,`✓  `+e.target.name+` 아웃`),ai=t.clock+1.45),e.target===t.hero&&(oi=t.clock+1.3,e.p[1]>t.hero.head[1]-.15)))for(let e=0;e<32;e++){let t=document.createElement(`i`),n=e===0?24:Math.random()**2*7+.4;t.style.cssText=`width:`+n+`vw;height:`+n*.9+`vw;left:`+(e===0?12:Math.random()*74)+`%;top:`+(e===0?26:Math.random()*100)+`%`,z(`splash`).append(t)}}(t,e),t.kind===`hit`&&na.hit(t,e.clock)},na=new ti,ro=new ii,ci(),lo(),ra=!1,to=da=ia=0,eo=60,la=performance.now(),z(`game`).prepend(di),z(`game`).hidden=!1,z(`menu`).hidden=!0},z(`resume`).onclick=ts,z(`retry`).onclick=()=>location.reload(),z(`audio`).onclick=()=>{if(ea.start(),Q.volumeLevel)Q.muted=+!Q.muted;else{Q.volumeLevel=68;let e=z(`volumeLevel`);e.value=`68`,e.dispatchEvent(new Event(`input`))}ao()},z(`fullscreen`).onclick=async()=>{document.fullscreenElement?await document.exitFullscreen():await document.documentElement.requestFullscreen()},document.onfullscreenchange=()=>io(`fullscreen`,document.fullscreenElement?`minimize`:`expand`,document.fullscreenElement?`Exit full screen`:`Full screen`);for(let e of document.querySelectorAll(`[data-panel]`))e.onclick=()=>oo(e.dataset.panel);for(let e of document.querySelectorAll(`.back,.close`))e.onclick=so;for(let e of document.querySelectorAll(`.leave`))e.onclick=uo;function os(e){if(requestAnimationFrame(os),!sa||document.hidden||ra||ca)return;if(!$){(e-ua>160||ua<0)&&(sa.render({eye:[-4,2.7,12],pitch:-.08,yaw:.42+.145*Math.sin(e*21e-5),fov:60},e*.001,[li],!0),ua=e);return}let t=$;if(t.phase===`over`)return;let n=p((e-la)/1e3,.001,.12);la=e,da+=n;let r=t.round;for(;da>=.01;)t.step(.01,co?{...Z,fire:!0}:Z),Z.keys.delete(`KeyR`),Z.keys.delete(`Space`),Z.keys.delete(`KeyX`),co=!1,da-=.01;r!==t.round&&(ia=0,ci()),t.players[ia].out&&as();let i=t.players[ia];no[0]=m(no[0],0,10,n),no[1]=m(no[1],0,10,n);let a=ro.look(i,t.clock,n,{helmet:Q.helmet,motion:Q.motion/100,fov:Q.fov});ea.listen(a.eye,i.forward,t.clock,1-i.energy),sa.render(a,t.clock,[li,...na.frame(t,i,a,no)],!1,t.players.filter(e=>!e.out||t.clock-e.outAt<2.15).map(e=>e.p)),function(e,t){let n=Math.ceil(Math.max(e.remaining,0));si(`time`,Math.floor(n/60)+`:`+String(n%60).padStart(2,`0`)),si(`round`,`라운드 `+e.round),si(`sa`,e.score[0]),si(`sb`,e.score[1]);for(let t of[0,1]){let n=z(t?`blue`:`gold`),r=e.count(t);n.childElementCount!==r&&(n.innerHTML=`<i></i>`.repeat(r))}si(`balls`,t.ammo),si(`reserve`,`/ `+t.reserve),si(`refill`,t.reload?`재장전 중`:t.ammo<20?t.reserve?`R · 재장전`:`예비 탄 없음`:``);let r=z(`energy`);r.value=t.energy,r.hidden=t.energy>.98,z(`notice`).hidden=e.clock>ai,z(`ammo`).hidden=t.out,z(`reticle`).hidden=t.out||e.phase!==`live`,e.clock>oi&&z(`splash`).childElementCount&&z(`splash`).replaceChildren();let i=``,a=``;e.phase===`point`?(i=e.winner<0?`무승부`:e.winner?`라운드 패배`:`라운드 승리`,a=`라운드 `+e.round+` 종료`):e.phase===`ready`?(i=String(Math.ceil(e.delay)),a=`옐로 팀 · 블루 팀을 모두 제거하세요`):e.clock<oi&&(i=`피격됨`,a=`이번 라운드 아웃`),si(`watch`,e.hero.out&&!t.out?`관전 중 · `+t.name+`     [Tab] 전환`:``);let o=i?`<small>`+a+`</small>`+i:``;z(`announce`).innerHTML!==o&&(z(`announce`).innerHTML=o)}(t,i);let[o,s]=function(e,t,n){let[r,i,a]=y(t.yaw,t.pitch,t.roll),o=h(e.yaw,e.pitch+e.recoil*.0075),s=Math.tan(t.fov*Math.PI/360)*-l(o,a),c=l(o,r)/s,u=-l(o,i)/s,d=t.lens?.[0]??0,f=1;for(let e=0;e<8;e++)f=(1+d*((c/f)**2+(u/f)**2)/(n*n+1))/(1+d);return[c/f/n,u/f]}(i,a,innerWidth/innerHeight);z(`reticle`).style.translate=`${o*50}vw ${s*50}vh`,eo=m(eo,1/n,3,n),(to+=n)>1.2&&(Q.quality===1&&(sa.scale=p(sa.scale+(eo<28?-.06:eo>52?.04:0),.76,1)),to=0),z(`monitor`).textContent=Q.stats?Math.round(eo)+` FPS  ·  `+di.width+` × `+di.height+`  ·  `+sa.instances+` inst.`:``,t.phase===`over`&&(document.exitPointerLock(),lo(),function(e){let[t,n]=e.score;z(`results`).querySelector(`h2`).textContent=t===n?`무승부`:t>n?`승리`:`패배`,z(`summary`).innerHTML=`<label>옐로 × 블루<strong>`+t+` × `+n+`</strong></label><label>내 제거 수<strong>`+e.hero.tags+`</strong></label><label>발사한 공<strong>`+e.hero.shots+`</strong></label>`}(t),oo(`results`))}X.oncancel=e=>{e.preventDefault(),so()},X.onclick=e=>{if(e.target===X){let t=X.getBoundingClientRect();(e.clientX<t.left||e.clientX>t.right||e.clientY<t.top||e.clientY>t.bottom)&&so()}},document.onpointerlockchange=()=>{!document.pointerLockElement&&$&&!ra&&es()},window.onblur=es,window.onkeydown=e=>{$&&!X.open&&(e.code===`Escape`||e.code===`KeyP`?(e.preventDefault(),es()):e.code===`Tab`?(e.preventDefault(),as()):e.repeat&&e.code===`KeyX`||Z.keys.add(e.code))},window.onkeyup=e=>{[`KeyR`,`KeyX`,`Space`].includes(e.code)||Z.keys.delete(e.code)},document.oncontextmenu=e=>{$&&e.preventDefault()},window.onmousedown=e=>{!$||X.open||ra||(document.pointerLockElement||ns(),e.button===0&&(co=Z.fire=!0),e.button===2&&(Z.aim=!0))},window.onmouseup=e=>{e.button===0&&(Z.fire=!1),e.button===2&&(Z.aim=!1)},window.onmousemove=e=>{if(!$||ra||$.hero.out)return;let t=$.hero,n=(Q.sensitivity+.5)*52e-6*(1-t.ads*.34),r=p(e.movementX,-240,240)*n,i=p(e.movementY,-240,240)*n;t.yaw+=r,t.pitch=p(t.pitch-i,-1.44,1.44),no[0]=p(no[0]-r*.065,-.023,.023),no[1]=p(no[1]+i*.062,-.024,.024)},requestAnimationFrame(os);