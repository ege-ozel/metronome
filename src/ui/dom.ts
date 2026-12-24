export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

/**
 * A tap on the ::backdrop targets the <dialog> itself, but so does one on the dialog's own padding
 * or the gaps between its rows, so only a point outside the box closes it.
 */
export function closeOnBackdropClick(dialog: HTMLDialogElement): void {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });
}

/** Reflects a range input's value as a left-filled/right-empty track (Chrome/WebKit have no
 *  native ::-webkit-slider-progress, unlike Firefox's ::-moz-range-progress already used in
 *  styles.css — this custom property drives the same gradient there). */
export function updateRangeFill(input: HTMLInputElement): void {
  const min = Number(input.min);
  const max = Number(input.max);
  const percent = ((Number(input.value) - min) / (max - min)) * 100;
  input.style.setProperty('--range-fill', `${percent}%`);
}
