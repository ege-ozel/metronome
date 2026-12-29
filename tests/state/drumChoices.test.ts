import { describe, expect, it } from 'vitest';
import {
  loadDrumClick,
  loadDrumLock,
  saveDrumClick,
  saveDrumLock,
} from '../../src/state/drumChoices';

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

describe('lock on the drum grid', () => {
  it('starts locked on a touch screen and open with a mouse', () => {
    expect(loadDrumLock(memory(), true)).toBe(true);
    expect(loadDrumLock(memory(), false)).toBe(false);
  });

  it('keeps an explicit choice whatever the device', () => {
    const storage = memory();
    saveDrumLock(storage, false);
    expect(loadDrumLock(storage, true)).toBe(false);
    saveDrumLock(storage, true);
    expect(loadDrumLock(storage, false)).toBe(true);
  });

  it('is remembered apart from the click', () => {
    const storage = memory();
    saveDrumLock(storage, false);
    expect(loadDrumClick(storage)).toBe(true);
  });
});

describe('without usable storage', () => {
  it('falls back to the defaults and never throws', () => {
    for (const storage of [undefined, blocked]) {
      expect(() => saveDrumClick(storage, false)).not.toThrow();
      expect(() => saveDrumLock(storage, true)).not.toThrow();
      expect(loadDrumClick(storage)).toBe(true);
      expect(loadDrumLock(storage, true)).toBe(true);
      expect(loadDrumLock(storage, false)).toBe(false);
    }
  });

  it('takes an unknown value for no choice', () => {
    const odd = { getItem: () => 'maybe' };
    expect(loadDrumClick(odd)).toBe(true);
    expect(loadDrumLock(odd, false)).toBe(false);
  });
});
