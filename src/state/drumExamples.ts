import type { DrumSection, Lane } from './drums';

/** A ready-made genre pattern. These are common grooves, not parts of particular songs. */
export interface DrumExample extends DrumSection {
  stepsPerBar: number;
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
  lanes: trimmed({ kick: '', snare: '', hat: '', openHat: '', tom: '', clap: '', ...lanes }),
});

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
];
