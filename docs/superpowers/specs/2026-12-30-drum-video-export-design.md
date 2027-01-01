# Video export of the drum rings (2026-12-30)

Status: proposed. Nothing is built; the owner picks an approach first.

## Intent

From the Drums view, make a video file of the rings with the song's audio, ready to post, without
screen-recording the phone. It carries the same origin line as the screen ("pattern detected from
audio" / "…, edited by hand"), so it stays honest about where the pattern came from.

## Goals

- One button, one file: MP4 (H.264 + AAC), rings and audio exactly in step.
- Works in Android Chrome (and the TWA), the Tauri app, and iOS Safari where the browser allows it.
- The video shows the track name, the user's note and the origin line.

## Not doing

Editing or trimming, filters, watermarks, uploading anywhere, exporting the plain metronome or
polyrhythm views.

## Approaches

### A. Real-time capture: `canvas.captureStream()` + `MediaRecorder`

Play the song once and record a canvas plus a `MediaStreamAudioDestinationNode` fed after the soft
limiter.

- Good: no dependency; reuses the live engine; works on iOS older than 26.
- Takes as long as the song. The app must stay on screen: the drawing loop stops while
  `document.hidden`, and a call or notification spoils the take.
- A slow phone drops frames into the file.
- Sync needs care: the recorded audio is at audio-graph time, while the screen draws *heard* time,
  so the recording canvas must be drawn on its own clock or the picture lags by the output latency.
- The format differs by browser (MP4 or WebM). iOS 26.0–26.1 wrote truncated MP4s
  ([WebKit 299164](https://bugs.webkit.org/show_bug.cgi?id=299164), fixed in 26.2; one later report
  says it persisted in 26.4).

### B. Offline render: `OfflineAudioContext` + WebCodecs (recommended)

Render the audio into a buffer, draw each frame at `t = i / 30`, encode both with `VideoEncoder` and
`AudioEncoder`, and mux to MP4.

- Sync is exact by construction; no dropped frames; same result on every device.
- Usually faster than the song, with a progress bar and Cancel.
- Needs an MP4 muxer: [Mediabunny](https://mediabunny.dev/) (MPL-2.0), loaded only when exporting.
  This is a new runtime dependency. Our usage measured about 66 kB gzipped (252 kB minified), more
  than the 17 kB the project quotes for MP4 writing alone. Writing our own muxer is not worth it.
- iOS needs Safari 26 or later (`AudioEncoder`).
- The song has to be replayed without the live engine (see Work B needs).

### C. B, falling back to A

Covers old iPhones, at the price of two pipelines to keep in step and test. Not worth it for a first
version.

### Today: screen recording

Costs nothing and already works with the full-screen view. It is the answer wherever export is not
supported.

**Recommendation: B.** Exact sync matters most for a drum video, and A's weaknesses (foreground
only, frame drops, latency) are the ones that would show in the file.

## What each platform can produce

From documentation and field data, **not tested on our devices**.

| Platform | A: MediaRecorder | B: WebCodecs H.264 + AAC |
|---|---|---|
| Android Chrome / TWA | MP4 in recent Chrome, else WebM; check at runtime | Yes on most (AAC encode in ~97% of [sessions](https://webcodecsfundamentals.org/codecs/mp4a.40.2.html)) |
| iOS Safari | MP4; WebM too from 18.4 | Safari 26+ only (~78% of iOS Safari sessions) |
| Tauri WebView2 | MP4 likely; check at runtime | Yes (AAC encode ~99.8% on Windows Edge; WebView2 itself not measured) |

Always ask `isConfigSupported()` / `isTypeSupported()`; never guess from the browser's name. Where
it says no, the button is not shown.

## Design for B

**What is in the video.** 1080×1920, 30 fps, the current theme and ring style. Rings in a square in
the middle, the legend under them, then the track line (name · note · origin), wrapped to two lines
if needed. Buttons, hover labels and the loading/tempo messages are left out. An edited pattern says
"edited by hand", as on screen.

**Length.** One pass of the song at the current tempo (all sections and their repeats), then a short
tail for the last hits; a track longer than the pattern is heard to its end, as live. No count-in,
trainers, editor loop or metronome bars. The pattern-mute and track-mute switches and the click
switch apply as set. Master volume is 1.

**At another tempo** than the track's, the live app silences the track. Export then asks the user to
set the track's tempo first instead of writing a silent video.

**Work B needs.**

1. A pure "song plan": from the drums and settings, the list of beats with their times, hits and
   visible bar. Today `drumEditor.hits()` mixes this with side effects (starting the track, the end
   timer), so the shared part has to be pulled out and used by both, or the two will drift.
2. The sound graph (drum gains, open-hat choke, soft limiter) usable on an `OfflineAudioContext`,
   again shared with `AudioEngine` rather than copied.
3. A frame composer: `drawDrumRings` already takes any context and size. It clears its canvas, so
   draw it on its own canvas and copy that onto the background. The legend and track line are HTML
   today and must be drawn as text. Glows (`shadowBlur`) ignore the canvas scale, so they need
   scaling to look as on the phone.
4. The position-in-bar maths (with swing) from `drumStage.ts`, shared.
5. The export dialog: progress, Cancel, then **Share** (`navigator.share` with the file; it needs a
   fresh tap) or **Save**. Saving a blob from the Tauri window needs checking.

Tests: the song plan (order, times, repeats, swing, track start) is pure and unit-tested. Encoding
is checked by hand on the three platforms.

**First step:** a throwaway spike that encodes 10 s (1080×1920, 30 fps, synthetic sounds) on the
owner's phone and in the Tauri app, to confirm the formats before the refactor. So far, on the
owner's Windows PC:

| Where | H.264 + AAC | Time for 10 s | File |
|---|---|---|---|
| Built-in Chromium browser | yes | 3.5 s | 2.0 MB |
| Tauri WebView2 (Edge 159) | yes | 2.9 s | 2.2 MB |
| Owner's phone | yes, the file downloaded | not noted | not noted |

Sharing the file and saving from the Tauri window were not tried.

## Open questions

1. Approach B, with Mediabunny as a new dependency?
2. Is it fine that iPhones below iOS 26 get no export (screen recording stays)?
3. Shape: vertical 9:16 only, or also square?
4. Should the video show the title or section name? The live view hides it while playing.
5. Should the file also say it was made with Chronobeat? (Proposed: no.)
6. The track feature was meant to show "what really happens" through a screen recording. Is a
   rendered video, built from the same pattern and audio, good enough for that purpose?
