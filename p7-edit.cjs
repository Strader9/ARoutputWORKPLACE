const fs=require('fs')
let h=fs.readFileSync("public/editor.html","utf8").replace("＋ 新建","＋ 空白作品").replace('<span class="grow">','<button id="library">素材库</button><span class="grow">').replace('发布管理 ↗','一键发布 ↗').replace('<div id="history">','<button id="published" hidden>查看固定二维码</button><div id="history">').replace('<nav>', '<div id="empty">添加识别图和 GLB 模型后即可预览</div><nav>').replace(/<h3>交互规则[\s\S]*?<\/label>\s*<label>动画[\s\S]*?<\/label>/,`<h3>动画轨道 <small id="trackCount"></small></h3>
<div class="row"><select id="clip" aria-label="选择动画"></select><button id="add">添加</button></div>
<p>可叠加多段动画。循环次数填 0 表示持续循环。</p><div id="tracks"></div>`)
fs.writeFileSync('public/editor.html',h)
let s=fs.readFileSync("public/editor.js","utf8")
s=s.replace(/  \$\("trigger"\).options[\s\S]*?\n}/,`  if(d.policy==='paper')for(const t of d.node.tracks)if(t.trigger==='locked')t.trigger='found'
  renderTracks()
}`)
.replace(/  \$\("target"\).src[\s\S]*?  \$\("title"\).value/,`
  $("target").hidden=!current.image
  if(current.image)$("target").src=url(d.target.image)
  $("features").textContent=current.image?current.image.width+" × "+current.image.height+" px · "+current.mind.points+" 个特征":"上传图片或从素材库选取"
  $("mesh").textContent=current.model?current.model.nodes+" 个节点 · "+current.model.clips.length+" 段动画":"支持自包含 GLB 模型"
  $("clip").replaceChildren(...(current.model?.clips||[]).map(x=>new Option(x,x)))
  $("add").disabled=!current.model?.clips.length
  $("title").value`)
.replace('  $("trigger").value = d.node.trigger;','')
.replace('  stage = await viewer(',`  $("empty").hidden=!!(current.image&&current.model)
  if(!$("empty").hidden)return
  stage = await viewer(`)
.replace('  if (!current.live)', '  $("published").hidden=!current.live;\n  if (!current.live)')
.replace('  d = s.doc;',`  d = s.doc; d.node.tracks??=d.node.clip?[{clip:d.node.clip,trigger:d.node.trigger,speed:1,loops:1}]:[];syncLegacy()`)
.replace('  if (!stage) throw Error("请先加载有效模型");','')
.replace(/  const name = prompt[\s\S]*?await load\(await api\(base, [^\n]*\n/,`  const name=prompt("新建空白作品","未命名作品")?.trim()
 if(!name)return
 await save()
 await load(await api(base,{blank:true,title:name}))
`)
.replace(/for \(const k of \["title"[\s\S]*?\$\("paperWidth"\).oninput/,`$("title").oninput=()=>{d.title=$("title").value;change()}
$("policy").onchange=()=>{d.policy=$("policy").value;policy();syncLegacy();change()}
$("paperWidth").oninput`)
.replace(/\$\("animate"\).onclick =[\s\S]*?for \(const type/,`$("animate").onclick=()=>stage&&d.node.tracks.length?stage.play():notice("请添加识别图、模型和动画")
for (const type`)
.replace('        d.node.clip = g.clips[0] || "";','        initClips(g);')
.replace('      await draw();\n      change();',`      const img=type==="img"
      const id=img?d.target.image:d.node.model
      await api("/api/library/"+id,{name:file.name,mind:img?d.target.mind:null})
      await draw()
      change();`)
.replace('{ rev: current.rev });','{ rev: current.rev, follow:true });')
.replace('限时 30 分钟。请打开链接加载模型，核对尺寸与位置后再发布。','30 分钟内，保存草稿后手机自动同步。更换素材或识别参数会重新加载。发布后预览结束。')
.replace(/\$\("release"\).onclick =[\s\S]*?window.onbeforeunload/,`$("published").onclick=()=>dialog("固定入口",current.url,"此二维码跟随生效版本。")
$("release").onclick=task(async()=>{
 await save()
 current=await api(base+"/"+current.id+"/publish",{rev:current.rev,direct:true})
 snap=null
 history();status()
 dialog("已发布 · v"+current.releases[0].num,current.url,"这是作品的固定入口。以后再次发布或回滚，二维码保持不变。")
})
window.onbeforeunload`)
fs.writeFileSync('public/editor.js',s)
