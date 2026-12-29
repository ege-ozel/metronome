/** Switches of the drum screen that belong to the device, not to a song. */
const CLICK_KEY = 'metronome.drumClick';
const LOCK_KEY = 'metronome.drumLock';

function load(
  storage: Pick<Storage, 'getItem'> | undefined,
  key: string,
  fallback: boolean,
): boolean {
  try {
    const value = storage?.getItem(key);
    return value === 'on' || value === 'off' ? value === 'on' : fallback;
  } catch {
    return fallback;
  }
}

function save(storage: Pick<Storage, 'setItem'> | undefined, key: string, on: boolean): void {
  try {
    storage?.setItem(key, on ? 'on' : 'off');
  } catch {
    // Full or blocked storage: the choice lasts until the page is closed.
  }
}

/** The metronome click over the drums. On until switched off: with one hit in a bar and no click,
 *  only the bar is heard, and the tempo seems a quarter of what the screen says. */
export const loadDrumClick = (storage: Pick<Storage, 'getItem'> | undefined): boolean =>
  load(storage, CLICK_KEY, true);
export const saveDrumClick = (storage: Pick<Storage, 'setItem'> | undefined, on: boolean): void =>
  save(storage, CLICK_KEY, on);

/** The lock on the grid. Until chosen, on where a finger that only means to scroll would write. */
export const loadDrumLock = (
  storage: Pick<Storage, 'getItem'> | undefined,
  touch: boolean,
): boolean => load(storage, LOCK_KEY, touch);
export const saveDrumLock = (storage: Pick<Storage, 'setItem'> | undefined, on: boolean): void =>
  save(storage, LOCK_KEY, on);
