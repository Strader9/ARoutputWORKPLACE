import {chromium} from 'playwright-core'
import express from 'express'
import assert from 'node:assert/strict'
const server=express().use(express.static('public')).use(express.static('dist/p61')).listen(18914,'127.0.0.1')
const b=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
const p=await b.newPage()
await p.goto("http://127.0.0.1:18914/view.js")
for(const id of ["flow","heart","dog","canyon","sky","long"]){
const r=await p.evaluate(async id=>{
 const base='/ar-p6/'+(id==="canyon"?"":id+"/")
 const {doc}=await (await fetch(base+'manifest.json')).json()
 const {content}=await import('/view.js')
 const m=await content(base+'resource/'+doc.node.model,doc)
 m.play("found")
 if(!doc.node.clip)return 'static'
 const duration=m.mixer._actions[0].getClip().duration
 m.mixer.update(duration*3.33)
 const alive=m.running()
 doc.node.tracks=[{clip:doc.node.clip,trigger:"found",loops:1,speed:1}]
 m.play();m.mixer.update(duration*1.1)
 return {duration,alive,stopped:!m.running()}
},id)
console.log(id,r);assert(id==='heart'?r==='static':r.alive&&r.stopped)
}
}finally{await b.close();server.close()}
