import type { Settings, TrainerSettings } from './settings';
import type { Store } from './store';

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

/** Keeps the tempo the user chose apart from the one the speed trainer has reached: the dial shows
 *  the ramp, and what is saved, and restored on stop, is the chosen tempo. */
export class ChosenTempo {
  private readonly session = new TrainerSession();
  private running = false;
  private ramping = false;
  /** The bar being heard. */
  private bar = 0;

  constructor(
    private readonly store: Store<Settings>,
    save: (settings: Settings) => void,
  ) {
    // One listener for both, so a new tempo is always noted before it is saved.
    store.subscribe((s, prev) => {
      this.follow(s, prev);
      save({ ...s, bpm: this.bpm });
    });
  }

  get bpm(): number {
    return this.running ? this.session.baseBpm : this.store.get().bpm;
  }

  start(): void {
    this.session.start(this.store.get().bpm);
    this.bar = 0;
    this.running = true;
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.show(this.session.baseBpm);
  }

  /** Bar `barIndex` is being heard: with the speed trainer on, the dial shows its tempo. */
  heard(barIndex: number): void {
    this.bar = Math.max(0, barIndex);
    if (this.running && this.store.get().trainer.speedOn) this.show(this.bpmAt(barIndex));
  }

  bpmAt(barIndex: number): number {
    return this.session.bpmAt(this.store.get().trainer, barIndex);
  }

  private show(bpm: number): void {
    if (bpm === this.store.get().bpm) return;
    this.ramping = true;
    this.store.set({ bpm });
    this.ramping = false;
  }

  /** A tempo change that did not come from the ramp is the user's: the ramp restarts from it. */
  private follow(s: Settings, prev: Settings): void {
    if (!this.running || this.ramping) return;
    if (s.bpm !== prev.bpm) this.session.rebase(s.bpm, this.bar);
    else if (s.trainer.speedOn && !prev.trainer.speedOn) this.session.anchor(this.bar);
  }
}
