import {chromium} from 'playwright-core';
import fs from 'node:fs';
const b=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
import express from "express";
const srv=express().get("/v",(_,r)=>r.sendFile(process.env.AR_VIDEO_13)).listen(18978,"127.0.0.1");
try{
const p=await b.newPage();
await p.goto("http://127.0.0.1:18978/v");
const [len,img]=await p.evaluate(async ([start,step,n,w])=>{
 const v=document.querySelector("video");v.pause();if(!v.readyState)await new Promise(r=>v.onloadedmetadata=r);
 const h=Math.round(w*v.videoHeight/v.videoWidth),c=document.createElement("canvas");c.width=5*w;c.height=Math.ceil(n/5)*h;const ctx=c.getContext("2d");ctx.font="bold 14px Arial";
 for(let i=0;i<n;i++){const t=.05+start+i*(step||v.duration/n);if(t>=v.duration)break;
 await new Promise(r=>{v.onseeked=r;v.currentTime=t});let x=i%5*w,y=Math.floor(i/5)*h;ctx.drawImage(v,x,y,w,h);ctx.fillStyle="red";ctx.fillText(t.toFixed(1),x+4,y+15)}
 return [v.duration,c.toDataURL("image/jpeg",.87).split(",")[1]]
},process.argv.length>2?process.argv.slice(2).map(Number):[0,0,15,165]);console.log(len);fs.writeFileSync("dist/video13.jpg",Buffer.from(img,"base64"));
}finally{srv.close();await b.close()}




