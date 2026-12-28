import { describe, expect, it, vi } from 'vitest';
import { createUpdateChecker } from '../../src/ui/pwaUpdate';

function setup({ running = false } = {}) {
  let onChange = () => {};
  const state = { visible: true, running };
  const reload = vi.fn();
  const checker = createUpdateChecker({
    isVisible: () => state.visible,
    onVisibilityChange: (listener) => (onChange = listener),
    isRunning: () => state.running,
    reload,
  });
  const registration = {
    update: vi.fn(async () => {}),
    installing: null as object | null,
    waiting: null as object | null,
  };
  return { checker, registration, state, reload, change: () => onChange() };
}

describe('update checker', () => {
  it('looks for a new version each time the app comes back to the screen', () => {
    const { checker, registration, state, change } = setup();
    checker.attach(registration);
    state.visible = false;
    change();
    expect(registration.update).not.toHaveBeenCalled();
    state.visible = true;
    change();
    change();
    expect(registration.update).toHaveBeenCalledTimes(2);
  });

  it('says the app is current when nothing new is being installed', async () => {
    const { checker, registration } = setup();
    checker.attach(registration);
    expect(await checker.check()).toBe('current');
  });

  it('says a version was found when one is installing', async () => {
    const { checker, registration } = setup();
    registration.installing = {};
    checker.attach(registration);
    expect(await checker.check()).toBe('found');
  });

  it('fails without a registration, and when the request fails', async () => {
    const { checker, registration } = setup();
    expect(await checker.check()).toBe('failed');
    registration.update.mockRejectedValue(new Error('offline'));
    checker.attach(registration);
    expect(await checker.check()).toBe('failed');
  });

  it('announces a ready version once', () => {
    const { checker } = setup();
    const listener = vi.fn();
    checker.onReady(listener);
    expect(checker.isReady()).toBe(false);
    checker.markReady();
    checker.markReady();
    expect(checker.isReady()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reloads for a downloaded version once nothing is playing', async () => {
    const { checker, registration, state, reload } = setup({ running: true });
    checker.attach(registration);
    checker.markReady();
    expect(await checker.check()).toBe('found');
    expect(reload).not.toHaveBeenCalled();
    state.running = false;
    await checker.check();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
