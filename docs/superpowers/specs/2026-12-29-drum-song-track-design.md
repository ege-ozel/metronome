# A track on a drum song (2026-12-29)

Status: waiting for the owner's approval.

## Intent

Play our own track together with the drum pattern made from it, inside the app, and show on screen
which track and which part it is. A screen recording then shows what really happens: nobody can take
it that the app listened to the song and made the sound itself.

## Design

- A drum song can have one **track**: an audio file, attached from the drum editor.
- The usual flow: "Detect from audio" on the drum stem (makes the song), then "Add track" with the
  full mix cut to the same bars.
- Play starts the track and the pattern together on beat 1. The track starts again when the song
  does, so the two cannot drift apart over repeats.
- The drum stage shows the track's name, a short note typed by the user (e.g. "bars 64–71"), and
  where the pattern came from: "detected from audio", or "detected from audio, edited by hand".
- One switch silences the pattern's drum sounds while the rings keep moving, so only the track is
  heard. Another silences the track.
- The track is not time-stretched. At a tempo other than the song's, it is silent and the screen
  says why.
- "Remove track" takes it off the song.

## Constraints

- The file stays on the device (IndexedDB, like uploaded sounds). Share links never carry it.
- Same size limits as detection: 30 MB, 60 s.
- Timing comes from the audio clock only, as CLAUDE.md requires.
- No new dependency. English and Turkish texts.

## Not doing

- Detecting from a full mix (the detector was trained on drum-only loops).
- Finding the start of beat 1: the file must be cut to start there.
- Video export inside the app; the screen is recorded as before.

## Approaches

1. **Chosen:** keep the track in the app and play it in step with the grid. The recording is real.
2. A caption added to the video only: quicker, adds nothing to the app.

## Left to the builder

Storage keys, engine wiring, control placement, behaviour with count-in and editor loops.
