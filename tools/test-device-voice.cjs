// 실행: playwright가 있는 NODE_PATH로 node tools/test-device-voice.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const root=path.resolve(__dirname,'..');
const en={name:'English',lang:'en-US',voiceURI:'en',default:true,localService:true};
const ko={name:'한국어',lang:'ko-KR',voiceURI:'ko',default:false,localService:true};
const other={...ko,name:'다른 한국어',voiceURI:'ko2'};
(async()=>{
 const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(req.url.split('?')[0]);
  const file=path.join(root,pathname==='/'?'index.html':pathname);
  fs.readFile(file,(err,data)=>{res.statusCode=err?404:200;res.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream');res.end(err?'':data)});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const scenario of ['available','missing','delayed','unsupported']){
   const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],requests=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
   await page.addInitScript(({scenario,en,ko,other})=>{
    window.testSaid=[];window.testVoices=scenario==='available'?[en,ko,other]:scenario==='missing'?[en]:[];
    if(scenario==='unsupported'){delete window.speechSynthesis;return}
    const synth=new EventTarget();synth.getVoices=()=>window.testVoices;synth.cancel=()=>{};synth.speak=u=>testSaid.push({text:u.text,lang:u.lang,voice:u.voice.voiceURI});
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text}},configurable:true});
   },{scenario,en,ko,other});
   await page.goto(`http://127.0.0.1:${server.address().port}/`);
   await page.locator('#voice-btn').click();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.deepEqual(await page.evaluate(()=>[swClips(),voiceArt(),offlineVoice()]),[[],[],[]]);
   if(process.env.VOICE_SCREENSHOT&&scenario==='missing')await page.screenshot({path:process.env.VOICE_SCREENSHOT});
   if(scenario==='available'){
    assert.equal(await page.locator('#device-voice option').count(),2);
    await page.locator('#voice-test').click();
    assert.deepEqual(await page.evaluate(()=>testSaid.at(-1)),{text:'안녕! 이 목소리로 이야기해 줄게.',lang:'ko-KR',voice:'ko'});
    await page.locator('#device-voice').selectOption('ko2');await page.locator('#voice-test').click();
    assert.equal(await page.evaluate(()=>testSaid.at(-1).voice),'ko2');
    await page.reload();await page.locator('#voice-btn').click();assert.equal(await page.locator('#device-voice').inputValue(),'ko2');
    await page.evaluate(()=>{soundOn=false;renderDeviceVoices();speak('읽지 않기')});
    assert.equal(await page.locator('#voice-test').isDisabled(),true);assert.equal(await page.evaluate(()=>testSaid.length),0);
    await page.evaluate(ko=>{soundOn=true;testVoices=[ko];refreshDeviceVoices();speak('다시 듣기')},ko);
    assert.equal(await page.evaluate(()=>testSaid.at(-1).voice),'ko');
   }else if(scenario==='unsupported'){
    assert.match(await page.locator('#device-voice-status').textContent(),/지원하지/);
   }else{
    assert.equal(await page.locator('#voice-test').isDisabled(),true);
    await page.evaluate(()=>speak('뒤늦게 읽기'));
    assert.equal(await page.evaluate(()=>testSaid.length),0);
    await page.evaluate(ko=>{testVoices.push(ko);speechSynthesis.dispatchEvent(new Event('voiceschanged'))},ko);
    assert.equal(await page.locator('#voice-test').isEnabled(),true);
    assert.equal(await page.evaluate(()=>testSaid.at(-1).voice),'ko');
    await page.evaluate(()=>{testVoices=[];speak('취소할 안내');stopVoice()});
    const before=await page.evaluate(()=>testSaid.length);
    await page.evaluate(ko=>{testVoices=[ko];speechSynthesis.dispatchEvent(new Event('voiceschanged'))},ko);
    assert.equal(await page.evaluate(()=>testSaid.length),before);
   }
   await page.locator('#voice-done').click();
   assert.equal(await page.locator('#voice-btn').evaluate(b=>b===document.activeElement),true);
   if(scenario==='available'){
    const praise=await page.evaluate(()=>{
     testSaid=[];lastPraiseAt=-Infinity;speechSynthesis.speaking=true;speakPraise();
     const busy=testSaid.length;speechSynthesis.speaking=false;speakPraise();speakPraise();
     const repeated=testSaid.length;
     const lines=[];for(let i=0;i<20;i++){lastPraiseAt=-Infinity;speakPraise();lines.push(testSaid.at(-1).text)}
     return {busy,repeated,lines,allowed:shadowCheers.map(c=>c[1])};
    });
    assert.equal(praise.busy,0);assert.equal(praise.repeated,1);
    assert(praise.lines.every((line,i)=>praise.allowed.includes(line)&&(!i||line!==praise.lines[i-1])));
    await page.evaluate(()=>{
     guideReady=()=>{};hiddenPlay(0,1);lastPraiseAt=-Infinity;testSaid=[];
     const items=hiddenScenes[0][3];state.found=new Set(items.slice(0,-1).map(i=>i[0]));
     const [,x,y,w,h]=items.at(-1),board=document.querySelector('#hboard'),r=board.getBoundingClientRect();
     board.onpointerdown({clientX:r.left+(x+w/2)*r.width/100,clientY:r.top+(y+h/2)*r.height/100});
    });
    assert.equal(await page.evaluate(()=>testSaid.length),0);
    await page.locator('#result-home').waitFor();
    assert.equal(await page.evaluate(()=>testSaid.length),1);
    assert(praise.allowed.includes(await page.evaluate(()=>testSaid[0].text)));
    console.log('PASS single praise, busy/rapid suppression, final-answer deduplication');
   }
   assert.equal(requests.some(u=>/\/voice\/.*\.mp3/.test(u)),false);
   assert.deepEqual(errors,[]);
   for(const [ua,touch,label] of [['Android',0,'안드로이드'],['iPad',5,'아이폰·아이패드'],['Macintosh',5,'아이폰·아이패드'],['Windows',0,'윈도우']]){
    assert.equal(await page.evaluate(({ua,touch})=>{Object.defineProperty(navigator,'userAgent',{value:ua,configurable:true});Object.defineProperty(navigator,'maxTouchPoints',{value:touch,configurable:true});return voiceSetupInfo()[0]},{ua,touch}),label);
   }
   console.log('PASS',scenario);await page.close();
  }
 }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
