# Drum editor design (2026-12-24)

## Intent

Write the drum part of a real song in Chronobeat, section by section, and play it back on a screen
that looks good. It is for the owner's own practice and for sharing with other players.

## Goals

- A song's drums as sections (intro, verse, chorus, fill) played in an order with repeats.
- Writing on a step grid that works on a phone; playing shown as rings.
- Saved in the existing song list and shared by the existing `#s=` link.

## Non-goals

Audio or MIDI export, staff notation, transcribing from audio, sample import per lane, more than
one tempo or time signature inside a song.

## Anti-goals

- Looking or behaving like a copy of Tups. Layout, colours and artwork are our own.
- Shipping transcriptions of real copyrighted songs with the app. Users write their own.
- Drum timing decided by anything but the audio clock.

## Approaches

1. Grid and section strip only: fastest to write, plain to look at.
2. Rings only: striking, but sixteenth notes are too small to tap on a phone.
3. **Chosen:** write on the grid, play on rings. Two views to build.

## Design

### Data

A song gets an optional `drums` field:

- `sections`: 1 to 32 of `{ name, bars: 1 | 2, repeat: 1..64, lanes }`, played top to bottom. The
  same section may appear again as its own copy ("duplicate section").
- `lanes`: kick, snare, closed hat, open hat, tom, clap. Each lane is one value per step:
  off, normal, accent, ghost. Stored as a short string so links stay small.
- Steps are sixteenths: `beatsPerBar * 16 / beatUnit` per bar (4/4 = 16, 6/8 = 12, 7/8 = 14).
  Signatures with beat unit 16 have one step per beat.
- Tempo, signature and swing are the song's own. Tempo means what it means in the metronome today.
- A song without `drums` stays as it is now. Bad or unknown data in storage or a link is dropped.

### Editing

- A full-screen "Drums" window, opened from a button on each song row in the song list and from a
  new fourth tab next to Circle / Line / Poly (it edits the loaded song; with none loaded it asks
  for a name first).
- A strip of section chips (name and repeat count): add, rename, duplicate, delete, move.
- The grid: lanes as rows, steps as columns, beats visibly grouped. A phone shows one bar at a
  time; a 2-bar section has a 1 | 2 switch.
- A tap cycles off, normal, accent, ghost. Editing while playing is allowed and is heard from the
  next beat; the playing column is lit.
- "Loop this section" plays only the section being edited.

### Playing

- The same knob starts and stops. On the Drums tab the drums play; a switch adds the metronome
  click on top. Count-in, speed trainer and silent bars apply; a bar is a bar of the section's
  signature. Song length/loop settings do not apply to drum playback.
- The song plays through once and stops; a repeat switch makes it start over.
- A closed hat stops a ringing open hat.
- Sounds are the bundled TR-808 samples. Accent is louder, ghost much quieter.
- Idle stop, wake lock and the practice log apply as for the metronome.

### Rings view

Concentric rings on the stage: kick innermost, then snare, tom, clap, hats outermost (open and
closed share a ring, drawn differently). Each drum's hits are joined into a polygon in its own
colour. The polygon stays faint; only the part being played glows and fades towards the next hit.
Two styles with a switch, chosen from the wireframe:

- **Triangle** (default): the wedge from the centre to the edge being played lights up.
- **Edge band**: a wide faded band follows the edges; only the played edge and its corner glow.

The centre shows the section name, "2/4" for its repeat and the next section's name, readable over
the glow. Reduced motion lights the hits only, without fading wedges. The animation keeps the
~60 fps cap and stops in a hidden tab.

### Architecture

- `state/drums.ts`: types, sanitising, string encoding, and "which section and bar is bar N".
- `engine/drumPlayer`: on each scheduled beat, places that beat's steps on the audio clock with the
  existing `subOffset` swing rule. The existing scheduler keeps the time; no second clock.
- `ui/drumEditor.ts`, `viz/drumRings.ts`: the two views. No new dependencies.

### Delivery

Two steps, each listened to and approved before it reaches `master`:

1. Data, grid editor, sections, playback, saving and sharing.
2. Rings view.

## Left to the builder

Exact sizes, colours and wording (English and Turkish), and tests.
