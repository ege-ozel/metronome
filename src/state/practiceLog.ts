export const LOG_KEY = 'metronome.practice.v1';
export const MIN_SESSION_SECONDS = 30;
const KEPT_DAYS = 365;
/** Flushes come every minute; a much longer gap means the device slept, not practised. */
const MAX_FLUSH_SECONDS = 300;

export interface DayLog {
  /** Seconds played. */
  total: number;
  /** Seconds per song name. */
  songs: Record<string, number>;
}

/** Keyed by local date, `YYYY-MM-DD`. */
export type PracticeLog = Record<string, DayLog>;

export function dayKey(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const dayBefore = (ms: number, back: number): string => {
  const d = new Date(ms);
  d.setDate(d.getDate() - back);
  return dayKey(d.getTime());
};

export function addPractice(
  log: PracticeLog,
  atMs: number,
  seconds: number,
  song?: string,
): PracticeLog {
  if (seconds <= 0) return log;
  const key = dayKey(atMs);
  const day = log[key] ?? { total: 0, songs: {} };
  const songs = song
    ? {
        ...day.songs,
        [song]: (Object.hasOwn(day.songs, song) ? (day.songs[song] ?? 0) : 0) + seconds,
      }
    : day.songs;
  const next = { ...log, [key]: { total: day.total + seconds, songs } };
  return Object.fromEntries(Object.entries(next).sort().slice(-KEPT_DAYS));
}

export interface PracticeSummary {
  today: number;
  /** The last 7 days, today included. */
  week: number;
  /** Days in a row with practice, ending today (or yesterday, before today's first). */
  streak: number;
  /** Per song over the last 7 days, longest first. */
  songs: [string, number][];
}

export function summarize(log: PracticeLog, nowMs: number): PracticeSummary {
  let week = 0;
  const songs = new Map<string, number>();
  for (let back = 0; back < 7; back++) {
    const day = log[dayBefore(nowMs, back)];
    if (!day) continue;
    week += day.total;
    for (const [name, secs] of Object.entries(day.songs)) {
      songs.set(name, (songs.get(name) ?? 0) + secs);
    }
  }
  const today = log[dayKey(nowMs)]?.total ?? 0;
  let streak = 0;
  for (let back = today ? 0 : 1; log[dayBefore(nowMs, back)]; back++) streak++;
  return { today, week, streak, songs: [...songs].sort((a, b) => b[1] - a[1]) };
}

export function sanitizeLog(raw: unknown): PracticeLog {
  if (typeof raw !== 'object' || raw === null) return {};
  const seconds = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.round(v) : 0);
  return Object.fromEntries(
    Object.entries(raw as Record<string, Partial<DayLog> | null>)
      .filter(([key, day]) => /^\d{4}-\d{2}-\d{2}$/.test(key) && seconds(day?.total) > 0)
      .map(([key, day]) => [
        key,
        {
          total: seconds(day?.total),
          songs: Object.fromEntries(
            Object.entries(day?.songs ?? {}).map(([n, v]) => [n, seconds(v)]),
          ),
        },
      ]),
  );
}

export function loadLog(storage: Pick<Storage, 'getItem'> | undefined): PracticeLog {
  try {
    return sanitizeLog(JSON.parse(storage?.getItem(LOG_KEY) ?? 'null'));
  } catch {
    return {};
  }
}

export function saveLog(storage: Pick<Storage, 'setItem'> | undefined, log: PracticeLog): void {
  try {
    storage?.setItem(LOG_KEY, JSON.stringify(log));
  } catch {
    // Storage full or blocked: the log simply doesn't persist.
  }
}

/** One stretch of playing. `flush` and `stop` return the seconds not yet reported. */
export class PracticeSession {
  private startedAt: number | null = null;
  private mark = 0;
  private counted = false;

  start(nowMs: number): void {
    this.startedAt = nowMs;
    this.mark = nowMs;
    this.counted = false;
  }

  flush(nowMs: number): number {
    if (this.startedAt === null) return 0;
    if (!this.counted && nowMs - this.startedAt < MIN_SESSION_SECONDS * 1000) return 0;
    this.counted = true;
    const seconds = Math.min(MAX_FLUSH_SECONDS, Math.round((nowMs - this.mark) / 1000));
    this.mark = nowMs;
    return Math.max(0, seconds);
  }

  stop(nowMs: number): number {
    const seconds = this.flush(nowMs);
    this.startedAt = null;
    return seconds;
  }
}
