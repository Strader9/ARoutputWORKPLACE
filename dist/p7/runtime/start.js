import fs from 'node:fs'
import {resolve} from 'node:path'
const dir=resolve(process.env.DATA_DIR||'data')
process.env.DATA_DIR=dir
process.env.EMPTY_STUDIO='1'
fs.mkdirSync(dir,{recursive:true})
if(!fs.existsSync(dir+'/studio.db')){
 const files=fs.readdirSync('example')
 for(const name of [...files.filter(n=>/^[a-f0-9]{64}$/.test(n)),'studio.db']){
 const dst=dir+'/'+name
 if(!fs.existsSync(dst))fs.copyFileSync('example/'+name,dst,fs.constants.COPYFILE_EXCL)
 }
}
await import('./server.js')
