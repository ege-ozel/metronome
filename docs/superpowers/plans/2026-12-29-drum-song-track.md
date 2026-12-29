# A track on a drum song: implementation plan

Spec: `docs/superpowers/specs/2026-12-29-drum-song-track-design.md`. Executed inline.

**Architecture:** the song's drums hold the track's description; the audio bytes live in IndexedDB.
The drum editor starts the track on the audio clock at the song's first beat.

## Constraints

30 MB, 60 s; file stays on the device and out of share links; no new dependency; English and Turkish.

## Tasks

- [ ] `src/state/track.ts` + `tests/state/track.test.ts`: `Track`, `sanitizeTrack`,
  `patternFingerprint(drums)`, `patternOrigin(drums)`, `startsSong(position)`.
- [ ] `drums.ts`: keep `track` and `detected` in `sanitizeDrums`; `detectDrums` marks its result;
  `shareLink.ts` strips `track` both ways. Tests for each.
- [ ] `src/sounds/trackStore.ts`: put, get, remove by id.
- [ ] `audioEngine.ts`: `playTrack(buffer, time)`, `stopTrack()`, `setTrackMuted(muted)`.
- [ ] `drumEditor.ts`, `drumStage.ts`, `index.html`, `styles.css`, `translations.ts`: add and remove
  the track, note, mute switches, label with origin, tempo warning.
- [ ] Check in the browser with a generated loop.

## Review focus

- A file longer than 60 s or not audio: a message, nothing attached.
- Another song loaded while a track is still decoding: the old track never sounds.
- IndexedDB unavailable or the file gone: a message, the drums still play.
- Editor loops and picked beats: the track is silent.
- Count-in: the track starts on beat 1, not during the count.
