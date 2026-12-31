import {chromium} from 'playwright-core';
import fs from 'node:fs';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1200,height:1600}});
await page.setContent('<style>body{margin:0}</style><canvas width="1200" height="1600"></canvas>');
const png=await page.evaluate(()=>{
const c=document.querySelector('canvas'),p=c.getContext('2d'),pi=Math.PI,ink='#0b1b36',cream='#fff1ca',gold='#ffb634',red='#fa5539',blue='#54bad2';
let seed=422;const r=()=>((seed= Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function rect(x,y,w,h,color){p.fillStyle=color;p.fillRect(x,y,w,h)}
function oval(x,y,w,h,color,l=0,a=0,b=2*pi){p.beginPath();p.ellipse(x,y,w,h,0,a,b);if(l){p.lineWidth=l;p.strokeStyle=color;p.stroke()}else{p.fillStyle=color;p.fill()}}
function text(t,x,y,n,color,font='Arial',bold=800){p.font=bold+' '+n+'px '+font;p.fillStyle=color;p.fillText(t,x,y)}
function star(x,y,s,col){p.save();p.translate(x,y);p.rotate(r()*.6);p.beginPath();for(let j=0;j<8;j++){const h=j%2?s*.23:s;p.lineTo(h*Math.cos(j*pi/4),h*Math.sin(j*pi/4))}p.closePath();p.fillStyle=col;p.fill();p.restore()}
rect(0,0,1200,1600,cream);rect(35,35,1130,1530,ink);
for(let i=0;i<640;i++){let x=57+r()*1084,y=341+r()*1025,s=r()**3*4+.8;if(i%17===0)star(x,y,8+r()*17,i%2?gold:cream);else oval(x,y,s,s,[cream,blue,gold][i%3])}
text('太 阳 系',78,212,143,cream,'"Microsoft YaHei"');text('S O L A R   S Y S T E M',87,287,38,gold);
text('01',910,227,162,red);text('ORBITAL   ATLAS',881,285,27,cream,'monospace');
rect(83,323,1034,3,cream);
p.save();p.beginPath();p.rect(35,335,1130,1040);p.clip();
p.translate(555,855);p.rotate(-.51);
for(const [i,d] of [215,290,376,465,570,687,803,913].entries()){p.setLineDash(i===3?[11,12]:[]);oval(0,0,d,d*.755,i%2?'#57809c':'#aac1be',2.4)}
p.setLineDash([]);
for(let j=0;j<322;j++){let a=r()*pi*2,d=485+r()*30;p.save();p.translate(d*Math.cos(a),d*.755*Math.sin(a));p.rotate(a);rect(0,0,2+5*r(),2+4*r(),j%3?cream:gold);p.restore()}
p.restore();
function planet(x,y,s,colors,angle,ring=false){
p.save();p.translate(x,y);p.rotate(angle);
if(ring){oval(0,0,s*1.76,s*.46,cream,s*.16);oval(0,0,s*1.98,s*.55,gold,4)}
oval(0,0,s+5,s+5,ink);oval(0,0,s,s,colors[0]);p.save();p.clip();
for(let j=0;j<18;j++){let y=(r()*2-1)*s,h=s*(.03+r()*.15);p.fillStyle=colors[1+j%(colors.length-1)];p.beginPath();p.moveTo(-s,y);p.quadraticCurveTo(0,y+s*.32,s,y);p.lineTo(s,y+h);p.quadraticCurveTo(0,y+s*.32+h,-s,y+h);p.fill()}
if(s===119){oval(38,45,39,19,cream);oval(38,45,30,13,red)}
p.restore();if(ring){oval(0,0,s*1.76,s*.46,cream,s*.16,0,pi);oval(0,0,s*1.98,s*.55,gold,4,0,pi)}p.restore()}
for(let j=0;j<60;j++){p.save();p.translate(555,855);p.rotate(j*pi/30);rect(136,-2,9+r()*22,4,gold);p.restore()}
planet(555,855,126,[gold,'#ffda55','#ff8120','#ff9e22'],-.38);
planet(737,761,21,['#b89077',cream,'#8f6553'],.54);
planet(344,979,41,[gold,red,'#ffce68'],.31);
planet(452,592,53,['#1777c2',blue,'#65d598',cream],-.66);
oval(387,539,12,12,cream);
planet(843,509,37,[red,'#b92a22','#ff9860'],.21);
planet(213,723,119,['#f4ba77',cream,'#c35025','#ff8448','#ffe1ac'],.27);
planet(900,1053,113,[gold,'#ec7828','#ffcf65',cream],-.4,true);
planet(348,1231,57,[blue,cream,'#137f9c'],1.15);
planet(1045,682,66,['#146bd3','#62c3ff','#2542a8'],.38);
text('☼',83,436,74,gold,'"Segoe UI Symbol"');
text('08',89,1317,62,cream);text('PLANETS',90,1349,20,blue);
rect(83,1386,1034,3,cream);text('纸境 AR',83,1491,56,cream,'"Microsoft YaHei"');text('对准图卡，探索太阳系',418,1488,33,cream,'"Microsoft YaHei"',500);
for(let i=0;i<15;i++)rect(932+i*12,1440,3+5*r(),20+45*r(),i%4?gold:red);
let im=p.getImageData(0,0,1200,1600);for(let i=0;i<im.data.length;i+=4){let n=(r()-.5)*13;for(let j=0;j<3;j++)im.data[i+j]+=n}p.putImageData(im,0,0);
return c.toDataURL('image/jpeg',.94).split(',')[1]});
fs.writeFileSync('dist/Solar-Target.jpg',Buffer.from(png,'base64'));await browser.close();
