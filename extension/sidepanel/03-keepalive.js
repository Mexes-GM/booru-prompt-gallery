// sidepanel/03-keepalive.js — Background audio keep-alive against timer throttling.
//
// The queue's loops live in this side panel document. When its window loses
// focus Chrome throttles timers (~1/s, then ~1/min after ~5 min), stalling the
// queue. Chrome exempts documents playing audible audio, so while background
// generation is on we play a 10 Hz tone: inaudible, but real signal energy.
// Best-effort; it doesn't help the target tab's requestAnimationFrame. On
// Firefox this is a harmless no-op (Gecko has no audio exemption).
let keepAliveAudioCtx = null;
let keepAliveOscillator = null;
let keepAliveGain = null;

function startBackgroundAudioKeepAlive() {
  try {
    if (!keepAliveAudioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) { dlog("[KeepAlive] Web Audio API unavailable — skipping audio keep-alive."); return; }
      keepAliveAudioCtx = new AudioCtx();
    }
    // Resume succeeds only when a user gesture reached this document (the
    // settings toggle click, forwarded via postMessage).
    if (keepAliveAudioCtx.state === "suspended") {
      keepAliveAudioCtx.resume().catch(() => {});
    }
    if (!keepAliveOscillator) {
      keepAliveOscillator = keepAliveAudioCtx.createOscillator();
      keepAliveGain = keepAliveAudioCtx.createGain();
      keepAliveOscillator.frequency.value = 10; // sub-audible (below ~20 Hz)
      keepAliveGain.gain.value = 0.02;           // low but non-zero energy
      keepAliveOscillator.connect(keepAliveGain);
      keepAliveGain.connect(keepAliveAudioCtx.destination);
      keepAliveOscillator.start();
      dlog("[KeepAlive] Background audio keep-alive started (ctx state:", keepAliveAudioCtx.state, ").");
    }
  } catch (e) {
    console.warn("[KeepAlive] Failed to start audio keep-alive:", e);
  }
}

function stopBackgroundAudioKeepAlive() {
  try {
    if (keepAliveOscillator) { try { keepAliveOscillator.stop(); } catch (_) {} try { keepAliveOscillator.disconnect(); } catch (_) {} keepAliveOscillator = null; }
    if (keepAliveGain) { try { keepAliveGain.disconnect(); } catch (_) {} keepAliveGain = null; }
    if (keepAliveAudioCtx) { keepAliveAudioCtx.close().catch(() => {}); keepAliveAudioCtx = null; }
    dlog("[KeepAlive] Background audio keep-alive stopped.");
  } catch (e) {
    console.warn("[KeepAlive] Failed to stop audio keep-alive:", e);
  }
}
