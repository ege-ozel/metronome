import { t } from '../i18n/i18n';
import type { Settings } from '../state/settings';
import type { Store } from '../state/store';
import { byId } from './dom';

type VizTab = 'circular' | 'linear' | 'poly' | 'drums';

/** The top-right tabs. Circle and Line choose how the standard beat is drawn; Poly is the
 *  polyrhythm mode (the same switch as the Signature dialog's), which only has a circular view;
 *  Drums plays the loaded song's drums as rings. */
export function mountVizSwitch({
  store,
  enterDrums,
  leaveDrums,
}: {
  store: Store<Settings>;
  /** False when there is nothing to show yet; the tab then stays where it was. */
  enterDrums: () => boolean;
  leaveDrums: () => void;
}): { leaveDrums(): void } {
  const stage = byId('stage');
  const selector = document.querySelector<HTMLElement>('.seg');
  if (!selector) throw new Error('Missing visualizer selector.');
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.seg-btn[data-viz]'));

  let drums = false;

  const leave = (): void => {
    if (!drums) return;
    drums = false;
    leaveDrums();
    render(store.get());
  };

  const select = (tab: VizTab) => {
    if (tab === 'drums') {
      if (drums || !enterDrums()) return;
      drums = true;
      // Drums run on the standard beat.
      store.set({ polyrhythm: { ...store.get().polyrhythm, enabled: false } });
      render(store.get());
      return;
    }
    leave();
    const polyrhythm = store.get().polyrhythm;
    if (tab === 'poly') {
      store.set({ polyrhythm: { ...polyrhythm, enabled: true } });
    } else {
      // Leaving polyrhythm for a view also sets that view, so Line is reachable in one tap.
      store.set({ visualizer: tab, polyrhythm: { ...polyrhythm, enabled: false } });
    }
  };
  for (const button of buttons) {
    button.addEventListener('click', () => select(button.dataset.viz as VizTab));
  }

  const render = (s: Settings) => {
    const poly = s.polyrhythm.enabled;
    // Polyrhythm switched on elsewhere (dialog, loaded song) takes over from the drums.
    if (poly && drums) {
      drums = false;
      leaveDrums();
    }
    // Polyrhythm only has a circular view. The saved Circle/Line choice is left alone, so
    // turning polyrhythm off brings Line back if it was picked.
    stage.dataset.viz = drums ? 'drums' : poly ? 'circular' : s.visualizer;
    const current: VizTab = drums ? 'drums' : poly ? 'poly' : s.visualizer;
    selector.classList.toggle('is-polyrhythm', poly);
    selector.setAttribute('aria-label', t('viz.ariaLabel'));
    for (const button of buttons) {
      button.setAttribute('aria-checked', String(button.dataset.viz === current));
    }
  };
  render(store.get());
  store.subscribe(render);
  return { leaveDrums: leave };
}
