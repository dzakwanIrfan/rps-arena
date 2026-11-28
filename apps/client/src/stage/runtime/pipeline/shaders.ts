import { RAMP_ORDER } from '../../palette';

// ADR 015, docs/threejs-immersion/03 section 3. Written GLSL 1 style; WebGLRenderer (WebGL 2 only since r163) compiles
// ShaderMaterial as GLSL ES 3.0 and maps varying, texture2D, and gl_FragColor, so texelFetch and textureSize work.
// None of these shaders include three's colorspace or tonemapping chunks: the G-buffer holds data, and the palette
// colours leave the compositor exactly as the tokens' sRGB bytes.

// One triangle that covers the screen (fewer edges to rasterise than a quad).
export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Scene objects: G-buffer channels R ramp id, G light level, B flags, A object id (each /255).
export const GBUFFER_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// The calibration boards (dev only): the light level runs left to right across each board.
export const CALIBRATION_FRAG = /* glsl */ `
uniform float uRamp;
uniform float uObject;
uniform float uFlags;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(uRamp / 255.0, clamp(vUv.x, 0.0, 1.0), uFlags / 255.0, uObject / 255.0);
}`;

// G-buffer to palette colours, at art resolution: sumi outline, then the ramp with 4x4 Bayer dither ("bokashi").
export const COMPOSITOR_FRAG = /* glsl */ `
#define RAMPS ${RAMP_ORDER.length}
uniform sampler2D tG;
uniform sampler2D tDepth;
uniform sampler2D tPalette;
uniform float uSteps[RAMPS];
uniform float uRoom;
uniform float uInk;

float bayer2(vec2 a) {
  a = floor(a);
  return fract(a.x / 2.0 + a.y * a.y * 0.75);
}
float bayer4(vec2 a) {
  return bayer2(0.5 * a) * 0.25 + bayer2(a);
}
vec3 rampColor(float ramp, float stepIndex) {
  return texelFetch(tPalette, ivec2(int(stepIndex), int(ramp)), 0).rgb;
}
float idAt(ivec2 p) {
  return floor(texelFetch(tG, p, 0).a * 255.0 + 0.5);
}
float depthAt(ivec2 p) {
  return texelFetch(tDepth, p, 0).r;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tG, 0) - 1;
  vec4 g = texelFetch(tG, p, 0);
  float id = floor(g.a * 255.0 + 0.5);
  // Background: the darkest step of the room, never an empty black.
  if (id < 0.5) {
    gl_FragColor = vec4(rampColor(uRoom, 0.0), 1.0);
    return;
  }
  ivec2 right = min(p + ivec2(1, 0), last);
  ivec2 up = min(p + ivec2(0, 1), last);
  ivec2 left = max(p - ivec2(1, 0), ivec2(0));
  ivec2 down = max(p - ivec2(0, 1), ivec2(0));
  // The silhouette on every side, and one pixel between two objects (right and up only, so the line stays 1 px).
  bool edge = idAt(left) < 0.5 || idAt(right) < 0.5 || idAt(up) < 0.5 || idAt(down) < 0.5;
  edge = edge || idAt(right) != id || idAt(up) != id;
  float z = depthAt(p);
  edge = edge || abs(depthAt(right) - z) > 0.002 || abs(depthAt(up) - z) > 0.002;
  if (edge) {
    gl_FragColor = vec4(rampColor(uInk, 0.0), 1.0);
    return;
  }
  float ramp = floor(g.r * 255.0 + 0.5);
  float n = uSteps[int(ramp)];
  float pos = clamp(g.g, 0.0, 1.0) * (n - 1.0);
  float i = floor(pos);
  float s = (pos - i) > bayer4(gl_FragCoord.xy) ? i + 1.0 : i;
  gl_FragColor = vec4(rampColor(ramp, min(s, n - 1.0)), 1.0);
}`;

// Art resolution to the canvas: k whole buffer pixels per art pixel, letterboxed in the room's darkest colour.
export const BLIT_FRAG = /* glsl */ `
uniform sampler2D tFinal;
uniform vec2 uArt;
uniform float uK;
uniform vec2 uOffset;
uniform vec3 uBg;
void main() {
  vec2 a = floor((gl_FragCoord.xy - uOffset) / uK);
  if (a.x < 0.0 || a.y < 0.0 || a.x >= uArt.x || a.y >= uArt.y) {
    gl_FragColor = vec4(uBg, 1.0);
    return;
  }
  gl_FragColor = vec4(texelFetch(tFinal, ivec2(a), 0).rgb, 1.0);
}`;
