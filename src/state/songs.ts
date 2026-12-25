import { type Drums, sanitizeDrums } from './drums';
import { accentProfile, type Settings, sanitizeSettings } from './settings';

export const SONGS_KEY = 'metronome.songs.v1';
export const MAX_SONGS = 100;
export const MAX_SONG_NAME = 60;

type SongSettings = Pick<
  Settings,
  | 'bpm'
  | 'beatsPerBar'
  | 'beatUnit'
  | 'levels'
  | 'subdivision'
  | 'subOff'
  | 'swing'
  | 'targetBars'
  | 'loopCount'
>;

/** A saved setup: tempo and rhythm, never sounds (custom sounds only exist on one device). */
export interface Song extends SongSettings {
  id: string;
  name: string;
  drums?: Drums;
  polyrhythm: Pick<Settings['polyrhythm'], 'enabled' | 'a' | 'b' | 'levelsA' | 'levelsB'>;
}

export interface SongBook {
  songs: Song[];
  currentId: string | null;
}

export function captureSong(s: Settings, name: string, id: string): Song {
  const { enabled, a, b, levelsA, levelsB } = s.polyrhythm;
  return {
    id,
    name: name.trim().slice(0, MAX_SONG_NAME),
    bpm: s.bpm,
    beatsPerBar: s.beatsPerBar,
    beatUnit: s.beatUnit,
    levels: [...s.levels],
    subdivision: s.subdivision,
    subOff: [...s.subOff],
    swing: s.swing,
    targetBars: s.targetBars,
    loopCount: s.loopCount,
    polyrhythm: { enabled, a, b, levelsA: [...levelsA], levelsB: [...levelsB] },
  };
}

/** A new song for a drum part read from a file, in the file's tempo and signature. */
export function importedSong(
  current: Settings,
  name: string,
  id: string,
  part: Pick<Song, 'bpm' | 'beatsPerBar' | 'beatUnit'> & { drums: Drums },
): Song {
  const { bpm, beatsPerBar, beatUnit, drums } = part;
  const settings: Settings = {
    ...current,
    bpm,
    beatsPerBar,
    beatUnit,
    swing: 50,
    levels: accentProfile(beatsPerBar, beatUnit),
    polyrhythm: { ...current.polyrhythm, enabled: false },
  };
  return { ...captureSong(sanitizeSettings(settings), name, id), drums };
}

export function songPatch(song: Song, current: Settings): Partial<Settings> {
  const { id: _id, name: _name, drums: _drums, polyrhythm, ...rest } = song;
  return { ...rest, polyrhythm: { ...current.polyrhythm, ...polyrhythm } };
}

/** A song from storage or a link, with every value checked; null without a usable name. */
export function sanitizeSong(raw: unknown, id: string): Song | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { name } = raw as { name?: unknown };
  if (typeof name !== 'string' || !name.trim()) return null;
  const song = captureSong(sanitizeSettings(raw), name, id);
  const drums = sanitizeDrums((raw as { drums?: unknown }).drums);
  return drums ? { ...song, drums } : song;
}

export function moveSong(songs: readonly Song[], id: string, delta: -1 | 1): Song[] {
  const next = [...songs];
  const from = next.findIndex((s) => s.id === id);
  const to = from + delta;
  const a = next[from];
  const b = next[to];
  if (a && b) {
    next[from] = b;
    next[to] = a;
  }
  return next;
}

export function neighbourSong(
  songs: readonly Song[],
  id: string | null,
  delta: -1 | 1,
): Song | undefined {
  const at = songs.findIndex((s) => s.id === id);
  if (at < 0) return songs[0];
  return songs[(at + delta + songs.length) % songs.length];
}

export function loadBook(storage: Pick<Storage, 'getItem'> | undefined): SongBook {
  try {
    const raw = JSON.parse(storage?.getItem(SONGS_KEY) ?? 'null') as Partial<SongBook> | null;
    const songs = (Array.isArray(raw?.songs) ? raw.songs : [])
      .map((s, i) => sanitizeSong(s, typeof s?.id === 'string' ? s.id : `song-${i}`))
      .filter((s): s is Song => s !== null)
      .slice(0, MAX_SONGS);
    const currentId = songs.find((s) => s.id === raw?.currentId)?.id ?? null;
    return { songs, currentId };
  } catch {
    return { songs: [], currentId: null };
  }
}

export function saveBook(storage: Pick<Storage, 'setItem'> | undefined, book: SongBook): void {
  try {
    storage?.setItem(SONGS_KEY, JSON.stringify(book));
  } catch {
    // Storage full or blocked: the list simply doesn't persist.
  }
}
