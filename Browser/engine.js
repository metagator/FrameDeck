/* Shared sampling engine. No network access, no media downloads. */
(()=>{
 const sleep=t=>new Promise(resolve=>setTimeout(resolve,t));
 const stop=()=>new DOMException("Stopped","AbortError");
 function check(abort){if(abort())throw stop()}
 function stamp(t){
   let ms=Math.max(0,Math.round(t*1000)),seconds=Math.floor(ms/1000);
   const p=n=>String(n).padStart(2,'0');
   return (seconds>=3600?p(Math.floor(seconds/3600))+':':'')+p(Math.floor(seconds/60)%60)+':'+p(seconds%60)+'.'+String(ms%1000).padStart(3,'0')
 }
 function parseTime(str){
  if(!str.trim())return null;
  const v=str.trim().split(':');
  if(v.length>3 || v.some((s,i)=>!(i===v.length-1?/^\d+(?:\.\d{1,3})?$/:/^\d+$/).test(s) || (i>0&&Number(s)>=60))) throw Error('Use seconds, m:ss or h:mm:ss. You can include milliseconds.');
  let n=v.reduce((a,s)=>a*60+Number(s),0);
  if(!Number.isFinite(n))throw Error('Check your time range.');
  return n;
 }
 function parseLink(str){
  const bad=()=>{throw Error('Paste a YouTube video link, like youtube.com/watch?v=… or youtu.be/…')};
  let url;
  try{url=new URL((/^https?:\/\//i.test(str.trim())?'':'https://')+str.trim())}catch{bad()}
  let h=url.hostname.toLowerCase(), p=url.pathname.split('/').filter(Boolean), id;
  if(['youtu.be','www.youtu.be'].includes(h))id=p[0];
  else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com','youtube-nocookie.com'].includes(h)){
   if(p[0]==='watch')id=url.searchParams.get('v');
   if(['shorts','live','embed','v'].includes(p[0]))id=p[1];
  }
  if(!id||!/^[-_a-zA-Z0-9]{11}$/.test(id))bad();
  let param=url.searchParams.get('t')||url.searchParams.get('start')||new URLSearchParams(url.hash.slice(1)).get('t')||'0';
  let a=param.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s?)?$/i);
  let start=a?(+a[1]||0)*3600+(+a[2]||0)*60+(+a[3]||0):0;
  if(!Number.isFinite(start))start=0;
  return {id,start,url:'https://www.youtube.com/watch?v='+id}
 }
 function plan(duration,opt){
  const end=Math.min(opt.end??duration,duration),start=opt.start,span=end-start;
  if(!Number.isFinite(duration)) throw Error('Automatic sampling needs a finished, seekable video. For live footage choose tab capture.');
  if(!(span>0)||start<0)throw Error('Choose a start inside the video and an end after it. Video length is '+stamp(duration)+'.');
  let step=opt.step;
  let n=step?Math.ceil(span/step-1e-8):Math.min(opt.count,Math.max(1,Math.floor(span*25)));
  if(n>240)throw Error('That interval needs '+n+' frames. Increase the interval, shorten the range or use evenly spaced frames. Limit 240.');
  n=Math.max(n,1);
  return Array.from({length:n},(_,i)=>start+(step?step*i:(i+.5)*span/n));
 }
 function screenshot(v,t,canvas,clip=null) {
   let w=v.videoWidth,h=v.videoHeight;
   if(!w||!h)throw Error('No picture is ready. Play the video and try again.');
   let [x,y,dw,dh]=clip?[clip.x*w,clip.y*h,clip.w*w,clip.h*h]:[0,0,w,h];
   let scale=Math.min(1,1536/Math.max(dw,dh));
   w=Math.max(1,Math.round(dw*scale));h=Math.max(1,Math.round(dh*scale));
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
   let ctx=canvas.getContext('2d',{alpha:false});
   ctx.imageSmoothingQuality='high';
   ctx.drawImage(v,x,y,dw,dh,0,0,w,h);
   try{
    const src=canvas.toDataURL('image/jpeg',.9);
    if(!src.startsWith('data:image/jpeg'))throw Error('Could not encode that frame. Try a shorter range.');
    return {src,w,h,t};
   } catch(e){
    if(e.name==='SecurityError')throw Error('This player does not allow direct frame access. Try tab capture for an unrestricted video or open your own video file.');
    throw e;
   }
 }
 async function sample(v,opt,emit,abort,guard=async()=>false){
  check(abort);
  const times=plan(v.duration,opt),c=document.createElement('canvas');
  emit({type:'plan',count:times.length,duration:v.duration});
  async function refresh(){
   check(abort);
   const changed=await guard();
   check(abort);
   if(changed&&changed!==true)v=changed;
   return !!changed
  }
  try{
   for(let i=0;i<times.length;i++){
    const t=times[i];let acquired=false;
    for(let attempt=0;attempt<4&&!acquired;attempt++){
     await refresh();
     if(v.mediaKeys)throw Error('Protected video cannot be captured. Choose a video you can use.');
     v.pause();
     v.currentTime=t;
     const start=performance.now();
     let announced=false;
     while(true){
      if(await refresh())break;
      if(v.error)throw Error('The video stopped loading. Check playback and try again.');
      const elapsed=performance.now()-start;
      if(elapsed>14000)throw Error('YouTube or the video player could not load '+stamp(t)+'. Check playback and retry a shorter range.');
      if(!announced&&elapsed>=2500){emit({type:'status',text:'Waiting for frame '+(i+1)+' at '+stamp(t)+'…'});announced=true}
      if(!v.paused)v.pause();
      if(!v.seeking&&v.readyState>=2&&v.videoWidth){
       if(Math.abs(v.currentTime-t)>.065){
        if(elapsed>250)break;
       }else{
        // A completed seek can precede the decoded picture on Chromium. Allow it to settle and recheck the source.
        await sleep(85);
        if(await refresh())break;
        if(!v.paused)v.pause();
        if(v.seeking||v.readyState<2||!v.videoWidth)continue;
        if(Math.abs(v.currentTime-t)>.065)break;
        if(v.mediaKeys)throw Error('Protected video cannot be captured. Choose a video you can use.');
        check(abort);
        emit({type:'frame',frame:screenshot(v,v.currentTime,c)});
        acquired=true;break
       }
      }
      await sleep(35)
     }
    }
    if(!acquired)throw Error('Playback moved away from '+stamp(t)+'. Pause the player and try the capture again.');
   }
  }finally{c.width=c.height=1}
 }
 window.FrameEngine={sleep,check,stamp,parseTime,parseLink,plan,screenshot,sample};
})();
