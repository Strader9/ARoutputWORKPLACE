const fs=require("fs");
const edit=(file,cb)=>{let s=fs.readFileSync(file,'utf8').replace(/\r/g,'');cb((a,b)=>{if(!s.includes(a))throw Error(a);s=s.replace(a,()=>b)});fs.writeFileSync(file,s)};
edit('public/app.js',r=>{
r('const standalone = document.documentElement.hasAttribute("data-export"),','const standalone = document.documentElement.hasAttribute("data-export");\nconst universal=!standalone && /\\/scan\\/?$/.test(location.pathname);\nlet prefixPath=location.pathname.replace(/\\/$/,"");\nconst');
r('    : location.pathname,\n  url = (id) => prefix +','    : prefixPath,\n  url = (id) => (universal?prefixPath:prefix) +');
r('async function boot() {','async function boot() {\n if(universal) return universalHome();');
r('  document.querySelector("footer a").href','  document.querySelector("footer a").hidden=!doc;\n if(!doc)return;\n document.querySelector("footer a").href');
r('      detector = new Controller','      if(detector)return;\n      detector = new Controller');
r('  const baseScale = item.object.scale.clone()', '  const baseScale = item.object.scale.clone()');
r('  window.addEventListener("resize", () => {\n    panScreen();','  window.addEventListener("resize", () => {\n    panScreen();');
r('await detector.track(canvas, transform, 0)','await detector.track(canvas, transform, targetIndex)');
r('await detector.match((await detector.detect(canvas)).featurePoints, 0)','await detector.match((await detector.detect(canvas)).featurePoints, targetIndex)');
r('detector.markerDimensions[0]','detector.markerDimensions[targetIndex]');
r('detector.getWorldMatrix(transform, 0)','detector.getWorldMatrix(transform, targetIndex)');
r('      await tick(0, frame);',`      if(universal){
        if(!cancelled && await probe()) break;
        if(!item)break;
      }
      await tick(0, frame);`);
r('const direct = cancelled || (mode === "screen" && placement.fixed);','const direct = cancelled || (mode === "screen" && placement?.fixed);');
r('if (doc.policy !== "paper") void sensors.start();','if (universal || doc.policy !== "paper") void sensors.start();');
r('    await init();\n    await viewed();',`    if(universal){
      $("go").parentElement.hidden = true;
      pumping=true;
      cameraFrame(performance.now());
      await prepareCards();
      return;
    }
    await init();
    await viewed();`);
r('  const label = (simulation','  const label = (simulation');
r('  $("manual").disabled = false;\n  $("manual").textContent', '  $("manual").disabled = universal;\n  $("manual").textContent');
r('  if (!placement) return;\n  cancelAnimationFrame(animFrame);','  if (!placement) return;\n  cancelAnimationFrame(animFrame);');
r('async function mind() {',fs.readFileSync('dist/scanner.inc','utf8')+'\nasync function mind() {');
});
