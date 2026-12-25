import { describe, expect, it } from 'vitest';
import { DRUM_EXAMPLES } from '../../src/state/drumExamples';
import { hasHits, LANES, sanitizeDrums } from '../../src/state/drums';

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
