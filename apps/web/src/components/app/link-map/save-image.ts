/** The picture a person saves from a Link map canvas: sharp enough to zoom into, small enough for every browser. */
const WANTED_RATIO = 4;
const MAX_SIDE = 8192;
/** Safari refuses a canvas of more than 16 million pixels. */
const MAX_PIXELS = 16_000_000;

/** The device pixel ratio to draw the saved picture at: the screen's own at least, then up to 4 where the limits allow. */
export function exportRatio(width: number, height: number, screenRatio: number): number {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const room = Math.min(MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
  return Math.max(1, Math.min(WANTED_RATIO, room), Math.min(screenRatio, room));
}

/** Hands a blob to the browser as a download. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 1000);
}

/** The canvas as a PNG download. The pixels are read when this is called, so the canvas may be redrawn right after. */
export function savePng(canvas: HTMLCanvasElement, fileName: string): void {
  canvas.toBlob((blob) => {
    if (blob !== null) downloadBlob(blob, fileName);
  }, 'image/png');
}
