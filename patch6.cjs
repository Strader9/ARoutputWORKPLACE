const fs=require('fs')
const edit=(f,fn)=>fs.writeFileSync(f,fn(fs.readFileSync(f,'utf8').replace(/\r/g,'')))
edit('public/table.js',s=>'import {project} from "./space.js"\n'+s
.replace('track(canvas, prediction = this.last) {','track(canvas, prediction = this.last, space=null, prior=null, measured=null) {')
.replace('new cv.Size(21, 21)','new cv.Size(17, 17)').replace('3, 22, 0.02','3, 15, 0.03')
.replace('        q.set(x, y, 1).applyMatrix3(prediction);',`        if(space?.ready){
          const p=space.cloud.get(i)
          const uv=p&&project(p,prior||space.last)
          if(uv){pred[2*i]=uv[0];pred[2*i+1]=uv[1];return}
        }
        q.set(x, y, 1).applyMatrix3(prediction);`)
.replace('const pairs = [],','const matches=[],pairs = [],')
.replace('pairs.push([u, v]);','pairs.push([u, v]);if(space)matches.push([x,y,u,v,i]);')
.replace('      const readH =',`      if(space){
        if(!space.ready&&measured)space.learn(measured,matches)
        if(space.ready){
          const result=space.solve(matches,prior)
          if(result)return {...result,spatial:true}
          // Mixing homographies from different depths causes visible anchor jumps.
          return null
        }
      }
      const readH =`))
edit('public/vio-worker.js',s=>s.replace('let paper,','let Space,space,tries=0,paper,').replace('const { Table } = await import("./table.js");','const { Table } = await import("./table.js"); ({Space}=await import("./space.js"));')
.replace('const ok = table.lock(gray, prev, target, ratio);','space=new Space(prev);tries=0;const ok = table.lock(gray, prev, target, ratio);')
.replace(/  let result = table.track[\s\S]*?  if \(!result\) \{/, `  // Keep the outside-scene map independent of paper motion. Only use
  // trusted live target poses for the short initialization baseline.
  let measured=d.measured?new T.Matrix4().fromArray(d.measured):null
  if(!measured&&d.learn&&!space.ready&&paper.ref&&tries++<65){
    measured=paper.track(gray)?.pose||null
  }
  const result=table.track(gray,prediction?.H,space,prediction?.pred,measured)
  if(!result){
    if(misses%4===3){table.last.identity();space.last=space.first.clone()}
`)
.replace('return { ok: false, n: 0, blocked: table.blocked };','return { ok:false,n:0,blocked:table.blocked,cloud:space.cloud.size,measured:measured?.elements };')
.replace('    pose: pose.elements,','    pose: pose.elements,spatial:!!result.spatial,cloud:space.cloud.size,rms:result.rms,measured:measured?.elements,'))
edit('public/vio-client.js',s=>s.replace('lockPose, paper = false)', 'lockPose, paper = false, learn=false, measured=null)').replace('        gray,','        gray,learn,measured:measured?.elements,'))
edit('public/space.js',s=>s.replace('if(points.length<26)return','if(points.length<26||points.filter(p=>Math.hypot(p.u-p.x,p.v-p.y)>7).length<20)return'))
edit('public/app.js',s=>s.replace('const standalone =',`const id=new URLSearchParams(location.search).get("s")||"canyon"
const standalone =`).replace('prefix = standalone ? "."','prefix = standalone ? (["dog","sky","long","heart","flow"].includes(id)?"./"+id:".")')
.replace('  retryAt = 0;','  retryAt = 0;\nlet attempt=0,spatial=false,cloud=0;')
.replace('              confirmFrames ? null : pose,','              confirmFrames ? null : pose, false,false,pose,')
.replace(/          const r = await table.frame\(ctx, stamp\);[\s\S]*?\n        }\n      } catch/, `          const r = await table.frame(ctx,stamp,null,false,!spatial)
          pose=r.pose;n=r.n;cloud=r.cloud||0;spatial=cloud>=24
          via=r.spatial?"三维定位":"平面回退"
          if(!pose){
            if(r.measured&&!spatial){pose=new T.Matrix4().fromArray(r.measured);via="识别图"}
            else if(!spatial&&(attempt++%2===0||!placement.live)){
              const recovered=await scan(stamp)
              if(recovered){pose=recovered;via="识别图"}
            }
          }
        }
      } catch`)
.replaceAll('头像图','识别图')
.replace('          "移动手机观察。移走图片后，请保持原平面的纹理可见。",','          spatial?"已建立局部空间地图，可移走图卡并缓慢移动观察。":"保持图卡不动，缓慢横移手机约 5–10 厘米，让附近不同深度的物体入镜。",')
.replace('        via,','        via,cloud,spatial,rms:table?.stats?.rms,')
.replace('? "环境点 " + n','? (spatial?"3D 点 "+cloud+" · 内点 ":"环境点 ") + n')
.replace('  generation++;','  generation++;attempt=cloud=0;spatial=false;')
.replace('renderer.setSize(w * 1.5, h * 1.5, false);','renderer.setSize(w,h,false);')
.replace('  if (!mock &&','  if (!mock &&'))

