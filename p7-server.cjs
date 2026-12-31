const fs=require('fs')
let s=fs.readFileSync('server.js','utf8')
const rep=(a,b)=>{if(!s.includes(a))throw Error(a);s=s.replace(a,b)}
rep('PRAGMA journal_mode=WAL;',`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,name TEXT NOT NULL,mind TEXT,hidden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS following(token TEXT PRIMARY KEY);`)
rep('function validate(d, verify = false) {',`function blank(title){return {protocol:1,title,policy:'optional',target:{image:'',mind:'',width:.18,left:0,right:0,top:0,bottom:0},node:{model:'',width:120,x:0,y:0,z:0,rx:0,ry:0,rz:0,clip:'',trigger:'found',tracks:[]}}}
function validate(d, verify = false) {`)
rep('i = asset(t.image, "image"),','i = t.image ? asset(t.image, "image"):null,')
rep('m = asset(t.mind, "mind"),','m = t.mind ? asset(t.mind, "mind"):null,')
rep('g = asset(n.model, "model");','g = n.model ? asset(n.model, "model"):null;\n check(!!i===!!m,"识别图缺少特征");if(verify)check(i&&m&&g,"请先添加识别图和模型");')
rep('Math.abs(i.width','!i || Math.abs(i.width')
rep('g.clips.includes(n.clip), "所选动画不存在");',`g?.clips.includes(n.clip), "所选动画不存在");
 if(n.tracks!==undefined){
 check(Array.isArray(n.tracks)&&n.tracks.length<=128&&new Set(n.tracks.map(a=>a.clip)).size===n.tracks.length,"动画重复或数量超限")
 for(const a of n.tracks)check(g?.clips.includes(a.clip)&&Number.isFinite(a.speed)&&a.speed>=.1&&a.speed<=4&&Number.isInteger(a.loops)&&a.loops>=0&&a.loops<=99&&['found','tap','locked'].includes(a.trigger)&&!(d.policy==='paper'&&a.trigger==='locked'),"动画参数无效")
 }`)
rep('  const seed =','  if(process.env.EMPTY_STUDIO==="1")create(blank("空白作品"));else {\n  const seed =')
rep('const origin =','}\nconst origin =')
for(const k of ['image','mind','model']){const v=k==='model'?'d.node.model':'d.target.'+k;rep(k+': asset('+v+'),',k+': '+v+' ? asset('+v+'):null,')}
rep('app.post("/api/scenes", (q, r) => r.json(info(create(q.body))));',`app.post("/api/scenes", (q, r) => r.json(info(create(q.body.blank?blank(q.body.title):q.body))));
for(const {doc} of all("SELECT doc FROM scenes")){
 const d=JSON.parse(doc)
 for(const [id,mind] of [[d.target.image,d.target.mind],[d.node.model,null]])if(id)run("INSERT OR IGNORE INTO library(id,name,mind) VALUES(?,?,?)",id,d.title,mind)
}
app.get('/api/library',(_,r)=>r.json(all("SELECT * FROM library WHERE hidden=0 ORDER BY rowid DESC").map(a=>({...asset(a.id),name:a.name,mind:a.mind?asset(a.mind):null}))))
app.post('/api/library/:id',(q,r)=>{
 const a=asset(q.params.id),name=q.body.name?.trim()
 check(a.kind!=='mind'&&name&&name.length<=180,"素材名称无效")
 let mind=null
 if(a.kind==='image'){
 mind=asset(q.body.mind,'mind')
 check(Math.abs(a.width/a.height/(mind.width/mind.height)-1)<.01,"识别特征与图片不匹配")
 }
 run("INSERT OR REPLACE INTO library VALUES(?,?,?,?)",a.id,name,mind?.id||null,q.body.hide?1:0)
 r.json({ok:true})
})`)
rep('  r.json({ token, url:',`  if(q.body.follow)run("INSERT INTO following VALUES(?)",token)
  run("DELETE FROM following WHERE token IN (SELECT token FROM snapshots WHERE expires<=?)",Date.now())
  run("DELETE FROM snapshots WHERE expires<=?",Date.now())
  r.json({ token, url:`)
rep('  return p;','  if(get("SELECT token FROM following WHERE token=?",token)){const s=scene(p.scene);if(s.rev!==p.rev){const d=JSON.parse(s.doc);if(d.node.model&&d.target.image){p.doc=s.doc;p.digest=hash(s.doc);p.rev=s.rev;p.seen=0;run("UPDATE snapshots SET doc=?,digest=?,rev=?,seen=0 WHERE token=?",p.doc,p.digest,p.rev,token)}}}\n  return p;')
rep('p = preview(q.body.token);',`p = q.body.direct && q.body.rev===s.rev ? {...s,scene:s.id,digest:hash(s.doc),seen:true,token:""}:preview(q.body.token);`)
rep('run("UPDATE snapshots SET expires=0 WHERE token=?", p.token);','run("UPDATE snapshots SET expires=0 WHERE scene=?", s.id);')
rep('r.redirect("/v/" + s.live);','r.redirect(publicBase+"/v/" + s.live);')
rep('r.sendFile(resolve("public/player.html")),','r.type("html").send(readFileSync("public/player.html","utf8").replace(\'<base href="/"\',\'<base href="\'+new URL(publicBase).pathname.replace(/\\/$/,"")+\'/"\')),')
rep('reader.use(express.static("public", { index: false }));',`app.use(express.static('public',{index:false}))
reader.use((q,r,next)=>/^\\/(lib\\/[^/]+|[a-z-]+\\.js|player\\.css)$/.test(q.path)&&q.path!=="/editor.js"?next():r.sendStatus(404))
reader.use(express.static("public", { index: false }));`)
fs.writeFileSync('server.js',s)
