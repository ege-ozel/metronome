import { type GridHit, type MidiDrums, sectionsFromHits } from '../state/midiImport';
import { patternFingerprint } from '../state/track';
import { HIDDEN_BIAS, HIDDEN_WEIGHTS, OUTPUT_BIAS, OUTPUT_WEIGHTS } from './drumModel';

/** Longer than this is not a loop. */
export const MAX_LOOP_SECONDS = 60;

export class DetectError extends Error {
  constructor(readonly reason: 'noDrums' | 'tooLong') {
    super(reason);
  }
}

// The model was trained on these; changing one needs a new model.
const RATE = 44100;
const WINDOW = 1024;
const HOP = 128;
const BANDS = [
  [30, 100],
  [100, 250],
  [250, 700],
  [700, 2000],
  [2000, 6000],
  [6000, 16000],
] as const;
const LANES = ['kick', 'snare', 'hat'] as const;
/** A kick or snare this loud against the loop's loudest is an accent. */
const ACCENT = 0.85;
/** Peak level under which a file is taken to be silent. */
const SILENCE = 0.01;

/** The tempo of a loop: from its name, or from its length taken as a whole number of bars. */
export function loopTempo(name: string, seconds: number): number {
  const named = /(\d{2,3})\s*bpm/i.exec(name) ?? /bpm[\s_-]*(\d{2,3})/i.exec(name);
  const value = Number(named?.[1]);
  if (value >= 40 && value <= 240) return value;
  // Of 1, 2, 4… bars, the one that gives a tempo nearest the middle of the usual range.
  const candidates = [1, 2, 4, 8, 16, 32].map((bars) => (bars * 240) / seconds);
  const distance = (bpm: number): number => Math.abs(Math.log(bpm / 110));
  return Math.round(candidates.reduce((a, b) => (distance(b) < distance(a) ? b : a)));
}

function resample(samples: Float32Array, rate: number): Float32Array {
  if (rate === RATE) return samples;
  const out = new Float32Array(Math.floor((samples.length * RATE) / rate));
  for (let i = 0; i < out.length; i++) {
    const at = (i * rate) / RATE;
    const from = Math.floor(at);
    const a = samples[from] ?? 0;
    out[i] = a + ((samples[from + 1] ?? a) - a) * (at - from);
  }
  return out;
}

/** In-place radix-2 transform; the length is a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i] as number;
      re[i] = re[j] as number;
      re[j] = r;
      const m = im[i] as number;
      im[i] = im[j] as number;
      im[j] = m;
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (-2 * Math.PI) / size;
    const stepRe = Math.cos(angle);
    const stepIm = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let wr = 1;
      let wi = 0;
      for (let k = start; k < start + size / 2; k++) {
        const l = k + size / 2;
        const tr = (re[l] as number) * wr - (im[l] as number) * wi;
        const ti = (re[l] as number) * wi + (im[l] as number) * wr;
        re[l] = (re[k] as number) - tr;
        im[l] = (im[k] as number) - ti;
        re[k] = (re[k] as number) + tr;
        im[k] = (im[k] as number) + ti;
        const next = wr * stepRe - wi * stepIm;
        wi = wr * stepIm + wi * stepRe;
        wr = next;
      }
    }
  }
}

function percentile(values: readonly number[], percent: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = ((sorted.length - 1) * percent) / 100;
  const from = Math.floor(at);
  const a = sorted[from] ?? 0;
  return a + ((sorted[from + 1] ?? a) - a) * (at - from);
}

/** Per frame, how much each band rose and how much power it holds. */
function analyse(samples: Float32Array): { rise: number[][]; power: number[][] } {
  const pad = new Float64Array(WINDOW + samples.length + WINDOW * 8);
  pad.set(samples, WINDOW);
  const hann = Float64Array.from(
    { length: WINDOW },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)),
  );
  const bins = BANDS.map(([low, high]) => {
    const hz = RATE / WINDOW;
    return [Math.ceil(low / hz), Math.ceil(high / hz)] as const;
  });
  const frames = Math.floor((pad.length - WINDOW) / HOP);
  const rise: number[][] = [];
  const power: number[][] = [];
  const history: Float64Array[] = [];
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < WINDOW; i++) re[i] = (pad[f * HOP + i] as number) * (hann[i] as number);
    im.fill(0);
    fft(re, im);
    const compressed = new Float64Array(WINDOW / 2 + 1);
    const energy = new Float64Array(WINDOW / 2 + 1);
    for (let k = 0; k <= WINDOW / 2; k++) {
      const squared = (re[k] as number) ** 2 + (im[k] as number) ** 2;
      energy[k] = squared;
      compressed[k] = Math.log1p(20 * Math.sqrt(squared));
    }
    history.push(compressed);
    const earlier = history.length > 3 ? history.shift() : undefined;
    const rose: number[] = [];
    const held: number[] = [];
    for (const [from, to] of bins) {
      let up = 0;
      let sum = 0;
      for (let k = from; k < to; k++) {
        if (earlier) up += Math.max(0, (compressed[k] as number) - (earlier[k] as number));
        sum += energy[k] as number;
      }
      rose.push(up / (to - from));
      held.push(sum);
    }
    rise.push(rose);
    power.push(held);
  }
  return { rise, power };
}

/** One row per sixteenth: the model's input. */
function features(samples: Float32Array, bpm: number, steps: number): number[][] {
  const { rise, power } = analyse(samples);
  const top = BANDS.map(
    (_, b) =>
      percentile(
        rise.map((row) => row[b] as number),
        99,
      ) + 1e-6,
  );
  const loud =
    percentile(
      power.map((row) => row.reduce((sum, v) => sum + v, 0)),
      98,
    ) + 1e-9;
  const step = 60 / bpm / 4;
  const frames = (seconds: number): number => Math.floor((seconds * RATE) / HOP);
  return Array.from({ length: steps }, (_, s) => {
    const centre = Math.floor((s * step * RATE + WINDOW / 2) / HOP);
    const low = Math.max(0, centre - frames(0.03));
    const high = centre + frames(0.04);
    const around = rise.slice(low, high);
    const after = power.slice(centre, centre + frames(0.06));
    const before = power.slice(Math.max(0, low - 8), low + 1);
    const rose = BANDS.map(
      (_, b) => Math.max(0, ...around.map((row) => row[b] as number)) / (top[b] as number),
    );
    const added = BANDS.map((_, b) => {
      const peak = Math.max(0, ...after.map((row) => row[b] as number));
      const mean = before.reduce((sum, row) => sum + (row[b] as number), 0) / (before.length || 1);
      return Math.max(0, peak - mean);
    });
    const total = added.reduce((sum, v) => sum + v, 0);
    return [
      ...rose,
      ...added.map((v) => v / (total + 1e-9)),
      ...added.map((v) => Math.sqrt(v / loud)),
      Math.max(...rose),
      Math.sqrt(total / loud),
    ];
  });
}

/** How likely each of kick, snare and hi-hat is on a step. */
function judge(input: readonly number[]): number[] {
  const hidden = HIDDEN_BIAS.map((bias, h) =>
    Math.tanh(input.reduce((sum, v, i) => sum + v * (HIDDEN_WEIGHTS[i]?.[h] ?? 0), bias)),
  );
  return OUTPUT_BIAS.map((bias, o) => {
    const sum = hidden.reduce((acc, v, h) => acc + v * (OUTPUT_WEIGHTS[h]?.[o] ?? 0), bias);
    return 1 / (1 + Math.exp(-sum));
  });
}

/** The kick, snare and hi-hat of a mono drum loop in 4/4 that starts on its first beat. */
export function detectDrums(
  samples: Float32Array,
  rate: number,
  name: string,
  sectionName: (n: number) => string,
): MidiDrums {
  const seconds = samples.length / rate;
  if (seconds > MAX_LOOP_SECONDS) throw new DetectError('tooLong');
  if (!samples.some((v) => Math.abs(v) > SILENCE)) throw new DetectError('noDrums');
  const bpm = loopTempo(name, seconds);
  const steps = Math.max(1, Math.round((seconds * bpm) / 15));
  const hits: GridHit[] = features(resample(samples, rate), bpm, steps).flatMap((row, step) => {
    const loudness = row.at(-1) ?? 0;
    return judge(row).flatMap((likely, o) => {
      const lane = LANES[o];
      if (!lane || likely <= 0.5) return [];
      return [{ step, lane, value: lane !== 'hat' && loudness > ACCENT ? 2 : 1 }];
    });
  });
  if (!hits.length) throw new DetectError('noDrums');
  const { sections, droppedBars } = sectionsFromHits(hits, 16, sectionName);
  return {
    bpm,
    beatsPerBar: 4,
    beatUnit: 4,
    drums: { sections, detected: patternFingerprint({ sections }) },
    skippedNotes: 0,
    droppedBars,
  };
}
