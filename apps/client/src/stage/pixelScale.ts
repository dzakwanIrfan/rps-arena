// ADR 015, docs/threejs-immersion/04 section 2: one art pixel is always k whole buffer pixels, so its edges stay sharp
// at any devicePixelRatio. The browser's `image-rendering: pixelated` only scales by whole multiples and smooths the
// rest (MDN), which is why the stage upscales in its own blit pass.

// Size of one art pixel in CSS px (doc 03 section 1; Fase 2 may choose 3).
export const ART_CSS_PX = 2;
// The brief's cap: never render more than two buffer pixels per CSS px.
export const MAX_DPR = 2;

export interface ArtGrid {
  dprEff: number;
  // Buffer pixels per art pixel.
  k: number;
  // Drawing buffer size, in buffer pixels.
  device: [number, number];
  // G-buffer size, in art pixels.
  art: [number, number];
  // Buffer pixels left over (letterbox), split between both sides by the blit.
  pad: [number, number];
}

export function artGrid({
  cssW,
  cssH,
  dpr,
  artCss = ART_CSS_PX,
  devicePx,
}: {
  cssW: number;
  cssH: number;
  dpr: number;
  artCss?: number;
  // The exact size in device pixels from ResizeObserver 'device-pixel-content-box', when the browser gives it.
  devicePx?: [number, number] | null;
}): ArtGrid {
  const native = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const dprEff = Math.min(native, MAX_DPR);
  const toBuffer = (css: number, exact: number | undefined) =>
    Math.max(1, exact !== undefined ? Math.round((exact * dprEff) / native) : Math.round(css * dprEff));
  const device: [number, number] = [toBuffer(cssW, devicePx?.[0]), toBuffer(cssH, devicePx?.[1])];
  const k = Math.max(1, Math.round(artCss * dprEff));
  const art: [number, number] = [Math.max(1, Math.floor(device[0] / k)), Math.max(1, Math.floor(device[1] / k))];
  const pad: [number, number] = [Math.max(0, device[0] - art[0] * k), Math.max(0, device[1] - art[1] * k)];
  return { dprEff, k, device, art, pad };
}
