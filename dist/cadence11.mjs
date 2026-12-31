import {chromium} from 'playwright-core';
import fs from 'node:fs';
const b=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
import express from "express";
const srv=express().get("/v",(_,r)=>r.sendFile(process.env.AR_VIDEO_11)).listen(18979,"127.0.0.1");
try{
const p=await b.newPage();
await p.goto("http://127.0.0.1:18979/v");

const data=await p.evaluate(async()=>{
const v=document.querySelector('video');v.muted=true;v.currentTime=0;
const c=document.createElement('canvas');c.width=120;c.height=218;
const ctx=c.getContext('2d',{willReadFrequently:true});
let pre=null,rows=[];
await new Promise(r=>{
v.onended=r;
function cb(now,m){
ctx.drawImage(v,0,0,120,267);let im=ctx.getImageData(0,50,120,168).data;
if(pre){let a=0,b=0;
for(let y=0,i=0;y<168;y++)for(let x=0;x<120;x++,i+=4){
let d=Math.abs(pre[i+1]-im[i+1]);if(x<19||x>=101||y>135)a+=d;else b+=d}
rows.push([m.mediaTime,a/9090,b/11070])
}
pre=im;v.requestVideoFrameCallback(cb)
}
v.requestVideoFrameCallback(cb);v.play()
});return rows
});for(let [s,e] of [[0,5],[5,16],[16,21],[21,27],[27,32],[34,43]]){const rows=data.filter(x=>x[0]>=s&&x[0]<e);let count=k=>rows.filter(x=>x[k]>1.45).length;console.log(s,e,rows.length,count(1),count(2),Math.max(...rows.map(x=>x[2])).toFixed(1))}
}finally{srv.close();await b.close()}

