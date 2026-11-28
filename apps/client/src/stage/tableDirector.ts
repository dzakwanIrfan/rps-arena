import { LIARS_TABLE } from '@rps-arena/shared/liars';
import type { TableView } from '../ags/liarsTable';
import type { SequencerState } from '../components/game/sequencer';
import type { TableBeat, TableSnapshot } from '../table/tableBeats';
import { revealCards, revealingHand, theirCards, yourCards, type Cards } from '../table/tableCards';
import { SHOTS, type ShotName } from './camera/shots';
import { incenseState, tableShot, tableShotMs, tableSpotlight, type SeatCards3D, type Side, type TableStage3D } from './choreo/table3d';
import type { StageImpulse } from './director';

// ADR 015, docs/threejs-immersion/02 sections 6.2, 7, and 8: the one place that maps the Liar's Table to the stage,
// the way director.ts maps the classic duel. It only listens: to the table store (authoritative: the phase clock, the
// payout), to the table's Visual Sequencer (what the board shows now, beat by beat), and to hover and focus on the
// call buttons (the DOM stays the only place that takes input).
//
// SECURITY: the cards come from table/tableCards.ts, the same rules the DOM board uses: their claim only once both
// declared, their lock only as "locked" until the hand is revealed (the referee sends nothing more before that).

export interface TableStageCommands {
  show(view: 'table' | null): void;
  setShot(name: ShotName, ms: number, lean?: number): void;
  setTable(state: TableStage3D | null): void;
  impulse(i: StageImpulse): void;
}

type Subscribe = (listener: () => void) => () => void;

export interface TableDirectorDeps {
  stage: TableStageCommands;
  // The Arena shows a Liar's Table now (a session on the rps-table template).
  active: { get(): boolean; subscribe: Subscribe };
  table: { get(): { view: TableView | null; settled: boolean }; subscribe: Subscribe };
  sequencer: { get(): SequencerState<TableSnapshot | null, TableBeat>; subscribe: Subscribe };
  // --dur-beat, --dur-banner, --stagger, --shake-dur; 0 with reduced motion or ?motion=instant (every move a cut).
  ms(): { beat: number; banner: number; stagger: number; shake: number };
  now(): number;
  timer: { set(run: () => void, ms: number): () => void };
  doc: { addEventListener(type: string, fn: (e: Event) => void): void; removeEventListener(type: string, fn: (e: Event) => void): void } | null;
}

export interface TableDirector {
  stop(): void;
  // Sends the current state again, with cuts: for a runtime that came up (or back) in the middle of a table.
  replay(): void;
}

// The jolt of a call (doc 02 section 7): the one shake of the hand, no FOV punch.
export const TABLE_TRAUMA = 0.5;
// "Call the bluff" under the pointer or the keyboard focus leans the frame 2% toward their claim (doc 02 section 8.1).
export const RIM_LEAN = 0.02;

const other = (seat: 0 | 1): 0 | 1 => (seat === 0 ? 1 : 0);
const face = (c: Cards | null): SeatCards3D | null => (c ? { claim: c.claim, lock: c.lock } : null);

export function createTableDirector(deps: TableDirectorDeps): TableDirector {
  const { stage } = deps;
  let showing = false;
  let key: string | null = null;
  let lastShot: string | null = null;
  let lastBeat: TableBeat | null = null;
  let beatCount = 0;
  let queuedBefore = 0;
  let shookFor: TableBeat | null = null;
  let hover: 'call' | 'pass' | null = null;
  let replaying = false;
  let cancelTimer: (() => void) | null = null;

  const shoot = (shot: ShotName, ms: number, lean = 0) => {
    const id = `${shot}|${lean}`;
    if (id === lastShot) return;
    stage.setShot(shot, replaying ? 0 : ms, lean);
    lastShot = id;
  };

  const update = () => {
    cancelTimer?.();
    cancelTimer = null;
    if (!deps.active.get()) {
      if (showing) {
        stage.setTable(null);
        stage.show(null);
        showing = false;
      }
      key = null;
      lastShot = null;
      lastBeat = null;
      hover = null;
      return;
    }
    const store = deps.table.get();
    const seq = deps.sequencer.get();
    const view = seq.displayed?.view ?? store.view;
    const beat = seq.beat;
    if (!showing) {
      stage.show('table');
      showing = true;
    }
    const tableKey = view?.sessionId ?? 'none';
    const fresh = tableKey !== key;
    key = tableKey;
    if (beat !== lastBeat && beat) beatCount += 1;
    // A Skip or a flush (less than 5 s left) empties the queue at once: the camera cuts to where the table is now.
    const cut = beat === null && lastBeat !== null && queuedBefore > 0;
    lastBeat = beat;
    queuedBefore = seq.queued;

    const you = view?.yourSeat ?? null;
    const them = you === null ? null : other(you);
    const sideOf = (seat: 0 | 1 | undefined): Side => (seat === you ? 'you' : 'them');
    const playing = view?.status === 'ACTIVE';
    const reveal = view ? revealingHand(view.hands, beat) : null;
    const cardsOf = (seat: 0 | 1 | null, side: Side): SeatCards3D | null => {
      if (seat === null || !view) return null;
      if (reveal) return face(revealCards(reveal, seat, beat!));
      if (!playing) return null;
      return face(side === 'you' ? yourCards(view.seats[seat]) : theirCards(view.seats[seat]));
    };
    const chipsNow = seq.displayed?.chips ?? (view ? [view.seats[0]?.chips ?? 0, view.seats[1]?.chips ?? 0] : [0, 0]);
    const ms = deps.ms();
    const moving = beat && (beat.kind === 'stake_transfer' || beat.kind === 'call_verdict') && beat.amount && beat.from !== undefined;
    const finished = view?.status === 'FINISHED' && you !== null && them !== null && !seq.blocked;
    const mine = you === null ? 0 : (view?.seats[you]?.chips ?? 0);
    const theirs = them === null ? 0 : (view?.seats[them]?.chips ?? 0);

    // The phase clock from the store (the board's clock may lag a reveal behind); one redraw per step, none between.
    const live = store.view;
    const ticking = live && (live.status === 'ACTIVE' || live.status === 'WAITING') && live.phaseDeadline !== null;
    const clock = ticking ? incenseState(live.phaseDeadline, deps.now(), (live.status === 'WAITING' ? LIARS_TABLE.sitSeconds : LIARS_TABLE.phaseSeconds) * 1000) : null;
    if (clock?.nextChangeMs) cancelTimer = deps.timer.set(update, clock.nextChangeMs);

    const callPhase = playing && view.phase === 'CALL' && !reveal;
    const state: TableStage3D = {
      key: tableKey,
      beat: beat ? `${beat.kind}#${beatCount}` : '',
      spotlight: tableSpotlight(view, seq.blocked),
      cards: { you: cardsOf(you, 'you'), them: cardsOf(them, 'them') },
      flip: beat?.kind === 'cards_flip',
      chips: you === null || them === null ? { you: 0, them: 0 } : { you: chipsNow[you], them: chipsNow[them] },
      transfer: moving ? { from: sideOf(beat.from), amount: beat.amount!, ms: ms.beat > 0 ? beat.ms : 0 } : null,
      tribunal: beat?.kind === 'call_verdict' && beat.seat !== undefined ? sideOf(other(beat.seat)) : null,
      dim: (beat?.kind === 'stake_transfer' && !beat.amount) || Boolean(callPhase),
      incense: clock ? { length: clock.length, urgent: clock.urgent } : null,
      rim: Boolean(callPhase) && hover === 'call',
      outcome: finished ? (mine > theirs ? 'win' : mine < theirs ? 'lose' : 'draw') : null,
      coin: Boolean(finished) && store.settled && mine > 0,
    };
    stage.setTable(state);

    if (fresh) shoot('table_establish', 0);
    else {
      const shot = tableShot(beat, view, you);
      const lean = shot === 'table_call' && state.rim ? Math.round(SHOTS.table_call.width * RIM_LEAN * 10) / 10 : 0;
      shoot(shot, cut ? 0 : tableShotMs(shot, ms), lean);
    }
    // The jolt: the one shake of this hand (beat.shake marks the first call), none with reduced motion.
    if (beat?.kind === 'call_verdict' && beat.shake && beat !== shookFor && ms.shake > 0 && !replaying) {
      shookFor = beat;
      stage.impulse({ punchDegrees: 0, holdMs: 0, backMs: 0, trauma: TABLE_TRAUMA, shakeMs: ms.shake });
    }
  };

  const actionOf = (el: Element | null): 'call' | 'pass' | null => {
    const a = el?.closest?.('[data-table-action]')?.getAttribute('data-table-action');
    return a === 'call' || a === 'pass' ? a : null;
  };
  const onEnter = (e: Event) => {
    if (e.type === 'pointerover' && (e as PointerEvent).pointerType !== 'mouse') return;
    const a = actionOf(e.target as Element | null);
    if (!a || a === hover) return;
    hover = a;
    update();
  };
  const onLeave = (e: Event) => {
    const from = actionOf(e.target as Element | null);
    const to = actionOf(((e as FocusEvent | PointerEvent).relatedTarget as Element | null) ?? null);
    if (!from || from !== hover || to === hover) return;
    hover = to;
    update();
  };

  const stops = [deps.active.subscribe(update), deps.table.subscribe(update), deps.sequencer.subscribe(update)];
  for (const t of ['pointerover', 'focusin']) deps.doc?.addEventListener(t, onEnter);
  for (const t of ['pointerout', 'focusout']) deps.doc?.addEventListener(t, onLeave);
  update();
  return {
    stop() {
      cancelTimer?.();
      cancelTimer = null;
      for (const stop of stops) stop();
      for (const t of ['pointerover', 'focusin']) deps.doc?.removeEventListener(t, onEnter);
      for (const t of ['pointerout', 'focusout']) deps.doc?.removeEventListener(t, onLeave);
      if (showing) stage.show(null);
      showing = false;
    },
    replay() {
      showing = false;
      lastShot = null;
      replaying = true;
      update();
      replaying = false;
    },
  };
}
