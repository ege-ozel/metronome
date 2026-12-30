import { describe, expect, it } from 'vitest';
import { parseMeter } from '../../src/state/drums';

describe('parseMeter', () => {
  it('reads a number of beats or its groups', () => {
    expect(parseMeter('11', 8)).toEqual({ beatsPerBar: 11, beatUnit: 8 });
    expect(parseMeter(' 3 + 2+2 ', 16)).toEqual({
      beatsPerBar: 7,
      beatUnit: 16,
      groups: [3, 2, 2],
    });
  });

  it('refuses what does not fit a bar', () => {
    for (const text of ['', '0', '17', '9+9', '3+', '+3', '3+0', 'seven', '3.5']) {
      expect(parseMeter(text, 8)).toBeNull();
    }
  });
});
