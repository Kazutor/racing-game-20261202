// All sound is synthesised with WebAudio: no audio files, no network. The engine is two
// detuned oscillators whose pitch follows speed; skids are filtered noise; the countdown,
// lap chime, nitro whoosh and finish fanfare are short envelopes. Everything is guarded:
// a browser with no audio just plays silent.

export function createAudio() {
  let ctx = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let skidSrc = null;
  let skidGain = null;
  let skidFilter = null;
  let enabled = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: saw + square, one octave apart, through a lowpass.
      engineOsc1 = ctx.createOscillator();
      engineOsc1.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc1.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc1.start();
      engineOsc2.start();
      // Skid: looped noise through a bandpass.
      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      skidSrc = ctx.createBufferSource();
      skidSrc.buffer = buf;
      skidSrc.loop = true;
      skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1100;
      skidFilter.Q.value = 1.2;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(master);
      skidSrc.start();
      enabled = true;
      return true;
    } catch {
      return false;
    }
  }

  function resume() {
    if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function beep(freq, at, dur, type, vol) {
    if (!ensure()) return;
    try {
      const osc = ctx.createOscillator();
      osc.type = type || 'sine';
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const t0 = ctx.currentTime + at;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol || 0.25, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch { /* silent */ }
  }

  return {
    /** Call on the first user gesture; also safe to call every frame. */
    unlock() {
      resume();
    },
    /** Continuous engine hum + skid, from the player's speed and drift state. */
    engine(speedRatio, drifting, offTrack, boosting) {
      if (!enabled || !ctx) return;
      try {
        const t = ctx.currentTime;
        const rpm = 55 + speedRatio * 165 + (boosting ? 30 : 0);
        engineOsc1.frequency.setTargetAtTime(rpm, t, 0.06);
        engineOsc2.frequency.setTargetAtTime(rpm * 0.5, t, 0.06);
        engineFilter.frequency.setTargetAtTime(500 + speedRatio * 2200, t, 0.1);
        engineGain.gain.setTargetAtTime(0.05 + speedRatio * 0.075, t, 0.08);
        const skid = drifting || offTrack ? 0.12 : 0;
        skidGain.gain.setTargetAtTime(skid, t, 0.05);
      } catch { /* silent */ }
    },
    engineOff() {
      if (!enabled || !ctx) return;
      try {
        engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        skidGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      } catch { /* silent */ }
    },
    countBeep(final) {
      beep(final ? 880 : 440, 0, final ? 0.5 : 0.18, 'square', 0.2);
    },
    lapChime() {
      beep(660, 0, 0.14, 'sine', 0.25);
      beep(880, 0.12, 0.22, 'sine', 0.25);
    },
    nitro() {
      if (!ensure()) return;
      try {
        const len = ctx.sampleRate * 0.6;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(400, ctx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(3200, ctx.currentTime + 0.5);
        const gain = ctx.createGain();
        gain.gain.value = 0.3;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start();
      } catch { /* silent */ }
    },
    scrape() {
      beep(180, 0, 0.12, 'sawtooth', 0.12);
    },
    fanfare() {
      const notes = [523, 659, 784, 1047];
      notes.forEach((f, i) => beep(f, i * 0.16, 0.3, 'triangle', 0.28));
    },
  };
}
