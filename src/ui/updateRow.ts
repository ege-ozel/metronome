import { format, getLanguage, t } from '../i18n/i18n';
import { byId } from './dom';
import type { UpdateChecker } from './pwaUpdate';

/** The menu's "Check for updates" button, its answer, and the date of the running version. */
export function mountUpdateRow(checker: UpdateChecker, isRunning: () => boolean): void {
  const button = byId<HTMLButtonElement>('updateBtn');
  const status = byId('updateStatus');

  const showVersion = () => {
    const date = new Date(__BUILD_TIME__).toLocaleString(getLanguage(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    byId('updateVersion').textContent = format('update.version', { date });
  };

  byId('menuBtn').addEventListener('click', () => {
    status.textContent = '';
    showVersion();
  });
  // The language can be changed with the menu open.
  byId('menuDrawer').addEventListener('click', () => {
    showVersion();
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
