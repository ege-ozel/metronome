import type { AudioEngine } from '../engine/audioEngine';
import { swungPosition } from '../engine/timing';
import { format, t } from '../i18n/i18n';
import { LANES, type Lane } from '../state/drums';
import type { Settings } from '../state/settings';
import type { Store } from '../state/store';
import type { Point } from '../viz/drumGeometry';
import { drawDrumRings, laneAt, laneColor, RING_STYLES, type RingStyle } from '../viz/drumRings';
import { frameDue } from '../viz/renderPolicy';
import { byId } from './dom';
import type { DrumEditor } from './drumEditor';

const STYLE_KEY = 'metronome.drumRings';

export interface DrumStage {
  /** Draw on the next frame; keeps drawing while the drums play. */
  invalidate(): void;
}

/** The rings on the stage and the corner buttons around them. */
export function mountDrumStage({
  store,
  engine,
  editor,
  storage,
  onHeardBar,
}: {
  store: Store<Settings>;
  engine: AudioEngine;
  editor: DrumEditor;
  storage: Storage | undefined;
  /** Bar `barIndex` is being heard; called on every frame of it. */
  onHeardBar: (barIndex: number) => void;
}): DrumStage {
  const stage = byId('stage');
  const canvas = byId<HTMLCanvasElement>('drumViz');
  const styleButton = byId<HTMLButtonElement>('drumStyleBtn');
  const repeatButton = byId<HTMLButtonElement>('drumStageRepeatBtn');
  const clickButton = byId<HTMLButtonElement>('drumStageClickBtn');
  const writeButton = byId<HTMLButtonElement>('drumStageWriteBtn');
  const legend = byId('drumLegend');
  const trackLine = byId('drumStageTrack');
  let legendShown = '';
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not supported in this browser.');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let style: RingStyle =
    RING_STYLES.find((name) => name === storage?.getItem(STYLE_KEY)) ?? 'triangle';
  let focus: { lane: Lane; at: Point } | null = null;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let lastFrameMs = 0;
  let size = { width: 0, height: 0 };

  const visible = (): boolean => stage.dataset.viz === 'drums';

  /** Which drums are in the picture, each with its colour; the rows name them already. */
  const renderLegend = (entries: readonly { name: string; color: string }[]): void => {
    const key = JSON.stringify(entries);
    if (key === legendShown) return; // drawing runs every frame
    legendShown = key;
    legend.replaceChildren(
      ...entries.map(({ name, color }) => {
        const item = document.createElement('li');
        item.textContent = name;
        item.style.setProperty('--drum', color);
        return item;
      }),
    );
  };

  const draw = (): void => {
    const s = store.get();
    const heard = engine.heardTime(s.syncOffsetMs);
    const beat = engine.running ? engine.timeline.beatAt(heard) : null;
    if (beat) onHeardBar(beat.barIndex);
    // Silent bars trainer: the rings go away too, as the beat circle does.
    canvas.classList.toggle('is-silent', beat?.silent ?? false);
    const shown = editor.view(beat?.barIndex ?? 0);
    if (!shown || size.width === 0) return;
    const perBeat = Math.max(1, 16 / shown.beatUnit);
    // Past the end of the song, or in the count-in, the figures stay unlit.
    const position =
      beat && shown.playing
        ? beat.beatInBar * perBeat +
          swungPosition((heard - beat.time) / beat.duration, perBeat, s.swing)
        : null;
    const css = getComputedStyle(canvas);
    const details: string[] = [];
    if (shown.section.repeat > 1) {
      details.push(format('drums.passOf', { n: shown.pass + 1, total: shown.section.repeat }));
    }
    if (shown.nextName !== null) details.push(format('drums.nextUp', { name: shown.nextName }));
    writeButton.hidden = !shown.empty;
    const track = editor.trackText();
    trackLine.hidden = !track;
    if (trackLine.textContent !== (track ?? '')) trackLine.textContent = track;
    const light = s.theme === 'light';
    renderLegend(
      style === 'rows'
        ? []
        : LANES.filter((l) => /[1-9]/.test(shown.section.lanes[l])).map((l) => ({
            name: editor.laneName(l),
            color: laneColor(l, light),
          })),
    );
    drawDrumRings(context, size, {
      ...shown,
      // While playing the figures have the middle to themselves.
      title: shown.empty || engine.running ? '' : shown.section.name,
      details: shown.empty || engine.running ? [] : details,
      position,
      style,
      names: Object.fromEntries(LANES.map((l) => [l, editor.laneName(l)])) as Record<Lane, string>,
      focus: focus && { ...focus, label: editor.laneName(focus.lane) },
      reducedMotion: reducedMotion.matches,
      light,
      ink: css.color,
      muted: css.getPropertyValue('--muted').trim() || css.color,
      accent: css.getPropertyValue('--accent-color').trim(),
    });
  };

  const onFrame = (now: number): void => {
    frame = 0;
    if (!visible()) return;
    if (!engine.running || frameDue(now, lastFrameMs)) {
      lastFrameMs = now;
      draw();
    }
    if (engine.running && !document.hidden) invalidate();
  };

  function invalidate(): void {
    if (frame === 0) frame = requestAnimationFrame(onFrame);
  }

  const renderButtons = (): void => {
    const key = `drums.style.${style}` as const;
    styleButton.textContent = `${t(key)} · ${RING_STYLES.indexOf(style) + 1}/${RING_STYLES.length}`;
    repeatButton.setAttribute('aria-pressed', String(editor.repeatSongOn()));
    clickButton.setAttribute('aria-pressed', String(editor.clickOn()));
  };

  new ResizeObserver(() => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    size = { width: rect.width, height: rect.height };
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }).observe(canvas);

  styleButton.addEventListener('click', () => {
    style = RING_STYLES[(RING_STYLES.indexOf(style) + 1) % RING_STYLES.length] as RingStyle;
    storage?.setItem(STYLE_KEY, style);
    renderButtons();
    invalidate();
  });
  const point = (event: PointerEvent): void => {
    const shown = editor.view(0);
    if (!shown) return;
    const beat = engine.running
      ? engine.timeline.beatAt(engine.heardTime(store.get().syncOffsetMs))
      : null;
    const at: Point = [event.offsetX, event.offsetY];
    const lane = laneAt(size, { ...(editor.view(beat?.barIndex ?? 0) ?? shown), style }, at);
    clearTimeout(focusTimer);
    focus = lane && { lane, at };
    // A finger leaves no hover behind, so its label goes away by itself.
    if (focus && event.pointerType !== 'mouse') {
      focusTimer = setTimeout(() => {
        focus = null;
        invalidate();
      }, 2500);
    }
    invalidate();
  };
  canvas.addEventListener('pointerdown', point);
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') point(event);
  });
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    focus = null;
    invalidate();
  });
  repeatButton.addEventListener('click', () => editor.toggleRepeatSong());
  clickButton.addEventListener('click', () => editor.toggleClick());
  byId('drumStageEditBtn').addEventListener('click', () => editor.edit());
  writeButton.addEventListener('click', () => editor.edit());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) invalidate();
  });
  reducedMotion.addEventListener('change', invalidate);
  store.subscribe(() => {
    renderButtons(); // the view's name follows the language
    invalidate();
  });
  editor.onChange(() => {
    renderButtons();
    invalidate();
  });
  renderButtons();

  return { invalidate };
}
