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
  assert.equal(wave.localRange(samples,48000,.1).seconds,.05);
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
  function harness(kind,{permissionPending=false}={}){
    const elements=new Map(),frames=[],timers=new Map(),events=[],media=[],captures=[];
    let next=0,grant;
    const ctx2d=Object.fromEntries(["setTransform","clearRect","beginPath","moveTo","lineTo","stroke","fillText","save","rect","clip","restore"].map(k=>[k,()=>{}]));
    const element=id=>{
      if(!elements.has(id)){
        const listeners=new Map();
        elements.set(id,{textContent:"",disabled:false,value:"",width:0,height:0,
          addEventListener(k,f){listeners.set(k,f);},
          fire(k,params={}){assert.ok(listeners.has(k),id+" "+k);if(params.value!==undefined)this.value=params.value;return listeners.get(k)({target:this,type:k,detail:1,button:0,isPrimary:true,...params});},
          setAttribute(){},setPointerCapture(){},getContext(){return ctx2d;},getBoundingClientRect(){return {width:600,height:420,left:0};}
        });
      }return elements.get(id);
    };
    const track={stop(){events.push("track.stop");},addEventListener(){}},stream={getTracks(){return[track];},getAudioTracks(){return[track];}};
    const param=()=>({setValueAtTime(){},setTargetAtTime(){},cancelScheduledValues(){}});
    class AudioContext{
      constructor(){this.sampleRate=48000;this.currentTime=0;this.state="suspended";this.destination={};this.audioWorklet={addModule:async()=>{}};}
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
    const document={getElementById:element,addEventListener(){},createElement(name){assert.equal(name,"audio");
      const a={currentTime:0,volume:1,play(){events.push("audio.play");return Promise.resolve();},pause(){events.push("audio.pause");},removeAttribute(){},load(){}};
      media.push(a);return a;}};
    const raf=f=>frames.push(f), timer=f=>{const i=++next;timers.set(i,f);return i;},clear=i=>timers.delete(i);
    const window={PitchModel:pitch,WaveformModel:wave,AudioContext,AudioWorkletNode,devicePixelRatio:1,requestAnimationFrame:raf,addEventListener(){}};
    const navigator={mediaDevices:{getUserMedia(){events.push("mic.permission");return permissionPending?new Promise(r=>{grant=r;}):Promise.resolve(stream);}}};
    const URL={createObjectURL(){return "blob:test";},revokeObjectURL(){events.push("url.revoke");}};
    Function("window","document","navigator","AudioWorkletNode","URL","Blob","requestAnimationFrame","setInterval","clearInterval","setTimeout","clearTimeout",read(kind+"/app.js"))(window,document,navigator,AudioWorkletNode,URL,globalThis.Blob||function(){},raf,timer,clear,timer,clear);
    const draw=()=>{for(const f of frames.splice(0))f();};
    return {element,draw,events,captures,media,grant:()=>grant(stream),tick(seconds){for(const a of media)a.currentTime=seconds;for(const f of [...timers.values()])f();draw();}};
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
  r.captures[0].port.onmessage({data:{type:"chunk",samples}});
  r.element("recordButton").fire("pointerdown");r.element("recordButton").fire("click");
  assert.ok(r.events.includes("track.stop"));assert.equal(r.events.filter(e=>e==="mic.permission").length,1);
  assert.match(r.element("status").textContent,/0\.1 сек/);assert.equal(r.element("playButton").disabled,false);
  r.draw();r.element("zoomButton").fire("click");r.draw();assert.match(r.element("waveHint").textContent,/Чирж/);
  r.element("zoomButton").fire("click");r.draw();r.element("playButton").fire("click");await flush();
  r.element("volumeSlider").fire("input",{value:"25"});assert.equal(r.media[0].volume,.25);
  r.media[0].currentTime=.07;r.tick(.07);
  assert.match(r.element("waveCaption").textContent,/0\.07 сек/);
  r.element("playButton").fire("click");assert.ok(r.events.includes("url.revoke"));
  const pending=harness("sound-waveform",{permissionPending:true});
  pending.element("recordButton").fire("click");pending.element("recordButton").fire("click");pending.grant();await flush();
  assert.ok(pending.events.includes("track.stop"));assert.equal(pending.captures.length,0);
  let Processor;class AudioWorkletProcessor{constructor(){this.port={messages:[],postMessage(data){this.messages.push(data);}};}}
  Function("AudioWorkletProcessor","sampleRate","registerProcessor",read("sound-waveform/microphone-worklet.js"))(AudioWorkletProcessor,8000,(_name,P)=>{Processor=P;});
  for(const duration of [1,2,3,4]){
    const processor=new Processor({processorOptions:{seconds:duration}});
    while(processor.process([[new Float32Array(128).fill(.1)]],[[new Float32Array(128)]])){}
    assert.equal(processor.port.messages.filter(m=>m.type==="chunk").reduce((n,m)=>n+m.samples.length,0),8000*duration);
  }
  const partial=new Processor({processorOptions:{seconds:3}});partial.process([[new Float32Array(128)]],[[new Float32Array(128)]]);
  partial.port.onmessage({data:{type:"stop"}});assert.equal(partial.port.messages.find(m=>m.type==="ended").frames,128);
};
run(read,assert).then(()=>console.log("Classroom models, controls, recording lifecycle and worklet limits passed.")).catch(e=>{console.error(e);process.exitCode=1;});
