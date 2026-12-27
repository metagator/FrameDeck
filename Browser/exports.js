/* FrameDeck — local JPEG sheet and ZIP writers. No network access. */
(() => {
  "use strict";

  const pad = (n, digits = 2) => String(n).padStart(digits, "0");
  const limit = 240;
  const utf8 = new TextEncoder();
  function stamp(t) {
    const ms = Math.round(t * 1000);
    const hr = Math.floor(ms / 3600000);
    return (hr ? pad(hr) + ":" : "") + pad(Math.floor(ms / 60000) % 60) +
      ":" + pad(Math.floor(ms / 1000) % 60) + "." + pad(ms % 1000, 3);
  }
  function validate(frames) {
    if (!Array.isArray(frames) || !frames.length || frames.length > limit) {
      throw Error("Choose 1 to " + limit + " stills for this export.");
    }
    for (const f of frames) {
      if (!f || !Number.isFinite(f.t) || f.t < 0 || f.t > 1e9 ||
          !Number.isFinite(f.w) || f.w <= 0 || !Number.isFinite(f.h) || f.h <= 0 ||
          typeof f.src !== "string" || !f.src.startsWith("data:image/jpeg;base64,")) {
        throw Error("A still is missing or invalid. Try capturing again.");
      }
    }
  }
  function title(meta) {
    return String(meta.title || "").slice(0, 300)
      .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, " ")
      .replace(/\s+/g, " ").trim() || "Video stills";
  }
  function safeName(meta) {
    return title(meta).normalize("NFKD").replace(/[\u0300-\u036f]/g,"")
      .replace(/[^a-zA-Z0-9]+/g,"-").slice(0,55).replace(/^-+|-+$/g,"") || "FrameDeck";
  }
  function videoID(value) {
    try {
      const u = new URL(value);
      const host = u.hostname.replace(/^(?:www\.|m\.|music\.)/,"");
      const path = u.pathname.split("/");
      const id = host === "youtu.be" ? path[1] :
        host === "youtube.com" || host === "youtube-nocookie.com" ?
          (u.searchParams.get("v") || (["shorts", "embed", "live", "v"].includes(path[1]) && path[2])) : "";
      if (/^[\w-]{11}$/.test(id || "")) return id;
    } catch (_) { /* Files have no source ID. */ }
    return "";
  }
  function fitText(ctx, value, width) {
    if (ctx.measureText(value).width <= width) return value;
    let chars = Array.from(value);
    while (chars.length && ctx.measureText(chars.join("") + "…").width > width) chars.pop();
    return chars.join("") + "…";
  }
  function paintImage(ctx, img, x, y, w, h) {
    const factor = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const sw = Math.round(img.naturalWidth * factor), sh = Math.round(img.naturalHeight * factor);
    ctx.fillStyle = "#101918";
    ctx.fillRect(x, y, w, h);
    ctx.drawImage(img, x + Math.floor((w - sw) / 2), y + Math.floor((h - sh) / 2), sw, sh);
  }
  async function sheets(frames, meta = {}, progress) {
    validate(frames);
    const output = [], video = videoID(meta.url);
    const pages = Math.ceil(frames.length / 12);
    const ratio = frames[0].w / frames[0].h;
    const portrait = ratio < 0.95;
    const margin = 48, header = 152, gapX = 24, gapY = 23, caption = 60;
    const cols = Math.min(portrait ? 4 : 3, frames.length);
    const maxRows = Math.ceil(Math.min(frames.length,12) / cols);
    const maxW = Math.floor((2256 - margin * 2 - gapX * (cols - 1)) / cols);
    const maxH = Math.floor((2390 - header - margin - gapY * (maxRows - 1)) / maxRows) - caption;
    const tileW = Math.min(maxW, Math.max(385, Math.round(maxH * ratio)));
    const tileH = Math.min(maxH, Math.max(160, Math.round(tileW / ratio)));
    const gridW = tileW * cols + gapX * (cols - 1);
    const width = Math.max(1080, gridW + 2 * margin);
    const left = Math.floor((width - gridW) / 2);
    const labelFont = "bold 27px Arial, sans-serif";
    const ink = "#132321", green = "#087757";
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", {alpha:false});
    if (!ctx) throw Error("This browser cannot create an image sheet.");
    try {
      for (let p = 0; p < pages; ++p) {
        const start = 12 * p, count = Math.min(12, frames.length - start);
        const rows = Math.ceil(count / cols);
        canvas.width = width;
        canvas.height = header + rows * (tileH + caption) + (rows - 1) * gapY + margin;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0,0,width,canvas.height);
        ctx.fillStyle = green;
        ctx.fillRect(margin,35,10,28);
        ctx.font = "bold 26px Arial, sans-serif";
        ctx.textAlign = "right";
        const pageLabel = "Sheet " + (p+1) + " / " + pages;
        ctx.fillText(pageLabel,width-margin,59);
        const infoWidth = width - 2*margin - 65 - ctx.measureText(pageLabel).width;
        ctx.textAlign = "left";
        const info = (video ? "YouTube  /  " + video + "     •     " : "") +
          (meta.approx ? "Elapsed capture time" : "Video time") +
          "     •     #" + pad(start + 1,3) + "–" + pad(start + count,3);
        ctx.fillText(fitText(ctx, info, infoWidth),margin+25,59);
        ctx.fillStyle = ink;
        ctx.font = "bold 45px Arial, sans-serif";
        ctx.fillText(fitText(ctx,title(meta),width-2*margin),margin,119);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        for (let i = 0; i < count; ++i) {
          const frame = frames[start+i], img = new Image();
          img.src = frame.src;
          try { await img.decode(); }
          catch (_) { throw Error("Could not read still " + (start+i+1) + ". Try capturing again."); }
          const col = i % cols, row = Math.floor(i/cols);
          const x = left + col * (tileW + gapX), y = header + row * (tileH + caption + gapY);
          paintImage(ctx,img,x,y,tileW,tileH);
          img.removeAttribute("src");
          const top = y + tileH;
          ctx.fillStyle = "#eff4f2";
          ctx.fillRect(x,top,tileW,caption);
          ctx.fillStyle = green;
          ctx.fillRect(x,top,104,caption);
          ctx.fillStyle = "#fff";
          ctx.font = labelFont;
          ctx.fillText("#" + pad(start+i+1,3), x+19, top+40);
          ctx.fillStyle = ink;
          ctx.font = "bold 29px monospace";
          ctx.fillText(stamp(frame.t),x+123,top+40,tileW-134);
          if (progress) progress(start+i+1,frames.length);
        }
        const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",0.935));
        if (!blob || blob.type !== "image/jpeg") throw Error("Could not create a JPEG sheet.");
        output.push({name: safeName(meta) + "-sheet-" + pad(p+1) + "-of-" + pad(pages) + ".jpg",blob});
      }
      return output;
    } finally { canvas.width = canvas.height = 1; }
  }

  // ZIP store mode. JPEGs are already compressed. Build one part at a time.
  const crcTable = Uint32Array.from({length:256}, (_, i) => {
    let x = i;
    for (let bit=0; bit<8; bit++) x = (x & 1) ? (x >>> 1) ^ 0xedb88320 : (x >>> 1);
    return x >>> 0;
  });
  function checksum(bytes) {
    let crc = 0xffffffff;
    for(let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }
  function writer() {
    const now = new Date();
    const tm = (now.getHours()<<11) | (now.getMinutes()<<5) | (now.getSeconds()>>1);
    const date = ((Math.max(1980,Math.min(2107,now.getFullYear()))-1980)<<9) |
      ((now.getMonth()+1)<<5) | now.getDate();
    const parts = [], index = [];
    let offset = 0, indexLen = 0;
    async function add(name, input) {
      const body = input instanceof Blob ? input : new Blob([input]);
      const data = new Uint8Array(await body.arrayBuffer());
      const path = utf8.encode(name);
      const crc = checksum(data);
      const local = new Uint8Array(30+path.length), dir = new Uint8Array(46+path.length);
      if (offset + indexLen + data.length + local.length + dir.length >= 0xfffffff0 - 22) {
        throw Error("This export is too large. Choose a shorter range.");
      }
      const h = new DataView(local.buffer);
      h.setUint32(0,0x04034b50,true);
      h.setUint16(4,20,true);
      h.setUint16(6,0x0800,true);
      h.setUint16(10,tm,true);
      h.setUint16(12,date,true);
      h.setUint32(14,crc,true);
      h.setUint32(18,data.length,true);
      h.setUint32(22,data.length,true);
      h.setUint16(26,path.length,true);
      local.set(path,30);
      const d = new DataView(dir.buffer);
      d.setUint32(0,0x02014b50,true);
      d.setUint16(4,20,true);
      dir.set(local.subarray(4,30),6);
      d.setUint32(42,offset,true);
      dir.set(path,46);
      parts.push(local,body);
      index.push(dir);
      offset += local.length + data.length;
      indexLen += dir.length;
    }
    function finish() {
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0,0x06054b50,true);
      end.setUint16(8,index.length,true);
      end.setUint16(10,index.length,true);
      end.setUint32(12,indexLen,true);
      end.setUint32(16,offset,true);
      return new Blob([...parts,...index,end.buffer],{type:"application/zip"});
    }
    return {add,finish};
  }

  // This function is serialized as source in the exported offline player.
  function player(data) {
    "use strict";
    const byId = id => document.getElementById(id);
    const image = byId("still"), next = byId("next"), prev = byId("prev");
    const play = byId("play"), rate = byId("rate"), seek = byId("seek");
    const last = data.rows.length - 1;
    let n = 0, timer = null;
    byId("title").textContent = data.title;
    document.title = data.title + " · FrameDeck";
    byId("type").textContent = data.approx ? "Elapsed capture time" : "Video time";
    function stop() {
      clearTimeout(timer);
      timer = null;
      play.textContent = "Play";
    }
    function draw(index) {
      n = Math.max(0, Math.min(last,index));
      const frame = data.rows[n];
      byId("error").hidden = true;
      byId("count").textContent = "#" + String(n+1).padStart(3,"0") + " / " + data.rows.length;
      byId("time").textContent = frame.time;
      image.alt = "Still " + (n+1) + " at " + frame.time;
      image.src = frame.file;
      seek.value = n;
      seek.setAttribute("aria-valuetext",image.alt);
      prev.disabled = n === 0;
      next.disabled = n === last;
      if (n === last) stop();
    }
    function schedule() {
      clearTimeout(timer);
      play.textContent = "Pause";
      timer = setTimeout(() => {
        draw(n+1);
        if (n < last) schedule();
      }, 1000/Number(rate.value));
    }
    function toggle() {
      if (timer !== null) return stop();
      if (!last) return;
      if (n === last) draw(0);
      schedule();
    }
    function step(i) { stop(); draw(i); }
    image.onerror = () => { stop(); byId("error").hidden = false; };
    seek.max = last;
    play.disabled = seek.disabled = rate.disabled = !last;
    play.onclick = toggle;
    prev.onclick = () => step(n-1);
    next.onclick = () => step(n+1);
    seek.oninput = () => step(Number(seek.value));
    rate.onchange = () => { if (timer !== null) schedule(); };
    document.addEventListener("keydown", e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.target === rate) return;
      if (e.key === "ArrowLeft") step(n-1);
      else if (e.key === "ArrowRight") step(n+1);
      else if (e.key === "Home") step(0);
      else if (e.key === "End") step(last);
      else if (e.code === "Space" && e.target.tagName !== "BUTTON") toggle();
      else return;
      e.preventDefault();
    });
    draw(0);
  }
  function playerHTML(rows,meta) {
    const payload = JSON.stringify({title:title(meta),approx:!!meta.approx,
      rows:rows.map(({file,time})=>({file,time}))})
      .replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/&/g,"\\u0026")
      .replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'">
<title>FrameDeck</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.35 system-ui,sans-serif;color:#eaf6ef;background:#101a19}
main{max-width:1500px;margin:auto;padding:16px 4vw;display:flex;flex-direction:column;gap:14px;min-height:100vh;min-height:100dvh}
header,footer,.controls,.info{display:flex;align-items:center;gap:10px}header,footer{justify-content:space-between;flex-wrap:wrap}
h1{font-size:clamp(17px,2vw,22px);margin:0;overflow-wrap:anywhere;flex:1;min-width:170px}
#count,#time{color:#81f2c6;font:600 17px monospace}figure{margin:0;min-height:200px;flex:1;background:#070d0c;position:relative;border-radius:10px;overflow:hidden}
img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
#error{position:absolute;inset:10%;padding:14px;text-align:center;background:#101a19}
input{width:100%;margin:0;accent-color:#61e5b5;cursor:pointer}
select,button{padding:.65em 1em;font:inherit;background:#213531;color:#f6fffd;border:1px solid #51716a;border-radius:8px;cursor:pointer}
button:hover,select:hover{border-color:#61e5b5}:disabled{opacity:.45;cursor:default}#play{min-width:82px;color:#052d20;background:#61e5b5;font-weight:700}
#type{color:#b8d1ca;font-size:.89rem}.controls{flex-wrap:wrap}
@media(max-width:680px){main{gap:9px;padding:12px}button,select{padding:.5em .6em;font-size:14px}.controls{gap:6px}}
</style></head>
<body><main><header><h1 id="title"></h1><span id="count"></span></header>
<figure><img id="still" alt="Still frame"><p id="error" hidden>Extract the whole ZIP and keep the frames folder next to Play.html.</p></figure>
<input id="seek" aria-label="Choose a still" type="range" min="0" step="1" value="0">
<footer><div class="controls"><button id="prev">Previous</button><button id="play">Play</button><button id="next">Next</button>
<select id="rate" aria-label="Stills per second"><option value=".5">0.5 fps</option><option value="1" selected>1 fps</option><option value="2">2 fps</option><option value="4">4 fps</option><option value="8">8 fps</option></select></div>
<div class="info"><span id="type"></span><span id="time"></span></div></footer>
<noscript>Enable JavaScript to play the stills or open the frames folder.</noscript></main>
<script>(${player.toString()})(${payload});<\/script></body></html>`;
  }
  function jpeg(src) {
    const binary = atob(src.slice(src.indexOf(",")+1));
    const bytes = new Uint8Array(binary.length);
    for(let i=0;i<bytes.length;i++) bytes[i] = binary.charCodeAt(i);
    if (bytes[0] !== 255 || bytes[1] !== 216) throw Error("Invalid JPEG in the frame list.");
    return new Blob([bytes],{type:"image/jpeg"});
  }

  async function pack(frames, meta = {}, pages, progress) {
    validate(frames);
    if (!pages || !pages.length) pages = await sheets(frames,meta);
    const zip = writer(), rows = [];
    const total = frames.length + pages.length + 2;
    let done = 0;
    async function put(name,body) {
      await zip.add(name,body);
      if (progress) progress(++done,total);
    }
    // Only generated numbers and filenames go into the CSV.
    const csv = ["frame," + (meta.approx ? "elapsed_time,elapsed_seconds" : "video_time,video_seconds") +
      ",width,height,sheet,file"];
    for (let i = 0; i < frames.length; ++i) {
      const f = frames[i], time = stamp(f.t);
      const file = "frames/frame-" + pad(i+1,3) + "_" + time.replace(/:/g,"-") + ".jpg";
      rows.push({file,time});
      csv.push([i+1,time,f.t.toFixed(3),Math.round(f.w),Math.round(f.h),Math.floor(i/12)+1,file].join(","));
      await put(file,jpeg(f.src));
    }
    for (let i = 0; i < pages.length; ++i) {
      const p = pages[i];
      const name = safeName(meta) + "-sheet-" + pad(i+1) + "-of-" + pad(pages.length) + ".jpg";
      await put("sheets/" + name,p.blob);
    }
    await put("frame-index.csv",csv.join("\r\n") + "\r\n");
    await put("Play.html",playerHTML(rows,meta));
    return zip.finish();
  }

  window.FrameExport = Object.freeze({sheets,pack});
})();
