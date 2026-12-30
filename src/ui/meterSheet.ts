import { format, t } from '../i18n/i18n';
import { meterText, parseMeter, type SectionMeter } from '../state/drums';
import { byId, closeOnBackdropClick } from './dom';

type Unit = SectionMeter['beatUnit'];

/** The signatures in quarters are picked at once; those in eighths open to their groupings. */
const QUARTERS = [2, 3, 4, 5, 7];
const EIGHTHS: Record<number, number[][]> = {
  5: [
    [3, 2],
    [2, 3],
  ],
  6: [[2, 2, 2]],
  7: [
    [2, 2, 3],
    [3, 2, 2],
    [2, 3, 2],
  ],
  9: [
    [2, 2, 2, 3],
    [3, 2, 2, 2],
  ],
  10: [
    [3, 2, 2, 3],
    [3, 3, 2, 2],
  ],
  12: [[2, 2, 2, 2, 2, 2]],
};

/** The app's own list of signatures for a section, with a field for any other. */
export function mountMeterSheet() {
  const dialog = byId<HTMLDialogElement>('drumMeterDialog');
  const options = byId('drumMeterOptions');
  const groupings = byId('drumMeterGroups');
  const input = byId<HTMLInputElement>('drumMeterInput');
  const units = [...byId('drumMeterUnits').querySelectorAll<HTMLButtonElement>('button')];
  const error = byId('drumMeterError');
  let pick: (meter: SectionMeter | null) => void = () => {};
  let own: SectionMeter | undefined;
  let unit: Unit = 8;
  let open: number | null = null;

  const choose = (meter: SectionMeter | null): void => {
    dialog.close();
    pick(meter);
  };

  const chip = (text: string, pressed: boolean, tap: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.textContent = text;
    button.setAttribute('aria-pressed', String(pressed));
    button.addEventListener('click', tap);
    return button;
  };

  const showUnit = (): void => {
    for (const b of units) b.setAttribute('aria-pressed', String(Number(b.dataset.unit) === unit));
  };

  function render(songText: string): void {
    const is = (beats: number, of: Unit): boolean =>
      own?.beatsPerBar === beats && own.beatUnit === of;
    options.replaceChildren(
      chip(songText, !own, () => choose(null)),
      ...QUARTERS.map((beats) =>
        chip(`${beats}/4`, is(beats, 4), () => choose({ beatsPerBar: beats, beatUnit: 4 })),
      ),
      ...Object.keys(EIGHTHS).map((key) => {
        const beats = Number(key);
        const button = chip(`${beats}/8 \u25BE`, is(beats, 8), () => {
          open = open === beats ? null : beats;
          render(songText);
        });
        button.setAttribute('aria-expanded', String(open === beats));
        return button;
      }),
    );
    groupings.hidden = open === null;
    if (open === null) return;
    const beats = open;
    const plain: SectionMeter = { beatsPerBar: beats, beatUnit: 8 };
    groupings.replaceChildren(
      ...[plain, ...(EIGHTHS[beats] ?? []).map((groups) => ({ ...plain, groups }))].map((meter) =>
        chip(
          meter.groups?.join('+') ?? format('drums.meterPlain', { sig: meterText(plain) }),
          own !== undefined && meterText(own) === meterText(meter),
          () => choose(meter),
        ),
      ),
    );
  }

  closeOnBackdropClick(dialog);
  for (const button of units) {
    button.addEventListener('click', () => {
      unit = Number(button.dataset.unit) as Unit;
      showUnit();
    });
  }
  const apply = (): void => {
    const meter = parseMeter(input.value, unit);
    if (meter) choose(meter);
    else error.textContent = t('drums.meterBad');
  };
  byId('drumMeterSet').addEventListener('click', apply);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') apply();
  });
  input.addEventListener('input', () => {
    error.textContent = '';
  });

  return {
    show(current: SectionMeter | undefined, songText: string, onPick: typeof pick): void {
      own = current;
      pick = onPick;
      unit = current?.beatUnit ?? 8;
      open = current?.beatUnit === 8 && EIGHTHS[current.beatsPerBar] ? current.beatsPerBar : null;
      input.value = current?.groups?.join('+') ?? String(current?.beatsPerBar ?? '');
      error.textContent = '';
      showUnit();
      render(songText);
      dialog.showModal();
    },
  };
}
