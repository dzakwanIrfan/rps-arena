import { describe, expect, it } from 'vitest';
import { defineSprite, spriteToPaths, validateSprite } from './sprite';
import { ALL_SPRITES } from './sprites';
import { buildWordmark, LOGO_BAR, LOGO_EMBLEM, LOGO_TITLE } from './wordmark';

describe('validateSprite', () => {
  it.each([...ALL_SPRITES, LOGO_TITLE, LOGO_BAR, LOGO_EMBLEM].map((s) => [s.name, s] as const))('%s is a clean rectangle', (_name, sprite) => {
    expect(validateSprite(sprite)).toEqual([]);
  });

  it('reports a row of the wrong width and an unknown character', () => {
    expect(validateSprite(defineSprite('bad', ['..', '...', '.x']))).toEqual([
      'bad: row 1 is 3 wide, expected 2',
      'bad: row 2 has a character outside ".ofsh"',
    ]);
  });
});

describe('spriteToPaths', () => {
  it('merges horizontal runs into one path per role', () => {
    const paths = spriteToPaths(defineSprite('t', ['oof', '.ff']));
    expect(paths).toEqual({ f: 'M2 0h1v1h-1zM1 1h2v1h-2z', o: 'M0 0h2v1h-2z' });
  });

  it('skips transparent pixels entirely', () => {
    expect(spriteToPaths(defineSprite('empty', ['...']))).toEqual({});
  });
});

describe('buildWordmark', () => {
  it('outlines every letter and keeps the outline inside the sprite', () => {
    const mark = buildWordmark('t', [{ text: 'RPS', scale: 1, role: 'f' }]);
    expect(mark.h).toBe(9);
    expect(mark.rows[0]).toMatch(/^\.?o/);
    expect(mark.rows.every((row) => !/[fh][.]|[.][fh]/.test(row))).toBe(true);
  });

  it('centres a short second line under a wide first line', () => {
    const title = buildWordmark('t', [
      { text: 'RPS', scale: 3, role: 'f' },
      { text: 'ARENA', scale: 1, role: 's' },
    ]);
    const lastLetterRow = title.rows.filter((row) => row.includes('s')).at(-1)!;
    const left = lastLetterRow.indexOf('s');
    const right = lastLetterRow.length - 1 - lastLetterRow.lastIndexOf('s');
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  });

  it('refuses a letter it cannot draw', () => {
    expect(() => buildWordmark('t', [{ text: 'X', scale: 1, role: 'f' }])).toThrow('no glyph for "X"');
  });
});

// ADR 013: the clash pieces at the sizes docs/rematch-clash-audio/03 section 7 promises.
describe('clash pieces', () => {
  it('match the documented sizes', async () => {
    const s = await import('./sprites');
    const size = (sprite: { w: number; h: number }) => `${sprite.w}x${sprite.h}`;
    expect({
      paperCutA: size(s.PAPER_CUT_A),
      paperCutB: size(s.PAPER_CUT_B),
      scissorsClosed: size(s.SCISSORS_CLOSED),
      scissorsBroken: size(s.SCISSORS_BROKEN),
      rockSealed: size(s.ROCK_SEALED),
      ofuda: size(s.OFUDA),
      slash: size(s.SLASH),
      sparkS: size(s.SPARK_S),
      sparkL: size(s.SPARK_L),
      shard: size(s.SHARD),
      rings: [s.RING_1, s.RING_2, s.RING_3].map(size),
      impactStar: size(s.IMPACT_STAR),
      inkSwash: size(s.INK_SWASH),
    }).toEqual({
      paperCutA: '16x16',
      paperCutB: '16x16',
      scissorsClosed: '16x16',
      scissorsBroken: '16x16',
      rockSealed: '16x16',
      ofuda: '6x16',
      slash: '20x20',
      sparkS: '3x3',
      sparkL: '5x5',
      shard: '3x3',
      rings: ['16x16', '24x24', '32x32'],
      impactStar: '12x12',
      inkSwash: '48x6',
    });
  });

  it('splits paper into two pieces that cover the whole sheet between them', async () => {
    const { PAPER, PAPER_CUT_A, PAPER_CUT_B } = await import('./sprites');
    PAPER.rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const a = PAPER_CUT_A.rows[y]![x];
        const b = PAPER_CUT_B.rows[y]![x];
        expect(ch === '.' ? a === '.' && b === '.' : a !== '.' || b !== '.').toBe(true);
      }),
    );
  });
});
