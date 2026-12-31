const fs=require('fs')
const edit=(f,fn)=>fs.writeFileSync(f,fn(fs.readFileSync(f,'utf8').replace(/\r/g,'')))
edit("public/batch.js",s=>s.replace('  const inverse = root.matrixWorld.clone().invert();','  const parents=new Map()')
.replace('    for (let a = o; a; a = a.parent) if (animated.has(a) || !a.visible) return;',`    if(animated.has(o))return
    let parent=root
    for(let a=o;a;a=a.parent){
      if(!a.visible)return
      if(animated.has(a)){parent=a;break}
    }
    parents.set(o,parent)`)
.replace('      o.material.uuid,','      parent.uuid,o.material.uuid,')
.replace('    const copies = objects.map(', '    const parent=parents.get(objects[0]),inverse=parent.matrixWorld.clone().invert();const copies = objects.map(')
.replace('    root.add(new Mesh(geom, objects[0].material));','    parent.add(new Mesh(geom, objects[0].material));'))
edit("public/placement.js",s=>s.replace('    this.offset = new Quaternion();','    this.yaw=0;this.pitch=0;this.orbitYaw=0;')
.replace(/    this.offset\n[\s\S]*?\.normalize\(\);/, `    this.pitch=Math.max(-1.15,Math.min(1.15,this.pitch-dy*.007))
    this.yaw+=dx*.007`)
.replace(/    const q = this.offset[\s\S]*?\.multiply\(rotation\(this.origin\)\);/,`    // Optical axis alone determines pan/elevation. Roll cannot change either.
    const axis=new Vector3(0,0,1).applyQuaternion(this.relative)
    const elevation=Math.asin(Math.max(-1,Math.min(1,-axis.y)))
    if(Math.abs(axis.y)<.975){
      const desired=Math.atan2(axis.x,axis.z)
      const d=desired-this.orbitYaw
      this.orbitYaw+=Math.max(-.22,Math.min(.22,Math.atan2(Math.sin(d),Math.cos(d))))
    }
    const pitch=Math.max(-1.13,Math.min(1.13,this.pitch+elevation))
    const q=new Quaternion().setFromEuler(new Euler(pitch,this.yaw+this.orbitYaw,0,"XYZ"))`)
.replace('const a = Math.min(1, 0.32 + px / 6 + depth * 30 + angle * 6);',`if(px<.85&&angle<.009&&depth<.003){this.live=this.fixed;return}
    const a = Math.min(1, 0.22 + px / 9 + depth * 22 + angle * 5);`))
edit("public/app.js",s=>s.replace('  canvas = $("frame"),','  output=$("frame").getContext("2d"),canvas=Object.assign(document.createElement("canvas"),{width:480,height:640}),')
.replace('    root.visible = !!pose', '    output.drawImage(canvas,0,0);root.visible = !!pose')
.replace('      if (root.visible) mixer.update(Math.min(0.2, (now - last) / 1000));','')
.replace('    renderer.render(scene, camera);\n    $("stats")','    paint(now);\n    $("stats")')
.replace('      " FPS" +','      " Hz  /  "+renderFPS+" FPS" +')
.replace('let animFrame;',`// The tracking canvas is immutable until its worker reply. Present camera
// and pose together. Run animation and orientation refresh independently.
let lastPaint=0,count=0,epochFPS=0,renderFPS=0,renderHandle
function paint(t){
 if(root.visible)mixer.update(Math.min(.15,Math.max(0,(t-lastPaint)/1000)))
 lastPaint=t;renderer.render(scene,camera)
 count++
 if(t-epochFPS>700){renderFPS=Math.round(count*1000/(t-epochFPS));epochFPS=t;count=0}
}
function animate(t){
 if(t-lastPaint>26&&root.visible&&(item.running()||mode==="screen")){
   if(mode==="screen"&&placement.origin){
     root.matrix.copy(placement.pose(mode,sensors.heading()));root.matrixWorldNeedsUpdate=true
   }
   paint(t)
 }
 renderHandle=requestAnimationFrame(animate)
}
let animFrame;`)
.replace(/function tickEnd\(\) \{[\s\S]*?\n\}\nasync function start/,`function tickEnd(){if(root.visible)paint(performance.now())}
async function start`)
.replace('    demoStart = last = performance.now();','    demoStart=last=lastPaint=epochFPS=performance.now();renderHandle=requestAnimationFrame(animate);')
.replace('  console.error(err);','  cancelAnimationFrame(renderHandle);console.error(err);')
.replace('  sensors.stop();\n  stream?.getTracks()', '  cancelAnimationFrame(renderHandle);sensors.stop();\n  stream?.getTracks()'))
edit('public/player.html',s=>s.replaceAll('P5','P6').replace('固定原位需要持续看到识别图或已定位的环境。','固定原位时请保持图卡静止，缓慢横移手机，出现“三维定位”后再移走图卡。'))

