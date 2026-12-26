import { describe, expect, it } from 'vitest';
import { loopSection, putLoop } from '../../src/state/drumLoops';
import {
  applyRhythm,
  emptySection,
  meterLevels,
  meterOf,
  pulsesFor,
  sanitizeDrums,
} from '../../src/state/drums';

const common = { beatsPerBar: 4, beatUnit: 4 } as const;
const aksak = { beatsPerBar: 9, beatUnit: 8, groups: [2, 2, 2, 3] } as const;

describe('section meter', () => {
  it("falls back to the song's signature", () => {
    expect(meterOf(emptySection('a'), common)).toEqual(common);
    expect(
      meterOf({ ...emptySection('a'), meter: { ...aksak, groups: [...aksak.groups] } }, common),
    ).toEqual(aksak);
  });

  it('accents the start of the bar and of each later group', () => {
    expect(meterLevels({ beatsPerBar: 7, beatUnit: 8, groups: [2, 2, 3] })).toEqual([
      'accent',
      'normal',
      'medium',
      'normal',
      'medium',
      'normal',
      'normal',
    ]);
    expect(meterLevels({ beatsPerBar: 3, beatUnit: 4 })).toEqual(['accent', 'normal', 'normal']);
  });

  it('keeps note lengths: an eighth meter in a quarter song runs two pulses a beat', () => {
    expect(pulsesFor(common, { beatsPerBar: 7, beatUnit: 8 })).toBe(2);
    expect(pulsesFor(common, common)).toBe(1);
    // A compound song already counts three pulses a beat.
    expect(pulsesFor({ beatsPerBar: 6, beatUnit: 8 }, common)).toBe(1.5);
  });

  it('survives storage, and a bad one is dropped', () => {
    const stored = (meter: unknown) =>
      sanitizeDrums({ sections: [{ name: 'a', lanes: {}, meter }] })?.sections[0]?.meter;
    expect(stored(aksak)).toEqual(aksak);
    expect(stored({ beatsPerBar: 7, beatUnit: 8, groups: [2, 2] })).toEqual({
      beatsPerBar: 7,
      beatUnit: 8,
    });
    expect(stored({ beatsPerBar: 99, beatUnit: 8 })).toBeUndefined();
    expect(stored({ beatsPerBar: 4, beatUnit: 5 })).toBeUndefined();
  });

  it('a picked rhythm changes the shown section, keeping its name and repeats', () => {
    const target = { ...emptySection('Verse'), repeat: 4 };
    target.lanes.kick = '2';
    const item = { ...emptySection('Aksak'), meter: { ...aksak, groups: [...aksak.groups] } };
    item.lanes.snare = '002';
    const next = applyRhythm(target, item, common);
    expect(next).toMatchObject({ name: 'Verse', repeat: 4, meter: aksak });
    expect(next.lanes.kick).toBe('');
    expect(next.lanes.snare).toBe('002');
  });

  it("leaves out a meter equal to the song's", () => {
    const item = { ...emptySection('Rock'), meter: { beatsPerBar: 4, beatUnit: 4 as const } };
    expect('meter' in applyRhythm(emptySection('a'), item, common)).toBe(false);
  });

  it('saved rhythms keep their meter', () => {
    const section = { ...emptySection('x'), meter: { beatsPerBar: 7, beatUnit: 8 as const } };
    const [loop] = putLoop([], section, 14, 'id') ?? [];
    expect(loop && loopSection(loop).meter).toEqual({ beatsPerBar: 7, beatUnit: 8 });
  });
});
