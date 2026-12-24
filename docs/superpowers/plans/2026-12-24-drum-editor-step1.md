# Drum editor, step 1: data, grid, sections, playback, sharing

Spec: ../specs/2026-12-24-drum-editor-design.md. Branch `feature/drum-editor`.

1. `src/state/drums.ts` + `tests/state/drums.test.ts`: types, `sanitizeDrums`, step counts, cell
   edits, `barPosition` (once / repeat / loop one section). `Song.drums` kept by capture, storage
   and links; never leaks into settings.
2. `src/engine/drumPlayer.ts` + `tests/engine/drumPlayer.test.ts`: `drumHits(beat, ...)` places a
   beat's steps with `subOffset`. `AudioEngine` plays the returned hits; a hat chokes the open hat.
3. `src/ui/drumEditor.ts`, `index.html`, `styles.css`, translations: full-screen editor opened from
   a song row. Count-in applies; trainer, song length and practice countdown do not.
4. Lint, tests, build, browser check. Listen and approve before merge.

Decisions taken while planning:

- The fourth "Drums" tab arrives with the rings in step 2; without them it would show nothing.
- Edits are saved as they are made; there is no Save button.
- Closing the editor stops the drums.
