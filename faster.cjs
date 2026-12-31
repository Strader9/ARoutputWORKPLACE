const fs=require('fs')
let s=fs.readFileSync('public/editor.js','utf8')
s=s.replace('function task(fn) {','function task(fn,upload=false) {').replace('document.querySelector("main").inert = true;',`document.querySelector("main").inert=!upload
    if(upload) for(const k of ["imgPick","glbPick","history"])$(k).inert=true`).replace('document.querySelector("main").inert = false;',`document.querySelector("main").inert=false
      if(upload)for(const k of ["imgPick","glbPick","history"])$(k).inert=false`)
s=s.replace('if (!$("decision") &&', 'if (!upload && !$("decision") &&')
s=s.replace(/for \(const type of \["img", "glb"\]\) \{[\s\S]*?function dialog\(/,`
function transfer(kind,bytes,label){
 return new Promise((resolve,reject)=>{
  const req=new XMLHttpRequest()
  req.open("POST","./api/assets/"+kind)
  req.responseType="json"
  req.setRequestHeader("X-Studio","1")
  req.setRequestHeader("Content-Type","application/octet-stream")
  req.upload.onprogress=e=>{if(e.lengthComputable)$("status").textContent=label+" "+Math.round(e.loaded/e.total*100)+"%"}
  req.onerror=req.onabort=()=>reject(Error("上传中断，请重试"))
  req.onload=()=>req.status===200&&req.response?.id?resolve(req.response):reject(Error(req.response?.error||(req.status===413?"上传超过服务器大小限制":"上传失败 "+req.status)))
  req.send(bytes)
 })
}
async function compile(file){
 const el=new Image(),src=URL.createObjectURL(file)
 try{
  el.src=src
  const [{Compiler}]=await Promise.all([import("./lib/mindar-image.prod.js"),el.decode()])
  if(el.naturalWidth*el.naturalHeight>16000000)throw Error("图片像素数超过限制")
  const c=new Compiler()
  await c.compileImageTargets([el],p=>{$("status").textContent="编译识别图 "+Math.floor(p)+"%"})
  return new Blob([c.exportData()])
 }finally{URL.revokeObjectURL(src)}
}
for(const type of ["img","glb"]){
 $(type+"Pick").onclick=()=>$(type+"File").click()
 $(type+"File").onchange=task(async e=>{
 const file=e.target.files[0]
 e.target.value=""
 if(!file)return
 if(file.size>60*1024*1024)throw Error("文件超过 60 MB")
 const image=type==="img",kind=image?"image":"model"
 $("status").textContent="检查已有素材…"
 let known
 if(globalThis.crypto?.subtle){
  const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer())
  const id=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("")
  known=await api("./api/known/"+kind+"/"+id)
 }
 let asset=known?.asset,mind=known?.mind
 if(!asset){
  if(image){
   const result=await Promise.all([transfer(kind,file,"上传图片"),compile(file)])
   asset=result[0]
   mind=await transfer("mind",result[1],"上传特征")
  }else asset=await transfer(kind,file,"上传模型")
  await api("./api/library/"+asset.id,{name:file.name.slice(0,180),mind:mind?.id})
 }else notice(image?"已复用识别图及编译特征":"已复用素材库模型")
 const same=image?asset.id===d.target.image&&mind.id===d.target.mind:asset.id===d.node.model
 if(same){notice("当前已使用该素材，无需重复导入");return}
 remember(asset.id,file)
 if(image){
  current.image=asset;current.mind=mind;Object.assign(d.target,{image:asset.id,mind:mind.id})
 }else{current.model=asset;d.node.model=asset.id;initClips(asset)}
 draw();change()
 },true)
}
function dialog(`)
fs.writeFileSync('public/editor.js',s)
s=fs.readFileSync('server.js','utf8').replace('app.get("/api/library",',`app.get("/api/known/:kind/:id",(req,res)=>{
 const {kind,id}=req.params
 const item=get("SELECT mind FROM library WHERE id=? AND hidden=0",id)
 if(!item||!["image","model"].includes(kind))return res.json({})
 const a=asset(id)
 if(a.kind!==kind)return res.json({})
 verifyAsset(id)
 if(item.mind)verifyAsset(item.mind)
 res.json({asset:a,mind:item.mind?asset(item.mind,"mind"):null})
})
app.get("/api/library",`)
fs.writeFileSync("server.js",s)
s=fs.readFileSync('public/player.html','utf8').replace('<base href="/" />',`<base href="/" />
<link rel="modulepreload" href="./lib/three.js"><link rel="modulepreload" href="./view.js"><link rel="modulepreload" href="./lib/GLTFLoader.js">
<link rel="modulepreload" href="./placement.js"><link rel="modulepreload" href="./batch.js"><link rel="modulepreload" href="./lib/BufferGeometryUtils.js">
<link rel="modulepreload" href="./motion.js"><link rel="modulepreload" href="./vio-client.js"><link rel="modulepreload" href="./gestures.js">
<script>window.initialManifest=fetch(location.pathname+"/manifest").catch(()=>null)</script>`.replace('window.initialManifest=', 'if(!document.documentElement.hasAttribute("data-export")&&/\\/(p|v)\\/[^/]+$/.test(location.pathname))window.initialManifest='))
fs.writeFileSync('public/player.html',s)
s=fs.readFileSync('public/app.js','utf8').replace('const r = await fetch(prefix + (standalone', 'const r = (await window.initialManifest) || await fetch(prefix + (standalone')
.replace('  if (!standalone && location.pathname.includes("/p/")) follow(data.digest);','  if (!standalone && location.pathname.includes("/p/")) { $("sync").hidden=false;$("sync").textContent="实时预览";$("sync").dataset.digest=data.digest;setTimeout(()=>follow(data.digest),1800) }')
.replace('    $("stats").textContent =','    if($("instructions").open||simulation||location.search==="?test")$("stats").textContent =')
fs.writeFileSync('public/app.js',s)

