# Training Modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a speed trainer and silent bars to Chronobeat.

**Architecture:** Tempo and silence are pure functions of the bar index (`src/state/trainer.ts`). The `Scheduler` passes the bar index to `getPattern` and copies `silent` onto each `BeatEvent`. The dial follows the heard tempo through the existing store.

**Tech Stack:** TypeScript, Vite, Vitest, Web Audio. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-training-modes-design.md`

## Global Constraints

- Only `AudioContext.currentTime` and the look-ahead `Scheduler` decide when a click sounds.
- Visuals follow heard time.
- Both modes are inactive while `polyrhythm.enabled`.
- UI strings in English and Turkish.
- Work on branch `feature/training-modes`, no worktrees. `npm run lint && npm test && npm run build` before any push; never push without the owner's approval.

## Review Focus

- Dial turned mid-run: the new value becomes the base and the ramp restarts from that bar (Task 1 test).
- Target at or below the current tempo: tempo never changes (Task 1 test).
- App closed mid-run: the saved tempo must be the start tempo, not the ramped one (Task 3).
- Stop during a silent bar: the visualiser must not stay dark (Task 3).
- Time signature changed mid-run: no crash, counting continues by bar index (Task 2 test).

---

### Task 1: Settings and pure trainer logic

**Files:** Create `src/state/trainer.ts`, `tests/state/trainer.test.ts`. Modify `src/state/settings.ts`, `tests/state/settings.test.ts`.

**Produces:**
- `Settings.trainer: TrainerSettings = { speedOn: boolean; targetBpm: number; stepBpm: number; everyBars: number; silentOn: boolean; playBars: number; muteBars: number }`
- Defaults `{ false, 140, 2, 4, false, 3, 1 }`. Ranges: target via `clampBpm`, step 1–20, every 1–32, play 1–16, mute 1–16; out of range falls back to the default.
- `rampBpm(base: number, t: TrainerSettings, barsSinceAnchor: number): number`
- `isSilentBar(t: TrainerSettings, barIndex: number): boolean`
- `trainerSummary(t: TrainerSettings, base: number): string`
- `class TrainerSession { start(bpm): void; rebase(bpm, barIndex): void; bpmAt(t, barIndex): number; get baseBpm(): number }`

- [ ] **Step 1: Write failing tests**

```ts
const t = { ...DEFAULT_SETTINGS.trainer, speedOn: true, targetBpm: 90, stepBpm: 4, everyBars: 2 };
expect([0, 1, 2, 4, 6, 40].map((b) => rampBpm(80, t, b))).toEqual([80, 80, 84, 88, 90, 90]);
expect(rampBpm(100, t, 40)).toBe(100); // target below base
expect(rampBpm(80, { ...t, speedOn: false }, 40)).toBe(80);

const s = { ...DEFAULT_SETTINGS.trainer, silentOn: true, playBars: 3, muteBars: 1 };
expect([0, 1, 2, 3, 4, 7].map((b) => isSilentBar(s, b))).toEqual([false, false, false, true, false, true]);
expect(isSilentBar({ ...s, silentOn: false }, 3)).toBe(false);

const run = new TrainerSession();
run.start(80);
run.rebase(70, 5);
expect([run.bpmAt(t, 5), run.bpmAt(t, 7), run.baseBpm]).toEqual([70, 74, 70]);

expect(trainerSummary({ ...t, silentOn: true }, 80)).toBe('80→90 · +4/2 · 3+1');
expect(sanitizeSettings({ trainer: { stepBpm: 999, silentOn: true } }).trainer)
  .toEqual({ ...DEFAULT_SETTINGS.trainer, silentOn: true });
```

- [ ] **Step 2:** `npm test -- trainer settings` fails (module missing).
- [ ] **Step 3:** Implement. `defaultSettings()` must copy the nested object.
- [ ] **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: add trainer settings and bar-index logic`.

### Task 2: Scheduler and audio

**Files:** Modify `src/engine/scheduler.ts`, `src/engine/audioEngine.ts`, `tests/engine/scheduler.test.ts`.

**Produces:**
- `getPattern: (barIndex: number) => Pattern` (also used in `skipMissed`)
- `Pattern.silent?: boolean`, `BeatEvent.silent: boolean`
- `AudioEngineOptions.onRunStart?: () => void`, called before `scheduler.start` in `start()` and `switchMode()`; `onRunStop?: () => void`, called from `stop()`.

- [ ] **Step 1: Failing tests** in `scheduler.test.ts`: with `getPattern: (bar) => ({ ...base, bpm: bar === 0 ? 60 : 120, silent: bar === 1 })` and 4 beats per bar, the gap between beats is 1 s in bar 0 and 0.5 s from the first beat of bar 1; every bar-1 beat has `silent === true`; `onSubdivision` is never called for bar 1. Second test: `beatsPerBar` shrinks from 4 to 2 mid-bar and `barIndex` still increases by one per bar.
- [ ] **Step 2:** `npm test -- scheduler` fails.
- [ ] **Step 3:** Implement. `playBeat` pushes to the timeline, then returns early when `beat.silent`.
- [ ] **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: schedule by bar index and support silent bars`.

### Task 3: UI and wiring

**Files:** Create `src/ui/trainerDialog.ts`. Modify `index.html`, `src/main.ts`, `src/viz/vizController.ts` (beat callback also passes `silent`), `src/i18n/translations.ts`, `src/styles.css`.

**Consumes:** everything from Tasks 1 and 2.

**Produces:** `mountTrainerDialog({ store }: { store: Store<Settings> }): void`

- [ ] **Step 1:** Add button `#trainerBtn` beside `.bar-counter-wrap` and `<dialog id="trainerDialog" class="sheet">` built like `barCounterDialog`: two on/off sections with the number steppers. Button label is "Training" / "Antrenman", replaced by `trainerSummary` while a mode is on; disabled while polyrhythm is on.
- [ ] **Step 2:** In `main.ts`, `getPattern(barIndex)` returns the cached pattern with `bpm` from `TrainerSession.bpmAt` and `silent` from `isSilentBar`. On each heard beat: `store.set({ bpm })` when the ramped value differs; a `bpm` change the trainer did not write calls `rebase`. `onRunStop` and `pagehide` restore `baseBpm`.
- [ ] **Step 3:** On a heard silent beat: no knob flash, no dial pulse, no vibration, and `#stage` gets `data-silent="true"` (CSS fades `#viz` to opacity 0). `onRunStop` removes it.
- [ ] **Step 4:** `npm run lint && npm test && npm run build` passes.
- [ ] **Step 5:** In the browser (`npm run dev`), check in both languages, at 375 px and desktop: ramp 120→130 +5/1 and stop (dial returns to 120); silent 1+1 goes dark and quiet; stop during a silent bar; dial turned mid-ramp; reload mid-ramp; polyrhythm disables the button.
- [ ] **Step 6:** Commit `feat: add training dialog`.
