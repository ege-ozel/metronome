import type { Drums } from './drums';

/** Our own recording played along with a drum song. The audio itself stays in this device's
 *  IndexedDB under `id`. */
export interface Track {
  id: string;
  name: string;
  /** The player's own words, such as which bars this is. */
  note: string;
  /** The tempo it was added at; at any other it cannot play in step. */
  bpm: number;
}

export const MAX_TRACK_TEXT = 60;

export function sanitizeTrack(raw: unknown): Track | undefined {
  const { id, name, note, bpm } = (raw ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || typeof bpm !== 'number' || !Number.isFinite(bpm)) return undefined;
  const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TRACK_TEXT) : '');
  return { id, name: text(name), note: text(note), bpm };
}

/** A short mark of what is written on the grid; names, sounds and the track do not change it. */
export function patternFingerprint({ sections }: Drums): string {
  const written = JSON.stringify(
    sections.map((s) => [s.bars, s.repeat, s.meter ?? null, Object.values(s.lanes)]),
  );
  let hash = 0x811c9dc5;
  for (let i = 0; i < written.length; i++) {
    hash = Math.imul(hash ^ written.charCodeAt(i), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Where a pattern came from; null when it was never detected from audio. */
export function patternOrigin(drums: Drums): 'detected' | 'edited' | null {
  if (!drums.detected) return null;
  return drums.detected === patternFingerprint(drums) ? 'detected' : 'edited';
}

/** The tracks of `removed` songs that no song in `kept` plays. */
export function orphanTracks(
  removed: readonly { drums?: Drums }[],
  kept: readonly { drums?: Drums }[],
): string[] {
  const used = new Set(kept.map((song) => song.drums?.track?.id));
  return removed.flatMap(({ drums }) => {
    const id = drums?.track?.id;
    return id && !used.has(id) ? [id] : [];
  });
}

export function startsSong(at: {
  section: number;
  pass: number;
  bar: number;
  beat: number;
}): boolean {
  return at.section === 0 && at.pass === 0 && at.bar === 0 && at.beat === 0;
}
