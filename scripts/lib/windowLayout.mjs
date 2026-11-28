// Where the two `pnpm play` windows go. Pure functions, tested with `node --test scripts/lib/windowLayout.test.mjs`.
//
// A screen is { label, left, top, width, height, primary } in desktop coordinates, using the work area (without the
// top bar or a dock) when it is known.

/**
 * @param {Array<{label: string, left: number, top: number, width: number, height: number, primary: boolean}>} screens
 * @param {'auto' | 'split' | 'monitors'} mode
 * @returns {{ mode: 'split' | 'monitors', note: string | null, windows: Array<{ left: number, top: number, width: number, height: number, where: string }> }}
 */
export function planLayout(screens, mode = 'auto') {
  if (!screens.length) throw new Error('no screen to place the windows on');
  // Primary first, then left to right, then top to bottom.
  const ordered = [...screens].sort((a, b) => Number(b.primary) - Number(a.primary) || a.left - b.left || a.top - b.top);
  const primary = ordered[0];
  const wantsMonitors = mode === 'monitors' || (mode === 'auto' && ordered.length >= 2);

  if (wantsMonitors && ordered.length >= 2) {
    return {
      mode: 'monitors',
      note: null,
      windows: ordered.slice(0, 2).map((s) => ({ left: s.left, top: s.top, width: s.width, height: s.height, where: `screen ${s.label}, full` })),
    };
  }

  // One screen (or split asked for): exactly two halves of the primary work area; an odd pixel goes to the right.
  const leftWidth = Math.floor(primary.width / 2);
  return {
    mode: 'split',
    note: mode === 'monitors' ? 'only one screen found, so the screen is split instead' : null,
    windows: [
      { left: primary.left, top: primary.top, width: leftWidth, height: primary.height, where: `screen ${primary.label}, left half` },
      { left: primary.left + leftWidth, top: primary.top, width: primary.width - leftWidth, height: primary.height, where: `screen ${primary.label}, right half` },
    ],
  };
}

/**
 * Monitors from `xrandr --listmonitors`, for when the browser cannot tell us. Lines look like
 * ` 0: +*eDP-1 1920/360x1080/200+0+0  eDP-1` (`*` marks the primary).
 */
export function parseXrandrMonitors(text) {
  const screens = [];
  for (const line of String(text).split('\n')) {
    const m = /^\s*\d+:\s+\+?(\*?)(\S+)\s+(\d+)\/\d+x(\d+)\/\d+\+(-?\d+)\+(-?\d+)/.exec(line);
    if (!m) continue;
    screens.push({ label: m[2], primary: m[1] === '*', width: Number(m[3]), height: Number(m[4]), left: Number(m[5]), top: Number(m[6]) });
  }
  return screens;
}
