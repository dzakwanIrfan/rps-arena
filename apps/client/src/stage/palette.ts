// ADR 015, docs/threejs-immersion/03 section 2: the stage's colours are the tokens of styles/tokens.css and nothing
// else. Ramps are read from the live CSS custom properties (like lib/motion.ts reads durations), so a theme switch only
// re-reads them. Hex values are parsed here, never through THREE.Color: with colour management on, THREE.Color turns
// sRGB into linear values, and writing those raw would put a colour on screen that is not the token.

export type RampId = 'ink' | 'stone' | 'paper' | 'steel' | 'terracotta' | 'sage' | 'ochre' | 'ash' | 'room';

// The row of each ramp in the palette texture; the shaders use these indexes.
export const RAMP_ORDER: readonly RampId[] = ['ink', 'stone', 'paper', 'steel', 'terracotta', 'sage', 'ochre', 'ash', 'room'];
export const rampIndex = (id: RampId): number => RAMP_ORDER.indexOf(id);

// Material ramps, dark to light: the same in both themes, like the sprite sheet (doc 03 section 2.1).
const MATERIAL_RAMPS: Readonly<Record<Exclude<RampId, 'room'>, readonly string[]>> = {
  ink: ['--mat-outline'],
  stone: ['--mat-stone-shade', '--mat-stone', '--mat-stone-hi'],
  paper: ['--mat-paper-line', '--mat-paper'],
  steel: ['--mat-ash-shade', '--mat-ash', '--mat-steel'],
  terracotta: ['--mat-terracotta-shade', '--mat-terracotta'],
  sage: ['--mat-sage-shade', '--mat-sage'],
  ochre: ['--mat-ochre-shade', '--mat-ochre', '--mat-ochre-hi'],
  ash: ['--mat-ash-shade', '--mat-ash'],
};

// The room is made of the theme's own surfaces, sorted by luminance at read time (doc 03 section 2.2).
const ROOM_TOKENS: readonly string[] = ['--bg', '--surface', '--raised', '--sunken', '--line', '--edge', '--shadow'];

// Parchment values, for when no stylesheet is there (Vitest, the first frame). Same numbers as tokens.css.
export const FALLBACK_TOKENS: Readonly<Record<string, string>> = {
  '--mat-outline': '#2e2a25',
  '--mat-stone': '#a9a193',
  '--mat-stone-shade': '#7a7366',
  '--mat-stone-hi': '#cfc8b8',
  '--mat-paper': '#f3eee1',
  '--mat-paper-line': '#a39883',
  '--mat-steel': '#dad4c6',
  '--mat-terracotta': '#c8826a',
  '--mat-terracotta-shade': '#8e4c36',
  '--mat-sage': '#a3b49a',
  '--mat-sage-shade': '#5f7558',
  '--mat-ochre': '#d6b36a',
  '--mat-ochre-shade': '#8a6a26',
  '--mat-ochre-hi': '#ebd49a',
  '--mat-ash': '#9e978a',
  '--mat-ash-shade': '#6b655b',
  '--bg': '#dcd3bf',
  '--surface': '#e9e2d0',
  '--raised': '#f1ecdf',
  '--sunken': '#e2dac6',
  '--line': '#c9bea6',
  '--edge': '#7e745f',
  '--shadow': '#b9ae96',
};

// The widest ramp (the room has seven steps); narrower rows repeat their last colour.
export const MAX_STEPS = 7;

export interface Ramp {
  id: RampId;
  // Lowercase "#rrggbb", dark to light.
  colors: string[];
}

export type Rgb = [number, number, number];

// "#c8826a" (or " #C8826A ") to [200, 130, 106]; null for anything else.
export function parseHex(value: string): Rgb | null {
  const match = /^\s*#([0-9a-f]{6})\s*$/i.exec(value);
  if (!match) return null;
  const n = Number.parseInt(match[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = ([r, g, b]: Rgb): string => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

// WCAG relative luminance, only to order the room steps.
export function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

// Every ramp from the tokens; a missing or broken token falls back to its Parchment value.
export function buildRamps(read: (token: string) => string): Ramp[] {
  const rgb = (token: string): Rgb => parseHex(read(token)) ?? parseHex(FALLBACK_TOKENS[token] ?? '')!;
  const material = (Object.keys(MATERIAL_RAMPS) as Exclude<RampId, 'room'>[]).map(
    (id): Ramp => ({ id, colors: MATERIAL_RAMPS[id].map((t) => toHex(rgb(t))) }),
  );
  const room = ROOM_TOKENS.map((t) => rgb(t)).sort((a, b) => luminance(a) - luminance(b));
  const all = [...material, { id: 'room' as const, colors: room.map(toHex) }];
  return RAMP_ORDER.map((id) => all.find((r) => r.id === id)!);
}

// The palette texture: one row per ramp in RAMP_ORDER, MAX_STEPS texels wide, raw sRGB bytes (the shader writes them
// out as they are). `steps` is each ramp's real length.
export function paletteTextureData(ramps: readonly Ramp[]): { data: Uint8Array; width: number; height: number; steps: number[] } {
  const data = new Uint8Array(MAX_STEPS * ramps.length * 4);
  ramps.forEach((ramp, row) => {
    for (let x = 0; x < MAX_STEPS; x++) {
      const [r, g, b] = parseHex(ramp.colors[Math.min(x, ramp.colors.length - 1)]!)!;
      const i = (row * MAX_STEPS + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  });
  return { data, width: MAX_STEPS, height: ramps.length, steps: ramps.map((r) => r.colors.length) };
}

// Every colour the stage may put on screen, for the palette audit.
export function paletteSet(ramps: readonly Ramp[]): Set<string> {
  return new Set(ramps.flatMap((r) => r.colors));
}

export const hexOf = (r: number, g: number, b: number): string => toHex([r, g, b]);

// Where a token colour sits in the ramps: the first ramp (in RAMP_ORDER) and step that holds it, with that ramp's
// length. Sprite roles are painted with material tokens, so every role finds its ramp; anything else is null.
export function rampOf(hex: string, ramps: readonly Ramp[]): { ramp: number; step: number; steps: number } | null {
  const want = parseHex(hex);
  if (!want) return null;
  const key = toHex(want);
  for (let ramp = 0; ramp < ramps.length; ramp++) {
    const step = ramps[ramp]!.colors.indexOf(key);
    if (step !== -1) return { ramp, step, steps: ramps[ramp]!.colors.length };
  }
  return null;
}
