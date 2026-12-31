const fs=require('fs')
let s=fs.readFileSync('public/editor.js','utf8')
function rep(a,b){if(!s.includes(a))throw Error(a);s=s.replace(a,b)}
rep('import { viewer } from "./view.js";',`let drawId=0,pendingPlay=false
const localFiles=new Map()
function remember(id,file){
 if(!localFiles.has(id))localFiles.set(id,URL.createObjectURL(file))
}
function prune(){
 for(const [id,href] of localFiles)if(id!==d.node.model&&id!==d.target.image){URL.revokeObjectURL(href);localFiles.delete(id)}
}`)
rep('url = (id) => "./api/assets/" + id,','url = (id) => localFiles.get(id)||"./api/assets/" + id,')
rep('async function draw() {','function draw() {\n  const ticket=++drawId;pendingPlay=false;prune();')
rep('  stage = await viewer(',`  $("empty").hidden=false
  $("empty").textContent="正在加载 3D 预览，可继续编辑…"
  const doc=d,ratio=current.image.height/current.image.width
  async function display(){
  const {viewer}=await import("./view.js")
  if(ticket!==drawId)return
  const next=await viewer(`)
rep('    d,\n    current.image.height / current.image.width,','    doc,\n    ratio,')
rep('  view(0);\n}',`  if(ticket!==drawId){next.destroy();return}
  stage=next;stage.update();$("empty").hidden=true;view(0)
  if(pendingPlay)stage.play()
  }
  display().catch(e=>{if(ticket===drawId){console.error(e);$("empty").textContent="预览加载失败，点击重试";$("empty").onclick=()=>draw()}})
}`)
rep('  $("empty").hidden = !!(current.image && current.model);','  $("empty").onclick=null;$("empty").textContent="添加识别图和 GLB 模型后即可预览";$("empty").hidden = !!(current.image && current.model);')
rep('async function load(s) {','async function load(s,list) {')
rep('  $("scenes").replaceChildren(\n    ...(await api(base)).map((a) => new Option(a.title, a.id)),\n  );',`  if(list)$("scenes").replaceChildren(...list.map(a=>new Option(a.title,a.id)))
  if(![...$("scenes").options].some(o=>o.value===s.id))$("scenes").prepend(new Option(d.title,s.id))
`)
rep('task(async () => load(await api(base + "/" + (await api(base))[0].id)))();',`task(async()=>{
 const state=$("initial")
 if(state){const {list,scene}=JSON.parse(state.textContent);state.remove();return load(scene,list)}
 const list=await api(base);await load(await api(base+"/"+list[0].id),list)
})();`)
rep('  stage && d.node.tracks.length\n    ? (renderTracks(), stage.play())','  d.target.image && d.node.tracks.length\n    ? (renderTracks(), stage?stage.play():pendingPlay=true)')
rep('        const img = await api("./api/assets/image", file),\n          el = new Image();\n        el.src = url(img.id);\n        await el.decode();\n        const { Compiler } = await import("./lib/mindar-image.prod.js"),\n          compiler = new Compiler();',`        const el=new Image()
        const src=URL.createObjectURL(file)
        el.src=src
        let img,compiler
        try{
          const result=await Promise.all([api("./api/assets/image",file),import("./lib/mindar-image.prod.js"),el.decode()])
          img=result[0]
          remember(img.id,file)
          compiler=new result[1].Compiler()
        }finally{URL.revokeObjectURL(src)}`)
rep('        current.model = g;', '        remember(g.id,file);current.model = g;')
rep('function dialog(title, link, msg) {','function dialog(title, link, msg,qr) {')
rep('img.src = "./api/qr?', 'img.src = qr||"./api/qr?')
rep('b.href = "./api/qr?', 'b.href = qr||"./api/qr?')
rep('  await save();\n  snap = await api','  snap = await api')
rep('    follow: true,\n  });','    follow: true,inline:true,doc:dirty?d:undefined,\n  });\n  current.rev=snap.rev;dirty=false;status();$("scenes").selectedOptions[0].textContent=d.title;')
rep('发布后预览结束。",','发布后预览结束。",snap.qr,')
rep('  await save();\n  current = await api(base + "/" + current.id + "/publish", {','  current = await api(base + "/" + current.id + "/publish", {')
rep('    direct: true,\n  });','    direct: true,inline:true,doc:dirty?d:undefined,\n  });\n  dirty=false;$("scenes").selectedOptions[0].textContent=d.title;')
rep('二维码保持不变。",','二维码保持不变。",current.qr,')
rep('      img.src = url(a.id);','      img.loading="lazy";img.src = url(a.id);')
rep('      const old = structuredClone({ current, d });','      if(a.kind==="image"?a.id===d.target.image&&a.mind.id===d.target.mind:a.id===d.node.model){$("modal").close();return}\n      const old = structuredClone({ current, d });')
rep('      await library();','      if(hide)row.remove();else{a.name=name;row.querySelector("b").textContent=name}')
rep('    busy = true;','    busy = true;const timerId=setTimeout(()=>{if(!$("decision")&&!$("status").textContent.includes("编译"))$("status").textContent="处理中…"},350);')
rep('      busy = false;','      clearTimeout(timerId);if(current)status();busy = false;')
fs.writeFileSync('public/editor.js',s)
let html=fs.readFileSync('public/editor.html','utf8').replace('  <header>',`  <!--initial--><link rel="modulepreload" href="./editor.js">
  <link rel="modulepreload" href="./view.js">
  <link rel="modulepreload" href="./lib/three.js">
  <link rel="modulepreload" href="./lib/GLTFLoader.js">
  <link rel="modulepreload" href="./batch.js">
  <link rel="modulepreload" href="./gestures.js">
  <link rel="modulepreload" href="./lib/BufferGeometryUtils.js">
  <header>`)
fs.writeFileSync('public/editor.html',html)
