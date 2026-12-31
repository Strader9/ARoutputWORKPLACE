import { chromium } from "playwright-core"
import express from "express"
import assert from 'node:assert/strict'
const server=express().use('/ar-p6', express.static('dist/fullscreen')).use(express.static('dist/p61')).listen(18996,'127.0.0.1')
const b=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader']})
try{
for(const id of ['flow','heart','dog','long','sky','canyon']){
const p=await b.newPage({viewport:{width:390,height:781},isMobile:true,hasTouch:true})
p.setDefaultTimeout(18000)
const errors=[]
p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
await p.goto('http://127.0.0.1:18996/ar-p6/'+(id==='canyon'?'':'?s='+id))
await p.click('#demo')
await p.waitForFunction(()=>window.sample?.index===80,null,{timeout:40000})
assert(await p.evaluate(()=>sample.calls>0&&sample.cloud>=24))
await p.click('#screen')
const check=async()=>assert(await p.evaluate(()=>[...document.querySelectorAll('#stage,#stage canvas')].every(el=>{const r=el.getBoundingClientRect();return r.x===0&&r.y===0&&r.width===innerWidth&&r.height===innerHeight})))
await check()
if(id==='flow'){
const c=await p.context().newCDPSession(p)
for(const d of [40,55,80,100,120,142,0])await c.send('Input.dispatchTouchEvent',{type:d===40?'touchStart':d?'touchMove':'touchEnd',touchPoints:d?[{x:195-d,y:390,id:1},{x:195+d,y:390,id:2}]:[]})
await p.waitForTimeout(3600)
console.log(await p.innerText('#sizeReset'))
await p.screenshot({path:'dist/Flow-wide.png'})
await p.click('#immerse')
assert(await p.isHidden('#tools'))
await p.waitForTimeout(2100)
await p.screenshot({path:'dist/Flow-clean.png'})
await p.touchscreen.tap(195,381)
await p.waitForSelector('#tools')
await p.click('#sizeReset')
await p.setViewportSize({width:781,height:390})
await p.waitForTimeout(350)
await check()
await p.screenshot({path:'dist/Flow-landscape.png'})
}
await p.click('#fixed')
await p.click('#manualAR')
await p.click('#done')
console.log(id,'PASS',errors)
assert(!errors.length)
await p.close()
}
}finally{await b.close();server.close()}
