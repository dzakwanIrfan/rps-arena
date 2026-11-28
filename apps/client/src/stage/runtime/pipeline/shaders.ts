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
uniform float uPaper;
uniform float uAsh;
uniform float uTerracotta;
// Fase 4 effects, in art pixels: ring (centre x, y, radius, push +1 out / -1 in), flash (x, y, radius), kento (0/1).
uniform vec4 uRing;
uniform vec3 uFlash;
uniform float uKento;
// Fase 5, the Liar's Table: the room one step darker (the call phase), and the tribunal palette 0..3.
uniform float uRoomDim;
uniform float uTribunal;
// Fase 6, the quality tier (doc 04 section 3): the halo around lit pixels is off at the low tier.
uniform float uHalo;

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
// Flag bit 1: the pixel gives light (lantern paper, the ember).
bool emissiveAt(ivec2 p) {
  return mod(floor(texelFetch(tG, p, 0).b * 255.0 + 0.5), 2.0) > 0.5;
}

bool flagAt(ivec2 p, float bit) {
  return mod(floor(floor(texelFetch(tG, p, 0).b * 255.0 + 0.5) / bit), 2.0) > 0.5;
}

// The colour of the object at p (no outline): its ramp, dithered between steps ("bokashi"). A loser (flag 4) is
// painted from the ash ramp, the palette swap of the 2D stage.
vec3 fill(ivec2 p) {
  vec4 g = texelFetch(tG, p, 0);
  float ramp = flagAt(p, 4.0) ? uAsh : floor(g.r * 255.0 + 0.5);
  float n = uSteps[int(ramp)];
  float pos = clamp(g.g, 0.0, 1.0) * (n - 1.0);
  float i = floor(pos);
  float s = min((pos - i) > bayer4(gl_FragCoord.xy) ? i + 1.0 : i, n - 1.0);
  if (abs(ramp - uRoom) < 0.5) {
    s = max(s - uRoomDim, 0.0);
    // The tribunal (doc 02 section 7): 1 a step darker; 2 the brightest steps turn dark red; 3 the room is only dark
    // red and ink. Terracotta-shade is the palette's one dark red, and only the room changes: the cards keep theirs.
    if (uTribunal > 0.5) {
      s = max(s - 1.0, 0.0);
      if (uTribunal > 2.5) return s >= 2.0 ? rampColor(uTerracotta, 0.0) : rampColor(uInk, 0.0);
      if (uTribunal > 1.5 && s >= n - 3.0) return rampColor(uTerracotta, 0.0);
    }
  }
  return rampColor(ramp, s);
}

// The sumi outline at p: the silhouette on every side, and one pixel between two objects (right and up only, so the
// line stays 1 px). Your own piece (flag 2) wears the terracotta frame of the selected move.
bool edgeAt(ivec2 p, ivec2 last) {
  float id = idAt(p);
  if (id < 0.5) return false;
  ivec2 right = min(p + ivec2(1, 0), last);
  ivec2 up = min(p + ivec2(0, 1), last);
  ivec2 left = max(p - ivec2(1, 0), ivec2(0));
  ivec2 down = max(p - ivec2(0, 1), ivec2(0));
  bool edge = idAt(left) < 0.5 || idAt(right) < 0.5 || idAt(up) < 0.5 || idAt(down) < 0.5;
  edge = edge || idAt(right) != id || idAt(up) != id;
  float z = depthAt(p);
  return edge || abs(depthAt(right) - z) > 0.002 || abs(depthAt(up) - z) > 0.002;
}

void main() {
  ivec2 last = textureSize(tG, 0) - 1;
  vec2 frag = gl_FragCoord.xy;
  ivec2 p = ivec2(frag);
  // Shockwave (Fase 4): inside the ring's band, read one art pixel further out (or in, for a seal), so the picture
  // bends without a single colour outside the palette.
  if (uRing.z > 0.0) {
    vec2 d = frag - uRing.xy;
    float r = length(d);
    if (abs(r - uRing.z) < 1.5 && r > 0.0) p = clamp(p + ivec2(round(normalize(d) * uRing.w)), ivec2(0), last);
  }
  // Kento slip (Fase 4, 60 ms at the impact): the ink layer reads one pixel right, the colour layer one pixel left.
  ivec2 inkAt = uKento > 0.5 ? min(p + ivec2(1, 0), last) : p;
  ivec2 colorAt = uKento > 0.5 ? max(p - ivec2(1, 0), ivec2(0)) : p;
  // Local flash (Fase 4, 60 ms, ADR 013): paper at 60% dither coverage, only around the impact, never the screen.
  if (uFlash.z > 0.0 && distance(frag, uFlash.xy) < uFlash.z && bayer4(frag) < 0.6) {
    gl_FragColor = vec4(rampColor(uPaper, uSteps[int(uPaper)] - 1.0), 1.0);
    return;
  }
  // Halo instead of bloom (doc 03 section 3, step 5): a one-pixel ring of paper at half dither coverage around a pixel
  // that gives light, so a glow stays inside the palette.
  ivec2 left = max(p - ivec2(1, 0), ivec2(0));
  ivec2 right = min(p + ivec2(1, 0), last);
  ivec2 up = min(p + ivec2(0, 1), last);
  ivec2 down = max(p - ivec2(0, 1), ivec2(0));
  bool nearLight = !emissiveAt(p) && (emissiveAt(left) || emissiveAt(right) || emissiveAt(up) || emissiveAt(down));
  if (uHalo > 0.5 && nearLight && bayer4(frag) < 0.5) {
    gl_FragColor = vec4(rampColor(uPaper, uSteps[int(uPaper)] - 1.0), 1.0);
    return;
  }
  if (edgeAt(inkAt, last)) {
    gl_FragColor = vec4(flagAt(inkAt, 2.0) ? rampColor(uTerracotta, 0.0) : rampColor(uInk, 0.0), 1.0);
    return;
  }
  // Background: the darkest step of the room, never an empty black.
  if (idAt(colorAt) < 0.5) {
    gl_FragColor = vec4(rampColor(uRoom, 0.0), 1.0);
    return;
  }
  gl_FragColor = vec4(fill(colorAt), 1.0);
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

// Every scene object (doc 03 section 4): light is one number on top of the step the sprite or the builder baked in;
// the colour comes only from the ramp. InstancedMesh works too (three defines USE_INSTANCING and instanceMatrix).
export const STAGE_VERT = /* glsl */ `
attribute float aRamp;
attribute float aBase;
varying float vRamp;
varying float vBase;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vec4 local = vec4(position, 1.0);
  vec3 n = normal;
#ifdef USE_INSTANCING
  local = instanceMatrix * local;
  n = mat3(instanceMatrix) * n;
#endif
  vec4 world = modelMatrix * local;
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vRamp = aRamp;
  vBase = aBase;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const STAGE_FRAG = /* glsl */ `
#define MAX_BLOBS 8
uniform float uObject;
uniform float uGlow;
uniform float uFlags;
uniform float uReceive;
uniform float uWeave;
uniform float uAmbient;
uniform float uSky;
uniform vec3 uSkyDir;
uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform vec2 uLampCos;
uniform float uLamp;
uniform vec3 uLanternPos;
uniform float uLantern;
uniform float uLanternRadius;
uniform vec3 uBlobs[MAX_BLOBS];
uniform float uBlobCount;
uniform float uMid;
uniform float uContrast;
varying float vRamp;
varying float vBase;
varying vec3 vNormal;
varying vec3 vWorld;

void main() {
  vec3 N = normalize(vNormal);
  float light = uAmbient + uSky * max(dot(N, uSkyDir), 0.0);
  vec3 toLamp = uLampPos - vWorld;
  vec3 L = normalize(toLamp);
  float cone = smoothstep(uLampCos.y, uLampCos.x, dot(-L, uLampDir));
  light += uLamp * cone * max(dot(N, L), 0.0);
  vec3 toLantern = uLanternPos - vWorld;
  float d = length(toLantern);
  light += uLantern * max(dot(N, toLantern / d), 0.0) * clamp(1.0 - d / uLanternRadius, 0.0, 1.0);
  float level = vBase + (light - uMid) * uContrast;
  // Blob shadows on the surfaces that receive them: two hard steps, so the edge stays a pixel edge.
  if (uReceive > 0.5) {
    for (int i = 0; i < MAX_BLOBS; i++) {
      if (float(i) >= uBlobCount) break;
      vec2 q = (vWorld.xz - uBlobs[i].xy) / uBlobs[i].z;
      float r = dot(q, q);
      if (r < 1.0) level -= r < 0.45 ? 0.3 : 0.15;
    }
  }
  // Tatami weave: rows of rush one step apart, drawn only where a row is at least two art pixels wide, so the far
  // floor does not turn into moire.
  if (uWeave > 0.0 && fwidth(vWorld.x) * 2.0 < uWeave) level += (mod(floor(vWorld.x / uWeave), 2.0) - 0.5) * 0.1;
  // A light source keeps its own brightness.
  if (mod(uFlags, 2.0) > 0.5) level = vBase;
  // Fase 6: uGlow lifts an object by ramp steps (the lantern's pulse on the taiko, the ofuda's glow as it seals).
  level += uGlow;
  gl_FragColor = vec4(vRamp / 255.0, clamp(level, 0.0, 1.0), uFlags / 255.0, uObject / 255.0);
}`;
