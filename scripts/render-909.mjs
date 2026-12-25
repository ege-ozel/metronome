// Renders the 909-style hats, clap and tom that the 909 kit needs: node scripts/render-909.mjs
import { writeFileSync } from 'node:fs';

const RATE = 44100;
let seed = 909;
const random = () => {
  seed = (seed * 48271) % 2147483647;
  return (seed / 2147483647) * 2 - 1;
};

/** One-pole high-pass, run `times` over the signal for a steeper cut. */
function highPass(data, cutoff, times) {
  const a = 1 / (1 + (2 * Math.PI * cutoff) / RATE);
  for (let n = 0; n < times; n++) {
    let previous = 0;
    let out = 0;
    for (let i = 0; i < data.length; i++) {
      out = a * (out + data[i] - previous);
      previous = data[i];
      data[i] = out;
    }
  }
  return data;
}

const render = (seconds, sample) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => sample(i / RATE));

/** Six detuned squares under noise: the metallic part of a hat. */
const metal = (t) =>
  [205.3, 304.4, 369.6, 522.7, 540, 800].reduce(
    (sum, f) => sum + Math.sign(Math.sin(2 * Math.PI * f * 6 * t)),
    0,
  ) / 6;

const hat = (seconds, decay) =>
  highPass(
    render(seconds, (t) => (0.6 * random() + 0.4 * metal(t)) * Math.exp(-t / decay)),
    7000,
    3,
  );

const clap = () => {
  const burst = (t) => {
    const early = [0, 0.011, 0.022].reduce(
      (sum, at) => sum + (t >= at && t < at + 0.011 ? Math.exp(-(t - at) / 0.004) : 0),
      0,
    );
    return early + (t >= 0.033 ? Math.exp(-(t - 0.033) / 0.07) : 0);
  };
  return highPass(
    render(0.35, (t) => random() * burst(t)),
    900,
    2,
  );
};

const tom = () => {
  let phase = 0;
  return render(0.45, (t) => {
    phase += (2 * Math.PI * (110 + 90 * Math.exp(-t / 0.05))) / RATE;
    return Math.sin(phase) * Math.exp(-t / 0.14) + 0.12 * random() * Math.exp(-t / 0.02);
  });
};

function save(name, data) {
  // Short fades so nothing clicks, then normalised like the other drum files.
  const fadeIn = 22;
  const fadeOut = 220;
  for (let i = 0; i < fadeIn; i++) data[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) data[data.length - 1 - i] *= i / fadeOut;
  const peak = data.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const wav = Buffer.alloc(44 + data.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + data.length * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(data.length * 2, 40);
  for (const [i, v] of data.entries())
    wav.writeInt16LE(Math.round((v / peak) * 0.89 * 32767), 44 + i * 2);
  writeFileSync(`public/sounds/synth_tr909-${name}.wav`, wav);
  console.log(name, wav.length);
}

save('hat-closed', hat(0.12, 0.022));
save('hat-open', hat(0.55, 0.17));
save('clap', clap());
save('tom-mid', tom());
