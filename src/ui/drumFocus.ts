import { t } from '../i18n/i18n';
import { byId } from './dom';

/** How long the two buttons stay over the rings while the drums play. */
const HIDE_AFTER_MS = 3000;

/** The drum rings alone on the screen, for practising from a distance or recording the screen. */
export function mountDrumFocus({
  isRunning,
  toggle,
}: {
  isRunning: () => boolean;
  toggle: () => Promise<void>;
}): { sync(): void } {
  const app = byId('stage').closest<HTMLElement>('.app') as HTMLElement;
  const enter = byId<HTMLButtonElement>('drumFocusBtn');
  const exit = byId<HTMLButtonElement>('drumFocusExitBtn');
  const play = byId<HTMLButtonElement>('drumFocusPlayBtn');
  let timer: ReturnType<typeof setTimeout> | undefined;

  const active = (): boolean => app.classList.contains('is-focus');

  /** Shows the buttons; during playback they go away again on their own. */
  const reveal = (): void => {
    clearTimeout(timer);
    app.classList.remove('is-idle');
    if (active() && isRunning()) {
      timer = setTimeout(() => app.classList.add('is-idle'), HIDE_AFTER_MS);
    }
  };

  const sync = (): void => {
    play.classList.toggle('is-playing', isRunning());
    play.setAttribute('aria-label', t(isRunning() ? 'drums.stop' : 'drums.play'));
    reveal();
  };

  const leave = (): void => {
    if (!active()) return;
    app.classList.remove('is-focus');
    reveal();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  enter.addEventListener('click', () => {
    app.classList.add('is-focus');
    // Where the browser has no full screen (iPhone), the page alone is cleared.
    void document.documentElement.requestFullscreen?.().catch(() => {});
    sync();
  });
  exit.addEventListener('click', leave);
  play.addEventListener('click', () => void toggle());
  // Android's Back and the browser's Esc end full screen without telling our buttons.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) leave();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !document.querySelector('dialog[open]')) leave();
  });
  for (const type of ['pointerdown', 'pointermove']) {
    document.addEventListener(type, () => {
      if (active()) reveal();
    });
  }

  return { sync };
}
