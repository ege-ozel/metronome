import { format, getLanguage, t } from '../i18n/i18n';
import { byId } from './dom';
import type { UpdateChecker } from './pwaUpdate';

/**
 * The menu's "Check for updates" button, its answer, and the date of the running version. A new
 * version that arrives during playback also puts a dot on the menu button, and a button at the top
 * of the menu that loads it, until it is loaded.
 */
export function mountUpdateRow(checker: UpdateChecker, isRunning: () => boolean): void {
  const button = byId<HTMLButtonElement>('updateBtn');
  const status = byId('updateStatus');
  const note = byId('updateNowNote');

  const showVersion = () => {
    const date = new Date(__BUILD_TIME__).toLocaleString(getLanguage(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    byId('updateVersion').textContent = format('update.version', { date });
  };

  byId('menuBtn').addEventListener('click', () => {
    note.textContent = checker.isReady()
      ? t(isRunning() ? 'update.stopFirst' : 'update.ready')
      : '';
    status.textContent = checker.isReady()
      ? t(isRunning() ? 'update.waiting' : 'update.ready')
      : '';
    showVersion();
  });
  // The language can be changed with the menu open.
  byId('menuDrawer').addEventListener('click', () => {
    showVersion();
  });

  checker.onReady(() => {
    const menuBtn = byId('menuBtn');
    byId('updateDot').hidden = false;
    byId('updateBanner').hidden = false;
    note.textContent = t(isRunning() ? 'update.stopFirst' : 'update.ready');
    // Through the data attribute, so a language change keeps the longer label.
    menuBtn.dataset.i18nAriaLabel = 'menu.ariaLabelUpdate';
    menuBtn.setAttribute('aria-label', t('menu.ariaLabelUpdate'));
  });

  // Reloads, unless something is playing: that is never cut off.
  byId('updateNowBtn').addEventListener('click', () => {
    if (isRunning()) note.textContent = t('update.stopFirst');
    else void checker.check();
  });

  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = t('update.checking');
    const result = await checker.check();
    const key = result === 'found' && isRunning() ? 'update.waiting' : `update.${result}`;
    status.textContent = t(key);
    button.disabled = false;
  });
}
