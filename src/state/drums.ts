import { groupSizes } from './settings';
import { sanitizeTrack, type Track } from './track';

/** Drum lanes, in the order they are stored. */
export const LANES = ['kick', 'snare', 'hat', 'openHat', 'tom', 'clap'] as const;
export type Lane = (typeof LANES)[number];

export const MAX_SECTIONS = 64;
/** The longest a section's own pattern can be. */
export const MAX_BARS = 16;
/** The lengths the editor's button steps through. */
const BAR_LENGTHS = [1, 2, 4, 8, MAX_BARS];
export const MAX_REPEAT = 64;
export const MAX_SECTION_NAME = 24;
/** MAX_BARS bars of 16/2, the longest a lane can be. */
const MAX_STEPS = MAX_BARS * 128;

/** A time signature as far as the drums care: how many beats of which note, and how they group. */
export interface SectionMeter {
  beatsPerBar: number;
  beatUnit: 2 | 4 | 8 | 16;
  /** Accent groups in beats, such as 2+2+2+3; they add up to `beatsPerBar`. */
  groups?: number[];
}
const MAX_METER_BEATS = 16;

/** The section's own signature, or the song's. */
export function meterOf(section: DrumSection, song: SectionMeter): SectionMeter {
  return section.meter ?? { beatsPerBar: song.beatsPerBar, beatUnit: song.beatUnit };
}

/** The accent groups to show, in beats: the meter's own, or the usual ones of its signature. */
export function groupsOf({ beatsPerBar, beatUnit, groups }: SectionMeter): readonly number[] {
  return groups ?? groupSizes(beatsPerBar, beatUnit);
}

/** The beat each group starts on. */
export function groupStarts(groups: readonly number[]): number[] {
  let next = 0;
  return groups.map((size) => {
    const start = next;
    next += size;
    return start;
  });
}

/** The click's accents for a section with its own meter: the bar, then each later group. */
export function meterLevels({ beatsPerBar, groups }: SectionMeter) {
  const starts = groupStarts(groups ?? []);
  return Array.from({ length: beatsPerBar }, (_, i) =>
    i === 0 ? 'accent' : starts.includes(i) ? 'medium' : 'normal',
  ) as ('accent' | 'medium' | 'normal')[];
}

/** Pulses a beat of `meter` needs so that note lengths stay the song's: each beat lasts
 *  60 / bpm / pulses seconds. A compound song counts three pulses to a beat already. */
export function pulsesFor(song: SectionMeter, meter: SectionMeter): number {
  const compound = song.beatUnit === 8 && song.beatsPerBar > 3 && song.beatsPerBar % 3 === 0;
  return ((compound ? 3 : 1) * meter.beatUnit) / song.beatUnit;
}

const sameMeter = (a: SectionMeter, b: SectionMeter): boolean =>
  a.beatsPerBar === b.beatsPerBar && a.beatUnit === b.beatUnit && !a.groups && !b.groups;

/** The shown section with a rhythm's bars, steps and meter; its name and repeats stay. */
export function applyRhythm(
  target: DrumSection,
  item: DrumSection,
  song: SectionMeter,
): DrumSection {
  const next: DrumSection = {
    name: target.name,
    bars: item.bars,
    repeat: target.repeat,
    lanes: { ...item.lanes },
  };
  if (item.meter && !sameMeter(item.meter, song)) next.meter = structuredClone(item.meter);
  return next;
}

export const meterText = ({ beatsPerBar, beatUnit, groups }: SectionMeter): string =>
  `${beatsPerBar}/${beatUnit}${groups ? ` (${groups.join('+')})` : ''}`;

/** A signature typed by hand, such as "11" or "3+2+2+3"; null when it does not fit a bar. */
export function parseMeter(text: string, beatUnit: SectionMeter['beatUnit']): SectionMeter | null {
  if (!/^\s*\d+(\s*\+\s*\d+)*\s*$/.test(text)) return null;
  const parts = text.split('+').map(Number);
  const beatsPerBar = parts.reduce((sum, n) => sum + n, 0);
  if (parts.some((n) => n < 1) || beatsPerBar > MAX_METER_BEATS) return null;
  return { beatsPerBar, beatUnit, ...(parts.length > 1 && { groups: parts }) };
}

export function sanitizeMeter(raw: unknown): SectionMeter | undefined {
  const { beatsPerBar, beatUnit, groups } = (raw ?? {}) as Record<string, unknown>;
  const count = (v: unknown): v is number =>
    Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_METER_BEATS;
  if (!count(beatsPerBar)) return undefined;
  if (beatUnit !== 2 && beatUnit !== 4 && beatUnit !== 8 && beatUnit !== 16) return undefined;
  const meter: SectionMeter = { beatsPerBar, beatUnit };
  if (
    Array.isArray(groups) &&
    groups.every(count) &&
    groups.reduce((sum, n) => sum + n, 0) === beatsPerBar
  ) {
    meter.groups = [...groups];
  }
  return meter;
}

/** One character per sixteenth: 0 off, 1 normal, 2 accent, 3 ghost. Trailing zeros are left out,
 *  which keeps shared links short; reading past the end gives "off". */
export interface DrumSection {
  name: string;
  /** 1 to MAX_BARS; an imported song can end on an odd length. */
  bars: number;
  repeat: number;
  lanes: Record<Lane, string>;
  /** Left out, the section is in the song's signature. */
  meter?: SectionMeter;
}

export interface Drums {
  sections: DrumSection[];
  /** Sound ids picked for this song; a lane left out plays its 808 sample. */
  sounds?: Partial<Record<Lane, string>>;
  /** Names the player gave drums in this song; a lane left out keeps its usual name. */
  names?: Partial<Record<Lane, string>>;
  /** Our own recording played along; see `track.ts`. */
  track?: Track;
  /** Set when the pattern was detected from audio: its fingerprint then. */
  detected?: string;
}

export const DEFAULT_DRUM_SOUNDS: Record<Lane, string> = {
  kick: 'builtin:synth_tr808-kick',
  snare: 'builtin:synth_tr808-snare',
  hat: 'builtin:synth_tr808-hat-closed',
  openHat: 'builtin:synth_tr808-hat-open',
  tom: 'builtin:synth_tr808-tom-mid',
  clap: 'builtin:synth_tr808-clap',
};
const MAX_SOUND_ID = 80;

export type KitId = '808' | '909' | 'acoustic' | 'acoustic2';

/** Ready-made sets of sounds. A kit is only a way to pick six at once: what a song stores is
 *  still each drum's sound. */
export const DRUM_KITS: Record<KitId, Record<Lane, string>> = {
  '808': DEFAULT_DRUM_SOUNDS,
  '909': {
    kick: 'builtin:synth_tr909-kick',
    snare: 'builtin:synth_tr909-snare',
    hat: 'builtin:synth_tr909-hat-closed',
    openHat: 'builtin:synth_tr909-hat-open',
    tom: 'builtin:synth_tr909-tom-mid',
    clap: 'builtin:synth_tr909-clap',
  },
  acoustic: {
    kick: 'builtin:vcsl_BDrumNew_hit_v5_rr1_Sum',
    snare: 'builtin:vcsl_Snare2_HitSN_v5_rr1_Mid',
    hat: 'builtin:vcsl_HiHat_Close_rr1_Mid',
    openHat: 'builtin:vcsl_HiHat_HitO_rr1_Mid',
    tom: 'builtin:vcsl_TomH_HitS_v3_rr1_Mid',
    clap: 'builtin:vcsl_Clap_rr1',
  },
  // Virtuosity Drums (CC0). It has no clap, so this kit shares the VCSL one.
  acoustic2: {
    kick: 'builtin:virt_kick',
    snare: 'builtin:virt_snare',
    hat: 'builtin:virt_hat_closed',
    openHat: 'builtin:virt_hat_open',
    tom: 'builtin:virt_tom',
    clap: 'builtin:vcsl_Clap_rr1',
  },
};
export const MAX_LANE_NAME = 14;

export function laneSound(drums: Drums, lane: Lane): string {
  return drums.sounds?.[lane] ?? DEFAULT_DRUM_SOUNDS[lane];
}

export function setLaneSound(drums: Drums, lane: Lane, id: string): void {
  const sounds = { ...drums.sounds, [lane]: id };
  if (id === DEFAULT_DRUM_SOUNDS[lane]) delete sounds[lane];
  if (Object.keys(sounds).length > 0) drums.sounds = sounds;
  else delete drums.sounds;
}

/** The kit every drum's sound comes from, or null once one is changed by hand. */
export function kitOf(drums: Drums): KitId | null {
  const found = Object.entries(DRUM_KITS).find(([, kit]) =>
    LANES.every((lane) => laneSound(drums, lane) === kit[lane]),
  );
  return (found?.[0] as KitId | undefined) ?? null;
}

export function setKit(drums: Drums, id: KitId): void {
  for (const lane of LANES) setLaneSound(drums, lane, DRUM_KITS[id][lane]);
}

export function setLaneName(drums: Drums, lane: Lane, name: string): void {
  const names = { ...drums.names, [lane]: name.trim().slice(0, MAX_LANE_NAME) };
  if (!names[lane]) delete names[lane];
  if (Object.keys(names).length > 0) drums.names = names;
  else delete drums.names;
}

export function stepsPerBar(beatsPerBar: number, beatUnit: number): number {
  return (beatsPerBar * 16) / beatUnit;
}

/** A bar as the grid shows it: how many squares a beat has, and the squares of each group. */
export function barLayout(meter: SectionMeter): {
  steps: number;
  perBeat: number;
  groups: { first: number; steps: number }[];
} {
  const steps = stepsPerBar(meter.beatsPerBar, meter.beatUnit);
  const perBeat = steps / meter.beatsPerBar;
  const sizes = groupsOf(meter);
  const groups = groupStarts(sizes).map((beat, i) => ({
    first: beat * perBeat,
    steps: (sizes[i] as number) * perBeat,
  }));
  return { steps, perBeat, groups };
}

export function emptySection(name: string): DrumSection {
  return {
    name,
    bars: 1,
    repeat: 1,
    lanes: { kick: '', snare: '', hat: '', openHat: '', tom: '', clap: '' },
  };
}

export function stepValue(lane: string, step: number): number {
  return Number(lane[step] ?? 0);
}

const trimZeros = (lane: string): string => lane.replace(/0+$/, '');

/** The lane with `value` at `step`. */
export function paintStep(lane: string, step: number, value: number): string {
  const cells = lane.padEnd(step + 1, '0').split('');
  cells[step] = String(value);
  return trimZeros(cells.join(''));
}

/** What a stroke of `brush` starting on `step` writes: starting on the brush's own value erases. */
export function strokeValue(lane: string, step: number, brush: number): number {
  return stepValue(lane, step) === brush ? 0 : brush;
}

/** Moves a section to another place in the list; does nothing outside it. */
export function moveSection(sections: DrumSection[], from: number, to: number): void {
  if (to < 0 || to >= sections.length) return;
  const [moved] = sections.splice(from, 1);
  if (moved) sections.splice(to, 0, moved);
}

/** False while nothing has been written: there is nothing to play yet. */
export function hasHits(drums: Drums): boolean {
  return drums.sections.some((s) => LANES.some((lane) => /[1-3]/.test(s.lanes[lane])));
}

/** Which section, which of its repeats and which of its bars bar `bar` of the song is. Null before
 *  the start and, when not repeating, after the end. */
export function barPosition(
  drums: Drums,
  bar: number,
  { repeat, loop }: { repeat: boolean; loop?: number | undefined },
): { section: number; pass: number; bar: number } | null {
  if (bar < 0) return null;
  const looped = loop === undefined ? undefined : drums.sections[loop];
  if (loop !== undefined && looped) {
    return {
      section: loop,
      pass: Math.floor(bar / looped.bars) % looped.repeat,
      bar: bar % looped.bars,
    };
  }
  const total = drums.sections.reduce((sum, s) => sum + s.bars * s.repeat, 0);
  if (total === 0 || (bar >= total && !repeat)) return null;
  let left = bar % total;
  for (const [section, s] of drums.sections.entries()) {
    const length = s.bars * s.repeat;
    if (left < length) return { section, pass: Math.floor(left / s.bars), bar: left % s.bars };
    left -= length;
  }
  return null;
}

/** Drums from storage or a link, with every value checked; undefined when there are none. */
export function sanitizeDrums(raw: unknown): Drums | undefined {
  const list = (raw as { sections?: unknown } | null | undefined)?.sections;
  if (!Array.isArray(list)) return undefined;
  const sections = list
    .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
    .slice(0, MAX_SECTIONS)
    .map((s) => {
      const section = emptySection(
        typeof s.name === 'string' ? s.name.slice(0, MAX_SECTION_NAME) : '',
      );
      const bars = Number(s.bars);
      section.bars = Number.isInteger(bars) && bars >= 1 && bars <= MAX_BARS ? bars : 1;
      const repeat = Math.round(Number(s.repeat));
      section.repeat = Number.isFinite(repeat) ? Math.min(MAX_REPEAT, Math.max(1, repeat)) : 1;
      const lanes = (s.lanes ?? {}) as Record<string, unknown>;
      for (const lane of LANES) {
        const value = lanes[lane];
        if (typeof value === 'string' && value.length <= MAX_STEPS && /^[0-3]*$/.test(value)) {
          section.lanes[lane] = trimZeros(value);
        }
      }
      const meter = sanitizeMeter(s.meter);
      if (meter) section.meter = meter;
      return section;
    });
  if (!sections.length) return undefined;
  const drums: Drums = { sections };
  const { track, detected } = raw as { track?: unknown; detected?: unknown };
  const own = sanitizeTrack(track);
  if (own) drums.track = own;
  if (typeof detected === 'string' && detected.length <= 16) drums.detected = detected;
  const sounds = ((raw as { sounds?: unknown }).sounds ?? {}) as Record<string, unknown>;
  for (const lane of LANES) {
    const id = sounds[lane];
    if (typeof id === 'string' && id && id.length <= MAX_SOUND_ID) setLaneSound(drums, lane, id);
  }
  const names = ((raw as { names?: unknown }).names ?? {}) as Record<string, unknown>;
  for (const lane of LANES) {
    const name = names[lane];
    if (typeof name === 'string') setLaneName(drums, lane, name);
  }
  return drums;
}

/** Beats of one section repeated in the editor, counted from the section's start. */
export interface BeatRange {
  from: number;
  to: number;
}

/** A tap picks one beat, a second tap widens to it, a tap inside the pick clears it. */
export function tapBeat(range: BeatRange | null, beat: number): BeatRange | null {
  if (range && beat >= range.from && beat <= range.to) return null;
  if (!range || range.from !== range.to) return { from: beat, to: beat };
  return { from: Math.min(range.from, beat), to: Math.max(range.from, beat) };
}

/** The section's beat heard as the `count`th beat of the loop. */
export function loopBeat({ from, to }: BeatRange, count: number): number {
  return from + (count % (to - from + 1));
}

/** The bar of the song to continue from when a loop of `section` has reached its bar `bar`. */
export function songBarOf(drums: Drums, section: number, bar: number): number {
  const before = drums.sections.slice(0, section).reduce((sum, s) => sum + s.bars * s.repeat, 0);
  const own = drums.sections[section];
  return own ? before + (bar % (own.bars * own.repeat)) : before;
}

/** The length after `bars` on the editor's button. */
export function nextBars(bars: number): number {
  return BAR_LENGTHS.find((n) => n > bars) ?? 1;
}

/** The drums written anywhere in the song. */
export function usedLanes({ sections }: Drums): Lane[] {
  return LANES.filter((lane) => sections.some((s) => /[1-3]/.test(s.lanes[lane])));
}
