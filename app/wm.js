/* Orla Properties logo on every photo that leaves the website or the app.
   On screen the photos stay clean. When someone saves one (right-click, long-press, drag, or the Download buttons),
   they get a copy with the Orla logo in the middle and in the corner. */
(function(){
  var LOGO="/img/orla-logo-wm.webp",logo=null;
  function loadLogo(){if(logo)return logo;logo=new Promise(function(ok,no){var i=new Image();i.onload=function(){ok(i)};i.onerror=no;i.src=LOGO});return logo}
  function bitmap(blob){if(window.createImageBitmap)return createImageBitmap(blob);return new Promise(function(ok,no){var i=new Image(),u=URL.createObjectURL(blob);i.onload=function(){ok(i)};i.onerror=no;i.src=u})}
  // blob -> JPEG blob with the logo
  function stamp(blob){return Promise.all([bitmap(blob),loadLogo()]).then(function(r){var im=r[0],lg=r[1],w=im.width,h=im.height,c=document.createElement("canvas");c.width=w;c.height=h;
    var x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,w,h);x.drawImage(im,0,0,w,h);
    var s=Math.min(w,h),lw=s*0.34,lh=lw*lg.height/lg.width;
    x.save();x.globalAlpha=0.5;x.shadowColor="rgba(0,0,0,.45)";x.shadowBlur=s*0.012;x.drawImage(lg,(w-lw)/2,(h-lh)/2,lw,lh);x.restore();
    var cw=s*0.11,ch=cw*lg.height/lg.width,m=s*0.03;x.save();x.globalAlpha=0.92;x.shadowColor="rgba(0,0,0,.55)";x.shadowBlur=s*0.01;x.drawImage(lg,w-cw-m,h-ch-m,cw,ch);x.restore();
    return new Promise(function(ok){c.toBlob(function(b){ok(b||blob)},"image/jpeg",0.9)})})}
  function note(t){var n=document.getElementById("wmnote");if(!n){n=document.createElement("div");n.id="wmnote";n.style.cssText="position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:9999;background:#173B3F;color:#fff;padding:10px 16px;font:600 14px/1.3 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:90vw;text-align:center";document.body.appendChild(n)}n.textContent=t;n.hidden=false;clearTimeout(n._t);n._t=setTimeout(function(){n.hidden=true},2600)}
  // url -> saved to the phone (share sheet) or downloaded, always with the logo
  function save(url,name){name=(name||"Orla-Properties-Peninsula")+".jpg";note("Saving the photo…");
    return fetch(url,{credentials:"same-origin"}).then(function(r){if(!r.ok)throw new Error();return r.blob()}).then(stamp).then(function(b){var f=new File([b],name,{type:"image/jpeg"});
      if(navigator.canShare&&navigator.canShare({files:[f]}))return navigator.share({files:[f]}).catch(function(){});
      var a=document.createElement("a");a.href=URL.createObjectURL(f);a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);note("Photo saved")}).catch(function(){note("The photo couldn't be saved")})}
  window.orlaStamp=stamp;window.orlaSavePhoto=save;
  /* Videos: played once into a canvas with the logo on top and recorded again (takes as long as the video). */
  function vmime(){var L=["video/mp4;codecs=avc1.42E01E,mp4a.40.2","video/mp4;codecs=avc1,mp4a.40.2","video/mp4","video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"];for(var i=0;i<L.length;i++){try{if(window.MediaRecorder&&MediaRecorder.isTypeSupported(L[i]))return L[i]}catch(e){}}return ""}
  // Blob videos load through the website's own address (/vblob/...), so the browser lets the logo be drawn on them.
  function same(u){u=String(u||"").split("#")[0];var m=u.match(/^https:\/\/([a-z0-9]+)\.public\.blob\.vercel-storage\.com\/(videos\/[A-Za-z0-9._-]+)/);if(m)return "/vblob/"+m[1]+"/"+m[2];if(/^\/api\/media\?id=/.test(u)&&!/[?&]same=1/.test(u))return u+"&same=1";return u}
  function stampVideo(url,onp){return loadLogo().then(function(lg){return new Promise(function(ok,no){
    var mime=vmime();if(!mime)return no(new Error("This browser can't prepare the video. Try Chrome or Safari."));
    var v=document.createElement("video");v.crossOrigin="anonymous";v.playsInline=true;v.preload="auto";v.src=same(url);
    v.onerror=function(){no(new Error("The video couldn't be loaded."))};
    v.onloadedmetadata=function(){var w=v.videoWidth||720,h=v.videoHeight||1280,sc=Math.min(1,1280/Math.max(w,h));w=Math.round(w*sc/2)*2;h=Math.round(h*sc/2)*2;
      var c=document.createElement("canvas");c.width=w;c.height=h;var x=c.getContext("2d"),s=Math.min(w,h),lw=s*0.3,lh=lw*lg.height/lg.width,cw=s*0.12,ch=cw*lg.height/lg.width,m=s*0.03;
      var st=c.captureStream(30),ac=null;try{var AC=window.AudioContext||window.webkitAudioContext;ac=new AC();var src=ac.createMediaElementSource(v),dst=ac.createMediaStreamDestination();src.connect(dst);dst.stream.getAudioTracks().forEach(function(t){st.addTrack(t)})}catch(e){v.muted=true}
      var rec=new MediaRecorder(st,{mimeType:mime,videoBitsPerSecond:4e6}),chunks=[];rec.ondataavailable=function(e){if(e.data&&e.data.size)chunks.push(e.data)};
      rec.onstop=function(){try{if(ac)ac.close()}catch(e){}ok(new Blob(chunks,{type:mime.split(";")[0]}))};
      var draw=function(){x.drawImage(v,0,0,w,h);x.save();x.globalAlpha=0.45;x.shadowColor="rgba(0,0,0,.45)";x.shadowBlur=s*0.012;x.drawImage(lg,(w-lw)/2,(h-lh)/2,lw,lh);x.restore();
        x.save();x.globalAlpha=0.92;x.shadowColor="rgba(0,0,0,.55)";x.shadowBlur=s*0.01;x.drawImage(lg,w-cw-m,h-ch-m,cw,ch);x.restore();
        if(onp&&v.duration)onp(Math.min(99,Math.round(v.currentTime/v.duration*100)));if(!v.ended&&!v.paused)requestAnimationFrame(draw)};
      v.onended=function(){draw();setTimeout(function(){rec.stop()},150)};
      rec.start(500);v.play().then(function(){draw()}).catch(function(e){try{rec.stop()}catch(x){}no(e)})}})})}
  var vBusy=false;
  function saveVideo(url,name){if(vBusy){note("A video is already being prepared…");return Promise.resolve()}vBusy=true;note("Preparing the video with the Orla logo… keep this page open");
    return stampVideo(url,function(p){note("Preparing the video with the Orla logo… "+p+"%")}).then(function(b){var ext=/mp4/.test(b.type)?"mp4":"webm",f=new File([b],(name||"Orla-Properties-Peninsula")+"."+ext,{type:b.type});
      if(navigator.canShare&&navigator.canShare({files:[f]}))return navigator.share({files:[f]}).catch(function(){});
      var a=document.createElement("a");a.href=URL.createObjectURL(f);a.download=f.name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},3000);note("Video saved")})
      .catch(function(e){note(e&&e.message||"The video couldn't be saved")}).then(function(){vBusy=false})}
  window.orlaStampVideo=stampVideo;window.orlaSaveVideo=saveVideo;window.orlaLogo=loadLogo;
  // Video players: no download button and no "Save video" menu; right-click or long-press gives the copy with the logo.
  function lock(v){if(v.dataset.wm)return;v.dataset.wm="1";v.setAttribute("controlsList","nodownload noremoteplayback");v.setAttribute("disablePictureInPicture","")}
  new MutationObserver(function(){document.querySelectorAll("video:not([data-wm])").forEach(lock)}).observe(document.documentElement,{childList:true,subtree:true});
  document.addEventListener("contextmenu",function(e){var v=e.target&&e.target.closest&&e.target.closest("video");if(!v||!v.currentSrc||/^blob:/.test(v.currentSrc))return;e.preventDefault();saveVideo(v.currentSrc.split("#")[0])},true);

  // Which images count as property photos (not icons, faces or the logo)
  function isPhoto(img){var s=img.currentSrc||img.src||"";if(!s||/^data:|^blob:/.test(s))return false;if(!/\/img\/|\/api\/media/.test(s))return false;return !/agent-|icon|logo|favicon|apple-touch|avatar/.test(s)&&(img.naturalWidth||0)>=200}
  function best(img){var s=img.currentSrc||img.src;return s.replace(/-s\.webp(\?|$)/,".webp$1")}
  var st=document.createElement("style");st.textContent="img{-webkit-touch-callout:none;-webkit-user-drag:none}";document.head.appendChild(st);
  document.addEventListener("contextmenu",function(e){var i=e.target&&e.target.closest&&e.target.closest("img");if(!i||!isPhoto(i))return;e.preventDefault();clearTimeout(t);t=null;save(best(i))},true);
  document.addEventListener("dragstart",function(e){var i=e.target&&e.target.tagName==="IMG"?e.target:null;if(i&&isPhoto(i))e.preventDefault()},true);
  // iPhone: long-press on a photo
  var t=null,sx=0,sy=0;
  document.addEventListener("touchstart",function(e){var i=e.target&&e.target.closest&&e.target.closest("img");if(!i||!isPhoto(i)||e.touches.length>1)return;sx=e.touches[0].clientX;sy=e.touches[0].clientY;clearTimeout(t);t=setTimeout(function(){t=null;save(best(i))},650)},{passive:true});
  document.addEventListener("touchmove",function(e){if(!t)return;var p=e.touches[0];if(Math.abs(p.clientX-sx)>10||Math.abs(p.clientY-sy)>10){clearTimeout(t);t=null}},{passive:true});
  document.addEventListener("touchend",function(){clearTimeout(t);t=null},{passive:true});
  document.addEventListener("touchcancel",function(){clearTimeout(t);t=null},{passive:true});
})();
