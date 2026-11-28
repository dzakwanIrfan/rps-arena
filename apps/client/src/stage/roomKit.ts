// ADR 015, docs/threejs-immersion/03 section 6: the room's proportions, in centimetres, as data. The builders in
// stage/runtime/scene read only these numbers, so the proportions are reviewed (and tested) in one place.

export const ROOM = {
  tatami: { length: 182, width: 91, thickness: 5.5, heri: 3 },
  shoji: { panelWidth: 90, panelHeight: 180, columns: 3, rows: 6, frame: 3, kumiko: 1.2, panels: 4, distance: 150 },
  table: { width: 120, depth: 75, top: 4, height: 33, corner: 4, bevel: 0.8, leg: 6, legTaper: 1.5 },
  zabuton: { width: 55, depth: 59, thickness: 8, bevel: 3, gap: 18 },
  lantern: { radius: 12, endRadius: 7, height: 36, ribEvery: 3, hangHeight: 120, segments: 24 },
  lamp: { radius: 15, height: 14, above: 90 },
  koro: { radius: 5, height: 4, stick: 14, stickRadius: 0.3, steps: 10 },
  card: { width: 6, height: 8, thickness: 0.3 },
  chip: { diameter: 3, thickness: 0.4 },
  // A 16-voxel move piece stands 12 cm tall.
  pieceHeight: 12,
} as const;

// One voxel of a 16-pixel-tall piece, in cm.
export const VOXEL_CM = ROOM.pieceHeight / 16;

// The senko burns down in whole steps, like the 10 segments of the Phase Meter (doc 03 section 8).
export function incenseLength(remainingMs: number, totalMs: number): number {
  const steps = ROOM.koro.steps;
  const left = totalMs <= 0 ? 0 : Math.ceil((steps * Math.max(0, Math.min(remainingMs, totalMs))) / totalMs);
  return (ROOM.koro.stick * left) / steps;
}
