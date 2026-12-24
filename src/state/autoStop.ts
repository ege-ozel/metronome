export const IDLE_STOP_MS = 60 * 60 * 1000;

/** True once nobody has touched the app for an hour. */
export function isIdleTooLong(lastInputMs: number, nowMs: number): boolean {
  return nowMs - lastInputMs >= IDLE_STOP_MS;
}
