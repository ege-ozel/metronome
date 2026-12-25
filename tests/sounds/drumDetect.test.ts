import { describe, expect, it } from 'vitest';
import { detectDrums, loopTempo } from '../../src/sounds/drumDetect';

const RATE = 44100;

/** A loop of a low thump on beats 1 and 3 and a short hiss on every eighth. */
const loop = (bpm: number, bars: number, rate = RATE): Float32Array => {
  const step = 60 / bpm / 4;
  const out = new Float32Array(Math.round(bars * 16 * step * rate));
  let seed = 1;
  const noise = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 1073741824 - 1;
  };
  for (let s = 0; s < bars * 16; s++) {
    const at = Math.round(s * step * rate);
    if (s % 8 === 0) {
      for (let i = 0; i < 0.15 * rate && at + i < out.length; i++) {
        out[at + i] += 0.9 * Math.sin((2 * Math.PI * 60 * i) / rate) * Math.exp(-i / (0.05 * rate));
      }
    }
    if (s % 2 === 0) {
      let last = 0;
      for (let i = 0; i < 0.05 * rate && at + i < out.length; i++) {
        const n = noise();
        out[at + i] += 0.2 * (n - last) * Math.exp(-i / (0.01 * rate));
        last = n;
      }
    }
  }
  return out;
};

describe('loop tempo', () => {
  it('reads it from the file name', () => {
    expect(loopTempo('Drum_Break01(94BPM).wav', 2.553)).toBe(94);
    expect(loopTempo('groove 120 bpm.mp3', 4)).toBe(120);
  });

  it('otherwise takes the length as whole bars', () => {
    expect(loopTempo('loop.wav', 2)).toBe(120);
    expect(loopTempo('loop.wav', 4.8)).toBe(100);
  });
});

describe('drum detection', () => {
  it('finds a kick and a hi-hat pattern, at any sample rate', () => {
    for (const rate of [RATE, 48000]) {
      const found = detectDrums(loop(100, 2, rate), rate, 'loop.wav', (n) => `${n}`);
      expect([found.bpm, found.beatsPerBar, found.beatUnit]).toEqual([100, 4, 4]);
      const [section] = found.drums.sections;
      expect(section?.repeat).toBe(2);
      expect(section?.lanes.kick).toMatch(/^[12]0000000[12]$/);
      expect(section?.lanes.hat).toBe('101010101010101');
    }
  });

  it('refuses silence and what is too long', () => {
    expect(() => detectDrums(new Float32Array(RATE * 2), RATE, 'a', String)).toThrow('noDrums');
    expect(() => detectDrums(new Float32Array(RATE * 61), RATE, 'a', String)).toThrow('tooLong');
  });
});
