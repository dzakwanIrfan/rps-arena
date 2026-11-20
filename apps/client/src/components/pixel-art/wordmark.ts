import { defineSprite, type Sprite } from './sprite';

// A 5x7 bitmap alphabet with only the letters the logo needs. '#' is ink; anything else is empty.
const GLYPHS: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  ' ': ['...', '...', '...', '...', '...', '...', '...'],
};

export interface WordmarkLine {
  text: string;
  // Each glyph pixel becomes scale x scale sprite pixels.
  scale: number;
  // The colour role of the letter fill: 'f' for the main word, 's' for the second.
  role: 'f' | 's';
}

function lineBitmap({ text, scale }: WordmarkLine): boolean[][] {
  const rows: boolean[][] = Array.from({ length: 7 * scale }, () => []);
  [...text].forEach((ch, i) => {
    const glyph = GLYPHS[ch];
    if (!glyph) throw new Error(`wordmark has no glyph for "${ch}"`);
    glyph.forEach((glyphRow, gy) => {
      for (let sy = 0; sy < scale; sy += 1) {
        const row = rows[gy * scale + sy]!;
        if (i > 0) row.push(...Array<boolean>(scale).fill(false)); // one glyph pixel of spacing
        for (const px of glyphRow) row.push(...Array<boolean>(scale).fill(px === '#'));
      }
    });
  });
  return rows;
}

// Stacks the lines centred, then draws a one-pixel outline around every letter (8 neighbours, so corners close),
// and a highlight on the top edge of the large letters: the chunky, outlined look of an 8-bit title screen.
export function buildWordmark(name: string, lines: readonly WordmarkLine[], lineGap = 2): Sprite {
  const bitmaps = lines.map(lineBitmap);
  const inner = Math.max(...bitmaps.map((b) => b[0]?.length ?? 0));
  const width = inner + 2;
  const grid: string[][] = [Array<string>(width).fill('.')];
  bitmaps.forEach((bitmap, li) => {
    const line = lines[li]!;
    const offset = 1 + Math.floor((inner - (bitmap[0]?.length ?? 0)) / 2);
    if (li > 0) for (let g = 0; g < lineGap; g += 1) grid.push(Array<string>(width).fill('.'));
    bitmap.forEach((bits, y) => {
      const row = Array<string>(width).fill('.');
      bits.forEach((on, x) => {
        if (!on) return;
        const above = y > 0 && bitmap[y - 1]![x];
        row[offset + x] = line.scale > 1 && !above ? 'h' : line.role;
      });
      grid.push(row);
    });
  });
  grid.push(Array<string>(width).fill('.'));
  const filled = (y: number, x: number) => grid[y]?.[x] !== undefined && grid[y]![x] !== '.' && grid[y]![x] !== 'o';
  const outlined = grid.map((row, y) =>
    row
      .map((cell, x) => {
        if (cell !== '.') return cell;
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (filled(y + dy, x + dx)) return 'o';
        return '.';
      })
      .join(''),
  );
  return defineSprite(name, outlined);
}

export const LOGO_TITLE = buildWordmark('logo-title', [
  { text: 'RPS', scale: 3, role: 'f' },
  { text: 'ARENA', scale: 1, role: 's' },
]);

export const LOGO_BAR = buildWordmark('logo-bar', [{ text: 'RPS ARENA', scale: 1, role: 'f' }]);

// The square mark (ADR 008 follow-up, 20 Nov 2026): a terracotta badge with "RPS" in a 3x5 pixel font, for the phone
// status bar and the browser tab, where the wordmark does not fit. Original drawing in the logo's materials.
export const LOGO_EMBLEM = defineSprite('logo-emblem', [
  '.oooooooooooooo.',
  'offfffffffffffso',
  'offfffffffffffso',
  'offfffffffffffso',
  'offfffffffffffso',
  'ofhhffhhfffhhfso',
  'ofhfhfhfhfhfffso',
  'ofhhffhhfffhffso',
  'ofhfhfhfffffhfso',
  'ofhfhfhfffhhffso',
  'offfffffffffffso',
  'offfffffffffffso',
  'offfffffffffffso',
  'offfffffffffffso',
  'osssssssssssssso',
  '.oooooooooooooo.',
]);
