export const MIN_BPM = 20;
export const MAX_BPM = 400;
const FALLBACK_BPM = 120;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return FALLBACK_BPM;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
}

export function secondsPerBeat(bpm: number): number {
  return 60 / clampBpm(bpm);
}

/** Where click `k` falls inside a beat (0..1). Swing (50..75 %) delays the off clicks of
 *  eighths and sixteenths; 50 is straight. */
export function subOffset(k: number, subdivision: number, swing = 50): number {
  if ((subdivision === 2 || subdivision === 4) && k % 2 === 1) {
    return (k - 1 + (swing / 100) * 2) / subdivision;
  }
  return k / subdivision;
}

/** How far into a beat's steps `fraction` (0..1) is, in steps: the whole part changes when that
 *  step sounds, swing included. */
export function swungPosition(fraction: number, subdivision: number, swing = 50): number {
  const at = Math.min(0.999, Math.max(0, fraction));
  let k = 0;
  while (k + 1 < subdivision && subOffset(k + 1, subdivision, swing) <= at) k++;
  const from = subOffset(k, subdivision, swing);
  const to = k + 1 < subdivision ? subOffset(k + 1, subdivision, swing) : 1;
  return k + (at - from) / (to - from);
}
