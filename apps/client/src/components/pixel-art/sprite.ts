// Pixel sprites as data: one character per pixel. '.' is transparent; each other character is a colour role that
// CSS maps to a token (--px-o, --px-f, --px-s, --px-h), so one drawing can swap palettes by state and theme.
export type Role = 'o' | 'f' | 's' | 'h';

// Paint order: fills first, outline last, so the outline is never covered.
export const ROLES: readonly Role[] = ['f', 's', 'h', 'o'];

export interface Sprite {
  name: string;
  w: number;
  h: number;
  rows: readonly string[];
}

const PIXEL = /^[.ofsh]*$/;

export function defineSprite(name: string, rows: readonly string[]): Sprite {
  return { name, w: rows[0]?.length ?? 0, h: rows.length, rows };
}

// Every row as wide as the first, and only known characters: a typo in a drawing would shift every pixel after it.
export function validateSprite(sprite: Sprite): string[] {
  const problems: string[] = [];
  if (sprite.h === 0 || sprite.w === 0) problems.push(`${sprite.name}: empty`);
  sprite.rows.forEach((row, y) => {
    if (row.length !== sprite.w) problems.push(`${sprite.name}: row ${y} is ${row.length} wide, expected ${sprite.w}`);
    if (!PIXEL.test(row)) problems.push(`${sprite.name}: row ${y} has a character outside ".ofsh"`);
  });
  return problems;
}

const cache = new WeakMap<Sprite, Partial<Record<Role, string>>>();

// One path per role, built from horizontal runs: a 16x16 icon becomes four <path> nodes instead of 256 rects.
export function spriteToPaths(sprite: Sprite): Partial<Record<Role, string>> {
  const cached = cache.get(sprite);
  if (cached) return cached;
  const parts: Partial<Record<Role, string[]>> = {};
  sprite.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x] as Role | '.';
      let end = x + 1;
      while (end < row.length && row[end] === ch) end += 1;
      if (ch !== '.') (parts[ch] ??= []).push(`M${x} ${y}h${end - x}v1h-${end - x}z`);
      x = end;
    }
  });
  const paths: Partial<Record<Role, string>> = {};
  for (const role of ROLES) {
    const list = parts[role];
    if (list) paths[role] = list.join('');
  }
  cache.set(sprite, paths);
  return paths;
}
