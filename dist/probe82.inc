// Low-resolution grayscale fingerprints already exist inside the .mind file.
// Compare the entire printed layout, not just shared object features.
const cols=48,rows=64;
function fingerprint(ref){
 const out=new Float32Array(cols*rows), {width,height,data}=ref;
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   let n=0,total=0;
   for(let v=Math.floor(y*height/rows);v<Math.floor((y+1)*height/rows);v++)
   for(let u=Math.floor(x*width/cols);u<Math.floor((x+1)*width/cols);u++){total+=data[v*width+u];n++}
   out[y*cols+x]=total/n;
 }
 return out
}
function sampleCard(i,m,pixels){
 const [W,H]=detector.markerDimensions[i],K=detector.projectionTransform;
 const values=new Float32Array(cols*rows).fill(-1);
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const X=(x+.5)*W/cols,Y=(y+.5)*H/rows;
   const z=m[2][0]*X+m[2][1]*Y+m[2][3];
   if(z<=0)continue;
   const u=Math.round(K[0][0]*(m[0][0]*X+m[0][1]*Y+m[0][3])/z+K[0][2]);
   const v=Math.round(K[1][1]*(m[1][0]*X+m[1][1]*Y+m[1][3])/z+K[1][2]);
   if(u<2||v<2||u>=w-2||v>=h-2)continue;
   let sum=0;
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
     const p=4*((v+dy)*w+u+dx);
     sum+=pixels[p]+pixels[p+1]+pixels[p+2]
   }
   values[y*cols+x]=sum/75;
 }
 return values
}
function similarity(a,b){
 let n=0,x=0,y=0,xy=0,xx=0,yy=0;
 for(let j=0;j<a.length;j++){
   const u=a[j],v=b[j];if(u<0)continue;
   n++;x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
 }
 if(n<a.length*.42)return -1;
 return (xy*n-x*y)/Math.max(1,Math.sqrt(Math.max(0,(xx*n-x*x)*(yy*n-y*y))));
}
let votes=0;
async function probe() {
  if (!detector || document.querySelector("dialog[open]")) return false;
  if (requested) {
    const { i, work } = requested;
    requested = null;
    if (work.id !== activeWork) {
      await switchWork(i, work);
      return true;
    }
  }
  const now=performance.now();
  if(now<probeAt || (item&&cards.length===1))return false;
  probeAt=now+(item?760:170);
  const candidates=new Set();
  if(item)candidates.add(targetIndex);
  if(hit>=0)candidates.add(hit);
  for(let n=0;n<cards.length && candidates.size<6;n++)candidates.add(cursor++%cards.length);
  // Latch one camera frame before async detection. Screen mode renders directly.
  if(mode==="screen"&&placement?.fixed)ctx.drawImage(output.canvas,0,0);
  const {featurePoints}=await detector.detect(canvas);
  const result=await detector._workerMatch(featurePoints,[...candidates]);
  let i=result.targetIndex;
  if(!result.modelViewTransform || !cards[i]){hit=-1;votes=0;return false}
  if(cards.length>1){
    const samples=sampleCard(i,result.modelViewTransform,ctx.getImageData(0,0,w,h).data);
    const [W,H]=detector.markerDimensions[i];
    let best=-1,runner=-1,winner=i;
    for(const j of candidates){
      const [a,b]=detector.markerDimensions[j];
      if(Math.abs(a*H/(b*W)-1)>.05)continue;
      const score=similarity(samples,cards[j].signature);
      if(score>best){runner=best;best=score;winner=j}
      else runner=Math.max(runner,score);
    }
    if(best<(item?.57:.43)||best-runner<(item?.055:.028)|| (item&&winner===targetIndex)){
      hit=-1;votes=0;return false;
    }
    if(winner!==i){
      const match=await detector.match(featurePoints,winner);
      if(!match.modelViewTransform){hit=-1;votes=0;return false}
    }
    i=winner;
  }
  if(hit!==i){votes=0;hit=i}
  if(++votes<(item?3:2)){probeAt=performance.now()+165;return false}
  hit=-1;votes=0;
  if(cards[i].works.length>1){chooseWork(i);return false}
  await switchWork(i,cards[i].works[0]);return true;
}
