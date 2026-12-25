import { describe, expect, it } from 'vitest';
import { drawDrumRings, laneAt, type RingFrame, type RingStyle } from '../../src/viz/drumRings';

const size = { width: 376, height: 376 }; // outer radius 180
const names = { kick: '', snare: '', hat: '', openHat: '', tom: '', clap: '' };

function frame(style: RingStyle, position: number | null = null): RingFrame {
  return {
    section: {
      name: 'A',
      repeat: 1,
      bars: 1,
      lanes: { kick: '1000000010000000', snare: '', hat: '', openHat: '', tom: '', clap: '' },
    },
    bar: 0,
    title: '',
    details: [],
    stepsPerBar: 16,
    beatsPerBar: 4,
    position,
    style,
    names,
    focus: null,
    reducedMotion: false,
    light: false,
    ink: '#fff',
    muted: '#888',
    accent: '#58a6ff',
  };
}

/** Every full circle that gets stroked, with its radius and colour. Dots are filled, not stroked. */
function circles(drawn: RingFrame): { radius: number; colour: string }[] {
  const found: { radius: number; colour: string }[] = [];
  let pending: number | null = null;
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'beginPath') return () => (pending = null);
      if (key === 'arc')
        return (_x: number, _y: number, radius: number, from: number, to: number) => {
          if (to - from >= Math.PI * 2) pending = radius;
        };
      if (key === 'stroke')
        return () => {
          if (pending !== null) found.push({ radius: pending, colour: String(state.strokeStyle) });
        };
      return () => ({ width: 0 });
    },
  }) as unknown as CanvasRenderingContext2D;
  drawDrumRings(ctx, size, drawn);
  return found;
}

describe.each(['ringTriangle', 'ringEdge'] as const)('the %s view', (style) => {
  const inner = 180 * 0.36;
  const band = (180 - inner) / 5;

  it('draws a border on both sides of each drum ring', () => {
    const radii = circles(frame(style)).map((c) => Math.round(c.radius));
    expect(radii).toEqual([0, 1, 2, 3, 4, 5].map((k) => Math.round(inner + k * band)));
  });

  it('lights the ring of the drum being hit in its colour', () => {
    const colours = circles(frame(style, 0.2)).map((c) => c.colour);
    expect(colours.slice(0, 2)).toEqual(['rgba(255,123,114,0.7)', 'rgba(255,123,114,0.7)']);
    expect(colours.slice(2).join()).not.toContain('255,123,114');
  });

  it('puts the drum between its two borders', () => {
    const top = 188 - (inner + band / 2);
    expect(laneAt(size, frame(style), [188, top])).toBe('kick');
  });
});

it.each(['triangle', 'edge', 'spoke'] as const)('keeps a single circle on the %s view', (style) => {
  expect(circles(frame(style))).toHaveLength(1);
});

describe('the segmented slices view', () => {
  /** How many shapes get filled. */
  function fills(drawn: RingFrame): number {
    let count = 0;
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key in target) return target[key];
        if (key === 'fill') return () => count++;
        return () => ({ width: 0 });
      },
    }) as unknown as CanvasRenderingContext2D;
    drawDrumRings(ctx, size, drawn);
    return count;
  }

  it('draws the hits only, leaving the other steps open', () => {
    expect(fills(frame('gapSlices'))).toBe(2);
  });

  it('adds a wedge over the step being played', () => {
    expect(fills(frame('gapSlices', 3.5))).toBe(3);
  });

  it('knows the drum by its band', () => {
    const inner = 180 * 0.36;
    const start = inner * 0.7;
    const middleOfKick = start + (180 - start) / 6 / 2;
    expect(laneAt(size, frame('gapSlices'), [188, 188 - middleOfKick])).toBe('kick');
  });
});

it('slices the clock from the centre to each dot of the outermost drum', () => {
  const drawn = frame('clock');
  drawn.section.lanes.hat = '1000100010001000';
  const colours: string[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'stroke') return () => colours.push(String(state.strokeStyle));
      return () => ({ width: 0 });
    },
  }) as unknown as CanvasRenderingContext2D;
  drawDrumRings(ctx, size, drawn);
  const hat = colours.filter((c) => c === 'rgba(88,166,255,0.4)');
  expect(hat).toHaveLength(4);
  expect(colours.filter((c) => c.startsWith('rgba(255,123,114'))).toHaveLength(0);
});

describe.each(['triangle', 'edge', 'spoke', 'clock', 'slices'] as const)(
  'the circle of the %s view',
  (style) => {
    const rim = (position: number) => {
      const drawn = frame(style, position);
      drawn.section.lanes.hat = '1010101010101010';
      return circles(drawn)[0]?.colour;
    };

    it('takes the colour of the drum being hit, the kick before the hat', () => {
      expect(rim(0.2)).toBe('rgba(255,123,114,0.9)');
      expect(rim(2.2)).toBe('rgba(95,208,168,0.9)');
    });

    it('is quiet between hits', () => {
      // The theme's colour, not a drum's.
      expect(rim(1.5)).toBe('rgba(88,166,255,0.35)');
    });
  },
);
