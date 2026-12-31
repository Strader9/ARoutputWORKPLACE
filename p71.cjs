const fs=require('fs')
function change(file,fn){fs.writeFileSync(file,fn(fs.readFileSync(file,'utf8')))}
change('server.js',s=>'import {studioAuth} from "./auth.js";\n'+s.replace('["127.0.0.1", "localhost"].includes(req.hostname)','res.locals.admin || ["127.0.0.1", "localhost"].includes(req.hostname)').replace('req.headers.origin === "http://" + req.headers.host','req.headers.origin === (res.locals.admin?new URL(publicBase).origin:"http://" + req.headers.host)').replace('app.listen(port,','if(process.env.NODE_ENV!=="production"||!process.env.PUBLIC_ORIGIN)app.listen(port,').replace('    .use(new URL(publicBase).pathname, reader, error)','    .use(new URL(publicBase).pathname.replace(/\\/$/,"")+"/studio",studioAuth(publicBase,dir),app,error)\n    .use(new URL(publicBase).pathname, reader, error)'))
change('public/editor.html',s=>s.replace('href="/studio.css"','href="./studio.css"').replace('src="/editor.js"','src="./editor.js"').replace('</header>','<form hidden id="signout" method="post" action="./logout"><button>退出</button></form></header>'))
change('public/editor.js',s=>s.replaceAll('"/api/','"./api/').replace('  const result = await res.json();','  if(res.status===401) throw Error("登录已过期，请在新标签页登录创作台后返回保存。");\n  const result = await res.json();')+`
if(location.pathname.endsWith('/studio/')){
 $("signout").hidden=false
 $("signout").onsubmit=e=>{if(dirty&&!confirm("放弃未保存的修改并退出？"))e.preventDefault();else dirty=false}
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
}
`)
