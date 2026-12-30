import { clampBpm } from '../engine/timing';
import { format, t } from '../i18n/i18n';
import {
  MAX_SILENT_CYCLE_BARS,
  MAX_STEP_BARS,
  MAX_STEP_BPM,
  type Settings,
  type TrainerSettings,
} from '../state/settings';
import type { Store } from '../state/store';
import { trainerSummary } from '../state/trainer';
import { byId, closeOnBackdropClick } from './dom';
import { mountHoldRepeat } from './holdRepeat';
import { mountIntegerInput } from './numericInput';

type NumberField = 'targetBpm' | 'stepBpm' | 'everyBars' | 'playBars' | 'muteBars';
type ToggleField = 'speedOn' | 'silentOn';

const clampTo =
  (max: number) =>
  (n: number): number =>
    Math.min(max, Math.max(1, n));

const NUMBER_FIELDS: Record<NumberField, (n: number) => number> = {
  targetBpm: clampBpm,
  stepBpm: clampTo(MAX_STEP_BPM),
  everyBars: clampTo(MAX_STEP_BARS),
  playBars: clampTo(MAX_SILENT_CYCLE_BARS),
  muteBars: clampTo(MAX_SILENT_CYCLE_BARS),
};

export function mountTrainerDialog({
  store,
  startBpm,
  trackBpm,
}: {
  store: Store<Settings>;
  /** The tempo the ramp starts from: the dial's value before any steps were added. */
  startBpm: () => number;
  trackBpm: () => number | undefined;
}): void {
  const dialog = byId<HTMLDialogElement>('trainerDialog');
  const openButton = byId<HTMLButtonElement>('trainerBtn');
  closeOnBackdropClick(dialog);
  const trackNote = byId('trainerTrackNote');
  openButton.addEventListener('click', () => {
    // Said before the speed trainer is used, not only once the track has gone silent.
    const bpm = trackBpm();
    trackNote.hidden = bpm === undefined;
    trackNote.textContent = bpm === undefined ? '' : format('trainer.trackNote', { bpm });
    dialog.showModal();
  });

  const patch = (change: Partial<TrainerSettings>): void => {
    store.set({ trainer: { ...store.get().trainer, ...change } });
  };

  const toggles = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-toggle]'));
  for (const button of toggles) {
    const field = button.dataset.toggle as ToggleField;
    button.addEventListener('click', () => patch({ [field]: !store.get().trainer[field] }));
  }

  const countInButtons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-countin]'));
  for (const button of countInButtons) {
    button.addEventListener('click', () => patch({ countInBars: Number(button.dataset.countin) }));
  }

  const inputs = new Map<NumberField, HTMLInputElement>();
  for (const row of dialog.querySelectorAll<HTMLElement>('[data-field]')) {
    const field = row.dataset.field as NumberField;
    const [down, up] = row.querySelectorAll('button');
    const input = row.querySelector('input');
    if (!down || !up || !input) throw new Error(`Incomplete trainer field ${field}`);
    const set = (n: number) => patch({ [field]: NUMBER_FIELDS[field](n) });
    mountHoldRepeat(down, () => set(store.get().trainer[field] - 1));
    mountHoldRepeat(up, () => set(store.get().trainer[field] + 1));
    mountIntegerInput(input, set);
    // Show the stored value again after typing something out of range, or nothing.
    input.addEventListener('blur', () => {
      input.value = String(store.get().trainer[field]);
    });
    inputs.set(field, input);
  }

  const render = (s: Settings): void => {
    const summary = s.polyrhythm.enabled ? '' : trainerSummary(s.trainer, startBpm());
    openButton.textContent = summary || t('trainer.title');
    openButton.disabled = s.polyrhythm.enabled;
    openButton.classList.toggle('is-on', summary !== '');
    for (const button of toggles) {
      const on = s.trainer[button.dataset.toggle as ToggleField];
      button.textContent = t(on ? 'trainer.on' : 'trainer.off');
      button.setAttribute('aria-pressed', String(on));
      button.classList.toggle('active', on);
    }
    for (const button of countInButtons) {
      const checked = Number(button.dataset.countin) === s.trainer.countInBars;
      button.setAttribute('aria-checked', String(checked));
    }
    for (const [field, input] of inputs) {
      // Leave a field alone while it is being typed in: clamping would fight the keystrokes.
      if (document.activeElement !== input) input.value = String(s.trainer[field]);
    }
  };
  render(store.get());
  store.subscribe(render);
}
