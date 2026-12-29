import { type DrumSection, LANES, type Lane, stepsPerBar, stepValue } from '../state/drums';
import { subOffset } from './timing';

export interface DrumHit {
  lane: Lane;
  /** AudioContext time. */
  time: number;
  /** 1 normal, 2 accent, 3 ghost. */
  value: number;
}

/** The hits inside one scheduled beat, placed with the metronome's own swing rule; none in a
 *  silent bar. */
export function drumHits(
  section: DrumSection,
  bar: number,
  beat: { time: number; duration: number; beatInBar: number; silent?: boolean },
  { beatsPerBar, beatUnit, swing }: { beatsPerBar: number; beatUnit: number; swing?: number },
): DrumHit[] {
  if (beat.silent) return [];
  const perBeat = 16 / beatUnit >= 1 ? 16 / beatUnit : 1;
  const first = bar * stepsPerBar(beatsPerBar, beatUnit) + beat.beatInBar * perBeat;
  const hits: DrumHit[] = [];
  for (let k = 0; k < perBeat; k++) {
    const time = beat.time + beat.duration * subOffset(k, perBeat, swing);
    for (const lane of LANES) {
      const value = stepValue(section.lanes[lane], first + k);
      if (value) hits.push({ lane, time, value });
    }
  }
  return hits;
}
