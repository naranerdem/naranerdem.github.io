/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT */
/* Short local microphone recording and playback, adapted from Sol. */
(() => {
  "use strict";
  const model=window.WaveformModel, $=id=>document.getElementById(id);
  const strings={
    play:"▶ Сонсох", stop:"■ Зогсоох", record:"● Бичих", recordStop:"■ Зогсоох", sec:"сек", ms:"мсек",
    auto:"Автомат",
    requesting:"Микрофонд хандах зөвшөөрөл хүсэж байна…", recording:"Бичиж байна",
    recorded:"Бичлэг бэлэн.", short:"Бичлэг хэт богино байна. Дахин оролдоно уу.",
    hidden:"Хуудас далд орсон тул бичлэг зогслоо.", denied:"Микрофонд хандах зөвшөөрөл олдсонгүй.",
    micUnavailable:"Энэ хөтөч микрофоны бичлэгийг дэмжихгүй эсвэл HTTPS шаардлагатай.",
    micFailed:"Бичлэг эхэлсэнгүй. Микрофоноо шалгаад дахин оролдоно уу.",
    playFailed:"Авиа тоглуулах боломжгүй. Дахин оролдоно уу.",
    cancelled:"Бичлэг эхлэхээс өмнө цуцаллаа.",
    preparing:"Микрофон бэлдэж байна…", waiting:"Микрофоноос дуу хүлээж байна…",
    timeout:"Микрофон хариу өгөхгүй байна. Тохиргооноос өөр микрофон сонгоод дахин оролдоно уу.",
    stalled:"Бичлэг тасалдлаа. Хүлээн авсан хэсгийг хадгаллаа.",
    selectMic:"Тохиргооноос ашиглах микрофоноо сонгоно уу.",
    autoMic:"Автомат (суурилуулсан микрофоныг давуу сонгоно)", unknownMic:"Микрофон"
  };
  const state={duration:3, verticalScale:"auto", volume:65, view:null, cursor:0,
    statusKey:"", statusDetail:"", micPending:false, recording:null};
  let recorded=null, pendingMicTicket=0, pendingMicSession=null, drawRequested=false;
  let micInfo=null;
  // Local diagnostics only: no device identifiers are displayed or stored.
  function describeInput(track,rate){
    let s={};
    try{s=track?.getSettings?.()||{};}catch(_){}
    return {label:track?.label||"Нэр тодорхойгүй",rate,trackRate:Number(s.sampleRate)||null,
      channels:Number(s.channelCount)||null,actualChannels:null,
      echo:s.echoCancellation,noise:s.noiseSuppression,agc:s.autoGainControl,peak:null,outcome:""};
  }
  function renderMicInfo(){
    const el=$("microphoneInfo");
    if(!micInfo){el.textContent="";el.hidden=true;return;}
    const i=micInfo,flag=v=>v===undefined?"?":v?"асаалттай":"унтраалттай";
    const bits=[i.label,i.rate+" Гц (PCM)"];
    if(i.method)bits.push("Бичлэгийн арга: "+i.method);
    if(i.trackRate)bits.push("Оролт "+i.trackRate+" Гц");
    if(i.channels)bits.push(i.channels+" суваг");
    if(i.actualChannels&&i.actualChannels!==i.channels)bits.push("PCM оролт "+i.actualChannels+" суваг");
    bits.push("Цуурай дарах: "+flag(i.echo),"Шуугиан дарах: "+flag(i.noise),"Автомат өсгөлт: "+flag(i.agc));
    if(i.peak!==null)bits.push("Оргил "+(i.peak>0?fixed(20*Math.log10(i.peak),1)+" dBFS":"−∞ dBFS"));
    if(i.outcome)bits.push(i.outcome);
    el.textContent=bits.join(" · ");el.hidden=false;
  }
  const playback={audio:null,url:null,pending:false,ticket:0,timer:null};
  const viewHistory=[];
  const pointers=new Map();
  let gesture=null, selection=null;
  let displayedAmplitude={min:-1,max:1};
  const equalAmplitude=(a,b)=>a===b||(!a&&!b)||Boolean(a&&b&&a.min===b.min&&a.max===b.max);
  const equalView=(a,b)=>a.first===b.first&&a.last===b.last&&equalAmplitude(a.amplitude,b.amplitude);
  const fullView=()=>({first:0,last:recorded.samples.length,amplitude:null});
  const withAmplitude=(view,reference)=>({...view,amplitude:reference.amplitude||null});
  const currentView=()=>state.view||fullView();
  const canZoom=()=>Boolean(recorded&&!state.recording&&!state.micPending);
  function setView(view){
    state.view=equalView(view,fullView())?null:view;
  }
  function clearGesture(){
    const canvas=$("waveCanvas"),ids=[...pointers.keys()];
    gesture=null;selection=null;pointers.clear();
    for(const id of ids){try{if(canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);}catch(_){}}
  }
  function clearView(){
    clearGesture();state.view=null;viewHistory.length=0;
  }
  function rememberView(before){
    if(!recorded||equalView(before,currentView()))return;
    if(!state.view){viewHistory.length=0;return;}
    viewHistory.push(before);
    if(viewHistory.length>32)viewHistory.splice(1,1);
  }
  const t=key=>strings[key], fixed=(value,digits=2)=>Number(value.toFixed(digits)).toString();
  const seconds=value=>fixed(value)+" сек";
  function getSource(){
    if(state.recording){const mic=state.recording;
      return {samples:mic.buffer.subarray(0,mic.written),sampleRate:mic.sampleRate,duration:mic.seconds,available:mic.written/mic.sampleRate};}
    return recorded || {samples:new Float32Array(0),sampleRate:48000,duration:state.duration,available:0};
  }
  function renderControls(){
    const busy=state.micPending||Boolean(state.recording);
    $("recordButton").textContent=busy?t("recordStop"):t("record")+" ("+state.duration+" сек)";
    $("recordButton").setAttribute("aria-pressed",String(busy));
    $("playButton").disabled=busy||!recorded;
    $("playButton").textContent=t(playback.audio||playback.pending?"stop":"play");
    $("playButton").setAttribute("aria-pressed",String(Boolean(playback.audio||playback.pending)));
    $("durationSlider").disabled=busy;
    $("microphoneSelect").disabled=busy;
    $("durationSlider").value=String(state.duration);
    $("durationReadout").textContent=state.duration+" сек";
    $("volumeReadout").textContent=state.volume+"%";
    $("zoomButton").disabled=busy||!recorded||!state.view;
    $("zoomBackButton").disabled=busy||!state.view||viewHistory.length===0;
    $("zoomBackButton").hidden=!state.view||viewHistory.length<2;
    renderProgress();
  }
  function renderProgress(){
    const status=state.recording?(state.recording.started?
      t("recording")+" · "+fixed(state.recording.written/state.recording.sampleRate,1)+" / "+seconds(state.recording.seconds):
      state.recording.warming?t("preparing"):t("waiting")):state.micPending?t(state.statusKey||"requesting"):
      (state.statusKey?t(state.statusKey)+((state.statusKey==="recorded"||state.statusKey==="stalled")&&recorded?" ("+seconds(recorded.duration)+")":"")+
      (state.statusDetail?" ["+state.statusDetail+"]":""):"");
    if($("status").textContent!==status)$("status").textContent=status;
  }
  // Device labels may be hidden until permission is granted. Never request
  // microphone access just to populate the list.
  let audioInputs=[], chosenInput="", inputRefresh=0;
  const isMac=/Mac/i.test(navigator.platform||"") && !(navigator.maxTouchPoints>1);
  const ua=navigator.userAgent||"";
  const desktopSafari=isMac&&/Version\/[\d.]+.*Safari\//.test(ua)&&!/Chrome|Chromium|CriOS|Edg\/|OPR\//.test(ua);
  // Safari has exhibited intermittent corruption of AudioWorklet microphone
  // samples (WebKit #244203). Keep the compatibility path narrowly scoped.
  const captureOverride=/(?:^|[?&])capture=(worklet|script)(?:&|$)/.exec(window.location?.search||"")?.[1];
  function captureMethod(context){
    const worklet=Boolean(context.audioWorklet?.addModule&&window.AudioWorkletNode);
    const script=typeof context.createScriptProcessor==="function";
    if(captureOverride==="worklet")return worklet?"worklet":null;
    if(captureOverride==="script")return script?"script":null;
    if(desktopSafari&&script)return "script";
    return worklet?"worklet":null;
  }
  const builtIn=d=>/macbook|imac|mac studio|mac mini|built[ -]?in|internal|integrated|суурилуулсан/i.test(d.label||"") &&
    !/iphone|continuity/i.test(d.label||"");
  const phone=d=>/iphone|continuity/i.test(d.label||"");
  function automaticInput() {
    const internal=audioInputs.find(d=>d.deviceId!=="default"&&d.deviceId!=="communications"&&builtIn(d)) ||
      audioInputs.find(builtIn);
    if(internal) return internal.deviceId;
    // A known phone default on a Mac should not wake the phone without an
    // explicit selection. On phones themselves their own mic is legitimate.
    if(isMac && audioInputs.length && phone(audioInputs[0])) {
      const alternative=audioInputs.find(d=>d.deviceId!=="default"&&d.deviceId!=="communications"&&d.label&&!phone(d));
      return alternative?.deviceId || null;
    }
    return "";
  }
  function updateInputList() {
    const select=$("microphoneSelect");
    select.replaceChildren();
    const auto=document.createElement("option");
    auto.value="";auto.textContent=t("autoMic");select.appendChild(auto);
    let n=0;
    for(const d of audioInputs) {
      if(!d.deviceId||d.deviceId==="default"||d.deviceId==="communications")continue;
      const option=document.createElement("option");
      option.value=d.deviceId;option.textContent=d.label||t("unknownMic")+" "+(++n);
      select.appendChild(option);
    }
    if(chosenInput&&!audioInputs.some(d=>d.deviceId===chosenInput)) chosenInput="";
    select.value=chosenInput;
  }
  async function refreshInputs() {
    if(!navigator.mediaDevices?.enumerateDevices)return;
    const ticket=++inputRefresh;
    try {
      const list=await navigator.mediaDevices.enumerateDevices();
      if(ticket!==inputRefresh)return;
      audioInputs=list.filter(d=>d.kind==="audioinput");
      updateInputList();
    }catch(_){/* Permission may limit the available list. */}
  }
  $("microphoneSelect").addEventListener("change",event=>{chosenInput=event.target.value;});
  $("settings").addEventListener("toggle",()=>{if($("settings").open)refreshInputs();});
  navigator.mediaDevices?.addEventListener?.("devicechange",refreshInputs);
  refreshInputs();
  const LEFT=52, RIGHT=14;
  function plotGeometry(canvas){
    const rect=canvas.getBoundingClientRect();
    const width=Math.max(100,rect.width),height=Math.max(100,rect.height);
    return {rect,width,height,left:LEFT,right:width-RIGHT,top:13,bottom:height-28};
  }
  function drawWave(){
    const canvas=$("waveCanvas"),g=plotGeometry(canvas);
    const {width,height,left,right,top,bottom}=g,dpr=Math.min(2,window.devicePixelRatio||1);
    const w=Math.round(width*dpr),h=Math.round(height*dpr);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const ctx=canvas.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
    const source=getSource(),rate=source.sampleRate,span=right-left,mid=(top+bottom)/2;
    const full={first:0,last:Math.round(source.duration*rate)};
    const view=!state.recording&&recorded&&state.view?state.view:full;
    const start=view.first/rate,end=view.last/rate,length=view.last-view.first,duration=length/rate;
    const last=Math.min(view.last,source.samples.length),available=Math.max(0,last-view.first);
    const detail=available>0&&length<=span*1.5;
    let envelope=null,bins=0,peak=0;
    if(available>0){
      if(detail){
        for(let i=view.first;i<last;i++)peak=Math.max(peak,Math.abs(source.samples[i]));
      }else{
        bins=Math.min(4096,Math.max(1,Math.floor(span*available/length)));
        envelope=model.envelopeFrames(source.samples,view.first,last,bins);
        for(let i=0;i<bins;i++)peak=Math.max(peak,Math.abs(envelope.minima[i]),Math.abs(envelope.maxima[i]));
      }
    }
    const scale=state.verticalScale==="auto"&&!source.samples.length?1:model.waveformScale(Math.min(1,peak),state.verticalScale);
    const amplitude=view.amplitude||{min:-1/scale,max:1/scale};
    displayedAmplitude=amplitude;
    const amplitudeSpan=amplitude.max-amplitude.min,plotHeight=bottom-top;
    const scaleText=view.amplitude?"Сонгосон муж":state.verticalScale==="auto"?"Автомат (×"+fixed(scale,1)+")":"×"+fixed(scale,1);
    if($("verticalScaleReadout").textContent!==scaleText)$("verticalScaleReadout").textContent=scaleText;
    const y=v=>top+(amplitude.max-v)/amplitudeSpan*plotHeight;
    ctx.lineWidth=1;ctx.strokeStyle="#35414c";
    for(let i=0;i<=4;i++){const gy=top+plotHeight*i/4;ctx.beginPath();ctx.moveTo(left,gy);ctx.lineTo(right,gy);ctx.stroke();}
    // In an asymmetric crop the middle of the plot need not be zero.
    if(amplitude.min<0&&amplitude.max>0&&Math.abs(y(0)-mid)>1){
      ctx.strokeStyle="#52616e";ctx.beginPath();ctx.moveTo(left,y(0));ctx.lineTo(right,y(0));ctx.stroke();
    }
    ctx.font="12px system-ui, sans-serif";ctx.fillStyle="#b7c4d1";ctx.textAlign="right";
    const digits=Math.max(3,Math.min(7,Math.ceil(-Math.log10(amplitudeSpan/2))+1));
    const axisLabel=value=>{const v=Number(value.toFixed(digits));return v===0?"0":(v<0?"−":"+")+fixed(Math.abs(v),digits);};
    ctx.fillText(axisLabel(amplitude.max),left-6,top+4,left-8);
    ctx.fillText(axisLabel((amplitude.min+amplitude.max)/2),left-6,mid+4,left-8);
    ctx.fillText(axisLabel(amplitude.min),left-6,bottom+4,left-8);
    if(available>0){
      ctx.save();ctx.beginPath();ctx.rect(left,top,span,bottom-top);ctx.clip();ctx.beginPath();ctx.strokeStyle="#f1ce70";ctx.lineWidth=1.5;
      if(detail){
        for(let i=view.first;i<last;i++){
          const x=left+(i-view.first)/length*span;
          if(i===view.first)ctx.moveTo(x,y(source.samples[i]));else ctx.lineTo(x,y(source.samples[i]));
        }
        if(available===1)ctx.lineTo(left+1,y(source.samples[view.first]));
      }else{
        const filled=span*available/length;
        for(let i=0;i<bins;i++){const x=left+filled*(i+.5)/bins,hi=y(envelope.maxima[i]),lo=y(envelope.minima[i]);ctx.moveTo(x,hi);ctx.lineTo(x,lo===hi?lo+.5:lo);}
      }
      ctx.stroke();ctx.restore();
    }
    // The visible rectangle is the proposed time/amplitude crop.
    if(selection){
      const x=left+selection.left*span,w=(selection.right-selection.left)*span;
      const sy=top+selection.top*plotHeight,h=(selection.bottom-selection.top)*plotHeight;
      ctx.fillStyle="rgba(143,217,232,.18)";ctx.fillRect(x,sy,w,h);
      ctx.strokeStyle="#8fd9e8";ctx.lineWidth=1;ctx.beginPath();ctx.rect(x,sy,w,h);ctx.stroke();
    }
    const playTime=playback.audio?state.cursor:state.recording?source.available:null;
    if(playTime!==null&&playTime>=start&&playTime<=end){
      const x=left+span*(playTime-start)/duration;
      ctx.strokeStyle=state.recording?"#d3a34f":"#8fd9e8";ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();
    }
    ctx.fillStyle="#b7c4d1";ctx.font="12px system-ui, sans-serif";
    const timeZoom=view.first!==full.first||view.last!==full.last;
    const ticks=width<420?2:4,ms=timeZoom&&duration<.2;
    const precision=ms?Math.max(1,Math.min(3,Math.ceil(-Math.log10(duration*1000/ticks))+1)):
      Math.max(2,Math.min(5,Math.ceil(-Math.log10(duration/ticks))+1));
    for(let i=0;i<=ticks;i++){
      ctx.textAlign=i===0?"left":i===ticks?"right":"center";
      const time=start+duration*i/ticks;
      ctx.fillText(fixed(ms?time*1000:time,precision)+(ms?" мсек":" сек"),left+span*i/ticks,height-7);
    }
    if(!source.samples.length&&!state.recording){ctx.textAlign="center";ctx.fillText("Бичих товчийг дарна уу",left+span/2,mid-20);}
    $("waveCaption").textContent=(timeZoom?fixed(start,5)+"–"+fixed(end,5)+" сек":"0–"+seconds(source.duration))+
      (playTime!==null?" · "+seconds(playTime):"");
    $("waveHint").textContent=state.recording?"Бичиж байна":!recorded?"":"Муж сонгож томруулна · Хоёр хуруугаар хугацааг томруулна";
  }
  function requestDraw(){if(drawRequested)return;drawRequested=true;requestAnimationFrame(()=>{drawRequested=false;drawWave();});}
  function followPlayback(audio) {
    if (playback.audio !== audio) return;
    if (Number.isFinite(audio.currentTime)) {
      state.cursor = model.clamp(audio.currentTime, 0, getSource().duration);
      requestDraw();
    }
  }
  function stopPlayback() {
    playback.ticket++;
    const audio = playback.audio, url = playback.url;
    if (audio) followPlayback(audio);
    clearInterval(playback.timer); playback.timer = null;
    playback.audio = null; playback.url = null; playback.pending = false;
    if (audio) {
      audio.onended = null; audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (url) URL.revokeObjectURL(url);
    renderControls();
    requestDraw();
  }
  function playbackFailed(ticket, error) {
    if (ticket !== playback.ticket) return; // Stopped/replaced while play() was pending.
    stopPlayback();
    state.statusKey = "playFailed";
    state.statusDetail = error?.name || (error?.code ? "MediaError " + error.code : "unknown");
    renderControls();
  }
  function playSelected() {
    if (playback.audio || playback.pending) { stopPlayback(); return; }
    if (state.recording || state.micPending || !recorded) return;
    const ticket = ++playback.ticket;
    playback.pending = true; state.statusKey = ""; state.statusDetail = ""; renderControls();
    try {
      const source = getSource();
      const wav = model.encodeWav16(source.samples, source.sampleRate);
      const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
      playback.url = url;
      const audio = document.createElement("audio");
      audio.preload = "auto";
      audio.src = url;
      audio.volume = state.volume / 100;
      audio.onended = () => { if (playback.audio === audio) stopPlayback(); };
      audio.onerror = () => playbackFailed(ticket, audio.error);
      playback.audio = audio;
      state.cursor = 0;
      // Call play() directly inside the click gesture (before any await):
      // Safari is stricter about activation after an asynchronous resume().
      const started = audio.play();
      playback.timer = setInterval(() => followPlayback(audio), 50);
      requestDraw();
      if (started && typeof started.then === "function") {
        started.then(() => {
          if (ticket === playback.ticket) { playback.pending = false; renderControls(); }
        }).catch(error => playbackFailed(ticket, error));
      } else playback.pending = false;
      renderControls();
    } catch (error) {
      playbackFailed(ticket, error);
    }
  }

  function releaseMedia(owner) {
    clearTimeout(owner.deadline);
    const stream = owner.stream, context = owner.context;
    owner.stream = null; owner.context = null;
    if (stream) for (const track of stream.getTracks()) track.stop();
    if (context) context.close().catch(() => {});
  }
  function releasePendingMic() {
    const attempt = pendingMicSession;
    pendingMicSession = null;
    if (attempt) releaseMedia(attempt);
  }
  function disposeMic(mic) {
    clearTimeout(mic.deadline);
    if (mic.worklet) {
      mic.worklet.port.onmessage=null;mic.worklet.onprocessorerror=null;
      try {mic.worklet.disconnect();}catch(_){}
    }
    if(mic.processor){
      mic.processor.onaudioprocess=null;
      try{mic.processor.disconnect();}catch(_){}
    }
    if (mic.source) try { mic.source.disconnect(); } catch (_) {}
    if (mic.sink) try { mic.sink.disconnect(); } catch (_) {}
    releaseMedia(mic);
  }

  function finishMic(mic, reason = "manual") {
    if (state.recording !== mic) return;
    state.recording = null;
    disposeMic(mic); // Stop permission use immediately, before doing any analysis.
    if(micInfo===mic.info){
      let peak=0;
      for(let j=0;j<mic.written;j++)peak=Math.max(peak,Math.abs(mic.buffer[j]));
      micInfo.peak=mic.written?peak:null;
      micInfo.outcome=reason==="stalled"?"Бичлэг тасалдсан":"";
      renderMicInfo();
    }
    if (mic.written >= Math.round(mic.sampleRate * 0.06)) {
      recorded = { id: "recorded", samples: mic.buffer.slice(0, mic.written), sampleRate: mic.sampleRate,
        duration: mic.written / mic.sampleRate };
      state.cursor = recorded.duration / 2;
      state.statusKey = reason === "hidden" ? "hidden" : reason === "stalled" ? "stalled" : "recorded";
    } else state.statusKey = reason === "hidden" ? "hidden" : reason === "stalled" ? "timeout" : "short";
    renderControls(); requestDraw();
  }

  function stopRecording() {
    const mic = state.recording;
    if (!mic) return;
    // Tell the worklet to finish too, even though the UI and media tracks do
    // not wait for its reply. This is useful on browsers with delayed graph teardown.
    try { mic.worklet?.port.postMessage({ type: "stop" }); } catch (_) {}
    // Keep the PCM already delivered and release the device immediately
    // rather than waiting for another capture callback.
    finishMic(mic, "manual");
  }

  // A narrowly scoped legacy PCM transport. The ordinary AudioWorklet
  // path remains the default elsewhere. No monitoring and no lossy encoder.
  function createScriptCapture(mic,receive){
    const count=mic.info.channels;
    const channels=Number.isInteger(count)&&count>=1&&count<=32?count:1;
    const node=mic.context.createScriptProcessor(4096,channels,1);
    node.channelInterpretation="discrete";
    const warmupLimit=isMac?Math.round(.2*mic.sampleRate):0;
    let warmup=warmupLimit,expectedTime=null;
    node.onaudioprocess=event=>{
      if(state.recording!==mic)return;
      try{
        const output=event.outputBuffer;
        for(let i=0;i<output.numberOfChannels;i++)output.getChannelData(i).fill(0);
        const buffer=event.inputBuffer,rate=mic.sampleRate;
        const input=buffer.numberOfChannels?buffer.getChannelData(0):null;
        const length=input?.length||0;
        const time=Number.isFinite(event.playbackTime)&&event.playbackTime>0?event.playbackTime:null;
        // A whole missing audio buffer must not become time compression.
        // Allow modest implementation-specific timestamp jitter.
        const gap=time!==null&&expectedTime!==null&&Math.abs(time-expectedTime)>Math.max(.005,length/(4*rate));
        if(!length||gap){
          if(mic.written){finishMic(mic,"stalled");return;}
          warmup=warmupLimit;expectedTime=null;
          if(!length)return;
        }
        if(buffer.sampleRate!==rate){finishMic(mic,"stalled");return;}
        expectedTime=time===null?null:time+length/rate;
        const skip=Math.min(warmup,length);warmup-=skip;
        if(skip===length)return;
        const wanted=Math.min(length-skip,mic.buffer.length-mic.written);
        if(!wanted)return;
        let usable=0;
        while(usable<wanted&&Number.isFinite(input[skip+usable]))usable++;
        if(!mic.started)receive({type:"started",channels:buffer.numberOfChannels});
        if(usable)receive({type:"chunk",offset:mic.written,samples:input.subarray(skip,skip+usable)});
        if(usable<wanted&&state.recording===mic)finishMic(mic,"stalled");
      }catch(_){finishMic(mic,"stalled");}
    };
    return node;
  }

  async function recordMic() {
    if (state.recording) { stopRecording(); return; }
    if (state.micPending) {
      pendingMicTicket++; // Any subsequently granted stream is stopped in finally.
      state.micPending = false;
      releasePendingMic(); // Also release a granted stream if worklet setup is still pending.
      state.statusKey = "cancelled";
      state.statusDetail = "";
      renderControls();
      return;
    }
    clearGesture();
    stopPlayback();
    state.statusKey = ""; state.statusDetail = "";
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !AudioContextClass) {
      state.statusKey = "micUnavailable"; renderControls(); return;
    }
    const requestedInput=chosenInput||automaticInput();
    if(requestedInput===null){state.statusKey="selectMic";$("settings").open=true;renderControls();return;}
    state.micPending = true;
    state.statusKey="requesting";
    const ticket = ++pendingMicTicket;
    renderControls();
    const attempt = { context: null, stream: null, deadline: null };
    pendingMicSession = attempt;
    const armStartupTimeout=ms=>{
      clearTimeout(attempt.deadline);
      attempt.deadline=setTimeout(()=>{
        if(ticket!==pendingMicTicket||pendingMicSession!==attempt)return;
        pendingMicTicket++;state.micPending=false;releasePendingMic();
        state.statusKey="timeout";renderControls();requestDraw();
      },ms);
    };
    armStartupTimeout(30000);
    try {
      // Both calls originate in the user gesture (important on mobile browsers).
      attempt.context = isMac?new AudioContextClass({latencyHint:"balanced"}):new AudioContextClass();
      const method=captureMethod(attempt.context);
      if(!method)throw new Error("unsupported");
      const resume = Promise.resolve(attempt.context.resume()).then(() => null, error => error);
      const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}};
      if(requestedInput)audio.deviceId={exact:requestedInput};
      const permission=navigator.mediaDevices.getUserMedia({audio,video:false});
      attempt.stream = await permission;
      if (ticket !== pendingMicTicket) return;
      // Once permission is granted the browser may expose additional labels.
      // If its previously unlabeled default was a Continuity mic, do not
      // proceed to record it or silently open a second microphone.
      const track=attempt.stream.getAudioTracks()[0];
      micInfo=describeInput(track,attempt.context.sampleRate);
      micInfo.method=method==="script"?"ScriptProcessor":"AudioWorklet";
      renderMicInfo();
      if(!chosenInput&&isMac&&phone(track||{})) {
        state.statusKey="selectMic";state.micPending=false;
        $("settings").open=true;
        refreshInputs();
        renderControls();return;
      }
      state.statusKey="preparing";renderControls();
      armStartupTimeout(6000);
      refreshInputs();
      const resumeError = await resume;
      if (resumeError) throw resumeError;
      if (ticket !== pendingMicTicket) return;
      if(method==="worklet"){
        await attempt.context.audioWorklet.addModule("microphone-worklet.js?v=3");
        if(ticket!==pendingMicTicket)return;
      }
      if (!Number.isFinite(attempt.context.sampleRate) || attempt.context.sampleRate < 8000 || attempt.context.sampleRate > 192000) throw new Error("unsupported");
      const mic = {
        context: attempt.context, stream: attempt.stream, seconds: state.duration,
        sampleRate: attempt.context.sampleRate,
        buffer: new Float32Array(Math.round(attempt.context.sampleRate * state.duration)),
        written: 0, source: null, worklet: null, processor: null, sink: null, deadline: null, nextDraw: 0,
        started:false,warming:isMac,info:micInfo,
      };
      const receive=data=>{
        if(state.recording!==mic)return;
        if(data?.type==="started"){
          mic.started=true;mic.warming=false;
          mic.info.actualChannels=Number(data.channels)||null;
          renderMicInfo();renderProgress();requestDraw();
        }else if (data?.type === "chunk" && data.samples instanceof Float32Array) {
          // Do not silently splice missing or duplicated chunks.
          const remaining=mic.buffer.length-mic.written;
          if(data.offset!==mic.written||!data.samples.length||data.samples.length>remaining){
            finishMic(mic,"stalled");return;
          }
          const length=data.samples.length;
          mic.buffer.set(data.samples,mic.written);
          const first=mic.written===0;
          mic.started=true;mic.warming=false;
          mic.written+=length;
          if(mic.written>=mic.buffer.length){finishMic(mic,"limit");return;}
          if(first&&length){
            clearTimeout(mic.deadline);
            mic.deadline=setTimeout(()=>finishMic(mic,"stalled"),(mic.seconds+1)*1000);
          }
          // Paint from delivered audio, not only the periodic UI timer.
          // Coalesce and bound full-waveform redraws to about 20 Hz.
          const now=performance.now();
          if(first||now>=mic.nextDraw){
            mic.nextDraw=now+(isMac?80:50);
            renderProgress();requestDraw();
          }
        } else if (data?.type === "ended") {
          finishMic(mic,data.frames===mic.written?data.reason:"stalled");
        }
      };
      if(method==="script"){
        mic.processor=createScriptCapture(mic,receive);
      }else{
        mic.worklet=new AudioWorkletNode(mic.context,"sol-short-mic",{
          numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],
          processorOptions:{seconds:state.duration,warmupFrames:isMac?Math.round(mic.sampleRate*.2):0,
            chunkFrames:isMac?2048:1024}
        });
        mic.worklet.port.onmessage=event=>receive(event.data);
        mic.worklet.onprocessorerror=()=>finishMic(mic,"stalled");
      }
      const capture=mic.processor||mic.worklet;
      mic.source=mic.context.createMediaStreamSource(mic.stream);
      mic.sink=mic.context.createGain();mic.sink.gain.value=0;
      mic.source.connect(capture);capture.connect(mic.sink);
      mic.sink.connect(mic.context.destination);
      mic.stream.getAudioTracks().forEach(track=>{
        const interrupted=()=>{if(state.recording===mic)finishMic(mic,"stalled");};
        track.addEventListener("ended",interrupted);
        track.addEventListener("mute",interrupted);
      });
      state.recording = mic;
      state.micPending = false;
      pendingMicSession = null;
      clearTimeout(attempt.deadline);
      attempt.context = null; attempt.stream = null; // Ownership transferred to active mic.
      clearView();
      recorded=null;state.cursor=0;
      // Chunk delivery is the live repaint clock. Do not update unrelated
      // sliders and layout from a second periodic timer during capture.
      mic.deadline = setTimeout(() => finishMic(mic, "stalled"), 3500);
      renderControls(); requestDraw();
    } catch (error) {
      if (ticket === pendingMicTicket) {
        state.micPending = false;
        state.statusKey = error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError" ?
          "denied" : error?.message === "unsupported" ? "micUnavailable" : "micFailed";
        if(error?.name==="OverconstrainedError"||error?.name==="NotFoundError"){
          state.statusKey="selectMic";$("settings").open=true;refreshInputs();
        }
        renderControls();
      }
    } finally {
      if (pendingMicSession === attempt) pendingMicSession = null;
      releaseMedia(attempt);
    }
  }


  function updateView(view){
    setView(view);renderControls();requestDraw();
  }
  function resetZoom(){
    if(!canZoom())return;
    clearView();renderControls();requestDraw();
  }
  function undoZoom(){
    if(!canZoom())return;
    clearGesture();
    if(viewHistory.length)updateView(viewHistory.pop());
    else resetZoom();
  }
  function editView(next){
    const before=currentView();
    updateView(withAmplitude(next,before));rememberView(before);renderControls();
  }
  function point(event){
    const g=plotGeometry($("waveCanvas")),x=event.clientX-g.rect.left,y=event.clientY-g.rect.top;
    return {x,y,f:model.clamp((x-g.left)/(g.right-g.left),0,1),
      v:model.clamp((y-g.top)/(g.bottom-g.top),0,1),
      inside:x>=g.left&&x<=g.right&&y>=g.top&&y<=g.bottom};
  }
  function selectionRectangle(origin,p){
    const g=plotGeometry($("waveCanvas"));
    const horizontal=Math.abs(p.f-origin.f)*(g.right-g.left)>=6;
    const vertical=Math.abs(p.v-origin.v)*(g.bottom-g.top)>=6;
    if(!horizontal&&!vertical)return null;
    return {
      horizontal,vertical,
      left:horizontal?Math.min(origin.f,p.f):0,
      right:horizontal?Math.max(origin.f,p.f):1,
      top:vertical?Math.min(origin.v,p.v):0,
      bottom:vertical?Math.max(origin.v,p.v):1
    };
  }
  function pinchInfo(){
    const [a,b]=[...pointers.values()];
    const span=plotGeometry($("waveCanvas")).right-LEFT;
    return {distance:Math.max(12,Math.hypot(b.x-a.x,b.y-a.y)),
      anchor:model.clamp(((a.x+b.x)/2-LEFT)/span,0,1)};
  }
  const canvas=$("waveCanvas");
  canvas.addEventListener("pointerdown",event=>{
    if(!canZoom()||event.button!==0||pointers.size>=2)return;
    const p=point(event);
    if(!p.inside&&!pointers.size)return;
    if(pointers.size&&(!gesture?.touch||event.pointerType!=="touch"))return;
    pointers.set(event.pointerId,p);
    try{canvas.setPointerCapture(event.pointerId);}catch(_){}
    if(!gesture){
      gesture={before:currentView(),base:currentView(),amplitude:displayedAmplitude,touch:event.pointerType==="touch",origin:p,mode:event.pointerType==="touch"?"pan":"select"};
      selection=null;
    }else{
      gesture.base=currentView();gesture.mode="pinch";gesture.pinch=pinchInfo();selection=null;
    }
    requestDraw();
  });
  canvas.addEventListener("pointermove",event=>{
    if(!gesture||!pointers.has(event.pointerId))return;
    if(!canZoom()){clearGesture();requestDraw();return;}
    const p=point(event);pointers.set(event.pointerId,p);
    if(gesture.mode==="pinch"&&pointers.size===2){
      const now=pinchInfo(),initial=gesture.pinch;
      updateView(withAmplitude(model.zoomView(recorded.samples.length,gesture.base,initial.anchor,now.distance/initial.distance,now.anchor),gesture.base));
    }else if(gesture.mode==="pan"){
      const delta=(gesture.origin.f-p.f)*(gesture.base.last-gesture.base.first);
      if(Math.abs(p.x-gesture.origin.x)>=3||gesture.moved){gesture.moved=true;updateView(withAmplitude(model.panView(recorded.samples.length,gesture.base,delta),gesture.base));}
    }else if(gesture.mode==="select"){
      selection=selectionRectangle(gesture.origin,p);requestDraw();
    }
  });
  function endPointer(event){
    if(!gesture||!pointers.has(event.pointerId))return;
    const p=point(event),g=gesture;
    pointers.delete(event.pointerId);
    if(g.mode==="select"&&canZoom()){
      const rectangle=selectionRectangle(g.origin,p);
      if(rectangle){
        const time=rectangle.horizontal?model.selectionView(recorded.samples.length,g.base,rectangle.left,rectangle.right):g.base;
        let amplitude=g.base.amplitude;
        if(rectangle.vertical){
          const range=model.amplitudeSelection(g.amplitude,rectangle.top,rectangle.bottom);
          if(!equalAmplitude(range,g.amplitude))amplitude=range;
          // A two-dimensional drag covering the full height freezes the
          // visible amplitude limits, even if Auto would otherwise rescale.
          else if(rectangle.horizontal)amplitude=g.amplitude;
        }
        setView({...time,amplitude});
      }
    }
    if(pointers.size===1&&g.touch){
      g.base=currentView();g.origin=[...pointers.values()][0];g.mode="pan";g.moved=false;
      requestDraw();return;
    }
    selection=null;gesture=null;
    if(canZoom())rememberView(g.before);
    renderControls();requestDraw();
  }
  function cancelPointer(event){
    if(!gesture||!pointers.has(event.pointerId))return;
    const before=gesture.before;clearGesture();
    if(canZoom())setView(before);
    renderControls();requestDraw();
  }
  canvas.addEventListener("pointerup",endPointer);
  canvas.addEventListener("pointercancel",cancelPointer);
  canvas.addEventListener("lostpointercapture",cancelPointer);
  canvas.addEventListener("keydown",event=>{
    if(!canZoom())return;
    const key=event.key;
    if(!["Enter"," ","+","=","-","Escape","ArrowLeft","ArrowRight","Home","End"].includes(key))return;
    event.preventDefault();
    if(key==="Escape"){resetZoom();return;}
    if(key==="-"){undoZoom();return;}
    const view=currentView(),total=recorded.samples.length,n=view.last-view.first;
    if(["Enter"," ","+","="].includes(key))editView(model.zoomView(total,view,.5,2));
    else if(key==="Home"||key==="End")editView(model.boundedView(total,key==="Home"?0:total-n,n));
    else editView(model.panView(total,view,n*(key==="ArrowLeft"?-.2:.2)));
  });
  $("zoomButton").addEventListener("click",resetZoom);
  $("zoomBackButton").addEventListener("click",undoZoom);
  $("playButton").addEventListener("click",playSelected);
  let stoppedPointer=false;
  $("recordButton").addEventListener("pointerdown",event=>{
    stoppedPointer=false;
    if(event.isPrimary===false||event.button!==0)return;
    if(state.recording||state.micPending){stoppedPointer=true;recordMic();}
  });
  $("recordButton").addEventListener("click",event=>{
    if(stoppedPointer&&event.detail!==0){stoppedPointer=false;return;}
    stoppedPointer=false;recordMic();
  });
  $("durationSlider").addEventListener("input",event=>{
    const v=Number(event.target.value);
    if(!state.recording&&!state.micPending&&Number.isInteger(v)&&v>=1&&v<=4)state.duration=v;
    renderControls();requestDraw();
  });
  $("volumeSlider").addEventListener("input",event=>{
    const v=Number(event.target.value);if(Number.isInteger(v)&&v>=0&&v<=100)state.volume=v;
    if(playback.audio)playback.audio.volume=state.volume/100;
    $("volumeReadout").textContent=state.volume+"%";
  });
  $("verticalScaleSlider").addEventListener("input",event=>{
    const v=Number(event.target.value);
    if(Number.isInteger(v)&&v>=0&&v<=50){
      state.verticalScale=v===0?"auto":String(v);
      // Explicit scale changes replace the vertical crop, but keep the
      // time window and any distinct previous time windows.
      clearGesture();
      if(recorded){
        setView({...currentView(),amplitude:null});
        const history=viewHistory.map(view=>({...view,amplitude:null}));
        viewHistory.length=0;
        if(state.view){
          for(const view of history){
            if(!viewHistory.length||!equalView(viewHistory[viewHistory.length-1],view))viewHistory.push(view);
          }
          while(viewHistory.length&&equalView(viewHistory[viewHistory.length-1],currentView()))viewHistory.pop();
        }
      }
      renderControls();
    }
    requestDraw();
  });
  function hide(){
    if(state.micPending){pendingMicTicket++;state.micPending=false;releasePendingMic();state.statusKey="hidden";}
    if(state.recording)finishMic(state.recording,"hidden");
    if(gesture&&canZoom())setView(gesture.before);
    clearGesture();stopPlayback();renderControls();requestDraw();
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden)hide();});
  window.addEventListener("pagehide",()=>{hide();clearView();recorded=null;micInfo=null;renderMicInfo();state.cursor=0;state.statusKey="";renderControls();});
  window.addEventListener("resize",requestDraw);
  if(window.ResizeObserver)new window.ResizeObserver(requestDraw).observe($("waveCanvas"));
  renderControls();requestDraw();
})();
