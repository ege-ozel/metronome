import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/state/settings';
import { isSilentBar, rampBpm, TrainerSession, trainerSummary } from '../../src/state/trainer';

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
