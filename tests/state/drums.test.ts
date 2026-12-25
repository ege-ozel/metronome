import { describe, expect, it } from 'vitest';
import {
  barPosition,
  cycleStep,
  type Drums,
  emptySection,
  hasHits,
  laneSound,
  loopBeat,
  sanitizeDrums,
  setLaneName,
  setLaneSound,
  songBarOf,
  stepsPerBar,
  stepValue,
  tapBeat,
} from '../../src/state/drums';
import { defaultSettings } from '../../src/state/settings';
import { decodeShare, encodeShare } from '../../src/state/shareLink';
import { captureSong, importedSong, loadBook, songPatch } from '../../src/state/songs';

const song = (name: string, bars: 1 | 2, repeat: number) => ({
  ...emptySection(name),
  bars,
  repeat,
});
const drums: Drums = { sections: [song('a', 1, 2), song('b', 2, 1)] };

describe('drum data', () => {
  it('counts sixteenths per bar from the signature', () => {
    expect([stepsPerBar(4, 4), stepsPerBar(6, 8), stepsPerBar(7, 8), stepsPerBar(5, 16)]).toEqual([
      16, 12, 14, 5,
    ]);
  });

  it('cycles a step off, normal, accent, ghost and back, keeping the string short', () => {
    let lane = '';
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      lane = cycleStep(lane, 4);
      seen.push(stepValue(lane, 4));
    }
    expect(seen).toEqual([1, 2, 3, 0]);
    expect(lane).toBe('');
    expect(cycleStep('', 2)).toBe('001');
  });

  it('finds the section and bar, once, repeating or looping one section', () => {
    const at = (bar: number, repeat = false, loop?: number) =>
      barPosition(drums, bar, { repeat, loop });
    expect(at(0)).toEqual({ section: 0, pass: 0, bar: 0 });
    expect(at(1)).toEqual({ section: 0, pass: 1, bar: 0 });
    expect(at(3)).toEqual({ section: 1, pass: 0, bar: 1 });
    expect(at(4)).toBeNull();
    expect(at(5, true)).toEqual({ section: 0, pass: 1, bar: 0 });
    expect(at(5, false, 1)).toEqual({ section: 1, pass: 0, bar: 1 });
    expect(at(-1)).toBeNull();
  });

  it('drops bad data and clamps the rest', () => {
    expect(sanitizeDrums(undefined)).toBeUndefined();
    expect(sanitizeDrums({ sections: [] })).toBeUndefined();
    const out = sanitizeDrums({
      sections: [
        { name: 'x'.repeat(99), bars: 9, repeat: 999, lanes: { kick: '1x', snare: '0100' } },
        null,
        ...Array.from({ length: 40 }, () => ({})),
      ],
    });
    expect(out?.sections.length).toBe(32);
    expect(out?.sections[0]).toMatchObject({ bars: 1, repeat: 64 });
    expect(out?.sections[0]?.name.length).toBe(24);
    expect(out?.sections[0]?.lanes).toMatchObject({ kick: '', snare: '01' });
  });
});

describe('songs with drums', () => {
  const kick = {
    sections: [{ ...emptySection('Verse'), lanes: { ...emptySection('').lanes, kick: '1' } }],
  };
  const saved = { ...captureSong(defaultSettings(), 'Song', 'a'), drums: kick };

  it('survives storage and a share link, and never reaches the settings', () => {
    const stored = loadBook({ getItem: () => JSON.stringify({ songs: [saved] }) });
    expect(stored.songs[0]?.drums).toEqual(kick);
    expect(decodeShare(`#s=${encodeShare([saved])}`)?.[0]?.drums).toEqual(kick);
    expect('drums' in songPatch(saved, defaultSettings())).toBe(false);
  });
});

describe('drum sounds', () => {
  const drums = () => ({ sections: [emptySection('A')] });

  it('uses the 808 sample until another is picked, and forgets the default again', () => {
    const d: Drums = drums();
    expect(laneSound(d, 'kick')).toBe('builtin:synth_tr808-kick');
    setLaneSound(d, 'kick', 'builtin:synth_tr909-kick');
    expect(laneSound(d, 'kick')).toBe('builtin:synth_tr909-kick');
    setLaneSound(d, 'kick', 'builtin:synth_tr808-kick');
    expect(d.sounds).toBeUndefined();
  });

  it('keeps picked sounds through sanitising and drops bad ones', () => {
    const clean = sanitizeDrums({
      ...drums(),
      sounds: { snare: 'custom:1', tom: 7, clap: 'x'.repeat(200), cowbell: 'a' },
    });
    expect(clean?.sounds).toEqual({ snare: 'custom:1' });
    expect(sanitizeDrums(drums())).not.toHaveProperty('sounds');
  });
});

describe('hasHits', () => {
  it('is false until a step is written', () => {
    const written = { sections: [emptySection('a'), emptySection('b')] };
    expect(hasHits(written)).toBe(false);
    const second = written.sections[1];
    if (second) second.lanes.kick = cycleStep(second.lanes.kick, 4);
    expect(hasHits(written)).toBe(true);
  });
});

describe('lane names', () => {
  it('keeps a song’s own name for a drum and drops an emptied one', () => {
    const named = { sections: [emptySection('a')] } as Drums;
    setLaneName(named, 'tom', '  Floor tom  ');
    expect(named.names).toEqual({ tom: 'Floor tom' });
    expect(sanitizeDrums(JSON.parse(JSON.stringify(named)))?.names).toEqual({ tom: 'Floor tom' });
    setLaneName(named, 'tom', ' ');
    expect(named.names).toBeUndefined();
  });

  it('cuts a long name', () => {
    const named = { sections: [emptySection('a')] } as Drums;
    setLaneName(named, 'kick', 'x'.repeat(40));
    expect(named.names?.kick).toHaveLength(14);
  });
});

describe('editor loops', () => {
  it('repeats one tapped beat, widens to a second, and stops on a tap inside', () => {
    const one = tapBeat(null, 2);
    expect(one).toEqual({ from: 2, to: 2 });
    expect(tapBeat(one, 0)).toEqual({ from: 0, to: 2 });
    expect(tapBeat(one, 2)).toBeNull();
    expect(tapBeat({ from: 0, to: 2 }, 1)).toBeNull();
    expect(tapBeat({ from: 0, to: 1 }, 3)).toEqual({ from: 3, to: 3 });
  });

  it('cycles the beats of the range', () => {
    expect([0, 1, 2, 3, 4].map((n) => loopBeat({ from: 1, to: 2 }, n))).toEqual([1, 2, 1, 2, 1]);
    expect([0, 5].map((n) => loopBeat({ from: 3, to: 3 }, n))).toEqual([3, 3]);
  });

  it('finds where the song continues after a section loop', () => {
    const intro = { ...emptySection('intro'), repeat: 2 };
    const verse = { ...emptySection('verse'), bars: 2 as const, repeat: 3 };
    const drums = { sections: [intro, verse] };
    expect(songBarOf(drums, 0, 9)).toBe(1);
    expect(songBarOf(drums, 1, 0)).toBe(2);
    expect(songBarOf(drums, 1, 7)).toBe(3);
  });
});

describe('song from a drum file', () => {
  it('takes the file’s tempo and signature, straight and without polyrhythm', () => {
    const now = {
      ...defaultSettings(),
      swing: 66,
      polyrhythm: { ...defaultSettings().polyrhythm, enabled: true },
    };
    const drums = {
      sections: [{ ...emptySection('a'), lanes: { ...emptySection('a').lanes, kick: '1' } }],
    };
    const song = importedSong(now, 'x'.repeat(80), 'id', {
      bpm: 180,
      beatsPerBar: 6,
      beatUnit: 8,
      drums,
    });
    expect([song.bpm, song.beatsPerBar, song.beatUnit, song.swing]).toEqual([180, 6, 8, 50]);
    expect(song.levels).toHaveLength(6);
    expect(song.polyrhythm.enabled).toBe(false);
    expect(song.name).toHaveLength(60);
    expect(song.drums).toEqual(drums);
  });
});
