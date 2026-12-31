import fs from 'node:fs'
const read=f=>fs.readFileSync(f,"utf8").replace(/^\uFEFF/,'')
const player=read('public/player.html').replace('<html lang','<html data-export lang').replace('<base href="/"','<base href="./"')
.replace(/<script>if\(!document.*?<\/script>/,'')
.replace('<link rel="stylesheet" href="player.css">',()=>'<style>'+read('public/player.css')+'\n'+read('wide.css')+'</style>')
.replace('</header>',`<button id="immerse" aria-label="全屏净览"><svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7"/></svg></button></header><span id="toast">轻触画面恢复控件</span>`)
.replace('点击右下角的倍率','点击左侧的倍率').replace('<span hidden id="stats">','<p>5　点右上角进入净览，轻触画面恢复控件。净览中仍可双指缩放。</p><span hidden id="stats">')
.replace('>P7</','>全屏版</')
const view=read('public/view.js').slice(read('public/view.js').indexOf('import { GLTFLoader'))
const app=read('public/app.js').replace('import { viewer, content } from "./view.js?v=90";',()=>view)
const result=player.replace('<script type="module" src="app.js"></script>',()=>'<script type="module">'+app+'\n'+read('wide.js')+'</script>')
fs.mkdirSync('dist/fullscreen',{recursive:true})
fs.writeFileSync('dist/fullscreen/index.html',result)
const root="dist/fullscreen/"
for(const f of ["lesson-runtime","html-model","motion","placement","vio-client","vio-worker","table","space"])fs.writeFileSync(root+f+".js",read("public/"+f+".js").replace(/(\.\/(?:vio-worker|table)\.js)"/g,'$1?v=78"'))
fs.writeFileSync(root+"index.html",result.replace(/(\.\/(?:placement|vio-client)\.js)"/g,'$1?v=78"'))
fs.copyFileSync('public/gestures.js',root+'gestures.js')
fs.copyFileSync('public/spatial-xr.js',root+'spatial-xr.js')
for(const f of ["vio-window","loop-graph","camera-fit","lens","atlas","lever"])fs.copyFileSync('public/'+f+'.js',root+f+'.js')

fs.copyFileSync('public/batch.js',root+'batch.js')

fs.copyFileSync("public/effects.js",root+"effects.js")
