const fs=require('fs')
let s=fs.readFileSync('public/view.js','utf8')
s=s.replace(/  let action;[\s\S]*?export async function viewer/,`  const actions=new Map()
  function tracks(){
   const n=doc.node
   return n.tracks??(n.clip?[{clip:n.clip,speed:1,loops:1,trigger:n.trigger}]:[])
  }
  function play(event,only){
    if(!event&&!only){mixer.stopAllAction();actions.clear()}
    for(const t of tracks()){
     if((event&&event!==t.trigger)||(only&&only!==t.clip))continue
     const clip=T.AnimationClip.findByName(model.animations,t.clip)
     if(!clip)continue
     const a=mixer.clipAction(clip)
     a.reset().setEffectiveTimeScale(t.speed).setLoop(t.loops===1?T.LoopOnce:T.LoopRepeat,t.loops||Infinity)
     a.clampWhenFinished=true
     a.play()
     actions.set(t.clip,a)
    }
  }
  function control(name,op,value){
   const a=actions.get(name)
   if(op==='restart')return play(null,name)
   if(!a)return
   if(op==='pause')a.paused=!a.paused
   if(op==='speed')a.setEffectiveTimeScale(value)
   if(op==='stop'){a.stop();actions.delete(name)}
   return a.paused
  }
  update()
  return {object,update,play,mixer,control,tracks,running:()=>[...actions.values()].some(a=>a.isRunning())}
}
export async function viewer`)
fs.writeFileSync('public/view.js',s)
s=fs.readFileSync('public/app.js','utf8')
s=s.replace('!doc.node.clip;', '!(doc.node.tracks?.length??doc.node.clip);').replace('if (root.visible && doc.node.trigger === "tap") $("play").click();','if(root.visible)item.play("tap");')
.replace(/if \(\s*doc.node.trigger === "locked"[\s\S]*?item.play\(\);/,'item.play("locked");')
.replace(/if \(doc.node.trigger === "found" && doc.policy !== "required"\)\s*item.play\(\);/,'item.play("found");')
.replace('  const baseScale =','  refreshTransform=()=>{item.update();baseScale.copy(item.object.scale);anchor.copy(item.object.position);placement.center=new Placement(item.object,camera).center;resizeModel(size)};\n  const baseScale =')
.replace('async function boot() {',`let refreshTransform
async function follow(digest){
  const note=$("sync")
  note.hidden=false;note.textContent="实时预览"
  try{
   const r=await fetch(prefix+"/manifest",{cache:"no-store"})
   if(r.status===410){note.textContent="预览已结束";return}
   if(!r.ok)throw Error()
   const data=await r.json()
   if(data.digest!==digest){
    const next=data.doc
    if(next.policy!==doc.policy||next.node.model!==doc.node.model||JSON.stringify(next.target)!==JSON.stringify(doc.target)){location.reload();return}
    if(document.body.classList.contains("active")&&!item&&!manual)throw Error()
    Object.assign(doc,next)
    $("play").disabled=!(doc.node.tracks?.length??doc.node.clip)
    if(manual){manual.update();manual.play()}
    if(item){
      refreshTransform()
      mixer.stopAllAction()
      if(found)item.play("found")
      if(locked)item.play("locked")
    }
    digest=data.digest
    note.textContent="草稿已同步"
   }
   note.dataset.digest=digest
  }catch{note.textContent="正在重连"}
  setTimeout(()=>follow(digest),1800)
}
async function boot() {`)
.replace('  doc = data.doc;', '  doc = data.doc; if(!standalone&&location.pathname.includes("/p/"))follow(data.digest);')
fs.writeFileSync('public/app.js',s)
