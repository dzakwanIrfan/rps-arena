import { BufferGeometry, DoubleSide, ExtrudeGeometry, Group, LatheGeometry, Mesh, PlaneGeometry, Shape, Vector2 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rampIndex } from '../../palette';
import type { ResourceScope } from '../../resources';
import { incenseLength, ROOM } from '../../roomKit';
import { createStageMaterial, FLAG_EMISSIVE, paint, type StageLights } from '../materials/stageMaterial';

// ADR 015, docs/threejs-immersion/03 section 6: the room kit. Every mesh comes from a builder with the proportions
// of stage/roomKit.ts (1 unit = 1 cm, y up, the table centred on the origin); static parts are merged so the room is
// a handful of draw calls. Colours are ramp positions only: the theme's surfaces for the room, material ramps for
// paper, stone, and the ember.

export const TABLE_TOP = ROOM.table.height;

const ROOM_RAMP = rampIndex('room');
const PAPER = rampIndex('paper');
const STONE = rampIndex('stone');
const OCHRE = rampIndex('ochre');

export interface Kit {
  scope: ResourceScope;
  lights: StageLights;
}

function roundedRect(w: number, h: number, r: number): Shape {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// A slab lying flat: the shape on x/z, `thickness` tall, its bottom at y = 0.
function slab(shape: Shape, thickness: number, bevel: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, { depth: Math.max(0.01, thickness - 2 * bevel), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 4 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g;
}

// A straight member with chamfered edges (shoji frame and kumiko), facing +z.
function bar(x: number, y: number, w: number, h: number, depth: number, z: number): BufferGeometry {
  const s = new Shape();
  s.moveTo(-w / 2, -h / 2);
  s.lineTo(w / 2, -h / 2);
  s.lineTo(w / 2, h / 2);
  s.lineTo(-w / 2, h / 2);
  s.lineTo(-w / 2, -h / 2);
  const chamfer = Math.min(0.3, w / 4, h / 4);
  const g = new ExtrudeGeometry(s, { depth: depth - 2 * chamfer, bevelEnabled: true, bevelSize: chamfer, bevelThickness: chamfer, bevelSegments: 1 });
  g.translate(x, y, z);
  return g;
}

function mesh(kit: Kit, geometry: BufferGeometry, options: Parameters<typeof createStageMaterial>[2], name: string): Mesh {
  const m = new Mesh(kit.scope.track(geometry), createStageMaterial(kit.scope, kit.lights, options));
  m.name = name;
  return m;
}

// Tatami in rows of three, the heri (cloth border) a darker strip along each long edge.
function buildFloor(kit: Kit): Mesh {
  const { length, width, heri } = ROOM.tatami;
  const parts: BufferGeometry[] = [];
  for (let row = -2; row <= 1; row++) {
    for (let col = -1; col <= 1; col++) {
      const cx = col * length + (row % 2 === 0 ? 0 : length / 2);
      const cz = row * width + width / 2;
      const mat = new PlaneGeometry(length - 0.4, width - 0.4);
      mat.rotateX(-Math.PI / 2);
      mat.translate(cx, 0, cz);
      parts.push(paint(mat, ROOM_RAMP, 0.62));
      for (const side of [-1, 1]) {
        const strip = new PlaneGeometry(length, heri);
        strip.rotateX(-Math.PI / 2);
        strip.translate(cx, 0.1, cz + side * (width / 2 - heri / 2));
        parts.push(paint(strip, ROOM_RAMP, 0.08));
      }
    }
  }
  return mesh(kit, mergeGeometries(parts)!, { object: 10, receive: true, weave: 1.2 }, 'room:tatami');
}

// The back wall: shoji panels of washi in a lattice frame (kumiko), daylight behind them at dusk.
function buildShoji(kit: Kit): Mesh {
  const { panelWidth: w, panelHeight: h, columns, rows, frame, kumiko, panels, distance } = ROOM.shoji;
  const z = -distance;
  const parts: BufferGeometry[] = [];
  const left = (-panels * w) / 2;
  for (let p = 0; p < panels; p++) {
    const x0 = left + p * w;
    const paper = new PlaneGeometry(w, h);
    paper.translate(x0 + w / 2, h / 2, z);
    parts.push(paint(paper, PAPER, 0.85));
    const members = [bar(x0 + frame / 2, h / 2, frame, h, 3, z), bar(x0 + w - frame / 2, h / 2, frame, h, 3, z), bar(x0 + w / 2, frame / 2, w, frame, 3, z), bar(x0 + w / 2, h - frame / 2, w, frame, 3, z)];
    for (let c = 1; c < columns; c++) members.push(bar(x0 + (c * w) / columns, h / 2, kumiko, h, 1.5, z));
    for (let r = 1; r < rows; r++) members.push(bar(x0 + w / 2, (r * h) / rows, w, kumiko, 1.5, z));
    for (const m of members) parts.push(paint(m, ROOM_RAMP, 0.18));
  }
  // The lintel above the panels.
  parts.push(paint(bar(0, h + 6, panels * w + 10, 12, 6, z), ROOM_RAMP, 0.12));
  return mesh(kit, mergeGeometries(parts)!, { object: 11 }, 'room:shoji');
}

// The low table (zataku): a rounded lacquer top on four tapered legs.
function buildTable(kit: Kit): Mesh {
  const t = ROOM.table;
  const legHeight = t.height - t.top;
  const top = slab(roundedRect(t.width, t.depth, t.corner), t.top, t.bevel);
  top.translate(0, legHeight, 0);
  const parts = [paint(top, ROOM_RAMP, 0.2)];
  const legShape = new Shape([new Vector2(-t.leg / 2, legHeight), new Vector2(t.leg / 2, legHeight), new Vector2(t.leg / 2 - t.legTaper, 0), new Vector2(-t.leg / 2 + t.legTaper, 0)]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new ExtrudeGeometry(legShape, { depth: t.leg, bevelEnabled: false });
      leg.translate(sx * (t.width / 2 - 8), 0, sz * (t.depth / 2 - 8) - t.leg / 2);
      // Darker toward the floor: baked occlusion under the table.
      parts.push(paint(leg, ROOM_RAMP, (_x, y) => 0.04 + 0.1 * (y / legHeight)));
    }
  }
  return mesh(kit, mergeGeometries(parts)!, { object: 12, receive: true }, 'room:zataku');
}

// A zabuton (floor cushion) at one end of the table: where a player sits.
function buildZabuton(kit: Kit, side: -1 | 1, object: number): Mesh {
  const z = ROOM.zabuton;
  const g = slab(roundedRect(z.width, z.depth, 6), z.thickness, z.bevel);
  g.translate(side * (ROOM.table.width / 2 + z.gap + z.width / 2), 0, 0);
  return mesh(kit, paint(g, ROOM_RAMP, 0.5), { object, receive: true }, side < 0 ? 'room:zabuton-you' : 'room:zabuton-them');
}

export function buildRoom(kit: Kit): Group {
  const room = new Group();
  room.name = 'room';
  room.add(buildFloor(kit), buildShoji(kit), buildTable(kit), buildZabuton(kit, -1, 13), buildZabuton(kit, 1, 14));
  return room;
}

// ---- Props ----

function lathe(points: [number, number][], segments = 16): LatheGeometry {
  return new LatheGeometry(
    points.map(([r, y]) => new Vector2(r, y)),
    segments,
  );
}

// The hanging lamp above the table: a paper shade, the source of the pool of light that marks who still owes an action.
export function buildLamp(kit: Kit, object: number): Mesh {
  const l = ROOM.lamp;
  const shade = paint(lathe([[3, l.height], [l.radius, 0]]), PAPER, 1);
  const cord = paint(lathe([[0.4, 0], [0.4, 80]], 6), ROOM_RAMP, 0.05);
  cord.translate(0, l.height, 0);
  const m = mesh(kit, mergeGeometries([shade, cord])!, { object, flags: FLAG_EMISSIVE }, 'prop:lamp');
  (m.material as { side: number }).side = DoubleSide;
  m.position.set(0, TABLE_TOP + l.above, 0);
  return m;
}

// The chochin: a ribbed paper barrel between two dark lacquer caps. No lettering (the user's rule: no kanji).
export function buildLantern(kit: Kit, object: number): Mesh {
  const l = ROOM.lantern;
  const points: [number, number][] = [];
  const steps = Math.round(l.height / (l.ribEvery / 2));
  for (let i = 0; i <= steps; i++) points.push([l.endRadius + (l.radius - l.endRadius) * Math.sin((Math.PI * i) / steps), (i * l.height) / steps]);
  const half = l.ribEvery / 2;
  const body = paint(lathe(points, l.segments), PAPER, (_x, y) => (Math.round(y / half) % 2 === 0 ? 0.55 : 1));
  const cap = (y: number) => paint(lathe([[0, y], [l.endRadius + 0.6, y], [l.endRadius + 0.6, y + 2.5], [0, y + 2.5]], l.segments), ROOM_RAMP, 0.05);
  const cord = paint(lathe([[0.3, l.height + 2.5], [0.3, l.height + 60]], 6), ROOM_RAMP, 0.05);
  const m = mesh(kit, mergeGeometries([body, cap(-2.5), cap(l.height), cord])!, { object, flags: FLAG_EMISSIVE }, 'prop:chochin');
  return m;
}

// The koro (incense bowl) and its senko: the phase clock, burnt down to `length` cm, its ember lit.
export function buildIncense(kit: Kit, object: number, length: number = ROOM.koro.stick): Mesh {
  const k = ROOM.koro;
  const bowl = paint(lathe([[0, 0], [k.radius, 0], [k.radius + 0.6, 1], [k.radius, k.height], [k.radius - 0.6, k.height], [k.radius - 1, 1.5], [0, 1.5]]), STONE, 0.5);
  const parts = [bowl];
  if (length > 0) {
    const stick = paint(lathe([[0, 0], [k.stickRadius, 0], [k.stickRadius, length], [0, length]], 6), PAPER, 0);
    stick.translate(0, 1.5, 0);
    parts.push(stick);
  }
  const m = mesh(kit, mergeGeometries(parts)!, { object }, 'prop:koro');
  if (length > 0) {
    // The ember: lit (emissive), ochre-hi, a separate mesh so the halo rings it.
    const ember = new Mesh(kit.scope.track(paint(lathe([[0, 0], [0.7, 0.3], [0.5, 0.9], [0, 1.1]], 6), OCHRE, 1)), createStageMaterial(kit.scope, kit.lights, { object: object + 100, flags: FLAG_EMISSIVE }));
    ember.position.set(0, 1.5 + length, 0);
    m.add(ember);
  }
  return m;
}

export const incenseStepLength = (step: number): number => incenseLength(step * 3_000, 30_000);

// Fase 5: the koro as the Liar's Table's live phase clock. One stick of unit length, scaled to the length left, so
// the ten steps cost no geometry of their own; the ember is ochre and lit (the halo rings it) only in the last ten
// seconds (the urgent role), dim ochre before; the ash in the bowl grows with every step burnt. No smoke: a loop.
export interface IncenseClock {
  group: Group;
  set(length: number, urgent: boolean): void;
}

export function buildIncenseClock(kit: Kit, object: number): IncenseClock {
  const k = ROOM.koro;
  const group = new Group();
  group.name = 'prop:phase-clock';
  const bowl = buildIncense(kit, object, 0);
  const stick = mesh(kit, paint(lathe([[0, 0], [k.stickRadius, 0], [k.stickRadius, 1], [0, 1]], 6), PAPER, 0), { object: object + 1 }, 'prop:senko');
  stick.position.y = 1.5;
  const emberShape = () => lathe([[0, 0], [0.7, 0.3], [0.5, 0.9], [0, 1.1]], 6);
  const ember = mesh(kit, paint(emberShape(), OCHRE, 0.45), { object: object + 2 }, 'prop:ember');
  const urgentEmber = mesh(kit, paint(emberShape(), OCHRE, 1), { object: object + 2, flags: FLAG_EMISSIVE }, 'prop:ember-urgent');
  const ash = mesh(kit, paint(lathe([[0, 0], [1.6, 0], [0, 1]], 8), rampIndex('ash'), 0.6), { object: object + 3 }, 'prop:ash');
  ash.position.y = 1.5;
  group.add(bowl, stick, ember, urgentEmber, ash);
  return {
    group,
    set(length, urgent) {
      const lit = length > 0;
      stick.visible = lit;
      stick.scale.y = Math.max(0.001, length);
      for (const e of [ember, urgentEmber]) e.position.y = 1.5 + length;
      ember.visible = lit && !urgent;
      urgentEmber.visible = lit && urgent;
      // The ash: from nothing to a small mound in the bowl as the stick burns down.
      const burnt = 1 - length / k.stick;
      ash.visible = burnt > 0.05;
      ash.scale.set(0.4 + burnt * 0.8, 0.3 + burnt * 0.9, 0.4 + burnt * 0.8);
    },
  };
}
