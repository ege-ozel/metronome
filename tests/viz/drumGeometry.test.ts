import { describe, expect, it } from 'vitest';
import { edgeAt, edgeGlow, figureAt, hitSteps, slotAt } from '../../src/viz/drumGeometry';

describe('hitSteps', () => {
  it('lists the steps of one bar, relative to its start', () => {
    expect(hitSteps('1020', 0, 4)).toEqual([
      { step: 0, value: 1 },
      { step: 2, value: 2 },
    ]);
    expect(hitSteps('10000300', 4, 4)).toEqual([{ step: 1, value: 3 }]);
  });
});

describe('edgeAt', () => {
  const hits = [
    { step: 4, value: 1 },
    { step: 12, value: 2 },
  ];

  it('runs from the last hit to the next one', () => {
    expect(edgeAt(hits, 6, 16)).toEqual({ from: hits[0], to: hits[1], since: 2 });
  });

  it('wraps around the bar', () => {
    expect(edgeAt(hits, 2, 16)).toEqual({ from: hits[1], to: hits[0], since: 6 });
    expect(edgeAt(hits, 13, 16)).toEqual({ from: hits[1], to: hits[0], since: 1 });
  });

  it('is null without hits', () => {
    expect(edgeAt([], 3, 16)).toBeNull();
  });
});

describe('edgeGlow', () => {
  it('is full on the hit and fades to a floor', () => {
    expect(edgeGlow(0, 1)).toBe(1);
    expect(edgeGlow(2, 1)).toBeCloseTo(0.5);
    expect(edgeGlow(10, 1)).toBe(0.25);
  });

  it('is weaker for a ghost note', () => {
    expect(edgeGlow(0, 3)).toBe(0.5);
  });
});

describe('figureAt', () => {
  const figures = [
    {
      lane: 'kick',
      points: [
        [50, 40],
        [50, 60],
      ] as [number, number][],
    },
    {
      lane: 'hat',
      points: [
        [50, 10],
        [90, 50],
        [50, 90],
      ] as [number, number][],
    },
  ];
  const centre: [number, number] = [50, 50];

  it('takes the drum whose dot or line is nearest', () => {
    expect(figureAt(figures, [52, 38], 14, null)).toBe('kick');
    expect(figureAt(figures, [70, 30], 14, null)).toBe('hat');
  });

  it('follows the lines from the centre instead of the outline when given one', () => {
    expect(figureAt(figures, [70, 30], 14, centre)).toBeNull();
    expect(figureAt(figures, [70, 50], 14, centre)).toBe('hat');
  });

  it('answers nothing away from every figure', () => {
    expect(figureAt(figures, [5, 5], 14, null)).toBeNull();
  });
});

describe('slotAt', () => {
  it('finds which of the equal slots holds a value', () => {
    expect([slotAt(10, 10, 5, 3), slotAt(19, 10, 5, 3), slotAt(24.9, 10, 5, 3)]).toEqual([0, 1, 2]);
  });

  it('answers nothing before the first slot or after the last', () => {
    expect([slotAt(9, 10, 5, 3), slotAt(25, 10, 5, 3)]).toEqual([null, null]);
  });
});
