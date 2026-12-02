/* global document, window, URL */
/**
 * Internal links, saved pictures: the same rules as the app's `save-image.ts`. A Link map canvas is saved whole, on the
 * ground of the theme the page is in, at up to four times the screen's pixels and never past what a browser draws.
 */
const WANTED_RATIO = 4;
const MAX_SIDE = 8192;
// Safari refuses a canvas of more than 16 million pixels
const MAX_PIXELS = 16_000_000;

export function exportRatio(width, height, screenRatio) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const room = Math.min(MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
  return Math.max(1, Math.min(WANTED_RATIO, room), Math.min(screenRatio, room));
}

/** The canvas as a PNG download; its pixels are read when this is called, so the canvas may be redrawn right after. */
export function savePng(canvas, fileName) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }, 'image/png');
}
