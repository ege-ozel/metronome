import { describe, expect, it } from 'vitest';
import { emptySection, moveSection, paintStep, strokeValue } from '../../src/state/drums';

describe('reordering sections', () => {
  const names = (from: number, to: number) => {
    const list = ['a', 'b', 'c'].map(emptySection);
    moveSection(list, from, to);
    return list.map((s) => s.name).join('');
  };

  it('moves one section and keeps the others in order', () => {
    expect(names(0, 2)).toBe('bca');
    expect(names(2, 0)).toBe('cab');
    expect(names(1, 1)).toBe('abc');
  });

  it('stays inside the list', () => {
    expect(names(0, -1)).toBe('abc');
    expect(names(2, 9)).toBe('abc');
    expect(names(5, 0)).toBe('abc');
  });
});

describe('painting steps', () => {
  it('writes a value anywhere in a lane and trims the end', () => {
    expect(paintStep('', 3, 2)).toBe('0002');
    expect(paintStep('2001', 3, 0)).toBe('2');
    expect(paintStep('21', 0, 3)).toBe('31');
  });

  it('a stroke that starts on its own value erases', () => {
    expect(strokeValue('2', 0, 2)).toBe(0);
    expect(strokeValue('1', 0, 2)).toBe(2);
    expect(strokeValue('', 4, 1)).toBe(1);
    expect(strokeValue('1', 0, 0)).toBe(0);
  });
});
