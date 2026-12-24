import { describe, expect, it } from 'vitest';
import {
  type DrumLoop,
  loadLoops,
  loopSection,
  MAX_LOOPS,
  putLoop,
  saveLoops,
} from '../../src/state/drumLoops';
import { emptySection } from '../../src/state/drums';

const section = (name: string, kick = '1') => {
  const s = emptySection(name);
  s.lanes.kick = kick;
  s.repeat = 4;
  return s;
};

const memory = (value: string | null = null): Storage => {
  let stored = value;
  return {
    getItem: () => stored,
    setItem: (_: string, v: string) => {
      stored = v;
    },
  } as unknown as Storage;
};

describe('putLoop', () => {
  it('adds a copy of the section with its signature', () => {
    const source = section('Verse');
    const [loop] = putLoop([], source, 16, 'a') as DrumLoop[];
    source.lanes.kick = '0';
    expect(loop).toEqual({
      id: 'a',
      name: 'Verse',
      bars: 1,
      stepsPerBar: 16,
      lanes: { kick: '1', snare: '', hat: '', openHat: '', tom: '', clap: '' },
    });
  });

  it('never overwrites: a different rhythm of the same name gets a number', () => {
    const once = putLoop([], section('Verse'), 16, 'a') as DrumLoop[];
    const twice = putLoop(once, section('Verse', '11'), 16, 'b') as DrumLoop[];
    const thrice = putLoop(twice, section('Verse', '111'), 16, 'c') as DrumLoop[];
    expect(thrice.map((l) => l.name)).toEqual(['Verse', 'Verse (2)', 'Verse (3)']);
    expect(thrice[0]?.lanes.kick).toBe('1');
  });

  it('does not add the same rhythm twice', () => {
    const once = putLoop([], section('Verse'), 16, 'a') as DrumLoop[];
    expect(putLoop(once, section('Verse'), 16, 'b')).toEqual(once);
    const twice = putLoop(once, section('Verse', '11'), 16, 'b') as DrumLoop[];
    expect(putLoop(twice, section('Verse', '11'), 16, 'c')).toEqual(twice);
  });

  it('refuses a new loop when the library is full', () => {
    let loops: DrumLoop[] = [];
    for (let i = 0; i < MAX_LOOPS; i++) {
      loops = putLoop(loops, section(`L${i}`), 16, `${i}`) as DrumLoop[];
    }
    expect(putLoop(loops, section('one more'), 16, 'x')).toBeNull();
    expect(putLoop(loops, section('L0'), 16, 'x')).toHaveLength(MAX_LOOPS);
  });
});

describe('loopSection', () => {
  it('is a section played once', () => {
    const [loop] = putLoop([], section('Verse'), 16, 'a') as DrumLoop[];
    expect(loopSection(loop as DrumLoop)).toEqual({ ...section('Verse'), repeat: 1 });
  });
});

describe('storage', () => {
  it('round-trips', () => {
    const storage = memory();
    const loops = putLoop([], section('Verse'), 12, 'a') as DrumLoop[];
    saveLoops(storage, loops);
    expect(loadLoops(storage)).toEqual(loops);
  });

  it('drops bad data', () => {
    expect(loadLoops(memory('not json'))).toEqual([]);
    expect(loadLoops(memory('{"a":1}'))).toEqual([]);
    expect(loadLoops(memory('[null,{"id":1},{"id":"a","stepsPerBar":0}]'))).toEqual([]);
    expect(loadLoops(undefined)).toEqual([]);
  });
});
