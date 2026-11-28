import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRamps, FALLBACK_TOKENS, MAX_STEPS, paletteSet, paletteTextureData, parseHex, RAMP_ORDER } from './palette';

const SLATE: Record<string, string> = {
  '--bg': '#1f2329',
  '--surface': '#282d34',
  '--raised': '#30363e',
  '--sunken': '#23272d',
  '--line': '#3a414a',
  '--edge': '#7c8591',
  '--shadow': '#15181c',
};

describe('parseHex', () => {
  it('reads six-digit hex only', () => {
    expect(parseHex('#C8826A')).toEqual([200, 130, 106]);
    expect(parseHex(' #2e2a25 ')).toEqual([46, 42, 37]);
    expect(parseHex('#fff')).toBeNull();
    expect(parseHex('var(--x)')).toBeNull();
  });
});

describe('buildRamps', () => {
  it('builds every ramp in shader order from the tokens', () => {
    const ramps = buildRamps((t) => FALLBACK_TOKENS[t] ?? '');
    expect(ramps.map((r) => r.id)).toEqual(RAMP_ORDER);
    expect(ramps.find((r) => r.id === 'stone')!.colors).toEqual(['#7a7366', '#a9a193', '#cfc8b8']);
    expect(ramps.find((r) => r.id === 'ink')!.colors).toEqual(['#2e2a25']);
  });

  it('sorts the room by luminance: Parchment and Slate (docs/threejs-immersion/03 section 2.2)', () => {
    const parchment = buildRamps((t) => FALLBACK_TOKENS[t] ?? '').find((r) => r.id === 'room')!.colors;
    expect(parchment).toEqual(['#7e745f', '#b9ae96', '#c9bea6', '#dcd3bf', '#e2dac6', '#e9e2d0', '#f1ecdf']);
    const slate = buildRamps((t) => SLATE[t] ?? FALLBACK_TOKENS[t] ?? '').find((r) => r.id === 'room')!.colors;
    expect(slate).toEqual(['#15181c', '#1f2329', '#23272d', '#282d34', '#30363e', '#3a414a', '#7c8591']);
  });

  it('falls back to Parchment for a missing or broken token', () => {
    const ramps = buildRamps((t) => (t === '--mat-stone' ? 'not a colour' : ''));
    expect(ramps.find((r) => r.id === 'stone')!.colors[1]).toBe('#a9a193');
  });

  it('matches the values in tokens.css, so the fallback never drifts', () => {
    const css = readFileSync(join(import.meta.dirname, '..', 'styles', 'tokens.css'), 'utf8');
    const root = css.slice(0, css.indexOf('@media'));
    for (const [token, value] of Object.entries(FALLBACK_TOKENS)) {
      expect(root, token).toMatch(new RegExp(`${token}:\\s*${value};`, 'i'));
    }
  });
});

describe('paletteTextureData', () => {
  it('writes one row per ramp, padding short ramps with their last colour', () => {
    const ramps = buildRamps((t) => FALLBACK_TOKENS[t] ?? '');
    const { data, width, height, steps } = paletteTextureData(ramps);
    expect([width, height]).toEqual([MAX_STEPS, RAMP_ORDER.length]);
    expect(steps).toEqual(ramps.map((r) => r.colors.length));
    const ink = RAMP_ORDER.indexOf('ink');
    const last = (ink * MAX_STEPS + MAX_STEPS - 1) * 4;
    expect([...data.slice(last, last + 4)]).toEqual([46, 42, 37, 255]);
    expect(paletteSet(ramps).has('#c8826a')).toBe(true);
  });
});
