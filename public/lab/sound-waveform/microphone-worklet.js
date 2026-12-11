/* SPDX-FileCopyrightText: 2026 Tsogtgerel Gantumur
 * SPDX-License-Identifier: MIT
 *
 * Short, bounded mono PCM capture. Audio is never routed to the speakers.
 */
"use strict";

class SolShortMicProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const requested = Number(options.processorOptions?.seconds);
    const seconds = Number.isInteger(requested) && requested >= 1 && requested <= 4 ? requested : 3;
    this.limit = Math.round(sampleRate * seconds);
    this.total = 0;
    // Allow the desktop microphone route to settle before the timed take.
    const warmup=Number(options.processorOptions?.warmupFrames);
    this.warmupLimit=Number.isFinite(warmup)?Math.max(0,Math.min(Math.round(warmup),Math.round(sampleRate*.5))):0;
    this.warmup=this.warmupLimit;
    const frames=Number(options.processorOptions?.chunkFrames);
    this.chunk = new Float32Array(Number.isInteger(frames)&&frames>=256&&frames<=4096?frames:1024);
    this.used = 0;
    this.nextFrame=null;
    this.finished = false;
    this.port.onmessage = event => {
      if (event.data?.type === "stop") this.finish("manual");
    };
  }

  flush() {
    if (!this.used) return;
    const chunk = this.chunk.slice(0, this.used);
    this.port.postMessage({ type: "chunk", offset: this.total-this.used, samples: chunk }, [chunk.buffer]);
    this.used = 0;
  }

  finish(reason) {
    if (this.finished) return;
    this.finished = true;
    this.flush();
    this.port.postMessage({ type: "ended", reason, frames: this.total, sampleRate });
  }

  process(inputs, outputs) {
    // A silent connected output keeps the Web Audio graph scheduled on WebKit.
    for (const output of outputs) for (const channel of output) channel.fill(0);
    if (this.finished) return false;
    const channels = inputs[0] || [];
    // Prefer the negotiated mono stream. If a device nevertheless supplies
    // several channels, record channel 0 without phase-cancelling a mix.
    // Never concatenate across a known input gap.
    const input=channels[0],count=input?.length||0;
    const at=typeof currentFrame==="number"?currentFrame:null;
    const gap=at!==null&&this.nextFrame!==null&&at!==this.nextFrame;
    if(!count||gap){
      if(this.total){this.finish("stalled");return false;}
      this.warmup=this.warmupLimit;
      this.nextFrame=null;
      if(!count)return true;
    }
    this.nextFrame=at===null?null:at+count;
    const skip=Math.min(count,this.warmup);
    this.warmup-=skip;
    if(skip===count)return true;
    if(!this.total)this.port.postMessage({type:"started",channels:channels.length,sampleRate});
    for(let frame=skip;frame<count&&this.total<this.limit;frame++){
      const value=input[frame];
      if(!Number.isFinite(value)){this.finish("stalled");return false;}
      this.chunk[this.used++]=value;
      this.total++;
      if(this.used===this.chunk.length)this.flush();
    }
    if (this.total >= this.limit) this.finish("limit");
    return !this.finished;
  }
}

registerProcessor("sol-short-mic", SolShortMicProcessor);
