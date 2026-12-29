import { describe, expect, it } from 'vitest';
import { secondsPerBeat } from '../../src/engine/timing';
import { MidiError, midiDrums } from '../../src/state/midiImport';
import { DEFAULT_SETTINGS, patternFromSettings } from '../../src/state/settings';

const TPQ = 96;
const STEP = TPQ / 4;

const varLen = (n: number): number[] => {
  const out = [n & 0x7f];
  for (let v = n >> 7; v > 0; v >>= 7) out.unshift((v & 0x7f) | 0x80);
  return out;
};
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** Events are [absolute tick, ...bytes]; one track, format 0. */
const midi = (events: number[][], division = TPQ): Uint8Array => {
  let last = 0;
  const body = [...events]
    .sort((a, b) => (a[0] as number) - (b[0] as number))
    .flatMap(([tick = 0, ...bytes]) => {
      const delta = tick - last;
      last = tick;
      return [...varLen(delta), ...bytes];
    });
  body.push(0, 0xff, 0x2f, 0);
  return new Uint8Array([
    ...text('MThd'),
    ...u32(6),
    0,
    0,
    0,
    1,
    division >> 8,
    division & 255,
    ...text('MTrk'),
    ...u32(body.length),
    ...body,
  ]);
};
const hit = (step: number, note: number, velocity = 90, channel = 9): number[] => [
  step * STEP,
  0x90 | channel,
  note,
  velocity,
];
const tempo = (bpm: number, tick = 0): number[] => {
  const us = Math.round(60_000_000 / bpm);
  return [tick, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255];
};
const signature = (beats: number, power: number): number[] => [
  0,
  0xff,
  0x58,
  4,
  beats,
  power,
  24,
  8,
];
const name = (n: number): string => `Part ${n}`;
const read = (events: number[][]) => midiDrums(midi(events), name);

describe('MIDI drums', () => {
  it('reads tempo, kit notes and velocities', () => {
    const song = read([
      tempo(96),
      hit(0, 36),
      hit(4, 38, 120),
      hit(2, 42, 30),
      hit(6, 46),
      hit(8, 45),
      hit(10, 39),
    ]);
    expect([song.bpm, song.beatsPerBar, song.beatUnit]).toEqual([96, 4, 4]);
    expect(song.drums.sections).toHaveLength(1);
    expect(song.drums.sections[0]?.lanes).toEqual({
      kick: '1',
      snare: '00002',
      hat: '003',
      openHat: '0000001',
      tom: '000000001',
      clap: '00000000001',
    });
    expect([song.skippedNotes, song.droppedBars]).toEqual([0, 0]);
  });

  it('rounds to the nearest sixteenth and keeps the stronger of two hits', () => {
    const song = read([[STEP + 5, 0x99, 36, 90], [2 * STEP - 3, 0x99, 38, 40], hit(2, 40, 127)]);
    expect(song.drums.sections[0]?.lanes.kick).toBe('01');
    expect(song.drums.sections[0]?.lanes.snare).toBe('002');
  });

  it('joins equal bars and skips the empty lead-in', () => {
    const bar = (n: number, note: number) => hit(n * 16, note);
    const song = read([bar(1, 36), bar(2, 36), bar(3, 38), bar(4, 36)]);
    expect(song.drums.sections.map((s) => [s.name, s.repeat])).toEqual([
      ['Part 1', 2],
      ['Part 2', 1],
      ['Part 3', 1],
    ]);
  });

  it('stops at 32 sections and says how many bars were left', () => {
    const events = Array.from({ length: 40 }, (_, i) => hit(i * 16 + (i % 2), 36));
    const song = read(events);
    expect(song.drums.sections).toHaveLength(32);
    expect(song.droppedBars).toBe(8);
  });

  it('takes the signature, and counts tempo in its beats', () => {
    const song = read([tempo(60), signature(7, 3), hit(0, 36), hit(14, 36)]);
    expect([song.bpm, song.beatsPerBar, song.beatUnit]).toEqual([120, 7, 8]);
    expect(song.drums.sections[0]?.repeat).toBe(2);
  });

  it('counts a compound meter in dotted quarters, so its notes keep their length', () => {
    for (const beats of [6, 9, 12]) {
      const song = read([tempo(120), signature(beats, 3), hit(0, 36)]);
      expect([song.bpm, song.beatsPerBar, song.beatUnit]).toEqual([80, beats, 8]);
      const { bpm, pulsesPerBeat } = patternFromSettings({ ...DEFAULT_SETTINGS, ...song });
      // An eighth at 120 quarters a minute.
      expect(secondsPerBeat(bpm) / pulsesPerBeat).toBeCloseTo(0.25);
    }
  });

  it('counts notes it has no drum for', () => {
    expect(read([hit(0, 36), hit(1, 75), hit(2, 76)]).skippedNotes).toBe(2);
  });

  it('uses the drum channel when it has notes, and every channel otherwise', () => {
    expect(read([hit(0, 36), hit(1, 38, 90, 0)]).drums.sections[0]?.lanes.snare).toBe('');
    expect(read([hit(1, 38, 90, 0)]).drums.sections[0]?.lanes.snare).toBe('01');
  });

  it('does not take a melody for drums', () => {
    // No drum channel: low notes that happen to be toms and hats, then mostly high notes.
    expect(() => read([hit(0, 43, 90, 0), hit(1, 46, 90, 0)])).toThrow('noDrums');
    expect(() => read([hit(0, 36, 90, 0), hit(1, 64, 90, 0), hit(2, 67, 90, 0)])).toThrow(
      'noDrums',
    );
  });

  it('follows running status and skips sysex and controllers', () => {
    const song = read([
      [0, 0xf0, 2, 0x7e, 0xf7],
      [0, 0xb9, 7, 100],
      [0, 0xc9, 0],
      [0, 0x99, 36, 90],
      [STEP, 38, 90],
      [2 * STEP, 36, 0],
    ]);
    expect(song.drums.sections[0]?.lanes.kick).toBe('1');
    expect(song.drums.sections[0]?.lanes.snare).toBe('01');
  });

  it('refuses what is not a usable drum file', () => {
    const reason = (bytes: Uint8Array) => {
      try {
        midiDrums(bytes, name);
        return 'ok';
      } catch (error) {
        return error instanceof MidiError ? error.reason : 'crash';
      }
    };
    expect(reason(new Uint8Array([1, 2, 3]))).toBe('invalid');
    expect(reason(midi([hit(0, 36)]).slice(0, 25))).toBe('invalid');
    expect(reason(midi([hit(0, 36)], 0xe728))).toBe('invalid');
    expect(reason(midi([hit(0, 75)]))).toBe('noDrums');
  });
});
