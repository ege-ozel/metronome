import { describe, expect, it } from 'vitest';
import { DRUM_EXAMPLES } from '../../src/state/drumExamples';
import { hasHits, LANES, sanitizeDrums, stepsPerBar } from '../../src/state/drums';

describe('example rhythms', () => {
  it('are valid, audible and fit their own bars', () => {
    expect(DRUM_EXAMPLES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(DRUM_EXAMPLES.map((e) => e.name)).size).toBe(DRUM_EXAMPLES.length);
    for (const example of DRUM_EXAMPLES) {
      const section = sanitizeDrums({ sections: [example] })?.sections[0];
      expect(section?.name).toBe(example.name);
      expect(section?.lanes).toEqual(example.lanes);
      expect(hasHits({ sections: [example] })).toBe(true);
      for (const lane of LANES) {
        expect(example.lanes[lane].length).toBeLessThanOrEqual(example.bars * example.stepsPerBar);
      }
    }
  });
});

describe('rhythms beyond 4/4', () => {
  const byName = (name: string) => DRUM_EXAMPLES.find((e) => e.name === name);

  it('each has a meter as long as its bar, with groups that add up', () => {
    for (const { name, meter, stepsPerBar: steps } of DRUM_EXAMPLES) {
      expect(meter, name).toBeDefined();
      if (!meter) continue;
      expect(stepsPerBar(meter.beatsPerBar, meter.beatUnit), name).toBe(steps);
      if (meter.groups) {
        expect(
          meter.groups.reduce((a, b) => a + b, 0),
          name,
        ).toBe(meter.beatsPerBar);
      }
    }
  });

  it('covers aksak, odd, metal, jazz and funk/Latin', () => {
    expect(new Set(DRUM_EXAMPLES.map((e) => e.group))).toEqual(
      new Set(['basic', 'aksak', 'odd', 'metal', 'jazz', 'funkLatin']),
    );
    expect(byName('9/8 Aksak')?.meter?.groups).toEqual([2, 2, 2, 3]);
    expect(byName('10/8 Curcuna')?.meter?.groups).toEqual([3, 2, 2, 3]);
  });
});
