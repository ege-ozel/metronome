import { describe, expect, it } from 'vitest';
import { type BeatEvent, type Pattern, Scheduler } from '../../src/engine/scheduler';

function setup(pattern: Partial<Pattern> = {}, lookahead = 1) {
  const p: Pattern = {
    bpm: 120,
    beatsPerBar: 4,
    levels: ['accent', 'normal', 'normal', 'normal'],
    subdivision: 1,
    pulsesPerBeat: 1,
    ...pattern,
  };
  const beats: BeatEvent[] = [];
  const subdivisions: number[] = [];
  const s = new Scheduler({
    getPattern: () => p,
    onBeat: (b) => beats.push(b),
    onSubdivision: (t) => subdivisions.push(t),
    lookahead,
    startDelay: 0.05,
  });
  return { s, beats, subdivisions, p };
}

describe('Scheduler', () => {
  it('schedules the first beat startDelay after start, as the accented downbeat', () => {
    const { s, beats } = setup();
    s.start(0);
    expect(beats[0]).toEqual({
      time: 0.05,
      duration: 0.5,
      beatInBar: 0,
      beatsPerBar: 4,
      barIndex: 0,
      level: 'accent',
      silent: false,
      bpm: 120,
    });
    expect(s.isRunning).toBe(true);
  });

  it('only schedules beats inside the look-ahead window', () => {
    const { s, beats } = setup();
    s.start(0); // window [0, 1): 0.05 and 0.55
    expect(beats).toHaveLength(2);
    expect(beats[1]?.time).toBeCloseTo(0.55, 9);
    s.tick(0.04); // window ends at 1.04; next beat is 1.05
    expect(beats).toHaveLength(2);
    s.tick(0.1);
    expect(beats).toHaveLength(3);
    expect(beats[2]?.time).toBeCloseTo(1.05, 9);
  });

  it('never drifts: beat k is exactly startDelay + k × period after 10 minutes', () => {
    const { s, beats } = setup({}, 0.1);
    s.start(0);
    for (let i = 1; i <= 24000; i++) s.tick(i * 0.025);
    expect(beats.length).toBe(1201);
    beats.forEach((b, k) => {
      expect(b.time).toBeCloseTo(0.05 + k * 0.5, 9);
      expect(b.beatInBar).toBe(k % 4);
    });
  });

  it('wraps bars and applies per-beat levels', () => {
    const { s, beats } = setup({ beatsPerBar: 3, levels: ['accent', 'mute', 'normal'] });
    s.start(0);
    s.tick(1.5);
    expect(beats.slice(0, 4).map((b) => [b.beatInBar, b.barIndex, b.level])).toEqual([
      [0, 0, 'accent'],
      [1, 0, 'mute'],
      [2, 0, 'normal'],
      [0, 1, 'accent'],
    ]);
  });

  it('defaults missing levels to an accented downbeat and normal beats', () => {
    const { s, beats } = setup({ levels: [] });
    s.start(0);
    expect(beats.map((b) => b.level)).toEqual(['accent', 'normal']);
  });

  it('applies a tempo change from the next unscheduled beat', () => {
    const { s, beats, p } = setup();
    s.start(0); // 0.05, 0.55 scheduled at 120 BPM
    p.bpm = 60;
    s.tick(0.6); // window ends 1.6: the beat at 1.05 now has duration 1
    expect(beats[2]?.time).toBeCloseTo(1.05, 9);
    expect(beats[2]?.duration).toBe(1);
    s.tick(1.5);
    expect(beats[3]?.time).toBeCloseTo(2.05, 9);
  });

  it('shrinking the signature mid-bar restarts at a downbeat', () => {
    const { s, beats, p } = setup({ beatsPerBar: 7, levels: Array(7).fill('normal') });
    s.start(0);
    s.tick(2); // up to 2.55 → beatInBar 0..5
    expect(beats.at(-1)?.beatInBar).toBe(5);
    p.beatsPerBar = 3;
    p.levels = ['accent', 'normal', 'normal'];
    s.tick(2.1); // schedules 3.05
    expect(beats.at(-1)).toMatchObject({
      beatInBar: 0,
      barIndex: 1,
      beatsPerBar: 3,
      level: 'accent',
    });
    for (const b of beats) expect(b.beatInBar).toBeLessThan(b.beatsPerBar);
  });

  it('skips missed beats after a stall instead of bursting', () => {
    const { s, beats } = setup({}, 0.1);
    s.start(0); // only 0.05 fits in [0, 0.1)
    expect(beats).toHaveLength(1);
    s.tick(10); // tab was frozen for ~10 s
    expect(beats).toHaveLength(2);
    expect(beats[1]?.time).toBeCloseTo(10.05, 9);
    expect(beats[1]).toMatchObject({ beatInBar: 0, barIndex: 5 }); // beat #20 of the grid
    expect(s.stats.skipped).toBe(19);
  });

  it('stops scheduling after stop()', () => {
    const { s, beats } = setup();
    s.start(0);
    s.stop();
    s.tick(5);
    expect(beats).toHaveLength(2);
    expect(s.isRunning).toBe(false);
  });

  it('tracks the minimum lead time between scheduling and playback', () => {
    const { s } = setup({}, 0.1);
    s.start(0);
    expect(s.stats.minLead).toBeCloseTo(0.05, 9);
    s.tick(1.04); // beat at 0.55 is skipped as late; 1.05 has 10 ms lead
    expect(s.stats.minLead).toBeCloseTo(0.01, 9);
    expect(s.stats.scheduled).toBe(2);
  });

  it('resets stats and position on restart', () => {
    const { s, beats } = setup();
    s.start(0); // beats[0], beats[1]
    s.stop();
    s.start(100); // beats[2] is the new first beat
    expect(beats[2]).toMatchObject({ beatInBar: 0, barIndex: 0, level: 'accent' });
    expect(beats[2]?.time).toBeCloseTo(100.05, 9);
    expect(s.stats.skipped).toBe(0);
  });

  it('emits no subdivision clicks when subdivision is 1', () => {
    const { s, subdivisions } = setup({ subdivision: 1 });
    s.start(0);
    expect(subdivisions).toHaveLength(0);
  });

  it('places subdivision clicks evenly between beats, never on the beat itself', () => {
    const { s, beats, subdivisions } = setup({ subdivision: 2 }, 0.3);
    s.start(0); // beat at 0.05, duration 0.5 at 120bpm; next beat (0.55) is outside lookahead
    expect(beats).toHaveLength(1);
    expect(subdivisions).toEqual([0.05 + 0.25]);
  });

  it('skips subdivision clicks switched off in the pattern', () => {
    // 16ths, beat 0 keeps only k = 2 (the "&"): off = [k1, k2, k3] = [true, false, true]
    const { s, subdivisions } = setup({ subdivision: 4, subOff: [true, false, true] }, 0.3);
    s.start(0);
    expect(subdivisions).toEqual([0.05 + 0.25]);
  });

  it('places two extra clicks per beat for a triplet subdivision', () => {
    const { s, subdivisions } = setup({ subdivision: 3 }, 0.3);
    s.start(0);
    expect(subdivisions).toHaveLength(2);
    expect(subdivisions[0]).toBeCloseTo(0.05 + 0.5 / 3, 9);
    expect(subdivisions[1]).toBeCloseTo(0.05 + (2 * 0.5) / 3, 9);
  });

  it('places seven extra clicks per beat for a 32nd-note subdivision', () => {
    const { s, subdivisions } = setup({ subdivision: 8 }, 0.3);
    s.start(0);
    expect(subdivisions).toHaveLength(7);
    subdivisions.forEach((time, i) => {
      expect(time).toBeCloseTo(0.05 + ((i + 1) * 0.5) / 8, 9);
    });
  });

  it('compound meter (pulsesPerBeat 3) schedules six pulses 1/3 s apart at 60 BPM', () => {
    const { s, beats } = setup(
      {
        bpm: 60,
        beatsPerBar: 6,
        levels: ['accent', 'normal', 'normal', 'medium', 'normal', 'normal'],
        pulsesPerBeat: 3,
      },
      1.8, // just enough window for exactly one bar (6 × 1/3 s = 2 s) of pulses
    );
    s.start(0);
    expect(beats).toHaveLength(6);
    beats.forEach((b, k) => {
      expect(b.time).toBeCloseTo(0.05 + k * (1 / 3), 9);
      expect(b.duration).toBeCloseTo(1 / 3, 9);
      expect(b.beatInBar).toBe(k);
    });
    expect(beats.at(-1)?.barIndex).toBe(0);
  });

  it("skipMissed lands on the compound meter's 1/3 s grid after a stall", () => {
    const { s, beats } = setup(
      { bpm: 60, beatsPerBar: 6, levels: Array(6).fill('normal'), pulsesPerBeat: 3 },
      0.35,
    );
    s.start(0); // only 0.05 fits in [0, 0.35) — the next pulse (0.383..) is outside it
    expect(beats).toHaveLength(1);
    s.tick(10.2); // stall, deliberately not a whole-second multiple
    expect(beats).toHaveLength(2);
    // missed = ceil((10.2 - 0.05) / (1/3)) = 31 pulses of 1/3 s each
    expect(beats[1]?.time).toBeCloseTo(0.05 + 31 * (1 / 3), 9);
    expect(beats[1]).toMatchObject({ beatInBar: 1, barIndex: 5 });
  });
});

describe('Scheduler per-bar patterns', () => {
  const base: Pattern = {
    bpm: 60,
    beatsPerBar: 4,
    levels: ['accent', 'normal', 'normal', 'normal'],
    subdivision: 2,
    pulsesPerBeat: 1,
  };

  it('takes tempo and silence from the bar index', () => {
    const beats: BeatEvent[] = [];
    const subs: number[] = [];
    const s = new Scheduler({
      getPattern: (bar) => ({ ...base, bpm: bar === 0 ? 60 : 120, silent: bar === 1 }),
      onBeat: (b) => beats.push(b),
      onSubdivision: (t) => subs.push(t),
      lookahead: 6,
      startDelay: 0.05,
    });
    s.start(0);
    expect(beats[1]?.time).toBeCloseTo(1.05, 9);
    expect(beats[4]?.time).toBeCloseTo(4.05, 9);
    expect(beats[5]?.time).toBeCloseTo(4.55, 9);
    const bar1 = beats.filter((b) => b.barIndex === 1);
    expect(bar1.every((b) => b.silent)).toBe(true);
    expect(subs.filter((t) => t > 4 && t < 6)).toEqual([]);
  });

  it('keeps counting bars when the signature shrinks mid-bar', () => {
    let beatsPerBar = 4;
    const beats: BeatEvent[] = [];
    const s = new Scheduler({
      getPattern: () => ({ ...base, bpm: 120, beatsPerBar }),
      onBeat: (b) => beats.push(b),
      lookahead: 1.4,
      startDelay: 0.05,
    });
    s.start(0); // beats 0..2 of bar 0
    beatsPerBar = 2;
    s.tick(1.5);
    s.tick(2);
    expect(beats.slice(3, 6).map((b) => [b.barIndex, b.beatInBar])).toEqual([
      [1, 0],
      [1, 1],
      [2, 0],
    ]);
  });
});

describe('Scheduler with a meter per bar', () => {
  it('keeps note lengths from 4/4 into 7/8 and back', () => {
    const bar = (beatsPerBar: number, pulsesPerBeat: number): Pattern => ({
      bpm: 120,
      beatsPerBar,
      levels: [],
      subdivision: 1,
      pulsesPerBeat,
    });
    const beats: BeatEvent[] = [];
    const s = new Scheduler({
      getPattern: (i) => (i === 1 ? bar(7, 2) : bar(4, 1)),
      onBeat: (b) => beats.push(b),
      onSubdivision: () => {},
      lookahead: 6,
      startDelay: 0,
    });
    s.start(0);
    const downbeats = beats.filter((b) => b.beatInBar === 0).map((b) => b.time);
    // Four quarters of 0.5 s, then seven eighths of 0.25 s.
    expect(downbeats.slice(0, 3)).toEqual([0, 2, 3.75]);
  });
});
