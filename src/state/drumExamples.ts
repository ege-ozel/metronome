import type { DrumSection, Lane, SectionMeter } from './drums';

/** A ready-made genre pattern. These are common grooves, not parts of particular songs. */
export type RhythmGroup = 'basic' | 'aksak' | 'odd' | 'metal' | 'jazz' | 'funkLatin';

export interface DrumExample extends DrumSection {
  stepsPerBar: number;
  meter: SectionMeter;
  group: RhythmGroup;
}

/** Lanes are stored without their trailing zeros. */
const trimmed = (lanes: Record<Lane, string>): Record<Lane, string> =>
  Object.fromEntries(
    Object.entries(lanes).map(([lane, steps]) => [lane, steps.replace(/0+$/, '')]),
  ) as Record<Lane, string>;

const example = (
  name: string,
  lanes: Partial<Record<Lane, string>>,
  { bars = 1, stepsPerBar = 16 }: { bars?: 1 | 2; stepsPerBar?: number } = {},
): DrumExample => ({
  name,
  bars,
  repeat: 1,
  stepsPerBar,
  meter: stepsPerBar === 12 ? { beatsPerBar: 6, beatUnit: 8 } : { beatsPerBar: 4, beatUnit: 4 },
  group: 'basic',
  lanes: trimmed({ kick: '', snare: '', hat: '', openHat: '', tom: '', clap: '', ...lanes }),
});

/** A rhythm written one character per sixteenth: . off, x normal, X accent, o ghost. */
const written = (
  group: RhythmGroup,
  name: string,
  meter: SectionMeter,
  lanes: Partial<Record<Lane, string>>,
): DrumExample => ({
  ...example(
    name,
    Object.fromEntries(
      Object.entries(lanes).map(([lane, steps]) => [
        lane,
        [...steps].map((c) => '.xXo'.indexOf(c)).join(''),
      ]),
    ),
    { stepsPerBar: (meter.beatsPerBar * 16) / meter.beatUnit },
  ),
  meter,
  group,
});

const eighths = (beatsPerBar: number, ...groups: number[]): SectionMeter => ({
  beatsPerBar,
  beatUnit: 8,
  ...(groups.length > 0 && { groups }),
});
const quarters = (beatsPerBar: number): SectionMeter => ({ beatsPerBar, beatUnit: 4 });

// One character per sixteenth, as in a section: 1 normal, 2 accent, 3 ghost.
export const DRUM_EXAMPLES: readonly DrumExample[] = [
  example('Rock', { kick: '200000001010', snare: '0000200000002', hat: '201020102010201' }),
  example('Disco', {
    kick: '2000200020002',
    snare: '0000100000001',
    hat: '201020102010201',
    openHat: '001000100010001',
  }),
  example('House', { kick: '2000200020002', clap: '0000200000002', openHat: '001000100010001' }),
  example('Funk', {
    kick: '2010000000110',
    snare: '0000200303032003',
    hat: '2131213121312131',
  }),
  example('Boom bap', {
    kick: '2000000100110',
    snare: '0000200000002',
    hat: '201020102010201',
  }),
  example('Trap', {
    kick: '20000000001',
    clap: '000000002',
    hat: '1110111011101111',
  }),
  example('Reggae one drop', {
    kick: '000000002',
    snare: '000000002',
    hat: '001000100010001',
  }),
  example(
    'Bossa nova',
    {
      kick: '10011001100110011001100110011001',
      snare: '200100100010100000100100001',
      hat: '1010101010101010101010101010101',
    },
    { bars: 2 },
  ),
  example('6/8', { kick: '2', snare: '0000002', hat: '20101020101' }, { stepsPerBar: 12 }),

  written('aksak', '5/8 (3+2)', eighths(5, 3, 2), {
    kick: 'X.........',
    snare: '......X...',
    hat: 'X.x.x.X.x.',
  }),
  written('aksak', '5/8 (2+3)', eighths(5, 2, 3), {
    kick: 'X.........',
    snare: '....X.....',
    hat: 'X.x.X.x.x.',
  }),
  written('aksak', '7/8 (2+2+3)', eighths(7, 2, 2, 3), {
    kick: 'X.......X.....',
    snare: '....X.......X.',
    hat: 'X.x.X.x.X.x.x.',
  }),
  written('aksak', '7/8 (3+2+2)', eighths(7, 3, 2, 2), {
    kick: 'X.........X...',
    snare: '......X.....o.',
    hat: 'X.x.x.X.x.X.x.',
  }),
  written('aksak', '9/8 Aksak', eighths(9, 2, 2, 2, 3), {
    kick: 'X.......X.........',
    snare: '....X.......X...o.',
    hat: 'X.x.X.x.X.x.X.x.x.',
  }),
  written('aksak', '10/8 Curcuna', eighths(10, 3, 2, 2, 3), {
    kick: 'X.........X.........',
    snare: '......X.......X...o.',
    hat: 'X.x.x.X.x.X.x.X.x.x.',
  }),
  written('odd', '5/4', quarters(5), {
    kick: 'X.........x.X.......',
    snare: '....X...........X...',
    hat: 'X.x.X.x.X.x.X.x.X.x.',
  }),
  written('odd', '7/4', quarters(7), {
    kick: 'X.......X.......X.x.........',
    snare: '....X.......X.......X...X...',
    hat: 'X.x.X.x.X.x.X.x.X.x.X.x.X.x.',
  }),
  written('metal', 'Double kick', quarters(4), {
    kick: 'XxxxXxxxXxxxXxxx',
    snare: '....X.......X...',
    hat: 'X...X...X...X...',
  }),
  written('metal', 'Blast beat', quarters(4), {
    kick: 'X.x.X.x.X.x.X.x.',
    snare: '.x.x.x.x.x.x.x.x',
    hat: 'X.x.X.x.X.x.X.x.',
  }),
  written('metal', 'Half-time', quarters(4), {
    kick: 'X......x..x.....',
    snare: '........X.......',
    hat: 'X.x.X.x.X.x.X.x.',
  }),
  written('jazz', 'Jazz swing', eighths(12), {
    kick: 'o.....o.....o.....o.....',
    snare: '..............o.......o.',
    hat: 'x.....X...x.x.....X...x.',
  }),
  written('jazz', 'Shuffle', eighths(12), {
    kick: 'X...........X.......x...',
    snare: '......X...........X.....',
    hat: 'X...x.X...x.X...x.X...x.',
  }),
  written('jazz', 'Jazz waltz', eighths(9), {
    kick: 'o.................',
    snare: '..........o.....o.',
    hat: 'x.....X...x.x.....',
  }),
  written('funkLatin', 'Funk 2', quarters(4), {
    kick: 'X.x....x..x.....',
    snare: '....X..o.o..X..o',
    hat: 'XxxxXxxxXxxxXxxx',
  }),
  written('funkLatin', 'Samba', quarters(4), {
    kick: 'x..xX..xx..xX..x',
    snare: 'X..X..X...X..X..',
    hat: 'XxxXXxxXXxxXXxxX',
  }),
  written('funkLatin', 'Afrobeat', quarters(4), {
    kick: 'X.....x...x.....',
    snare: '....x..o.o..x..o',
    hat: 'x.x.x.x.x.x.x...',
    openHat: '..............x.',
  }),
];
