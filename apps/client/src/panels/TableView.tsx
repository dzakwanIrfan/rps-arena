import { useSyncExternalStore } from 'react';
import type { Look } from '@rps-arena/shared/profile';
import { HOUSE_RULE_TEXT, LIARS_TABLE } from '@rps-arena/shared/liars';
import { MOVES, type Move } from '@rps-arena/shared/types';
import type { TableHand, TableSeat, TableView as Table } from '../ags/liarsTable';
import { MoveCard } from '../components/game/MoveCard';
import { PlayerPod } from '../components/game/PlayerPod';
import { HandTrack, HouseRulePlaque, PhaseMeter, type HandResult } from '../components/game/TableHud';
import { CoinIcon, MoveIcon } from '../components/pixel-art/icons';
import { cx } from '../components/ui/cx';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { RowList } from '../components/ui/RowList';
import { useNow } from '../lib/time';
import { valueOf } from '../state/load';
import { useLooks } from '../state/looks';
import { usePlayer } from '../state/player';
import { tableErrorText } from '../table/tableErrors';
import { beatText, type TableBeat } from '../table/tableBeats';
import { handLine, houseRuleText, seatStatus, tableStep, type TableStep } from '../table/tableMachine';
import { skipBeats, useTableStage, type TableStage } from '../table/tableSequencer';
import { callOrPass, clearTableError, declare, getTableStore, lock, sitDown, subscribeTable, type TableStoreState } from '../table/tableStore';
import { VERDICT_TEXT } from './arena';

export const useTable = (): TableStoreState => useSyncExternalStore(subscribeTable, getTableStore, getTableStore);

// Liar's Table inside the Arena card (ADR 009). Everything shown comes from the referee's view of the table; the
// opponent's lock and call only appear in the revealed hands, which the referee sends after the reveal.
export function TableView({ opponentName }: { opponentName: string }) {
  const table = useTable();
  const lookFor = useLooks((table.view?.seats ?? []).map((s) => s.userId));
  return <TableBoard table={table} stage={useTableStage()} onSkip={skipBeats} opponentName={opponentName} lookFor={lookFor} />;
}

const REVEAL_BEATS = new Set<TableBeat['kind']>(['reveal_start', 'cards_flip', 'stamps', 'stake_transfer', 'call_verdict']);

// The drawing itself, from a store snapshot, so the #__ui gallery can show every step without a live table.
// Zones top to bottom (docs/ui-ux-overhaul/03 section 2): HUD, their seat, the beat stage, your seat, the action bar.
// Only the action bar takes clicks; the rules and the hand history open on demand.
// ADR 010: `table` is the authoritative store (it decides the controls and the data-table-* attributes); `stage` is
// the Visual Sequencer (it decides what the seats show right now). Without a stage the board shows the store as is.
export function TableBoard({
  table,
  stage,
  onSkip,
  opponentName,
  lookFor,
}: {
  table: TableStoreState;
  stage?: TableStage;
  onSkip?: () => void;
  opponentName: string;
  // ADR 011: the seat's pixel avatar; the gallery leaves it out and the seats show none.
  lookFor?: (userId: string) => Look;
}) {
  const { busy } = table;
  const step = tableStep(table.view);
  const view = stage?.displayed?.view ?? table.view;
  const beat = stage?.beat ?? null;
  const blocked = Boolean(stage?.blocked);
  const deadlineView = table.view;
  const ticking = (deadlineView?.status === 'ACTIVE' || deadlineView?.status === 'WAITING') && deadlineView.phaseDeadline !== null;
  const now = useNow(ticking ? 1_000 : null);
  const you = view?.yourSeat ?? null;
  const them = you === null ? null : you === 0 ? 1 : 0;
  const playing = view?.status === 'ACTIVE';
  const chips = stage?.displayed?.chips ?? null;
  // During a reveal the seats show the hand being opened, not the next hand that already started on the server.
  const reveal = beat && beat.hand && REVEAL_BEATS.has(beat.kind) ? (view?.hands[beat.hand - 1] ?? null) : null;
  const shownHands = reveal ? (view?.hands ?? []).slice(0, (beat?.hand ?? 1) - 1) : (view?.hands ?? []);
  const results: HandResult[] = shownHands.map((h) => (h.winner === null ? 'draw' : h.winner === you ? 'win' : 'lose'));
  const said = beat && you !== null ? beatText(beat, you, opponentName) : null;
  const deltaFor = (seat: 0 | 1 | null) => {
    if (seat === null || !beat?.amount || (beat.kind !== 'stake_transfer' && beat.kind !== 'call_verdict')) return null;
    const key = `${beat.kind}-${beat.hand}-${beat.seat ?? 'stake'}`;
    if (beat.to === seat) return { amount: beat.amount, key };
    if (beat.from === seat) return { amount: -beat.amount, key };
    return null;
  };
  const cardsFor = (seat: 0 | 1 | null, side: 'you' | 'them'): Cards | null => {
    if (seat === null) return null;
    if (reveal) return revealCards(reveal, seat, beat!);
    if (!playing) return null;
    return side === 'you' ? yourCards(view?.seats[seat]) : theirCards(view?.seats[seat]);
  };

  return (
    <div
      className="table-view"
      data-table-status={table.view?.status ?? 'NONE'}
      data-table-phase={table.view?.phase ?? ''}
      data-sequencer={stage?.playing ? 'playing' : 'idle'}
      data-beat={beat?.kind ?? ''}
    >
      {table.error ? (
        <Notice tone="error" onDismiss={clearTableError}>
          {tableErrorText(table.errorCode)}
        </Notice>
      ) : null}

      <div className="table-hud">
        <HandTrack total={view?.handsTotal || LIARS_TABLE.hands} current={reveal ? reveal.number : playing ? view.hand : null} results={results} />
        <HouseRulePlaque
          rule={view?.houseRule ?? null}
          label={houseRuleText(view)}
          detail={view ? HOUSE_RULE_TEXT[view.houseRule] : 'The table draws one house rule when the match starts. It shows here once you sit.'}
          bannedMove={view?.bannedMove ?? null}
        />
        {ticking && deadlineView.phaseDeadline !== null ? (
          <PhaseMeter deadline={deadlineView.phaseDeadline} now={now} totalMs={(deadlineView.status === 'WAITING' ? LIARS_TABLE.sitSeconds : LIARS_TABLE.phaseSeconds) * 1000} />
        ) : null}
      </div>

      {/* The felt: both seats and the beat stage between them. Only this part may shake; the action bar never moves. */}
      <div className={cx('table-felt', beat?.shake && 'table-felt--shake')}>
        <Seat side="them" name={opponentName} view={view} seat={them ?? 1} lookFor={lookFor} chips={them === null || !chips ? null : chips[them]} quiet={blocked} delta={deltaFor(them)} cards={cardsFor(them, 'them')} flip={beat?.kind === 'cards_flip'} />
        <div className="table-center" data-role="table-beat" aria-live="polite">
          {said ? (
            <span key={`${beat?.kind}-${beat?.hand}-${beat?.seat ?? ''}`} className={cx('table-banner', beat?.kind === 'call_verdict' && 'table-banner--call')}>
              {said}
            </span>
          ) : null}
        </div>
        <Seat side="you" name="You" view={view} seat={you ?? 0} lookFor={lookFor} chips={you === null || !chips ? null : chips[you]} quiet={blocked} delta={deltaFor(you)} cards={cardsFor(you, 'you')} flip={beat?.kind === 'cards_flip'} />
      </div>

      <div className="table-actions">
        {blocked && onSkip ? (
          <div className="px-actions">
            <PixelButton onClick={onSkip}>Skip</PixelButton>
          </div>
        ) : (
          <StepControls step={step} view={table.view} busy={busy || table.loading} />
        )}
      </div>
      {step.kind === 'finished' && !blocked ? <TableResult step={step} settled={table.settled} /> : null}

      {view && view.hands.length > 0 && you !== null ? (
        <details className="table-history">
          <summary>Hand history</summary>
          <RowList
            empty="No hand revealed yet."
            rows={[...view.hands].reverse().map((hand) => {
              const line = handLine(hand, you);
              return {
                key: String(hand.number),
                name: (
                  <span className="table-hand">
                    <span>{line.title}</span>
                    <span className="table-hand__detail">{line.detail}</span>
                  </span>
                ),
                meta: `chips ${line.chips}`,
              };
            })}
          />
        </details>
      ) : null}
    </div>
  );
}

interface Cards {
  claim: { move: Move | null; state: 'empty' | 'down' | 'up'; stamp?: 'honest' | 'bluff' | null };
  lock: { move: Move | null; state: 'empty' | 'down' | 'up' };
  // The cards of a hand being revealed: not the current hand's public claim, so no data-role="table-claim".
  revealing?: boolean;
}

// One seat of the hand being revealed: the claim stays up, the lock turns over at cards_flip, the stamp lands after.
function revealCards(hand: TableHand, seat: 0 | 1, beat: TableBeat): Cards {
  const s = hand.seats[seat];
  const open = beat.kind !== 'reveal_start';
  const stamped = open && beat.kind !== 'cards_flip';
  return {
    claim: { move: s?.declared ?? null, state: s?.declared ? 'up' : 'empty', stamp: stamped ? (s?.lied ? 'bluff' : 'honest') : null },
    lock: { move: open ? (s?.locked ?? null) : null, state: s?.locked ? (open ? 'up' : 'down') : 'empty' },
    revealing: true,
  };
}

// Your own cards are always open to you; the referee sends your declaration and your lock back to you only.
function yourCards(seat: TableSeat | undefined): Cards | null {
  if (!seat) return null;
  return {
    claim: { move: seat.declared, state: seat.declared ? 'up' : 'empty' },
    lock: { move: seat.lockedMove, state: seat.lockedMove ? 'up' : seat.locked ? 'down' : 'empty' },
  };
}

// Their claim opens once both have declared (the referee sends it then); their lock stays face down until the reveal.
function theirCards(seat: TableSeat | undefined): Cards | null {
  if (!seat) return null;
  return {
    claim: { move: seat.declared, state: seat.declared ? 'up' : seat.hasDeclared ? 'down' : 'empty' },
    lock: { move: null, state: seat.locked ? 'down' : 'empty' },
  };
}

function Seat({
  side,
  name,
  view,
  seat,
  cards,
  chips,
  quiet,
  delta,
  flip,
  lookFor,
}: {
  lookFor?: (userId: string) => Look;
  side: 'you' | 'them';
  name: string;
  view: Table | null;
  seat: 0 | 1;
  cards: Cards | null;
  chips: number | null;
  quiet: boolean;
  delta: { amount: number; key: string } | null;
  flip: boolean;
}) {
  const status = seatStatus(view, seat);
  const s = view?.seats[seat];
  // While a blocking beat plays nobody is asked to act, so the spotlight waits too.
  return (
    <PlayerPod
      side={side}
      name={name}
      chips={s?.seated ? (chips ?? s.chips) : null}
      state={quiet ? 'idle' : status.state}
      label={quiet ? '' : status.label}
      spotlight={!quiet && status.spotlight}
      delta={delta}
      avatar={s?.userId && lookFor ? lookFor(s.userId) : null}
    >
      {cards ? (
        <>
          <MoveCard kind="claim" move={cards.claim.move} state={cards.claim.state} stamp={cards.claim.stamp ?? null} role={side === 'them' && !cards.revealing ? 'table-claim' : undefined} />
          <MoveCard kind="lock" move={cards.lock.move} state={cards.lock.state} flip={flip} />
        </>
      ) : null}
    </PlayerPod>
  );
}

function StepControls({ step, view, busy }: { step: TableStep; view: Table | null; busy: boolean }) {
  const { wallet } = usePlayer();
  const balance = valueOf(wallet);
  const buyIn = view?.buyIn || LIARS_TABLE.buyIn;

  switch (step.kind) {
    case 'sit': {
      const short = balance !== null && balance < buyIn;
      return (
        <div className="px-actions">
          <PixelButton variant="primary" size="lg" disabled={busy || short} aria-describedby={short ? 'table-sit-blocker' : undefined} onClick={() => void sitDown()}>
            {`Take a seat · ${buyIn} RPSC`}
          </PixelButton>
          {short ? (
            <p id="table-sit-blocker" className="status-line">
              You have {balance} RPSC. Win a Quick Match to earn more.
            </p>
          ) : null}
        </div>
      );
    }
    case 'declare':
      return <MoveGrid label="Declare a move" banned={view?.bannedMove ?? null} busy={busy} onPick={(move) => void declare(move)} />;
    case 'lock':
      return <MoveGrid label="Lock your real move" banned={view?.bannedMove ?? null} busy={busy} onPick={(move) => void lock(move)} />;
    case 'call':
      return (
        <div className="px-actions">
          <PixelButton disabled={busy} onClick={() => void callOrPass(true)}>
            Call the bluff
          </PixelButton>
          <PixelButton disabled={busy} onClick={() => void callOrPass(false)}>
            Let it stand
          </PixelButton>
        </div>
      );
    default:
      // declared, locked, called, waiting: your seat shows what you did; nothing to click until the next phase.
      return null;
  }
}

function MoveGrid({ label, banned, busy, onPick }: { label: string; banned: Move | null; busy: boolean; onPick: (move: Move) => void }) {
  return (
    <div className="moves">
      <div className="moves__grid" role="group" aria-label={label}>
        {MOVES.map((move) => (
          <button key={move} type="button" className={cx('move-button', 'px-frame')} disabled={busy || move === banned} onClick={() => onPick(move)}>
            <MoveIcon move={move} scale={3} />
            <span className="move-button__label">{move}</span>
            {move === banned ? <span className="move-button__note">banned</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

// The stamp for the whole table, and the payout. "Paid out" shows only after the treasurer reported it.
function TableResult({ step, settled }: { step: Extract<TableStep, { kind: 'finished' }>; settled: boolean }) {
  return (
    <div className={cx('verdict-card', `verdict-card--${step.outcome}`)} data-verdict={step.outcome}>
      <p className="verdict" role="status">
        {VERDICT_TEXT[step.outcome]}
      </p>
      <p className="verdict__earned">
        {settled ? `Paid out: ${step.mine} RPSC back to your wallet.` : `Your ${step.mine} chips are on their way back as RPSC.`}
        {settled && step.mine > 0 ? (
          // The coins land once the treasurer (Event Handler) reported the payout; the sentence above already says it.
          <span className="payout-cue" aria-hidden="true">
            <CoinIcon scale={2} />+{step.mine}
          </span>
        ) : null}
      </p>
    </div>
  );
}
