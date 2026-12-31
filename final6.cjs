const fs=require('fs')
function patch(file,a,b){let s=fs.readFileSync(file,'utf8');if(!s.includes(a))throw Error(a);fs.writeFileSync(file,s.replace(a,b))}
patch('public/vio-worker.js','tries++<65','(tries++<65||tries%4===0)')
patch('public/space.js','export class Space',`// For any single plane inverse depth is affine in pixel coordinates.
// Test the middle of the residual distribution to resist stray matches.
export function varied(rows,first){
 const data=rows.map(({x,y,p})=>[(x-240)/F,(y-320)/F,1,-1/p.clone().applyMatrix4(first).z])
 const A=[0,1,2].map(i=>[0,1,2,3].map(j=>data.reduce((s,r)=>s+r[i]*r[j],0)))
 for(let i=0;i<3;i++){
 const d=A[i][i];if(d<1e-7)return false
 for(let j=i;j<4;j++)A[i][j]/=d
 for(let k=0;k<3;k++)if(k!==i){
 const q=A[k][i];for(let j=i;j<4;j++)A[k][j]-=q*A[i][j]
 }
 }
 const residual=data.map(([x,y,o,z])=>Math.abs(1-(A[0][3]*x+A[1][3]*y+A[2][3])/z)).sort((a,b)=>a-b)
 return residual[Math.floor(data.length*.65)]>.055
}
export class Space`)
patch('public/space.js','agreed.length<24||!pnp','agreed.length<24||!varied(agreed,this.first)||!pnp')
patch('tests/space.js','assert(map.ready)',`assert(map.ready)
const flat=new Space(pose(0))
for(const x of [.10,.13,.16]){
 flat.learn(pose(x),pairs(0).map(([u,v,,,id])=>{
 const z=3/(1+(u-240)/F*.85)
 return [u,v,u-F*x/z,v,id]
 }))
}
assert(!flat.ready,'tilted plane misclassified')`)
