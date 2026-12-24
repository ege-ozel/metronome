import type { AudioEngine } from '../engine/audioEngine';
import { type DrumHit, drumHits } from '../engine/drumPlayer';
import type { BeatEvent } from '../engine/scheduler';
import { clampBpm } from '../engine/timing';
import { format, t } from '../i18n/i18n';
import type { SoundLibrary } from '../sounds/soundLibrary';
import type { SoundStore } from '../sounds/soundStore';
import { BUILTIN_SOUNDS } from '../sounds/synth';
import { type DrumLoop, loadLoops, loopSection, putLoop, saveLoops } from '../state/drumLoops';
import {
  barPosition,
  cycleStep,
  DEFAULT_DRUM_SOUNDS,
  type DrumSection,
  type Drums,
  emptySection,
  hasHits,
  LANES,
  type Lane,
  laneSound,
  MAX_LANE_NAME,
  MAX_REPEAT,
  MAX_SECTION_NAME,
  MAX_SECTIONS,
  setLaneName,
  setLaneSound,
  stepsPerBar,
  stepValue,
} from '../state/drums';
import type { Settings } from '../state/settings';
import type { Store } from '../state/store';
import { mountDeleteConfirm } from './deleteConfirm';
import { byId, closeOnBackdropClick } from './dom';
import { openChoicePicker, type PickerChoice } from './soundPicker';
import type { PreviewSound } from './soundPreview';

/** Rows from top to bottom: as on a drum machine, cymbals above and kick at the bottom. */
const ROWS: readonly Lane[] = [...LANES].reverse();
/** Time for the last hits to ring out before the transport stops after the song's end. */
const TAIL_SECONDS = 0.4;

export interface DrumView {
  section: DrumSection;
  pass: number;
  bar: number;
  /** Null when the song has a single section. */
  nextName: string | null;
  /** No step written yet. */
  empty: boolean;
  stepsPerBar: number;
  /** False when `barIndex` is outside the song. */
  playing: boolean;
}

export interface DrumEditor {
  /** True on the Drums tab and while the editor is open: the transport then plays the drums. */
  isOpen(): boolean;
  /** False until a step is written; the transport then stays a plain metronome. */
  hasDrums(): boolean;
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
  /** Null past the end of the song, or when the drums are not active. */
  positionAt(barIndex: number): ReturnType<typeof barPosition>;
  clickOn(): boolean;
  hits(beat: BeatEvent): DrumHit[];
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
}): DrumEditor {
  const dialog = byId<HTMLDialogElement>('drumDialog');
  const title = byId('drumTitle');
  const chips = byId('drumSections');
  const grid = byId('drumGrid');
  const nameInput = byId<HTMLInputElement>('drumSectionName');
  const barsButton = byId<HTMLButtonElement>('drumBarsBtn');
  const repeatText = byId('drumRepeat');
  const barSwitch = byId('drumBarSwitch');
  const loopButton = byId<HTMLButtonElement>('drumLoopBtn');
  const repeatSongButton = byId<HTMLButtonElement>('drumSongRepeatBtn');
  const clickButton = byId<HTMLButtonElement>('drumClickBtn');
  const playButton = byId<HTMLButtonElement>('drumPlayBtn');
  const bpmText = byId('drumBpm');
  const library = byId('drumLibrary');
  const libraryList = byId('drumLibraryList');
  const libraryButton = byId<HTMLButtonElement>('drumLoopAddBtn');
  // Read once: the source button swaps its icon while it asks for confirmation.
  const trashIcon = byId('drumDeleteBtn').innerHTML;
  let loops = loadLoops(storage);

  let drums: Drums = { sections: [] };
  let save: (drums: Drums) => void = () => {};
  let songName = '';
  let selected = 0;
  let shownBar = 0;
  let loop = false;
  let repeatSong = false;
  let click = false;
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

  /** What each lane has, or is loading. */
  const kit: Partial<Record<Lane, string>> = {};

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

  // "Loop this section" belongs to the editor: the rings always play the song.
  const positionAt = (barIndex: number) =>
    active()
      ? barPosition(drums, barIndex, {
          repeat: repeatSong,
          loop: loop && dialog.open ? selected : undefined,
        })
      : null;

  const load = (name: string, existing: Drums | undefined, onSave: (d: Drums) => void): void => {
    songName = name;
    save = onSave;
    drums = existing
      ? structuredClone(existing)
      : { sections: [emptySection(format('drums.section', { n: 1 }))] };
    selected = 0;
    shownBar = 0;
    loop = false;
    showLibrary(false);
    loadKit();
    changed();
  };

  const showDialog = (): void => {
    if (dialog.open) return;
    follow = engine.running;
    dialog.showModal();
    render();
    sync();
  };

  const change = (): void => {
    save(drums);
    render();
    changed();
  };

  const cell = (lane: Lane, step: number, beatStart: boolean): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'drum-cell';
    el.classList.toggle('is-beat', beatStart);
    el.dataset.lane = lane;
    el.dataset.step = String(step);
    paint(el, lane, step);
    return el;
  };

  const paint = (el: HTMLElement, lane: Lane, step: number): void => {
    const value = stepValue(section().lanes[lane], step);
    el.dataset.value = String(value);
    el.setAttribute('aria-label', `${laneName(lane)} ${step + 1}: ${t(`drums.value.${value}`)}`);
  };

  function renderGrid(): void {
    const s = store.get();
    const steps = stepsPerBar(s.beatsPerBar, s.beatUnit);
    const perBeat = Math.max(1, 16 / s.beatUnit);
    // Compound meters group by three eighths; 16th-note meters by four.
    const group = s.beatUnit === 8 && s.beatsPerBar % 3 === 0 ? 6 : perBeat > 1 ? perBeat : 4;
    grid.style.setProperty('--steps', String(steps));
    litColumn = -1;
    grid.replaceChildren(
      ...ROWS.flatMap((lane) => {
        const label = document.createElement('button');
        label.type = 'button';
        label.className = 'drum-lane';
        label.textContent = laneName(lane);
        label.title = t('drums.changeSound');
        label.addEventListener('click', () => void pickSound(lane));
        return [
          label,
          ...Array.from({ length: steps }, (_, i) =>
            cell(lane, shownBar * steps + i, i % group === 0),
          ),
        ];
      }),
    );
  }

  function render(): void {
    if (!dialog.open) return;
    const s = store.get();
    title.textContent = `${songName} · ${s.beatsPerBar}/${s.beatUnit}`;
    bpmText.textContent = `${s.bpm} BPM`;
    selected = Math.min(selected, drums.sections.length - 1);
    const current = section();
    shownBar = Math.min(shownBar, current.bars - 1);
    chips.replaceChildren(
      ...drums.sections.map((item, i) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip drum-chip';
        chip.setAttribute('aria-pressed', String(i === selected));
        chip.textContent = `${item.name} ×${item.repeat}`;
        chip.addEventListener('click', () => {
          selected = i;
          shownBar = 0;
          follow = false;
          render();
        });
        return chip;
      }),
    );
    if (document.activeElement !== nameInput) nameInput.value = current.name;
    barsButton.textContent = format('drums.bars', { n: current.bars });
    repeatText.textContent = `×${current.repeat}`;
    barSwitch.hidden = current.bars === 1;
    for (const button of barSwitch.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.bar) === shownBar));
    }
    loopButton.setAttribute('aria-pressed', String(loop));
    repeatSongButton.setAttribute('aria-pressed', String(repeatSong));
    clickButton.setAttribute('aria-pressed', String(click));
    byId<HTMLButtonElement>('drumLeftBtn').disabled = selected === 0;
    byId<HTMLButtonElement>('drumRightBtn').disabled = selected === drums.sections.length - 1;
    byId<HTMLButtonElement>('drumAddBtn').disabled = drums.sections.length >= MAX_SECTIONS;
    byId<HTMLButtonElement>('drumCopyBtn').disabled = drums.sections.length >= MAX_SECTIONS;
    byId<HTMLButtonElement>('drumDeleteBtn').disabled = drums.sections.length === 1;
    renderPlayButton();
    renderGrid();
    renderLibrary();
  }

  const barSteps = (): number => stepsPerBar(store.get().beatsPerBar, store.get().beatUnit);

  const loopRow = (loop: DrumLoop): HTMLLIElement => {
    const item = document.createElement('li');
    item.className = 'song-row';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'song-pick';
    const name = document.createElement('span');
    name.textContent = loop.name;
    const meta = document.createElement('small');
    meta.textContent = format('drums.loopMeta', { bars: loop.bars, steps: loop.stepsPerBar });
    pick.append(name, meta);
    // A loop only fits a bar of the same length.
    pick.disabled = loop.stepsPerBar !== barSteps() || drums.sections.length >= MAX_SECTIONS;
    pick.addEventListener('click', () => {
      showLibrary(false);
      insert(loopSection(loop));
    });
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
    item.append(pick, remove);
    return item;
  };

  function renderLibrary(): void {
    if (library.hidden) return;
    libraryList.replaceChildren(...loops.map(loopRow));
    byId('drumLibraryEmpty').hidden = loops.length > 0;
  }

  function showLibrary(shown: boolean): void {
    library.hidden = !shown;
    libraryButton.setAttribute('aria-expanded', String(shown));
    renderLibrary();
  }

  const renderPlayButton = (): void => {
    playButton.textContent = engine.running ? '■' : '▶';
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
    const at = beat && positionAt(beat.barIndex);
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
    const perBeat = Math.max(1, 16 / s.beatUnit);
    const inside = Math.min(
      perBeat - 1,
      Math.max(0, Math.floor(((heard - beat.time) / beat.duration) * perBeat)),
    );
    lightColumn(
      at.bar * stepsPerBar(s.beatsPerBar, s.beatUnit) + beat.beatInBar * perBeat + inside,
    );
  };

  const sync = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(endTimer);
    endTimer = undefined;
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
    change();
  });
  clearButton.addEventListener('blur', () => armClear(false));
  libraryButton.addEventListener('click', () => showLibrary(Boolean(library.hidden)));
  byId('drumLoopSaveBtn').addEventListener('click', () => {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const next = putLoop(loops, section(), barSteps(), id);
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
  grid.addEventListener('click', (event) => {
    const el = (event.target as Element).closest<HTMLElement>('.drum-cell');
    if (!el) return;
    const lane = el.dataset.lane as Lane;
    const step = Number(el.dataset.step);
    section().lanes[lane] = cycleStep(section().lanes[lane], step);
    paint(el, lane, step);
    save(drums);
    changed();
  });
  nameInput.maxLength = MAX_SECTION_NAME;
  nameInput.addEventListener('change', () => {
    section().name = nameInput.value.trim() || format('drums.section', { n: selected + 1 });
    nameInput.value = section().name;
    change();
  });
  const insert = (item: DrumSection): void => {
    if (drums.sections.length >= MAX_SECTIONS) return;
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
  for (const [id, delta] of [
    ['drumLeftBtn', -1],
    ['drumRightBtn', 1],
  ] as const) {
    byId(id).addEventListener('click', () => {
      const to = selected + delta;
      const a = drums.sections[selected];
      const b = drums.sections[to];
      if (!a || !b) return;
      drums.sections[selected] = b;
      drums.sections[to] = a;
      selected = to;
      change();
    });
  }
  mountDeleteConfirm(byId<HTMLButtonElement>('drumDeleteBtn'), () => {
    if (drums.sections.length === 1) return;
    drums.sections.splice(selected, 1);
    selected = Math.max(0, selected - 1);
    change();
  });
  barsButton.addEventListener('click', () => {
    section().bars = section().bars === 1 ? 2 : 1;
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
    byId(id).addEventListener('click', () => {
      store.set({ bpm: clampBpm(store.get().bpm + delta) });
    });
  }
  for (const button of barSwitch.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      shownBar = Number(button.dataset.bar);
      follow = false;
      render();
    });
  }
  loopButton.addEventListener('click', () => {
    loop = !loop;
    render();
  });
  const toggleRepeatSong = (): void => {
    repeatSong = !repeatSong;
    render();
    changed();
  };
  const toggleClick = (): void => {
    click = !click;
    render();
    changed();
  };
  repeatSongButton.addEventListener('click', toggleRepeatSong);
  clickButton.addEventListener('click', toggleClick);
  playButton.addEventListener('click', () => {
    follow = !engine.running;
    void toggle();
  });
  dialog.addEventListener('close', () => {
    cancelAnimationFrame(frame);
    clearTimeout(endTimer);
    endTimer = undefined;
    // On the Drums tab the drums keep playing behind the closed editor.
    if (engine.running && !onStage) void toggle();
    else changed();
  });
  store.subscribe((s, prev) => {
    if (s.bpm !== prev.bpm) bpmText.textContent = `${s.bpm} BPM`;
    if (s.language !== prev.language) render();
  });

  return {
    isOpen: active,
    hasDrums: () => hasHits(drums),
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
      const { beatsPerBar, beatUnit } = store.get();
      return {
        section: current,
        pass: at?.pass ?? 0,
        bar: at?.bar ?? 0,
        nextName: drums.sections.length > 1 ? next.name : null,
        empty: !hasHits(drums),
        stepsPerBar: stepsPerBar(beatsPerBar, beatUnit),
        playing: at !== null,
      };
    },
    laneName,
    repeatSongOn: () => repeatSong,
    toggleRepeatSong,
    toggleClick,
    onChange: (listener) => listeners.push(listener),
    positionAt,
    clickOn: () => click,
    hits(beat) {
      const at = positionAt(beat.barIndex);
      if (!at) {
        // The first beat past the end: stop when it is heard, after the last hits ring out.
        if (active() && beat.barIndex >= 0 && !endTimer) {
          const wait = Math.max(0, beat.time - engine.ctx.currentTime) + TAIL_SECONDS;
          endTimer = setTimeout(() => {
            endTimer = undefined;
            if (engine.running) void toggle();
          }, wait * 1000);
        }
        return [];
      }
      const { beatsPerBar, beatUnit, swing } = store.get();
      return drumHits(drums.sections[at.section] as DrumSection, at.bar, beat, {
        beatsPerBar,
        beatUnit,
        swing,
      });
    },
    sync,
  };
}
