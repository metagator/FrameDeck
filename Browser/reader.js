/* Shared reader. The extension connects through a private port. The desktop host calls FrameReader directly. */
(()=>{
 'use strict';
 if(globalThis.frameDeckReady && typeof window.FrameReader==='function')return;
 const {sleep,sample,check,stamp,parseLink}=window.FrameEngine;
 const container=v=>v?.closest('#movie_player,.html5-video-player,ytd-player');
 function player(){
  // A watch page may keep a hidden preview, an old player, or other Shorts mounted.
  let best=null,max=-Infinity;
  for(const v of document.querySelectorAll('video')){
   const box=v.getBoundingClientRect(),style=getComputedStyle(v);
   const displayed=box.width>0 && box.height>0 && style.visibility!=='hidden' && style.display!=='none' && style.opacity!=='0';
   const shownWidth=Math.max(0,Math.min(innerWidth,box.right)-Math.max(0,box.left));
   const shownHeight=Math.max(0,Math.min(innerHeight,box.bottom)-Math.max(0,box.top));
   const visible=displayed&&shownWidth*shownHeight>0;
   const main=!!container(v)||v.classList.contains('html5-main-video');
   const active=v.closest('ytd-reel-video-renderer[is-active],ytd-reel-video-renderer[active],ytd-shorts [aria-current="true"]');
   if(!main&&!active)continue;
   let score=(visible?100:displayed?45:0)+(active?50:0)+(main?25:0)+(v.readyState>=2?4:0)+(v.paused?0:2)
    + Math.min(35,35*shownWidth*shownHeight/Math.max(1,innerWidth*innerHeight));
   if(score>max){best=v;max=score}
  }
  return best
 }
 function ad(v){
  const selector='.ad-showing,.ad-interrupting';
  return !!(v?.closest(selector)||(!v&&[...document.querySelectorAll('#movie_player,.html5-video-player')].some(x=>x.matches(selector)&&x.getClientRects().length)))
 }
 function notice(stop){
  const host=document.createElement('div'),root=host.attachShadow({mode:'closed'});
  const box=document.createElement('div'),label=document.createElement('span'),button=document.createElement('button');
  box.style.cssText='position:fixed;bottom:20px;right:20px;display:flex;align-items:center;gap:18px;background:#102d28;color:white;box-shadow:0 4px 28px #0003;border-radius:13px;padding:13px 16px;z-index:2147483647;font:15px/1.45 Arial,sans-serif;max-width:min(400px,80vw);text-align:left';
  button.style.cssText='padding:8px 12px;border:none;border-radius:7px;background:#b8f5d5;color:#102d28;font:600 14px Arial;cursor:pointer';
  button.textContent='Stop';button.onclick=()=>{stop();button.disabled=true};
  box.append(label,button);root.append(box);document.documentElement.append(host);
  return {show:text=>label.textContent='FrameDeck  ·  '+text,remove:()=>host.remove()}
 }
 window.FrameReader=async function FrameReader(msg,send,cancelled=()=>false,overlay=false){
  let stopped=false,display=null,v=null,source='',duration=0,total=0,current=0,last='';
  const abort=()=>stopped||cancelled();
  const status=text=>{
   if(text===last)return;
   last=text;display?.show(text);send({type:'status',text})
  };
  function here(){
   check(abort);
   let id;
   try{id=parseLink(location.href).id}catch{}
   if(!id||id!==msg.id)throw Error('The YouTube page changed. Open the requested video and try again.');
  }
  async function ready(){
   const began=performance.now();
   let since=0,previous=null,src='',adSince=0,adTime=0;
   for(;;){
    here();
    const now=performance.now(),next=player();
    if(ad(next)){
     if(!adSince)adSince=now;
     since=0;
     let sec=Math.floor((now-adSince)/1000);
     status('Waiting for the ad to finish. Press Play if paused. ('+Math.floor(sec/5)*5+' s)');
     if(now-adSince+adTime>150000)throw Error('An ad is still on screen. Wait for the video to start and retry.');
     await sleep(300);continue;
    }
    if(adSince){adTime+=now-adSince;adSince=0}
    const waited=now-began-adTime;
    if(waited>34000)throw Error('No playable picture after 34 seconds. Click Play and check for a sign-in, consent or video error before retrying.');
    const fail=(container(next)||document).querySelector('.ytp-error-content-wrap,.ytp-error-content');
    if(fail&&fail.getClientRects().length&&waited>3000){
     const detail=fail.textContent?.trim().replace(/\s+/g,' ').slice(0,135);
     throw Error(detail?'YouTube reported a playback error. '+detail:'YouTube reported a playback error. Check the player and try again.')
    }
    if(next&&next.readyState>=2&&next.videoWidth>0&&next.duration>0&&!next.error){
     if(!since||previous!==next||src!==next.currentSrc){since=now;previous=next;src=next.currentSrc}
     if(now-since>=850){
      if(!Number.isFinite(next.duration)||container(next)?.matches('.ytp-live:not(.ytp-live-ended)'))throw Error('This is a live stream. Choose a completed video.');
      if(next.mediaKeys)throw Error('Protected video cannot be captured. Choose a video you can use.');
      if(duration&&Math.abs(next.duration-duration)>Math.max(2,duration*.01))throw Error('The player switched to a different video. Please restart capture.');
      v=next;source=src;duration=next.duration;
      return next
     }
     status('Checking the video…');
    }else{
     since=0;
     if(waited<2500)status('Waiting for a video picture…');
     else status('Click Play if paused. Check YouTube for a playback message. ('+Math.ceil(waited/5)*5+' s)');
    }
    await sleep(175)
   }
  }
  // A source swap or an ad can invalidate an in-flight seek. Reacquire the player and retry that sample.
  async function guard(){
   here();
   const cur=player();
   if(cur===v&&!ad(cur)&&cur.currentSrc===source&&cur.isConnected)return false;
   status('The player changed. Waiting for the video to resume…');
   const next=await ready();
   status('Resuming capture…');
   return next
  }
  try{
   if(overlay)display=notice(()=>{stopped=true});
   status('Looking for the YouTube player…');
   await ready();
   const title=document.querySelector('ytd-watch-metadata h1')?.textContent?.trim()||document.title.replace(/ - YouTube$/,'').trim();
   send({type:'title',title:title?.slice(0,300)||'YouTube '+msg.id});
   status('Capturing frames. Keep the video open.');
   await sample(v,msg.opt,m=>{
    if(m.type==='status'){status(m.text);return}
    if(m.type==='plan')total=m.count;
    if(m.type==='frame'){
     last='';
     display?.show((++current)+' / '+total+'   ·   '+stamp(m.frame.t));
    }
    send(m)
   },abort,guard);
   check(abort);send({type:'done'})
  }catch(e){
   send({type:e.name==='AbortError'?'cancel':'error',text:e.message||String(e)})
  }finally{display?.remove()}
 };
 globalThis.frameDeckReady=true;
 const runtime=globalThis.chrome?.runtime;
 if(window.__fdDesktop||globalThis.chrome?.webview||!runtime?.id||!runtime.onConnect)return;
 runtime.onConnect.addListener(port=>{
  if(port.name!=='frame-deck-v1'||(port.sender?.id&&port.sender.id!==runtime.id))return;
  let closed=false,cancel=false,active=false;
  const send=m=>{if(!closed)try{port.postMessage(m)}catch{closed=true}};
  port.onDisconnect.addListener(()=>{closed=true});
  port.onMessage.addListener(async msg=>{
   if(msg.type==='stop'){cancel=true;return}
   if(msg.type!=='start'||active)return;
   active=true;
   try{await window.FrameReader(msg,send,()=>closed||cancel,true)}
   finally{active=false}
  });
  send({type:'ready'})
 })
})();
