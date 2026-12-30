const fs=require('node:fs'),path=require('node:path'), {execFileSync}=require('node:child_process');
const desktop=path.resolve(__dirname,'..');
const {chromium}=require(process.env.PLAYWRIGHT_DIR || 'playwright');
const ts=require(process.env.TYPESCRIPT_DIR || 'typescript');
const file='src/world/animations.ts';
function compile(ref) {
 const src=execFileSync('git',['-c','safe.directory='+desktop.replaceAll('\\','/'),'-C',desktop,'show',ref+':'+file],{encoding:'utf8'});
 return ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
}
(async()=>{
 const versions={before:compile('e8c508a'),after:compile('342b9c1')};
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--allow-loopback-in-peer-connection"]});
 const results={browser:browser.version(), samples:[]};
 try {
 for(let i=0;i<3;i++) for(const version of i%2?['after','before']:['before','after']){
  const page=await browser.newPage({viewport:{width:960,height:720}});
  await page.route('http://bench.local/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0;background:#19191c;color:white}div{height:36px}span{display:inline-block;animation:pulse 1.8s infinite}@keyframes pulse{50%{opacity:.55}}</style><main></main>'}));
  await page.goto('http://bench.local/');
  await page.evaluate(script=>{
    window.writes=0;
    const desc=Object.getOwnPropertyDescriptor(Animation.prototype,'currentTime');
    Object.defineProperty(Animation.prototype,'currentTime',{...desc,set(v){window.writes++;desc.set.call(this,v)}});
    const listeners={};
    new Function("exports","require",script)({},()=>({ipcRenderer:{on:(n,f)=>listeners[n]=f}}));
    listeners['gangio:animate']({},true);
    document.querySelector('main').innerHTML=Array.from({length:100},(_,j)=>'<div><span>Player '+j+'</span></div>').join('');
  },versions[version]);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  await page.evaluate(async()=>{
    const canvas=document.createElement("canvas");
    canvas.width=1280;canvas.height=720;
    const ctx=canvas.getContext("2d",{alpha:false});
    function draw(t){
      ctx.fillStyle="#392999";ctx.fillRect(0,0,1280,720);
      ctx.fillStyle="#53edcd";ctx.fillRect(t/4%1000,100,280,520);
      requestAnimationFrame(draw);
    }
    draw(0);
    const tx=new RTCPeerConnection({iceServers:[]}),rx=new RTCPeerConnection({iceServers:[]});
    const video=document.createElement("video");video.muted=true;
    video.style.cssText="position:fixed;top:0;right:0;width:400px";
    document.body.appendChild(video);
    rx.ontrack=e=>{video.srcObject=new MediaStream([e.track]);video.play()};
    const gather=pc=>new Promise(resolve=>{
      if(pc.iceGatheringState==="complete")return resolve();
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==="complete")resolve()};
    });
    tx.addTrack(canvas.captureStream(60).getVideoTracks()[0]);
    const receiver=rx;
    window.stats=async()=>{
      const values=Array.from((await receiver.getStats()).values());
      const media=values.find(e=>e.type==='inbound-rtp' && e.kind==='video');
      if(!media?.framesDecoded)throw Error("no incoming video: "+tx.connectionState+" "+rx.connectionState+" / "+values.map(v=>v.type).join(","));
      const codec=values.find(e=>e.id===media.codecId);
      return {t:media.timestamp,decoded:media.framesDecoded,dropped:media.framesDropped,codec:codec?.mimeType,width:media.frameWidth,height:media.frameHeight};
    };
    await tx.setLocalDescription(await tx.createOffer());await gather(tx);await rx.setRemoteDescription(tx.localDescription);
    await rx.setLocalDescription(await rx.createAnswer());await gather(rx);await tx.setRemoteDescription(rx.localDescription);
    window.testConnections=[tx,rx];
  });
  await page.waitForTimeout(2200);
  const startVideo=await page.evaluate(()=>window.stats());
  const a=await metrics();
  const data=await page.evaluate(async()=>{
    const start=performance.now(),w=window.writes;let frames=0;
    await new Promise(done=>requestAnimationFrame(function tick(t){frames++;if(t-start<6000)requestAnimationFrame(tick);else done()}));
    const s=(performance.now()-start)/1000;
    return {fps:+(frames/s).toFixed(1),writesPerSecond:Math.round((window.writes-w)/s)};
  });
  const b=await metrics();
  const endVideo=await page.evaluate(()=>window.stats());
  const sample={version,codec:endVideo.codec,width:endVideo.width,height:endVideo.height,decodedFps:+(1000*(endVideo.decoded-startVideo.decoded)/(endVideo.t-startVideo.t)).toFixed(1),dropped:endVideo.dropped-startVideo.dropped,...data,taskMsPerSecond:+(1000*(b.TaskDuration-a.TaskDuration)/(b.Timestamp-a.Timestamp)).toFixed(1)};
  if(!sample.writesPerSecond)throw Error('Missing animation ticks');
  results.samples.push(sample); console.log(sample);
  await page.close();
 }
 fs.writeFileSync(path.join(__dirname,'loopback-results.json'),JSON.stringify(results,null,2)+'\n');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
