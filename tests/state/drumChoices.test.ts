import { describe, expect, it } from 'vitest';
import { loadDrumClick, saveDrumClick } from '../../src/state/drumChoices';

const memory = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
};
const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('metronome click over the drums', () => {
  it('is on until it is switched off, so a sparse pattern still has its beat', () => {
    expect(loadDrumClick(memory())).toBe(true);
  });

  it('keeps an explicit choice, either way', () => {
    const storage = memory();
    saveDrumClick(storage, false);
    expect(loadDrumClick(storage)).toBe(false);
    saveDrumClick(storage, true);
    expect(loadDrumClick(storage)).toBe(true);
  });
});

describe('without usable storage', () => {
  it('falls back to the defaults and never throws', () => {
    for (const storage of [undefined, blocked]) {
      expect(() => saveDrumClick(storage, false)).not.toThrow();
      expect(loadDrumClick(storage)).toBe(true);
    }
  });

  it('takes an unknown value for no choice', () => {
    const odd = { getItem: () => 'maybe' };
    expect(loadDrumClick(odd)).toBe(true);
  });
});
