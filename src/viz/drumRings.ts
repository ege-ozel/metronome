import type { DrumSection, Lane } from '../state/drums';
import { edgeAt, edgeGlow, figureAt, hitSteps, type Point } from './drumGeometry';

export const RING_STYLES = ['triangle', 'edge', 'spoke'] as const;
export type RingStyle = (typeof RING_STYLES)[number];

export interface RingFrame {
  section: DrumSection;
  /** Which of the section's bars is shown. */
  bar: number;
  /** Centre text: the title and the lines under it; all empty leaves the centre free. */
  title: string;
  details: readonly string[];
  stepsPerBar: number;
  beatsPerBar: number;
  /** Position within the bar in steps, fraction included; null when nothing is playing. */
  position: number | null;
  style: RingStyle;
  /** The drum being pointed at, named where the finger is; the others fade. */
  focus: { lane: Lane; label: string; at: Point } | null;
  reducedMotion: boolean;
  light: boolean;
  ink: string;
  muted: string;
}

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
const DRAW_ORDER: readonly Lane[] = ['hat', 'openHat', 'clap', 'tom', 'snare', 'kick'];

const rgba = (hex: string, alpha: number): string =>
  `rgba(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(',')},${alpha})`;

function trace(ctx: CanvasRenderingContext2D, points: readonly Point[], close: boolean): void {
  ctx.beginPath();
  for (const [i, [x, y]] of points.entries()) ctx[i ? 'lineTo' : 'moveTo'](x, y);
  if (close) ctx.closePath();
}

/** Where everything sits on a stage of this size, and each drum's dots in the shown bar. */
function layout(
  { width, height }: { width: number; height: number },
  { section, bar, stepsPerBar: steps }: Pick<RingFrame, 'section' | 'bar' | 'stepsPerBar'>,
) {
  const cx = width / 2;
  const cy = height / 2;
  const outer = Math.min(width, height) / 2 - 8;
  const inner = outer * 0.36;
  const band = (outer - inner) / RING.openHat;
  const radius = (lane: Lane): number => inner + RING[lane] * band;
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

/** The drum under a point of the stage, or null. */
export function laneAt(
  size: { width: number; height: number },
  frame: Pick<RingFrame, 'section' | 'bar' | 'stepsPerBar' | 'style'>,
  point: Point,
): Lane | null {
  const { cx, cy, lanes } = layout(size, frame);
  const sounding = lanes.filter((l) => l.hits.length > 0);
  return figureAt(sounding, point, 16, frame.style === 'spoke' ? [cx, cy] : null);
}

export function drawDrumRings(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  frame: RingFrame,
): void {
  const { cx, cy, outer, inner, radius, at, lanes } = layout({ width, height }, frame);
  const unit = outer / 160;
  const colors = frame.light ? LIGHT : DARK;
  const { stepsPerBar: steps, position, focus } = frame;

  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = 'round';
  const playing = position === null ? null : Math.floor(position);

  // One circle through the outermost figure, and a line where each beat starts; the first is at
  // the top and brighter.
  const sounding = lanes.filter((l) => l.hits.length > 0);
  const rim = sounding.length > 0 ? Math.max(...sounding.map((l) => radius(l.lane))) : outer;
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(colors.hat, 0.35);
  ctx.beginPath();
  ctx.arc(cx, cy, rim, 0, Math.PI * 2);
  ctx.stroke();
  for (let beat = 0; beat < frame.beatsPerBar; beat++) {
    const angle = (beat / frame.beatsPerBar) * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = rgba(colors.hat, beat === 0 ? 0.45 : 0.18);
    trace(
      ctx,
      [
        [cx, cy],
        [cx + rim * Math.cos(angle), cy + rim * Math.sin(angle)],
      ],
      false,
    );
    ctx.stroke();
  }

  for (const { lane, hits, points } of lanes) {
    if (hits.length === 0) continue;
    const color = colors[lane];
    ctx.globalAlpha = focus && focus.lane !== lane ? 0.18 : 1;
    // The open hat is dashed, so it is not taken for the closed one.
    ctx.setLineDash(lane === 'openHat' ? [5 * unit, 4 * unit] : []);
    if (frame.style === 'edge') {
      trace(ctx, points, true);
      ctx.lineWidth = 9 * unit;
      ctx.strokeStyle = rgba(color, 0.13);
      ctx.stroke();
    }
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba(color, 0.45);
    if (frame.style === 'spoke') {
      for (const point of points) {
        trace(ctx, [[cx, cy], point], false);
        ctx.stroke();
      }
    } else {
      trace(ctx, points, true);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const edge = position === null ? null : edgeAt(hits, position, steps);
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
      if (frame.style === 'triangle') {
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

  // The pointed drum's name, just above the finger and kept on the stage.
  if (focus) {
    ctx.font = `600 ${Math.round(14 * unit)}px Inter, system-ui, sans-serif`;
    const half = ctx.measureText(focus.label).width / 2 + 4;
    const x = Math.min(width - half, Math.max(half, focus.at[0]));
    const y = Math.max(16 * unit, focus.at[1] - 26 * unit);
    ctx.fillStyle = colors[focus.lane];
    ctx.fillText(focus.label, x, y);
    ctx.fillText(focus.label, x, y); // twice, for a denser halo over the lines
  }
  ctx.shadowBlur = 0;
}
