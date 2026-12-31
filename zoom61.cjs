const fs=require('fs')
function edit(path,fn){const p='public/'+path;fs.writeFileSync(p,fn(fs.readFileSync(p,'utf8')))}
edit('player.html',s=>s.replace('>P6</','>P6.1</').replace('#state{','#frame{pointer-events:none}#sizeReset{position:absolute;bottom:12px;right:12px;background:#08261edf;color:#aff7cf;border-radius:20px;font-size:13px;padding:10px 14px}#state{').replace('</span></section>','</span></section>').replace('加载中</span></section>','加载中</span><button hidden id="sizeReset" aria-label="恢复原始大小">100%</button></section>').replace('<button id="done">','<p>4　双指开合缩放模型，点击右下角的倍率恢复原始大小。</p><button id="done">'))
const g='import {gestures} from "./gestures.js"\n'
edit('view.js',s=>g+s.replace('    prev,','').replace(/  canvas.style.touchAction[\s\S]*?    if \(drag &&/, '  gestures(canvas,(dx,dy,e)=>{\n    if (drag &&').replace('  };\n  function magnify','  },magnify);\n  function magnify').replace('    fit();\n    return Math.round','    fit();\n    el.querySelector("#sizeReset")?.dispatchEvent(new CustomEvent("zoom",{detail:zoom}));\n    return Math.round').replace('    magnify,','    magnify, resetSize:()=>magnify(1/zoom),'))
edit('app.js',s=>g+`let size=1, resizeModel
function showSize(value){
 const b=document.getElementById("sizeReset")
 b.hidden=Math.abs(value-1)<.005
 b.textContent=Math.round(value*100)+"% · 还原"
}
`+s.replace(/  el.style.touchAction[\s\S]*?async function mind/, `  const baseScale=item.object.scale.clone(), anchor=item.object.position.clone()
  resizeModel=value=>{
    size=T.MathUtils.clamp(value,.25,4)
    item.object.scale.copy(baseScale).multiplyScalar(size)
    item.object.position.copy(anchor)
    if(mode==="screen")item.object.position.sub(placement.center).multiplyScalar(size).add(placement.center)
    showSize(size)
    if(root.visible)renderer.render(scene,camera)
  }
  gestures(el,(dx,dy)=>{
    if(mode==="screen"&&placement.origin)placement.drag(dx,dy)
  },factor=>{if(root.visible)resizeModel(size*factor)},()=>{
    if(root.visible&&doc.node.trigger==="tap")$("play").click()
  })
}
async function mind`).replace('  mode = next;','  mode = next;resizeModel?.(size);').replace('  placement.clear();','  placement.clear();resizeModel?.(1);').replace('$("manual").onclick = async','丂'.replace('丂',`$("sizeReset").onclick=()=>manual?manual.resetSize():resizeModel?.(1)
$("sizeReset").addEventListener("zoom",e=>showSize(e.detail))
$("manual").onclick = async`)).replace("拖动画面旋转模型，滚轮可缩放。","单指拖动旋转，双指开合或滚轮缩放。"))
edit("editor.js",s=>s.replace('  await save();\n  await load(await api(base, { ...d, title: name }));','  if(dirty&&!confirm("另存当前内容为新作品？原作品保留上次保存的版本。"))return;\n  await load(await api(base, { ...d, title: name }));').replace('b.textContent = "下载二维码";','b.textContent = link.startsWith("http://127.0.0.1") ? "下载本机测试码（手机不可用）":"下载二维码";').replace('    const prev = structuredClone','    $("status").textContent=type==="glb"?"正在加载模型…":"正在读取图片…";\n    const prev = structuredClone').replace('    policy();\n    change();','    if(k==="clip")stage?.play();\n    policy();\n    change();'))

