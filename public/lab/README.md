# Naran Erdem classroom sound tools

Mongolian-only classroom editions of the author's MIT-licensed Sol sound tools, adapted at [Sol b7bccf9](https://github.com/gantemur/sol/tree/b7bccf9417544f1cc0b42dbec221625e0e62b96e). The existing Sol tools are not modified.

- `index.html`: laboratory landing page.
- `sound-pitch/`: sine only, continuous tone, frequency 80–2000 Hz (log slider), volume 0–100%, initial 440 Hz and 40%. The plot is an ideal sine over 20 ms with relative amplitude proportional to volume; it is not a microphone measurement. Audio gain is limited to 0.24 before the volume fraction.
- `sound-waveform/`: initially empty, local mono microphone capture with a default limit of 3 seconds (1–4 seconds in Settings), immediate manual stop, playback and a playhead, tap/button to zoom to a 50 ms interval, drag to move the zoomed interval. Full-view display preserves minima/maxima per time bin; detail draws the samples. Vertical scale is automatic (up to ×50) by default, with manual ×1–×50 in Settings; the axis remains in normalized PCM units. The visible volume slider affects listening, not recorded data. Device microphone processing and media-volume support can vary; the display is not calibrated sound pressure.
- Both plots grow to fill the available viewport. Both tools have a link back to the landing page.

All runtime files are local to this `lab/` directory. The entire directory can be copied to another static host. Astro copies `public/lab/` to `dist/lab/` for both the existing GitHub Pages and Cloudflare Static Assets builds. No server, account, analytics, database, uploaded sound, or external library is needed. Microphone capture requires a secure origin (HTTPS or localhost), explicit permission, and AudioWorklet support. Capture stops on manual stop, duration limit, hidden page or navigation; playback stops on hiding or navigation. The recorded samples exist only in page memory and are cleared on navigation/reload. Native WAV playback uses a temporary object URL, revoked when stopped. Use low device volume for headphone listening.

## Verification

Run `node verify.cjs` in this directory for model and controller checks. Serve the directory over localhost or HTTPS to check the responsive layout, permission denial, early stop, all capture durations, playback and zoom on real Chrome and Safari devices. Repository-wide site checks/build and the existing release procedures also apply before deployment.

Copyright (c) 2026 Tsogtgerel Gantumur. See [MIT license](LICENSE). Source adaptations: Sol `sound-pitch-timbre` and `sound-waveform-spectrum` (derived from Sound Lab). No third-party samples.

### Microphone selection and live progress

The recorder's Settings includes a microphone selector. Auto prefers a labeled built-in input (including the MacBook microphone); otherwise it uses the browser's available default. A labeled iPhone/Continuity default on a Mac is not automatically selected when a known alternative is unavailable. Device names can be hidden until permission is granted; if that first default turns out to be a Continuity microphone, capture is released and the user is asked to select an input. Explicit device selection uses an exact device ID, without silently switching devices on failure. No permission is requested on page load. macOS Sound → Input can also select the built-in microphone. Recording shows preparation and a sample-based elapsed-time counter, redraws from delivered chunks, and stops on the sample limit or a bounded input-stall watchdog. A partial take can be retained if capture is interrupted.
