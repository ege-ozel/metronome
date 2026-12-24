# Drum loop library (2026-12-24)

## Intent

Keep a rhythm once and use it in any song.

## Design (approved by the owner)

- "Save loop" in the drum editor stores the shown section (name, bars, lanes, time signature) in a
  library on this device. Nothing is overwritten: a different rhythm under a taken name is saved
  with a number, "Verse (2)".
- "Add loop" lists the library. Picking a loop inserts it as a new section after the shown one.
- A loop fits songs whose bar has the same number of sixteenths; others are listed but disabled.
- Loops can be deleted from the list. At most 100.
- Not in share links, no export.

## Approaches

1. **Chosen:** a library separate from songs.
2. Copying sections between songs: needs both songs open, and nothing is kept.
3. A visible "Save" button on the song: songs already save every change.
