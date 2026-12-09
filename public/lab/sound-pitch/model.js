/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT */
/* Sine-only model adapted from Sol's pitch and timbre tool. */
(function(root) {
  "use strict";
  const MIN_HZ = 80;
  const MAX_HZ = 2000;

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }


  function sampleWave(cycles) {
    return Math.sin(2 * Math.PI * cycles);
  }
  function sliderToFrequency(position) {
    return MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, clamp(Number(position), 0, 1000) / 1000);
  }

  function frequencyToSlider(hz) {
    if (!Number.isFinite(hz) || hz <= 0) throw new RangeError("Invalid frequency");
    return 1000 * Math.log(clamp(hz, MIN_HZ, MAX_HZ) / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ);
  }


  const api = Object.freeze({MIN_HZ, MAX_HZ, sampleWave, sliderToFrequency, frequencyToSlider});
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PitchModel = api;
})(globalThis);
