import { describe, expect, it } from 'vitest';
import { type BeatEvent, type Pattern, Scheduler } from '../../src/engine/scheduler';
import { subOffset } from '../../src/engine/timing';
import { isIdleTooLong } from '../../src/state/autoStop';
import { sanitizeSettings } from '../../src/state/settings';
import { isSilentBar } from '../../src/state/trainer';
import { computeFrame } from '../../src/viz/frame';
import { frameDue } from '../../src/viz/renderPolicy';

const pattern: Pattern = {
  bpm: 60,
  beatsPerBar: 2,
  levels: ['accent', 'normal'],
  subdivision: 2,
  pulsesPerBeat: 1,
  swing: 66,
};

describe('swing', () => {
  it('delays only the off clicks of eighths and sixteenths', () => {
    expect(subOffset(1, 2, 50)).toBeCloseTo(0.5);
    expect(subOffset(1, 2, 66)).toBeCloseTo(0.66);
    expect([1, 2, 3].map((k) => subOffset(k, 4, 60))).toEqual([0.3, 0.5, 0.8]);
    expect(subOffset(1, 3, 70)).toBeCloseTo(1 / 3);
  });

  it('moves the scheduled click and the lit dot together', () => {
    const subs: number[] = [];
    const s = new Scheduler({
      getPattern: () => pattern,
      onBeat: () => {},
      onSubdivision: (t) => subs.push(t),
      lookahead: 0.9,
      startDelay: 0,
    });
    s.start(0);
    expect(subs[0]).toBeCloseTo(0.66);
    const beat: BeatEvent = {
      time: 0,
      duration: 1,
      beatInBar: 0,
      beatsPerBar: 2,
      barIndex: 0,
      level: 'accent',
      silent: false,
      bpm: 120,
    };
    const at = (heardTime: number) =>
      computeFrame({
        running: true,
        beat,
        heardTime,
        beatsPerBar: 2,
        levels: ['accent', 'normal'],
        reducedMotion: false,
        subdivision: 2,
        subOff: [],
        swing: 66,
      }).activeSub;
    expect([at(0.55), at(0.67)]).toEqual([-1, 1]);
  });
});

describe('count-in', () => {
  it('numbers the count-in bars below zero, then starts at bar 0', () => {
    const beats: BeatEvent[] = [];
    const s = new Scheduler({
      getPattern: () => pattern,
      onBeat: (b) => beats.push(b),
      lookahead: 6,
      startDelay: 0,
    });
    s.start(0, 2);
    expect(beats.map((b) => b.barIndex)).toEqual([-2, -2, -1, -1, 0, 0]);
    expect(isSilentBar({ ...sanitizeSettings({}).trainer, silentOn: true }, -1)).toBe(false);
  });
});

describe('count-in visuals', () => {
  it('lights no subdivision dot while counting in', () => {
    const beat: BeatEvent = {
      time: 0,
      duration: 1,
      beatInBar: 0,
      beatsPerBar: 2,
      barIndex: -1,
      level: 'accent',
      silent: false,
      bpm: 120,
    };
    const frame = computeFrame({
      running: true,
      beat,
      heardTime: 0.6,
      beatsPerBar: 2,
      levels: ['accent', 'normal'],
      reducedMotion: false,
      subdivision: 2,
      subOff: [],
    });
    expect(frame.activeSub).toBe(-1);
  });
});

describe('settings, idle stop and frame cap', () => {
  it('sanitises the new settings', () => {
    const d = sanitizeSettings({ swing: 90, trainer: { countInBars: 5 } });
    expect([d.swing, d.trainer.countInBars, d.autoStop]).toEqual([50, 0, true]);
    const k = sanitizeSettings({ swing: 66, autoStop: false, trainer: { countInBars: 2 } });
    expect([k.swing, k.trainer.countInBars, k.autoStop]).toEqual([66, 2, false]);
  });

  it('is idle after one hour without input', () => {
    expect([isIdleTooLong(0, 3_599_000), isIdleTooLong(0, 3_600_000)]).toEqual([false, true]);
  });

  it('draws at most every other frame above 60 Hz, and every frame at 60 Hz', () => {
    expect([frameDue(6.9, 0), frameDue(13.9, 0), frameDue(16.6, 0)]).toEqual([false, true, true]);
  });
});
