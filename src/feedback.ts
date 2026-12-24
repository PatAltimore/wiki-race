const KEY = "wikirace.sound";

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSound(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* session only */
  }
  syncMusic();
}

let ctx: AudioContext | undefined;

function audio(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function beep(freqs: number[], durMs: number, type: OscillatorType = "sine", gain = 0.12): void {
  if (!soundOn()) return;
  try {
    // Created lazily inside a tap, which satisfies mobile autoplay rules.
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime;
    freqs.forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = type;
      o.frequency.value = f;
      const start = t0 + (i * durMs) / 1000;
      g.gain.setValueAtTime(gain, start);
      g.gain.exponentialRampToValueAtTime(0.0001, start + durMs / 1000);
      o.connect(g).connect(ctx!.destination);
      o.start(start);
      o.stop(start + durMs / 1000);
    });
  } catch {
    /* audio unavailable */
  }
}

let tapSwitch: HTMLLabelElement | undefined;

/**
 * iOS Safari has no navigator.vibrate, but since iOS 17.4 toggling a native
 * <input type="checkbox" switch> gives a light haptic tap. So on iPhones we flip a hidden
 * one. It only fires for taps the user just made, and Apple doesn't document it.
 */
function iosTap(): void {
  try {
    if (!tapSwitch) {
      tapSwitch = document.createElement("label");
      tapSwitch.setAttribute("aria-hidden", "true");
      tapSwitch.style.cssText = "position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none;";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.setAttribute("switch", "");
      tapSwitch.append(box);
      document.body.append(tapSwitch);
    }
    tapSwitch.click();
  } catch {
    /* no haptics here */
  }
}

function vibrate(pattern: number | number[]): void {
  if (!soundOn()) return;
  try {
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern); // Android
      return;
    }
  } catch {
    /* ignore */
  }
  // No Vibration API (iPhone): one tap per vibration pulse, spaced like the pattern.
  const pulses = Array.isArray(pattern) ? pattern.filter((_, i) => i % 2 === 0) : [pattern];
  const gaps = Array.isArray(pattern) ? pattern.filter((_, i) => i % 2 === 1) : [];
  let at = 0;
  pulses.forEach((p, i) => {
    window.setTimeout(iosTap, at);
    at += p + (gaps[i] ?? 0);
  });
}

export function correctFeedback(): void {
  beep([660, 880, 1175], 110);
  vibrate(30);
}

export function wrongFeedback(): void {
  beep([180], 220, "square", 0.08);
  vibrate([25, 40, 25]);
}

export function tickFeedback(): void {
  beep([520], 90, "triangle", 0.1);
  vibrate(10);
}

export function goFeedback(): void {
  beep([784, 1047], 120, "triangle", 0.12);
  vibrate(25);
}

export function winFeedback(): void {
  beep([523, 659, 784, 1047], 90, "triangle", 0.1);
}

/** Someone joined the room. */
export function joinFeedback(): void {
  beep([440, 660], 80, "sine", 0.09);
}

/** A rival found the answer: a quiet ping, so it adds pressure without drowning out play. */
export function rivalFeedback(): void {
  beep([988], 130, "sine", 0.07);
  vibrate(15);
}

/** One tick per second in the last seconds of a round. */
export function lowTimeFeedback(): void {
  beep([880], 60, "square", 0.05);
}

/** The round ended and you didn't find it. */
export function missFeedback(): void {
  beep([392, 330, 262], 130, "triangle", 0.09);
}

/** End of a race: a fanfare for the winner, a softer chime for everyone else. */
export function fanfareFeedback(won: boolean): void {
  if (won) beep([523, 659, 784, 659, 784, 1047], 120, "triangle", 0.11);
  else beep([523, 659, 784], 140, "sine", 0.09);
  vibrate(won ? [40, 40, 80] : 30);
}

// ---------------------------------------------------------------- music
// Original loops synthesised with Web Audio (no audio files). They follow the same on/off
// switch as the sound effects.

export type Track = "lobby" | "board" | "final" | "scroll";

interface Chord {
  root: number; // MIDI note
  minor?: boolean;
}
interface Spec {
  bpm: number;
  chords: Chord[]; // one per bar, 16 sixteenth-note steps each
  arp?: { type: OscillatorType; gain: number; tones: number[]; every: number; len: number };
  bass: { steps: number[]; gain: number };
  kick?: number[];
  hat?: number[];
  pad?: number;
  lead: [step: number, semis: number, len: number][][]; // per bar: [step, semitones above chord root, length in steps]
  leadGain: number;
}

const SPECS: Record<Track, Spec> = {
  // Warm and unhurried while friends gather.
  lobby: {
    bpm: 92,
    chords: [{ root: 57, minor: true }, { root: 53 }, { root: 60 }, { root: 55 }],
    arp: { type: "triangle", gain: 0.05, tones: [0, 2, 1, 3, 2, 3, 1, 2], every: 2, len: 2.5 },
    bass: { steps: [0, 8], gain: 0.09 },
    pad: 0.028,
    lead: [[[0, 12, 6], [8, 16, 4]], [[0, 12, 4], [6, 9, 6]], [[0, 16, 6], [10, 14, 4]], [[0, 14, 6], [8, 11, 6]]],
    leadGain: 0.045,
  },
  // Bouncy and quick: only a few seconds of the leaderboard, so it gets going at once.
  board: {
    bpm: 124,
    chords: [{ root: 60 }, { root: 55 }, { root: 57, minor: true }, { root: 53 }],
    arp: { type: "square", gain: 0.022, tones: [0, 1, 2, 1, 3, 2, 1, 2], every: 2, len: 1 },
    bass: { steps: [0, 3, 6, 8, 11, 14], gain: 0.1 },
    kick: [0, 4, 8, 12],
    hat: [2, 6, 10, 14],
    lead: [[[0, 12, 2], [3, 16, 2], [6, 19, 4], [12, 16, 2]], [[0, 14, 2], [3, 19, 2], [6, 23, 4], [12, 19, 2]], [[0, 12, 2], [3, 15, 2], [6, 19, 4], [12, 15, 2]], [[0, 12, 2], [3, 17, 2], [6, 21, 4], [12, 17, 2]]],
    leadGain: 0.05,
  },
  // Driving and curious while the images scroll past.
  scroll: {
    bpm: 132,
    chords: [{ root: 57, minor: true }, { root: 53 }, { root: 60 }, { root: 55 }],
    arp: { type: "square", gain: 0.02, tones: [0, 2, 1, 3, 2, 1, 3, 2], every: 1, len: 1 },
    bass: { steps: [0, 2, 4, 6, 8, 10, 12, 14], gain: 0.085 },
    kick: [0, 4, 8, 12],
    hat: [2, 6, 10, 14],
    lead: [[[0, 12, 4], [6, 15, 2], [8, 19, 6]], [[0, 12, 4], [6, 16, 2], [8, 21, 6]], [[0, 16, 4], [6, 19, 2], [8, 24, 6]], [[0, 14, 4], [6, 19, 2], [8, 23, 6]]],
    leadGain: 0.045,
  },
  // Triumphant and a little slower.
  final: {
    bpm: 100,
    chords: [{ root: 60 }, { root: 55 }, { root: 57, minor: true }, { root: 53 }],
    arp: { type: "triangle", gain: 0.045, tones: [0, 1, 2, 3, 2, 1, 2, 3], every: 2, len: 2 },
    bass: { steps: [0, 6, 8, 14], gain: 0.1 },
    kick: [0, 8],
    pad: 0.035,
    lead: [[[0, 12, 4], [4, 16, 4], [8, 19, 8]], [[0, 19, 4], [4, 23, 4], [8, 26, 8]], [[0, 24, 4], [4, 19, 4], [8, 16, 8]], [[0, 17, 4], [4, 21, 4], [8, 24, 8]]],
    leadGain: 0.06,
  },
};

let want: Track | undefined; // what should be playing, whether or not sound is currently on
let playing: Track | undefined;
let master: GainNode | undefined;
let timer = 0;
let nextTime = 0;
let stepNo = 0;
let noiseBuf: AudioBuffer | undefined;
let unlockBound = false;

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

function tone(c: AudioContext, f: number, t: number, dur: number, type: OscillatorType, gain: number): void {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, dur));
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + Math.max(0.05, dur) + 0.02);
}

function scheduleStep(c: AudioContext, spec: Spec, step: number, t: number): void {
  const sixteenth = 60 / spec.bpm / 4;
  const bar = Math.floor(step / 16) % spec.chords.length;
  const s = step % 16;
  const ch = spec.chords[bar];
  const third = ch.minor ? 3 : 4;
  const tones = [0, third, 7, 12];
  const root = ch.root;
  if (spec.pad && s === 0) for (const k of [0, third, 7]) tone(c, hz(root + k), t, sixteenth * 15, "sine", spec.pad);
  if (spec.arp && s % spec.arp.every === 0) {
    const idx = spec.arp.tones[(s / spec.arp.every) % spec.arp.tones.length];
    tone(c, hz(root + 12 + tones[idx]), t, sixteenth * spec.arp.len, spec.arp.type, spec.arp.gain);
  }
  if (spec.bass.steps.includes(s)) tone(c, hz(root - 24 + (s === 8 || s === 14 ? 7 : 0)), t, sixteenth * 3, "triangle", spec.bass.gain);
  if (spec.kick?.includes(s)) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(master!);
    o.start(t);
    o.stop(t + 0.2);
  }
  if (spec.hat?.includes(s)) {
    noiseBuf ??= (() => {
      const b = c.createBuffer(1, c.sampleRate * 0.1, c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return b;
    })();
    const n = c.createBufferSource();
    const hp = c.createBiquadFilter();
    const g = c.createGain();
    n.buffer = noiseBuf;
    hp.type = "highpass";
    hp.frequency.value = 7000;
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    n.connect(hp).connect(g).connect(master!);
    n.start(t);
    n.stop(t + 0.1);
  }
  for (const [st, semis, len] of spec.lead[bar] ?? []) {
    if (st === s) tone(c, hz(root + 12 + semis), t, sixteenth * len * 0.95, "sine", spec.leadGain);
  }
}

function pump(): void {
  if (!playing || !ctx || !master) return;
  if (ctx.state === "suspended") void ctx.resume();
  const spec = SPECS[playing];
  const sixteenth = 60 / spec.bpm / 4;
  if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05; // after a stall, don't play catch-up
  while (nextTime < ctx.currentTime + 0.35) {
    scheduleStep(ctx, spec, stepNo, nextTime);
    nextTime += sixteenth;
    stepNo++;
  }
}

function halt(): void {
  window.clearInterval(timer);
  timer = 0;
  const m = master;
  const c = ctx;
  if (m && c) {
    try {
      m.gain.cancelScheduledValues(c.currentTime);
      m.gain.setValueAtTime(m.gain.value, c.currentTime);
      m.gain.linearRampToValueAtTime(0.0001, c.currentTime + 0.35);
      window.setTimeout(() => m.disconnect(), 450);
    } catch {
      /* ignore */
    }
  }
  master = undefined;
  playing = undefined;
}

/** Make the music match the wish and the sound switch. */
function syncMusic(): void {
  if (!want || !soundOn()) {
    if (playing) halt();
    return;
  }
  if (playing === want) return;
  try {
    if (playing) halt();
    const c = audio();
    master = c.createGain();
    master.gain.setValueAtTime(0.0001, c.currentTime);
    master.gain.linearRampToValueAtTime(0.8, c.currentTime + 0.8); // fade in
    master.connect(c.destination);
    playing = want;
    stepNo = 0;
    nextTime = c.currentTime + 0.1;
    pump();
    timer = window.setInterval(pump, 120);
    if (!unlockBound) {
      unlockBound = true;
      // Browsers may keep audio suspended until the next tap; resume then.
      document.addEventListener("pointerdown", () => ctx?.state === "suspended" && void ctx.resume(), { passive: true });
    }
  } catch {
    playing = undefined;
  }
}

/** Start looping a track (after `delayMs`), replacing whatever is playing. */
export function playMusic(track: Track, delayMs = 0): void {
  want = track;
  if (delayMs > 0) {
    window.setTimeout(() => want === track && syncMusic(), delayMs);
    if (playing && playing !== track) syncMusic(); // stop the old one right away
    return;
  }
  syncMusic();
}

export function stopMusic(): void {
  want = undefined;
  syncMusic();
}
