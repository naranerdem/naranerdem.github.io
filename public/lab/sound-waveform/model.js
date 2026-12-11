/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT */
/* PCM display and WAV encoding adapted from Sol's waveform and spectrum tool. */
(function(root) {
  "use strict";
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  function validate(samples, sampleRate) {
    if (!(samples instanceof Float32Array || samples instanceof Float64Array) ||
        !samples.length || samples.length > 4 * 192000 + 1024 ||
        !Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
      throw new RangeError("Expected at most four seconds of finite PCM at 8–192 kHz");
    }
  }


  // Views are half-open intervals of original PCM frame indices. This
  // keeps nested selections and zoom limits exact at every sample rate.
  function boundedView(total, first, length) {
    if (!Number.isInteger(total) || total<1 || !Number.isFinite(first) ||
        !Number.isFinite(length) || length<=0) throw new RangeError("Invalid waveform interval");
    const n=clamp(Math.round(length),Math.min(16,total),total);
    const start=clamp(Math.round(first),0,total-n);
    return {first:start,last:start+n};
  }
  function selectionView(total, view, a, b) {
    const span=view.last-view.first;
    const lo=view.first+span*clamp(Math.min(a,b),0,1);
    const hi=view.first+span*clamp(Math.max(a,b),0,1);
    const n=clamp(Math.ceil(hi)-Math.floor(lo),Math.min(16,total),total);
    return boundedView(total,(lo+hi-n)/2,n);
  }
  // Vertical screen fractions run downward from the actual upper axis
  // bound. Keep asymmetric intervals in original PCM amplitude units.
  function amplitudeSelection(range, a, b) {
    const {min,max}=range, span=max-min;
    if(!Number.isFinite(min)||!Number.isFinite(max)||!(span>0)||
        !Number.isFinite(a)||!Number.isFinite(b))throw new RangeError("Invalid amplitude selection");
    const top=clamp(Math.min(a,b),0,1), bottom=clamp(Math.max(a,b),0,1);
    const lo=bottom===1?min:max-bottom*span;
    const hi=top===0?max:max-top*span;
    const minSpan=Math.min(1e-5,span);
    if(hi-lo>=minSpan)return {min:lo,max:hi};
    if(minSpan===span)return {min,max};
    const lower=clamp((lo+hi-minSpan)/2,min,max-minSpan);
    return {min:lower,max:lower+minSpan};
  }
  function zoomView(total, view, anchor, factor, target=anchor) {
    if(!Number.isFinite(factor)||factor<=0)throw new RangeError("Invalid zoom factor");
    const oldLength=view.last-view.first;
    const length=clamp(Math.round(oldLength/factor),Math.min(16,total),total);
    const point=view.first+clamp(anchor,0,1)*oldLength;
    return boundedView(total,point-clamp(target,0,1)*length,length);
  }
  function panView(total,view,delta) {
    return boundedView(total,view.first+delta,view.last-view.first);
  }

  function waveformEnvelope(samples, sampleRate, startSeconds, endSeconds, width) {
    validate(samples, sampleRate);
    if (!Number.isInteger(width) || width < 1 || width > 4096 ||
        !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) ||
        startSeconds < 0 || endSeconds > samples.length / sampleRate || startSeconds >= endSeconds) {
      throw new RangeError("Invalid waveform view");
    }
    const first = Math.floor(startSeconds * sampleRate);
    const last = Math.min(samples.length, Math.ceil(endSeconds * sampleRate));
    return envelopeFrames(samples, first, last, width);
  }

  function envelopeFrames(samples, first, last, width) {
    if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last>samples.length||first>=last||
        !Number.isInteger(width)||width<1||width>4096)throw new RangeError("Invalid waveform frame interval");
    const minima = new Float32Array(width), maxima = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      const from = first + Math.floor((last - first) * x / width);
      const to = Math.min(last, Math.max(from + 1, first + Math.ceil((last - first) * (x + 1) / width)));
      let min = Infinity, max = -Infinity;
      for (let j = from; j < to; j++) { min = Math.min(min, samples[j]); max = Math.max(max, samples[j]); }
      minima[x] = Number.isFinite(min) ? min : 0;
      maxima[x] = Number.isFinite(max) ? max : 0;
    }
    return { minima, maxima };
  }

  // The plotted unit is normalized PCM amplitude. Automatic scaling leaves
  // headroom, but caps amplification so near-silence is not shown as full scale.
  function waveformScale(peak, choice = "auto") {
    if (!Number.isFinite(peak) || peak < 0 || peak > 1.001) throw new RangeError("Invalid PCM peak");
    if (choice === "auto") return clamp(0.9 / Math.max(peak, 1e-6), 1, 50);
    const manual = Number(choice);
    if (!Number.isInteger(manual) || manual < 1 || manual > 50) {
      throw new RangeError("Invalid vertical waveform scale");
    }
    return manual;
  }

  // A small mono PCM WAV works through the native media element, avoiding a
  // second Web Audio context just to listen to the captured/generated sample.
  function encodeWav16(samples, sampleRate) {
    validate(samples, sampleRate);
    const frames = samples.length;
    const dataBytes = frames * 2;
    const bytes = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(bytes);
    const tag = (offset, label) => {
      for (let i = 0; i < label.length; i++) view.setUint8(offset + i, label.charCodeAt(i));
    };
    tag(0, "RIFF"); view.setUint32(4, 36 + dataBytes, true); tag(8, "WAVE");
    tag(12, "fmt "); view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); view.setUint16(22, 1, true); // PCM, mono
    view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    tag(36, "data"); view.setUint32(40, dataBytes, true);
    for (let i = 0; i < frames; i++) {
      const value = Number.isFinite(samples[i]) ? clamp(samples[i], -1, 1) : 0;
      view.setInt16(44 + i * 2, Math.round(value < 0 ? value * 32768 : value * 32767), true);
    }
    return bytes;
  }


  const api=Object.freeze({clamp,boundedView,selectionView,amplitudeSelection,zoomView,panView,envelopeFrames,waveformEnvelope,waveformScale,encodeWav16});
  if(typeof module==="object"&&module.exports)module.exports=api;
  root.WaveformModel=api;
})(globalThis);
