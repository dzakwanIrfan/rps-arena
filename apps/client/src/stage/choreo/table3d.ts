import type { TableView } from '../../ags/liarsTable';
import type { TableBeat } from '../../table/tableBeats';
import { seatStatus } from '../../table/tableMachine';
import type { CardFace } from '../../table/tableCards';
import type { ShotName } from '../camera/shots';
import { incenseLength, ROOM } from '../roomKit';
import { KOMA_MS } from './clash3d';

// ADR 015, docs/threejs-immersion/02 sections 6.2 and 7 and 03 section 8: the Liar's Table on the 3D table, as pure
// functions of the table and the beat on screen, so every number below is a unit test. Seen from behind your seat:
// you sit at +z (near the camera), the opponent across the table at -z, the shoji behind them. 1 unit = 1 cm.

export type Side = 'you' | 'them';

export const TABLE_TOP = ROOM.table.height;

// Where each seat keeps its cards and chips (point-symmetric across the table, the way two players sit).
export const CARD_SCALE = 2;
export const CARD = { claim: { x: -9, z: 18 }, lock: { x: 9, z: 18 } } as const;
export const cardAt = (side: Side, which: 'claim' | 'lock'): { x: number; z: number } => {
  const c = CARD[which];
  return side === 'you' ? { x: c.x, z: c.z } : { x: -c.x, z: -c.z };
};
export const TRAY: Record<Side, { x: number; z: number }> = { you: { x: 36, z: 24 }, them: { x: -36, z: -24 } };
// The phase clock stands at the side of the table, between the two seats, where both can see it burn.
export const INCENSE_AT = { x: -42, z: 2 } as const;
export const SEAT_Z: Record<Side | 'none', number> = { you: 18, them: -18, none: 0 };

// What the stage director hands the 3D table: only what the DOM board shows at the same moment (tableCards.ts).
export interface SeatCards3D {
  claim: CardFace;
  lock: CardFace;
}

export interface TableStage3D {
  key: string;
  // Changes with every beat on screen ('' when the queue is idle), so a one-shot motion (a flip, a flight) starts once.
  beat: string;
  spotlight: Side | 'none';
  cards: Record<Side, SeatCards3D | null>;
  // cards_flip: the locks turn over (yours first, theirs 60 ms later).
  flip: boolean;
  // The chips to show once this beat's transfer has landed (the referee's chipsAfter at the end of a hand).
  chips: Record<Side, number>;
  // The chips that fly during this beat: exactly beat.amount (what was really paid), never the nominal stake.
  transfer: { from: Side; amount: number; ms: number } | null;
  // call_verdict: the accused claim, while the tribunal palette is on.
  tribunal: Side | null;
  // The room one step darker: the call phase (decide now), or a drawn hand (no chips move).
  dim: boolean;
  incense: { length: number; urgent: boolean } | null;
  // The pointer or focus on "Call the bluff": a rim light on their claim.
  rim: boolean;
  outcome: 'win' | 'lose' | 'draw' | null;
  // The payout was really reported (R-38): a coin lands by your chips.
  coin: boolean;
}

// ---- Chips (doc 03 section 8): one instance per chip, piles of five, two columns per tray. ----

export const CHIP_LIMIT = 40;
const PILE = 5;
const PILE_GAP = 3.6;
export const FLIGHT_KOMA = 3;
export const FLIGHT_MS = FLIGHT_KOMA * KOMA_MS;
const ARC_CM = 6;

export interface ChipPose {
  x: number;
  y: number;
  z: number;
}

// Slot `i` of a tray: piles of five, the second column beside the first, the next pair of piles toward the middle.
export function chipSlot(side: Side, i: number): ChipPose {
  const pile = Math.floor(i / PILE);
  const level = i % PILE;
  const col = pile % 2;
  const row = Math.floor(pile / 2);
  const t = TRAY[side];
  const outward = side === 'you' ? 1 : -1;
  // Each chip a little off the one below, the way a hand stacks them (the same jitter as the approved props scene).
  const jx = ((i * 7) % 3) * 0.15 - 0.15;
  const jz = ((i * 5) % 3) * 0.15 - 0.15;
  return { x: t.x + outward * col * PILE_GAP + jx, y: TABLE_TOP + ROOM.chip.thickness * 1.25 * (level + 1), z: t.z - outward * row * PILE_GAP + jz };
}

// The gap between two flying chips: one every --stagger (60 ms), squeezed so the last one lands inside the beat.
export function flightStagger(amount: number, beatMs: number, stagger: number): number {
  if (amount <= 1) return 0;
  return Math.max(0, Math.min(stagger, (beatMs - FLIGHT_MS) / (amount - 1)));
}

// Every chip on the table at `sinceMs` into a beat: the chips at rest in their trays, and the flying ones on an arc of
// three koma steps from the payer's top chips to the next free slots of the receiver. Without a transfer (or with
// ms 0: reduced motion, instant, a Skip) the chips simply are where `chips` says.
export function chipPoses(chips: Record<Side, number>, transfer: TableStage3D['transfer'], sinceMs: number, stagger: number): ChipPose[] {
  const you = Math.max(0, Math.min(CHIP_LIMIT, chips.you));
  const them = Math.max(0, Math.min(CHIP_LIMIT - you, chips.them));
  const flying = transfer && transfer.ms > 0 ? Math.max(0, Math.min(transfer.amount, transfer.from === 'you' ? them : you)) : 0;
  if (!transfer || flying === 0) {
    const out: ChipPose[] = [];
    for (let i = 0; i < you; i++) out.push(chipSlot('you', i));
    for (let i = 0; i < them; i++) out.push(chipSlot('them', i));
    return out;
  }
  const payer = transfer.from;
  const receiver: Side = payer === 'you' ? 'them' : 'you';
  const after = { you, them };
  const payerBefore = after[payer] + flying;
  const receiverBefore = after[receiver] - flying;
  const gap = flightStagger(flying, transfer.ms, stagger);
  const out: ChipPose[] = [];
  for (let i = 0; i < receiverBefore; i++) out.push(chipSlot(receiver, i));
  for (let i = 0; i < payerBefore - flying; i++) out.push(chipSlot(payer, i));
  for (let k = 0; k < flying; k++) {
    const from = chipSlot(payer, payerBefore - 1 - k);
    const to = chipSlot(receiver, receiverBefore + k);
    const step = Math.max(0, Math.min(FLIGHT_KOMA, Math.floor((sinceMs - k * gap) / KOMA_MS)));
    const p = step / FLIGHT_KOMA;
    out.push({ x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p + ARC_CM * Math.sin(Math.PI * p), z: from.z + (to.z - from.z) * p });
  }
  return out;
}

// True while a chip of this beat is still in the air.
export function chipsFlying(transfer: TableStage3D['transfer'], sinceMs: number, stagger: number): boolean {
  if (!transfer || transfer.ms <= 0 || transfer.amount <= 0) return false;
  return sinceMs < (transfer.amount - 1) * flightStagger(transfer.amount, transfer.ms, stagger) + FLIGHT_MS;
}

// ---- Cards: a lock turns over in four koma steps (doc 03 section 8, cards_flip). ----

export const FLIP_STEPS = 4;
// The card's roll around its long axis at `sinceMs`: PI is face down, 0 face up. ms 0 jumps.
export function flipAngle(sinceMs: number, delayMs: number, ms: number): number {
  if (ms <= 0) return 0;
  const step = Math.max(0, Math.min(FLIP_STEPS, Math.floor((sinceMs - delayMs) / KOMA_MS) + (sinceMs >= delayMs ? 1 : 0)));
  return Math.PI * (1 - step / FLIP_STEPS);
}
export const FLIP_DONE_MS = (delayMs: number) => delayMs + (FLIP_STEPS - 1) * KOMA_MS;

// ---- Tribunal (doc 02 section 7): the room's palette steps 0 -> 3 in 60 ms steps, and back the same way. ----

export const TRIBUNAL_STEP_MS = 60;
export const TRIBUNAL_MAX = 3;
export function tribunalLevel(from: number, to: number, sinceMs: number, stepMs: number): number {
  if (stepMs <= 0 || from === to) return to;
  const moved = Math.min(Math.abs(to - from), Math.floor(Math.max(0, sinceMs) / stepMs) + 1);
  return from + Math.sign(to - from) * moved;
}

// ---- The phase clock: the senko burns down in ten steps, its ember ochre-hi in the last ten seconds. ----

export const URGENT_MS = 10_000;
export function incenseState(deadline: number | null, now: number, totalMs: number): { length: number; urgent: boolean; nextChangeMs: number | null } | null {
  if (deadline === null || totalMs <= 0) return null;
  const left = Math.max(0, deadline - now);
  const stepMs = totalMs / ROOM.koro.steps;
  const steps = Math.ceil(Math.min(left, totalMs) / stepMs);
  let next: number | null = null;
  if (left > 0) {
    next = left - (steps - 1) * stepMs;
    if (left > URGENT_MS) next = Math.min(next, left - URGENT_MS);
    next = Math.max(1, Math.ceil(next));
  }
  return { length: incenseLength(left, totalMs), urgent: left > 0 && left <= URGENT_MS, nextChangeMs: next };
}

// ---- Who still owes this phase an action (doc 02 section 7), from the same rule as the pods' spotlight. ----

export function tableSpotlight(view: TableView | null, blocked: boolean): Side | 'none' {
  if (!view || view.yourSeat === null || blocked) return 'none';
  const you = view.yourSeat;
  const them = you === 0 ? 1 : 0;
  if (seatStatus(view, you).spotlight) return 'you';
  if (seatStatus(view, them).spotlight) return 'them';
  return 'none';
}

// ---- The camera (doc 02 section 6.2). ----

export function tableShot(beat: TableBeat | null, view: TableView | null, you: 0 | 1 | null): ShotName {
  if (beat) {
    switch (beat.kind) {
      case 'claims_open':
        return 'table_claims';
      case 'phase_open':
        return beat.phase === 'CALL' ? 'table_call' : 'table_pov';
      case 'reveal_start':
      case 'cards_flip':
      case 'stamps':
        return 'table_reveal';
      case 'stake_transfer':
        return 'table_stake';
      case 'call_verdict':
        // Named after the accused side: the caller accuses the other seat.
        return beat.seat === you ? 'table_tribunal_them' : 'table_tribunal_you';
      case 'hand_settled':
        return 'table_settle';
      case 'table_finished':
      case 'table_cancelled':
        return 'table_finished';
      default:
        break;
    }
  }
  if (view?.status === 'FINISHED' || view?.status === 'CANCELLED') return 'table_finished';
  if (view?.status === 'ACTIVE' && view.phase === 'CALL') return 'table_call';
  return 'table_pov';
}

// How long the camera takes to reach a shot: the reveal and the tribunal whip (one beat), a push-in takes the banner,
// everything else one beat; a stake shot holds still so the chips can be counted.
export function tableShotMs(shot: ShotName, d: { beat: number; banner: number }): number {
  if (shot === 'table_claims' || shot === 'table_call' || shot === 'table_finished') return d.banner;
  return d.beat;
}
