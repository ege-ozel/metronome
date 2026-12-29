import { clampBpm } from '../engine/timing';
import {
  type DrumSection,
  type Drums,
  emptySection,
  LANES,
  type Lane,
  MAX_REPEAT,
  MAX_SECTIONS,
  stepsPerBar,
} from './drums';
import { BEAT_UNITS, type BeatUnit, isCompoundMeter, MAX_BEATS } from './settings';

/** A drum part read from a Standard MIDI File. */
export interface MidiDrums {
  bpm: number;
  beatsPerBar: number;
  beatUnit: BeatUnit;
  drums: Drums;
  /** Notes with no drum of ours, which were left out. */
  skippedNotes: number;
  /** Bars past the last section there is room for. */
  droppedBars: number;
}

export class MidiError extends Error {
  constructor(readonly reason: 'invalid' | 'noDrums') {
    super(reason);
  }
}

/** General MIDI percussion. Ride cymbals play as hi-hat and crashes as open hat. */
const LANE_NOTES: Record<Lane, readonly number[]> = {
  kick: [35, 36],
  snare: [37, 38, 40],
  hat: [42, 44, 51, 53, 59],
  openHat: [46, 49, 52, 55, 57],
  tom: [41, 43, 45, 47, 48, 50],
  clap: [39],
};
const DRUM_CHANNEL = 9;
const ACCENT_VELOCITY = 105;
const GHOST_BELOW = 50;
/** Stronger first: of two hits on one step the earlier in this list stays. */
const STRENGTH = [2, 1, 3];

interface Note {
  tick: number;
  channel: number;
  note: number;
  velocity: number;
}

interface Parsed {
  ticksPerQuarter: number;
  quarterBpm: number;
  signature: { beats: number; unit: number };
  notes: Note[];
}

function parse(bytes: Uint8Array): Parsed {
  let at = 0;
  const fail = (): never => {
    throw new MidiError('invalid');
  };
  const byte = (): number => bytes[at++] ?? fail();
  const number = (length: number): number => {
    let value = 0;
    for (let i = 0; i < length; i++) value = value * 256 + byte();
    return value;
  };
  const variable = (): number => {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = byte();
      value = value * 128 + (b & 0x7f);
      if (b < 0x80) return value;
    }
    return fail();
  };
  const tag = (): string => String.fromCharCode(byte(), byte(), byte(), byte());

  if (tag() !== 'MThd') fail();
  const headerEnd = number(4) + at;
  number(2); // format
  number(2); // track count: the chunks say it themselves
  const ticksPerQuarter = number(2);
  // The high bit means time in SMPTE frames, which has no bars.
  if (ticksPerQuarter === 0 || ticksPerQuarter >= 0x8000) fail();
  at = headerEnd;

  const notes: Note[] = [];
  let tempo: { tick: number; bpm: number } | undefined;
  let signature: { tick: number; beats: number; unit: number } | undefined;

  while (at + 8 <= bytes.length) {
    const kind = tag();
    const end = number(4) + at;
    if (end > bytes.length) fail();
    if (kind !== 'MTrk') {
      at = end;
      continue;
    }
    let tick = 0;
    let status = 0;
    while (at < end) {
      tick += variable();
      let first = byte();
      if (first === 0xff) {
        const type = byte();
        const length = variable();
        const next = at + length;
        if (type === 0x51 && length === 3) {
          const micros = number(3);
          if (micros > 0 && (!tempo || tick < tempo.tick)) {
            tempo = { tick, bpm: 60_000_000 / micros };
          }
        } else if (type === 0x58 && length >= 2) {
          const beats = byte();
          const unit = 2 ** byte();
          if (!signature || tick < signature.tick) signature = { tick, beats, unit };
        }
        at = next;
        continue;
      }
      if (first === 0xf0 || first === 0xf7) {
        const length = variable();
        at += length;
        continue;
      }
      // A data byte here repeats the status before it.
      if (first >= 0x80) {
        status = first;
        first = byte();
      }
      const type = status & 0xf0;
      if (status < 0x80 || type === 0xf0) fail();
      const second = type === 0xc0 || type === 0xd0 ? 0 : byte();
      if (type === 0x90 && second > 0) {
        notes.push({ tick, channel: status & 0x0f, note: first, velocity: second });
      }
    }
    at = end;
  }

  return {
    ticksPerQuarter,
    quarterBpm: tempo?.bpm ?? 120,
    signature: signature ?? { beats: 4, unit: 4 },
    notes,
  };
}

/** A drum hit on the grid: the sixteenth counted from the start, and 1 normal, 2 accent, 3 ghost. */
export interface GridHit {
  step: number;
  lane: Lane;
  value: number;
}

/** Sections of `barsEach` bars from the first hit to the last (the last one may be shorter),
 *  equal neighbours joined. */
export function sectionsFromHits(
  hits: readonly GridHit[],
  perBar: number,
  sectionName: (n: number) => string,
  barsEach = 1,
  /** Start at the file's first bar, not at the first hit, so a full song stays on its track. */
  keepLead = false,
): { sections: DrumSection[]; droppedBars: number } {
  const bars = new Map<number, Record<Lane, number[]>>();
  let firstBar = Number.POSITIVE_INFINITY;
  let lastBar = 0;
  for (const { step, lane, value } of hits) {
    const bar = Math.floor(step / perBar);
    firstBar = Math.min(firstBar, bar);
    lastBar = Math.max(lastBar, bar);
    let lanes = bars.get(bar);
    if (!lanes) {
      lanes = Object.fromEntries(
        LANES.map((l) => [l, new Array<number>(perBar).fill(0)]),
      ) as Record<Lane, number[]>;
      bars.set(bar, lanes);
    }
    const cell = step % perBar;
    const held = lanes[lane][cell] ?? 0;
    if (!held || STRENGTH.indexOf(value) < STRENGTH.indexOf(held)) lanes[lane][cell] = value;
  }

  const sections: DrumSection[] = [];
  let previous = '';
  let droppedBars = 0;
  for (let bar = keepLead ? 0 : firstBar; bar <= lastBar; bar += barsEach) {
    const section = emptySection(sectionName(sections.length + 1));
    section.bars = Math.min(barsEach, lastBar - bar + 1);
    for (const lane of LANES) {
      section.lanes[lane] = Array.from({ length: section.bars }, (_, i) =>
        (bars.get(bar + i)?.[lane] ?? new Array<number>(perBar).fill(0)).join(''),
      )
        .join('')
        .replace(/0+$/, '');
    }
    const content = JSON.stringify([section.bars, section.lanes]);
    const last = sections.at(-1);
    if (last && content === previous && last.repeat < MAX_REPEAT) {
      last.repeat++;
    } else if (sections.length < MAX_SECTIONS) {
      sections.push(section);
      previous = content;
    } else {
      droppedBars = lastBar - bar + 1;
      break;
    }
  }
  return { sections, droppedBars };
}

/** The file's drum part on our grid, cut into sections of `barsEach` bars. */
export function midiDrums(
  bytes: Uint8Array,
  sectionName: (n: number) => string,
  barsEach = 1,
  keepLead = false,
): MidiDrums {
  const { ticksPerQuarter, quarterBpm, signature, notes } = parse(bytes);
  const onDrums = notes.filter((n) => n.channel === DRUM_CHANNEL);
  // Without the drum channel the file may as well be a melody: take it only if nearly all of it
  // is drum notes, with a kick or a snare among them.
  const drumNote = (lanes: readonly Lane[]) => (n: Note) =>
    lanes.some((l) => LANE_NOTES[l].includes(n.note));
  const looksLikeDrums =
    notes.filter(drumNote(LANES)).length >= notes.length * 0.8 &&
    notes.some(drumNote(['kick', 'snare']));
  const used = onDrums.length ? onDrums : looksLikeDrums ? notes : [];

  const unit = BEAT_UNITS.find((u) => u === signature.unit);
  const fits = unit !== undefined && signature.beats >= 1 && signature.beats <= MAX_BEATS;
  const beatUnit: BeatUnit = fits ? unit : 4;
  const beatsPerBar = fits ? signature.beats : 4;
  const perBar = stepsPerBar(beatsPerBar, beatUnit);

  const hits: GridHit[] = [];
  let skippedNotes = 0;
  for (const { tick, note, velocity } of used) {
    const lane = LANES.find((l) => LANE_NOTES[l].includes(note));
    if (!lane) {
      skippedNotes++;
      continue;
    }
    const value = velocity >= ACCENT_VELOCITY ? 2 : velocity < GHOST_BELOW ? 3 : 1;
    hits.push({ step: Math.round(tick / (ticksPerQuarter / 4)), lane, value });
  }
  if (!hits.length) throw new MidiError('noDrums');
  const { sections, droppedBars } = sectionsFromHits(hits, perBar, sectionName, barsEach, keepLead);

  return {
    // MIDI counts tempo in quarters. The app counts it in beats of the signature, and in dotted
    // quarters (three eighths) in a compound meter.
    bpm: clampBpm((quarterBpm * beatUnit) / 4 / (isCompoundMeter(beatsPerBar, beatUnit) ? 3 : 1)),
    beatsPerBar,
    beatUnit,
    drums: { sections },
    skippedNotes,
    droppedBars,
  };
}
