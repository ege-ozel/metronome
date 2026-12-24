import { format, t } from '../i18n/i18n';
import { type PracticeLog, summarize } from '../state/practiceLog';
import { mountDeleteConfirm } from './deleteConfirm';
import { byId } from './dom';

const duration = (seconds: number): string => {
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? format('log.minutes', { m: minutes })
    : format('log.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });
};

/** The practice log section of the menu drawer, redrawn each time the drawer opens. */
export function mountPracticeLogView({
  getLog,
  clear,
}: {
  getLog: () => PracticeLog;
  clear: () => void;
}): void {
  const drawer = byId<HTMLDialogElement>('menuDrawer');
  const stats = byId('logStats');
  const songs = byId('logSongs');
  const clearButton = byId<HTMLButtonElement>('logClearBtn');

  const line = (label: string, value: string): HTMLLIElement => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = label;
    const amount = document.createElement('b');
    amount.textContent = value;
    item.append(name, amount);
    return item;
  };

  const render = (): void => {
    const s = summarize(getLog(), Date.now());
    stats.replaceChildren(
      line(t('log.today'), duration(s.today)),
      line(t('log.week'), duration(s.week)),
      line(t('log.streak'), format('log.days', { n: s.streak })),
    );
    songs.replaceChildren(...s.songs.map(([name, secs]) => line(name, duration(secs))));
    clearButton.hidden = Object.keys(getLog()).length === 0;
  };

  clearButton.innerHTML = byId('practiceDeleteBtn').innerHTML;
  mountDeleteConfirm(clearButton, () => {
    clear();
    render();
  });
  new MutationObserver(() => {
    if (drawer.open) render();
  }).observe(drawer, { attributes: true, attributeFilter: ['open'] });
}
