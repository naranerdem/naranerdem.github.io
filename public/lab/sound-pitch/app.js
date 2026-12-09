/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT */
/* Continuous sine oscillator adapted from Sol. */
(() => {
  "use strict";
  const model = window.PitchModel;
  const $ = id => document.getElementById(id);
  const state = {frequency: 440, volume: 40, error: "", errorDetail: ""};
  const engine = {
    context: null, oscillator: null, gain: null, playing: false, starting: false,
    generation: 0, resumeTimeout: null
  };

  const AUDIO_GAIN = 0.24;
  const strings = {play: "▶ Сонсох", stop: "■ Зогсоох",
    unsupported: "Энэ хөтөч авиа тоглуулах боломжгүй.",
    blocked: "Авиа эхэлсэнгүй. Дахин оролдоно уу."};
  const translation = key => strings[key];
  function renderControls() {
    const active = engine.playing || engine.starting;
    $("playButton").textContent = translation(active ? "stop" : "play");
    $("playButton").setAttribute("aria-pressed", String(active));
    $("frequencyReadout").textContent = Math.round(state.frequency) + " Гц";
    $("volumeReadout").textContent = state.volume + "%";
    $("periodReadout").textContent = "T = " + Number((1000/state.frequency).toFixed(2)) + " мсек";
    $("audioStatus").textContent = state.error ? translation(state.error) +
      (state.errorDetail ? " [" + state.errorDetail + "]" : "") : "";
  }
  function failSound(ticket, error) {
    if (ticket !== engine.generation) return;
    const context = engine.context;
    stopSound(true);
    engine.context = null; // Retry on a fresh context after a failed or interrupted start.
    if (context && context.state !== "closed") context.close().catch(() => {});
    state.error = error?.message === "unsupported" ? "unsupported" : "blocked";
    state.errorDetail = state.error === "unsupported" ? "" :
      (error?.name && error.name !== "Error" ? error.name : error?.message || "unknown");
    renderControls();
  }

  function startSound() {
    const ticket = ++engine.generation;
    engine.starting = true;
    state.error = ""; state.errorDetail = "";
    renderControls();
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("unsupported");
      if (!engine.context || engine.context.state === "closed") engine.context = new AudioContextClass();
      const context = engine.context, now = context.currentTime;
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(state.frequency, now);
      gain.gain.setValueAtTime(0, now);
      gain.gain.setTargetAtTime(AUDIO_GAIN * state.volume / 100, now, 0.016);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        if (engine.oscillator === oscillator) {
          engine.oscillator = null;
          engine.gain = null;
          engine.playing = false;
          renderControls();
        }
      };
      engine.oscillator = oscillator;
      engine.gain = gain;
      // Connect, start and request resume synchronously in the button's click
      // event. Safari may lose transient user activation across an await.
      oscillator.start(now);
      const resuming = context.state === "running" ? Promise.resolve() : context.resume();
      engine.resumeTimeout = setTimeout(() => {
        if (ticket !== engine.generation) return;
        if (context.state !== "running") failSound(ticket, new Error("audio context " + context.state));
        else {
          // A browser may have made audio active without settling resume().
          engine.resumeTimeout = null;
          engine.starting = false;
          engine.playing = true;
          renderControls();
        }
      }, 2000);
      Promise.resolve(resuming).then(() => {
        if (ticket !== engine.generation) return;
        if (context.state !== "running") {
          failSound(ticket, new Error("audio context " + context.state));
          return;
        }
        clearTimeout(engine.resumeTimeout);
        engine.resumeTimeout = null;
        engine.starting = false;
        engine.playing = true;
        renderControls();
      }).catch(error => failSound(ticket, error));
    } catch (error) {
      failSound(ticket, error);
    }
  }

  function stopSound(immediate = false) {
    engine.generation++;
    clearTimeout(engine.resumeTimeout);
    engine.resumeTimeout = null;
    engine.starting = false;
    engine.playing = false;
    const oscillator = engine.oscillator, gain = engine.gain;
    engine.oscillator = null;
    engine.gain = null;
    if (oscillator && gain && engine.context) {
      const now = engine.context.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        if (immediate) gain.gain.setValueAtTime(0, now);
        else gain.gain.setTargetAtTime(0, now, 0.012);
      } catch (_) { /* Context may already have been interrupted or closed. */ }
      try { oscillator.stop(now + (immediate ? 0.001 : 0.09)); } catch (_) { /* already stopped */ }
    }
    renderControls();
  }

  function updateAudio() {
    if (!engine.context || !engine.oscillator || !engine.gain) return;
    const now = engine.context.currentTime;
    engine.oscillator.frequency.setTargetAtTime(state.frequency, now, 0.012);
    engine.gain.gain.setTargetAtTime(AUDIO_GAIN * state.volume / 100, now, 0.016);
  }


  function drawWave() {
    const canvas = $("waveCanvas"), rect = canvas.getBoundingClientRect();
    const width = Math.max(100, rect.width), height = Math.max(100, rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(width*dpr), h = Math.round(height*dpr);
    if (canvas.width !== w || canvas.height !== h) {canvas.width=w; canvas.height=h;}
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,width,height);
    const left = 12, right = width-12, top = 12, bottom = height-28;
    const span = right-left, mid = (top+bottom)/2, duration = 0.020;
    ctx.lineWidth=1; ctx.strokeStyle="#35414c";
    for(let i=0;i<=4;i++) { const y=top+(bottom-top)*i/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke(); }
    const amplitude = (bottom-top)*0.46*state.volume/100;
    const points=Math.max(480, Math.min(2400, Math.ceil(width*2)));
    ctx.beginPath(); ctx.lineWidth=2; ctx.strokeStyle="#f1ce70";
    for(let i=0;i<=points;i++) {
      const fraction=i/points, x=left+span*fraction,
        y=mid-amplitude*model.sampleWave(duration*state.frequency*fraction);
      if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.stroke();ctx.font="12px system-ui, sans-serif";ctx.fillStyle="#b7c4d1";
    for(let i=0;i<=4;i++){ctx.textAlign=i===0?"left":i===4?"right":"center";
      ctx.fillText(i*5+" мсек",left+span*i/4,height-7);}
  }
  let scheduled = false;
  function requestDraw(){if(scheduled)return;scheduled=true;window.requestAnimationFrame(()=>{scheduled=false;drawWave();});}
  $("playButton").addEventListener("click", () => {
    if (engine.playing || engine.starting) {
      const wasStarting = engine.starting;
      stopSound(wasStarting);
      if (wasStarting && engine.context) {
        const context = engine.context;
        engine.context = null;
        context.close().catch(() => {}); // Do not retain a suspended context after cancellation.
      }
    } else startSound();
  });

  $("frequencySlider").value=String(Math.round(model.frequencyToSlider(state.frequency)));
  $("frequencySlider").addEventListener("input",event=>{state.frequency=model.sliderToFrequency(event.target.value);updateAudio();renderControls();requestDraw();});
  $("volumeSlider").addEventListener("input",event=>{state.volume=Math.min(100,Math.max(0,Number(event.target.value)));updateAudio();renderControls();requestDraw();});
  function leave(){stopSound(true);const context=engine.context;engine.context=null;if(context&&context.state!=="closed")context.close().catch(()=>{});}
  document.addEventListener("visibilitychange",()=>{if(document.hidden)leave();});
  window.addEventListener("pagehide",leave);
  window.addEventListener("resize",requestDraw);
  if(window.ResizeObserver)new window.ResizeObserver(requestDraw).observe($("waveCanvas"));
  renderControls();requestDraw();
})();
