import { describe, expect, it } from 'vitest';
import { applyRhythm, emptySection, paintStep, type SectionMeter } from '../../src/state/drums';
import { meterChange, rhythmFor } from '../../src/state/meterChange';

const common: SectionMeter = { beatsPerBar: 4, beatUnit: 4 };
const nine: SectionMeter = { beatsPerBar: 9, beatUnit: 8 };
const aksak: SectionMeter = { ...nine, groups: [2, 2, 2, 3] };

describe('what a new signature does to the squares', () => {
  const section = (kick: string, bars: 1 | 2 = 1) => ({
    ...emptySection('a'),
    bars,
    lanes: { ...emptySection('a').lanes, kick },
  });

  it('says how many new squares are empty', () => {
    expect(meterChange(section('2000000010'), 16, 18)).toEqual({ kind: 'longer', n: 2 });
    expect(meterChange(section('2000000010', 2), 16, 18)).toEqual({ kind: 'longer', n: 2 });
  });

  it('has nothing to add when nothing is written, or only out of sight', () => {
    expect(meterChange(section(''), 16, 18)).toEqual({ kind: 'empty' });
    expect(meterChange(section(paintStep('', 40, 1)), 16, 18)).toEqual({ kind: 'empty' });
  });

  it('knows a mere regrouping', () => {
    expect(meterChange(section('2'), 18, 18)).toEqual({ kind: 'same' });
  });

  it('hides the end of a shorter bar and brings it back, also after writing in between', () => {
    const long = section(paintStep('2', 17, 1));
    expect(meterChange(long, 18, 14)).toEqual({ kind: 'shorter', n: 4 });
    const edited = section(paintStep(paintStep(long.lanes.kick, 3, 1), 0, 0));
    expect(edited.lanes.kick[17]).toBe('1');
    expect(meterChange(edited, 14, 18)).toEqual({ kind: 'back' });
  });

  it('notices that the second of two bars starts somewhere else', () => {
    const second = section(paintStep('2', 16, 2), 2);
    expect(meterChange(second, 16, 18)).toEqual({ kind: 'moved', n: 2 });
    // The end of the first bar becomes the start of the second.
    expect(meterChange(section(paintStep('2', 15, 2), 2), 16, 14)).toEqual({ kind: 'moved', n: 2 });
    expect(meterChange(section('2', 2), 16, 14)).toEqual({ kind: 'shorter', n: 2 });
  });
});

describe('the ready-made rhythm for a signature', () => {
  it('has the same signature and the same groups', () => {
    expect(rhythmFor(aksak)?.name).toBe('9/8 Aksak');
    expect(rhythmFor(nine)?.name).toBe('Jazz waltz');
    expect(rhythmFor({ beatsPerBar: 7, beatUnit: 8, groups: [3, 2, 2] })?.name).toBe('7/8 (3+2+2)');
    expect(rhythmFor({ beatsPerBar: 3, beatUnit: 4 })).toBeUndefined();
    expect(rhythmFor({ ...nine, groups: [3, 2, 2, 2] })).toBeUndefined();
  });

  it('keeps that signature once loaded', () => {
    const rhythm = rhythmFor(aksak);
    expect(rhythm && applyRhythm(emptySection('a'), rhythm, common).meter).toEqual(aksak);
  });
});
