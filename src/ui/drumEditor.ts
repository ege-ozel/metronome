import type { AudioEngine } from '../engine/audioEngine';
import { type DrumHit, drumHits } from '../engine/drumPlayer';
import type { BeatEvent } from '../engine/scheduler';
import { clampBpm, swungPosition } from '../engine/timing';
import { format, t } from '../i18n/i18n';
import { DetectError, detectDrums } from '../sounds/drumDetect';
import type { SoundLibrary } from '../sounds/soundLibrary';
import type { SoundStore } from '../sounds/soundStore';
import { BUILTIN_SOUNDS } from '../sounds/synth';
import { TrackStore } from '../sounds/trackStore';
import { loadDrumClick, loadDrumLock, saveDrumClick, saveDrumLock } from '../state/drumChoices';
import { DRUM_EXAMPLES, type RhythmGroup } from '../state/drumExamples';
import { type DrumLoop, loadLoops, loopSection, putLoop, saveLoops } from '../state/drumLoops';
import {
  applyRhythm,
  type BeatRange,
  barLayout,
  barPosition,
  DEFAULT_DRUM_SOUNDS,
  type DrumSection,
  type Drums,
  emptySection,
  groupsOf,
  hasHits,
  type KitId,
  kitOf,
  LANES,
  type Lane,
  laneSound,
  loopBeat,
  MAX_LANE_NAME,
  MAX_REPEAT,
  MAX_SECTION_NAME,
  MAX_SECTIONS,
  meterOf,
  moveSection,
  nextBars,
  paintStep,
  type SectionMeter,
  setKit,
  setLaneName,
  setLaneSound,
  songBarOf,
  stepsPerBar,
  stepValue,
  strokeValue,
  tapBeat,
  usedLanes,
} from '../state/drums';
import { type MeterChange, meterChange, rhythmFor } from '../state/meterChange';
import { type MidiDrums, MidiError, midiDrums } from '../state/midiImport';
import type { Settings } from '../state/settings';
import type { Store } from '../state/store';
import { MAX_TRACK_TEXT, patternOrigin, startsSong } from '../state/track';
import { mountDeleteConfirm } from './deleteConfirm';
import { byId, closeOnBackdropClick } from './dom';
import { BPM_HOLD_INTERVAL, mountHoldRepeat } from './holdRepeat';
import { openChoicePicker, type PickerChoice } from './soundPicker';
import type { PreviewSound } from './soundPreview';

const SVG = 'http://www.w3.org/2000/svg';
/** How long a finger rests on a section block before it can be dragged. */
const HOLD_MS = 300;
/** Movement below this is still a tap. */
const DRAG_PIXELS = 6;
const RHYTHM_GROUPS: readonly RhythmGroup[] = [
  'basic',
  'aksak',
  'odd',
  'metal',
  'jazz',
  'funkLatin',
];

/** The signatures offered for a section; aksak ones carry their grouping. */
const METERS: readonly SectionMeter[] = [
  { beatsPerBar: 2, beatUnit: 4 },
  { beatsPerBar: 3, beatUnit: 4 },
  { beatsPerBar: 4, beatUnit: 4 },
  { beatsPerBar: 5, beatUnit: 4 },
  { beatsPerBar: 7, beatUnit: 4 },
  { beatsPerBar: 5, beatUnit: 8, groups: [3, 2] },
  { beatsPerBar: 5, beatUnit: 8, groups: [2, 3] },
  { beatsPerBar: 6, beatUnit: 8 },
  { beatsPerBar: 7, beatUnit: 8, groups: [2, 2, 3] },
  { beatsPerBar: 7, beatUnit: 8, groups: [3, 2, 2] },
  { beatsPerBar: 9, beatUnit: 8, groups: [2, 2, 2, 3] },
  { beatsPerBar: 9, beatUnit: 8 },
  { beatsPerBar: 10, beatUnit: 8, groups: [3, 2, 2, 3] },
  { beatsPerBar: 12, beatUnit: 8 },
];

/** The signature of a rhythm saved before rhythms kept their own. */
const meterForSteps = (steps: number): SectionMeter =>
  steps % 4 === 0
    ? { beatsPerBar: steps / 4, beatUnit: 4 }
    : steps % 2 === 0
      ? { beatsPerBar: steps / 2, beatUnit: 8 }
      : { beatsPerBar: steps, beatUnit: 16 };

/** Rows from top to bottom: as on a drum machine, cymbals above and kick at the bottom. */
const ROWS: readonly Lane[] = [...LANES].reverse();
/** Far above any drum part; a bigger file is not one. */
const MAX_MIDI_BYTES = 1_000_000;
/** A minute of uncompressed stereo is about 17 MB. */
const MAX_AUDIO_BYTES = 30_000_000;
/** A whole song: ten minutes, which as CD-quality WAV is about this much. */
const MAX_TRACK_BYTES = 100_000_000;
const MAX_TRACK_SECONDS = 600;
/** Time for the last hits to ring out before the transport stops after the song's end. */
const TAIL_SECONDS = 0.4;

export interface DrumView {
  section: DrumSection;
  pass: number;
  bar: number;
  /** Null when the song has a single section. */
  nextName: string | null;
  /** Drums written anywhere in the song, so the figure keeps one size. */
  songLanes: readonly Lane[];
  /** No step written yet. */
  empty: boolean;
  stepsPerBar: number;
  beatsPerBar: number;
  beatUnit: number;
  /** Accent groups of the bar, in beats. */
  groups: readonly number[];
  /** False when `barIndex` is outside the song. */
  playing: boolean;
}

export interface DrumEditor {
  /** True on the Drums tab and while the editor is open: the transport then plays the drums. */
  isOpen(): boolean;
  /** False until a step is written; the transport then stays a plain metronome. */
  hasDrums(): boolean;
  /** The one tempo the track in use is heard at; undefined with no track. */
  trackBpm(): number | undefined;
  open(name: string, drums: Drums | undefined, save: (drums: Drums) => void): void;
  /** Puts a song's drums on the Drums tab. */
  show(name: string, drums: Drums | undefined, save: (drums: Drums) => void): void;
  /** Leaves the Drums tab. */
  hide(): void;
  /** Opens the editor for the song on the Drums tab. */
  edit(): void;
  /** What the rings show at `barIndex`: the first section before the start and after the end. */
  view(barIndex: number): DrumView | null;
  /** The song's own name for a drum, or its usual one. */
  laneName(lane: Lane): string;
  repeatSongOn(): boolean;
  toggleRepeatSong(): void;
  toggleClick(): void;
  /** Called when the drums or a playback switch change. */
  onChange(listener: () => void): void;
  /** What to say on screen about the song's track; null when it has none. */
  trackText(): string | null;
  /** Null past the end of the song, or when the drums are not active. */
  positionAt(barIndex: number): ReturnType<typeof barPosition>;
  /** The signature of the section heard in that bar, when it has one of its own. */
  meterAt(barIndex: number): SectionMeter | null;
  clickOn(): boolean;
  hits(beat: BeatEvent): DrumHit[];
  /** The song's own signature was changed from `before`: says what that did to the drums shown. */
  songMeterChanged(before: SectionMeter): void;
  /** The transport started or stopped. */
  sync(): void;
}

export function mountDrumEditor({
  store,
  engine,
  toggle,
  onLoadError,
  storage,
  toast,
  library: soundLibrary,
  sounds,
  previewSound,
  addSong,
  onHeardBar,
}: {
  store: Store<Settings>;
  engine: AudioEngine;
  toggle: () => Promise<void>;
  onLoadError: (message: string) => void;
  storage: Storage | undefined;
  toast: (message: string) => void;
  library: SoundLibrary;
  sounds: SoundStore;
  previewSound: PreviewSound;
  /** Makes a song of an imported drum part and opens it here; false when there is no room. */
  addSong: (name: string, part: MidiDrums) => boolean;
  /** Bar `barIndex` is being heard while the editor is open; called on every frame of it. */
  onHeardBar: (barIndex: number) => void;
}): DrumEditor {
  const dialog = byId<HTMLDialogElement>('drumDialog');
  const title = byId('drumTitle');
  const chips = byId('drumSections');
  const grid = byId('drumGrid');
  const nameInput = byId<HTMLInputElement>('drumSectionName');
  const barsButton = byId<HTMLButtonElement>('drumBarsBtn');
  const repeatText = byId('drumRepeat');
  const barSwitch = byId('drumBarSwitch');
  /** One button per bar of the shown section. */
  const renderBarSwitch = (bars: number): void => {
    barSwitch.hidden = bars === 1;
    if (barSwitch.childElementCount !== bars) {
      barSwitch.replaceChildren(
        ...Array.from({ length: bars }, (_, i) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'chip';
          button.dataset.bar = String(i);
          button.textContent = String(i + 1);
          return button;
        }),
      );
    }
    for (const button of barSwitch.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.bar) === shownBar));
    }
  };
  const loopButton = byId<HTMLButtonElement>('drumLoopBtn');
  const repeatSongButton = byId<HTMLButtonElement>('drumSongRepeatBtn');
  const clickButton = byId<HTMLButtonElement>('drumClickBtn');
  const playButton = byId<HTMLButtonElement>('drumPlayBtn');
  const bpmText = byId('drumBpm');
  const library = byId('drumLibrary');
  const libraryList = byId('drumLibraryList');
  const libraryButton = byId<HTMLButtonElement>('drumLoopAddBtn');
  const exampleList = byId('drumExampleList');
  const beatRow = byId('drumBeats');
  const kitButtons = [...byId('drumKits').querySelectorAll<HTMLButtonElement>('button')];
  for (const button of kitButtons) {
    button.addEventListener('click', () => {
      setKit(drums, button.dataset.kit as KitId);
      save(drums);
      loadKit();
      render();
      changed();
    });
  }
  // Read once: the source button swaps its icon while it asks for confirmation.
  const trashIcon = byId('drumDeleteBtn').innerHTML;
  let loops = loadLoops(storage);

  let drums: Drums = { sections: [] };
  let save: (drums: Drums) => void = () => {};
  let songName = '';
  let selected = 0;
  let shownBar = 0;
  let loop = false;
  /** Beats of the shown section being repeated; null when none are picked. */
  let range: BeatRange | null = null;
  /** Bars added to the transport's count, so the song continues where an editor loop left it. */
  let shift = 0;
  let repeatSong = false;
  let click = loadDrumClick(storage);
  /** The view follows the playing section until the user picks one themselves. */
  let follow = false;
  let frame = 0;
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let litColumn = -1;
  /** The Drums tab is showing. */
  let onStage = false;
  const listeners: (() => void)[] = [];
  const changed = (): void => {
    for (const listener of listeners) listener();
  };
  const active = (): boolean => onStage || dialog.open;

  const section = (): DrumSection => drums.sections[selected] as DrumSection;
  const meter = (of: DrumSection = section()): SectionMeter => meterOf(of, store.get());
  /** What the shown section was before a rhythm was picked for it. */
  let undo: { index: number; before: DrumSection } | null = null;
  /** What the last change of signature did, until something else is done. */
  let note: { of: DrumSection; meter: SectionMeter; change: MeterChange } | null = null;
  const noteText = byId('drumMeterText');
  const noteRhythm = byId<HTMLButtonElement>('drumMeterRhythm');
  const meterSelect = byId<HTMLSelectElement>('drumMeter');
  // The choices open in the app's own sheet: a phone's native list has no way out but Back.
  const meterButton = byId<HTMLButtonElement>('drumMeterBtn');
  const meterDialog = byId<HTMLDialogElement>('drumMeterDialog');
  const meterOptions = byId('drumMeterOptions');
  const importDialog = byId<HTMLDialogElement>('drumImportDialog');
  const midiBars = [...byId('drumMidiBars').querySelectorAll<HTMLButtonElement>('button')];
  const undoButton = byId<HTMLButtonElement>('drumUndoBtn');
  const brushButtons = [
    ...byId('drumBrush').querySelectorAll<HTMLButtonElement>('button[data-brush]'),
  ];
  const lockButton = byId<HTMLButtonElement>('drumLockBtn');
  /** The squares can be neither written nor erased, and a swipe over them scrolls. */
  let locked = loadDrumLock(storage, window.matchMedia('(pointer: coarse)').matches);
  /** What a stroke writes: 1 normal, 2 accent, 3 ghost, 0 erases. */
  let brush = 1;
  let stroke: {
    first: HTMLElement;
    lane: Lane;
    value: number;
    pointerId: number;
    x: number;
    y: number;
    painted: boolean;
    /** The step the pointer was last on. */
    last: number;
  } | null = null;
  let drag: {
    index: number;
    pointerId: number;
    x: number;
    y: number;
    touch: boolean;
    dragging: boolean;
    moved: boolean;
    hold: ReturnType<typeof setTimeout> | undefined;
  } | null = null;
  /** True for the click that follows a drag, which must not be taken as a tap. */
  let dragged = false;

  /** What each lane has, or is loading. */
  const kit: Partial<Record<Lane, string>> = {};

  const tracks = new TrackStore();
  /** The decoded track of the shown song, and which one it is. */
  let trackAudio: { id: string; buffer: AudioBuffer } | null = null;
  /** When the song last began, on the audio clock: a track still decoding then joins there. */
  let songStartedAt: number | null = null;
  let patternMuted = false;
  let trackMuted = false;

  const loadTrack = (): void => {
    const wanted = drums.track?.id;
    if (trackAudio?.id === wanted) return;
    trackAudio = null;
    if (!wanted) return;
    void tracks
      .get(wanted)
      .then(async (bytes) => {
        if (!bytes) throw new Error('missing');
        const buffer = await engine.ctx.decodeAudioData(bytes);
        // Another song may have been opened while this one was decoding.
        if (drums.track?.id !== wanted) return;
        trackAudio = { id: wanted, buffer };
        if (engine.running && songStartedAt !== null && !looping() && !offTempo()) {
          const now = engine.ctx.currentTime;
          const late = Math.max(0, now - songStartedAt);
          if (late < buffer.duration) {
            engine.playTrack(buffer, Math.max(now, songStartedAt), late);
          }
        }
        renderTrack();
        changed();
      })
      .catch(() => {
        if (drums.track?.id === wanted) toast(t('drums.trackMissing'));
      });
  };

  /** The track cannot be stretched, so it only plays at the tempo it was added at. */
  const offTempo = (): boolean => !!drums.track && drums.track.bpm !== store.get().bpm;

  const trackText = (): string | null => {
    const { track } = drums;
    if (!track) return null;
    const origin = patternOrigin(drums);
    return [
      track.name,
      track.note,
      origin && t(origin === 'detected' ? 'drums.originDetected' : 'drums.originEdited'),
      trackAudio?.id !== track.id && t('drums.trackLoading'),
      offTempo() && format('drums.trackTempo', { bpm: track.bpm }),
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const trackInput = byId<HTMLInputElement>('drumTrackInput');
  const trackNote = byId<HTMLInputElement>('drumTrackNote');
  const trackAdd = byId<HTMLButtonElement>('drumTrackBtn');
  const trackRemove = byId<HTMLButtonElement>('drumTrackRemoveBtn');
  const trackMute = byId<HTMLButtonElement>('drumTrackMuteBtn');
  const patternMute = byId<HTMLButtonElement>('drumPatternMuteBtn');

  function renderTrack(): void {
    const { track } = drums;
    trackAdd.hidden = !!track;
    byId('drumTrackRow').hidden = !track;
    byId('drumTrackText').textContent = trackText() ?? '';
    if (document.activeElement !== trackNote) trackNote.value = track?.note ?? '';
    trackNote.placeholder = t('drums.trackNoteHint');
    trackMute.setAttribute('aria-pressed', String(trackMuted));
    patternMute.setAttribute('aria-pressed', String(patternMuted));
  }

  const addTrack = async (file: File): Promise<void> => {
    // The song the file was picked for, even if another is opened meanwhile.
    const [own, keep] = [drums, save];
    const id = `track:${crypto.randomUUID()}`;
    try {
      if (file.size > MAX_TRACK_BYTES) throw new DetectError('tooLong');
      const bytes = await file.arrayBuffer();
      const buffer = await engine.ctx.decodeAudioData(bytes.slice(0));
      if (buffer.duration > MAX_TRACK_SECONDS) throw new DetectError('tooLong');
      await tracks.put(id, bytes).catch(() => {
        throw new Error('store');
      });
      // Asks the browser not to clear it on its own when space runs short.
      void navigator.storage?.persist?.().catch(() => {});
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, MAX_TRACK_TEXT);
      own.track = { id, name, note: '', bpm: store.get().bpm };
      keep(own);
      if (own !== drums) return;
      trackAudio = { id, buffer };
      render();
      changed();
    } catch (error) {
      if (error instanceof DetectError) toast(t('drums.trackTooLong'));
      else if (error instanceof Error && error.message === 'store') toast(t('drums.trackNotSaved'));
      else toast(t('drums.audioInvalid'));
    }
  };

  trackAdd.addEventListener('click', () => trackInput.click());
  trackInput.addEventListener('change', () => {
    const file = trackInput.files?.[0];
    trackInput.value = '';
    if (file) void addTrack(file);
  });
  trackNote.maxLength = MAX_TRACK_TEXT;
  trackNote.addEventListener('input', () => {
    if (!drums.track) return;
    drums.track.note = trackNote.value;
    save(drums);
    renderTrack();
    changed();
  });
  mountDeleteConfirm(trackRemove, () => {
    const id = drums.track?.id;
    if (!id) return;
    engine.stopTrack();
    trackAudio = null;
    delete drums.track;
    // A copy of the song may still name the file; losing that is the smaller harm.
    void tracks.remove(id).catch(() => {});
    save(drums);
    render();
    changed();
  });
  trackMute.addEventListener('click', () => {
    trackMuted = !trackMuted;
    engine.setTrackMuted(trackMuted);
    renderTrack();
  });
  patternMute.addEventListener('click', () => {
    patternMuted = !patternMuted;
    renderTrack();
  });

  /** Loads the song's sounds. A sound this device does not have plays as the 808 one; the song
   *  keeps its choice. */
  const loadKit = (): void => {
    for (const lane of LANES) {
      const id = laneSound(drums, lane);
      if (kit[lane] === id) continue;
      kit[lane] = id;
      void soundLibrary
        .resolve(id, DEFAULT_DRUM_SOUNDS[lane])
        .then(({ pcm, error }) => {
          if (kit[lane] !== id) return;
          engine.setDrum(lane, pcm);
          if (error) onLoadError(error);
        })
        .catch((error: unknown) => {
          delete kit[lane];
          onLoadError(error instanceof Error ? error.message : String(error));
        });
    }
  };

  const laneName = (lane: Lane): string => drums.names?.[lane] ?? t(`drums.lane.${lane}`);

  /** The drum's name, above its sounds; saved as it is typed, however the list is closed. */
  const nameField = (lane: Lane): HTMLInputElement => {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'preset-save-input drum-name-input';
    input.autocomplete = 'off';
    input.maxLength = MAX_LANE_NAME;
    input.value = drums.names?.[lane] ?? '';
    input.placeholder = t(`drums.lane.${lane}`);
    input.setAttribute('aria-label', t('drums.laneName'));
    input.addEventListener('input', () => {
      setLaneName(drums, lane, input.value);
      save(drums);
      render();
    });
    return input;
  };

  const pickSound = async (lane: Lane): Promise<void> => {
    const uploaded = await sounds.list().catch(() => []);
    const current = laneSound(drums, lane);
    const choice = (id: string, name: string, heading: string): PickerChoice => ({
      name,
      heading,
      selected: id === current,
      choose: () => {
        setLaneSound(drums, lane, id);
        save(drums);
        loadKit();
        render();
        changed();
      },
      preview: () => previewSound(id),
    });
    const choices = [
      ...uploaded.map((sound) => choice(sound.id, sound.name, t('soundGroup.yours'))),
      // The drum kits first: they are what a drum lane most likely wants.
      ...(['drumMachine', 'drums', 'woodblock', 'clock', 'builtin'] as const).flatMap((group) =>
        Object.entries(BUILTIN_SOUNDS)
          .filter(([, sound]) => sound.group === group)
          .map(([id, sound]) =>
            choice(
              id,
              sound.name,
              t(group === 'builtin' ? 'soundGroup.builtin' : `soundGroup.${group}`),
            ),
          ),
      ),
    ];
    openChoicePicker(laneName(lane), choices, undefined, nameField(lane));
  };

  // The editor's loops belong to the editor: the rings always play the song.
  const looping = (): boolean => dialog.open && (loop || range !== null);

  /** What sounds on a beat of the transport: the section, its bar and the beat in that bar. */
  const spot = (barIndex: number, beatInBar: number) => {
    if (!active() || barIndex < 0) return null;
    if (dialog.open && range) {
      const { beatsPerBar } = meter();
      const beat = loopBeat(range, barIndex * beatsPerBar + beatInBar);
      const bar = Math.floor(beat / beatsPerBar);
      return { section: selected, pass: 0, bar, beat: beat % beatsPerBar };
    }
    const at = barPosition(drums, looping() ? barIndex : barIndex + shift, {
      repeat: repeatSong,
      loop: looping() ? selected : undefined,
    });
    return at && { ...at, beat: beatInBar };
  };
  const positionAt = (barIndex: number) => spot(barIndex, 0);

  /** The song goes on from the section an editor loop was repeating. */
  const continueFromLoop = (): void => {
    if (!engine.running) return;
    const now = engine.timeline.beatAt(engine.heardTime(store.get().syncOffsetMs));
    if (!now || now.barIndex < 0) return;
    const own = section();
    const { beatsPerBar } = meter();
    const bar = range
      ? Math.floor(loopBeat(range, now.barIndex * beatsPerBar + now.beatInBar) / beatsPerBar)
      : now.barIndex % (own.bars * own.repeat);
    shift = songBarOf(drums, selected, bar) - now.barIndex;
  };
  const leaveLoop = (): void => {
    if (looping()) continueFromLoop();
  };
  const leaveClosedLoop = (): void => {
    if (loop || range) continueFromLoop();
  };

  const clearRange = (): void => {
    if (!range) return;
    if (!loop) leaveLoop();
    range = null;
  };

  const load = (name: string, existing: Drums | undefined, onSave: (d: Drums) => void): void => {
    songName = name;
    save = onSave;
    drums = existing
      ? structuredClone(existing)
      : { sections: [emptySection(format('drums.section', { n: 1 }))] };
    undo = null;
    note = null;
    selected = 0;
    shownBar = 0;
    loop = false;
    range = null;
    shift = 0;
    showLibrary(false);
    loadKit();
    loadTrack();
    changed();
    render();
  };

  /** Says what was made of a file, once it is a song. */
  const addImported = (file: File, part: MidiDrums, done: string): void => {
    const name = file.name.replace(/\.[^.]+$/, '').trim() || 'Drums';
    if (!addSong(name, part)) return;
    const notes = [format(done, { name, bpm: part.bpm })];
    if (part.skippedNotes) notes.push(format('drums.midiSkipped', { n: part.skippedNotes }));
    if (part.droppedBars) notes.push(format('drums.midiDropped', { n: part.droppedBars }));
    toast(notes.join(' '));
  };

  const detectFile = async (file: File): Promise<void> => {
    showLibrary(false);
    toast(t('drums.audioWorking'));
    let part: MidiDrums;
    try {
      if (file.size > MAX_AUDIO_BYTES) throw new DetectError('tooLong');
      const audio = await engine.ctx.decodeAudioData(await file.arrayBuffer());
      const mono = new Float32Array(audio.length);
      for (let c = 0; c < audio.numberOfChannels; c++) {
        const channel = audio.getChannelData(c);
        for (let i = 0; i < mono.length; i++) {
          mono[i] = (mono[i] as number) + (channel[i] as number) / audio.numberOfChannels;
        }
      }
      // Let the message above reach the screen before the work blocks it.
      await new Promise((resolve) => setTimeout(resolve, 50));
      part = detectDrums(mono, audio.sampleRate, file.name, (n) => format('drums.section', { n }));
    } catch (error) {
      const reason = error instanceof DetectError ? error.reason : 'invalid';
      const messages = {
        invalid: 'drums.audioInvalid',
        noDrums: 'drums.audioNoDrums',
        tooLong: 'drums.audioTooLong',
      } as const;
      toast(t(messages[reason]));
      return;
    }
    addImported(file, part, 'drums.audioDone');
  };

  const importFile = async (file: File): Promise<void> => {
    showLibrary(false);
    let part: MidiDrums;
    try {
      if (file.size > MAX_MIDI_BYTES) throw new MidiError('invalid');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pressed = midiBars.find((b) => b.getAttribute('aria-pressed') === 'true');
      const barsEach = Number(pressed?.dataset.bars) || 1;
      const keepLead = byId<HTMLInputElement>('drumMidiLead').checked;
      part = midiDrums(bytes, (n) => format('drums.section', { n }), barsEach, keepLead);
    } catch (error) {
      const empty = error instanceof MidiError && error.reason === 'noDrums';
      toast(t(empty ? 'drums.midiNoDrums' : 'drums.midiInvalid'));
      return;
    }
    addImported(file, part, 'drums.midiDone');
  };

  const showDialog = (): void => {
    if (dialog.open) return;
    follow = engine.running;
    dialog.showModal();
    render();
    sync();
  };

  const change = (): void => {
    note = null;
    save(drums);
    render();
    changed();
  };

  const cell = (lane: Lane, step: number): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'drum-cell';
    el.dataset.lane = lane;
    el.dataset.step = String(step);
    if (locked) el.setAttribute('aria-disabled', 'true');
    const beat = Math.floor(step / Math.max(1, 16 / meter().beatUnit));
    el.classList.toggle('is-out', range !== null && (beat < range.from || beat > range.to));
    paint(el, lane, step);
    return el;
  };

  const paint = (el: HTMLElement, lane: Lane, step: number): void => {
    const value = stepValue(section().lanes[lane], step);
    el.dataset.value = String(value);
    el.setAttribute('aria-label', `${laneName(lane)} ${step + 1}: ${t(`drums.value.${value}`)}`);
  };

  /** A bar too long for the screen fades out on the side where it goes on. */
  const scroller = byId('drumScroll');
  const showCut = (): void => {
    const { scrollLeft, clientWidth, scrollWidth } = scroller;
    scroller.classList.toggle('has-before', scrollLeft > 1);
    scroller.classList.toggle('has-more', scrollLeft + clientWidth < scrollWidth - 1);
  };
  scroller.addEventListener('scroll', showCut, { passive: true });
  new ResizeObserver(showCut).observe(scroller);

  function renderGrid(): void {
    const { steps, perBeat, groups } = barLayout(meter());
    const starts = new Set(groups.map((group) => group.first));
    grid.style.setProperty('--steps', String(steps));
    grid.style.setProperty('--per-beat', String(perBeat));
    litColumn = -1;
    // Only for the eye: the squares already say which step they are.
    const mark = (className: string, text = ''): HTMLElement => {
      const el = document.createElement('span');
      el.className = className;
      el.textContent = text;
      el.setAttribute('aria-hidden', 'true');
      return el;
    };
    grid.replaceChildren(
      ...groups.map(({ first, steps: length }) => {
        const block = mark('drum-group');
        block.style.setProperty('--first', String(first));
        block.style.setProperty('--length', String(length));
        return block;
      }),
      mark('drum-count-corner'),
      ...Array.from({ length: steps / perBeat }, (_, beat) => {
        const count = mark('drum-count', String(beat + 1));
        count.classList.toggle('is-group', starts.has(beat * perBeat));
        return count;
      }),
      ...ROWS.flatMap((lane) => {
        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'drum-lane';
        label.textContent = laneName(lane);
        label.title = t('drums.changeSound');
        label.addEventListener('click', () => void pickSound(lane));
        return [
          label,
          ...Array.from({ length: steps }, (_, i) => {
            const el = cell(lane, shownBar * steps + i);
            el.classList.toggle('is-beat', perBeat > 1 && i % perBeat === 0);
            el.classList.toggle('is-group', starts.has(i));
            return el;
          }),
        ];
      }),
    );
    showCut();
  }

  /** The section last scrolled to, so that a redraw does not undo the user's own scrolling. */
  let revealed = -1;
  /** Scrolls the list of sections, and only it, to the one shown. */
  const revealSection = (): void => {
    const chip = chips.children[selected] as HTMLElement | undefined;
    if (!chip || revealed === selected) return;
    revealed = selected;
    const bottom = chip.offsetTop + chip.offsetHeight;
    if (chip.offsetTop < chips.scrollTop) chips.scrollTop = chip.offsetTop;
    else if (bottom > chips.scrollTop + chips.clientHeight) {
      chips.scrollTop = bottom - chips.clientHeight;
    }
  };

  function render(): void {
    if (!dialog.open) return;
    const s = store.get();
    title.textContent = songName;
    bpmText.textContent = `${s.bpm} BPM`;
    selected = Math.min(selected, drums.sections.length - 1);
    const current = section();
    shownBar = Math.min(shownBar, current.bars - 1);
    // Equal sections sit in even columns; only unequal ones are sized by their length.
    const lengths = new Set(drums.sections.map((item) => item.bars * item.repeat));
    chips.classList.toggle('is-even', lengths.size === 1);
    chips.replaceChildren(
      ...drums.sections.map((item, i) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip drum-chip';
        chip.classList.toggle('is-dragging', drag?.dragging === true && drag.index === i);
        chip.dataset.index = String(i);
        chip.title = t('drums.reorder');
        chip.setAttribute('aria-pressed', String(i === selected));
        // A block as wide as the section is long.
        chip.style.flexGrow = String(item.bars * item.repeat);
        const name = document.createElement('span');
        name.textContent = `${item.name} ×${item.repeat}`;
        const sig = document.createElement('small');
        sig.textContent = `${meter(item).beatsPerBar}/${meter(item).beatUnit}`;
        chip.append(name, sig);
        return chip;
      }),
    );
    revealSection();
    if (document.activeElement !== nameInput) nameInput.value = current.name;
    renderMeter(s);
    renderNote();
    undoButton.hidden = undo?.index !== selected;
    barsButton.textContent = format('drums.bars', { n: current.bars });
    repeatText.textContent = `×${current.repeat}`;
    renderBarSwitch(current.bars);
    const playing = kitOf(drums);
    for (const button of kitButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.kit === playing));
    }
    loopButton.setAttribute('aria-pressed', String(loop));
    repeatSongButton.setAttribute('aria-pressed', String(repeatSong));
    clickButton.setAttribute('aria-pressed', String(click));
    byId<HTMLButtonElement>('drumAddBtn').disabled = drums.sections.length >= MAX_SECTIONS;
    byId<HTMLButtonElement>('drumCopyBtn').disabled = drums.sections.length >= MAX_SECTIONS;
    byId<HTMLButtonElement>('drumDeleteBtn').disabled = drums.sections.length === 1;
    renderPlayButton();
    renderLock();
    renderBeats();
    renderGrid();
    renderLibrary();
    renderTrack();
  }

  function renderLock(): void {
    grid.classList.toggle('is-locked', locked);
    lockButton.setAttribute('aria-pressed', String(locked));
    lockButton.title = t(locked ? 'drums.unlock' : 'drums.lock');
    // The keys stay on the elements, for a change of language.
    for (const [id, key] of [
      ['drumLockText', locked ? 'drums.locked' : 'drums.unlocked'],
      ['drumHint', locked ? 'drums.hintLocked' : 'drums.hint'],
    ] as const) {
      byId(id).dataset.i18n = key;
      byId(id).textContent = t(key);
    }
    for (const button of [...brushButtons, clearButton]) button.disabled = locked;
  }

  const meterText = ({ beatsPerBar, beatUnit, groups }: SectionMeter): string =>
    `${beatsPerBar}/${beatUnit}${groups ? ` (${groups.join('+')})` : ''}`;

  function renderMeter(song: Settings): void {
    const own = section().meter;
    const list = own && !METERS.some((m) => meterText(m) === meterText(own)) ? [own] : [];
    meterSelect.replaceChildren(
      new Option(format('drums.meterSong', { sig: `${song.beatsPerBar}/${song.beatUnit}` }), ''),
      ...[...list, ...METERS].map((m) => new Option(meterText(m))),
    );
    meterSelect.value = own ? meterText(own) : '';
    meterButton.textContent = `${meterSelect.selectedOptions[0]?.text} \u25BE`;
    meterButton.setAttribute(
      'aria-label',
      `${t('drums.meter')}: ${meterSelect.value || song.beatsPerBar + '/' + song.beatUnit}`,
    );
  }

  const describe = ({ meter: now, change }: NonNullable<typeof note>): string => {
    const { beatsPerBar, beatUnit } = now;
    const n = stepsPerBar(beatsPerBar, beatUnit);
    const squares = format('drums.meterNow', { sig: `${beatsPerBar}/${beatUnit}`, n });
    if (change.kind === 'empty') return squares;
    return `${squares} ${format(`drums.meter.${change.kind}`, { n: 'n' in change ? change.n : 0 })}`;
  };

  /** What the new signature did, and the ready-made rhythm for it, if there is one. */
  function renderNote(): void {
    // While playing, the view may have moved on to another section.
    const shown = note?.of === section() ? note : null;
    const rhythm = shown && rhythmFor(shown.meter);
    noteText.textContent = shown ? describe(shown) : '';
    noteRhythm.hidden = !rhythm;
    noteRhythm.textContent = rhythm ? format('drums.loadRhythm', { name: rhythm.name }) : '';
  }

  const noteFor = (of: DrumSection, before: SectionMeter): typeof note => {
    const now = meter(of);
    if (meterText(now) === meterText(before)) return null;
    const [from, to] = [before, now].map((m) => stepsPerBar(m.beatsPerBar, m.beatUnit)) as [
      number,
      number,
    ];
    return { of, meter: now, change: meterChange(of, from, to) };
  };

  /** One button per beat of the shown bar. */
  function renderBeats(): void {
    const { beatsPerBar } = meter();
    // A pick past the end is left over from a longer section or signature.
    if (range && range.to >= section().bars * beatsPerBar) range = null;
    beatRow.replaceChildren(
      ...Array.from({ length: beatsPerBar }, (_, i) => {
        const beat = shownBar * beatsPerBar + i;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chip drum-beat';
        button.textContent = String(i + 1);
        button.setAttribute(
          'aria-pressed',
          String(range !== null && beat >= range.from && beat <= range.to),
        );
        button.addEventListener('click', () => {
          const next = tapBeat(range, beat);
          if (!next) clearRange();
          else {
            range = next;
            loop = false;
          }
          follow = false;
          render();
          changed();
        });
        return button;
      }),
    );
  }

  const barSteps = (): number => stepsPerBar(meter().beatsPerBar, meter().beatUnit);

  /** A rhythm replaces the shown section's steps and meter; Undo brings them back. */
  const use = (item: DrumSection): void => {
    showLibrary(false);
    clearRange();
    const before = section();
    drums.sections[selected] = applyRhythm(before, item, store.get());
    undo = { index: selected, before };
    shownBar = 0;
    change();
  };

  noteRhythm.addEventListener('click', () => {
    const rhythm = note && rhythmFor(note.meter);
    if (rhythm) use(rhythm);
  });

  /** The first bar of a rhythm in miniature: a row for each drum it uses, kick at the bottom. */
  const preview = (lanes: DrumSection['lanes'], steps: number): SVGSVGElement => {
    const svg = document.createElementNS(SVG, 'svg');
    const used = ROWS.filter((lane) => /[1-3]/.test(lanes[lane].slice(0, steps)));
    svg.setAttribute('viewBox', `0 0 ${steps * 4} ${used.length * 4}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'rhythm-preview');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.height = `${used.length * 4}px`;
    for (const [row, lane] of used.entries()) {
      for (let step = 0; step < steps; step++) {
        const value = stepValue(lanes[lane], step);
        if (!value) continue;
        const dot = document.createElementNS(SVG, 'rect');
        dot.setAttribute('x', String(step * 4));
        dot.setAttribute('y', String(row * 4));
        dot.setAttribute('width', '3');
        dot.setAttribute('height', '3');
        dot.setAttribute('opacity', value === 2 ? '1' : value === 1 ? '0.65' : '0.35');
        svg.append(dot);
      }
    }
    return svg;
  };

  const rhythmRow = (
    text: string,
    info: { bars: number; meter: SectionMeter; lanes: DrumSection['lanes'] },
    choose: () => void,
  ): HTMLLIElement => {
    const item = document.createElement('li');
    item.className = 'song-row';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'song-pick';
    const name = document.createElement('span');
    name.textContent = text;
    const meta = document.createElement('small');
    meta.textContent = format('drums.loopMeta', { bars: info.bars, sig: meterText(info.meter) });
    pick.append(
      name,
      meta,
      preview(info.lanes, stepsPerBar(info.meter.beatsPerBar, info.meter.beatUnit)),
    );
    pick.addEventListener('click', choose);
    item.append(pick);
    return item;
  };

  const loopRow = (loop: DrumLoop): HTMLLIElement => {
    const own = loop.meter ?? meterForSteps(loop.stepsPerBar);
    const item = rhythmRow(loop.name, { bars: loop.bars, meter: own, lanes: loop.lanes }, () =>
      use({ ...loopSection(loop), meter: own }),
    );
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'practice-icon-btn is-small';
    remove.setAttribute('aria-label', t('drums.deleteLoop'));
    remove.innerHTML = trashIcon;
    mountDeleteConfirm(remove, () => {
      loops = loops.filter((other) => other.id !== loop.id);
      saveLoops(storage, loops);
      renderLibrary();
    });
    item.append(remove);
    return item;
  };

  function renderLibrary(): void {
    if (library.hidden) return;
    libraryList.replaceChildren(...loops.map(loopRow));
    byId('drumLibraryEmpty').hidden = loops.length > 0;
    exampleList.replaceChildren(
      ...RHYTHM_GROUPS.flatMap((group) => {
        const heading = document.createElement('li');
        heading.className = 'rhythm-group sub-label';
        heading.textContent = t(`drums.group.${group}`);
        return [
          heading,
          ...DRUM_EXAMPLES.filter((example) => example.group === group).map((example) =>
            rhythmRow(example.name, example, () => use(example)),
          ),
        ];
      }),
    );
  }

  function showLibrary(shown: boolean): void {
    library.hidden = !shown;
    libraryButton.setAttribute('aria-expanded', String(shown));
    renderLibrary();
  }

  const renderPlayButton = (): void => {
    playButton.classList.toggle('is-playing', engine.running);
    playButton.setAttribute('aria-label', t(engine.running ? 'drums.stop' : 'drums.play'));
  };

  const lightColumn = (step: number): void => {
    if (step === litColumn) return;
    litColumn = step;
    for (const el of grid.querySelectorAll<HTMLElement>('.drum-cell')) {
      el.classList.toggle('is-now', Number(el.dataset.step) === step);
    }
  };

  /** Follows the audio clock while playing: the column being heard lights up. */
  const tick = (): void => {
    frame = requestAnimationFrame(tick);
    const heard = engine.heardTime(store.get().syncOffsetMs);
    const beat = engine.timeline.beatAt(heard);
    if (beat) onHeardBar(beat.barIndex);
    const at = beat && spot(beat.barIndex, beat.beatInBar);
    if (!beat || !at) {
      lightColumn(-1);
      return;
    }
    const s = store.get();
    if (follow && (at.section !== selected || at.bar !== shownBar)) {
      selected = at.section;
      shownBar = at.bar;
      render();
    }
    if (at.section !== selected || at.bar !== shownBar) {
      lightColumn(-1);
      return;
    }
    const perBeat = Math.max(1, 16 / meter().beatUnit);
    const inside = Math.floor(swungPosition((heard - beat.time) / beat.duration, perBeat, s.swing));
    lightColumn(at.bar * barSteps() + at.beat * perBeat + inside);
  };

  const sync = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(endTimer);
    endTimer = undefined;
    if (!engine.running) {
      shift = 0;
      songStartedAt = null;
    }
    if (!dialog.open) return;
    renderPlayButton();
    if (engine.running) frame = requestAnimationFrame(tick);
    else lightColumn(-1);
  };

  closeOnBackdropClick(dialog);
  // Two taps, since there is no undo.
  const clearButton = byId<HTMLButtonElement>('drumClearBtn');
  const armClear = (armed: boolean): void => {
    clearButton.classList.toggle('is-armed', armed);
    clearButton.dataset.i18n = armed ? 'drums.clearConfirm' : 'drums.clear';
    clearButton.textContent = t(armed ? 'drums.clearConfirm' : 'drums.clear');
  };
  clearButton.addEventListener('click', () => {
    if (!clearButton.classList.contains('is-armed')) return armClear(true);
    armClear(false);
    section().lanes = emptySection('').lanes;
    undo = null;
    change();
  });
  clearButton.addEventListener('blur', () => armClear(false));
  libraryButton.addEventListener('click', () => showLibrary(Boolean(library.hidden)));
  for (const [button, input, read] of [
    ['drumMidiBtn', 'drumMidiInput', importFile],
    ['drumAudioBtn', 'drumAudioInput', detectFile],
  ] as const) {
    const fileInput = byId<HTMLInputElement>(input);
    byId(button).addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      // Cleared so picking the same file again is noticed.
      fileInput.value = '';
      if (!file) return;
      importDialog.close();
      void read(file);
    });
  }
  byId('drumLoopSaveBtn').addEventListener('click', () => {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const next = putLoop(loops, { ...section(), meter: meter() }, barSteps(), id);
    if (!next) {
      toast(t('drums.libraryFull'));
      return;
    }
    const added = next.length > loops.length ? next.at(-1) : undefined;
    loops = next;
    saveLoops(storage, loops);
    // The list opens so it is clear where the rhythm went.
    showLibrary(true);
    toast(added ? format('drums.loopSaved', { name: added.name }) : t('drums.loopExists'));
  });
  const cellAt = (target: EventTarget | Element | null): HTMLElement | null =>
    (target as Element | null)?.closest<HTMLElement>('.drum-cell') ?? null;
  const paintCell = (el: HTMLElement, lane: Lane, value: number): void => {
    const step = Number(el.dataset.step);
    if (stepValue(section().lanes[lane], step) === value) return;
    section().lanes[lane] = paintStep(section().lanes[lane], step, value);
    paint(el, lane, step);
    undo = null;
    undoButton.hidden = true;
    note = null;
    renderNote();
    renderTrack();
  };
  const strokeFrom = (el: HTMLElement): number =>
    strokeValue(section().lanes[el.dataset.lane as Lane], Number(el.dataset.step), brush);
  const endStroke = (tapped: boolean): void => {
    if (!stroke) return;
    // A finger that never moved paints on lifting; one that scrolled the page paints nothing.
    if (tapped && !stroke.painted) {
      paintCell(stroke.first, stroke.lane, stroke.value);
      stroke.painted = true;
    }
    const { painted } = stroke;
    stroke = null;
    if (!painted) return;
    save(drums);
    changed();
  };
  grid.addEventListener('pointerdown', (event) => {
    const el = cellAt(event.target);
    if (locked || !el || event.button !== 0) return;
    follow = false;
    stroke = {
      first: el,
      lane: el.dataset.lane as Lane,
      value: strokeFrom(el),
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      painted: false,
      last: Number(el.dataset.step),
    };
    if (event.pointerType === 'mouse') {
      paintCell(el, stroke.lane, stroke.value);
      stroke.painted = true;
    }
  });
  grid.addEventListener('pointermove', (event) => {
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    if (!stroke.painted) {
      const across = Math.abs(event.clientX - stroke.x);
      if (across < DRAG_PIXELS || across < Math.abs(event.clientY - stroke.y)) return;
      paintCell(stroke.first, stroke.lane, stroke.value);
      stroke.painted = true;
    }
    // A stroke stays in the row it started on.
    const el = cellAt(document.elementFromPoint(event.clientX, event.clientY));
    if (!el || el.dataset.lane !== stroke.lane) return;
    // A fast pointer jumps over squares; everything between its two places gets painted.
    const to = Number(el.dataset.step);
    for (let step = Math.min(stroke.last, to); step <= Math.max(stroke.last, to); step++) {
      const between = grid.querySelector<HTMLElement>(
        `.drum-cell[data-lane="${stroke.lane}"][data-step="${step}"]`,
      );
      if (between) paintCell(between, stroke.lane, stroke.value);
    }
    stroke.last = to;
  });
  window.addEventListener('pointerup', () => endStroke(true));
  window.addEventListener('pointercancel', () => endStroke(false));
  grid.addEventListener('click', (event) => {
    const el = cellAt(event.target);
    if (!el) return;
    // A swipe that scrolled does not end in a click, so this is somebody trying to write.
    if (locked) return toast(t('drums.lockedToast'));
    // A keyboard press arrives as a click with no pointer behind it.
    if (event.detail !== 0) return;
    paintCell(el, el.dataset.lane as Lane, strokeFrom(el));
    save(drums);
    changed();
  });
  lockButton.addEventListener('click', () => {
    // Another finger may still be painting, or Reset waiting for its second tap.
    endStroke(false);
    armClear(false);
    locked = !locked;
    saveDrumLock(storage, locked);
    render();
  });
  for (const button of brushButtons) {
    button.addEventListener('click', () => {
      brush = Number(button.dataset.brush);
      for (const other of brushButtons) {
        other.setAttribute('aria-pressed', String(other === button));
      }
    });
  }
  nameInput.maxLength = MAX_SECTION_NAME;
  nameInput.addEventListener('change', () => {
    section().name = nameInput.value.trim() || format('drums.section', { n: selected + 1 });
    nameInput.value = section().name;
    change();
  });
  closeOnBackdropClick(meterDialog);
  closeOnBackdropClick(importDialog);
  meterButton.addEventListener('click', () => {
    meterOptions.replaceChildren(
      ...[...meterSelect.options].map((option) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = option.text;
        chip.setAttribute('aria-pressed', String(option.selected));
        chip.addEventListener('click', () => {
          meterSelect.value = option.value;
          meterDialog.close();
          meterSelect.dispatchEvent(new Event('change'));
        });
        return chip;
      }),
    );
    meterDialog.showModal();
  });
  byId('drumImportBtn').addEventListener('click', () => importDialog.showModal());
  for (const button of midiBars) {
    button.addEventListener('click', () => {
      for (const other of midiBars) other.setAttribute('aria-pressed', String(other === button));
    });
  }
  meterSelect.addEventListener('change', () => {
    const picked = [...METERS, ...(section().meter ? [section().meter as SectionMeter] : [])].find(
      (m) => meterText(m) === meterSelect.value,
    );
    const { beatsPerBar, beatUnit } = store.get();
    const before = meter();
    clearRange();
    if (!picked || (!picked.groups && meterText(picked) === `${beatsPerBar}/${beatUnit}`)) {
      delete section().meter;
    } else section().meter = structuredClone(picked);
    undo = null;
    shownBar = 0;
    change();
    note = noteFor(section(), before);
    renderNote();
  });
  undoButton.addEventListener('click', () => {
    if (!undo) return;
    clearRange();
    drums.sections[undo.index] = undo.before;
    undo = null;
    shownBar = 0;
    change();
  });
  const insert = (item: DrumSection): void => {
    if (drums.sections.length >= MAX_SECTIONS) return;
    clearRange();
    undo = null;
    drums.sections.splice(selected + 1, 0, item);
    selected++;
    shownBar = 0;
    follow = false;
    change();
  };
  byId('drumAddBtn').addEventListener('click', () =>
    insert(emptySection(format('drums.section', { n: drums.sections.length + 1 }))),
  );
  byId('drumCopyBtn').addEventListener('click', () => insert(structuredClone(section())));
  const select = (i: number): void => {
    if (i !== selected) {
      clearRange();
      note = null;
    }
    selected = i;
    shownBar = 0;
    follow = false;
    render();
  };
  /** Puts the section at `from` in place `to`, keeping it the shown one; saving is the caller's. */
  const reorder = (from: number, to: number): boolean => {
    if (from === to || !drums.sections[from] || !drums.sections[to]) return false;
    clearRange();
    undo = null;
    moveSection(drums.sections, from, to);
    selected = to;
    follow = false;
    render();
    return true;
  };
  const chipAt = (target: EventTarget | Element | null): HTMLElement | null =>
    (target as Element | null)?.closest<HTMLElement>('.drum-chip') ?? null;

  // A mouse drags a block as soon as it moves; a finger holds it first, so that a swipe still
  // scrolls.
  const startDrag = (): void => {
    if (!drag) return;
    drag.dragging = true;
    chips.setPointerCapture(drag.pointerId);
    select(drag.index);
  };
  const endDrag = (): void => {
    if (!drag) return;
    clearTimeout(drag.hold);
    const { dragging, moved } = drag;
    drag = null;
    if (!dragging) return;
    dragged = true;
    setTimeout(() => {
      dragged = false;
    });
    if (moved) change();
    else render();
  };
  chips.addEventListener('pointerdown', (event) => {
    const chip = chipAt(event.target);
    if (!chip || event.button !== 0) return;
    drag = {
      index: Number(chip.dataset.index),
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      touch: event.pointerType !== 'mouse',
      dragging: false,
      moved: false,
      hold: undefined,
    };
    if (drag.touch) drag.hold = setTimeout(startDrag, HOLD_MS);
  });
  chips.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.dragging) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PIXELS) return;
      if (drag.touch) return endDrag();
      startDrag();
    }
    const over = chipAt(document.elementFromPoint(event.clientX, event.clientY));
    if (!over || !chips.contains(over)) return;
    const to = Number(over.dataset.index);
    const from = drag.index;
    if (to === from) return;
    drag.index = to;
    drag.moved = reorder(from, to) || drag.moved;
  });
  chips.addEventListener('pointerup', endDrag);
  chips.addEventListener('pointercancel', endDrag);
  chips.addEventListener(
    'touchmove',
    (event) => {
      if (drag?.dragging) event.preventDefault();
    },
    { passive: false },
  );
  chips.addEventListener('contextmenu', (event) => event.preventDefault());
  chips.addEventListener('click', (event) => {
    const chip = chipAt(event.target);
    if (chip && !dragged) select(Number(chip.dataset.index));
  });
  chips.addEventListener('keydown', (event) => {
    const chip = chipAt(event.target);
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!chip || !event.altKey || !delta) return;
    event.preventDefault();
    const from = Number(chip.dataset.index);
    if (!reorder(from, from + delta)) return;
    change();
    chips.querySelector<HTMLElement>(`[data-index="${from + delta}"]`)?.focus();
  });
  mountDeleteConfirm(byId<HTMLButtonElement>('drumDeleteBtn'), () => {
    if (drums.sections.length === 1) return;
    clearRange();
    undo = null;
    drums.sections.splice(selected, 1);
    selected = Math.max(0, selected - 1);
    change();
  });
  barsButton.addEventListener('click', () => {
    section().bars = nextBars(section().bars);
    change();
  });
  for (const [id, delta] of [
    ['drumLessBtn', -1],
    ['drumMoreBtn', 1],
  ] as const) {
    byId(id).addEventListener('click', () => {
      section().repeat = Math.min(MAX_REPEAT, Math.max(1, section().repeat + delta));
      change();
    });
  }
  for (const [id, delta] of [
    ['drumSlowerBtn', -1],
    ['drumFasterBtn', 1],
  ] as const) {
    mountHoldRepeat(
      byId(id),
      () => store.set({ bpm: clampBpm(store.get().bpm + delta) }),
      BPM_HOLD_INTERVAL,
    );
  }
  barSwitch.addEventListener('click', (event) => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    shownBar = Number(button.dataset.bar);
    follow = false;
    render();
  });
  loopButton.addEventListener('click', () => {
    if (loop) leaveLoop();
    loop = !loop;
    range = null;
    render();
  });
  const toggleRepeatSong = (): void => {
    repeatSong = !repeatSong;
    render();
    changed();
  };
  const toggleClick = (): void => {
    click = !click;
    saveDrumClick(storage, click);
    render();
    changed();
  };
  repeatSongButton.addEventListener('click', toggleRepeatSong);
  clickButton.addEventListener('click', toggleClick);
  playButton.addEventListener('click', () => {
    follow = !engine.running;
    void toggle();
  });
  // The menu closes when the tap lands anywhere else.
  dialog.addEventListener('pointerdown', (event) => {
    const target = event.target as Element;
    if (!library.hidden && !target.closest('.drum-menu')) showLibrary(false);
  });
  dialog.addEventListener('close', () => {
    // `open` is already false here, so this does not ask whether a loop is on screen.
    leaveClosedLoop();
    cancelAnimationFrame(frame);
    clearTimeout(endTimer);
    endTimer = undefined;
    // On the Drums tab the drums keep playing behind the closed editor.
    if (engine.running && !onStage) void toggle();
    else changed();
  });
  store.subscribe((s, prev) => {
    if (s.bpm !== prev.bpm && drums.track) {
      if (offTempo()) engine.stopTrack();
      renderTrack();
    }
    if (s.bpm !== prev.bpm) bpmText.textContent = `${s.bpm} BPM`;
    if (s.language !== prev.language) render();
  });

  return {
    isOpen: active,
    hasDrums: () => hasHits(drums),
    trackBpm: () => (active() ? drums.track?.bpm : undefined),
    open(name, existing, onSave) {
      if (engine.running) void toggle();
      load(name, existing, onSave);
      showDialog();
    },
    show(name, existing, onSave) {
      if (engine.running) void toggle();
      onStage = true;
      load(name, existing, onSave);
    },
    hide() {
      if (!onStage) return;
      if (engine.running) void toggle();
      onStage = false;
      engine.stopTrack();
      changed();
    },
    edit: showDialog,
    view(barIndex) {
      if (!active()) return null;
      const at = positionAt(barIndex);
      const index = at?.section ?? 0;
      const current = drums.sections[index];
      if (!current) return null;
      const next = drums.sections[(index + 1) % drums.sections.length] as DrumSection;
      const { beatsPerBar, beatUnit } = meter(current);
      return {
        beatsPerBar,
        beatUnit,
        groups: groupsOf(meter(current)),
        section: current,
        pass: at?.pass ?? 0,
        bar: at?.bar ?? 0,
        nextName: drums.sections.length > 1 ? next.name : null,
        empty: !hasHits(drums),
        songLanes: usedLanes(drums),
        stepsPerBar: stepsPerBar(beatsPerBar, beatUnit),
        playing: at !== null,
      };
    },
    laneName,
    repeatSongOn: () => repeatSong,
    toggleRepeatSong,
    toggleClick,
    onChange: (listener) => listeners.push(listener),
    trackText,
    positionAt,
    meterAt(barIndex) {
      const at = positionAt(barIndex);
      return (at && drums.sections[at.section]?.meter) || null;
    },
    clickOn: () => click,
    hits(beat) {
      const at = spot(beat.barIndex, beat.beatInBar);
      if (!at) {
        // The first beat past the end: stop when it is heard, after the last hits ring out.
        if (active() && beat.barIndex >= 0 && !endTimer) {
          // A track longer than the pattern is heard to its end.
          const end = Math.max(beat.time, engine.trackEndsAt ?? 0);
          const wait = Math.max(0, end - engine.ctx.currentTime) + TAIL_SECONDS;
          endTimer = setTimeout(() => {
            endTimer = undefined;
            if (engine.running) void toggle();
          }, wait * 1000);
        }
        return [];
      }
      const heard = drums.sections[at.section] as DrumSection;
      const { beatsPerBar, beatUnit } = meter(heard);
      const { swing } = store.get();
      // Editor loops and picked beats are not the song, so the track stays out of them.
      if (looping()) {
        engine.stopTrack(beat.time);
        songStartedAt = null;
      } else if (startsSong(at)) {
        songStartedAt = beat.time;
        if (trackAudio && trackAudio.id === drums.track?.id && !offTempo()) {
          engine.playTrack(trackAudio.buffer, beat.time);
        }
      }
      if (patternMuted && drums.track) return [];
      const sounding = { ...beat, beatInBar: at.beat };
      return drumHits(heard, at.bar, sounding, {
        beatsPerBar,
        beatUnit,
        swing,
      });
    },
    songMeterChanged(before) {
      note = null;
      if (!onStage) return;
      const beat = engine.running
        ? engine.timeline.beatAt(engine.heardTime(store.get().syncOffsetMs))
        : null;
      const shown = drums.sections[positionAt(beat?.barIndex ?? 0)?.section ?? 0];
      if (!shown || shown.meter) return;
      note = noteFor(shown, before);
      // The line itself waits in the editor.
      if (note && note.change.kind !== 'empty') toast(describe(note));
    },
    sync,
  };
}
