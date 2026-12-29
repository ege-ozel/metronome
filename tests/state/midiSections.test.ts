import { describe, expect, it } from 'vitest';
import {
  emptySection,
  MAX_SECTIONS,
  nextBars,
  sanitizeDrums,
  usedLanes,
} from '../../src/state/drums';
import { type GridHit, sectionsFromHits } from '../../src/state/midiImport';

const name = (n: number): string => `Part ${n}`;
/** A kick on the first step of each listed bar, with 16 steps a bar. */
const kicks = (...bars: number[]): GridHit[] =>
  bars.map((bar) => ({ step: bar * 16, lane: 'kick', value: 1 }));

describe('sections of several bars', () => {
  it('cuts the song every so many bars and keeps each bar in place', () => {
    const hits: GridHit[] = [...kicks(0, 1, 2, 3), { step: 5 * 16 + 4, lane: 'snare', value: 1 }];
    const { sections } = sectionsFromHits(hits, 16, name, 4);
    expect(sections.map((s) => [s.bars, s.repeat])).toEqual([
      [4, 1],
      [2, 1],
    ]);
    expect(sections[1]?.lanes.snare).toBe(`${'0'.repeat(20)}1`);
  });

  it('joins equal neighbouring blocks as repeats', () => {
    const { sections } = sectionsFromHits(kicks(0, 1, 2, 3, 4, 5, 6, 7), 16, name, 4);
    expect(sections.map((s) => [s.bars, s.repeat])).toEqual([[4, 2]]);
  });

  it('says how many bars did not fit', () => {
    // Every block differs, so none can be joined.
    const hits: GridHit[] = Array.from({ length: MAX_SECTIONS + 1 }, (_, i) => ({
      step: i * 16 * 2 + (i % 16),
      lane: 'kick',
      value: 1,
    }));
    expect(sectionsFromHits(hits, 16, name, 2).droppedBars).toBeGreaterThan(0);
  });

  it('survives saving and loading', () => {
    const section = { ...emptySection('A'), bars: 16 };
    section.lanes.kick = `${'0'.repeat(240)}1`;
    expect(sanitizeDrums({ sections: [section] })?.sections[0]).toEqual(section);
    expect(sanitizeDrums({ sections: [{ ...section, bars: 17 }] })?.sections[0]?.bars).toBe(1);
  });

  it('steps the bar button through the usual lengths', () => {
    expect([1, 2, 4, 5, 8, 16].map(nextBars)).toEqual([2, 4, 8, 8, 16, 1]);
  });

  it('lists the drums used anywhere in the song', () => {
    const a = emptySection('A');
    a.lanes.kick = '1';
    const b = emptySection('B');
    b.lanes.hat = '01';
    b.lanes.tom = '000';
    expect(usedLanes({ sections: [a, b] })).toEqual(['kick', 'hat']);
  });
});

describe('the start of a full song', () => {
  it('keeps the silent bars before the first hit when asked', () => {
    const { sections } = sectionsFromHits(kicks(8), 16, name, 4, true);
    expect(sections.map((s) => [s.bars, s.repeat, s.lanes.kick])).toEqual([
      [4, 2, ''],
      [1, 1, '1'],
    ]);
  });

  it('starts at the first hit otherwise', () => {
    expect(sectionsFromHits(kicks(8), 16, name, 4).sections).toHaveLength(1);
  });
});
