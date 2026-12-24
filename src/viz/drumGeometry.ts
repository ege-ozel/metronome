import { stepValue } from '../state/drums';

export interface DrumStepHit {
  step: number;
  value: number;
}

/** Steps a hit's edge takes to fade to its floor. */
const FADE_STEPS = 4;

/** The hits of the bar starting at `first`, numbered from that bar's start. */
export function hitSteps(lane: string, first: number, steps: number): DrumStepHit[] {
  return Array.from({ length: steps }, (_, step) => ({
    step,
    value: stepValue(lane, first + step),
  })).filter((hit) => hit.value > 0);
}

/** The edge of a drum's figure being played at `position` (in steps, within one bar): from its
 *  last hit to its next one, wrapping around the bar. `since` is how long ago `from` was. */
export function edgeAt(
  hits: readonly DrumStepHit[],
  position: number,
  steps: number,
): { from: DrumStepHit; to: DrumStepHit; since: number } | null {
  if (hits.length === 0) return null;
  let index = hits.length - 1;
  for (const [i, hit] of hits.entries()) if (hit.step <= position) index = i;
  const from = hits[index] as DrumStepHit;
  const to = hits[(index + 1) % hits.length] as DrumStepHit;
  return { from, to, since: (position - from.step + steps) % steps };
}

/** 1 on the hit, fading towards the next one; half as bright for a ghost note. */
export function edgeGlow(since: number, value: number): number {
  return Math.max(0.25, 1 - since / FADE_STEPS) * (value === 3 ? 0.5 : 1);
}
