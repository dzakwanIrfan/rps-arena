import type { StageProbe } from './capability';

// ADR 015, docs/threejs-immersion/04 section 6.1: makes the stage's WebGL2 context before three.js is downloaded, so
// a software renderer or a missing context never costs the chunk. The context is made here, not by three.js, because
// three logs a console error when it cannot make one, and the E2E scripts fail on any console problem.
// Probed 2026-11-28 (Chrome 158): typeof WebGL2RenderingContext is true even when no context can be made, and
// failIfMajorPerformanceCaveat still returns a SwiftShader context, so neither is a test.

export const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  // MDN WebGL best practices: "Avoid alpha:false, which can be expensive"; the blit writes alpha 1 everywhere.
  alpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
};

export interface WebGLProbe {
  probe: StageProbe;
  canvas: HTMLCanvasElement | null;
  gl: WebGL2RenderingContext | null;
}

export function probeWebGL(): WebGLProbe {
  if (typeof document === 'undefined') return { probe: { ok: false, why: 'no-webgl2' }, canvas: null, gl: null };
  const canvas = document.createElement('canvas');
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
  } catch {
    gl = null;
  }
  if (!gl) return { probe: { ok: false, why: 'no-webgl2' }, canvas: null, gl: null };
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return { probe: { ok: true, renderer }, canvas, gl };
}

// Frees a probe the stage will not use, instead of waiting for garbage collection.
export function releaseProbe(p: WebGLProbe): void {
  try {
    p.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // nothing to free
  }
}
