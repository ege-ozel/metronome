import { type DrumSection, groupStarts, type Lane } from '../state/drums';
import { edgeAt, edgeGlow, figureAt, hitSteps, type Point, slotAt } from './drumGeometry';

export const RING_STYLES = [
  'triangle',
  'edge',
  'spoke',
  'clock',
  'slices',
  'rows',
  'ringTriangle',
  'ringEdge',
  'gapSlices',
] as const;
export type RingStyle = (typeof RING_STYLES)[number];

export interface RingFrame {
  section: DrumSection;
  /** Drums written anywhere in the song: the outer circle goes through the widest of them. */
  songLanes?: readonly Lane[];
  /** Which of the section's bars is shown. */
  bar: number;
  /** Centre text: the title and the lines under it; all empty leaves the centre free. */
  title: string;
  details: readonly string[];
  stepsPerBar: number;
  beatsPerBar: number;
  /** Accent groups of the bar, in beats. */
  groups: readonly number[];
  /** Position within the bar in steps, fraction included; null when nothing is playing. */
  position: number | null;
  style: RingStyle;
  /** What each drum is called, for the rows' labels. */
  names: Record<Lane, string>;
  /** The drum being pointed at, named where the finger is; the others fade. */
  focus: { lane: Lane; label: string; at: Point } | null;
  reducedMotion: boolean;
  light: boolean;
  ink: string;
  muted: string;
  /** The theme's colour, for the lines that belong to no drum. A six-digit hex. */
  accent: string;
}

/** The two views with a coloured circle on each side of every drum's ring. */
const isRinged = (style: RingStyle): boolean => style === 'ringTriangle' || style === 'ringEdge';
/** Rings in those views; the two hats share the outer one. */
const RINGS = 5;
/** How far out each drum's figure sits, innermost first. */
const RING: Record<Lane, number> = { kick: 0, snare: 1, tom: 2, clap: 3, hat: 4, openHat: 5 };
const DARK: Record<Lane, string> = {
  kick: '#ff7b72',
  snare: '#ffb45f',
  tom: '#6fb4ff',
  clap: '#c79bff',
  hat: '#5fd0a8',
  openHat: '#b4f5dd',
};
const LIGHT: Record<Lane, string> = {
  kick: '#c2362c',
  snare: '#a85a00',
  tom: '#1c63b8',
  clap: '#7a3fc4',
  hat: '#12805c',
  openHat: '#3d6b5c',
};
/** Rows from top to bottom, as in the editor. */
const ROW_ORDER: readonly Lane[] = ['openHat', 'hat', 'clap', 'tom', 'snare', 'kick'];
const DRAW_ORDER: readonly Lane[] = ['hat', 'openHat', 'clap', 'tom', 'snare', 'kick'];

/** A drum's colour on the given background. */
export const laneColor = (lane: Lane, light: boolean): string => (light ? LIGHT : DARK)[lane];

const rgba = (hex: string, alpha: number): string =>
  `rgba(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(',')},${alpha})`;

function trace(ctx: CanvasRenderingContext2D, points: readonly Point[], close: boolean): void {
  ctx.beginPath();
  for (const [i, [x, y]] of points.entries()) ctx[i ? 'lineTo' : 'moveTo'](x, y);
  if (close) ctx.closePath();
}

/** The line where `beat` starts: clear at the start of a group, faint inside one. */
function beatLine(
  ctx: CanvasRenderingContext2D,
  { accent }: RingFrame,
  starts: readonly number[],
  beat: number,
  line: readonly Point[],
): void {
  const strong = starts.includes(beat);
  ctx.lineWidth = strong ? 1.8 : 1;
  ctx.strokeStyle = rgba(accent, strong ? 0.6 : 0.16);
  trace(ctx, line, false);
  ctx.stroke();
}

/** Every second group of the bar as a faint sector, as its squares are tinted in the editor. */
function tintGroups(
  ctx: CanvasRenderingContext2D,
  { groups, beatsPerBar, accent }: RingFrame,
  { cx, cy }: { cx: number; cy: number },
  radius: number,
): void {
  const angle = (beat: number): number => (beat / beatsPerBar) * Math.PI * 2 - Math.PI / 2;
  ctx.fillStyle = rgba(accent, 0.09);
  for (const [i, start] of groupStarts(groups).entries()) {
    if (i % 2 === 0) continue;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, angle(start), angle(start + (groups[i] as number)));
    ctx.closePath();
    ctx.fill();
  }
}

/** Where everything sits on a stage of this size, and each drum's dots in the shown bar. */
function layout(
  { width, height }: { width: number; height: number },
  frame: Pick<RingFrame, 'section' | 'bar' | 'stepsPerBar' | 'style'>,
) {
  const { section, bar, stepsPerBar: steps } = frame;
  const cx = width / 2;
  const cy = height / 2;
  const outer = Math.min(width, height) / 2 - 8;
  const inner = outer * 0.36;
  const band = (outer - inner) / RING.openHat;
  const radius = (lane: Lane): number =>
    isRinged(frame.style)
      ? inner + (Math.min(RING[lane], RINGS - 1) + 0.5) * band
      : inner + RING[lane] * band;
  const at = (lane: Lane, step: number): Point => {
    const angle = (step / steps) * Math.PI * 2 - Math.PI / 2;
    return [cx + radius(lane) * Math.cos(angle), cy + radius(lane) * Math.sin(angle)];
  };
  const lanes = DRAW_ORDER.map((lane) => {
    const hits = hitSteps(section.lanes[lane], bar * steps, steps);
    return { lane, hits, points: hits.map((hit) => at(lane, hit.step)) };
  });
  return { cx, cy, outer, inner, radius, at, lanes };
}

/** Where the straight rows sit: clear of the corner buttons, names to the left. */
function rowsLayout({ width, height }: { width: number; height: number }) {
  const unit = (Math.min(width, height) / 2 - 8) / 160;
  const top = 40;
  const left = 8 + 62 * unit;
  return {
    unit,
    top,
    left,
    right: width - 8,
    rowHeight: (height - 2 * top) / ROW_ORDER.length,
  };
}

/** The six bands of the sliced circle, kick innermost. */
function bands({ outer, inner }: { outer: number; inner: number }) {
  return { start: inner * 0.7, size: (outer - inner * 0.7) / DRAW_ORDER.length };
}

const BAND: Record<Lane, number> = { kick: 0, snare: 1, tom: 2, clap: 3, hat: 4, openHat: 5 };

/** The drum under a point of the stage, or null. */
export function laneAt(
  size: { width: number; height: number },
  frame: Pick<RingFrame, 'section' | 'bar' | 'stepsPerBar' | 'style'>,
  point: Point,
): Lane | null {
  const placed = layout(size, frame);
  const { cx, cy, lanes } = placed;
  const sounding = lanes.filter((l) => l.hits.length > 0);
  if (frame.style === 'rows') {
    const { top, rowHeight } = rowsLayout(size);
    const row = slotAt(point[1], top, rowHeight, ROW_ORDER.length);
    return row === null ? null : (ROW_ORDER[row] as Lane);
  }
  if (frame.style === 'slices' || frame.style === 'gapSlices') {
    const { start, size: width } = bands(placed);
    const band = slotAt(Math.hypot(point[0] - cx, point[1] - cy), start, width, DRAW_ORDER.length);
    return sounding.find((l) => BAND[l.lane] === band)?.lane ?? null;
  }
  // The clock has dots only, so each one is a figure of its own.
  const figures =
    frame.style === 'clock'
      ? sounding.flatMap(({ lane, points }) => points.map((p) => ({ lane, points: [p] })))
      : sounding;
  return figureAt(figures, point, 16, frame.style === 'spoke' ? [cx, cy] : null);
}

function drawName(
  ctx: CanvasRenderingContext2D,
  width: number,
  unit: number,
  color: string,
  { label, at }: { label: string; at: Point },
): void {
  ctx.textAlign = 'center';
  ctx.font = `600 ${Math.round(14 * unit)}px Inter, system-ui, sans-serif`;
  const half = ctx.measureText(label).width / 2 + 4;
  const x = Math.min(width - half, Math.max(half, at[0]));
  const y = Math.max(16 * unit, at[1] - 26 * unit);
  ctx.fillStyle = color;
  ctx.fillText(label, x, y);
  ctx.fillText(label, x, y); // twice, for a denser halo over the lines
}

/** One row per drum and a line running left to right. */
function drawRows(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  frame: RingFrame,
): void {
  const { unit, top, left, right, rowHeight } = rowsLayout(size);
  const colors = frame.light ? LIGHT : DARK;
  const { stepsPerBar: steps, position, focus } = frame;
  const cell = (right - left) / steps;
  const playing = position === null ? null : Math.floor(position);
  const bottom = top + ROW_ORDER.length * rowHeight;
  ctx.clearRect(0, 0, size.width, size.height);

  for (const [row, lane] of ROW_ORDER.entries()) {
    const color = colors[lane];
    const y = top + row * rowHeight;
    const hits = hitSteps(frame.section.lanes[lane], frame.bar * steps, steps);
    ctx.globalAlpha = focus && focus.lane !== lane ? 0.3 : 1;
    ctx.textAlign = 'left';
    ctx.fillStyle = hits.length > 0 ? color : frame.muted;
    ctx.font = `${Math.round(11 * unit)}px Inter, system-ui, sans-serif`;
    ctx.fillText(frame.names[lane], 4, y + rowHeight / 2 + 4 * unit, left - 10);
    for (let step = 0; step < steps; step++) {
      const hit = hits.find((h) => h.step === step);
      const lit = hit !== undefined && step === playing;
      const strength = hit ? (hit.value === 2 ? 1 : hit.value === 3 ? 0.4 : 0.75) : 0.08;
      ctx.shadowColor = color;
      ctx.shadowBlur = lit ? 14 * unit : 0;
      ctx.fillStyle = lit && !frame.light ? '#fff' : rgba(color, strength);
      ctx.fillRect(left + step * cell + 1, y + 3, cell - 2, rowHeight - 6);
    }
    ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;

  // Where each beat starts, and the line being played.
  const starts = groupStarts(frame.groups);
  for (let beat = 1; beat < frame.beatsPerBar; beat++) {
    const x = left + (beat / frame.beatsPerBar) * (right - left);
    beatLine(ctx, frame, starts, beat, [
      [x, top],
      [x, bottom],
    ]);
  }
  if (position !== null) {
    const x = left + (position / steps) * (right - left);
    ctx.lineWidth = 2;
    ctx.strokeStyle = frame.ink;
    trace(
      ctx,
      [
        [x, top - 4],
        [x, bottom + 4],
      ],
      false,
    );
    ctx.stroke();
  }

  // The section's name fits between the two upper buttons.
  ctx.textAlign = 'center';
  ctx.fillStyle = frame.ink;
  ctx.font = `600 ${Math.round(14 * unit)}px Inter, system-ui, sans-serif`;
  ctx.fillText(frame.title, size.width / 2, 18, size.width * 0.45);
  if (focus) drawName(ctx, size.width, unit, colors[focus.lane], focus);
}

/** The text in the middle and the name of the drum pointed at. */
function drawCentre(
  ctx: CanvasRenderingContext2D,
  frame: RingFrame,
  { cx, cy, outer, inner }: { cx: number; cy: number; outer: number; inner: number },
): void {
  const unit = outer / 160;
  const colors = frame.light ? LIGHT : DARK;
  const { focus } = frame;
  // Centre: section name and what is worth knowing about it; a halo keeps it readable.
  ctx.textAlign = 'center';
  ctx.shadowColor = frame.light ? '#fff' : '#000';
  ctx.shadowBlur = 8;
  const maxWidth = inner * 1.8;
  ctx.fillStyle = frame.ink;
  ctx.font = `600 ${Math.round(18 * unit)}px Inter, system-ui, sans-serif`;
  ctx.fillText(frame.title, cx, cy - 4 * unit, maxWidth);
  ctx.fillStyle = frame.muted;
  ctx.font = `${Math.round(12 * unit)}px Inter, system-ui, sans-serif`;
  for (const [i, line] of frame.details.entries()) {
    ctx.fillText(line, cx, cy + (13 + i * 15) * unit, maxWidth);
  }

  if (focus) drawName(ctx, cx * 2, unit, colors[focus.lane], focus);
  ctx.shadowBlur = 0;
}

/** A band per drum between two thin circles, with a slice only where there is a hit, and a faint
 *  wedge over the step being played. */
function drawGapSlices(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  frame: RingFrame,
): void {
  const placed = layout(size, frame);
  const { cx, cy, outer, lanes } = placed;
  const { start, size: width } = bands(placed);
  const unit = outer / 160;
  const colors = frame.light ? LIGHT : DARK;
  const { stepsPerBar: steps, position, focus } = frame;
  const turn = (Math.PI * 2) / steps;
  const playing = position === null ? null : Math.floor(position);
  const angle = (step: number): number => step * turn - Math.PI / 2;
  const sector = (inner: number, out: number, step: number, spread: number): void => {
    ctx.beginPath();
    ctx.arc(cx, cy, out, angle(step - spread), angle(step + spread));
    ctx.arc(cx, cy, inner, angle(step + spread), angle(step - spread), true);
    ctx.closePath();
  };

  ctx.clearRect(0, 0, size.width, size.height);
  tintGroups(ctx, frame, placed, outer);
  if (playing !== null && !frame.reducedMotion) {
    sector(start - 3 * unit, outer + 3 * unit, playing, 0.5);
    ctx.fillStyle = frame.light ? rgba(frame.accent, 0.18) : rgba('#ffffff', 0.09);
    ctx.fill();
  }
  for (const { lane, hits } of lanes) {
    const color = colors[lane];
    const from = start + BAND[lane] * width + 1.5 * unit;
    const to = from + width - 4.5 * unit;
    ctx.globalAlpha = focus && focus.lane !== lane ? 0.2 : 1;
    const hitting = hits.some((h) => h.step === playing);
    ctx.lineWidth = hitting ? 1.5 : 1;
    ctx.strokeStyle = rgba(color, hitting ? 0.9 : 0.2);
    for (const radius of [from - 1.5 * unit, to + 1.5 * unit]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const hit of hits) {
      const lit = hit.step === playing;
      const strength = lit ? 0.92 : hit.value === 2 ? 0.45 : hit.value === 3 ? 0.08 : 0.24;
      sector(from, to, hit.step, 0.34);
      ctx.shadowColor = color;
      ctx.shadowBlur = lit ? 15 * unit : 0;
      ctx.fillStyle = rgba(color, strength);
      ctx.fill();
      ctx.shadowBlur = 0;
      // The open hat is dashed, as in the other views.
      ctx.setLineDash(lane === 'openHat' ? [4 * unit, 3 * unit] : []);
      ctx.lineWidth = hit.value === 2 ? 2 : 1;
      ctx.strokeStyle = rgba(color, hit.value === 3 ? 0.55 : 1);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.globalAlpha = 1;
  drawCentre(ctx, frame, placed);
}

export function drawDrumRings(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  frame: RingFrame,
): void {
  if (frame.style === 'rows') {
    drawRows(ctx, { width, height }, frame);
    return;
  }
  if (frame.style === 'gapSlices') {
    drawGapSlices(ctx, { width, height }, frame);
    return;
  }
  const placed = layout({ width, height }, frame);
  const { cx, cy, outer, inner, radius, at, lanes } = placed;
  const unit = outer / 160;
  const colors = frame.light ? LIGHT : DARK;
  const { stepsPerBar: steps, position, focus } = frame;

  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = 'round';
  const playing = position === null ? null : Math.floor(position);

  // One circle through the outermost figure, and a line where each beat starts; the first is at
  // the top.
  const sounding = lanes.filter((l) => l.hits.length > 0);
  const widest = frame.songLanes ?? sounding.map((l) => l.lane);
  const sliced = frame.style === 'slices';
  const ringed = isRinged(frame.style);
  const rim = widest.length > 0 && !sliced && !ringed ? Math.max(...widest.map(radius)) : outer;
  tintGroups(ctx, frame, placed, rim);
  if (ringed) {
    // The borders of every ring; the ring of a drum hitting right now lights up in its colour.
    for (let k = 0; k <= RINGS; k++) {
      const hitting = lanes.find((l) => {
        const ring = Math.min(RING[l.lane], RINGS - 1);
        return (ring === k || ring === k - 1) && l.hits.some((h) => h.step === playing);
      });
      ctx.beginPath();
      ctx.arc(cx, cy, inner + k * ((outer - inner) / RINGS), 0, Math.PI * 2);
      ctx.lineWidth = hitting ? 2 : 1;
      ctx.strokeStyle = hitting ? rgba(colors[hitting.lane], 0.7) : rgba(frame.accent, 0.16);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  } else {
    // The circle takes the colour of the drum hitting right now; DRAW_ORDER ends with the kick,
    // so of two on one step the lower drum wins.
    const hitting = [...lanes].reverse().find((l) => l.hits.some((h) => h.step === playing));
    ctx.lineWidth = hitting ? 2.5 : 1;
    ctx.strokeStyle = hitting ? rgba(colors[hitting.lane], 0.9) : rgba(frame.accent, 0.35);
    ctx.shadowColor = hitting ? colors[hitting.lane] : 'transparent';
    ctx.shadowBlur = hitting ? 12 * unit : 0;
    ctx.beginPath();
    ctx.arc(cx, cy, rim, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  const starts = groupStarts(frame.groups);
  for (let beat = 0; beat < frame.beatsPerBar; beat++) {
    const angle = (beat / frame.beatsPerBar) * Math.PI * 2 - Math.PI / 2;
    beatLine(ctx, frame, starts, beat, [
      [cx, cy],
      [cx + rim * Math.cos(angle), cy + rim * Math.sin(angle)],
    ]);
  }
  ctx.lineWidth = 1;

  // Sliced circle: a band per drum, a slice per step; a hit fills its slice.
  if (sliced) {
    const { start, size } = bands(placed);
    const turn = (Math.PI * 2) / steps;
    const gap = turn * 0.08;
    for (const { lane, hits } of lanes) {
      const color = colors[lane];
      const from = start + BAND[lane] * size + 1;
      const to = from + size - 2;
      ctx.globalAlpha = focus && focus.lane !== lane ? 0.2 : 1;
      for (let step = 0; step < steps; step++) {
        const hit = hits.find((h) => h.step === step);
        const lit = hit !== undefined && step === playing;
        const strength = hit ? (hit.value === 2 ? 1 : hit.value === 3 ? 0.4 : 0.72) : 0.07;
        const a = step * turn - Math.PI / 2 - turn / 2 + gap / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, to, a, a + turn - gap);
        ctx.arc(cx, cy, from, a + turn - gap, a, true);
        ctx.closePath();
        ctx.shadowColor = color;
        ctx.shadowBlur = lit ? 15 * unit : 0;
        ctx.fillStyle = lit && !frame.light ? '#fff' : rgba(color, strength);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    }
  }

  // The clock has no outlines, so lines from the centre to the outermost drum's dots cut the
  // circle into as many parts as that drum hits.
  if (frame.style === 'clock') {
    // The outermost drum of this bar, which may sit inside the song's rim.
    const outermost = [...sounding].sort((a, b) => radius(b.lane) - radius(a.lane))[0];
    for (const point of outermost?.points ?? []) {
      ctx.strokeStyle = rgba(frame.accent, 0.4);
      trace(ctx, [[cx, cy], point], false);
      ctx.stroke();
    }
  }

  for (const { lane, hits, points } of sliced ? [] : lanes) {
    if (hits.length === 0) continue;
    const color = colors[lane];
    ctx.globalAlpha = focus && focus.lane !== lane ? 0.18 : 1;
    // The open hat is dashed, so it is not taken for the closed one.
    ctx.setLineDash(lane === 'openHat' ? [5 * unit, 4 * unit] : []);
    if (frame.style === 'edge' || frame.style === 'ringEdge') {
      trace(ctx, points, true);
      ctx.lineWidth = 9 * unit;
      ctx.strokeStyle = rgba(color, 0.13);
      ctx.stroke();
    }
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba(color, 0.45);
    if (frame.style === 'clock') {
      // Dots only: the hand does the connecting.
    } else if (frame.style === 'spoke') {
      for (const point of points) {
        trace(ctx, [[cx, cy], point], false);
        ctx.stroke();
      }
    } else {
      trace(ctx, points, true);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const edge =
      position === null || frame.style === 'clock' ? null : edgeAt(hits, position, steps);
    if (edge && frame.style === 'spoke' && !frame.reducedMotion) {
      const glow = edgeGlow(edge.since, edge.from.value);
      ctx.shadowColor = color;
      ctx.shadowBlur = 15 * unit * glow;
      trace(ctx, [[cx, cy], at(lane, edge.from.step)], false);
      ctx.lineWidth = 3 * unit;
      ctx.strokeStyle = rgba(color, glow);
      ctx.stroke();
      ctx.shadowBlur = 0;
    } else if (edge && hits.length > 1 && !frame.reducedMotion) {
      const glow = edgeGlow(edge.since, edge.from.value);
      const from = at(lane, edge.from.step);
      const to = at(lane, edge.to.step);
      ctx.shadowColor = color;
      ctx.shadowBlur = 15 * unit * glow;
      if (frame.style === 'triangle' || frame.style === 'ringTriangle') {
        trace(ctx, [[cx, cy], from, to], true);
        ctx.fillStyle = rgba(color, 0.42 * glow);
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = rgba(color, glow);
        ctx.stroke();
      } else {
        trace(ctx, [from, to], false);
        ctx.lineWidth = 9 * unit;
        ctx.strokeStyle = rgba(color, 0.65 * glow);
        ctx.stroke();
      }
      trace(ctx, [from, to], false);
      ctx.lineWidth = 2.5 * unit;
      ctx.strokeStyle = rgba(color, glow);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    for (const hit of hits) {
      const lit = hit.step === playing;
      const size = (hit.value === 2 ? 5.5 : hit.value === 3 ? 3 : 4) * unit * (lit ? 1.7 : 1);
      const [x, y] = at(lane, hit.step);
      ctx.shadowColor = color;
      ctx.shadowBlur = lit ? 15 * unit : 0;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fillStyle = lit && !frame.light ? '#fff' : color;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  ctx.globalAlpha = 1;

  // The clock's hand: one turn a bar. With reduced motion it moves step by step.
  if (frame.style === 'clock' && position !== null) {
    const shown = frame.reducedMotion ? Math.floor(position) : position;
    const angle = (shown / steps) * Math.PI * 2 - Math.PI / 2;
    ctx.shadowColor = frame.ink;
    ctx.shadowBlur = 8 * unit;
    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = frame.ink;
    trace(
      ctx,
      [
        [cx, cy],
        [cx + rim * Math.cos(angle), cy + rim * Math.sin(angle)],
      ],
      false,
    );
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  drawCentre(ctx, frame, placed);
}
