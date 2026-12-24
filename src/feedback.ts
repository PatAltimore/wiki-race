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
}

let ctx: AudioContext | undefined;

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
