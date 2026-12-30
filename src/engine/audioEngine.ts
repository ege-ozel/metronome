import type { PcmData } from '../sounds/pcm';
import type { Lane } from '../state/drums';
import type { BeatLevel } from '../state/settings';
import { BeatTimeline } from './beatTimeline';
import { computeHeardTime } from './clock';
import type { DrumHit } from './drumPlayer';
import { type PolyBeatEvent, type PolyPattern, PolyScheduler } from './polyScheduler';
import { type BeatEvent, type Pattern, Scheduler, type SchedulerStats } from './scheduler';
import { makeSoftClipCurve, SOFT_CLIP_CURVE_SIZE, SOFT_CLIP_DOMAIN } from './softClip';

export type SoundSlot = 'accent' | 'normal';
export type PolySoundSlot = 'polyA' | 'polyB';

const DRUM_GAIN: Record<number, number> = { 1: 0.8, 2: 1.25, 3: 0.3 };

export interface AudioEngineOptions {
  getPattern: (barIndex: number) => Pattern;
  getPolyPattern: () => PolyPattern;
  /** The standard scheduler is about to start counting from bar 0. */
  onRunStart?: () => void;
  /** Bars to count in before bar 0, asked when playing starts. */
  getCountInBars?: () => number;
  /** Drum hits that fall inside a beat that was just scheduled. */
  getDrumHits?: (beat: BeatEvent) => readonly DrumHit[];
  onRunStop?: () => void;
}

// 50ms of silence, looped. iOS Safari puts a page in the "Ambient" audio session category
// (silenced by the Ring/Silent switch) until a real <audio>/<video> element is actively
// playing on the page; Web Audio alone never triggers that switch. Keeping this looping
// silently in the background makes Web Audio output audible with the switch engaged.
const SILENT_LOOP_SRC =
  'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YSADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

/**
 * Transparent soft limiter on the master output: wired to `ctx.destination`, returns the node to
 * feed. Two coincident poly accents can sum past 2.7, and this keeps the output under 1.0 while
 * leaving everything below the knee untouched. A WaveShaper rather than a DynamicsCompressorNode,
 * because the compressor adds ~6 ms of latency that would break heard-time sync.
 */
function createSoftLimiter(ctx: AudioContext): AudioNode {
  // The shaper only reads [-1, 1]. Scaling down by the domain and building the curve over the
  // full domain means the limited signal comes out in original units, so no post-gain is needed.
  const input = ctx.createGain();
  input.gain.value = 1 / SOFT_CLIP_DOMAIN;
  const shaper = ctx.createWaveShaper();
  shaper.curve = makeSoftClipCurve(SOFT_CLIP_CURVE_SIZE, SOFT_CLIP_DOMAIN);
  shaper.oversample = 'none';
  input.connect(shaper);
  shaper.connect(ctx.destination);
  return input;
}

/** Polyrhythm click gain per beat level. Tuned by ear: medium sits between normal and accent.
 *  Kept below the earlier 1 / 1.1 / 1.35 so a lone accent stays near the limiter's knee. */
function polyLevelGain(level: BeatLevel): number {
  return level === 'accent' ? 1.08 : level === 'medium' ? 0.88 : 0.8;
}

/** How long stop() keeps the context running before suspending it (see `stop`). */
const IDLE_SUSPEND_MS = 45_000;
/** How long a `resume()` may take before the context is treated as wedged (see `ensureRunning`). */
const RESUME_TIMEOUT_MS = 1500;

/** True if `promise` fulfils within `ms`; false if it rejects or is still pending by then. */
function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });
}

export class AudioEngine {
  private _ctx: AudioContext;
  readonly timeline = new BeatTimeline<BeatEvent>();
  readonly polyTimelineA = new BeatTimeline<PolyBeatEvent>();
  readonly polyTimelineB = new BeatTimeline<PolyBeatEvent>();
  private master: GainNode;
  private readonly scheduler: Scheduler;
  private readonly polyScheduler: PolyScheduler;
  private readonly getPolyPattern: () => PolyPattern;
  private readonly onRunStart: (() => void) | undefined;
  private readonly onRunStop: (() => void) | undefined;
  private readonly getCountInBars: (() => number) | undefined;
  private readonly worker: Worker;
  private readonly buffers: Record<SoundSlot, AudioBuffer | null> = { accent: null, normal: null };
  private readonly polyBuffers: Record<PolySoundSlot, AudioBuffer | null> = {
    polyA: null,
    polyB: null,
  };
  private readonly drumBuffers: Partial<Record<Lane, AudioBuffer>> = {};
  /** The ringing open hat, which the next hat stops. */
  private openHat: AudioBufferSourceNode | undefined;
  private readonly getDrumHits: AudioEngineOptions['getDrumHits'];
  /** A drum song's track: the source playing now and the gain that mutes it. */
  private track:
    | { source: AudioBufferSourceNode; gain: GainNode; bars: GainNode; ends: number }
    | undefined;
  private trackMuted = false;
  private readonly active = new Set<AudioBufferSourceNode>();
  private readonly silentUnlock: HTMLAudioElement;
  /** The last volume `setVolume` was given, so `recoverContext()`'s fresh master gain starts at
   *  the user's actual setting instead of the node default of 1.0 (full volume). */
  private volume = 1;
  /** Per-level gains for the main scheduler's beats, kept in sync with Settings by the caller
   *  (see `setVolume`'s pattern). Defaults match the pre-slider hardcoded mix. */
  private accentGain = 1;
  private mediumGain = 0.6;
  private normalGain = 1;
  /** Pending delayed suspend after stop() (see `stop`). */
  private idleSuspendTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(opts: AudioEngineOptions) {
    this.getPolyPattern = opts.getPolyPattern;
    this.onRunStart = opts.onRunStart;
    this.onRunStop = opts.onRunStop;
    this.getCountInBars = opts.getCountInBars;
    this.getDrumHits = opts.getDrumHits;
    this.scheduler = new Scheduler({
      getPattern: opts.getPattern,
      onBeat: (b) => {
        this.playBeat(b);
        for (const hit of this.getDrumHits?.(b) ?? []) this.playDrum(hit);
      },
      onSubdivision: (time) => this.playSubdivision(time),
    });
    this.polyScheduler = new PolyScheduler({
      getPattern: opts.getPolyPattern,
      onEvent: (e) => this.playPolyBeat(e),
    });
    this.worker = new Worker(new URL('./timerWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = () => {
      const now = this._ctx.currentTime;
      this.scheduler.tick(now);
      this.polyScheduler.tick(now);
    };
    this.silentUnlock = new Audio(SILENT_LOOP_SRC);
    this.silentUnlock.loop = true;
    this.silentUnlock.volume = 0;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.tryResume();
    });
    window.addEventListener('pageshow', this.tryResume);
    this._ctx = this.createContext();
    this.master = this.createMaster();
  }

  get ctx(): AudioContext {
    return this._ctx;
  }

  private createContext(): AudioContext {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    ctx.addEventListener('statechange', this.tryResume);
    return ctx;
  }

  private createMaster(): GainNode {
    const master = this._ctx.createGain();
    master.gain.value = this.volume;
    master.connect(createSoftLimiter(this._ctx));
    return master;
  }

  private readonly tryResume = () => {
    // Device change or OS interruption while playing: try to get the clock running again.
    if (!this.scheduler.isRunning && !this.polyScheduler.isRunning) return;
    if (this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
    if (this.silentUnlock.paused) this.silentUnlock.play().catch(() => {});
  };

  /**
   * `AudioContext.resume()` can hang forever instead of ever settling — once that happens, per
   * spec every later `resume()` call on the same context returns that same stuck promise, so the
   * context can never recover on its own. `ensureRunning` calls this when a resume times out,
   * to throw the wedged context away and build a fresh one.
   */
  private recoverContext(): void {
    if (this.scheduler.isRunning || this.polyScheduler.isRunning) return;
    this.cancelIdleSuspend();
    const stale = this._ctx;
    this._ctx = this.createContext();
    this.master = this.createMaster();
    stale.close().catch(() => {});
  }

  get running(): boolean {
    return this.scheduler.isRunning || this.polyScheduler.isRunning;
  }

  get sampleRate(): number {
    return this.ctx.sampleRate;
  }

  get stats(): SchedulerStats {
    return this.scheduler.stats;
  }

  private cancelIdleSuspend(): void {
    clearTimeout(this.idleSuspendTimer);
    this.idleSuspendTimer = undefined;
  }

  /**
   * Resumes the context, but never waits on a wedged `resume()` (see `recoverContext`): after
   * RESUME_TIMEOUT_MS the context is rebuilt and resumed once more. Chrome lets the fresh context
   * start without a new gesture (sticky user activation), so this recovers silently there.
   * Throws only if the fresh context is stuck too.
   */
  private async ensureRunning(): Promise<void> {
    this.cancelIdleSuspend();
    if (this._ctx.state === 'running') return;
    if (await settlesWithin(this._ctx.resume(), RESUME_TIMEOUT_MS)) return;
    this.recoverContext();
    if (await settlesWithin(this._ctx.resume(), RESUME_TIMEOUT_MS * 2)) return;
    throw new Error('AudioContext.resume() did not settle');
  }

  /** Must be called from a user gesture (autoplay policy). */
  async start(): Promise<void> {
    if (this.scheduler.isRunning || this.polyScheduler.isRunning) return;
    // Started from the same gesture as the resume below: iOS only exempts Web Audio from the
    // Ring/Silent switch while a real media element is actively playing on the page. Not
    // awaited: the call is what has to happen inside the gesture, and a play() promise that
    // never settles must not hold up the start.
    this.silentUnlock.play().catch(() => {});
    await this.ensureRunning();
    this.timeline.clear();
    this.polyTimelineA.clear();
    this.polyTimelineB.clear();
    const now = this.ctx.currentTime;
    if (this.getPolyPattern().polyrhythm.enabled) {
      this.polyScheduler.start(now);
    } else {
      this.onRunStart?.();
      this.scheduler.start(now, this.getCountInBars?.() ?? 0);
    }
    this.worker.postMessage('start');
  }

  /**
   * Swaps between the standard and polyrhythm schedulers while playing, following the current
   * `polyrhythm.enabled`. Synchronous and gesture-free: the AudioContext, silent-unlock loop and
   * worker tick are already running, so only the schedulers, pending clicks and timelines change.
   * A no-op when stopped (start() picks the mode) or already in the requested mode.
   */
  switchMode(): void {
    if (!this.running) return;
    const poly = this.getPolyPattern().polyrhythm.enabled;
    if (poly === this.polyScheduler.isRunning) return;
    this.scheduler.stop();
    this.polyScheduler.stop();
    // Drop clicks the old mode already queued inside its look-ahead window.
    this.stopSources();
    this.timeline.clear();
    this.polyTimelineA.clear();
    this.polyTimelineB.clear();
    const now = this.ctx.currentTime;
    if (poly) {
      this.onRunStop?.();
      this.polyScheduler.start(now);
    } else {
      this.onRunStart?.();
      this.scheduler.start(now);
    }
  }

  stop(): void {
    this.onRunStop?.();
    this.scheduler.stop();
    this.polyScheduler.stop();
    this.worker.postMessage('stop');
    this.stopSources();
    this.timeline.clear();
    this.polyTimelineA.clear();
    this.polyTimelineB.clear();
    this.silentUnlock.pause();
    // A running context holds the audio hardware clock open and drains battery in silence, but
    // waking it up again is exactly where Android's resume() sometimes hangs. So it is suspended
    // only after IDLE_SUSPEND_MS without playback: a quick stop/start never needs a resume.
    this.cancelIdleSuspend();
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = undefined;
      if (this.running) return;
      this._ctx.suspend().catch(() => {
        // Nothing to do: the context is already closed or the browser refused.
      });
    }, IDLE_SUSPEND_MS);
  }

  private stopSources(): void {
    for (const source of this.active) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    this.active.clear();
    this.openHat = undefined;
    this.track = undefined;
  }

  /** When the track now playing runs out, on the audio clock. */
  get trackEndsAt(): number | undefined {
    return this.track?.ends;
  }

  /** Starts the track at `time` on the audio clock, `offset` seconds into it, ending the one
   *  still playing there. */
  playTrack(buffer: AudioBuffer, time: number, offset = 0): void {
    this.stopTrack(time);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = this.trackMuted ? 0 : 1;
    // A second gain for silent bars, so that they and the mute button never undo each other.
    const bars = this.ctx.createGain();
    source.connect(bars);
    bars.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      this.active.delete(source);
      source.disconnect();
      bars.disconnect();
      gain.disconnect();
    };
    this.active.add(source);
    this.track = { source, gain, bars, ends: time + buffer.duration - offset };
    source.start(time, offset);
  }

  stopTrack(time = this.ctx.currentTime): void {
    this.track?.source.stop(time);
    this.track = undefined;
  }

  /** Silences the track from `time` on, or lets it be heard again. */
  setTrackSilent(silent: boolean, time: number): void {
    this.track?.bars.gain.setTargetAtTime(silent ? 0 : 1, time, 0.005);
  }

  setTrackMuted(muted: boolean): void {
    this.trackMuted = muted;
    this.track?.gain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.01);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.01);
  }

  setAccentGain(gain: number): void {
    this.accentGain = gain;
  }

  setMediumGain(gain: number): void {
    this.mediumGain = gain;
  }

  setNormalGain(gain: number): void {
    this.normalGain = gain;
  }

  setSound(slot: SoundSlot, pcm: PcmData): void {
    this.buffers[slot] = this.toBuffer(pcm);
  }

  setPolySound(slot: PolySoundSlot, pcm: PcmData): void {
    this.polyBuffers[slot] = this.toBuffer(pcm);
  }

  setDrum(lane: Lane, pcm: PcmData): void {
    this.drumBuffers[lane] = this.toBuffer(pcm);
  }

  /** Note: decodeAudioData detaches `bytes`; pass a copy if you still need them. */
  async decode(bytes: ArrayBuffer): Promise<PcmData> {
    const buffer = await this.ctx.decodeAudioData(bytes);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
      buffer.getChannelData(i),
    );
    return { sampleRate: buffer.sampleRate, channels };
  }

  async preview(pcm: PcmData, levelGain = 1): Promise<void> {
    await this.ensureRunning();
    const source = this.ctx.createBufferSource();
    source.buffer = this.toBuffer(pcm);
    const gain = this.ctx.createGain();
    gain.gain.value = levelGain;
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(this.ctx.currentTime + 0.01);
  }

  heardTime(syncOffsetMs: number): number {
    const timestamp =
      typeof this.ctx.getOutputTimestamp === 'function' ? this.ctx.getOutputTimestamp() : null;
    return computeHeardTime({
      timestamp,
      perfNow: performance.now(),
      currentTime: this.ctx.currentTime,
      outputLatency: this.ctx.outputLatency || this.ctx.baseLatency || 0,
      syncOffsetMs,
    });
  }

  private playBeat(beat: BeatEvent): void {
    this.timeline.push(beat);
    if (beat.silent || beat.level === 'mute') return;
    // `medium` borrows the accent buffer (no separate sound slot) at a quieter gain, sitting
    // between the unaccented click and a full accent.
    const buffer = this.buffers[beat.level === 'medium' ? 'accent' : beat.level];
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const levelGain =
      beat.level === 'accent'
        ? this.accentGain
        : beat.level === 'medium'
          ? this.mediumGain
          : this.normalGain;
    const gain = this.ctx.createGain();
    gain.gain.value = levelGain;
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      this.active.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    this.active.add(source);
    source.start(beat.time);
  }

  private playPolyBeat(beat: PolyBeatEvent): void {
    (beat.layer === 'A' ? this.polyTimelineA : this.polyTimelineB).push(beat);
    const { levelsA, levelsB } = this.getPolyPattern().polyrhythm;
    const [ownLevels, otherLevels] = beat.layer === 'A' ? [levelsA, levelsB] : [levelsB, levelsA];
    const level = ownLevels?.[beat.index] ?? 'normal';
    if (level === 'mute') return;
    const buffer = this.polyBuffers[beat.layer === 'A' ? 'polyA' : 'polyB'];
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    let value = polyLevelGain(level);
    // Both layers hitting at once (the downbeat, at least) used to sum to ~2.7x a click and get
    // squashed audibly by the soft limiter. Scale the pair so together they carry the energy of
    // the louder one alone (equal power): as loud to the ear as that click, with ~1.4x its peak
    // instead of 2x. Scaling to equal *peak* made the downbeat sound weaker than a lone accent.
    // Both events see the same two levels, so they agree.
    const otherLevel =
      beat.otherIndex === undefined ? 'mute' : (otherLevels?.[beat.otherIndex] ?? 'normal');
    if (otherLevel !== 'mute') {
      const other = polyLevelGain(otherLevel);
      value *= Math.max(value, other) / Math.hypot(value, other);
    }
    gain.gain.value = value;
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      this.active.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    this.active.add(source);
    source.start(beat.time);
  }

  private playDrum({ lane, time, value }: DrumHit): void {
    const buffer = this.drumBuffers[lane];
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = DRUM_GAIN[value] ?? 0.8;
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      this.active.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    this.active.add(source);
    source.start(time);
    if (lane === 'hat' || lane === 'openHat') {
      // Scheduled on the audio clock, so the choke lands exactly on the new hit.
      this.openHat?.stop(time);
      this.openHat = lane === 'openHat' ? source : undefined;
    }
  }

  /** Quieter click between beats, always the "normal" sound regardless of the surrounding beat's level. */
  private playSubdivision(time: number): void {
    const buffer = this.buffers.normal;
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.4;
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      this.active.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    this.active.add(source);
    source.start(time);
  }

  private toBuffer(pcm: PcmData): AudioBuffer {
    const length = Math.max(1, ...pcm.channels.map((c) => c.length));
    const buffer = this.ctx.createBuffer(Math.max(1, pcm.channels.length), length, pcm.sampleRate);
    pcm.channels.forEach((channel, i) => {
      buffer.copyToChannel(channel, i);
    });
    return buffer;
  }
}
