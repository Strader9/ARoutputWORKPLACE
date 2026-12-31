const fs=require('fs'),{chromium}=require("playwright-core")
;(async()=>{
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
const p=await browser.newPage({viewport:{width:900,height:1100}})
await p.setContent('<html lang="zh-CN"><meta charset="utf-8"><body style="margin:0"></body></html>')
for(let file of ['jszip/dist/jszip.min.js','docx-preview/dist/docx-preview.min.js'])await p.addScriptTag({path:'node_modules/'+file})
await p.evaluate(async b=>{await docx.renderAsync(Uint8Array.from(atob(b),v=>v.charCodeAt(0)),document.body,null,{inWrapper:false,renderHeaders:false,renderFooters:false,useBase64URL:true});await Promise.all(Array.from(document.images,i=>i.decode()))},fs.readFileSync('纸境AR新手使用手册.docx').toString('base64'))
await p.addStyleTag({content:`@page{size:letter;margin:0}section.docx{margin:0!important;position:relative;break-after:page;font-family:"Times New Roman","Microsoft YaHei"!important}section.docx:last-of-type{break-after:auto}section.docx *{font-family:"Times New Roman","Microsoft YaHei"!important}section.docx:before,section.docx:after{position:absolute;left:1in;right:1in;color:#345b54;font-size:10pt;}section.docx:before{content:"纸境 AR     P7.8  使用手册";top:.46in}section.docx:after{content:attr(data-num);bottom:.46in;text-align:center}article>p:empty{display:none}article>p{line-height:1.45!important}td p{line-height:1.42!important}img{max-width:100%}`})
console.log(await p.evaluate(()=>Array.from(document.querySelectorAll('section'),(s,i)=>{s.dataset.num='纸境 AR     '+(i+1);return [s.innerText.slice(0,24),s.clientHeight,Math.round(s.querySelector('article').lastElementChild.getBoundingClientRect().bottom-s.getBoundingClientRect().top)]})))
await p.pdf({path:'纸境AR新手使用手册.pdf',printBackground:true,preferCSSPageSize:true})
}finally{await browser.close()}
})()
