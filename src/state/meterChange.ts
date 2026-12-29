import { DRUM_EXAMPLES, type DrumExample } from './drumExamples';
import { type DrumSection, groupsOf, LANES, type SectionMeter } from './drums';

/** What a new signature did to the squares of a section. Steps are stored in one row across both
 *  bars and never cut, so a shorter bar only hides what lies past its end. */
export type MeterChange =
  /** Nothing is written, so there is nothing to say about it. */
  | { kind: 'empty' }
  /** As many squares as before, grouped otherwise. */
  | { kind: 'same' }
  /** The last `n` squares of the bar are new and empty. */
  | { kind: 'longer'; n: number }
  /** Squares hidden by a shorter bar are in view again. */
  | { kind: 'back' }
  /** The last `n` squares are out of view, and kept. */
  | { kind: 'shorter'; n: number }
  /** Of two bars, the second now starts `n` squares away from where it did. */
  | { kind: 'moved'; n: number };

/** `from` and `to` are the squares in a bar before and after. */
export function meterChange(
  { lanes, bars }: Pick<DrumSection, 'lanes' | 'bars'>,
  from: number,
  to: number,
): MeterChange {
  const written = (first: number, end: number): boolean =>
    LANES.some((lane) => /[1-3]/.test(lanes[lane].slice(first, end)));
  const n = Math.abs(to - from);
  if (!written(0, bars * Math.max(from, to))) return { kind: 'empty' };
  if (n === 0) return { kind: 'same' };
  if (bars === 2 && written(Math.min(from, to), 2 * from)) return { kind: 'moved', n };
  if (to < from) return { kind: 'shorter', n };
  return written(bars * from, bars * to) ? { kind: 'back' } : { kind: 'longer', n };
}

/** The first ready-made rhythm in exactly this signature and grouping. */
export function rhythmFor(meter: SectionMeter): DrumExample | undefined {
  const key = (m: SectionMeter): string => `${m.beatsPerBar}/${m.beatUnit} ${groupsOf(m)}`;
  return DRUM_EXAMPLES.find((rhythm) => key(rhythm.meter) === key(meter));
}
