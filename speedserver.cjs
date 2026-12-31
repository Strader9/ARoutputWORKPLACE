const fs=require('fs')
let s=fs.readFileSync('server.js','utf8')
function rep(a,b){if(!s.includes(a))throw Error(a);s=s.replace(a,b)}
s=`import {createReadStream,statSync} from "node:fs"
import {createGzip,gzip} from "node:zlib"
import {pipeline} from "node:stream"
import {promisify} from "node:util"
`+s
rep('function validate(d, verify = false)',`const verified=new Map()
function verifyAsset(id){
 const p=file(id),st=statSync(p,{bigint:true})
 const stamp=[st.ino,st.size,st.mtimeNs,st.ctimeNs].join("/")
 if(verified.get(id)===stamp)return
 check(hash(readFileSync(p))===id,"素材摘要不匹配",409)
 if(verified.size>=500)verified.clear()
 verified.set(id,stamp)
}
function validate(d, verify = false)`)
rep('check(hash(readFileSync(file(a.id))) === a.id, "素材摘要不匹配", 409);','verifyAsset(a.id);')
rep('function sendAsset(res, id) {\n  const a = asset(id);',`// Private files always revalidate against the authenticated route.
function sendAsset(res,id,published=false){
 const a=asset(id), req=res.req
 res.set("Cache-Control",published?"private,max-age=86400,immutable":"private,no-cache")
 res.set("ETag",'W/"'+id+'"').vary("Accept-Encoding")
 if(req.fresh)return res.status(304).end()
 if(a.kind!=="image"&&!req.headers.range&&req.acceptsEncodings("gzip","identity")==="gzip"){
 res.type("application/octet-stream").set("Content-Encoding","gzip")
 if(req.method==="HEAD")return res.end()
 pipeline(createReadStream(file(id)),createGzip({level:3}),res,err=>{if(err&&!res.destroyed)res.destroy(err)})
 return
 }`)
rep('return sendAsset(r, id2);','return sendAsset(r, id2,mode==="v");')
rep('app.get("/", (_, r) => r.sendFile(resolve("public/editor.html")));',`const staticData=new Map()
async function delivery(req,res,next){
 if(req.method!=="GET"||!/^\\/(?:lib\\/)?[\\w.-]+\\.(js|css|wasm)$/.test(req.path))return next()
 const lib=req.path.startsWith("/lib/")
 if(!lib&&req.path!=="/editor.js"&&req.path!=="/studio.css"&&!existsSync(resolve("public."+req.path))&&!existsSync(resolve("public"+req.path)))return next()
 const p=resolve("public"+req.path)
 if(!existsSync(p))return next()
 const st=statSync(p)
 res.set("Cache-Control",lib?"private,max-age=86400":"private,no-cache").vary("Accept-Encoding")
 res.set("ETag",'W/"'+st.size+'-'+st.mtimeMs+'"')
 if(req.fresh)return res.status(304).end()
 if(st.size<4096||req.acceptsEncodings('gzip','identity')!=='gzip')return next()
 let entry=staticData.get(p)
 if(!entry||entry.time!==st.mtimeMs){
 entry={time:st.mtimeMs,bytes:promisify(gzip)(readFileSync(p),{level:4})}
 staticData.set(p,entry)
 }
 res.type(p).set("Content-Encoding","gzip").send(await entry.bytes)
}
app.get("/",(_,r)=>{
 const list=all("SELECT id,json_extract(doc,'$.title') title FROM scenes ORDER BY rowid DESC")
 const initial=JSON.stringify({list,scene:info(list[0].id)}).replaceAll("<","\\\\u003c")
 r.set("Cache-Control","no-store").type("html").send(readFileSync("public/editor.html","utf8").replace("<!--initial-->",()=>'<script type="application/json" id="initial">'+initial+'</script>'))
});`)
s=s.replace(/ if\(!lib&&req.path[^\n]+\n/,'\n')
rep('app.use(express.static("public", { index: false }));','app.use(delivery,express.static("public", { index: false }));')
rep('reader.use(express.static("public", { index: false }));','reader.use(delivery,express.static("public", { index: false }));')
rep('app.put("/api/scenes/:id", (q, r) => {','function updateDraft(q){')
rep('  r.json(info(q.params.id));\n});\napp.post("/api/scenes/:id/preview", (q, r) => {',`  q.body.rev++
}
app.put("/api/scenes/:id",(q,r)=>{updateDraft(q);r.json(info(q.params.id))})
const qrData=url=>QR.toDataURL(url,{width:360,margin:2})
app.post("/api/scenes/:id/preview", async (q, r) => {
 const result=transaction(()=>{
 if(q.body.doc)updateDraft(q)`)
rep('r.json({ token, url: publicBase + "/p/" + token, expires });',`return { token, url: publicBase + "/p/" + token, expires,rev:s.rev }
 })
 if(q.body.inline)result.qr=await qrData(result.url)
 r.json(result)`)
rep('app.post("/api/scenes/:id/publish", (q, r) => {\n  transaction(() => {','app.post("/api/scenes/:id/publish", async (q, r) => {\n  transaction(() => { if(q.body.direct&&q.body.doc)updateDraft(q);')
rep('  r.json(info(q.params.id));\n});\napp.post("/api/scenes/:id/rollback"',`  const response=info(q.params.id)
 if(q.body.inline)response.qr=await qrData(response.url)
 r.json(response)
});
app.post("/api/scenes/:id/rollback"`)
rep('    if (q.path.endsWith("/viewed")) {','    if (q.path.endsWith("/manifest")&&q.query.since===s.digest)return r.status(204).end();\n    if (q.path.endsWith("/viewed")) {')
fs.writeFileSync('server.js',s)
