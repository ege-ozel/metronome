# FOLLOWUP — session handoff

If you are a fresh session: read `CLAUDE.md` first, then this file, then act on "Next step"
immediately.

## A track on a drum song (2026-12-29)

Merged into `master`: a drum song can carry our own recording, played in step with the pattern,
with a line saying where the pattern came from. Checked in the browser with generated loops; the
owner has not yet tried it with the real stem and mix. Removing a song leaves its track bytes in
IndexedDB.

## MIDI section length and a steady circle (2026-12-30)

Opening a MIDI file can cut it into sections of 1, 2, 4, 8 or 16 bars (at most 64 sections), and
the drum circle keeps one size across a song. Checked in the browser with the Memento Mori drum
MIDI (the owner's Downloads folder); not heard by ear. A drum song's track can now be a whole song
(10 minutes, 100 MB), is heard past the end of the pattern, and MIDI import can keep the silent
bars at the start so the two line up.

## Training modes (2026-12-24)

Speed trainer and silent bars are on branch `feature/training-modes`, checked in the browser,
not pushed or merged (pushing `master` deploys to the Android testers; ask first). Spec and plan:
`docs/superpowers/specs|plans/2026-12-24-training-modes*`. Not yet heard by ear or tried on the
phone. Both modes are off during polyrhythm.

## Where things stand (2026-11-16)

`master` is live on Vercel. The app is set up in Play Console and build 1 is live on the internal
testing track. The **closed testing release passed Google review and is Active** (178 countries;
submitted 2026-11-16, live the same day). The user has added the app to The Pack's library and
joined a pack, and the 14-day clock starts once at least 12 testers have opted in. Tip: the
Play account on the phone must be the same Google account that joined the
`testers-community` group, otherwise testers see "Item Not Found" (the user hit this and fixed
it by switching the Play account).

Play Console (developer account under **egeozeldev@gmail.com**, which is Chrome's Google user
index `u/2`; account ID 8773423919003016698, app ID 4975519516990501530):
- App "Chronobeat: Metronome", package `com.egeozel.metronome`, free, category Music & Audio.
- App content declarations are all done (privacy policy, no sign-in, no ads, IARC Everyone,
  target audience 13+, data safety: nothing collected).
- Store listing (en-US default + tr-TR) is saved and part of the submitted changes. AI asset
  declaration: "Don't label assets" (the user confirmed the images are not AI-generated).
- Automatic protection (installer check) is off (needs minSdk 24, our AAB is minSdk 21).
- Play App Signing is on; both SHA-256 keys are in `public/.well-known/assetlinks.json` on Vercel.
- Internal testing: release `1 (1)`, opt-in link
  https://play.google.com/apps/internaltest/4701171416306128446.
- **Closed testing - Alpha** (track id 4699290654340735138):
  - release `1 (1)` (same AAB, added from the library), notes in en-US and tr-TR
  - 177 countries plus rest of world
  - testers: Google Group `testers-community@googlegroups.com` (the user added it)
  - feedback email: egeozeldev@gmail.com
  - submitted for review on 2026-11-16 together with the store listings
- The closed-test opt-in link only appears in the track's Testers tab once the release is
  approved and live.

Testers Community ("The Pack" app, user has 140 moons, 100 to enter):
- The deal: 15 developers test our app daily for 16 days, we test their apps for a few minutes
  daily.
- The "Add to Library" form wants app icon (`docs/play-assets/play-store-icon-512.png`), app
  name `Chronobeat: Metronome`, developer name `Ege Özel`, Play Store link
  `https://play.google.com/store/apps/details?id=com.egeozel.metronome`, and optional
  instructions (short English text, with the opt-in link on its first line).
- Its red warning says to set up Play Console first, or testers cannot reach the app and the
  moons are lost. So add the app to the library only after the closed test is live and the
  opt-in link works. The user planned to also add 3-4 friends' Gmail addresses to the tester
  list.

## Next step

1. Check the Closed testing - Alpha page in Play Console for the opt-in count and when the
   14-day clock started (Closed testing page).
2. The user's friends were added by the user. Testers must use the app; Google checks. Remind
   the user to test the other pack apps daily.
4. After 14 days: apply for production access in Play Console.
5. Recheck the white navigation bar after Chrome updates (Chrome 155 paints it itself; nothing
   to fix in our code).

## Browser automation notes (Claude in Chrome on Play Console)

- Opening a track URL directly can give "An unexpected error occurred"; navigate through the
  left menu (Test and release → Testing → Closed testing) instead.
- After saving, a "Go to Publishing overview?" dialog appears. "Not now" keeps you on the page.
  The first visit to Publishing overview shows a 3-step intro tour.
- The viewport sometimes renders cropped; coordinates then shift. Take a screenshot before
  clicking Save.
- `ctrl+a` in an empty Play Console field types a literal "a"; check field values with
  `javascript_tool` after typing. `form_input` on release-notes textareas works.
- Asset uploads go through the asset-library side panel. Use `file_upload` on its hidden file
  input, then press "Add".

## Standing instructions

- Reply to the user in Turkish; code, commits and comments stay English.
- Never use git worktrees. No `Co-Authored-By` lines in commits.
- Run lint, tests and build before any push. Ask before push, merge, or remote changes.
- Ask before any Play Console step that sends something to review, publishes, or accepts terms.
- Never run `bubblewrap update`: it wipes the launcher icon, the debug buildType and the
  scripted splash.
- The keystore password never goes into the chat. The user signs the AAB:
  - jarsigner: `C:\Program Files\Java\jdk-17.0.1\bin\jarsigner.exe`
  - keystore: `C:\Users\4D\Keystores\metronome\release.keystore`, alias `metronome`
  - A new build needs a higher `versionCode` in `android/app/build.gradle`.
- Test phone:
  - Redmi Note 10 Pro (MIUI 14, Android 13), 1080×2400.
  - On MIUI, `am start` from adb is blocked. Launch with
    `adb shell monkey -p <package> -c android.intent.category.LAUNCHER 1`.
  - For long adb sessions, run `adb shell svc power stayon usb` and afterwards restore
    `settings put global stay_on_while_plugged_in 0`.
- In Git Bash, prefix adb commands that take device paths with `MSYS_NO_PATHCONV=1`.
- Keep turns economical; no reflexive test/build runs for tiny changes.

## Round 1: idle stop, count-in, swing (2026-12-24)

- Training modes above are merged into `master` and pushed.
- Merged into `master`: count-in of 0/1/2 bars, swing 50-75 % for
  eighths and sixteenths, stop after 1 hour without input (skipped while a practice countdown
  runs), visualiser capped near 60 fps. The owner listened and approved it.
- Agreed order after it: setlist, share by link, practice log; then a drum writing screen; then
  microphone timing.

## Round 2: songs, share links, practice log (2026-12-24)

- Merged into `master`: one song list (add, update, delete, reorder,
  previous/next), links with the songs after `#s=` (never sent to a server, offered before being
  added), and a local practice log (sessions under 30 s ignored). The owner tried and approved it.
- Not done: several setlists, short links, the Windows app catching links.
