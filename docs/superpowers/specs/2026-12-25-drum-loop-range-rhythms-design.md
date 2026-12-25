# Beat loop, rhythm menu, example rhythms (2026-12-25)

## Intent

Practise one beat or a few beats of a section, and reach saved and example rhythms from one menu.

## Design (approved by the owner)

- A row of beat buttons above the grid. Tap a beat: only it repeats. Tap a second beat: the range
  between them repeats. Tap inside the selection to stop. Editor only, like "Loop this section",
  and either one turns the other off.
- One "Rhythms" menu: save this rhythm, saved rhythms, examples. Picking one fills the shown
  section when it has no hits, and otherwise adds a section after it.
- Examples are generic genre patterns. No transcriptions of real songs.
- Fixes: leaving an editor loop continues the song from that section instead of stopping; lights
  follow swung steps.

## Approaches

1. **Chosen:** beat buttons. Large enough for a phone.
2. Dragging across grid columns: clashes with tapping cells and sideways scrolling.
3. Bars shorter than the signature: changes the song, not just the practice.

## Next rounds

MIDI file import, then drum detection from audio (try on samples first).
