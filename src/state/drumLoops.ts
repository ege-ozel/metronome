import { type DrumSection, LANES, MAX_SECTION_NAME, sanitizeDrums } from './drums';

/** A rhythm saved on this device, to be used in any song. */
export interface DrumLoop {
  id: string;
  name: string;
  bars: number;
  /** Sixteenths per bar of the signature it was written in. */
  stepsPerBar: number;
  lanes: DrumSection['lanes'];
  meter?: DrumSection['meter'];
}

export const MAX_LOOPS = 100;
const LOOPS_KEY = 'metronome.drumLoops.v1';

/** The library with the section in it; null when full. Nothing is overwritten: another rhythm
 *  under a taken name gets a number, and a rhythm already saved under it is left as it is. */
export function putLoop(
  loops: readonly DrumLoop[],
  { name, bars, lanes, meter }: DrumSection,
  stepsPerBar: number,
  id: string,
): DrumLoop[] | null {
  const content = (l: Pick<DrumLoop, 'bars' | 'stepsPerBar' | 'lanes'>): string =>
    JSON.stringify([l.bars, l.stepsPerBar, LANES.map((lane) => l.lanes[lane])]);
  const wanted = content({ bars, stepsPerBar, lanes });
  let free = name;
  for (let n = 2; ; n++) {
    const taken = loops.find((loop) => loop.name === free);
    if (!taken) break;
    if (content(taken) === wanted) return [...loops];
    const suffix = ` (${n})`;
    free = `${name.slice(0, MAX_SECTION_NAME - suffix.length)}${suffix}`;
  }
  if (loops.length >= MAX_LOOPS) return null;
  return [
    ...loops,
    { id, name: free, bars, stepsPerBar, lanes: { ...lanes }, ...(meter && { meter }) },
  ];
}

export function loopSection({ name, bars, lanes, meter }: DrumLoop): DrumSection {
  return { name, bars, repeat: 1, lanes: { ...lanes }, ...(meter && { meter }) };
}

export function loadLoops(storage: Storage | undefined): DrumLoop[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(LOOPS_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_LOOPS).flatMap((item: Partial<DrumLoop> | null) => {
      const section = sanitizeDrums({ sections: [item] })?.sections[0];
      const steps = item?.stepsPerBar;
      if (!section || typeof item?.id !== 'string' || !Number.isInteger(steps) || !steps) return [];
      const { name, bars, lanes, meter } = section;
      return [{ id: item.id, name, bars, stepsPerBar: steps, lanes, ...(meter && { meter }) }];
    });
  } catch {
    return [];
  }
}

export function saveLoops(storage: Storage | undefined, loops: readonly DrumLoop[]): void {
  try {
    storage?.setItem(LOOPS_KEY, JSON.stringify(loops));
  } catch {
    // Full or blocked storage: the loops last until the page is closed.
  }
}
