import type { Role, Sprite } from '../components/pixel-art/sprite';

// ADR 015, docs/threejs-immersion/03 section 5: an approved 16x16 sprite becomes a 3D piece. Every opaque pixel is a
// column of voxels; the colour role picks a palette ramp and step, so the piece is the sprite, not a new drawing.
// Pure (typed arrays only, no three.js), so counts, faces, and determinism are unit tests.

// A role painted as one step of one palette ramp (stage/palette.ts RAMP_ORDER index).
export interface RoleRamp {
  ramp: number;
  step: number;
  // How many steps that ramp has.
  steps: number;
}

// The shape of a piece, by what it is rather than its colour, so a gold rock is still round (doc 03 section 5.1).
export type DepthProfile = 'pillow' | 'flat' | 'handled' | 'thick';

export interface VoxelOptions {
  roles: Partial<Record<Role, RoleRamp>>;
  profile: DepthProfile;
}

export interface VoxelData {
  position: Float32Array;
  normal: Float32Array;
  // Palette ramp per vertex, and the ramp position the sprite's role asks for (0..1, the compositor's light level).
  ramp: Float32Array;
  base: Float32Array;
  voxels: number;
  triangles: number;
  width: number;
  height: number;
  maxDepth: number;
}

const ROLE_SET = new Set(['o', 'f', 's', 'h']);

// Chebyshev distance from each opaque pixel to the nearest transparent one (or the edge of the sprite).
function edgeDistance(sprite: Sprite): number[][] {
  const { w, h, rows } = sprite;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && rows[y]![x] !== '.';
  return rows.map((row, y) =>
    [...row].map((_, x) => {
      if (!solid(x, y)) return 0;
      for (let r = 1; r < Math.max(w, h); r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if ((Math.abs(dx) === r || Math.abs(dy) === r) && !solid(x + dx, y + dy)) return r;
          }
        }
      }
      return Math.max(w, h);
    }),
  );
}

// Voxels per pixel. Paper and cards stay one sheet thick; scissor blades (role h) are thin while the handles are
// thicker; stone swells toward its middle; the outline takes the depth of its deepest neighbour so it wraps the edge.
export function depthMap(sprite: Sprite, profile: DepthProfile): number[][] {
  const dist = edgeDistance(sprite);
  const inner = sprite.rows.map((row, y) =>
    [...row].map((ch, x) => {
      if (ch === '.' || ch === 'o') return 0;
      switch (profile) {
        case 'flat':
          return 1;
        case 'thick':
          return 2;
        case 'handled':
          return ch === 'h' ? 1 : 2;
        case 'pillow':
          return 1 + Math.min(3, Math.floor(dist[y]![x]! / 1.5));
      }
    }),
  );
  return sprite.rows.map((row, y) =>
    [...row].map((ch, x) => {
      if (ch === '.') return 0;
      if (ch !== 'o') return inner[y]![x]!;
      let deepest = 1;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        deepest = Math.max(deepest, inner[y + dy]?.[x + dx] ?? 0);
      }
      return deepest;
    }),
  );
}

const baseOf = (r: RoleRamp): number => (r.steps <= 1 ? 0.5 : r.step / (r.steps - 1));

// One unit per voxel; the piece is centred on x and z, standing on y = 0 (row 0 is the top of the sprite).
export function voxelize(sprite: Sprite, { roles, profile }: VoxelOptions): VoxelData {
  const { w, h, rows } = sprite;
  const depth = depthMap(sprite, profile);
  const pos: number[] = [];
  const nor: number[] = [];
  const ramp: number[] = [];
  const base: number[] = [];
  let voxels = 0;
  let maxDepth = 0;
  const px = (x: number) => x - w / 2;
  const py = (y: number) => h - y;

  const quad = (a: number[], b: number[], c: number[], d: number[], n: [number, number, number], r: RoleRamp) => {
    // Two triangles, counter-clockwise seen from the normal's side.
    for (const v of [a, b, c, a, c, d]) {
      pos.push(v[0]!, v[1]!, v[2]!);
      nor.push(n[0], n[1], n[2]);
      ramp.push(r.ramp);
      base.push(baseOf(r));
    }
  };
  const roleAt = (x: number, y: number): RoleRamp | null => {
    const ch = rows[y]?.[x];
    if (!ch || !ROLE_SET.has(ch)) return null;
    return roles[ch as Role] ?? null;
  };
  const depthAt = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : depth[y]![x]!);

  for (let y = 0; y < h; y++) {
    // Front and back faces, merged along runs of the same role and depth.
    let x = 0;
    while (x < w) {
      const d = depthAt(x, y);
      const r = roleAt(x, y);
      if (d === 0 || !r) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < w && depthAt(end, y) === d && rows[y]![end] === rows[y]![x]) end += 1;
      const z = d / 2;
      const x0 = px(x);
      const x1 = px(end);
      const y0 = py(y + 1);
      const y1 = py(y);
      quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, 1], r);
      quad([x1, y0, -z], [x0, y0, -z], [x0, y1, -z], [x1, y1, -z], [0, 0, -1], r);
      x = end;
    }
    for (let x2 = 0; x2 < w; x2++) {
      const d = depthAt(x2, y);
      const r = roleAt(x2, y);
      if (d === 0 || !r) continue;
      voxels += d;
      maxDepth = Math.max(maxDepth, d);
      const x0 = px(x2);
      const x1 = px(x2 + 1);
      const y0 = py(y + 1);
      const y1 = py(y);
      const z = d / 2;
      // Sides: only where the neighbour column is shallower, and only the part it does not cover.
      const sides: [number, number, [number, number, number]][] = [
        [x2 + 1, y, [1, 0, 0]],
        [x2 - 1, y, [-1, 0, 0]],
        [x2, y - 1, [0, 1, 0]],
        [x2, y + 1, [0, -1, 0]],
      ];
      for (const [nx, ny, n] of sides) {
        const nd = depthAt(nx, ny);
        if (nd >= d) continue;
        const spans: [number, number][] = nd === 0 ? [[-z, z]] : [
          [nd / 2, z],
          [-z, -nd / 2],
        ];
        for (const [za, zb] of spans) {
          if (n[0] === 1) quad([x1, y0, zb], [x1, y0, za], [x1, y1, za], [x1, y1, zb], n, r);
          else if (n[0] === -1) quad([x0, y0, za], [x0, y0, zb], [x0, y1, zb], [x0, y1, za], n, r);
          else if (n[1] === 1) quad([x0, y1, zb], [x1, y1, zb], [x1, y1, za], [x0, y1, za], n, r);
          else quad([x0, y0, za], [x1, y0, za], [x1, y0, zb], [x0, y0, zb], n, r);
        }
      }
    }
  }
  return {
    position: Float32Array.from(pos),
    normal: Float32Array.from(nor),
    ramp: Float32Array.from(ramp),
    base: Float32Array.from(base),
    voxels,
    triangles: pos.length / 9,
    width: w,
    height: h,
    maxDepth,
  };
}
