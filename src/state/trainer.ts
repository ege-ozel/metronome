import type { TrainerSettings } from './settings';

/** Tempo after `barsSinceAnchor` bars of the speed trainer, starting from `base`. */
export function rampBpm(base: number, t: TrainerSettings, barsSinceAnchor: number): number {
  if (!t.speedOn || t.targetBpm <= base) return base;
  const steps = Math.floor(Math.max(0, barsSinceAnchor) / t.everyBars);
  return Math.min(t.targetBpm, base + steps * t.stepBpm);
}

/** True for the last `muteBars` bars of every play + mute cycle. */
export function isSilentBar(t: TrainerSettings, barIndex: number): boolean {
  return t.silentOn && barIndex >= 0 && barIndex % (t.playBars + t.muteBars) >= t.playBars;
}

/** Short text for the active modes, e.g. `80→120 · +2/4 · 3+1`; empty when both are off. */
export function trainerSummary(t: TrainerSettings, base: number): string {
  const parts: string[] = [];
  if (t.speedOn) parts.push(`${base}→${t.targetBpm}`, `+${t.stepBpm}/${t.everyBars}`);
  if (t.silentOn) parts.push(`${t.playBars}+${t.muteBars}`);
  return parts.join(' · ');
}

/** Where the current ramp started: the tempo the user chose and the bar it took effect on. */
export class TrainerSession {
  private base = 120;
  private anchorBar = 0;

  get baseBpm(): number {
    return this.base;
  }

  start(bpm: number): void {
    this.rebase(bpm, 0);
  }

  rebase(bpm: number, barIndex: number): void {
    this.base = bpm;
    this.anchorBar = barIndex;
  }

  /** Counts the steps from `barIndex` on, keeping the chosen tempo (mode switched on mid-run). */
  anchor(barIndex: number): void {
    this.anchorBar = barIndex;
  }

  bpmAt(t: TrainerSettings, barIndex: number): number {
    return rampBpm(this.base, t, barIndex - this.anchorBar);
  }
}
