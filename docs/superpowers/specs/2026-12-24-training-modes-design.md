# Training modes: speed trainer and silent bars (approved 2026-12-24)

## Intent

Chronobeat reads as "just a click". Two practice tools turn it into something you train with,
and both are easy to show in a short video.

## Behaviour

**Speed trainer**
- Starts at the tempo on the dial. Settings: target BPM, step (BPM), every N bars.
- Raises the tempo by the step at every Nth bar line, holds at the target.
- Stopping returns the dial to the starting tempo.

**Silent bars**
- Play N bars, stay silent for M bars, repeat.
- In a silent bar there is no click, no subdivision click, no haptic, and the visualiser goes dark.

**Both**
- Opened from a "Training" button next to the bar counter. While active it shows a short
  summary, e.g. `80→120 · +2/4`.
- Can run together.
- Disabled while polyrhythm is on (first version).
- English and Turkish. Choices persist like other settings.

## Non-goals

Polyrhythm support, tempo ramp downwards, random muting, presets, practice history.

## Approaches

1. **Derive tempo and silence from the bar index** (chosen). Pure functions; the scheduler passes
   the bar index when it asks for the pattern. Exact on the beat, unit-testable.
2. **Change the tempo from a counter after a bar is heard.** Less scheduler change, but clicks are
   already queued ahead, so the change can land a beat late. Rejected.

## Constraints

- Only the audio clock and the look-ahead `Scheduler` decide when a click sounds.
- Visuals stay a function of heard time.
- No new runtime dependencies.
- Lint, tests and build pass before any push; push only with the owner's approval (`master`
  deploys to Vercel, which the Android app loads).

## Left to the builder

Exact dialog layout (follow the existing sheets), input limits, and summary wording.
