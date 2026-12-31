import * as T from './public/lib/three.js';
import fs from 'node:fs';
import {deflateSync,crc32} from 'node:zlib';
const tau=Math.PI*2, {sin,cos}=Math;
let seed=53859;
function random(){return (seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296}
const clamp=v=>Math.min(1,Math.max(0,v));
const g={asset:{version:"2.0",generator:"Paper AR | Solar Orrery"},scene:0,scenes:[{nodes:[0]}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[],textures:[],images:[],animations:[{name:"Solar_System",channels:[],samplers:[]}]};
let bytes=[],size=0;
function append(b){let pad=(4-b.length%4)%4;let i=g.bufferViews.push({buffer:0,byteOffset:size,byteLength:b.length})-1;bytes.push(b,Buffer.alloc(pad));size+=pad+b.length;return i}
function acc(a,n=1,bounds=false){
 const o={componentType:a instanceof Uint16Array?5123:5126,type:['','SCALAR','VEC2','VEC3','VEC4'][n],count:a.length/n,bufferView:append(Buffer.from(a.buffer,a.byteOffset,a.byteLength))};
 if(bounds){o.min=Array(n).fill(Infinity);o.max=Array(n).fill(-Infinity);a.forEach((v,i)=>{let j=i%n;o.min[j]=Math.min(v,o.min[j]);o.max[j]=Math.max(v,o.max[j])})}
 return g.accessors.push(o)-1
}
function u32(n){let b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(t,b){let d=Buffer.concat([Buffer.from(t),b]);return Buffer.concat([u32(b.length),d,u32(crc32(d))])}
function tex(w,h,fn){
 let b=Buffer.alloc((4*w+1)*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let c=fn(x/w,y/h),i=y*(4*w+1)+1+x*4;for(let j=0;j<4;j++)b[i+j]=Math.round(255*clamp(c[j]??1))}
 let png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u32(w),u32(h),Buffer.from([8,6,0,0,0])])),chunk('IDAT',deflateSync(b)),chunk('IEND',Buffer.alloc(0))]);
 return g.textures.push({source:g.images.push({bufferView:append(png),mimeType:'image/png'})-1})-1
}
function mat(name,color,glow=.36,map,alpha=1){
 let p={baseColorFactor:[...color,alpha],metallicFactor:0,roughnessFactor:.87},m={name,pbrMetallicRoughness:p,emissiveFactor:color.map(v=>v*glow),doubleSided:true};
 if(map!=null)m.emissiveTexture=p.baseColorTexture={index:map};
 if(alpha<1)m.alphaMode='BLEND';
 return g.materials.push(m)-1
}
function geo(a){const attributes={POSITION:acc(a.attributes.position.array,3,true),NORMAL:acc(a.attributes.normal.array,3)};if(a.attributes.uv)attributes.TEXCOORD_0=acc(a.attributes.uv.array,2);return {attributes,...(a.index?{indices:acc(a.index.array)}:{})}}
function node(name,parent,extra={}){let i=g.nodes.push({name,...extra})-1;if(parent!=null)(g.nodes[parent].children??=[]).push(i);return i}
function mesh(name,parent,shape,material,props={}){return node(name,parent,{mesh:g.meshes.push({name,primitives:[{...shape,material}]})-1,...props})}
function quat(x,y,z){return new T.Quaternion().setFromEuler(new T.Euler(x,y,z)).toArray()}
function rotate(id,turns,axis='z'){
 const an=g.animations[0], t=[],r=[],n=Math.abs(turns)*4;
 for(let i=0;i<=n;i++){let a=Math.PI*turns*i/n;t.push(120*i/n);r.push(0,axis==='y'?sin(a):0,axis==='z'?sin(a):0,cos(a))}
 an.channels.push({target:{node:id,path:'rotation'},sampler:an.samplers.push({input:acc(new Float32Array(t),1,true),output:acc(new Float32Array(r),4),interpolation:'LINEAR'})-1})
}
const field=Array.from({length:65536},random);
function noise(x,y){let a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;u*=u*(3-2*u);v*=v*(3-2*v);let f=(i,j)=>field[((a+i)&255)+(((b+j)&255)<<8)];return (f(0,0)*(1-u)+f(1,0)*u)*(1-v)+(f(0,1)*(1-u)+f(1,1)*u)*v}
function mix(a,b,t){return a.map((v,i)=>v+(b[i]-v)*clamp(t))}
function surface(k){
return tex(512,256,(u,v)=>{
 let x=cos(tau*u)*sin(Math.PI*v),y=sin(tau*u)*sin(Math.PI*v),z=cos(Math.PI*v),n=(s)=>noise((x+.58*z)*s+27*k,(y-.7*z)*s+9*k),f=n(3)*.47+n(7)*.28+n(18)*.15+n(55)*.1,grain=n(80),cloud=n(6)*.6+n(21)*.4;
 if(!k)return mix([1,.27,.015],[1,1,.66],(cloud*.5+n(32)*.32+grain*.18-.12)*1.48);
 if(k===3){
 let c=f>.538?mix([.14,.42,.24],[.88,.75,.43],(f-.53)*4):mix([.015,.12,.39],[.05,.68,.85],Math.pow(f/.54,5));
 return mix(c,[.95,1,1],Math.max((cloud-.64)*3.4,(Math.abs(z)-.92)*15))
 }
 let w=v+.026*(cloud-.5)+.006*sin(19*x+3*y),bands=.5+.22*sin(w*110)+.1*sin(w*251)+.18*sin(w*47)+.13*(grain-.5);
 if(k===5){let c=mix([.55,.22,.095],[1,.94,.78],bands);let r=Math.hypot((u-.62)*21,(v-.62)*28);return mix(c,[.84,.28,.11],(1-r)*5)}
 if(k===6)return mix([.66,.44,.21],[1,.93,.7],.24+.76*bands);
 if(k===7)return mix([.22,.69,.74],[.76,1,1],f*.65+bands*.35);
 if(k===8)return mix([.025,.09,.55],[.22,.6,1],.5*bands+.55*f);
 if(k===2)return mix([.72,.34,.08],[1,.9,.59],cloud*.55+bands*.45);
 if(k===4)return mix(mix([.49,.15,.06],[1,.55,.29],(f-.2)*1.8),[1,.87,.75],(Math.abs(z)-.96)*27);
 return mix([.22,.21,.23],[.85,.8,.71],grain*.4+cloud*.6)
})}
const root=node('Solar_System_AR'),plane=node('Ecliptic',root,{rotation:quat(-.87,0,0)}),ball=geo(new T.SphereGeometry(1,40,24)),white=[1,1,1],scale=r=>[r,r,r];
const sun=mesh('Sun',root,ball,mat('Solar plasma',white,.94,surface(0)),{scale:scale(1.2)});rotate(sun,6,'y');
const halo=tex(256,256,(u,v)=>{let d=Math.hypot(u-.5,v-.5)*2;return [1,.61,.12,Math.exp(-Math.max(0,d-.48)*8)*clamp((1-d)*8)]});
mesh('Corona',root,geo(new T.PlaneGeometry(4.8,4.8)),mat('Golden light',white,.85,halo,.63));
const track=mat('Orbit lines',[.46,.66,.85],.55,null,.48);
const names=['Mercury','Venus','Earth','Mars','Jupiter','Saturn','Uranus','Neptune'];
const dist=[1.82,2.53,3.42,4.35,5.93,7.85,9.5,10.8], radii=[.145,.242,.27,.194,.675,.53,.38,.37];
function ring(r,w){return geo(new T.RingGeometry(r-w/2,r+w/2,160))}
for(let i=0;i<8;i++){
 let name=names[i],d=dist[i],r=radii[i],a=[-.72,2.85,.88,4.18,3.52,.38,2.28,5.51][i];
 mesh(name+'_path',plane,ring(d,.019),track);
 const pivot=node(name+'_orbit',plane);rotate(pivot,[24,17,12,9,6,4,3,2][i]);
 let body=node(name+'_center',pivot,{translation:[d*cos(a),d*sin(a),0]});
 let axis=node(name+'_axis',body,{rotation:quat(Math.PI/2,0,[0,.05,.41,.44,.055,.465,1.71,.49][i])});
 let sphere=mesh(name,axis,ball,mat(name+' surface',white,.38,surface(i+1)),{scale:scale(r)});
 rotate(sphere,[5,-4,27,25,48,42,32,30][i],'y');
 if(i===2){let moon=node('Lunar_orbit',body);rotate(moon,48);mesh('Moon',moon,ball,mat('Moonstone',[.73,.76,.82]),{translation:[.439,0,0],scale:scale(.075)})}
 if(i===5){
 for(const [rad,width,col] of [[.68,.06,[.48,.35,.22]],[.787,.14,[.92,.75,.49]],[.915,.075,[.74,.57,.38]],[.99,.017,[1,.87,.58]]])
 mesh('Saturn_ring_'+Math.round(rad*100),axis,ring(rad,width),mat('Ice and dust',col),{rotation:quat(Math.PI/2,0,0)})
 }
}
let rocks=[],base=new T.OctahedronGeometry(1).attributes.position;
for(let j=0;j<470;j++){let a=tau*random(),d=4.76+.34*random(),z=(random()-.5)*.16,r=.009+.027*random()**2;
for(let k=0;k<base.count;k++)rocks.push(d*cos(a)+r*base.getX(k),d*sin(a)+r*base.getY(k),z+r*base.getZ(k))}
let belt=new T.BufferGeometry();belt.setAttribute('position',new T.Float32BufferAttribute(rocks,3));belt.computeVertexNormals();
rotate(mesh('Asteroid_belt',plane,geo(belt),mat('Asteroid dust',[.55,.41,.29])),7);
g.buffers=[{byteLength:size}];
let json=Buffer.from(JSON.stringify(g));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
const word=v=>u32(v).reverse();
fs.writeFileSync('dist/Solar-System-AR.glb',Buffer.concat([Buffer.from('glTF'),word(2),word(28+json.length+size),word(json.length),Buffer.from('JSON'),json,word(size),Buffer.from('BIN\0'),...bytes]));
