/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT */
/* PCM display and WAV encoding adapted from Sol's waveform and spectrum tool. */
(function(root) {
  "use strict";
  const LOCAL_SECONDS=0.05;
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  function validate(samples, sampleRate) {
    if (!(samples instanceof Float32Array || samples instanceof Float64Array) ||
        !samples.length || samples.length > 4 * 192000 + 1024 ||
        !Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
      throw new RangeError("Expected at most four seconds of finite PCM at 8–192 kHz");
    }
  }


  function localRange(samples, sampleRate, centerSeconds, seconds = LOCAL_SECONDS) {
    validate(samples, sampleRate);
    if (!Number.isFinite(centerSeconds) || !Number.isFinite(seconds) || seconds <= 0) {
      throw new RangeError("Invalid local-spectrum cursor or duration");
    }
    const length = Math.min(samples.length, Math.max(4, Math.round(seconds * sampleRate)));
    const start = clamp(Math.round(centerSeconds * sampleRate) - Math.floor(length / 2),
      0, samples.length - length);
    return { first: start, last: start + length,
      start: start / sampleRate, end: (start + length) / sampleRate,
      center: (start + length / 2) / sampleRate, seconds: length / sampleRate };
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


  const api=Object.freeze({LOCAL_SECONDS,clamp,localRange,waveformEnvelope,waveformScale,encodeWav16});
  if(typeof module==="object"&&module.exports)module.exports=api;
  root.WaveformModel=api;
})(globalThis);
