import type { Pattern } from '../engine/scheduler';
import { meterLevels, pulsesFor, type SectionMeter } from './drums';
import type { Settings } from './settings';
import { isSilentBar } from './trainer';

/** What the drums change about the bar they play in. */
export interface DrumBar {
  /** The section's own signature, when it has one. */
  meter: SectionMeter | null;
  /** The metronome click is heard over the drums. */
  click: boolean;
}

/** What the scheduler plays in bar `barIndex`: `base`, the pattern of the settings, as the
 *  count-in, the training modes and the drums change it. `rampedBpm` is the tempo the speed
 *  trainer has reached in that bar; `drums` is null while the plain metronome plays. */
export function barPattern(
  barIndex: number,
  base: Pattern,
  s: Settings,
  rampedBpm: number,
  drums: DrumBar | null,
): Pattern {
  // Count-in: a plain click on every beat at the chosen tempo.
  if (barIndex < 0) {
    return {
      ...base,
      levels: base.levels.map((_, i) => (i === 0 ? 'accent' : 'normal')),
      subdivision: 1,
    };
  }
  if (drums) {
    // A section with its own signature keeps the song's note lengths.
    const pattern: Pattern = drums.meter
      ? {
          ...base,
          beatsPerBar: drums.meter.beatsPerBar,
          levels: meterLevels(drums.meter),
          pulsesPerBeat: pulsesFor(s, drums.meter),
          subdivision: 1,
          subOff: [],
        }
      : base;
    return drums.click
      ? pattern
      : { ...pattern, levels: pattern.levels.map(() => 'mute'), subdivision: 1 };
  }
  const { speedOn, silentOn } = s.trainer;
  if (!speedOn && !silentOn) return base;
  return {
    ...base,
    bpm: speedOn ? rampedBpm : s.bpm,
    silent: isSilentBar(s.trainer, barIndex),
  };
}
