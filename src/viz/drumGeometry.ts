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

export type Point = [number, number];

const distanceToSegment = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const along = dx || dy ? ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy) : 0;
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

/** The drum whose figure is under `at`, within `tolerance`: a dot wins over a line. The lines are
 *  the outline, or run from `centre` to each dot when one is given. */
export function figureAt<L>(
  figures: readonly { lane: L; points: readonly Point[] }[],
  at: Point,
  tolerance: number,
  centre: Point | null,
): L | null {
  const nearest = (distance: (points: readonly Point[]) => number): L | null => {
    let best: L | null = null;
    let closest = tolerance;
    for (const { lane, points } of figures) {
      const d = distance(points);
      if (d <= closest) {
        best = lane;
        closest = d;
      }
    }
    return best;
  };
  const dot = nearest((points) => Math.min(...points.map((p) => distanceToSegment(at, p, p))));
  if (dot !== null) return dot;
  return nearest((points) =>
    Math.min(
      ...points.map((p, i) =>
        distanceToSegment(at, centre ?? (points[(i + 1) % points.length] as Point), p),
      ),
    ),
  );
}

/** Which of `count` slots of `size`, the first starting at `start`, holds `value`. */
export function slotAt(value: number, start: number, size: number, count: number): number | null {
  const slot = Math.floor((value - start) / size);
  return slot >= 0 && slot < count ? slot : null;
}
