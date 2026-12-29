/** Calls `lost` when the pointer is cancelled on `canvas` or its window loses focus, after which no release comes; returns what ends the watch. */
export function onPointerLost(canvas: HTMLCanvasElement, lost: () => void): () => void {
  const win = canvas.ownerDocument.defaultView;
  canvas.addEventListener('pointercancel', lost);
  win?.addEventListener('blur', lost);
  return () => {
    canvas.removeEventListener('pointercancel', lost);
    win?.removeEventListener('blur', lost);
  };
}
