import { describe, expect, it } from 'vitest';
import { drumHits } from '../../src/engine/drumPlayer';
import { emptySection } from '../../src/state/drums';

const section = emptySection('a');
section.lanes.kick = '1000000000000000' + '0000100000000000'; // bar 1 step 0, bar 2 step 4
section.lanes.hat = '12300000';
const beat = { time: 10, duration: 0.5, beatInBar: 0 };

describe('drum player', () => {
  it('places a beat’s sixteenths on the audio clock with swing', () => {
    const hits = drumHits(section, 0, beat, { beatsPerBar: 4, beatUnit: 4, swing: 50 });
    expect(hits.map((h) => [h.lane, h.time, h.value])).toEqual([
      ['kick', 10, 1],
      ['hat', 10, 1],
      ['hat', 10.125, 2],
      ['hat', 10.25, 3],
    ]);
    const swung = drumHits(section, 0, beat, { beatsPerBar: 4, beatUnit: 4, swing: 75 });
    expect(swung.find((h) => h.value === 2)?.time).toBeCloseTo(10.1875);
  });

  it('reads the second bar of a two-bar section', () => {
    const hits = drumHits(section, 1, { ...beat, beatInBar: 1 }, { beatsPerBar: 4, beatUnit: 4 });
    expect(hits).toEqual([{ lane: 'kick', time: 10, value: 1 }]);
  });

  it('plays nothing in a silent bar', () => {
    const meter = { beatsPerBar: 4, beatUnit: 4 };
    expect(drumHits(section, 0, { ...beat, silent: true }, meter)).toEqual([]);
  });

  it('takes two steps per eighth pulse in 6/8', () => {
    const hits = drumHits(section, 0, { ...beat, beatInBar: 0 }, { beatsPerBar: 6, beatUnit: 8 });
    expect(hits.filter((h) => h.lane === 'hat').map((h) => h.time)).toEqual([10, 10.25]);
  });
});
