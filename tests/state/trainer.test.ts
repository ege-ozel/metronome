import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/state/settings';
import { createStore } from '../../src/state/store';
import {
  ChosenTempo,
  isSilentBar,
  rampBpm,
  TrainerSession,
  trainerSummary,
} from '../../src/state/trainer';

const t = { ...DEFAULT_SETTINGS.trainer, speedOn: true, targetBpm: 90, stepBpm: 4, everyBars: 2 };
const s = { ...DEFAULT_SETTINGS.trainer, silentOn: true, playBars: 3, muteBars: 1 };

describe('speed trainer', () => {
  it('steps every N bars and holds at the target', () => {
    expect([0, 1, 2, 4, 6, 40].map((b) => rampBpm(80, t, b))).toEqual([80, 80, 84, 88, 90, 90]);
  });

  it('leaves the tempo alone when the target is not above it, or when off', () => {
    expect(rampBpm(100, t, 40)).toBe(100);
    expect(rampBpm(80, { ...t, speedOn: false }, 40)).toBe(80);
  });

  it('restarts the ramp from the bar where the user changed the tempo', () => {
    const run = new TrainerSession();
    run.start(80);
    run.rebase(70, 5);
    expect([run.bpmAt(t, 5), run.bpmAt(t, 7), run.baseBpm]).toEqual([70, 74, 70]);
  });
});

describe('silent bars', () => {
  it('mutes the last M bars of each cycle', () => {
    expect([0, 1, 2, 3, 4, 7].map((b) => isSilentBar(s, b))).toEqual([
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
    expect(isSilentBar({ ...s, silentOn: false }, 3)).toBe(false);
  });
});

describe('summary and persistence', () => {
  it('summarises the active modes', () => {
    expect(trainerSummary({ ...t, silentOn: true }, 80)).toBe('80→90 · +4/2 · 3+1');
    expect(trainerSummary(DEFAULT_SETTINGS.trainer, 80)).toBe('');
  });

  it('replaces out-of-range stored values with defaults', () => {
    expect(sanitizeSettings({ trainer: { stepBpm: 999, silentOn: true } }).trainer).toEqual({
      ...DEFAULT_SETTINGS.trainer,
      silentOn: true,
    });
  });
});

describe('switching the trainer on mid-run', () => {
  it('counts steps from that bar without changing the chosen tempo', () => {
    const run = new TrainerSession();
    run.start(80);
    run.anchor(40);
    expect([run.bpmAt(t, 40), run.bpmAt(t, 42), run.baseBpm]).toEqual([80, 84, 80]);
  });
});

describe('the chosen tempo', () => {
  const start = (trainer: Partial<typeof t> = {}) => {
    const store = createStore({
      ...DEFAULT_SETTINGS,
      bpm: 80,
      trainer: { ...DEFAULT_SETTINGS.trainer, ...trainer },
    });
    const saved: number[] = [];
    const tempo = new ChosenTempo(store, (settings) => saved.push(settings.bpm));
    tempo.start();
    return { store, saved, tempo };
  };

  it('is saved with the change that chose it, also while playing', () => {
    const { store, saved, tempo } = start();
    store.set({ bpm: 81 });
    store.set({ bpm: 200 });
    expect(saved).toEqual([81, 200]);
    tempo.stop();
    expect(store.get().bpm).toBe(200);
    store.set({ bpm: 90 });
    expect(saved.at(-1)).toBe(90);
  });

  it('is saved in place of the tempo the speed trainer has reached, and comes back on stop', () => {
    const { store, saved, tempo } = start(t);
    tempo.heard(2);
    expect([store.get().bpm, saved.at(-1), tempo.bpm]).toEqual([84, 80, 80]);
    // The user turns the dial in bar 2: the ramp goes on from there.
    store.set({ bpm: 70 });
    tempo.heard(4);
    expect([store.get().bpm, saved.at(-1)]).toEqual([74, 70]);
    tempo.stop();
    expect([store.get().bpm, saved.at(-1)]).toEqual([70, 70]);
  });

  it('counts the steps from the bar in which the trainer is switched on', () => {
    const { store, tempo } = start();
    tempo.heard(40);
    store.set({ trainer: { ...store.get().trainer, ...t } });
    expect([tempo.bpmAt(40), tempo.bpmAt(42)]).toEqual([80, 84]);
  });
});
