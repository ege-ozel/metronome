import { MAX_SONGS, type Song, sanitizeSong } from './songs';

const MAX_LINK_CHARS = 200_000;

/** Songs as URL-safe text. It goes after `#`, which browsers never send to the server. */
export function encodeShare(songs: readonly Song[]): string {
  const json = JSON.stringify(
    { v: 1, songs: songs.map(({ id: _id, ...song }) => song) },
    // A track's audio only exists on one device.
    (key, value) => (key === 'track' ? undefined : value),
  );
  const binary = Array.from(new TextEncoder().encode(json), (b) => String.fromCharCode(b)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The songs in a `#s=…` link, or null when it isn't one or can't be read. */
export function decodeShare(hash: string): Song[] | null {
  if (!hash.startsWith('#s=') || hash.length > MAX_LINK_CHARS) return null;
  try {
    const binary = atob(hash.slice(3).replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes)) as { songs?: unknown };
    if (!Array.isArray(data.songs)) return null;
    const songs = data.songs
      .slice(0, MAX_SONGS)
      .map((s, i) => sanitizeSong(s, `shared-${i}`))
      .filter((s): s is Song => s !== null);
    for (const song of songs) delete song.drums?.track;
    return songs.length ? songs : null;
  } catch {
    return null;
  }
}
