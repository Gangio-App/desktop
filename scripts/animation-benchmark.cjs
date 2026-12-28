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
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true});
 const results={browser:browser.version(), samples:[]};
 try {
 for(let i=0;i<5;i++) for(const version of i%2?['after','before']:['before','after']){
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
    document.querySelector('main').innerHTML=Array.from({length:600},(_,j)=>'<div><span>Player '+j+'</span></div>').join('');
  },versions[version]);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  await page.waitForTimeout(1200);
  const a=await metrics();
  const data=await page.evaluate(async()=>{
    const start=performance.now(),w=window.writes;let frames=0;
    await new Promise(done=>requestAnimationFrame(function tick(t){frames++;if(t-start<4000)requestAnimationFrame(tick);else done()}));
    const s=(performance.now()-start)/1000;
    return {fps:+(frames/s).toFixed(1),writesPerSecond:Math.round((window.writes-w)/s)};
  });
  const b=await metrics();
  const sample={version,...data,taskMsPerSecond:+(1000*(b.TaskDuration-a.TaskDuration)/(b.Timestamp-a.Timestamp)).toFixed(1)};
  if(!sample.writesPerSecond)throw Error('Missing animation ticks');
  results.samples.push(sample); console.log(sample);
  await page.close();
 }
 fs.writeFileSync(path.join(__dirname,'animation-results.json'),JSON.stringify(results,null,2)+'\n');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
