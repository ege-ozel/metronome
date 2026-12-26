# Section Meters Implementation Plan (step 1 of 3)

**Goal:** each drum section can have its own time signature; picking a rhythm changes the shown section.

**Spec:** `docs/superpowers/specs/2026-12-26-section-meters-and-editor-design.md`

**Global constraints:** songs and links without `meter` behave exactly as before; note lengths stay
constant across meters; no new dependencies; no push or merge without approval.

## Task 1: data (`src/state/drums.ts`, `drumLoops.ts`, `drumExamples.ts`)

- `SectionMeter { beatsPerBar: number; beatUnit: 2|4|8|16; groups?: number[] }`, `DrumSection.meter?`.
- `meterOf(section, song)`, `meterLevels(meter)` (accent, `medium` at later group starts),
  `pulsesFor(song, meter)` = songPulses * meter.beatUnit / song.beatUnit.
- `sanitizeDrums` keeps a valid meter (groups must add up to beatsPerBar) and drops a bad one.
- `applyRhythm(target, item, song)`: takes lanes, bars and meter; keeps name and repeat; a meter
  equal to the song's is left out.
- Saved loops keep their meter.

## Task 2: playback (`src/main.ts`, `src/ui/drumEditor.ts`)

- `getPattern(barIndex)` returns the section's beats, levels and pulses while drums play.
- Editor loop/range math, hits, playhead and rings use the section's meter.

## Task 3: editor

- Meter button with a fixed list of signatures; "song's" removes the override.
- Picking a rhythm applies it to the shown section and offers Undo; no rhythm is disabled.

## Verification

`npm run lint`, `npm test`, `npm run build`, then a browser check of a 4/4 -> 7/8 song.
