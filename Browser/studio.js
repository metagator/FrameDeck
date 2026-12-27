'use strict';
const $=id=>document.getElementById(id);
const {sleep,stamp,parseTime,parseLink,plan,sample,screenshot,check}=FrameEngine;
const desktop=!!window.chrome?.webview?.postMessage;
const extension=location.protocol==='chrome-extension:'&&!!window.chrome?.runtime?.id;
const manual=!desktop&&!extension;
const feed=$('feed');
let busy=false,job=null,savedFile=null,localUrl=null,local=null,share=null,crop=null;
let frames=[],meta={},pages=[],pageURLs=[],zip=null,index=0,playTimer=null,opened=false;
let current='home',lastError='';
function screen(id){
 current=id;
 for(const n of ['home','working','savePanel','cropper'])$(n).hidden=n!==id;
 window.scrollTo(0,0)
}
function status(text='',err=false){
 const target=current==='working'?$('note'):current==='savePanel'?$('status'):$('bad');
 target.textContent=text;target.classList.toggle('error',err);
 if(target===$('bad'))target.hidden=!text
}
function report(text=''){$('outputMsg').textContent=text}
function progress(n,total){if(total){$('progress').max=total;$('progress').value=n}else $('progress').removeAttribute('value')}
function lock(text,canStop=true){
 busy=true;stopPlay();screen('working');$('phase').textContent=text;status('');progress();
 $('stop').hidden=!canStop;$('stop').disabled=false;$('stop').textContent='Stop capture';
 $('latest').hidden=true
}
function unlock(){busy=false;job=null;if(current==='working')screen(frames.length?'savePanel':'home')}
function fail(e){return e?.name==='AbortError'?'Capture stopped.':e?.name==='NotAllowedError'?'Sharing was canceled. Select the video tab to continue.':e?.message||'Capture could not start. Check your link and try again.'}
function name(){return (meta.title||'Video').normalize('NFKD').replace(/[^a-z0-9]+/gi,'-').slice(0,56).replace(/^-+|-+$/g,'')||'Video'}
function save(blob,filename){
 const a=document.createElement('a'),url=typeof blob==='string'?blob:URL.createObjectURL(blob);
 a.href=url;a.download=filename;a.style.display='none';document.body.append(a);a.click();a.remove();
 if(url.startsWith('blob:'))setTimeout(()=>URL.revokeObjectURL(url),90000)
}
function pageClean(){pageURLs.forEach(u=>URL.revokeObjectURL(u));pageURLs=[];pages=[];zip=null;$('sheets').replaceChildren()}
function stopPlay(){clearInterval(playTimer);playTimer=null;$('play').textContent='Play'}
function reset(){
 stopPlay();pageClean();stopSharing();releaseFile();frames=[];meta={};index=0;clearTimeout(nativeTimer);opened=false;lastError='';
 $('form').reset();$('frameCount').textContent='0 frames';$('file').value='';$('options').hidden=true;$('change').textContent='Change';
 $('change').setAttribute('aria-expanded','false');delete $('start').dataset.auto;
 $('bad').hidden=$('show').hidden=$('guideShare').hidden=true;
 $('strip').replaceChildren();$('more').open=false;$('still').removeAttribute('src');$('latest').removeAttribute('src');
 $('outputMsg').textContent=$('status').textContent='';$('openYT').href='https://www.youtube.com/';$('openYT').textContent='Open YouTube ↗';
 screen('home');newKind();$('link').focus()
}
function options(){
 const s=$('kind').value,n=Number($('amount').value);
 if(s==='count'&&(!Number.isInteger(n)||n<1||n>240))throw Error('Choose 1 to 240 images.');
 if(s==='step'&&(!Number.isFinite(n)||n<.1))throw Error('Use an interval of at least 0.1 seconds.');
 const start=parseTime($('start').value)??0,end=parseTime($('end').value);
 if(end!==null&&end<=start)throw Error('Stop time must be later than the start.');
 return {start,end,count:s==='count'?n:0,step:s==='step'?n:0}
}
function estimate(){
 if(manual){
  const step=+$('interval').value,n=+$('limit').value;
  $('choice').textContent=n+' screenshots · Every '+step+'s';return
 }
 try{
  const o=options();
  const range=o.start||o.end?($('start').value||'0:00')+' – '+($('end').value||'end'):'Entire video';
  $('choice').textContent=(o.count?o.count+(o.count===1?' screenshot':' screenshots'):'Every '+o.step+'s')+' · '+range
 }catch(e){$('choice').textContent=fail(e)}
}
function newKind(){
 const step=$('kind').value==='step';
 $('amountText').textContent=step?'Seconds per image':'Number of images';
 const a=$('amount');a.value=step?'2':'24';a.min=a.step=step?'.1':'1';a.max=step?'86400':'240';estimate()
}
function expand(on){$('options').hidden=!on;$('change').textContent=on?'Done':'Change';$('change').setAttribute('aria-expanded',String(on))}
$('change').onclick=()=>expand($('options').hidden);
$('kind').onchange=newKind;
for(let id of ['amount','start','end','interval','limit'])$(id).oninput=()=>{if(id==='start')delete $('start').dataset.auto;estimate()};
function urlFor(src){return src.url+(src.start?'&t='+Math.floor(src.start)+'s':'')}
function onLink(){
 status('');let src=null;opened=false;$('guideShare').hidden=true;$('openYT').textContent='Open YouTube ↗';
 try{src=parseLink($('link').value)}catch{}
 $('openYT').href=src?urlFor(src):'https://www.youtube.com/';
 const s=$('start');
 if(s.dataset.auto||!s.value){s.value=src?.start?stamp(src.start):'';s.dataset.auto='y'}
 estimate()
}
$('link').oninput=onLink;
$('paste').onclick=async()=>{
 try{const text=await navigator.clipboard.readText();if(!text)throw Error();$('link').value=text.trim();onLink();parseLink(text)}
 catch{$('link').focus();$('link').select();status('Click in the link box and press Ctrl+V to paste a YouTube video link.',true)}
};
$('openYT').onclick=e=>{
 try{
  const src=parseLink($('link').value),url=urlFor(src);
  $('openYT').href=url;$('canonical').value=url;$('guideShare').hidden=false;opened=true;$('openYT').textContent='Open video again ↗';status('')
 }catch(err){e.preventDefault();status(fail(err),true);$('link').focus()}
};
$('canonical').onclick=()=>$('canonical').select();
$('help').onclick=()=>$('guide').showModal();$('close').onclick=()=>$('guide').close();
$('clear').onclick=()=>{if(!busy&&!saving)reset()};
function releaseFile(){
 if(local){local.pause();local.removeAttribute('src');local.load();local=null}
 if(localUrl)URL.revokeObjectURL(localUrl);
 localUrl=null;savedFile=null
}
async function choose(file){
 if(!file||busy||share)return;
 try{
  if($('start').dataset.auto) $('start').value='';
  const o=options();
  releaseFile();savedFile=file;localUrl=URL.createObjectURL(file);
  const v=local=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.src=localUrl;
  meta={title:file.name.replace(/\.[^.]+$/,''),url:'',approx:false};
  await perform(j=>runLocal(j,o),'Reading your video')
 }catch(e){status(fail(e),true)}
 finally{$('file').value='';releaseFile()}
}
$('fileMode').onclick=()=>$('file').click();
$('file').onchange=e=>choose(e.target.files[0]);
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{e.preventDefault();if(current==='home'&&e.dataTransfer.files.length)choose(e.dataTransfer.files[0])});
function receive(m){
 if(!job||job.cancel)return;
 if(m.type==='title')meta.title=String(m.title).slice(0,300);
 if(m.type==='status')status(String(m.text).slice(0,500));
 if(m.type==='plan'){
  if(!Number.isInteger(m.count)||m.count<1||m.count>240)throw Error('Check the number of frames.');
  job.count=m.count;progress(0,m.count);$('phase').textContent='Capturing screenshots'
 }
 if(m.type==='frame'){
  const f=m.frame;
  if(frames.length>=job.count||!f||typeof f.src!=='string'||!f.src.startsWith('data:image/jpeg;base64,')||!Number.isFinite(f.t)||f.t<0||
     !Number.isInteger(f.w)||!Number.isInteger(f.h)||Math.min(f.w,f.h)<1||Math.max(f.w,f.h)>1536)throw Error('The player returned an unreadable screenshot.');
  frames.push(f);$('latest').hidden=!!share;$('latest').src=f.src;progress(frames.length,job.count);
  status(frames.length+' of '+job.count+' · '+(meta.approx?'Elapsed ':'')+stamp(f.t));
  $('frameCount').textContent=frames.length+' frames'
 }
}
async function runLocal(j,opt){
 const v=local,start=performance.now();
 while(v.readyState<2||!v.videoWidth){
  if(v.error||performance.now()-start>9000)throw Error('This video could not be opened. Try an H.264 MP4 or WebM file.');
  check(()=>j.cancel);await sleep(80)
 }
 await sample(v,opt,receive,()=>j.cancel)
}
let saving=false, nativeTimer=0;
const canPick=()=>typeof window.showSaveFilePicker==='function';
function savingState(on){
 saving=on;
 for(const id of ['pack','fallbackSave','show','clear','remove','movie'])$(id).disabled=on;
}
function saveNote(text,warn=false){
 status((lastError?lastError+' ':'')+text,warn||!!lastError);
}
function onDownload(d){
 if(current!=='savePanel'||!zip)return;
 clearTimeout(nativeTimer);
 if(d.state==='choosing'||d.state==='writing'){
  savingState(true);
  saveNote(d.state==='choosing'?'Choose a folder and file name in Save As.':'Saving your ZIP…');
  return
 }
 savingState(false);
 if(d.state==='completed'){
  $('show').hidden=!desktop;
  $('result').textContent='Your ZIP is saved';
  $('saveLabel').textContent='Save another copy…';
  saveNote('Saved to '+(d.path||d.name));
  return
 }
 $('saveLabel').textContent='Save ZIP as…';
 $('result').textContent='Your ZIP is ready';
 if(d.state==='canceled'){
  saveNote('Save canceled. Your screenshots are still here.')
 }else if(d.state==='missing'){
  $('show').hidden=true;saveNote('That file has moved. You can save another copy.',true)
 }else{
  saveNote('Could not save your ZIP. '+(d.reason||'Try another folder.'),true)
 }
}
if(desktop)chrome.webview.addEventListener('message',e=>{if(e.data?.type==='download')onDownload(e.data)});
$('show').onclick=()=>{if(desktop)chrome.webview.postMessage({type:'show'})};
function runDesktop(j,src,opt){
 return new Promise((resolve,reject)=>{
  let timer,ended=false;
  function finish(e){
   if(ended)return;ended=true;clearTimeout(timer);
   chrome.webview.removeEventListener('message',listener);j.stop=null;
   if(e)reject(e);else resolve()
  }
  function abort(e){finish(e);try{chrome.webview.postMessage({type:'stop'})}catch{}}
  function watch(ms){clearTimeout(timer);timer=setTimeout(()=>abort(Error('YouTube did not respond. Check your connection and try again.')),ms)}
  function listener(e){
   const m=e.data;if(!m||ended)return;
   watch(145000);
   if(m.type==='done')return finish();
   if(m.type==='cancel')return finish(new DOMException('Stopped','AbortError'));
   if(m.type==='error')return finish(Error(String(m.text)));
   try{receive(m)}catch(err){abort(err)}
  }
  j.stop=()=>abort(new DOMException('Stopped','AbortError'));
  chrome.webview.addEventListener('message',listener);watch(60000);
  try{chrome.webview.postMessage({type:'start',id:src.id,opt})}catch(err){finish(err)}
 })
}
async function runLink(j,src,opt){
 const studio=await chrome.tabs.getCurrent();
 const tab=await chrome.tabs.create({url:src.url,active:true});
 const t0=Date.now();
 try{
  while(true){
   check(()=>j.cancel);
   const tabInfo=await chrome.tabs.get(tab.id);let id;
   try{id=parseLink(tabInfo.url||'').id}catch{}
   if(id===src.id&&(tabInfo.status==='complete'||Date.now()-t0>2000))break;
   if(Date.now()-t0>34000)throw Error('YouTube did not open. Check the link and allow FrameDeck to access www.youtube.com in Chrome.');
   if(Date.now()-t0>6000)status('Waiting for YouTube. Check the video tab for a consent screen or access message.');
   await sleep(300)
  }
  await chrome.scripting.executeScript({target:{tabId:tab.id},files:['engine.js','reader.js']});
  check(()=>j.cancel);
  await new Promise((resolve,reject)=>{
   const port=chrome.tabs.connect(tab.id,{name:'frame-deck-v1',frameId:0});
   let ended=false,timer=null;
   function resetTimer(t){clearTimeout(timer);timer=setTimeout(()=>finish(Error('No response from the YouTube tab. Check the player and try again.')),t)}
   function finish(e){
    if(ended)return;
    ended=true;clearTimeout(timer);j.stop=null;
    try{port.disconnect()}catch{}
    if(e)reject(e);else resolve()
   }
   j.stop=()=>{try{port.postMessage({type:'stop'})}catch{}finish(new DOMException('Stopped','AbortError'))};
   port.onDisconnect.addListener(()=>{let ignored=chrome.runtime.lastError;if(!ended)finish(Error('YouTube reloaded or closed. Open the link again.'))});
   port.onMessage.addListener(m=>{
    if(ended)return;resetTimer(100000);
    if(m.type==='ready'){port.postMessage({type:'start',id:src.id,opt});return}
    if(m.type==='done'){finish();return}
    if(m.type==='cancel'){finish(new DOMException('Stopped','AbortError'));return}
    if(m.type==='error'){finish(Error(m.text));return}
    try{receive(m)}catch(e){finish(e)}
   });
   resetTimer(11000)
  })
 }finally{
  try{const from=await chrome.tabs.get(tab.id);if(from.active&&studio?.id)await chrome.tabs.update(studio.id,{active:true})}catch{}
 }
}
$('form').onsubmit=async e=>{
 e.preventDefault();if(busy||share)return;
 if(manual){$('openYT').click();return}
 try{
  const link=parseLink($('link').value),o=options();
  meta={title:'YouTube '+link.id,url:link.url,approx:false};
  await perform(j=>desktop?runDesktop(j,link,o):runLink(j,link,o),'Opening YouTube')
 }catch(err){status(fail(err),true)}
};
$('stop').onclick=()=>{
 if(!job)return;
 job.cancel=true;$('stop').disabled=true;
 if(job.stop)job.stop()
};
async function perform(work,heading='Opening video'){
 let j=job={cancel:false,count:0,stop:null},message='',warning=false;
 lock(heading);
 try{await work(j)}catch(e){message=fail(e);warning=e.name!=='AbortError'}
 finally{
  stopSharing();
  if(frames.length){
   lastError=message;
   try{await bundle(true)}catch(e){unlock();status('ZIP export failed. '+fail(e),true)}
  }else{
   unlock();status(message||'Capture stopped before the first frame. Try again.',warning)
  }
 }
}
function stopSharing(){
 if(share)share.getTracks().forEach(track=>track.stop());
 share=null;feed.srcObject=null;crop=null;$('crop').hidden=true
}
$('shareBtn').onclick=async()=>{
 if(busy||share)return;
 let stream;
 try{
  const src=parseLink($('link').value);
  if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Open this file directly in desktop Chrome or Edge to select a tab.');
  lock('Choose the YouTube tab',false);
  stream=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser',frameRate:{ideal:15}},audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude',systemAudio:'exclude'});
  const tr=stream.getVideoTracks()[0];
  if(!tr||tr.getSettings().displaySurface!=='browser')throw Error('Please select only the YouTube tab. Sharing has stopped.');
  share=stream;meta={title:'YouTube '+src.id,url:src.url,approx:true};
  tr.onended=()=>{
   if(share!==stream)return;
   if(job){job.cancel=true;return}
   stopSharing();unlock();screen('home');status('Sharing stopped.')
  };
  feed.srcObject=stream;
  screen('cropper');await feed.play();busy=false
 }catch(e){
  stream?.getTracks().forEach(t=>t.stop());stopSharing();unlock();screen('home');status(fail(e),true)
 }
};
$('cancelShare').onclick=()=>{stopSharing();unlock();screen('home')};
$('uncrop').onclick=()=>{crop=null;$('crop').hidden=true};
let origin=null;
function bounds(){
 let r=feed.getBoundingClientRect(),scale=Math.min(r.width/feed.videoWidth,r.height/feed.videoHeight);
 const w=feed.videoWidth*scale,h=feed.videoHeight*scale,x=(r.width-w)/2,y=(r.height-h)/2;
 return {w,h,x,y,left:r.left+x,top:r.top+y}
}
function point(e){
 let r=bounds(),clamp=x=>Math.max(0,Math.min(1,x));
 return [clamp((e.clientX-r.left)/r.w),clamp((e.clientY-r.top)/r.h)]
}
function drawCrop(){
 if(!share||busy||!crop||!feed.videoWidth){$('crop').hidden=true;return}
 let r=bounds();$('crop').hidden=false;
 Object.assign($('crop').style,{left:r.x+r.w*crop.x+'px',top:r.y+r.h*crop.y+'px',width:r.w*crop.w+'px',height:r.h*crop.h+'px'})
}
feed.onpointerdown=e=>{
 if(!share||busy||!feed.videoWidth)return;
 feed.setPointerCapture(e.pointerId);origin=point(e);crop=null;drawCrop()
};
feed.onpointermove=e=>{
 if(!origin||busy)return;
 const [x,y]=point(e);
 crop={x:Math.min(origin[0],x),y:Math.min(origin[1],y),w:Math.abs(x-origin[0]),h:Math.abs(y-origin[1])};
 drawCrop()
};
feed.onpointerup=feed.onpointercancel=feed.onlostpointercapture=()=>{
 origin=null;
 if(crop&&(crop.w<.045||crop.h<.045))crop=null;drawCrop()
};
window.addEventListener('resize',drawCrop);feed.onresize=drawCrop;
$('beginShare').onclick=()=>{
 if(!share||busy)return;
 const limit=Number($('limit').value),ms=Number($('interval').value)*1000;
 if(!Number.isInteger(limit)||limit<1||limit>240||ms<500||ms>3600000||!isFinite(ms)){
  $('limit').value='24';$('interval').value='2';$('cropper').querySelector('p').textContent='Use 1–240 pictures at least 0.5 seconds apart. Check the settings below.';return
 }
 const can=document.createElement('canvas'),rect=crop,tr=share.getVideoTracks()[0];
 $('crop').hidden=true;
 perform(async j=>{
  const base=performance.now()+5000;
  while(performance.now()<base){
   if(j.cancel)return;
   status('Starting in '+Math.ceil((base-performance.now())/1000)+' seconds…');await sleep(180)
  }
  const start=performance.now();let next=start;
  receive({type:'plan',count:limit});
  while(!j.cancel&&tr.readyState==='live'&&frames.length<limit){
   const now=performance.now();
   if(now>=next){
    if(feed.readyState>=2&&!tr.muted){
     receive({type:'frame',frame:screenshot(feed,(now-start)/1000,can,rect)});
     next=Math.max(next+ms,now+ms*.5)
    }else if(now-next>10000)throw Error('No frames arrived from that tab. Please check playback.')
   }
   await sleep(Math.max(30,Math.min(next-performance.now(),220)))
  }
 },'Press Play in YouTube')
};
function showPages(){
 for(let i=0;i<pages.length;i++){
  let p=pages[i],b=document.createElement('button'),pic=new Image(),label=document.createElement('span');
  pic.src=URL.createObjectURL(p.blob);pic.alt='';pageURLs.push(pic.src);
  label.textContent='Save sheet '+(i+1);b.append(pic,label);
  b.onclick=()=>save(p.blob,p.name);$('sheets').append(b)
 }
}
function view(i){
 if(!frames.length)return;
 index=Math.min(Math.max(0,i),frames.length-1);
 const f=frames[index];$('still').src=f.src;
 $('ts').textContent=(meta.approx?'+ ':'')+stamp(f.t);
 $('n').textContent=(index+1)+' / '+frames.length;$('seek').max=frames.length-1;$('seek').value=index;
 $('prev').disabled=index===0;$('forward').disabled=index===frames.length-1;$('play').disabled=frames.length===1
}
function render(){
 const n=frames.length;
 $('strip').replaceChildren();true;report('');
 const cols=Math.min(5,n);
 for(let i=0;i<cols;i++){let pic=new Image(),f=frames[Math.round(i*(n-1)/Math.max(1,cols-1))];pic.src=f.src;pic.alt=stamp(f.t);$('strip').append(pic)}
 $('title').textContent=meta.title||'Your screenshots';
 $('summary').textContent=n+(n===1?' screenshot':' screenshots')+' · '+pages.length+(pages.length===1?' sheet':' sheets')+' · '+(zip.size/1048576).toFixed(2)+' MB';
 $('frameCount').textContent=n+' frames';
 $('result').textContent='Your ZIP is ready';$('more').open=false;
 $('movie').hidden=!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream;
 $('show').hidden=true;view(0)
}
function zipName(){return 'FrameDeck-'+name()+'-'+frames.length+'-frames.zip'}
async function saveZip(){
 if(!zip||saving||busy)return;
 stopPlay();savingState(true);
 saveNote('Choose a folder and file name in Save As.');
 if(desktop){
  try{
   // The native host pauses this download and opens the Windows Save As dialog.
   const file=zip;
   nativeTimer=setTimeout(()=>{
    if(current==='savePanel'&&zip===file&&saving)onDownload({state:'failed',reason:'The dialog did not open. Click Save ZIP as… to retry.'})
   },12000);
   save(zip,zipName())
  }catch(e){onDownload({state:'failed',reason:fail(e)})}
  return
 }
 let writable=null;
 try{
  const file=await window.showSaveFilePicker({
   id:'framedeck-zip',suggestedName:zipName(),excludeAcceptAllOption:true,
   types:[{description:'ZIP archive',accept:{'application/zip':['.zip']}}]
  });
  if(!/\.zip$/i.test(file.name||''))throw Error('Use a file name ending in .zip.');
  saveNote('Saving your ZIP…');
  writable=await file.createWritable();
  await writable.write(zip);
  await writable.close();writable=null;
  $('fallbackSave').hidden=true;
  onDownload({state:'completed',name:file.name})
 }catch(e){
  if(writable)try{await writable.abort()}catch{}
  if(e.name==='AbortError'){onDownload({state:'canceled'});return}
  $('fallbackSave').hidden=false;
  onDownload({state:'failed',reason:e.name==='SecurityError'||!canPick()?'This browser blocked the file picker. Use Download ZIP or open FrameDeck in desktop Chrome or Edge.':e.message||'Try a different folder.'})
 }
}
async function bundle(auto){
 pageClean();lock('Making your ZIP',false);
 const advance=(n,total)=>{progress(n,total);status('Packing screenshots and contact sheets…')};
 try{
  pages=await FrameExport.sheets(frames,meta,advance);showPages();
  zip=await FrameExport.pack(frames,meta,pages,advance);
  render();unlock();screen('savePanel');
  $('pack').hidden=!desktop&&!canPick();
  $('fallbackSave').hidden=!$('pack').hidden;
  $('saveLabel').textContent=auto?'Save ZIP as…':'Save updated ZIP as…';
  if(auto&&desktop)await saveZip();
  else if($('pack').hidden){
   saveNote('This browser uses its download settings. Turn on “Ask where to save each file” there to choose a folder.')
  }else{
   saveNote(auto?'Select Save ZIP as… to choose a folder and file name.':'Your edits are ready. Save an updated ZIP to keep them.')
  }
 }catch(e){
  unlock();$('pack').hidden=false;$('fallbackSave').hidden=true;$('saveLabel').textContent='Retry ZIP';screen('savePanel');$('result').textContent='Could not finish the ZIP';
  status(fail(e),true)
 }
}
$('pack').onclick=()=>zip?saveZip():bundle(true);
$('fallbackSave').onclick=()=>{
 if(!zip||saving)return;
 save(zip,zipName());saveNote('Download requested. Check your browser’s downloads for the ZIP.')
};
$('remove').onclick=async()=>{
 if(busy||!frames.length)return;
 stopPlay();frames.splice(index,1);
 if(!frames.length){reset();return}
 lastError='';await bundle(false)
};
function step(i){stopPlay();view(i)}
function play(){
 if(playTimer)return stopPlay();
 if(index===frames.length-1)view(0);
 playTimer=setInterval(()=>{view(index+1);if(index===frames.length-1)stopPlay()},850);
 $('play').textContent='Pause'
}
$('play').onclick=play;$('prev').onclick=()=>step(index-1);$('forward').onclick=()=>step(index+1);
$('more').ontoggle=()=>{if(!$('more').open)stopPlay()};
$('seek').oninput=()=>step(+$('seek').value);
$('saveOne').onclick=()=>{let f=frames[index];save(f.src,'frame-'+String(index+1).padStart(3,'0')+'_'+stamp(f.t).replace(/:/g,'-')+'.jpg')};
document.addEventListener('keydown',e=>{
 if(busy||current!=='savePanel'||!$('more').open||frames.length<2||$('guide').open||e.ctrlKey||e.metaKey||e.altKey||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
 if(e.key==='ArrowLeft')step(index-1);
 else if(e.key==='ArrowRight')step(index+1);
 else if(e.code==='Space'&&e.target.tagName!=='BUTTON')play();
 else return;
 e.preventDefault()
});
$('movie').onclick=async()=>{
 if(busy||!frames.length)return;
 const type=['video/webm;codecs=vp8','video/webm','video/mp4'].find(s=>MediaRecorder.isTypeSupported(s));
 if(!type)return report('This browser cannot record a slideshow. Use Play.html in your ZIP.',true);
 const j=job={cancel:false};lock('Creating the silent slideshow. Keep this tab in front.');
 $('stop').textContent='Cancel slideshow';report('Making a one-second slide for each frame…');
 let stream,recorder;
 try{
  const c=document.createElement('canvas'),tall=frames[0].h>frames[0].w;
  const w=c.width=tall?720:1280,h=c.height=tall?1280:720;
  let ctx=c.getContext('2d',{alpha:false});stream=c.captureStream(10);
  recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:3500000});
  let parts=[],failed=false;
  recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
  const done=new Promise(ok=>{recorder.onstop=ok;recorder.onerror=()=>{failed=true;ok()}});
  for(let i=0;i<frames.length&&!j.cancel&&!failed;i++){
   let img=new Image(),f=frames[i];img.src=f.src;await img.decode();let k=Math.min(w/f.w,(h-56)/f.h);
   progress(i+1,frames.length);status('Recording slide '+(i+1)+' of '+frames.length+'. Keep this tab in front.');
   const draw=()=>{
    ctx.fillStyle='#101e19';ctx.fillRect(0,0,w,h);
    ctx.drawImage(img,(w-k*f.w)/2,(h-56-k*f.h)/2,k*f.w,k*f.h);
    ctx.fillStyle='#ecf8f3';ctx.font='bold 25px monospace';ctx.fillText('#'+String(i+1).padStart(3,'0')+' / '+frames.length+'      '+(meta.approx?'Elapsed ':'')+stamp(f.t),24,h-18)
   };
   draw();if(!i)recorder.start();
   const start=performance.now();
   while(!j.cancel&&!failed&&performance.now()-start<1000){draw();await sleep(100)}
  }
  if(recorder.state!=='inactive')recorder.stop();await done;
  if(j.cancel)return report('Stopped slideshow export.');
  if(failed||!parts.length)throw Error('The video encoder was unavailable. Open Play.html in the ZIP instead.');
  save(new Blob(parts,{type:type.split(';')[0]}),'FrameDeck-'+name()+(type.includes('mp4')?'.mp4':'.webm'));report('Silent slideshow download requested.')
 }catch(e){report(fail(e),true)}finally{
  if(recorder?.state==='recording')recorder.stop();
  stream?.getTracks().forEach(t=>t.stop());unlock()
 }
};
if(manual){
 $('intro').textContent='Open a video, then share its tab to capture screenshots in real time.';
 $('helpFirst').textContent='In Chrome or Edge, open YouTube with the button. Pause it, return here and select that tab. You can crop the preview. Start capture and press Play on YouTube. For automatic capture, use FrameDeck.exe from the Windows ZIP.';
 $('manualBox').hidden=false;$('startBtn').hidden=true;
 $('choice').closest('.settings').hidden=true;
 $('fileMode').textContent='Choose a local video for 24 automatic screenshots'
}
$('failsafe').hidden=true;screen('home');estimate();
