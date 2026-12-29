import { describe, expect, it } from 'vitest';
import { type DrumHit, drumHits } from '../../src/engine/drumPlayer';
import { type BeatEvent, Scheduler } from '../../src/engine/scheduler';
import { barPattern } from '../../src/state/barPattern';
import { barPosition, type DrumSection, emptySection, meterOf } from '../../src/state/drums';
import { patternFromSettings, type Settings, sanitizeSettings } from '../../src/state/settings';
import { createStore } from '../../src/state/store';
import { ChosenTempo } from '../../src/state/trainer';

const ramp = { speedOn: true, targetBpm: 140, stepBpm: 10, everyBars: 2 };
const silent = { silentOn: true, playBars: 3, muteBars: 1 };
const signature = (beatsPerBar: number, beatUnit: number) => ({ bpm: 120, beatsPerBar, beatUnit });

/** A kick on the first step of every bar and of every beat of the section. */
const section = (beats: number, unit: number, change: Partial<DrumSection> = {}): DrumSection => ({
  ...emptySection('a'),
  ...change,
  lanes: {
    ...emptySection('a').lanes,
    kick: `1${'0'.repeat(16 / unit - 1)}`.repeat(beats * (change.bars ?? 1)),
  },
});

/** Plays the drums for `seconds` the way main.ts wires them, without a browser. */
const play = (raw: object, sections: DrumSection[], { click = false, seconds = 20 } = {}) => {
  const store = createStore<Settings>(sanitizeSettings(raw));
  const tempo = new ChosenTempo(store, () => {});
  const drums = { sections };
  const beats: BeatEvent[] = [];
  const hits: DrumHit[] = [];
  const at = (bar: number) => barPosition(drums, bar, { repeat: true });
  const scheduler = new Scheduler({
    getPattern: (bar) => {
      const s = store.get();
      const meter = sections[at(bar)?.section ?? 0]?.meter ?? null;
      return barPattern(bar, patternFromSettings(s), s, tempo.bpmAt(bar), { meter, click });
    },
    onBeat: (beat) => {
      beats.push(beat);
      const spot = at(beat.barIndex);
      const own = sections[spot?.section ?? 0] as DrumSection;
      if (spot) hits.push(...drumHits(own, spot.bar, beat, meterOf(own, store.get())));
    },
    lookahead: seconds,
    startDelay: 0,
  });
  tempo.start();
  scheduler.start(0);
  const firsts = beats.filter((b) => b.beatInBar === 0);
  return { beats, hits, firsts };
};
const rounded = (n: number): number => Math.round(n * 1e6) / 1e6;
const inBar = (hits: DrumHit[], firsts: BeatEvent[], bar: number): number => {
  const [from, to] = [firsts[bar]?.time ?? 0, firsts[bar + 1]?.time ?? 0];
  return hits.filter((h) => h.time >= from - 1e-6 && h.time < to - 1e-6).length;
};

describe('the speed trainer with drums', () => {
  it('raises the tempo on the bar line, with every hit one beat after the last', () => {
    const { hits, firsts } = play({ ...signature(4, 4), trainer: ramp }, [section(4, 4)]);
    const bars = firsts.slice(1, 8).map((b, i) => rounded(b.time - (firsts[i]?.time ?? 0)));
    const bar = (bpm: number) => rounded(240 / bpm);
    expect(bars).toEqual([120, 120, 130, 130, 140, 140, 140].map(bar));
    const gaps = hits.slice(1).map((h, i) => h.time - (hits[i]?.time ?? 0));
    expect(gaps.slice(6, 9).map(rounded)).toEqual([0.5, 0.5, 60 / 130].map(rounded));
    expect(gaps.slice(0, 7).every((g) => rounded(g) === 0.5)).toBe(true);
  });

  it('counts bars of the signature, not passes of a two-bar section', () => {
    const two = section(9, 8, { bars: 2, meter: { beatsPerBar: 9, beatUnit: 8 } });
    const { firsts } = play({ ...signature(4, 4), trainer: ramp }, [two, section(4, 4)]);
    // 9/8 eighths in a 4/4 song last half a beat each.
    const bars = firsts.slice(1, 5).map((b, i) => rounded(b.time - (firsts[i]?.time ?? 0)));
    expect(bars).toEqual([270 / 120, 270 / 120, 240 / 130, 270 / 130].map(rounded));
  });
});

describe('silent bars with drums', () => {
  it.each([
    [4, 4],
    [6, 8],
    [9, 8],
  ])('silence the drums and the click in %i/%i while the beats go on', (beats, unit) => {
    const raw = { ...signature(beats, unit), trainer: silent };
    const played = play(raw, [section(beats, unit)], { click: true });
    const counts = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => inBar(played.hits, played.firsts, b));
    expect(counts).toEqual([beats, beats, beats, 0, beats, beats, beats, 0]);
    expect(played.beats.filter((b) => b.barIndex === 3).map((b) => b.silent)).toEqual(
      Array(beats).fill(true),
    );
    // The first hit after the silence is on the first beat of the next bar.
    const back = played.hits.find((h) => h.time > (played.firsts[3]?.time ?? 0));
    expect(back?.time).toBe(played.firsts[4]?.time);
  });
});

describe('the pattern of a bar', () => {
  const s = sanitizeSettings({ ...signature(4, 4), subdivision: 2 });
  const base = patternFromSettings(s);

  it('is the plain one with training off, and only mutes the click under drums', () => {
    expect(barPattern(5, base, s, 120, null)).toBe(base);
    expect(barPattern(5, base, s, 120, { meter: null, click: true })).toBe(base);
    expect(barPattern(5, base, s, 120, { meter: null, click: false })).toEqual({
      ...base,
      levels: ['mute', 'mute', 'mute', 'mute'],
      subdivision: 1,
    });
  });

  it('is the same with and without drums in tempo and silence', () => {
    const trained = { ...s, trainer: { ...s.trainer, ...ramp, ...silent } };
    for (const drums of [null, { meter: null, click: true }, { meter: null, click: false }]) {
      const { bpm, silent: muted } = barPattern(3, base, trained, 130, drums);
      expect([bpm, muted]).toEqual([130, true]);
    }
  });

  it('counts in with a plain click at the chosen tempo, drums or not', () => {
    const trained = { ...s, trainer: { ...s.trainer, ...ramp, ...silent } };
    const counted = barPattern(-1, base, trained, 130, { meter: null, click: false });
    expect(counted).toEqual({
      ...base,
      levels: ['accent', 'normal', 'normal', 'normal'],
      subdivision: 1,
    });
  });
});
