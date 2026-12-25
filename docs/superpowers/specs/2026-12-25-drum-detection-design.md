# Drum detection from audio (2026-12-25)

## Intent

Drop a drum loop in and get its kick, snare and hi-hat on the grid, to hear and edit.

## Design (approved by the owner after listening to a trial)

- "Detect from audio" in the Rhythms menu. The result is a new song named after the file.
- The file is taken to be a drum-only loop in 4/4 that starts on the first beat, at most 60 s.
- Tempo: from "94BPM" in the file name, otherwise from the length (a whole number of bars).
  The message after import says which tempo was assumed.
- Each sixteenth is judged by a small network on how six frequency bands rise there.
- Runs on the device. No new dependency, nothing uploaded.

## Measured in the trial

On loops built from one-shot samples held out from training: kick 97/97 % precision/recall,
hi-hat 90/97 %, snare 75/66 %. Real recordings are likely worse. Toms, claps and open hats are
not told apart.

## Approaches

1. **Chosen:** a small network on band features, trained offline; weights in the source.
2. Hand-set thresholds: simpler, much worse at telling snare from kick and hat.
3. A published transcription model: better, but megabytes and a new runtime dependency.
