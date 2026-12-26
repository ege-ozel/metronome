import { describe, expect, it } from 'vitest';
import { BUILTIN_SOUNDS } from '../../src/sounds/synth';
import { DRUM_KITS, type Drums, kitOf, LANES, laneSound, setKit } from '../../src/state/drums';

const shipped = Object.keys(import.meta.glob('../../public/sounds/*.wav'));
const fresh = (): Drums => ({ sections: [] });

describe('drum kits', () => {
  it('offers 808, 909 and two acoustic kits', () => {
    expect(Object.keys(DRUM_KITS)).toEqual(['808', '909', 'acoustic', 'acoustic2']);
  });

  it.each(Object.entries(DRUM_KITS))('%s has a shipped sound for every drum', (_id, kit) => {
    for (const lane of LANES) {
      const file = BUILTIN_SOUNDS[kit[lane]]?.file;
      expect(file, `${lane}: ${kit[lane]}`).toBeDefined();
      expect(shipped, file).toContain(`../../public/sounds/${file}`);
    }
  });

  it('opens the acoustic hat with an acoustic recording', () => {
    expect(DRUM_KITS.acoustic.openHat).toBe('builtin:vcsl_HiHat_HitO_rr1_Mid');
  });

  it('plays 808 when nothing was picked', () => {
    expect(kitOf(fresh())).toBe('808');
  });

  it('switches every drum, and back to 808 leaves nothing to store', () => {
    const drums = fresh();
    setKit(drums, 'acoustic');
    expect(laneSound(drums, 'kick')).toBe(DRUM_KITS.acoustic.kick);
    expect(kitOf(drums)).toBe('acoustic');
    setKit(drums, '808');
    expect(drums.sounds).toBeUndefined();
  });

  it('is no kit once one drum is changed by hand', () => {
    const drums = fresh();
    setKit(drums, '909');
    drums.sounds = { ...drums.sounds, clap: 'builtin:wood' };
    expect(kitOf(drums)).toBeNull();
  });
});
