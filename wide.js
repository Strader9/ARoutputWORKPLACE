const page=document.body
let touched,fsStarted=false
function restore(){
 page.classList.remove("clean")
 if(fsStarted&&document.fullscreenElement)document.exitFullscreen()?.catch(()=>{})
 fsStarted=false
}
$("immerse").onclick=()=>{
 page.classList.add("clean")
 if(document.fullscreenEnabled&&!document.fullscreenElement){
  fsStarted=true
  document.documentElement.requestFullscreen().catch(()=>{fsStarted=false})
 }
}
document.addEventListener("fullscreenchange",()=>{if(fsStarted&&!document.fullscreenElement)restore()})
document.addEventListener("keydown",e=>{if(e.key==="Escape")restore()})
$("stage").addEventListener("pointerdown",e=>{
 if(page.classList.contains("clean"))touched=e.isPrimary?e:null
},true)
$("stage").addEventListener("pointerup",e=>{
 if(!page.classList.contains("clean")||!touched||touched.pointerId!==e.pointerId)return
 if(Math.hypot(e.clientX-touched.clientX,e.clientY-touched.clientY)<8)restore()
 touched=null
},true)
const foot=document.querySelector("footer")
let hideTimer
function updateHint(){
 clearTimeout(hideTimer)
 foot.classList.remove("quiet")
 if(/体感环视|三维定位|手动查看|跟随纸张|回放结束/.test($("state").textContent))
   hideTimer=setTimeout(()=>foot.classList.add("quiet"),3500)
 if(/停止|取消放置/.test($("state").textContent))restore()
}
new MutationObserver(updateHint).observe($("state"),{childList:true})
$("reset").setAttribute("aria-label","取消放置")
function resetButton(){
 const reset=$("reset")
 reset.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M7 12h10"/></svg>'+reset.dataset.label
}
resetButton()
new MutationObserver(resetButton).observe($("reset"),{attributes:true,attributeFilter:["data-label"]})
