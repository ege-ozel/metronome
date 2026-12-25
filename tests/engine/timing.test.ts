import { describe, expect, it } from 'vitest';
import { clampBpm, MAX_BPM, MIN_BPM, secondsPerBeat, swungPosition } from '../../src/engine/timing';

describe('clampBpm', () => {
  it('rounds and keeps values inside 20–400', () => {
    expect(clampBpm(120.4)).toBe(120);
    expect(clampBpm(5)).toBe(MIN_BPM);
    expect(clampBpm(999)).toBe(MAX_BPM);
  });

  it('falls back to 120 for non-finite input', () => {
    expect(clampBpm(Number.NaN)).toBe(120);
    expect(clampBpm(Number.POSITIVE_INFINITY)).toBe(120);
  });
});

describe('secondsPerBeat', () => {
  it('converts beats per minute to seconds', () => {
    expect(secondsPerBeat(120)).toBe(0.5);
    expect(secondsPerBeat(60)).toBe(1);
  });
});

describe('swungPosition', () => {
  it('changes step when the swung note sounds, not halfway', () => {
    expect(swungPosition(0.5, 4, 50)).toBeCloseTo(2);
    // At 75 % swing the second sixteenth sounds at 0.375 of the beat.
    expect(Math.floor(swungPosition(0.3, 4, 75))).toBe(0);
    expect(swungPosition(0.375, 4, 75)).toBeCloseTo(1);
    expect(swungPosition(0.9375, 4, 75)).toBeCloseTo(3.5);
  });

  it('stays inside the beat', () => {
    expect(swungPosition(-0.1, 4, 60)).toBe(0);
    expect(swungPosition(1.5, 4, 60)).toBeLessThan(4);
    expect(swungPosition(0.5, 1, 75)).toBeCloseTo(0.5);
  });
});
