/**
 * Sound and vibration. Everything is synthesised, so there is nothing to download, and
 * nothing plays unless the visitor touches something that is meant to be played with, or their
 * own AI gets something done. Other people's work never makes a sound.
 * One switch in the header turns both off.
 */
const KEY = "ltd-feel";
let on = true;
try { on = localStorage.getItem(KEY) !== "off"; } catch { /* private mode: default */ }

let ctx: AudioContext | undefined;
let bus: AudioNode | undefined;
let hiss: AudioBuffer | undefined;

/** A soft room: a short decaying noise tail behind a gentle low-pass. */
function start() {
  if (ctx) return;
  ctx = new AudioContext();
  const rate = ctx.sampleRate;
  const tail = ctx.createBuffer(1, rate * 0.6, rate);
  const d = tail.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const fade = 1 - i / d.length;
    d[i] = (Math.random() * 2 - 1) * fade * fade * fade;
  }
  hiss = ctx.createBuffer(1, rate * 0.05, rate);
  const h = hiss.getChannelData(0);
  for (let i = 0; i < h.length; i++) h[i] = (Math.random() * 2 - 1) * (1 - i / h.length) ** 4;
  const warm = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 4200, Q: 0.3 });
  const room = new ConvolverNode(ctx, { buffer: tail });
  const wet = new GainNode(ctx, { gain: 0.16 });
  const out = new GainNode(ctx, { gain: 0.55 });
  warm.connect(out);
  warm.connect(room).connect(wet).connect(out);
  out.connect(ctx.destination);
  bus = warm;
}

/** One soft mallet tap: a sine body, a quieter overtone and a breath of noise. */
function tap(freq: number, gain: number, length: number, delay = 0) {
  if (!ctx || !bus) return;
  const t = ctx.currentTime + delay;
  for (const [ratio, level, life] of [[1, 1, 1], [3.93, 0.16, 0.35]] as const) {
    const o = new OscillatorNode(ctx, { frequency: freq * ratio });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain * level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length * life);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + length + 0.02);
  }
  const n = new AudioBufferSourceNode(ctx, { buffer: hiss });
  const ng = new GainNode(ctx, { gain: gain * 0.35 });
  n.connect(ng).connect(bus);
  n.start(t);
}

const SCALE = [0, 2, 4, 7, 9];
/** Pentatonic, so any order of notes sounds fine together. */
const note = (step: number) => 262 * 2 ** (Math.floor(step / 5) + SCALE[((step % 5) + 5) % 5]! / 12);

const buzz = (pattern: number | number[]) => {
  if (matchMedia("(pointer: coarse)").matches) navigator.vibrate?.(pattern);
};

function play(sound: () => void, pattern?: number | number[]) {
  if (!on) return;
  // Browsers only allow audio after a press; before that, stay silent rather than queue.
  if (!ctx && !navigator.userActivation?.hasBeenActive) return;
  start();
  if (ctx!.state === "suspended") void ctx!.resume();
  sound();
  if (pattern) buzz(pattern);
}

export const feel = {
  get on() { return on; },
  toggle() {
    on = !on;
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* lasts for this visit */ }
    if (on) feel.press();
    return on;
  },
  /** Brushing over a byte. `height` 0..1 sets the pitch. */
  brush: (height: number) => play(() => tap(note(5 + Math.round(height * 9)), 0.035, 0.16), 4),
  press: () => play(() => { tap(note(2), 0.16, 0.42); tap(note(7), 0.05, 0.6, 0.03); }, 12),
  /** Bytes landing one after another; a wrong one is a dull knock. */
  land: (hits: boolean[]) => play(
    () => hits.forEach((hit, i) => (hit ? tap(note(5 + i), 0.15, 0.4, i * 0.09) : tap(105, 0.2, 0.13, i * 0.09))),
    hits.flatMap((hit) => (hit ? [14, 76] : [34, 56])),
  ),
  /** A match by your own AI: a falling thud, then one note per match. */
  slam: (count: number) => play(() => {
    const t = ctx!.currentTime, o = new OscillatorNode(ctx!, { frequency: 150 }), g = new GainNode(ctx!, { gain: 0.6 });
    o.frequency.exponentialRampToValueAtTime(42, t + 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(bus!);
    o.start(t);
    o.stop(t + 0.52);
    for (let i = 0; i < Math.min(count, 6) + 2; i++) tap(note(5 + i), 0.13, 0.7, 0.2 + i * 0.08);
  }, [70, 60, 30]),
  done: () => play(() => [5, 7, 8, 10, 12].forEach((n, i) => tap(note(n), 0.13, 0.85, 0.42 + i * 0.085)), [14, 76, 14, 76, 14, 76, 14, 90, 30, 40, 60]),
};
