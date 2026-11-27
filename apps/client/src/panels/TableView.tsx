import { useSyncExternalStore } from 'react';
import { LIARS_TABLE } from '@rps-arena/shared/liars';
import { MOVES, type Move } from '@rps-arena/shared/types';
import type { TableView as Table } from '../ags/liarsTable';
import { MoveIcon } from '../components/pixel-art/icons';
import { cx } from '../components/ui/cx';
import { Notice } from '../components/ui/Notice';
import { PixelBadge } from '../components/ui/PixelBadge';
import { PixelButton } from '../components/ui/PixelButton';
import { RowList } from '../components/ui/RowList';
import { ScoreRow } from '../components/ui/ScoreRow';
import { formatDuration, useNow } from '../lib/time';
import { valueOf } from '../state/load';
import { usePlayer } from '../state/player';
import { handLine, houseRuleText, tableStep, type TableStep } from '../table/tableMachine';
import { callOrPass, clearTableError, declare, getTableStore, lock, sitDown, subscribeTable, type TableStoreState } from '../table/tableStore';
import { VERDICT_TEXT } from './arena';

export const useTable = (): TableStoreState => useSyncExternalStore(subscribeTable, getTableStore, getTableStore);

// Liar's Table inside the Arena card (ADR 009). Everything shown comes from the referee's view of the table; the
// opponent's lock and call only appear in the revealed hands, which the referee sends after the reveal.
export function TableView({ opponentName }: { opponentName: string }) {
  return <TableBoard table={useTable()} opponentName={opponentName} />;
}

// The drawing itself, from a store snapshot, so the #__ui gallery can show every step without a live table.
export function TableBoard({ table, opponentName }: { table: TableStoreState; opponentName: string }) {
  const { view, busy } = table;
  const step = tableStep(view);
  const ticking = view?.status === 'ACTIVE' && view.phaseDeadline !== null;
  const now = useNow(ticking ? 1_000 : null);
  const you = view?.yourSeat ?? null;
  const mine = you === null ? undefined : view?.seats[you];
  const theirs = you === null ? undefined : view?.seats[you === 0 ? 1 : 0];

  return (
    <div className="table-view" data-table-status={view?.status ?? 'NONE'} data-table-phase={view?.phase ?? ''}>
      {table.error ? (
        <Notice tone="error" onDismiss={clearTableError}>
          {table.error}
        </Notice>
      ) : null}

      <dl className="score">
        <ScoreRow label="House rule" value={houseRuleText(view)} />
        {view && view.status !== 'WAITING' ? <ScoreRow label="Hand" value={`${Math.min(view.hand, view.handsTotal)} of ${view.handsTotal}`} /> : null}
        {mine?.seated ? <ScoreRow label="Your chips" value={String(mine.chips)} /> : null}
        {theirs?.seated ? <ScoreRow label={`${opponentName} chips`} value={String(theirs.chips)} /> : null}
      </dl>

      {ticking && view.phaseDeadline !== null ? (
        <p className="arena__timer">
          <span className="sr-only">Time left in this phase: </span>
          {formatDuration((view.phaseDeadline - now) / 1000)}
        </p>
      ) : null}

      <StepControls step={step} view={view} busy={busy || table.loading} opponentName={opponentName} />
      {step.kind === 'finished' ? <TableResult step={step} settled={table.settled} /> : null}
      {view && view.hands.length > 0 && you !== null ? (
        <RowList
          title="Revealed hands"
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
              data: { 'data-hand': String(hand.number) },
            };
          })}
        />
      ) : null}
    </div>
  );
}

function StepControls({ step, view, busy, opponentName }: { step: TableStep; view: Table | null; busy: boolean; opponentName: string }) {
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
    case 'declared':
      return <p className="status-line">You declared {step.move}. {opponentName} sees it once both declarations are in.</p>;
    case 'lock':
      return (
        <>
          <TheirClaim name={opponentName} move={step.theirs} />
          <MoveGrid label="Lock your real move" banned={view?.bannedMove ?? null} busy={busy} onPick={(move) => void lock(move)} />
        </>
      );
    case 'locked':
      return <p className="status-line">You locked {step.move ?? 'your move'}. It stays hidden until the reveal.</p>;
    case 'call':
      return (
        <>
          <TheirClaim name={opponentName} move={step.theirs} />
          <div className="px-actions">
            <PixelButton disabled={busy} onClick={() => void callOrPass(true)}>
              Call the bluff
            </PixelButton>
            <PixelButton disabled={busy} onClick={() => void callOrPass(false)}>
              Let it stand
            </PixelButton>
          </div>
        </>
      );
    default:
      return null;
  }
}

// The opponent's declaration: public by the rules once both have declared, and possibly a lie.
function TheirClaim({ name, move }: { name: string; move: Move | null }) {
  if (!move) return null;
  return (
    <div className="table-claim px-frame" data-role="table-claim" data-move={move}>
      <MoveIcon move={move} scale={2} />
      <p className="status-line">
        {name} declared <strong>{move}</strong>. It may be a lie.
      </p>
    </div>
  );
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

// The referee's stamp for the whole table, and the payout. "Paid" shows only after the treasurer reported it.
function TableResult({ step, settled }: { step: Extract<TableStep, { kind: 'finished' }>; settled: boolean }) {
  const { updating } = usePlayer();
  return (
    <div className={cx('verdict-card', `verdict-card--${step.outcome}`)} data-verdict={step.outcome}>
      <p className="verdict" role="status">
        {VERDICT_TEXT[step.outcome]}
      </p>
      <p className="verdict__earned">
        {updating ? <PixelBadge tone="info">Updating</PixelBadge> : null}{' '}
        {settled ? `Paid out: ${step.mine} RPSC back to your wallet. Final chips ${step.mine} to ${step.theirs}.` : `Final chips ${step.mine} to ${step.theirs}. The house is paying your ${step.mine} chips back as RPSC.`}
      </p>
    </div>
  );
}
