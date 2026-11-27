import { useSyncExternalStore } from 'react';
import { HOUSE_RULE_TEXT, LIARS_TABLE } from '@rps-arena/shared/liars';
import { MOVES, type Move } from '@rps-arena/shared/types';
import type { TableSeat, TableView as Table } from '../ags/liarsTable';
import { MoveCard } from '../components/game/MoveCard';
import { PlayerPod } from '../components/game/PlayerPod';
import { HandTrack, HouseRulePlaque, PhaseMeter, type HandResult } from '../components/game/TableHud';
import { MoveIcon } from '../components/pixel-art/icons';
import { cx } from '../components/ui/cx';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { RowList } from '../components/ui/RowList';
import { useNow } from '../lib/time';
import { valueOf } from '../state/load';
import { usePlayer } from '../state/player';
import { tableErrorText } from '../table/tableErrors';
import { handLine, houseRuleText, seatStatus, tableStep, type TableStep } from '../table/tableMachine';
import { callOrPass, clearTableError, declare, getTableStore, lock, sitDown, subscribeTable, type TableStoreState } from '../table/tableStore';
import { VERDICT_TEXT } from './arena';

export const useTable = (): TableStoreState => useSyncExternalStore(subscribeTable, getTableStore, getTableStore);

// Liar's Table inside the Arena card (ADR 009). Everything shown comes from the referee's view of the table; the
// opponent's lock and call only appear in the revealed hands, which the referee sends after the reveal.
export function TableView({ opponentName }: { opponentName: string }) {
  return <TableBoard table={useTable()} opponentName={opponentName} />;
}

// The drawing itself, from a store snapshot, so the #__ui gallery can show every step without a live table.
// Zones top to bottom (docs/ui-ux-overhaul/03 section 2): HUD, their seat, your seat, the action bar. Only the action
// bar takes clicks; the rules and the hand history open on demand.
export function TableBoard({ table, opponentName }: { table: TableStoreState; opponentName: string }) {
  const { view, busy } = table;
  const step = tableStep(view);
  const ticking = (view?.status === 'ACTIVE' || view?.status === 'WAITING') && view.phaseDeadline !== null;
  const now = useNow(ticking ? 1_000 : null);
  const you = view?.yourSeat ?? null;
  const them = you === null ? null : you === 0 ? 1 : 0;
  const mine = you === null ? undefined : view?.seats[you];
  const theirs = them === null ? undefined : view?.seats[them];
  const playing = view?.status === 'ACTIVE';
  const results: HandResult[] = (view?.hands ?? []).map((h) => (h.winner === null ? 'draw' : h.winner === you ? 'win' : 'lose'));

  return (
    <div className="table-view" data-table-status={view?.status ?? 'NONE'} data-table-phase={view?.phase ?? ''}>
      {table.error ? (
        <Notice tone="error" onDismiss={clearTableError}>
          {tableErrorText(table.errorCode)}
        </Notice>
      ) : null}

      <div className="table-hud">
        <HandTrack total={view?.handsTotal || LIARS_TABLE.hands} current={playing ? view.hand : null} results={results} />
        <HouseRulePlaque
          rule={view?.houseRule ?? null}
          label={houseRuleText(view)}
          detail={view ? HOUSE_RULE_TEXT[view.houseRule] : 'The table draws one house rule when the match starts. It shows here once you sit.'}
          bannedMove={view?.bannedMove ?? null}
        />
        {ticking && view.phaseDeadline !== null ? (
          <PhaseMeter deadline={view.phaseDeadline} now={now} totalMs={(view.status === 'WAITING' ? LIARS_TABLE.sitSeconds : LIARS_TABLE.phaseSeconds) * 1000} />
        ) : null}
      </div>

      <Seat side="them" name={opponentName} view={view} seat={them ?? 1} cards={playing ? theirCards(theirs) : null} />
      <Seat side="you" name="You" view={view} seat={you ?? 0} cards={playing ? yourCards(mine) : null} />

      <div className="table-actions">
        <StepControls step={step} view={view} busy={busy || table.loading} />
      </div>
      {step.kind === 'finished' ? <TableResult step={step} settled={table.settled} /> : null}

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
  claim: { move: Move | null; state: 'empty' | 'down' | 'up' };
  lock: { move: Move | null; state: 'empty' | 'down' | 'up' };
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

function Seat({ side, name, view, seat, cards }: { side: 'you' | 'them'; name: string; view: Table | null; seat: 0 | 1; cards: Cards | null }) {
  const status = seatStatus(view, seat);
  const s = view?.seats[seat];
  return (
    <PlayerPod side={side} name={name} chips={s?.seated ? s.chips : null} state={status.state} label={status.label} spotlight={status.spotlight}>
      {cards ? (
        <>
          <MoveCard kind="claim" move={cards.claim.move} state={cards.claim.state} role={side === 'them' ? 'table-claim' : undefined} />
          <MoveCard kind="lock" move={cards.lock.move} state={cards.lock.state} />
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
      <p className="verdict__earned">{settled ? `Paid out: ${step.mine} RPSC back to your wallet.` : `Your ${step.mine} chips are on their way back as RPSC.`}</p>
    </div>
  );
}
