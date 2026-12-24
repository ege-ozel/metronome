import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/state/settings';
import { addPractice, PracticeSession, sanitizeLog, summarize } from '../../src/state/practiceLog';
import { decodeShare, encodeShare } from '../../src/state/shareLink';
import { captureSong, loadBook, moveSong, neighbourSong, songPatch } from '../../src/state/songs';

const settings = { ...defaultSettings(), bpm: 92, swing: 66, targetBars: 32 };

describe('songs', () => {
  it('captures a setup and puts it back without touching sounds', () => {
    const song = captureSong(settings, '  Şarkı  ', 'a');
    expect([song.name, song.bpm, song.swing, song.targetBars]).toEqual(['Şarkı', 92, 66, 32]);
    const now = defaultSettings();
    now.polyrhythm = { ...now.polyrhythm, soundIdA: 'mine' };
    const patch = songPatch(song, now);
    expect(patch.bpm).toBe(92);
    expect(patch.polyrhythm?.soundIdA).toBe('mine');
    expect('accentSoundId' in patch).toBe(false);
  });

  it('reorders and steps through the list, wrapping around', () => {
    const list = ['a', 'b', 'c'].map((id) => captureSong(settings, id, id));
    expect(moveSong(list, 'c', -1).map((s) => s.id)).toEqual(['a', 'c', 'b']);
    expect(moveSong(list, 'a', -1).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(neighbourSong(list, 'c', 1)?.id).toBe('a');
    expect(neighbourSong(list, 'a', -1)?.id).toBe('c');
  });

  it('survives broken storage', () => {
    expect(loadBook({ getItem: () => '{oops' })).toEqual({ songs: [], currentId: null });
  });
});

describe('share link', () => {
  it('round-trips songs with Turkish names', () => {
    const song = captureSong(settings, 'Gülümse, ağır', 'a');
    const back = decodeShare(`#s=${encodeShare([song])}`);
    expect(back?.map(({ id: _, ...s }) => s)).toEqual([(({ id: _, ...s }) => s)(song)]);
  });

  it('rejects junk and clamps hostile values', () => {
    expect([decodeShare('#s=%%%'), decodeShare('#other'), decodeShare('')]).toEqual([
      null,
      null,
      null,
    ]);
    const bad = btoa(JSON.stringify({ v: 1, songs: [{ name: 'x', bpm: 99999 }, { bpm: 1 }] }));
    const back = decodeShare(`#s=${bad}`);
    expect(back?.length).toBe(1);
    expect(back?.[0]?.bpm).toBeLessThanOrEqual(400);
  });
});

describe('practice log', () => {
  it('ignores tries under 30 s and counts each second once', () => {
    const s = new PracticeSession();
    s.start(0);
    expect(s.stop(29_000)).toBe(0);
    s.start(0);
    expect(s.flush(20_000)).toBe(0);
    expect(s.flush(60_000)).toBe(60);
    expect(s.stop(75_000)).toBe(15);
    expect(s.stop(90_000)).toBe(0);
  });

  it('sums today, the last 7 days, the streak and per song', () => {
    const day = (d: number) => new Date(2026, 11, d, 12).getTime();
    let log = addPractice({}, day(24), 100, 'A');
    log = addPractice(log, day(23), 50);
    log = addPractice(log, day(22), 10, 'A');
    log = addPractice(log, day(10), 500);
    const sum = summarize(sanitizeLog(JSON.parse(JSON.stringify(log))), day(24));
    expect(sum).toEqual({ today: 100, week: 160, streak: 3, songs: [['A', 110]] });
  });
});
