/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT */
"use strict";
const fs=require("node:fs"), path=require("node:path"), assert=require("node:assert/strict");
const read=p=>fs.readFileSync(path.join(__dirname,p),"utf8");
const run=async(read,assert)=>{
  const loadModel=(p,key)=>{const root={};Function("globalThis","module",read(p))(root,undefined);return root[key];};
  const pitch=loadModel("sound-pitch/model.js","PitchModel"),wave=loadModel("sound-waveform/model.js","WaveformModel");
  assert.equal(pitch.sliderToFrequency(0),80);assert.equal(pitch.sliderToFrequency(1000),2000);
  assert.ok(Math.abs(pitch.sampleWave(.25)-1)<1e-12);
  assert.ok(Math.abs(pitch.sliderToFrequency(pitch.frequencyToSlider(440))-440)<1e-9);
  const samples=Float32Array.from({length:4800},(_,i)=>.25*Math.sin(i*2*Math.PI*440/48000));
  const env=wave.waveformEnvelope(samples,48000,0,.1,100);
  assert.ok(Math.max(...env.maxima)>.249);
  assert.equal(wave.waveformScale(.02),45);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`Expected ${a} near ${b}`);
  const amp=wave.amplitudeSelection({min:-1,max:1},.1,.4);
  close(amp.min,.2);close(amp.max,.8);
  const reversed=wave.amplitudeSelection({min:-1,max:1},.4,.1);
  close(reversed.min,amp.min);close(reversed.max,amp.max);
  const nested=wave.amplitudeSelection(amp,.25,.75);
  close(nested.min,.35);close(nested.max,.65);
  const negative=wave.amplitudeSelection({min:-1,max:1},.6,.9);
  close(negative.min,-.8);close(negative.max,-.2);
  const limit=wave.amplitudeSelection({min:-1,max:1},1,1);
  close(limit.max-limit.min,1e-5);close(limit.min,-1);
  const full={first:0,last:4800};
  const middle=wave.selectionView(4800,full,.25,.75);
  assert.equal(middle.first,1200);assert.equal(middle.last,3600);
  assert.equal(wave.selectionView(4800,full,.75,.25).first,1200);
  assert.equal(wave.zoomView(4800,full,.5,2).first,1200);
  assert.equal(wave.zoomView(4800,middle,.5,.5).last,4800);
  const anchored=wave.zoomView(4800,full,.25,2,.5);
  assert.equal(anchored.first,0);assert.equal(anchored.last,2400);
  assert.equal(wave.zoomView(4800,full,.5,1e9).last-wave.zoomView(4800,full,.5,1e9).first,16);
  assert.equal(wave.panView(4800,middle,10000).last,4800);
  assert.equal(wave.panView(4800,middle,-10000).first,0);
  const wav=new DataView(wave.encodeWav16(samples,48000));assert.equal(wav.getUint32(40,true),9600);
  for(const p of ["sound-pitch/app.js","sound-waveform/app.js","sound-waveform/microphone-worklet.js"])Function(read(p));
  for(const page of ["index.html","sound-pitch/index.html","sound-waveform/index.html"]){
    const html=read(page);
    for(const match of html.matchAll(/(?:src|href)="([^"]+)"/g)){
      const target=match[1].split("?")[0];
      assert.ok(!target.startsWith("http"),"all assets and links are relative");
      if(page!=="index.html"&&!target.endsWith("/")){
        const file=page.slice(0,page.lastIndexOf("/")+1)+target;
        if(file.includes("../"))read(file.replace(/[^/]+\/\.\.\//,""));else read(file);
      }
    }
  }
  assert.match(read("index.html"),/href="sound-pitch\/"/);
  assert.match(read("index.html"),/href="sound-waveform\/"/);
  assert.ok(!/spectrumCanvas|sourceSelect/.test(read("sound-waveform/index.html")));
  assert.ok(!/harmonicsCanvas|shape-picker/.test(read("sound-pitch/index.html")));
  const recorderHtml=read("sound-waveform/index.html");
  assert.ok(recorderHtml.indexOf('id="volumeSlider"')<recorderHtml.indexOf('id="settings"'));
  assert.match(recorderHtml.slice(recorderHtml.indexOf('id="settings"')),/id="verticalScaleSlider"/);
  function harness(kind,{permissionPending=false,devices=[],platform="",trackLabel="",trackSettings={},maxTouchPoints=0,userAgent="",captureQuery="",scriptAvailable=true,workletAvailable=true}={}){
    const elements=new Map(),frames=[],timers=new Map(),events=[],media=[],captures=[];
    let next=0,grant,clock=0;
    const timeouts=new Map(),constraints=[],strokes=[],processors=[],modules=[],wavs=[];
    const ctx2d=Object.fromEntries(["setTransform","clearRect","beginPath","moveTo","lineTo","stroke","fillText","fillRect","save","rect","clip","restore"].map(k=>[k,()=>{}]));
    ctx2d.stroke=()=>strokes.push("stroke");
    const selections=[],labels=[],trace=[];ctx2d.fillRect=(...args)=>selections.push(args);
    ctx2d.clearRect=()=>{trace.length=0;};
    ctx2d.moveTo=(...args)=>{if(ctx2d.strokeStyle==="#f1ce70")trace.push(args);};
    ctx2d.lineTo=(...args)=>{if(ctx2d.strokeStyle==="#f1ce70")trace.push(args);};
    ctx2d.fillText=(...args)=>labels.push(args);
    const element=id=>{
      if(!elements.has(id)){
        const listeners=new Map();
        elements.set(id,{textContent:"",disabled:false,value:"",width:0,height:0,
          addEventListener(k,f){listeners.set(k,f);},
          fire(k,params={}){assert.ok(listeners.has(k),id+" "+k);if(params.value!==undefined)this.value=params.value;return listeners.get(k)({target:this,type:k,detail:1,button:0,isPrimary:true,...params});},
          children:[],replaceChildren(){this.children=[];},appendChild(node){this.children.push(node);},
          setAttribute(){},setPointerCapture(){},getContext(){return ctx2d;},getBoundingClientRect(){return {width:600,height:420,left:0,top:0};}
        });
      }return elements.get(id);
    };
    const trackEvents=new Map(),contexts=[];
    const track={label:trackLabel,getSettings(){return trackSettings;},stop(){events.push("track.stop");},
      addEventListener(k,f){trackEvents.set(k,f);}},stream={getTracks(){return[track];},getAudioTracks(){return[track];}};
    const param=()=>({setValueAtTime(){},setTargetAtTime(){},cancelScheduledValues(){}});
    class AudioContext{
      constructor(options){contexts.push(options||{});this.sampleRate=48000;this.currentTime=0;this.state="suspended";this.destination={};
        if(workletAvailable)this.audioWorklet={addModule:async name=>{modules.push(name);}};
        if(!scriptAvailable)this.createScriptProcessor=undefined;
      }
      createScriptProcessor(size,inputs,outputs){
        const node={size,inputs,outputs,onaudioprocess:null,connect(){},disconnect(){events.push("processor.disconnect");}};
        processors.push(node);return node;
      }
      resume(){this.state="running";return Promise.resolve();}
      close(){this.state="closed";events.push("context.close");return Promise.resolve();}
      createOscillator(){return {type:"",frequency:param(),connect(){},disconnect(){},start(){events.push("osc.start");},stop(){events.push("osc.stop");}};}
      createGain(){return {gain:param(),connect(){},disconnect(){}};}
      createMediaStreamSource(){return {connect(){},disconnect(){}};}
    }
    class AudioWorkletNode{
      constructor(context,name,opts){this.options=opts;this.port={onmessage:null,postMessage(){}};captures.push(this);}
      connect(){}disconnect(){}
    }
    const document={getElementById:element,addEventListener(){},createElement(name){if(name==="option")return {value:"",textContent:""};assert.equal(name,"audio");
      const a={currentTime:0,volume:1,play(){events.push("audio.play");return Promise.resolve();},pause(){events.push("audio.pause");},removeAttribute(){},load(){}};
      media.push(a);return a;}};
    const raf=f=>frames.push(f), timer=f=>{const i=++next;timers.set(i,f);return i;},clear=i=>timers.delete(i);
    const window={PitchModel:pitch,WaveformModel:wave,AudioContext,AudioWorkletNode:workletAvailable?AudioWorkletNode:undefined,location:{search:captureQuery},devicePixelRatio:1,requestAnimationFrame:raf,addEventListener(){}};
    const navigator={platform,maxTouchPoints,userAgent,mediaDevices:{enumerateDevices:async()=>devices,getUserMedia(c){constraints.push(c);events.push("mic.permission");return permissionPending?new Promise(r=>{grant=r;}):Promise.resolve(stream);}}};
    const timeout=f=>{const i=++next;timeouts.set(i,f);return i;},clearTimeoutTest=i=>timeouts.delete(i);
    class TestBlob{constructor(parts,options){this.parts=parts;this.type=options?.type;}}
    const URL={createObjectURL(blob){wavs.push(blob.parts[0]);return "blob:test";},revokeObjectURL(){events.push("url.revoke");}};
    Function("window","document","navigator","AudioWorkletNode","URL","Blob","requestAnimationFrame","setInterval","clearInterval","setTimeout","clearTimeout","performance",read(kind+"/app.js"))(window,document,navigator,AudioWorkletNode,URL,TestBlob,raf,timer,clear,timeout,clearTimeoutTest,{now:()=>clock});
    const draw=()=>{for(const f of frames.splice(0))f();};
    return {element,draw,events,captures,media,constraints,strokes,selections,labels,trace,contexts,processors,modules,wavs,trackEvent:k=>trackEvents.get(k)?.(),grant:()=>grant(stream),advance(ms){clock+=ms;},expire(){for(const f of [...timeouts.values()])f();draw();},tick(seconds){for(const a of media)a.currentTime=seconds;for(const f of [...timers.values()])f();draw();}};
  }
  const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  const p=harness("sound-pitch");p.draw();
  assert.equal(p.element("frequencyReadout").textContent,"440 Гц");
  assert.equal(p.element("waveCanvas").height,420);
  p.element("playButton").fire("click");await flush();assert.ok(p.events.includes("osc.start"));assert.match(p.element("playButton").textContent,/Зогсоох/);
  p.element("frequencySlider").fire("input",{value:"0"});assert.equal(p.element("frequencyReadout").textContent,"80 Гц");
  p.element("volumeSlider").fire("input",{value:"25"});assert.equal(p.element("volumeReadout").textContent,"25%");
  p.element("playButton").fire("click");assert.ok(p.events.includes("osc.stop"));
  const r=harness("sound-waveform");r.draw();
  assert.equal(r.element("playButton").disabled,true);assert.equal(r.element("zoomButton").disabled,true);
  r.element("durationSlider").fire("input",{value:"4"});assert.match(r.element("recordButton").textContent,/4 сек/);
  r.element("recordButton").fire("click");await flush();
  assert.equal(r.captures.length,1);assert.equal(r.captures[0].options.processorOptions.seconds,4);
  assert.equal(r.element("durationSlider").disabled,true);
  r.draw();const initialStrokes=r.strokes.length;
  r.captures[0].port.onmessage({data:{type:"chunk",offset:0,samples}});
  r.draw();assert.ok(r.strokes.length>initialStrokes);
  assert.match(r.element("waveCaption").textContent,/0\.1 сек/);
  assert.match(r.element("status").textContent,/Бичиж байна · 0\.1 \/ 4 сек/);
  r.advance(100);
  r.captures[0].port.onmessage({data:{type:"chunk",offset:samples.length,samples}});
  r.draw();assert.match(r.element("waveCaption").textContent,/0\.2 сек/);
  r.element("recordButton").fire("pointerdown");r.element("recordButton").fire("click");
  assert.ok(r.events.includes("track.stop"));assert.equal(r.events.filter(e=>e==="mic.permission").length,1);
  assert.match(r.element("status").textContent,/0\.2 сек/);assert.equal(r.element("playButton").disabled,false);
  r.draw();
  const canvas=r.element("waveCanvas"), at=f=>52+534*f;
  const point=(id,f,type="mouse",y=200)=>({pointerId:id,pointerType:type,clientX:at(f),clientY:y,button:0});
  const caption=()=>r.element("waveCaption").textContent;
  assert.equal(r.element("zoomButton").disabled,true);
  canvas.fire("pointerdown",point(1,.25));canvas.fire("pointermove",point(1,.75));r.draw();
  assert.ok(r.selections.at(-1)[2]>260,"selection rectangle visible during drag");
  assert.equal(caption(),"0–0.2 сек");
  canvas.fire("pointerup",point(1,.75));r.draw();
  assert.equal(caption(),"0.05–0.15 сек");
  assert.equal(r.element("zoomButton").disabled,false);
  // A second drag works in the current interval, in either direction.
  canvas.fire("pointerdown",point(2,.75));canvas.fire("pointermove",point(2,.25));canvas.fire("pointerup",point(2,.25));r.draw();
  assert.equal(caption(),"0.075–0.125 сек");assert.equal(r.element("zoomBackButton").hidden,false);
  r.element("zoomBackButton").fire("click");r.draw();assert.equal(caption(),"0.05–0.15 сек");
  r.element("zoomButton").fire("click");r.draw();assert.equal(caption(),"0–0.2 сек");
  // Click without a drag and cancelled selection must not zoom.
  canvas.fire("pointerdown",point(3,.5));canvas.fire("pointerup",point(3,.5));r.draw();assert.equal(caption(),"0–0.2 сек");
  canvas.fire("pointerdown",point(4,.2));canvas.fire("pointermove",point(4,.8));canvas.fire("pointercancel",point(4,.8));r.draw();assert.equal(caption(),"0–0.2 сек");
  // Spread two touches around their midpoint. Keep the midpoint fixed.
  canvas.fire("pointerdown",point(5,.375,"touch"));canvas.fire("pointerdown",point(6,.625,"touch"));
  canvas.fire("pointermove",point(5,.25,"touch"));canvas.fire("pointermove",point(6,.75,"touch"));r.draw();
  assert.equal(caption(),"0.05–0.15 сек");
  canvas.fire("pointerup",point(5,.25,"touch"));canvas.fire("pointerup",point(6,.75,"touch"));r.draw();
  // A one-finger drag pans only the visible time interval.
  canvas.fire("pointerdown",point(7,.5,"touch"));canvas.fire("pointermove",point(7,.25,"touch"));canvas.fire("pointerup",point(7,.25,"touch"));r.draw();
  assert.equal(caption(),"0.075–0.175 сек");
  // Pinch inward to widen the view. Cancel returns to the previous view.
  canvas.fire("pointerdown",point(8,.25,"touch"));canvas.fire("pointerdown",point(9,.75,"touch"));
  canvas.fire("pointermove",point(8,.375,"touch"));canvas.fire("pointermove",point(9,.625,"touch"));r.draw();assert.equal(caption(),"0–0.2 сек");
  canvas.fire("pointercancel",point(8,.375,"touch"));r.draw();assert.equal(caption(),"0.075–0.175 сек");
  canvas.fire("keydown",{key:"Escape",preventDefault(){}});r.draw();assert.equal(caption(),"0–0.2 сек");
  // Keyboard magnification and playback preserve the chosen time range.
  canvas.fire("keydown",{key:"+",preventDefault(){}});r.draw();assert.equal(caption(),"0.05–0.15 сек");
  r.element("playButton").fire("click");await flush();
  r.element("volumeSlider").fire("input",{value:"25"});assert.equal(r.media[0].volume,.25);
  r.media[0].currentTime=.07;r.tick(.07);
  assert.match(r.element("waveCaption").textContent,/0\.05–0\.15 сек · 0\.07 сек/);
  r.element("playButton").fire("click");assert.ok(r.events.includes("url.revoke"));
  r.draw();assert.equal(caption(),"0.05–0.15 сек");
  r.element("zoomButton").fire("click");r.draw();assert.equal(caption(),"0–0.2 сек");
  // Verify the actual y-axis labels and projected samples, not only the
  // model interval. Use a known manual ±1 range for exact expectations.
  r.element("verticalScaleSlider").fire("input",{value:"1"});r.draw();
  const axis=()=>r.labels.filter(args=>args[1]===46).slice(-3).map(args=>Number(String(args[0]).replace("−","-")));
  const checkAxis=(min,max)=>{const values=axis();close(values[0],max);close(values[1],(min+max)/2);close(values[2],min);};
  const yy=f=>13+379*f;
  const rect=(id,x1,y1,x2,y2)=>{canvas.fire("pointerdown",point(id,x1,"mouse",yy(y1)));
    canvas.fire("pointermove",point(id,x2,"mouse",yy(y2)));r.draw();
    canvas.fire("pointerup",point(id,x2,"mouse",yy(y2)));r.draw();};
  checkAxis(-1,1);
  rect(11,.25,.1,.75,.4);
  assert.equal(caption(),"0.05–0.15 сек");checkAxis(.2,.8);
  // The first envelope bin uses the actual extrema of the selected frames.
  const selected=Float32Array.from({length:9600},(_,i)=>samples[i%4800]);
  const env2=wave.envelopeFrames(selected,2400,7200,534);
  close(r.trace[0][0],52.5);close(r.trace[0][1],13+379*(.8-env2.maxima[0])/.6);
  close(r.trace[1][1],13+379*(.8-env2.minima[0])/.6);
  assert.equal(r.element("verticalScaleReadout").textContent,"Сонгосон муж");
  close(r.selections.at(-1)[0],at(.25));close(r.selections.at(-1)[1],yy(.1));
  close(r.selections.at(-1)[2],267);close(r.selections.at(-1)[3],379*.3);
  rect(12,.75,.75,.25,.25);
  assert.equal(caption(),"0.075–0.125 сек");checkAxis(.35,.65);
  r.element("zoomBackButton").fire("click");r.draw();
  assert.equal(caption(),"0.05–0.15 сек");checkAxis(.2,.8);
  // Touch gestures retain the explicit y range.
  canvas.fire("pointerdown",point(13,.375,"touch"));canvas.fire("pointerdown",point(14,.625,"touch"));
  canvas.fire("pointermove",point(13,.25,"touch"));canvas.fire("pointermove",point(14,.75,"touch"));r.draw();
  assert.equal(caption(),"0.075–0.125 сек");checkAxis(.2,.8);
  canvas.fire("pointerup",point(13,.25,"touch"));canvas.fire("pointerup",point(14,.75,"touch"));r.draw();
  r.element("zoomBackButton").fire("click");r.draw();checkAxis(.2,.8);
  // Slider clears amplitude crop without changing time.
  r.element("verticalScaleSlider").fire("input",{value:"2"});r.draw();
  assert.equal(caption(),"0.05–0.15 сек");checkAxis(-.5,.5);
  r.element("zoomButton").fire("click");r.draw();assert.equal(caption(),"0–0.2 сек");checkAxis(-.5,.5);
  // Vertical-only, negative crop: keep the complete time range.
  rect(15,.5,.6,.5,.9);
  assert.equal(caption(),"0–0.2 сек");checkAxis(-.4,-.1);
  assert.equal(r.element("zoomButton").disabled,false);
  // A narrow horizontal drag preserves an existing amplitude crop.
  rect(16,.25,.5,.75,.5);assert.equal(caption(),"0.05–0.15 сек");checkAxis(-.4,-.1);
  // Cancellation restores the preceding view.
  canvas.fire("pointerdown",point(17,.25,"mouse",yy(.25)));canvas.fire("pointermove",point(17,.75,"mouse",yy(.75)));
  canvas.fire("pointercancel",point(17,.75,"mouse",yy(.75)));r.draw();checkAxis(-.4,-.1);
  r.element("zoomButton").fire("click");r.draw();assert.equal(caption(),"0–0.2 сек");checkAxis(-.5,.5);
  // A new recording clears both ranges and zoom history.
  rect(18,.25,.1,.75,.4);checkAxis(.1,.4);
  r.element("recordButton").fire("click");await flush();r.draw();
  assert.equal(r.element("zoomButton").disabled,true);
  r.captures[1].port.onmessage({data:{type:"chunk",offset:0,samples}});
  r.element("recordButton").fire("click");r.draw();assert.equal(caption(),"0–0.1 сек");checkAxis(-.5,.5);
  const pending=harness("sound-waveform",{permissionPending:true});
  pending.element("recordButton").fire("click");pending.element("recordButton").fire("click");pending.grant();await flush();
  assert.ok(pending.events.includes("track.stop"));assert.equal(pending.captures.length,0);
  const inputs=[{kind:"audioinput",deviceId:"default",label:"iPhone Microphone"},{kind:"audioinput",deviceId:"iphone",label:"iPhone Microphone"},{kind:"audioinput",deviceId:"internal",label:"MacBook Pro Microphone"}];
  const mac=harness("sound-waveform",{platform:"MacIntel",devices:inputs,trackLabel:"MacBook Pro Microphone",
    trackSettings:{sampleRate:44100,channelCount:2,echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  await flush();mac.element("recordButton").fire("click");await flush();
  assert.equal(mac.constraints[0].audio.deviceId.exact,"internal");
  assert.equal(mac.constraints[0].audio.channelCount.ideal,1);
  assert.equal(mac.constraints[0].audio.echoCancellation,false);
  assert.equal(mac.constraints[0].audio.noiseSuppression,false);
  assert.equal(mac.constraints[0].audio.autoGainControl,false);
  assert.equal(mac.contexts[0].latencyHint,"balanced");
  assert.equal(mac.captures[0].options.processorOptions.warmupFrames,9600);
  assert.equal(mac.captures[0].options.processorOptions.chunkFrames,2048);
  assert.match(mac.element("status").textContent,/бэлдэж байна/);
  assert.match(mac.element("microphoneInfo").textContent,/MacBook Pro Microphone/);
  assert.match(mac.element("microphoneInfo").textContent,/44100 Гц/);
  assert.match(mac.element("microphoneInfo").textContent,/48000 Гц/);
  mac.captures[0].port.onmessage({data:{type:"started",channels:2}});
  assert.match(mac.element("status").textContent,/Бичиж байна/);
  mac.captures[0].port.onmessage({data:{type:"chunk",offset:0,samples}});
  mac.trackEvent("mute");mac.draw();
  assert.match(mac.element("status").textContent,/Бичлэг тасалдлаа/);
  assert.match(mac.element("microphoneInfo").textContent,/−?[-0-9.]+ dBFS/);
  assert.equal(mac.element("playButton").disabled,false);
  mac.element("microphoneSelect").fire("change",{value:"iphone"});
  mac.element("recordButton").fire("click");await flush();
  assert.equal(mac.constraints[1].audio.deviceId.exact,"iphone");
  mac.element("recordButton").fire("click");
  const safariUA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.2 Safari/605.1.15";
  const safariOpts={platform:"MacIntel",userAgent:safariUA,trackLabel:"MacBook Pro Microphone",trackSettings:{channelCount:2,sampleRate:44100}};
  const safari=harness("sound-waveform",safariOpts);
  safari.element("durationSlider").fire("input",{value:"1"});
  safari.element("recordButton").fire("click");await flush();
  assert.equal(safari.processors.length,1);assert.equal(safari.modules.length,0);assert.equal(safari.captures.length,0);
  assert.equal(safari.processors[0].size,4096);assert.equal(safari.processors[0].inputs,2);
  assert.match(safari.element("microphoneInfo").textContent,/ScriptProcessor/);
  assert.match(safari.element("status").textContent,/бэлдэж байна/);
  // Send a reproducible opposite-phase stereo stream; capture only channel 0.
  // The synthetic pre-roll has a distinct value, so WAV bytes verify its removal.
  function scriptBlock(h,index,{jump=0,rate=48000}={}){
    const node=h.processors.at(-1),n=node.size,first=index*n;
    const left=Float32Array.from({length:n},(_,j)=>first+j<9600?-.5:.25);
    const right=Float32Array.from(left,v=>-v),out=new Float32Array(n).fill(1);
    const receive=node.onaudioprocess;
    if(receive)receive({playbackTime:1+(first+jump)/48000,inputBuffer:{numberOfChannels:2,sampleRate:rate,getChannelData:i=>i===0?left:right},
      outputBuffer:{numberOfChannels:1,getChannelData:()=>out}});
    if(receive)assert.ok(out.every(v=>v===0),"compatibility output must be silent");
  }
  scriptBlock(safari,0);scriptBlock(safari,1);safari.draw();
  assert.match(safari.element("status").textContent,/бэлдэж байна/);
  scriptBlock(safari,2);safari.draw();
  assert.match(safari.element("status").textContent,/Бичиж байна/);
  for(let i=3;i<15;i++){safari.advance(86);scriptBlock(safari,i);safari.draw();}
  assert.equal(safari.element("waveCaption").textContent,"0–1 сек");
  assert.equal(safari.processors[0].onaudioprocess,null);
  assert.ok(safari.events.includes("track.stop"));assert.ok(safari.events.includes("processor.disconnect"));
  safari.element("playButton").fire("click");await flush();
  const safariWav=new DataView(safari.wavs.at(-1));
  assert.equal(safariWav.getUint32(24,true),48000);assert.equal(safariWav.getUint32(40,true),96000);
  for(let i=44;i<safariWav.byteLength;i+=2)assert.equal(safariWav.getInt16(i,true),8192);
  safari.element("playButton").fire("click");
  // Manual stop retains the already delivered, contiguous samples.
  safari.element("recordButton").fire("click");await flush();
  for(let i=0;i<4;i++)scriptBlock(safari,i);
  safari.element("recordButton").fire("click");safari.draw();
  assert.equal(safari.element("waveCaption").textContent,"0–0.14 сек");
  assert.equal(safari.processors.at(-1).onaudioprocess,null);
  // A skipped timestamp ends the take rather than compressing time.
  const interrupted=harness("sound-waveform",safariOpts);
  interrupted.element("recordButton").fire("click");await flush();
  for(let i=0;i<4;i++)scriptBlock(interrupted,i);
  scriptBlock(interrupted,4,{jump:4096});interrupted.draw();
  assert.match(interrupted.element("status").textContent,/Бичлэг тасалдлаа/);
  assert.equal(interrupted.element("waveCaption").textContent,"0–0.14 сек");
  assert.equal(interrupted.processors[0].onaudioprocess,null);
  // Safari's previous mechanism remains available for direct A/B comparison.
  const forced=harness("sound-waveform",{...safariOpts,captureQuery:"?capture=worklet"});
  forced.element("recordButton").fire("click");await flush();
  assert.equal(forced.processors.length,0);assert.equal(forced.captures.length,1);assert.equal(forced.modules.length,1);
  forced.element("recordButton").fire("click");
  const forcedScript=harness("sound-waveform",{captureQuery:"?capture=script",workletAvailable:false});
  forcedScript.element("recordButton").fire("click");await flush();
  assert.equal(forcedScript.processors.length,1);assert.equal(forcedScript.modules.length,0);
  forcedScript.element("recordButton").fire("click");
  const noScript=harness("sound-waveform",{...safariOpts,captureQuery:"?capture=script",scriptAvailable:false});
  noScript.element("recordButton").fire("click");await flush();
  assert.equal(noScript.processors.length,0);assert.equal(noScript.captures.length,0);assert.equal(noScript.constraints.length,0);
  assert.ok(noScript.events.includes("context.close"));
  // If the old API is absent, desktop Safari can still use AudioWorklet.
  const unavailable=harness("sound-waveform",{...safariOpts,scriptAvailable:false});
  unavailable.element("recordButton").fire("click");await flush();
  assert.equal(unavailable.captures.length,1);unavailable.element("recordButton").fire("click");
  const chrome=harness("sound-waveform",{...safariOpts,userAgent:"Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36"});
  chrome.element("recordButton").fire("click");await flush();
  assert.equal(chrome.captures.length,1);assert.equal(chrome.processors.length,0);chrome.element("recordButton").fire("click");
  const safariPending=harness("sound-waveform",{...safariOpts,permissionPending:true});
  safariPending.element("recordButton").fire("click");safariPending.element("recordButton").fire("click");safariPending.grant();await flush();
  assert.equal(safariPending.processors.length,0);assert.ok(safariPending.events.includes("track.stop"));
  // Phones retain the original capture timing and ordinary audio context.
  const ipad=harness("sound-waveform",{platform:"MacIntel",maxTouchPoints:5,userAgent:safariUA,trackLabel:"iPad Microphone"});
  ipad.element("recordButton").fire("click");await flush();
  assert.equal(ipad.captures[0].options.processorOptions.warmupFrames,0);
  assert.equal(ipad.captures[0].options.processorOptions.chunkFrames,1024);
  assert.equal(ipad.contexts[0].latencyHint,undefined);
  ipad.element("recordButton").fire("click");
  // An offset discontinuity must not be silently spliced into a valid take.
  const missing=harness("sound-waveform");
  missing.element("recordButton").fire("click");await flush();
  const port=missing.captures[0].port;
  port.onmessage({data:{type:"chunk",offset:0,samples}});
  port.onmessage({data:{type:"chunk",offset:samples.length+1024,samples}});
  missing.draw();assert.equal(missing.element("waveCaption").textContent,"0–0.1 сек");
  assert.match(missing.element("status").textContent,/Бичлэг тасалдлаа/);
  assert.ok(missing.events.includes("track.stop"));
  const phoneDefault=harness("sound-waveform",{platform:"MacIntel",devices:[],trackLabel:"iPhone Microphone"});
  phoneDefault.element("recordButton").fire("click");await flush();
  assert.ok(phoneDefault.events.includes("track.stop"));assert.equal(phoneDefault.captures.length,0);
  assert.match(phoneDefault.element("status").textContent,/Тохиргооноос/);
  const onlyPhone=harness("sound-waveform",{platform:"MacIntel",devices:inputs.slice(0,2)});
  await flush();onlyPhone.element("recordButton").fire("click");
  assert.equal(onlyPhone.constraints.length,0);
  const stalled=harness("sound-waveform");
  stalled.element("recordButton").fire("click");await flush();stalled.expire();
  assert.ok(stalled.events.includes("track.stop"));assert.match(stalled.element("status").textContent,/хариу өгөхгүй/);
  const late=harness("sound-waveform",{permissionPending:true});
  late.element("recordButton").fire("click");late.expire();late.grant();await flush();
  assert.ok(late.events.includes("track.stop"));assert.equal(late.captures.length,0);
  let Processor;class AudioWorkletProcessor{constructor(){this.port={messages:[],postMessage(data){this.messages.push(data);}};}}
  Function("AudioWorkletProcessor","sampleRate","registerProcessor",read("sound-waveform/microphone-worklet.js"))(AudioWorkletProcessor,8000,(_name,P)=>{Processor=P;});
  for(const duration of [1,2,3,4]){
    const processor=new Processor({processorOptions:{seconds:duration}});
    while(processor.process([[new Float32Array(128).fill(.1)]],[[new Float32Array(128)]])){}
    assert.equal(processor.port.messages.filter(m=>m.type==="chunk").reduce((n,m)=>n+m.samples.length,0),8000*duration);
  }
  const noInput=new Processor({processorOptions:{seconds:1}});
  for(let i=0;i<100;i++)assert.equal(noInput.process([[]],[[new Float32Array(128)]]),true);
  assert.equal(noInput.total,0);assert.equal(noInput.port.messages.length,0);
  // Mac pre-roll neither adds silent frames nor reduces the timed duration.
  const warmed=new Processor({processorOptions:{seconds:1,warmupFrames:1600,chunkFrames:2048}});
  const stereo=[[new Float32Array(128).fill(.25),new Float32Array(128).fill(-.25)]];
  for(let i=0;i<12;i++)assert.equal(warmed.process(stereo,[[new Float32Array(128)]]),true);
  assert.equal(warmed.total,0);assert.equal(warmed.port.messages.length,0);
  while(warmed.process(stereo,[[new Float32Array(128)]])){}
  assert.equal(warmed.total,8000);
  const chunks=warmed.port.messages.filter(m=>m.type==="chunk");
  let offset=0;
  for(const chunk of chunks){assert.equal(chunk.offset,offset);assert.ok(chunk.samples.every(v=>v===.25));offset+=chunk.samples.length;}
  assert.equal(offset,8000);
  assert.equal(warmed.port.messages[0].type,"started");
  // Missing input after capture begins ends at the last contiguous sample.
  const gap=new Processor({processorOptions:{seconds:1}});
  gap.process([[new Float32Array(128).fill(.1)]],[[new Float32Array(128)]]);
  assert.equal(gap.process([[]],[[new Float32Array(128)]]),false);
  assert.equal(gap.port.messages.at(-1).reason,"stalled");
  assert.equal(gap.port.messages.at(-1).frames,128);
  // Exercise a discontinuous AudioWorklet currentFrame explicitly.
  const frame={value:0};let TimedProcessor;
  Function("AudioWorkletProcessor","sampleRate","registerProcessor","frame",
    read("sound-waveform/microphone-worklet.js").replace(/typeof currentFrame==="number"\?currentFrame:null/,"frame.value")
  )(AudioWorkletProcessor,8000,(_n,P)=>{TimedProcessor=P;},frame);
  const discontinuous=new TimedProcessor({processorOptions:{seconds:1}});
  assert.equal(discontinuous.process(stereo,[[new Float32Array(128)]]),true);
  frame.value=256;
  assert.equal(discontinuous.process(stereo,[[new Float32Array(128)]]),false);
  assert.equal(discontinuous.port.messages.at(-1).frames,128);
  assert.equal(discontinuous.port.messages.at(-1).reason,"stalled");
  const partial=new Processor({processorOptions:{seconds:3}});partial.process([[new Float32Array(128)]],[[new Float32Array(128)]]);
  partial.port.onmessage({data:{type:"stop"}});assert.equal(partial.port.messages.find(m=>m.type==="ended").frames,128);
};
run(read,assert).then(()=>console.log("Classroom models, controls, recording lifecycle and worklet limits passed.")).catch(e=>{console.error(e);process.exitCode=1;});
