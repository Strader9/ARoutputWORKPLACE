let cards=[],targetIndex=0,probeAt=0,cursor=0,hit=-1,requested=null,activeWork;
const workLabel=$("sync");
async function universalHome(){
 document.title="纸境 AR · 通用扫描";
 document.querySelector(".hero h1").textContent="通用扫描";
 const note=document.querySelector(".hero p");
 note.textContent="正在读取已发布图卡…";
 $("manual").parentElement.hidden=true;
 const res=await fetch(prefix+"/catalog",{cache:"no-store"});
 if(!res.ok)throw Error("无法读取图卡");
 cards=(await res.json()).cards;
 note.textContent=cards.length?"支持 "+cards.length+" 张图卡 · 对准另一张即可切换作品":"暂无已发布图卡，发布作品后请刷新。";
 $("go").disabled=!cards.length;
 const tip=document.createElement("p");
 tip.textContent="通用扫描时，请每次拍全一张图卡。换图后保持稳定片刻即可切换。同一张图有多个作品时，可点左上角作品名再次选择。";
 $("instructions").querySelector("h2").after(tip);
}
async function prepareCards(){
 const {Compiler,Controller}=await import("./lib/mindar-image.prod.js");
 const pending=cards.slice(),loaded=[];
 let done=0;
 async function load(){
   while(pending.length){
     const card=pending.shift();
     try{
       const res=await fetch(prefix+"/../v/"+card.works[0].id+"/resource/"+card.mind);
       if(!res.ok)throw Error("图卡读取失败");
       const [data]=new Compiler().importData(await res.arrayBuffer());
       if(data)loaded.push({data,card});
     }catch(err){console.warn(err)}
     tell("准备图卡 "+(++done)+" / "+cards.length,"只读取识别特征，匹配后再加载模型。");
   }
 }
 await Promise.all([load(),load(),load()]);
 if(!loaded.length)throw Error("图卡加载失败，请返回重试");
 const partial=loaded.length!==cards.length;
 cards=loaded.map(x=>x.card);
 const compiler=new Compiler();
 compiler.data=loaded.map(x=>x.data);
 const ctrl=new Controller({inputWidth:w,inputHeight:h});
 ctrl.addImageTargetsFromBuffer(compiler.exportData());
 detector=ctrl;
 tell("寻找识别图",partial?"部分图卡下载失败，请返回重试或扫描已加载图卡。":"请拍全一张图卡，保持手机稳定。");
}
function chooseWork(i){
 const dialog=document.createElement("dialog"),title=document.createElement("h2");
 title.textContent="选择这张图卡的作品";
 dialog.append(title);
 for(const work of cards[i].works){
   const b=document.createElement("button");
   b.style.marginTop="10px";
   b.textContent=work.title;
   b.onclick=()=>{requested={i,work};dialog.close()};
   dialog.append(b);
 }
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);
 dialog.showModal();
}
async function probe(){
 if(!detector || document.querySelector("dialog[open]"))return false;
 if(requested){
   const {i,work}=requested; requested=null;
   if(work.id!==activeWork) {await switchWork(i,work);return true}
 }
 const now=performance.now();
 if(now<probeAt || (item && cards.length===1))return false;
 probeAt=now+(hit!==-1?145:item?760:150);
 const candidates=[];
 if(hit!==-1)candidates.push(hit);
 else for(let j=0;j<cards.length && candidates.length<6;j++){
   const i=cursor++%cards.length;
   if(!item || i!==targetIndex)candidates.push(i);
 }
 const {featurePoints}=await detector.detect(canvas);
 const result=await detector._workerMatch(featurePoints,candidates);
 const i=result.targetIndex;
 if(!result.modelViewTransform || !cards[i]){hit=-1;return false}
 if(hit!==i){hit=i;return false}
 hit=-1;
 if(cards[i].works.length>1){chooseWork(i);return false}
 await switchWork(i,cards[i].works[0]);
 return true;
}
function releaseModel(old){
 old.mixer.stopAllAction();
 old.object.removeFromParent();
 const resources=new Set();
 old.object.traverse(o=>{
   if(o.geometry)resources.add(o.geometry);
   for(const m of [o.material].flat().filter(Boolean)){
     resources.add(m);
     for(const v of Object.values(m))if(v?.isTexture)resources.add(v)
   }
 });
 for(const obj of resources)obj.dispose();
}
async function switchWork(i,work){
 tell("已识别","正在加载 "+work.title+"…");
 const next=prefix.slice(0,-5)+"/v/"+work.id;
 const res=await fetch(next+"/manifest");
 if(!res.ok)throw Error("当前作品不可用，请返回重试");
 const data=await res.json();
 const first=!item;
 const previousMode=mode;
 if(!first){
   $("reset").onclick();
   cancelled=false;
   $("reset").dataset.label="取消";
   $("reset").setAttribute("aria-label","取消放置");
   table?.clear(); table=null;
 }
 doc=data.doc; ratio=data.image.height/data.image.width;
 prefixPath=next;targetIndex=i;
 mode=doc.policy==="optional"?previousMode:"fixed";
 enter();
 if(first){
   await init();
   root.visible=false;
   demoStart=last=lastPaint=epochFPS=performance.now();
   renderHandle=requestAnimationFrame(animate);
 }else{
   const [model]=await Promise.all([content(url(doc.node.model),doc),setupTracker()]);
   releaseModel(item);
   item=model; mixer=model.mixer;
   root.add(item.object);
   placement=new Placement(item.object,camera);
   refreshTransform();panScreen();
 }
 activeWork=work.id;
 $("tools").hidden=false;$("modes").hidden=doc.policy!=="optional";
 $("zero").hidden=mode!=="screen";
 $("play").disabled=!(doc.node.effects?.length || (doc.node.tracks?.length??doc.node.clip));
 workLabel.hidden=false;
 const multi=cards[i].works.length>1;
 workLabel.textContent=work.title+(multi?" ▾":"");
 workLabel.style.cssText="max-width:58vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:auto";
 workLabel.onclick=multi?()=>chooseWork(i):null;
 tell("寻找识别图","请保持图卡在镜头中，换图即可切换作品。");
 probeAt=performance.now()+1200;
}
