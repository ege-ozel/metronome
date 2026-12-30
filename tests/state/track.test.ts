import { describe, expect, it } from 'vitest';
import { type Drums, emptySection, sanitizeDrums } from '../../src/state/drums';
import { DEFAULT_SETTINGS } from '../../src/state/settings';
import { decodeShare, encodeShare } from '../../src/state/shareLink';
import { captureSong } from '../../src/state/songs';
import {
  orphanTracks,
  patternFingerprint,
  patternOrigin,
  sanitizeTrack,
  startsSong,
} from '../../src/state/track';

const track = { id: 'track:1', name: 'Memento Mori', note: 'bars 64-71', bpm: 174 };

const drums = (): Drums => {
  const section = emptySection('A');
  section.lanes.kick = '1';
  return { sections: [section] };
};

describe('sanitizeTrack', () => {
  it('keeps a whole track and trims long texts', () => {
    expect(sanitizeTrack(track)).toEqual(track);
    expect(sanitizeTrack({ ...track, note: 'x'.repeat(200) })?.note).toHaveLength(60);
  });

  it('drops one without an id or a tempo', () => {
    expect(sanitizeTrack({ ...track, id: 3 })).toBeUndefined();
    expect(sanitizeTrack({ ...track, bpm: 'fast' })).toBeUndefined();
    expect(sanitizeTrack(null)).toBeUndefined();
  });
});

describe('patternOrigin', () => {
  it('is nothing for a hand-written pattern', () => {
    expect(patternOrigin(drums())).toBeNull();
  });

  it('tells a detected pattern from an edited one', () => {
    const detected = drums();
    detected.detected = patternFingerprint(detected);
    expect(patternOrigin(detected)).toBe('detected');
    const section = detected.sections[0];
    if (section) section.lanes.snare = '01';
    expect(patternOrigin(detected)).toBe('edited');
  });

  it('does not count a renamed section as an edit', () => {
    const detected = drums();
    detected.detected = patternFingerprint(detected);
    const section = detected.sections[0];
    if (section) section.name = 'Intro';
    expect(patternOrigin(detected)).toBe('detected');
  });
});

describe('startsSong', () => {
  it('is true on the first beat of the song only', () => {
    expect(startsSong({ section: 0, pass: 0, bar: 0, beat: 0 })).toBe(true);
    for (const key of ['section', 'pass', 'bar', 'beat'] as const) {
      expect(startsSong({ section: 0, pass: 0, bar: 0, beat: 0, [key]: 1 })).toBe(false);
    }
  });
});

describe('saved and shared songs', () => {
  it('keeps the track and the fingerprint when read back', () => {
    const saved = { ...drums(), track, detected: 'abc' };
    expect(sanitizeDrums(saved)).toMatchObject({ track, detected: 'abc' });
  });

  it('never puts the track in a share link', () => {
    const song = {
      ...captureSong(DEFAULT_SETTINGS, 'S', '1'),
      drums: { ...drums(), track, detected: 'abc' },
    };
    const link = `#s=${encodeShare([song])}`;
    const shared = decodeShare(link)?.[0]?.drums;
    expect(shared?.track).toBeUndefined();
    expect(shared?.detected).toBe('abc');
  });
});

describe('orphanTracks', () => {
  const song = (id: string) => ({
    drums: { sections: [], track: { id, name: '', note: '', bpm: 100 } },
  });

  it('names a removed song track that no other song plays', () => {
    expect(orphanTracks([song('a')], [song('b'), {}])).toEqual(['a']);
  });

  it('keeps a track another song still plays', () => {
    expect(orphanTracks([song('a')], [song('a')])).toEqual([]);
  });
});
