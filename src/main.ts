import './styles.css';
import { AudioEngine, type SoundSlot } from './engine/audioEngine';
import type { Pattern } from './engine/scheduler';
import { applyLanguage, applyTranslations, format, t } from './i18n/i18n';
import { SoundLibrary } from './sounds/soundLibrary';
import { SoundStore } from './sounds/soundStore';
import { isIdleTooLong } from './state/autoStop';
import { barCounterFinished, formatBarCounter, formatIdleBarCounter } from './state/barCounter';
import { meterLevels, pulsesFor } from './state/drums';
import { addPractice, loadLog, PracticeSession, saveLog } from './state/practiceLog';
import { formatTimeLeft, practiceProgressPercent } from './state/practiceTimer';
import {
  cycleBeatLevel,
  DEFAULT_SETTINGS,
  loadSettings,
  nextLevel,
  patternFromSettings,
  resizePolyLevels,
  type Settings,
  saveSettings,
  toggleSub,
} from './state/settings';
import { createStore } from './state/store';
import { isSilentBar, TrainerSession } from './state/trainer';
import { mountBarCounterDialog } from './ui/barCounterDialog';
import { mountClickFx } from './ui/clickFx';
import { mountControls } from './ui/controls';
import { mountDebugOverlay } from './ui/debugOverlay';
import { mountDeleteConfirm } from './ui/deleteConfirm';
import { mountDialHub } from './ui/dialHub';
import { byId } from './ui/dom';
import { type DrumEditor, mountDrumEditor } from './ui/drumEditor';
import { type DrumStage, mountDrumStage } from './ui/drumStage';
import { mountErrorFloor } from './ui/errorFloor';
import { mountInfoButtons } from './ui/infoButtons';
import { createInfoPopup } from './ui/infoPopup';
import { mountKnob } from './ui/knob';
import { fitColumnLabels } from './ui/labelFit';
import { mountMenuDrawer } from './ui/menuDrawer';
import { mountPolyrhythmControls } from './ui/polyrhythmDialog';
import { mountPracticeLogView } from './ui/practiceLogView';
import { mountPracticeTimerDialog } from './ui/practiceTimerDialog';
import { createPwaReloadHandler } from './ui/pwaReload';
import { createUpdateChecker } from './ui/pwaUpdate';
import { mountSignatureDialog } from './ui/signatureDialog';
import { mountSongs, type Songs } from './ui/songs';
import { mountSoundDialog } from './ui/soundDialog';
import { createSoundPreview } from './ui/soundPreview';
import { createToast } from './ui/toast';
import { mountTrainerDialog } from './ui/trainerDialog';
import { mountTransport } from './ui/transport';
import { mountUpdateRow } from './ui/updateRow';
import { mountVizSwitch } from './ui/vizSwitch';
import { createWakeLock } from './ui/wakeLock';
import { VizController } from './viz/vizController';

function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const storage = safeLocalStorage();
const store = createStore<Settings>(loadSettings(storage));

// Training modes. While the standard beat plays, the dial follows the ramped tempo; what gets
// saved, and restored on stop, is the tempo the user chose.
const trainer = new TrainerSession();
let trainerRunning = false;
let heardBar = 0;
let followingRamp = false;
const startBpm = (): number => (trainerRunning ? trainer.baseBpm : store.get().bpm);
store.subscribe((s) => saveSettings(storage, { ...s, bpm: startBpm() }));
const followRamp = (bpm: number): void => {
  if (bpm === store.get().bpm) return;
  followingRamp = true;
  store.set({ bpm });
  followingRamp = false;
};

const barCounter = byId('barCounter');
const barCounterDeleteBtn = byId<HTMLButtonElement>('barCounterDeleteBtn');
// The pill shows only the numbers; its accessible name still says it is a loop.
const setBarCounter = (text: string): void => {
  barCounter.textContent = text;
  const loop = store.get().targetBars > 0 ? `${t('barCounter.loopTitle')}: ` : '';
  barCounter.setAttribute('aria-label', `${loop}${text}`);
};
const showIdleBarCounter = (): void => {
  const s = store.get();
  setBarCounter(formatIdleBarCounter(s.targetBars, s.loopCount));
};
// The small trash beside the loop pill only exists while a loop is actually set; the repeat
// badge on the pill's corner only while that loop repeats (2×, 4×, 8×, ∞).
const loopBadge = byId('loopBadge');
const syncBarCounterDelete = (s: Settings): void => {
  barCounterDeleteBtn.hidden = s.targetBars <= 0;
  const repeats = s.targetBars > 0 && s.loopCount !== 1;
  loopBadge.hidden = !repeats;
  loopBadge.textContent = repeats ? (s.loopCount === 0 ? '∞' : `${s.loopCount}×`) : '';
};
syncBarCounterDelete(store.get());
store.subscribe(syncBarCounterDelete);

const applyTheme = (s: Settings) => {
  document.documentElement.dataset.theme = s.theme;
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = s.theme === 'light' ? '#ece6d6' : '#141416';
  document.documentElement.classList.toggle('depth-25d', s.depth25d);
};
applyTheme(store.get());
store.subscribe(applyTheme);

applyLanguage(store.get().language);
document.documentElement.lang = store.get().language;
showIdleBarCounter();
store.subscribe((s, prev) => {
  if (s.language !== prev.language) {
    applyLanguage(s.language);
    document.documentElement.lang = s.language;
    knob.invalidate();
    fitColumnLabels();
    if (!engine.running) showIdleBarCounter();
    if (practiceTotalSeconds > 0) renderPauseButton();
  }
});

const toast = createToast(byId('toast'));
const showInfo = createInfoPopup(byId('infoPopup'));
// A floor under whatever the rest of the app didn't already catch — a broken render loop or a
// stray rejection shouldn't fail silently with no visible signal to the user.
const errorFloor = mountErrorFloor({
  onError: (listener) => window.addEventListener('error', (e) => listener(e.error ?? e.message)),
  onUnhandledRejection: (listener) =>
    window.addEventListener('unhandledrejection', (e) => listener(e.reason)),
  now: () => Date.now(),
  logError: (reason) => console.error(reason),
  showToast: (message) => toast(message),
  getMessage: () => t('toast.unexpectedError'),
  isBooted: () => document.documentElement.dataset.booted === 'true',
});
// Practice log: seconds played per day, and per song while one is loaded.
let practiceLog = loadLog(storage);
const practiceSession = new PracticeSession();
let songs: Songs | undefined;
const logPractice = (seconds: number): void => {
  if (seconds <= 0) return;
  practiceLog = addPractice(practiceLog, Date.now(), seconds, songs?.currentName());
  saveLog(storage, practiceLog);
};
const flushPractice = (): void => logPractice(practiceSession.flush(Date.now()));
setInterval(flushPractice, 60_000);
window.addEventListener('pagehide', flushPractice);

// Memoised on the settings object identity (the store replaces it wholesale on every `set`) so
// this per-tick call doesn't recompute the pattern when nothing changed.
let cachedSettings: Settings | null = null;
let cachedPattern: Pattern | null = null;
// Set once the editor is mounted, below; the engine only asks while playing.
let drumEditor: DrumEditor | undefined;
let drumStage: DrumStage | undefined;
// With nothing written yet, play stays a plain metronome instead of a silent bar.
const drumming = (): boolean => (drumEditor?.isOpen() && drumEditor.hasDrums()) ?? false;
const engine = new AudioEngine({
  getDrumHits: (beat) => (drumming() ? (drumEditor?.hits(beat) ?? []) : []),
  getPattern: (barIndex) => {
    const s = store.get();
    if (s !== cachedSettings || !cachedPattern) {
      cachedSettings = s;
      cachedPattern = patternFromSettings(s);
    }
    // Count-in: a plain click on every beat at the chosen tempo.
    if (barIndex < 0) {
      return {
        ...cachedPattern,
        levels: cachedPattern.levels.map((_, i) => (i === 0 ? 'accent' : 'normal')),
        subdivision: 1,
      };
    }
    // Drum playback: no trainer; the plain click only if asked for, and not past the song's end.
    if (drumming()) {
      const audible = drumEditor?.clickOn() && drumEditor.positionAt(barIndex);
      // A section with its own signature keeps the song's note lengths.
      const meter = drumEditor?.meterAt(barIndex);
      const pattern = meter
        ? {
            ...cachedPattern,
            beatsPerBar: meter.beatsPerBar,
            levels: meterLevels(meter),
            pulsesPerBeat: pulsesFor(s, meter),
            subdivision: 1 as const,
            subOff: [],
          }
        : cachedPattern;
      return audible
        ? pattern
        : {
            ...pattern,
            levels: pattern.levels.map(() => 'mute' as const),
            subdivision: 1 as const,
          };
    }
    const { speedOn, silentOn } = s.trainer;
    if (!speedOn && !silentOn) return cachedPattern;
    return {
      ...cachedPattern,
      bpm: speedOn ? trainer.bpmAt(s.trainer, barIndex) : s.bpm,
      silent: isSilentBar(s.trainer, barIndex),
    };
  },
  getCountInBars: () => store.get().trainer.countInBars,
  onRunStart: () => {
    practiceSession.start(Date.now());
    trainer.start(store.get().bpm);
    heardBar = 0;
    trainerRunning = true;
  },
  onRunStop: () => {
    logPractice(practiceSession.stop(Date.now()));
    if (!trainerRunning) return;
    trainerRunning = false;
    followRamp(trainer.baseBpm);
  },
  // Drums always run on the standard beat.
  getPolyPattern: () => {
    const s = store.get();
    return drumming() ? { ...s, polyrhythm: { ...s.polyrhythm, enabled: false } } : s;
  },
});
engine.setVolume(store.get().volume);
engine.setAccentGain(store.get().accentGain);
engine.setMediumGain(store.get().mediumGain);
engine.setNormalGain(store.get().normalGain);
// A tempo change that did not come from the ramp is the user's: restart the ramp from there.
store.subscribe((s, prev) => {
  if (!trainerRunning || followingRamp) return;
  if (s.bpm !== prev.bpm) trainer.rebase(s.bpm, heardBar);
  else if (s.trainer.speedOn && !prev.trainer.speedOn) trainer.anchor(heardBar);
});
store.subscribe((s, prev) => {
  if (s.volume !== prev.volume) engine.setVolume(s.volume);
  if (s.accentGain !== prev.accentGain) engine.setAccentGain(s.accentGain);
  if (s.mediumGain !== prev.mediumGain) engine.setMediumGain(s.mediumGain);
  if (s.normalGain !== prev.normalGain) engine.setNormalGain(s.normalGain);
});

const sounds = new SoundStore();
const library = new SoundLibrary({
  sampleRate: engine.sampleRate,
  decode: (bytes) => engine.decode(bytes),
  loadBytes: async (id) => (await sounds.get(id))?.bytes,
  loadAsset: async (path) => {
    const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
    if (!response.ok) throw new Error(`Sound file ${path} failed to load`);
    return response.arrayBuffer();
  },
});
const previewSound = createSoundPreview(engine, library, toast);

const slotRequest: Record<SoundSlot, number> = { accent: 0, normal: 0 };

async function applySound(slot: SoundSlot): Promise<void> {
  const request = ++slotRequest[slot];
  const s = store.get();
  const id = slot === 'accent' ? s.accentSoundId : s.normalSoundId;
  const fallback =
    slot === 'accent' ? DEFAULT_SETTINGS.accentSoundId : DEFAULT_SETTINGS.normalSoundId;
  const result = await library.resolve(id, fallback);
  if (request !== slotRequest[slot]) return; // a newer selection finished first
  engine.setSound(slot, result.pcm);
  if (result.error) {
    toast(format('toast.soundLoadError', { error: result.error }));
    store.set(slot === 'accent' ? { accentSoundId: fallback } : { normalSoundId: fallback });
  }
}

store.subscribe((s, prev) => {
  if (s.accentSoundId !== prev.accentSoundId) void applySound('accent');
  if (s.normalSoundId !== prev.normalSoundId) void applySound('normal');
});

const polySlotRequest: Record<'polyA' | 'polyB', number> = { polyA: 0, polyB: 0 };

async function applyPolySound(slot: 'polyA' | 'polyB'): Promise<void> {
  const request = ++polySlotRequest[slot];
  const s = store.get();
  const id = slot === 'polyA' ? s.polyrhythm.soundIdA : s.polyrhythm.soundIdB;
  const fallback =
    slot === 'polyA' ? DEFAULT_SETTINGS.polyrhythm.soundIdA : DEFAULT_SETTINGS.polyrhythm.soundIdB;
  const result = await library.resolve(id, fallback);
  if (request !== polySlotRequest[slot]) return;
  engine.setPolySound(slot, result.pcm);
  if (result.error) {
    toast(format('toast.soundLoadError', { error: result.error }));
    store.set({
      polyrhythm: {
        ...store.get().polyrhythm,
        ...(slot === 'polyA' ? { soundIdA: fallback } : { soundIdB: fallback }),
      },
    });
  }
}

store.subscribe((s, prev) => {
  if (s.polyrhythm.soundIdA !== prev.polyrhythm.soundIdA) void applyPolySound('polyA');
  if (s.polyrhythm.soundIdB !== prev.polyrhythm.soundIdB) void applyPolySound('polyB');
});

const dialHub = byId<HTMLCanvasElement>('dialHub');
mountDialHub(dialHub);
const viz = new VizController(
  byId<HTMLCanvasElement>('viz'),
  {
    // The stage is hidden behind the drum editor: no animation or beat callbacks there.
    running: () => engine.running && !drumming(),
    heardTime: () => engine.heardTime(store.get().syncOffsetMs),
    beatAt: (time) => engine.timeline.beatAt(time),
    polyBeatAt: (layer, time) =>
      (layer === 'A' ? engine.polyTimelineA : engine.polyTimelineB).beatAt(time),
  },
  () => store.get(),
  (index) => store.set({ levels: cycleBeatLevel(store.get().levels, index) }),
  (level, barIndex, silent) => {
    heardBar = Math.max(0, barIndex);
    const { trainer: training } = store.get();
    if (trainerRunning && training.speedOn) followRamp(trainer.bpmAt(training, barIndex));
    if (level === 'accent' && !silent) knob.flash();
    dialHub.classList.remove('pulse');
    if (!silent) {
      void dialHub.offsetWidth; // restart the animation even if it's already mid-pulse
      dialHub.classList.add('pulse');
    }
    if (store.get().haptics && !silent && level !== 'mute' && navigator.vibrate) {
      navigator.vibrate(level === 'accent' ? 30 : level === 'medium' ? 20 : 12);
    }
    const { targetBars, loopCount } = store.get();
    setBarCounter(
      barIndex < 0 ? t('countIn.counter') : formatBarCounter(barIndex, targetBars, loopCount),
    );
    // Reaching the start of the bar past the target (across every loop) means the song
    // already played in full.
    if (barCounterFinished(barIndex, targetBars, loopCount)) {
      void transport.toggle();
      toast(format('toast.songLengthEnded', { n: targetBars * loopCount }));
    }
  },
  (layer, index) => {
    const p = store.get().polyrhythm;
    const src = layer === 'A' ? p.levelsA : p.levelsB;
    const next = [...src];
    next[index] = nextLevel(src[index] ?? 'normal');
    store.set({ polyrhythm: { ...p, ...(layer === 'A' ? { levelsA: next } : { levelsB: next }) } });
  },
  (err) => errorFloor.report(err),
  (beat, k) => {
    const s = store.get();
    const sub = patternFromSettings(s).subdivision;
    store.set({ subOff: toggleSub(s.subOff, s.beatsPerBar, sub, beat, k) });
  },
);
store.subscribe(() => viz.invalidate());
// Keep per-node level arrays sized to the ratio: growing adds default entries, shrinking trims.
store.subscribe((s, prev) => {
  const p = s.polyrhythm;
  const q = prev.polyrhythm;
  const patch: Partial<Settings['polyrhythm']> = {};
  if (p.a !== q.a && p.levelsA.length !== p.a) patch.levelsA = resizePolyLevels(p.levelsA, p.a);
  if (p.b !== q.b && p.levelsB.length !== p.b) patch.levelsB = resizePolyLevels(p.levelsB, p.b);
  if (Object.keys(patch).length > 0) store.set({ polyrhythm: { ...p, ...patch } });
});
store.subscribe((s) => {
  byId('stage').dataset.polyrhythm = String(s.polyrhythm.enabled);
});
byId('stage').dataset.polyrhythm = String(store.get().polyrhythm.enabled);

store.subscribe((s, prev) => {
  // Swap schedulers in place on the running context: no stop/start cycle, so nothing here
  // bypasses Transport's busy guard, resume() timeout or error toast, or needs a user gesture.
  if (s.polyrhythm.enabled !== prev.polyrhythm.enabled) engine.switchMode();
});

store.subscribe((s, prev) => {
  if (!engine.running && (s.targetBars !== prev.targetBars || s.loopCount !== prev.loopCount)) {
    showIdleBarCounter();
  }
});

const wakeLock = createWakeLock();

// A bar under the tempo controls that steps down one second at a time over the practice length,
// with a countdown readout and its own pause/stop controls (independent of the metronome
// itself: pausing or stopping the timer doesn't touch playback). A recursive setTimeout ticks
// once a second — corrected against actual elapsed wall-clock time so per-tick scheduling
// overhead can't accumulate into drift — and writes a single CSS custom property (--gone) that
// clip-path reads, plus the countdown text. No per-second DOM nodes, no work between ticks.
let practiceTick: ReturnType<typeof setTimeout> | undefined;
let practiceEndTimer: ReturnType<typeof setTimeout> | undefined;
let practiceTotalSeconds = 0;
// Seconds already elapsed from runs before the current one (0 unless resuming from a pause).
let practiceElapsedBeforeRun = 0;
let practiceRunStartedAt = 0;
let practicePaused = false;
// True only while the countdown has run out on its own (see finishPracticeTimer) — kept
// separate from practicePaused so a plain metronome stop/start (tapping the knob, etc.) doesn't
// look like "resume" and silently relaunch the timer. Only the Replay button clears it.
let practiceFinished = false;
const practiceTimerBar = byId('practiceTimerBar');
const practiceTimerButtons = byId('practiceTimerButtons');
const practiceFadeBar = byId('practiceFadeBar');
const practiceTimeLeft = byId('practiceTimeLeft');
const practicePauseBtn = byId<HTMLButtonElement>('practicePauseBtn');
const practiceResetBtn = byId<HTMLButtonElement>('practiceResetBtn');
const practiceDeleteBtn = byId<HTMLButtonElement>('practiceDeleteBtn');

function renderPracticeProgress(elapsedSeconds: number): void {
  practiceFadeBar.style.setProperty(
    '--gone',
    String(practiceProgressPercent(elapsedSeconds, practiceTotalSeconds)),
  );
  practiceTimeLeft.textContent = formatTimeLeft(elapsedSeconds, practiceTotalSeconds);
}

function renderPauseButton(): void {
  practicePauseBtn.classList.toggle('paused', practicePaused);
  practicePauseBtn.setAttribute(
    'aria-label',
    t(practicePaused ? 'practiceTimer.resumeAriaLabel' : 'practiceTimer.pauseAriaLabel'),
  );
}

function stopPracticeTimer(): void {
  clearTimeout(practiceTick);
  clearTimeout(practiceEndTimer);
  practiceTick = undefined;
  practiceEndTimer = undefined;
  practiceTotalSeconds = 0;
  practiceElapsedBeforeRun = 0;
  practicePaused = false;
  practiceFinished = false;
  practiceTimerBar.classList.add('is-off');
  practiceTimerButtons.classList.add('is-off');
  practiceFadeBar.style.setProperty('--gone', '0');
  practicePauseBtn.disabled = false;
  practiceResetBtn.disabled = false;
}

/** Countdown reached 0 on its own: unlike stopPracticeTimer, the bar and its buttons stay put
 *  instead of vanishing — pause button is disabled and reset button starts a fresh countdown. */
function finishPracticeTimer(): void {
  clearTimeout(practiceTick);
  clearTimeout(practiceEndTimer);
  practiceTick = undefined;
  practiceEndTimer = undefined;
  // Anchoring the next resume at 0 elapsed (not practiceTotalSeconds) means pressing reset
  // starts a fresh countdown instead of instantly hitting the end again.
  practiceElapsedBeforeRun = 0;
  practicePaused = true;
  practiceFinished = true;
  renderPracticeProgress(practiceTotalSeconds); // shows 0:00 / fully drained
  practicePauseBtn.disabled = true;
  practiceResetBtn.disabled = false;
}

/** (Re)starts the running countdown from practiceElapsedBeforeRun, whether this is a fresh
 *  session or a resume after a pause. */
function runPracticeCountdown(): void {
  practiceRunStartedAt = performance.now();
  const remainingSeconds = practiceTotalSeconds - practiceElapsedBeforeRun;

  const tick = (): void => {
    const elapsedMs = performance.now() - practiceRunStartedAt;
    const elapsedSeconds = Math.min(
      practiceTotalSeconds,
      practiceElapsedBeforeRun + Math.round(elapsedMs / 1000),
    );
    renderPracticeProgress(elapsedSeconds);
    if (elapsedSeconds < practiceTotalSeconds) {
      practiceTick = setTimeout(tick, 1000 - (elapsedMs % 1000));
    }
  };
  tick();

  practiceEndTimer = setTimeout(() => {
    finishPracticeTimer();
    // The session is over: stop the metronome, as the timer's hint promises. finishPracticeTimer
    // runs first, so onToggle sees a finished timer and leaves its replay state alone.
    if (engine.running) void transport.toggle();
    if (store.get().haptics && navigator.vibrate) navigator.vibrate([20, 40, 20]);
  }, remainingSeconds * 1000);
}

function startPracticeTimer(seconds: number): void {
  clearTimeout(practiceTick);
  clearTimeout(practiceEndTimer);
  if (seconds <= 0) {
    stopPracticeTimer();
    return;
  }
  practiceTotalSeconds = seconds;
  practiceElapsedBeforeRun = 0;
  practicePaused = false;
  practiceFinished = false;
  practiceTimerBar.classList.remove('is-off');
  practiceTimerButtons.classList.remove('is-off');
  practicePauseBtn.disabled = false;
  practiceResetBtn.disabled = false;
  renderPauseButton();
  renderPracticeProgress(0);
  runPracticeCountdown();
}

function pausePracticeTimer(): void {
  if (practicePaused || practiceTotalSeconds <= 0) return;
  clearTimeout(practiceTick);
  clearTimeout(practiceEndTimer);
  const elapsedMs = performance.now() - practiceRunStartedAt;
  practiceElapsedBeforeRun = Math.min(
    practiceTotalSeconds,
    practiceElapsedBeforeRun + Math.round(elapsedMs / 1000),
  );
  practicePaused = true;
  renderPracticeProgress(practiceElapsedBeforeRun);
  renderPauseButton();
}

function resumePracticeTimer(): void {
  if (!practicePaused) return;
  practicePaused = false;
  renderPauseButton();
  runPracticeCountdown();
}

/** The timer's Reset button (↻ icon): rewinds to the full configured length and either starts
 *  a fresh countdown (if timer is finished) or stops the current one and resets to start. */
function resetPracticeTimer(): void {
  clearTimeout(practiceTick);
  clearTimeout(practiceEndTimer);
  practiceElapsedBeforeRun = 0;
  practicePaused = false;
  practiceFinished = false;
  practicePauseBtn.disabled = false;
  practiceResetBtn.disabled = false;
  renderPracticeProgress(0);
  renderPauseButton();
  runPracticeCountdown();
}

// Pause button: pause/resume the metronome (and timer in lockstep).
// Proxies straight to the metronome's own toggle rather than calling pause/resumePracticeTimer
// itself: onToggle below already pauses/resumes the timer in lockstep with engine.running, so
// this keeps the timer's pause button and the metronome's play state as one single switch.
practicePauseBtn.addEventListener('click', () => {
  void transport.toggle();
});

// Reset button: rewind timer to the start and begin a fresh countdown (or restart if finished).
practiceResetBtn.addEventListener('click', () => {
  resetPracticeTimer();
  if (!engine.running) void transport.toggle();
});

mountDeleteConfirm(practiceDeleteBtn, () => {
  if (engine.running) void transport.toggle();
  stopPracticeTimer();
  store.set({ practiceSeconds: 0 });
});
// Loop pill's trash: turns the measure loop off; the metronome itself keeps playing.
mountDeleteConfirm(barCounterDeleteBtn, () => {
  store.set({ targetBars: 0 });
});

// Stop after an hour without input, so a forgotten metronome does not run (and keep the screen
// on) all night. A practice countdown that is still running is left to finish.
let lastInputMs = Date.now();
const noteInput = (): void => {
  lastInputMs = Date.now();
};
window.addEventListener('pointerdown', noteInput, true);
window.addEventListener('keydown', noteInput, true);
setInterval(() => {
  const counting = practiceTotalSeconds > 0 && !practicePaused && !practiceFinished;
  if (!engine.running || !store.get().autoStop || counting) return;
  if (!isIdleTooLong(lastInputMs, Date.now())) return;
  void transport.toggle();
  toast(t('toast.autoStopped'));
}, 30_000);

const transport = mountTransport({
  engine,
  onToggle: () => {
    noteInput();
    wakeLock.setActive(engine.running);
    knob.invalidate();
    viz.invalidate();
    drumEditor?.sync();
    drumStage?.invalidate();
    if (!engine.running) {
      // Stopping the metronome pauses the timer (keeping it on screen) rather than resetting
      // it — only the timer's own Stop/× buttons do that. Not when finished, though: the timer
      // is already at rest showing its replay button, and pausePracticeTimer would no-op
      // anyway (see its own guard) — this is just about not touching finished's own state.
      if (!practiceFinished) pausePracticeTimer();
      showIdleBarCounter();
      return;
    }
    // A finished timer stays exactly as it is — showing its replay button — no matter what the
    // metronome does. Only the replay button itself (see its own click handler) restarts it;
    // otherwise a plain knob tap to start playing again would silently relaunch the countdown.
    if (practiceFinished || drumming()) return;
    if (practicePaused) {
      // If elapsed is 0 the timer was reset (Stop button) — start fresh rather than resume.
      if (practiceElapsedBeforeRun === 0 && practiceTotalSeconds > 0) {
        startPracticeTimer(practiceTotalSeconds);
      } else {
        resumePracticeTimer();
      }
    } else {
      startPracticeTimer(store.get().practiceSeconds);
    }
  },
});

const knob = mountKnob(byId<HTMLCanvasElement>('knob'), {
  store,
  isRunning: () => engine.running,
  toggle: () => void transport.toggle(),
});
// Until the initial sounds finish loading (IndexedDB + decode for custom sounds can be slow on
// mobile), buffers are null and beats would play silently. Block the knob's center tap until
// they're ready.
knob.setDisabled(true);
void Promise.all([
  applySound('accent'),
  applySound('normal'),
  applyPolySound('polyA'),
  applyPolySound('polyB'),
]).finally(() => {
  knob.setDisabled(false);
});

// The Drums tab shows the loaded song, or a new one that is saved once something is written.
const showDrums = (): void => {
  const song = songs?.currentDrums();
  if (song) drumEditor?.show(song.name, song.drums, song.save);
};
mountVizSwitch({ store, enterDrums: showDrums, leaveDrums: () => drumEditor?.hide() });
mountControls({ store, toggle: transport.toggle });
mountSignatureDialog({ store });
mountPolyrhythmControls({ store });
mountBarCounterDialog({ store, toast });
mountTrainerDialog({ store, startBpm });
mountPracticeTimerDialog({
  store,
  // Only Start applies a new length: editing it in the dialog leaves a running timer alone.
  onStartPractice: () => {
    if (engine.running) {
      startPracticeTimer(store.get().practiceSeconds);
    } else {
      // Clear a finished timer first, or onToggle would keep it at rest instead of starting.
      stopPracticeTimer();
      void transport.toggle();
    }
  },
});
mountMenuDrawer({ store });
drumEditor = mountDrumEditor({
  store,
  engine,
  toggle: () => transport.toggle(),
  onLoadError: (error) => toast(format('toast.soundLoadError', { error })),
  storage,
  toast,
  library,
  sounds,
  previewSound,
  addSong: (name, part) => {
    const added = songs?.addImported(name, part);
    if (added) drumEditor?.open(added.name, added.drums, added.save);
    return Boolean(added);
  },
});
songs = mountSongs({
  store,
  storage,
  toast,
  beforeSongChange: flushPractice,
  openDrums: (name, drums, save) => drumEditor?.open(name, drums, save),
  onCurrentChange: () => {
    if (byId('stage').dataset.viz === 'drums') showDrums();
  },
});
drumStage = mountDrumStage({ store, engine, editor: drumEditor, storage });
mountPracticeLogView({
  getLog: () => {
    flushPractice();
    return practiceLog;
  },
  clear: () => {
    practiceLog = {};
    saveLog(storage, practiceLog);
  },
});
mountSoundDialog({ store, engine, sounds, library, previewSound, toast });
mountInfoButtons(showInfo);
mountClickFx();
applyTranslations();
fitColumnLabels();
// Inter loads asynchronously (font-display: swap): labels get measured against the fallback
// font first, and its metrics can be narrower, so a label that fit at startup can overflow
// once Inter actually swaps in. Re-check once web fonts have finished loading, and again on
// any resize that might cross the desktop breakpoint (the column width itself changes there).
// The knob's BPM readout and the visualiser's node labels are canvas text, so they also keep the
// fallback font until repainted — the knob repaints on its own invalidate(), but idle nodes come
// from the sprite cache, which must be force-cleared or they'd keep the fallback font's glyphs.
document.fonts?.ready.then(() => {
  fitColumnLabels();
  knob.invalidate();
  viz.invalidateSprites();
});
window.addEventListener('resize', () => fitColumnLabels());

if (new URLSearchParams(location.search).has('debug')) {
  mountDebugOverlay(byId('debug'), engine);
}

if ('__TAURI_INTERNALS__' in window) {
  // The desktop app is updated by installing a new one, not by a service worker.
  byId('updateBlock').hidden = true;
} else {
  const isRunning = () => engine.running;
  const onVisibilityChange = (listener: () => void) =>
    document.addEventListener('visibilitychange', listener);
  const reload = () => location.reload();
  const updates = createUpdateChecker({
    isVisible: () => !document.hidden,
    onVisibilityChange,
    isRunning,
    reload,
  });
  mountUpdateRow(updates, isRunning);
  const reloadWhenIdle = createPwaReloadHandler({
    isRunning,
    isHidden: () => document.hidden,
    onVisibilityChange,
    reload,
  });
  import('virtual:pwa-register')
    .then(({ registerSW }) =>
      registerSW({
        immediate: true,
        onRegisteredSW: (_url, registration) => {
          if (registration) updates.attach(registration);
        },
        onNeedReload: () => {
          updates.markReady();
          reloadWhenIdle();
        },
      }),
    )
    .catch(() => {
      // Offline support is a bonus; the app works without it.
    });
}

// The boot loader (inline styles in index.html, so it can paint before this bundle even
// finishes loading) has done its job once we get here — everything above has run
// synchronously, so the real UI is already in the DOM and ready to be shown. Hide it rather
// than removing it outright — it stays in the DOM so the title button below can bring it back
// as an on-demand preview.
const bootLoader = document.getElementById('bootLoader');
/** pointer-events must track visibility, not just sit at "none" forever: while the preview is
 *  actually showing it should behave like the real loading screen and block clicks on whatever
 *  is behind it (Settings, the knob, ...) — it was previously always pointer-events: none, so
 *  the real buttons underneath stayed clickable right through it.
 *  Also toggles the "is-hidden" class (see index.html), which pauses the knob's spin and beat
 *  animations — opacity: 0 alone doesn't stop a running CSS animation,
 *  so without this they'd keep ticking in the background for the entire life of the tab, never
 *  actually visible again unless the preview is reopened. */
function setBootLoaderHidden(hidden: boolean): void {
  if (!bootLoader) return;
  bootLoader.style.opacity = hidden ? '0' : '1';
  bootLoader.style.pointerEvents = hidden ? 'none' : 'auto';
  bootLoader.classList.toggle('is-hidden', hidden);
}
setBootLoaderHidden(true);
// A signal the index.html boot-failure script can check that isn't the loader's own opacity —
// that gets set back to '1' every time the dial hub below reopens it as a preview, which
// would otherwise make a later, unrelated window error look exactly like a failed boot.
document.documentElement.dataset.booted = 'true';

// A small surprise: tapping the dark metal hub at the centre of the circular visualiser replays
// the boot loading screen. It stays open until closed (no auto-hide timer): a tap anywhere
// outside the knob closes it.
let bootPreviewShowing = false;
function closeBootPreview(): void {
  if (!bootLoader || !bootPreviewShowing) return;
  bootPreviewShowing = false;
  setBootLoaderHidden(true);
  setBootPlaying(false); // back to the same at-rest state next time, and the loop stopped
}
dialHub.addEventListener('click', () => {
  if (!bootLoader || bootPreviewShowing) return;
  bootPreviewShowing = true;
  setBootLoaderHidden(false);
});
bootLoader?.addEventListener('click', (e) => {
  if (!(e.target instanceof Element && e.target.closest('.boot-knob'))) closeBootPreview();
});
// The title is part of the menu control: tapping it opens the menu, like the ☰ beside it.
byId('titleBtn').addEventListener('click', () => byId('menuBtn').click());

// Tapping the boot-knob mirrors the real knob's tap-to-start/stop: the beat circle appears
// around it and spins, and the knob pulses, only while "playing."
// While "playing" it also loops the 140 BPM easter-egg track (public/boot-loop.mp3),
// fetched and decoded only on the first tap and played through its own throwaway AudioContext so
// the metronome engine is never touched.
//
// Everything visual is locked to that track: index.html's --beat is 60s / 140, every CSS animation
// is a whole number of beats, and the knob's pin is steered (below) to point straight up on
// beats 1, 5, 9... of the loop.
const BOOT_BPM = 140;
const BOOT_BEAT = 60 / BOOT_BPM;
let bootLoopCtx: AudioContext | null = null;
let bootLoopSource: AudioBufferSourceNode | null = null;
let bootLoopBuffer: Promise<AudioBuffer> | null = null;
let bootSeamTimer = 0;
let bootSpinRamp = 0;
let bootSpinLock = 0;

function stopBootLoop(): void {
  try {
    bootLoopSource?.stop();
  } catch {
    // Already stopped.
  }
  bootLoopSource = null;
  window.clearTimeout(bootSeamTimer);
  cancelAnimationFrame(bootSpinLock);
  // Release the audio output: a second context left running can get in the way of the
  // metronome's own resume() on Android. startBootLoop() resumes it.
  bootLoopCtx?.suspend().catch(() => {});
}

async function startBootLoop(): Promise<void> {
  try {
    bootLoopCtx ??= new AudioContext();
    const ctx = bootLoopCtx;
    void ctx.resume();
    bootLoopBuffer ??= fetch(`${import.meta.env.BASE_URL}boot-loop.mp3`)
      .then((res) => res.arrayBuffer())
      .then((bytes) => ctx.decodeAudioData(bytes));
    const buffer = await bootLoopBuffer;
    // Stopped (or the screen closed) while it was still loading.
    if (!bootLoader?.classList.contains('boot-playing')) return;
    stopBootLoop();
    void ctx.resume();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    // The track is mastered loud; 70% keeps a surprise tap from startling anyone.
    const gain = ctx.createGain();
    gain.gain.value = 0.7;
    source.connect(gain).connect(ctx.destination);
    // Started at a known audio-clock time, so the visuals can be phase-locked to it.
    const startAt = ctx.currentTime + 0.05;
    source.start(startAt);
    bootLoopSource = source;
    const latency = Math.min(0.3, (ctx.baseLatency || 0) + (ctx.outputLatency || 0));
    const loopLength = buffer.duration;
    // .boot-synced starts every beat-based CSS animation, when the first beat is heard.
    window.setTimeout(
      () => {
        if (bootLoopSource === source) bootLoader?.classList.add('boot-synced');
      },
      (startAt - ctx.currentTime + latency) * 1000,
    );
    lockBootSpin(
      () => (((ctx.currentTime - latency - startAt) % loopLength) + loopLength) % loopLength,
    );
    keepBootBeatOnTheGrid(ctx, source, startAt, loopLength, latency);
  } catch {
    // The loop is a bonus; the animation works without it. Retry the load on the next tap.
    bootLoopBuffer = null;
    if (bootLoader?.classList.contains('boot-playing')) bootLoader.classList.add('boot-synced');
  }
}

/** The track is not a whole number of beats long, so at every loop restart the free-running
 *  beat animations are a little ahead of the music. Shifts them back by that remainder then
 *  (tens of milliseconds, invisible), keeping the pulse and branches on the beat indefinitely.
 *  The spinning knob is steered separately by lockBootSpin. */
function keepBootBeatOnTheGrid(
  ctx: AudioContext,
  source: AudioBufferSourceNode,
  startAt: number,
  loopLength: number,
  latency: number,
): void {
  const remainder = loopLength - Math.round(loopLength / BOOT_BEAT) * BOOT_BEAT;
  if (Math.abs(remainder) < 0.001) return;
  const spin = bootSpinAnimation();
  const schedule = (loop: number): void => {
    const wait = startAt + loop * loopLength + latency - ctx.currentTime;
    bootSeamTimer = window.setTimeout(
      () => {
        if (bootLoopSource !== source) return;
        for (const a of bootLoader?.getAnimations({ subtree: true }) ?? []) {
          if (a === spin || !(a instanceof CSSAnimation) || a.currentTime === null) continue;
          a.currentTime = Number(a.currentTime) - remainder * 1000 * a.playbackRate;
        }
        schedule(loop + 1);
      },
      Math.max(0, wait * 1000),
    );
  };
  schedule(1);
}

// The knob turns lazily at rest (20 beats a turn) and eases up to one turn per 4 beats (5x) while
// it plays. The CSS animation's playbackRate carries the change, so the angle never jumps.
const BOOT_SPIN_PLAYING_RATE = 5;
const BOOT_SPIN_RAMP_MS = 900;

function bootSpinAnimation(): Animation | undefined {
  return document
    .querySelector('.boot-knob-spin')
    ?.getAnimations?.()
    .find((a) => a.effect !== null);
}

function rampBootSpin(target: number): void {
  const spin = bootSpinAnimation();
  if (!spin) return;
  cancelAnimationFrame(bootSpinRamp);
  const from = spin.playbackRate;
  const t0 = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, (now - t0) / BOOT_SPIN_RAMP_MS);
    const eased = t * t * (3 - 2 * t);
    spin.playbackRate = from + (target - from) * eased;
    if (t < 1) bootSpinRamp = requestAnimationFrame(step);
  };
  bootSpinRamp = requestAnimationFrame(step);
}

/** Steers the knob so its pin points straight up on beats 1, 5, 9... of the loop (one turn per
 *  4 beats). A proportional controller on the playback rate: the angle error decays smoothly in
 *  about a second and a half, with the speed never straying more than 40% from nominal. */
function lockBootSpin(loopTime: () => number): void {
  const spin = bootSpinAnimation();
  if (!spin) return;
  cancelAnimationFrame(bootSpinRamp);
  cancelAnimationFrame(bootSpinLock);
  const turnMs = Number(spin.effect?.getTiming().duration);
  let rate = spin.playbackRate;
  let last = performance.now();
  const step = (now: number): void => {
    if (!bootLoader?.classList.contains('boot-playing')) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const want = (loopTime() / (4 * BOOT_BEAT)) % 1;
    const have = (Number(spin.currentTime) % turnMs) / turnMs;
    let error = want - have;
    error -= Math.round(error);
    const target = BOOT_SPIN_PLAYING_RATE * (1 + Math.max(-0.4, Math.min(0.4, 3 * error)));
    const maxStep = 8 * dt; // rate units per second: the hand-over from the slow idle spin
    rate += Math.max(-maxStep, Math.min(maxStep, target - rate));
    spin.playbackRate = rate;
    bootSpinLock = requestAnimationFrame(step);
  };
  bootSpinLock = requestAnimationFrame(step);
}

// The branch drawing is a lazy chunk: nothing of it exists until the knob is first tapped.
let bootBranches: Promise<{ reset(): void } | null> | null = null;

function startBootBranches(): void {
  bootBranches ??= import('./ui/bootBranches')
    .then(({ createBootBranches }) => {
      const svg = document.getElementById('bootBranches');
      const knob = document.querySelector<HTMLElement>('.boot-knob');
      return svg instanceof SVGSVGElement && knob ? createBootBranches(svg, knob) : null;
    })
    .catch(() => null);
  void bootBranches.then((b) => {
    if (bootLoader?.classList.contains('boot-playing')) b?.reset();
  });
}

function setBootPlaying(playing: boolean): void {
  bootLoader?.classList.toggle('boot-playing', playing);
  if (!playing) bootLoader?.classList.remove('boot-synced');
  cancelAnimationFrame(bootSpinLock);
  rampBootSpin(playing ? BOOT_SPIN_PLAYING_RATE : 1);
  if (playing) {
    void startBootLoop();
    startBootBranches();
  } else {
    stopBootLoop();
  }
}

document.querySelector('.boot-knob')?.addEventListener('click', () => {
  setBootPlaying(!bootLoader?.classList.contains('boot-playing'));
});
