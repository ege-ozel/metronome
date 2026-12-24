export interface RenderPolicyInput {
  running: boolean;
  /** `document.hidden` — the page is in a background tab, or the window is minimised. */
  hidden: boolean;
}

/**
 * Whether the visualiser should request another animation frame after the one just drawn.
 * Nothing here affects *when* a click sounds; the audio scheduler runs on its own worker tick.
 */
export function shouldAnimate(input: RenderPolicyInput): boolean {
  return input.running && !input.hidden;
}

/** Caps the animation near 60 fps: 120-144 Hz screens skip every other frame. */
export function frameDue(nowMs: number, lastMs: number): boolean {
  return nowMs - lastMs >= 12.6;
}
