export type UpdateResult = 'found' | 'current' | 'failed';

/** The part of ServiceWorkerRegistration this needs. */
export interface UpdateRegistration {
  update(): Promise<unknown>;
  installing: unknown;
  waiting: unknown;
}

export interface UpdateCheckerDeps {
  isVisible(): boolean;
  onVisibilityChange(listener: () => void): void;
  isRunning(): boolean;
  reload(): void;
}

/**
 * Asks the browser for a new version. Left to itself it mostly looks when the app is opened, so an
 * app resumed from the background could stay old for a long time; this also looks on each return.
 * Loading what was found is pwaReload's job, except for a tap on the menu row once the new version
 * is already here and nothing is playing.
 */
export function createUpdateChecker(deps: UpdateCheckerDeps) {
  let registration: UpdateRegistration | null = null;
  let ready = false;
  const readyListeners: (() => void)[] = [];

  async function ask(): Promise<UpdateResult> {
    if (!registration) return 'failed';
    try {
      await registration.update();
    } catch {
      return 'failed';
    }
    return registration.installing || registration.waiting ? 'found' : 'current';
  }

  deps.onVisibilityChange(() => {
    if (deps.isVisible()) void ask();
  });

  return {
    attach(value: UpdateRegistration): void {
      registration = value;
    },
    /** The new version has taken over and is waiting for a reload. */
    markReady(): void {
      if (ready) return;
      ready = true;
      for (const listener of readyListeners) listener();
    },
    isReady: () => ready,
    onReady(listener: () => void): void {
      readyListeners.push(listener);
    },
    async check(): Promise<UpdateResult> {
      if (!ready) return ask();
      if (!deps.isRunning()) deps.reload();
      return 'found';
    },
  };
}
export type UpdateChecker = ReturnType<typeof createUpdateChecker>;
