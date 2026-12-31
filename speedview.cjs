const fs=require("fs")
let s=fs.readFileSync("public/view.js","utf8")
s=s.replace("export async function viewer(el, d, ratio, url, drag) {",`export async function viewer(el, d, ratio, url, drag, valid=()=>true) {
  const [item,texture]=await Promise.all([
    content(url(d.node.model), d),
    drag?new T.TextureLoader().loadAsync(url(d.target.image)):null
  ])
  if(!valid()){texture?.dispose();return null}`).replace("  const item = await content(url(d.node.model), d);","").replace("    const texture = await new T.TextureLoader().loadAsync(url(d.target.image));","")
s=s.replace('  function fit() {',`  let disposed=false
  function invalidate(){
    if(!id&&!disposed){t=performance.now();id=requestAnimationFrame(draw)}
  }
  function fit() {
    invalidate()`).replace('  draw(t);','  invalidate();').replace('    item.mixer.update((now - t) / 1000);','    id=0;if(disposed)return;item.mixer.update(Math.min(.12,Math.max(0,(now-t)/1000)));').replace('    id = requestAnimationFrame(draw);','    if(item.running())id = requestAnimationFrame(draw);')
.replace('      if (drag &&','      invalidate();if (drag &&').replace('    ...item,','    ...item,\n    update(){item.update();invalidate()},play(...a){item.play(...a);invalidate()},control(...a){const result=item.control(...a);invalidate();return result},')
.replace('      cancelAnimationFrame(id);','      disposed=true;cancelAnimationFrame(id);')
fs.writeFileSync('public/view.js',s)
s=fs.readFileSync("public/editor.js","utf8").replace('  if(ticket!==drawId){next.destroy();return}', '  if(ticket!==drawId){next?.destroy();return}').replace('      coords();\n      change();\n    },','      coords();\n      change();\n    },()=>ticket===drawId,')
fs.writeFileSync("public/editor.js",s)
s=fs.readFileSync('public/app.js','utf8')
s=s.replace('    const r = await fetch(prefix + "/manifest", { cache: "no-store" });',`    if(document.hidden){setTimeout(()=>follow(digest),1800);return}
    const r = await fetch(prefix + "/manifest?since="+encodeURIComponent(digest), { cache: "no-store" });
    if(r.status===204){note.dataset.digest=digest;setTimeout(()=>follow(digest),1800);return}`)
.replace('  if (!standalone) await fetch(prefix + "/viewed");','  if (!standalone && location.pathname.includes("/p/")) await fetch(prefix + "/viewed");')
.replace(/async function init\(\) \{[\s\S]*?  if \(doc.policy !== "paper"\) \{/, 'async function setupTracker(){\n if (doc.policy !== "paper") {')
.replace('  detector = new Controller({ inputWidth: w, inputHeight: h });\n  await detector.addImageTargets(url(doc.target.mind));',` }
async function init(){
 const [model]=await Promise.all([
   content(url(doc.node.model),doc),
   setupTracker(),
   import("./lib/mindar-image.prod.js").then(async({Controller})=>{
     detector=new Controller({inputWidth:w,inputHeight:h})
     await detector.addImageTargets(url(doc.target.mind))
   })
 ])`)
.replace('  $("state").textContent = (simulation ? "模拟 · " : "") + state;\n  $("hint").textContent = hint;',`  const label=(simulation?"模拟 · ":"")+state
 if($("state").textContent!==label)$("state").textContent=label
 if($("hint").textContent!==hint)$("hint").textContent=hint`)
fs.writeFileSync("public/app.js",s)
s=fs.readFileSync('public/vio-worker.js','utf8').replace(/  const \{ Table \} = await import[\s\S]*?  wasm =/,`  const [{Table},spaceModule,three,motion,bytes]=await Promise.all([
 import("./table.js"),import("./space.js"),import("./lib/three.js"),import("./motion.js"),fetch("./lib/vio.wasm").then(r=>r.arrayBuffer())
 ])
 Space=spaceModule.Space;T=three;integrate=motion.integrate
 wasm =`)
fs.writeFileSync('public/vio-worker.js',s)
