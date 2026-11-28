import { fitShot, SHOTS, type ShotName, type Vec3 } from './shots';
import { omegaFor, settled, spring, stepSpring, type Spring } from './spring';

// ADR 015, docs/threejs-immersion/02 section 5: the camera as one shot moved by springs, plus short impulses (the FOV
// punch and the trauma shake of Fase 4) and, with Stage motion Full only, ambient life (breathing, mouse parallax).
// Pure: it returns a pose, the runtime applies it, so every limit below is a unit test.

export interface Pose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface RigInput {
  // Stage motion Full (doc 02 section 4.2); Calm and reduced motion turn every ambient term off.
  ambient: boolean;
  // The mouse over the Arena, -1..1 on each axis, or null when it left (no touch, no gyro).
  pointer: readonly [number, number] | null;
  // A beat that holds the controls: parallax steps aside so it never fights the choreography.
  blocking: boolean;
}

export const BREATH = { degrees: 0.15, periodMs: 8_000 };
export const PARALLAX_DEGREES = 1.5;
export const MAX_FOV_CHANGE = 4;
export const MAX_ANGULAR_SPEED = (120 * Math.PI) / 180;

const rad = (deg: number) => (deg * Math.PI) / 180;

export interface Rig {
  // lean: the target (and the camera with it) slides this many cm along the table, toward the attack (clash_charge).
  setShot(name: ShotName, ms: number, lean?: number): void;
  setAspect(aspect: number): void;
  // Fase 4 impulses: a FOV punch (degrees, held for `holdMs`, back over `backMs`) and a trauma shake.
  punch(degrees: number, holdMs: number, backMs: number): void;
  shake(trauma: number, ms: number): void;
  update(dtMs: number, input: RigInput): Pose;
  busy(): boolean;
  shot(): ShotName;
}

export function createRig(seed = 1): Rig {
  let name: ShotName = 'duel_establish';
  let aspect = 2;
  const pos = [spring(0), spring(0), spring(0)];
  const tgt = [spring(0), spring(0), spring(0)];
  const fov = spring(SHOTS[name].fov);
  const px = spring(0);
  const py = spring(0);
  let clock = 0;
  let punchLeft = 0;
  let punchDegrees = 0;
  let punchBack = 0;
  let trauma = 0;
  let traumaDecay = 0;
  let distance = 100;
  let leanX = 0;

  const all = (): Spring[] => [...pos, ...tgt, fov];
  const aim = (ms: number) => {
    const fit = fitShot(SHOTS[name], aspect);
    distance = fit.distance;
    const omega = omegaFor(ms);
    fit.position.forEach((v, i) => Object.assign(pos[i]!, { target: v + (i === 0 ? leanX : 0), omega }));
    fit.target.forEach((v, i) => Object.assign(tgt[i]!, { target: v + (i === 0 ? leanX : 0), omega }));
    Object.assign(fov, { target: fit.fov, omega });
    if (!Number.isFinite(omega)) for (const s of all()) Object.assign(s, { value: s.target, velocity: 0 });
  };
  aim(0);

  // A smooth, seeded noise in -1..1: two incommensurate sines, so both screens shake the same way.
  const noise = (t: number, k: number) => Math.sin(t * 0.031 + seed * 1.7 + k * 11.3) * 0.6 + Math.sin(t * 0.073 + seed * 0.3 + k * 5.1) * 0.4;

  return {
    setShot(next, ms, lean = 0) {
      name = next;
      leanX = lean;
      aim(ms);
    },
    setAspect(next) {
      if (next === aspect) return;
      aspect = next;
      aim(0);
    },
    punch(degrees, holdMs, backMs) {
      punchDegrees = Math.max(-MAX_FOV_CHANGE, Math.min(MAX_FOV_CHANGE, degrees));
      punchLeft = holdMs;
      punchBack = backMs;
    },
    shake(t, ms) {
      trauma = Math.max(0, Math.min(1, t));
      traumaDecay = ms > 0 ? trauma / ms : Number.POSITIVE_INFINITY;
    },
    update(dtMs, input) {
      const dt = Math.max(0, dtMs) / 1000;
      clock += dtMs;
      for (const s of all()) stepSpring(s, dt);
      // Never turn faster than 120 degrees a second: clamp how fast the point looked at may move.
      const maxSpeed = MAX_ANGULAR_SPEED * distance;
      const speed = Math.hypot(tgt[0]!.velocity, tgt[1]!.velocity, tgt[2]!.velocity);
      if (speed > maxSpeed) for (const s of tgt) s.velocity *= maxSpeed / speed;

      // Parallax follows the mouse, eased over --dur-travel; it is zero in Calm, without a mouse, and during a beat.
      const want = input.ambient && input.pointer && !input.blocking ? input.pointer : [0, 0];
      Object.assign(px, { target: want[0], omega: omegaFor(480) });
      Object.assign(py, { target: want[1], omega: omegaFor(480) });
      stepSpring(px, dt);
      stepSpring(py, dt);
      const reach = Math.tan(rad(PARALLAX_DEGREES)) * distance;
      const breath = input.ambient ? Math.tan(rad(BREATH.degrees)) * distance : 0;
      const phase = (clock / BREATH.periodMs) * Math.PI * 2 + seed;
      const shake = trauma * trauma * Math.tan(rad(0.6)) * distance;
      const offset: Vec3 = [
        px.value * reach + Math.sin(phase) * breath + noise(clock, 1) * shake,
        -py.value * reach * 0.5 + Math.cos(phase * 0.5) * breath * 0.5 + noise(clock, 2) * shake,
        0,
      ];
      trauma = Number.isFinite(traumaDecay) ? Math.max(0, trauma - traumaDecay * dtMs) : 0;

      let fovNow = fov.value;
      if (punchLeft > 0) {
        punchLeft -= dtMs;
        fovNow += punchDegrees;
        if (punchLeft <= 0) {
          // Hand the punch to the FOV spring, so it eases back over `backMs`.
          fov.value += punchDegrees;
          fov.omega = omegaFor(punchBack);
          punchDegrees = 0;
        }
      }
      return {
        position: [pos[0]!.value + offset[0], pos[1]!.value + offset[1], pos[2]!.value],
        target: [tgt[0]!.value + offset[0], tgt[1]!.value + offset[1], tgt[2]!.value],
        fov: fovNow,
      };
    },
    busy() {
      return punchLeft > 0 || trauma > 0 || !all().every((s) => settled(s, 0.05));
    },
    shot: () => name,
  };
}
