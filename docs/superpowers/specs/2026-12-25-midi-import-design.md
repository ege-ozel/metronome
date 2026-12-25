# MIDI drum import (2026-12-25)

## Intent

Drop a drum MIDI file in and hear it with the app's sounds, editable on the grid.

## Design (proposed, waiting for the owner)

- "Open MIDI file" in the Rhythms menu.
- Each file becomes a new song named after the file, so nothing existing is overwritten.
  Tempo and time signature come from the file.
- Channel 10 is read; if it has no notes, all channels are.
- General MIDI notes: 35, 36 kick; 37, 38, 40 snare; 39 clap; 42, 44 and ride (51, 53, 59) hat;
  46 and crash (49, 52, 55, 57) open hat; 41, 43, 45, 47, 48, 50 tom. Others are left out and
  counted in the message after import.
- Velocity 105 and up is an accent, under 50 a ghost.
- Notes move to the nearest sixteenth. Two on one step keep the stronger.
- One section per bar; equal neighbouring bars become one section with repeats. Past 32
  sections the rest is left out and the message says how many bars.

## Not covered

Tempo or signature changes inside the file (the first one is used), swing detection,
MIDI export, live input from an electronic kit.

## Approaches

1. **Chosen:** a small reader for Standard MIDI Files. No new dependency.
2. A MIDI library: less code, a new runtime dependency.
3. Live input over Web MIDI: a different feature, not on every phone.
