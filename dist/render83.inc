// Present every camera frame immediately. The tracker consumes just the newest
// unprocessed frame, independently of the camera and animation clocks.
const snapshot = Object.assign(document.createElement("canvas"),{
  width:w,height:h
}).getContext("2d");
async function trackLatest(frame) {
  busy=true;
  try {
    while(pumping){
      const epoch=generation;
      const direct=cancelled||(mode==="screen"&&placement?.fixed);
      if(!direct){
        frame.gpu=!!(locked&&table?.bitmap);
        (frame.gpu?snapshot:ctx).drawImage(output.canvas,0,0);
      }
      if(universal){
        if(!cancelled && await probe(frame))break;
        if(!item)break;
      }
      if(epoch!==generation||!pumping)break;
      // A recognition operation can outlast a camera interval.
      if(!direct && latest!==frame && performance.now()-frame.at>40){
        frame=latest;
        continue;
      }
      await tick(0,frame);
      if(epoch!==generation||!locked||mode!=="fixed"||cancelled||latest===frame||performance.now()-latest.at>50)break;
      frame=latest;
    }
  }catch(e){fail(e)}
  finally{busy=false}
}
