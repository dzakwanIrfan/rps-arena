import { useEffect, useState } from 'react';
import { LIARS_TABLE } from '@rps-arena/shared/liars';
import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import { MOVES, type MatchResult, type Move } from '@rps-arena/shared/types';
import { isActiveStatus, type SessionView } from '../ags/session';
import { displayNameOf } from '../ags/users';
import { DebugDrawer } from '../components/game/DebugDrawer';
import { CoinIcon, MoveIcon, ScreenIcon } from '../components/pixel-art/icons';
import { cx } from '../components/ui/cx';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { PixelModal } from '../components/ui/PixelModal';
import { RowList } from '../components/ui/RowList';
import { ScoreRow } from '../components/ui/ScoreRow';
import { formatDuration, useNow } from '../lib/time';
import {
  cancelQuickMatch,
  clearError,
  createMyParty,
  inviteToMyParty,
  leaveDuel,
  leaveMyParty,
  playMove,
  quickMatch,
  removeFromMyParty,
  startPrivateDuel,
} from '../match/matchStore';
import { valueOf } from '../state/load';
import { closeDebug, installDebugShortcut, useDebugOpen } from '../state/debugDrawer';
import { isTableOver, tableHeadline, tableHint, tableRules, tableStep } from '../table/tableMachine';
import { useTableStage } from '../table/tableSequencer';
import type { TableStoreState } from '../table/tableStore';
import { usePlayer } from '../state/player';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { useMatch } from '../useMatch';
import { headline, nextStepFor, opponentStatus, VERDICT_TEXT, verdictOf } from './arena';
import { nameForSku } from './store';
import { useLooks } from '../state/looks';
import { DuelSeats, type DuelOpponent } from './DuelSeats';
import { TableView, useTable } from './TableView';
import { VerdictMove } from './VerdictMove';

const nameOf = (userId: string): string => displayNameOf(userId) ?? `player ${userId.slice(0, 6)}`;
const shortId = (id: string): string => (id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id);

// The Arena: the focal screen. One headline says what is happening (UX-12), one action slot holds the next step,
// the moves are the largest controls during a duel (UX-14), and the result shows what it earned (UX-13).
export function MatchPanel() {
  const auth = useAuth();
  const { connection } = useLobby();
  const store = useMatch();
  const me = auth.kind === 'signed-in' ? auth.session.userId : '';
  const { match, duel, busy, myMove, opponentMoved, referee } = store;
  const now = useNow(match.phase === 'queueing' ? 1_000 : null);
  const connected = connection.kind === 'connected';
  const opponent = opponentStatus(duel, me);
  const table = useTable();
  // ADR 009: an rps-table session is a Liar's Table; its words come from the table, not from the classic round.
  const atTable = match.phase === 'in_session' && referee.kind === 'table';
  const step = tableStep(table.view);
  useEffect(installDebugShortcut, []);
  let status = headline(match, myMove, opponentMoved, referee);
  // Player words only; the technical reason (AMS, the referee, Lobby) is in the Debug Drawer (ADR 010).
  let hint = match.phase === 'in_session' && referee.kind === 'waiting' ? 'The moves open in a moment.' : subline(match.phase);
  if (atTable) {
    status = table.loading ? 'Opening the table' : tableHeadline(step, table.view);
    hint = table.loading ? '' : tableHint(step);
  }

  return (
    <div className="arena" data-match-phase={match.phase} data-referee={referee.kind}>
      <PixelCard titleId="arena-title" title="Arena" icon={<ScreenIcon screen="arena" />} variant="raised" className="arena__card">
        <p className="arena__headline" data-role="match-status" role="status">
          {status}
        </p>
        {match.phase === 'queueing' ? (
          <p className="arena__timer">
            <span className="sr-only">Time in the queue: </span>
            {formatDuration((now - match.since) / 1000)}
          </p>
        ) : null}
        {hint ? <p className="status-line">{hint}</p> : null}
        {atTable && !table.loading ? (
          <details className="arena__rules">
            <summary>How this hand works</summary>
            <p>{tableRules(step, table.view)}</p>
          </details>
        ) : null}

        {match.phase === 'idle' && match.notice ? <Notice live={false}>{match.notice}</Notice> : null}
        {store.error ? (
          <Notice tone="error" onDismiss={clearError} action={nextStep(store.errorCode)}>
            {store.error}
          </Notice>
        ) : null}
        {!connected ? <Notice live={false}>Reconnecting to the game. Match updates resume once you are back online.</Notice> : null}
        {opponent.kind === 'left' && match.phase === 'in_session' ? (
          <Notice>{nameOf(opponent.userId)} left the match. Leave it to play again.</Notice>
        ) : null}

        {duel && !atTable && match.phase !== 'in_session' ? (
          // During a round (and at a Liar's Table) the opponent's seat carries the name instead.
          <p className="arena__opponent">
            Against <strong>{opponent.kind === 'waiting' ? 'the other player' : nameOf(opponent.userId)}</strong>
            {opponent.kind === 'invited' ? ' (invited, not joined yet)' : opponent.kind === 'left' ? ' (left the match)' : ''}
          </p>
        ) : null}

        {atTable ? <TableView opponentName={opponent.kind === 'waiting' ? 'Your opponent' : nameOf(opponent.userId)} /> : null}
        {match.phase === 'in_session' && !atTable ? (
          <ClassicRound
            opponentName={opponent.kind === 'present' || opponent.kind === 'invited' || opponent.kind === 'left' ? nameOf(opponent.userId) : 'Your opponent'}
            opponent={opponent.kind}
            opponentId={opponent.kind === 'waiting' ? null : opponent.userId}
            myMove={myMove}
            opponentMoved={opponentMoved}
            connecting={referee.kind === 'waiting'}
            busy={busy || referee.kind === 'waiting' || referee.kind === 'failed'}
          />
        ) : null}
        {match.phase === 'resolved' ? <VerdictCard me={me} result={match.result} /> : null}

        <ActionSlot connected={connected} tableOver={atTable && isTableOver(table.view)} />
        <ArenaDebug opponent={opponent} atTable={atTable} table={table} connected={connected} />
      </PixelCard>

      {match.phase === 'in_session' ? (
        // One focal point during a duel: the party folds away until the match is over.
        <details className="arena__party">
          <summary>{store.party ? `Party · ${store.party.members.length} ${store.party.members.length === 1 ? 'member' : 'members'}` : 'Play with a friend'}</summary>
          <PartyCard me={me} party={store.party} busy={busy} inMatch />
        </details>
      ) : (
        <PartyCard me={me} party={store.party} busy={busy} inMatch={match.phase !== 'idle'} />
      )}
    </div>
  );
}

// Everything a developer needs about this match, hidden from players (ADR 010). The "Opponent" and "Game session"
// rows are an E2E contract (scripts/lib/e2e.mjs bothInSession reads them through textContent, hidden or not).
function ArenaDebug({ opponent, atTable, table, connected }: { opponent: ReturnType<typeof opponentStatus>; atTable: boolean; table: TableStoreState; connected: boolean }) {
  const open = useDebugOpen();
  const { match, duel, referee, errorCode } = useMatch();
  const now = useNow(open && atTable && table.view?.phaseDeadline ? 1_000 : null);
  const deadline = table.view?.phaseDeadline ?? null;
  const stage = useTableStage();
  const notes: string[] = [];
  if (!connected) notes.push('Lobby WebSocket is down; session and matchmaking notifications wait for the reconnect.');
  if (match.phase === 'in_session' && referee.kind === 'waiting') notes.push('AMS is assigning a dedicated server to this duel; the moves open once it answers.');
  if (atTable && table.loading) notes.push("Reading the table from the Liar's Table referee (Extend Service Extension).");
  return (
    <DebugDrawer open={open} onClose={closeDebug}>
      <dl className="score">
        <ScoreRow label="Match phase" value={match.phase} />
        <ScoreRow label="Referee" value={referee.kind} />
        {duel ? <ScoreRow label="Opponent" value={opponentText(opponent)} /> : null}
        {duel ? <ScoreRow label="Game session" value={shortId(duel.id)} /> : null}
        {duel ? <ScoreRow label="Session ID" value={duel.id} /> : null}
        {errorCode ? <ScoreRow label="Match error code" value={errorCode} /> : null}
        {atTable && table.view ? <ScoreRow label="Table" value={`${table.view.status} · ${table.view.phase} · hand ${table.view.hand}`} /> : null}
        {atTable && deadline !== null ? <ScoreRow label="Phase deadline" value={`${deadline} (${Math.max(0, Math.round((deadline - now) / 1000))} s left)`} /> : null}
        {atTable && table.errorCode ? <ScoreRow label="Table error code" value={table.errorCode} /> : null}
        {atTable ? <ScoreRow label="Beat" value={stage.beat ? `${stage.beat.kind}${stage.beat.hand ? ` (hand ${stage.beat.hand})` : ''}${stage.blocked ? ', blocking' : ''}` : 'idle'} /> : null}
        {atTable ? <ScoreRow label="Queued beats" value={String(stage.queued)} /> : null}
        {atTable && stage.beat?.mismatch ? <ScoreRow label="Replay mismatch" value="chips jumped to the referee's chipsAfter" /> : null}
      </dl>
      {atTable && table.error ? <p className="debug-drawer__raw">{table.error}</p> : null}
      {notes.map((note) => (
        <p key={note} className="debug-drawer__raw">
          {note}
        </p>
      ))}
      {atTable && table.view ? <pre className="debug-drawer__json">{JSON.stringify(table.view, null, 2)}</pre> : null}
    </DebugDrawer>
  );
}

function subline(phase: string): string {
  switch (phase) {
    case 'idle':
      return 'Quick Match pairs you with the next player who is looking.';
    case 'queueing':
      return 'Cancel any time; your ticket leaves the queue with you.';
    case 'matched':
      return 'Joining the game session…';
    case 'in_session':
      return 'Pick once. Your move stays hidden until you both pick.';
    default:
      return 'Play again, or leave the match to free your seat.';
  }
}

function opponentText(o: ReturnType<typeof opponentStatus>): string {
  if (o.kind === 'present') return nameOf(o.userId);
  if (o.kind === 'invited') return `${nameOf(o.userId)} (invited, not joined yet)`;
  if (o.kind === 'left') return `${nameOf(o.userId)} (left the match)`;
  return 'waiting for the other player';
}

function nextStep(code: string | null) {
  const step = nextStepFor(code);
  return step ? <a href={step.href}>{step.text}</a> : undefined;
}

// One slot whose first button keeps its place across phases, so keyboard focus survives a phase change (UX-30).
function ActionSlot({ connected, tableOver }: { connected: boolean; tableOver: boolean }) {
  const { match, busy, referee } = useMatch();
  const { wallet } = usePlayer();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const atTable = referee.kind === 'table' && match.phase === 'in_session';
  const live = (match.phase === 'matched' || match.phase === 'in_session') && !tableOver;
  const balance = valueOf(wallet);
  // The referee refuses a seat without the buy-in anyway; saying so here saves a queue that cannot end at a table.
  const tableBlocker = balance !== null && balance < LIARS_TABLE.buyIn ? `Liar's Table needs ${LIARS_TABLE.buyIn} RPSC to sit. You have ${balance}.` : null;

  let main;
  if (match.phase === 'idle' || match.phase === 'resolved') {
    main = (
      <PixelButton key="main" variant="primary" size="lg" disabled={!connected || busy} onClick={() => void quickMatch()}>
        Find a Quick Match
      </PixelButton>
    );
  } else if (match.phase === 'queueing') {
    main = (
      <PixelButton key="main" size="lg" disabled={busy} onClick={() => void cancelQuickMatch()}>
        Cancel matchmaking
      </PixelButton>
    );
  } else if (tableOver) {
    main = (
      <PixelButton key="main" variant="primary" disabled={busy} onClick={() => void leaveDuel()}>
        Back to the Arena
      </PixelButton>
    );
  } else {
    main = (
      <PixelButton key="main" disabled={busy} onClick={() => setConfirmLeave(true)}>
        {atTable ? 'Leave the table' : 'Leave the match'}
      </PixelButton>
    );
  }
  const idle = match.phase === 'idle' || match.phase === 'resolved';

  return (
    <div className="px-actions arena__actions">
      {main}
      {idle ? (
        <PixelButton
          disabled={!connected || busy || tableBlocker !== null}
          aria-describedby={tableBlocker ? 'table-blocker' : 'table-about'}
          onClick={() => void quickMatch('table')}
        >
          {`Play Liar's Table · ${LIARS_TABLE.buyIn} RPSC`}
        </PixelButton>
      ) : null}
      {match.phase === 'resolved' ? (
        <PixelButton disabled={busy} onClick={() => void leaveDuel()}>
          Leave the match
        </PixelButton>
      ) : null}
      {idle ? (
        <p id={tableBlocker ? 'table-blocker' : 'table-about'} className="status-line arena__mode-note">
          {tableBlocker ?? `Liar's Table: ${LIARS_TABLE.hands} hands of declaring, bluffing, and calling bluffs. Chips left at the end come back as RPSC.`}
        </p>
      ) : null}
      <PixelModal
        open={confirmLeave && live}
        title={atTable ? 'Leave this table?' : 'Leave this duel?'}
        onClose={() => setConfirmLeave(false)}
        actions={
          <>
            <PixelButton onClick={() => setConfirmLeave(false)}>Keep playing</PixelButton>
            <PixelButton
              variant="primary"
              onClick={() => {
                setConfirmLeave(false);
                void leaveDuel();
              }}
            >
              {atTable ? 'Leave the table' : 'Leave the duel'}
            </PixelButton>
          </>
        }
      >
        <p>
          {atTable
            ? 'Your seat keeps playing without you: random declarations, honest locks, no calls. The chips it ends with still come back to you as RPSC.'
            : 'The round is not decided yet, so it counts for nobody. Your opponent sees that you left.'}
        </p>
      </PixelModal>
    </div>
  );
}

// UI overhaul F6: the classic round on the gameplay kit. Both seats, then the move grid in the same action area as the
// Liar's Table, so the F5 fade-in applies to it too.
function ClassicRound({
  opponentName,
  opponent,
  myMove,
  opponentMoved,
  connecting,
  busy,
  opponentId,
}: {
  opponentName: string;
  opponent: DuelOpponent;
  opponentId: string | null;
  myMove: Move | null;
  opponentMoved: boolean;
  connecting: boolean;
  busy: boolean;
}) {
  const { inventory, profile } = usePlayer();
  const loadout = valueOf(inventory)?.loadout ?? {};
  const lookFor = useLooks(opponentId ? [opponentId] : []);
  return (
    <>
      <DuelSeats
        opponentName={opponentName}
        opponent={opponent}
        myMove={myMove}
        mySkin={myMove ? (loadout[myMove] ?? null) : null}
        opponentMoved={opponentMoved}
        connecting={connecting}
        opponentLook={opponentId ? lookFor(opponentId) : null}
        myLook={valueOf(profile)?.look ?? null}
      />
      <div className="table-actions">
        <MovePicker myMove={myMove} busy={busy} />
      </div>
    </>
  );
}

function MovePicker({ myMove, busy }: { myMove: Move | null; busy: boolean }) {
  const { inventory } = usePlayer();
  const loadout = valueOf(inventory)?.loadout ?? {};
  return (
    <div className="moves">
      <div className="moves__grid" role="group" aria-label="Choose your move">
        {MOVES.map((move) => (
          <button
            key={move}
            type="button"
            className={cx('move-button', 'px-frame', myMove === move && 'is-selected')}
            disabled={busy || Boolean(myMove)}
            aria-pressed={myMove === move}
            onClick={() => void playMove(move)}
          >
            <MoveIcon move={move} skin={loadout[move]} scale={3} />
            <span className="move-button__label">{move}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// The referee's stamp, both moves drawn, and what the match earned: the reward shows as received only after the
// wallet really grew (state/player.ts), never assumed (R-38). Both skins come from the referee's result (ADR 006),
// so both screens draw the same thing, and nothing about a skin exists before the round is decided.
export function VerdictCard({ me, result }: { me: string; result: MatchResult }) {
  const { reward, progress, inventory } = usePlayer();
  const verdict = verdictOf(result, me);
  const opponentId = Object.keys(result.moves).find((id) => id !== me);
  const mine = result.moves[me];
  const theirs = opponentId ? result.moves[opponentId] : undefined;
  const offers = valueOf(inventory)?.offers ?? [];
  const mySkin = result.skins?.[me];
  const theirSkin = opponentId ? result.skins?.[opponentId] : undefined;
  const skinName = (sku: string | undefined) => (sku ? nameForSku(sku, offers) : null);
  const stats = valueOf(progress)?.stats;

  let earned = stats ? `Wins ${stats.wins} · matches ${stats.matches}` : '';
  if (verdict === 'win') {
    if (reward?.status === 'received') earned = `+${RPS_WIN_REWARD} RPSC received.${stats ? ` Wins ${stats.wins}.` : ''}`;
    else if (reward?.status === 'unconfirmed') earned = `The +${RPS_WIN_REWARD} RPSC reward has not shown up yet. Check the Store in a moment.`;
    else earned = `+${RPS_WIN_REWARD} RPSC on its way…`;
  }

  return (
    // UI overhaul F6: the clash (both moves turn over, VS, the stamp, then what it earned) is staged in CSS on
    // elements that exist from the first frame, because the E2E scripts read them as soon as the round resolves.
    <div className={cx('verdict-card', 'verdict-card--clash', `verdict-card--${verdict}`)} data-verdict={verdict}>
      <p className="verdict" role="status">
        {VERDICT_TEXT[verdict]}
      </p>
      <div className="verdict__moves">
        <VerdictMove who="You" move={mine} skin={mySkin} skinName={skinName(mySkin)} lose={verdict === 'lose'} />
        <span className="verdict__vs" aria-hidden="true">
          VS
        </span>
        <VerdictMove
          who={opponentId ? nameOf(opponentId) : 'Opponent'}
          move={theirs}
          skin={theirSkin}
          skinName={skinName(theirSkin)}
          lose={verdict === 'win'}
          data-role="opponent-move"
          data-skin={theirSkin ?? ''}
        />
      </div>
      <p className="verdict__earned">
        {verdict === 'win' && reward?.status === 'received' ? (
          <span className="payout-cue payout-cue--lead" aria-hidden="true">
            <CoinIcon scale={2} />
          </span>
        ) : null}
        {earned}
      </p>
    </div>
  );
}

function PartyCard({ me, party, busy, inMatch }: { me: string; party: SessionView | null; busy: boolean; inMatch: boolean }) {
  const { friends } = useLobby();
  const [invitee, setInvitee] = useState('');

  if (!party) {
    return (
      <PixelCard titleId="party-title" title="Play with a friend" icon={<ScreenIcon screen="friends" />}>
        <p className="status-line">Create a party, invite a friend, then start a Private Duel. Friends are added on the Friends screen.</p>
        <div className="px-actions">
          <PixelButton disabled={busy} onClick={() => void createMyParty()}>
            Create a party
          </PixelButton>
        </div>
      </PixelCard>
    );
  }

  const isLeader = party.leaderId === me;
  const memberIds = new Set(party.members.map((m) => m.userId));
  const invitable = friends.map((f) => f.userId).filter((id) => !memberIds.has(id));
  const joinedOthers = party.members.filter((m) => m.userId !== me && isActiveStatus(m.status)).length;
  // UX-08: the duel needs exactly one other joined member; the button says so instead of failing after a click.
  let duelBlocker: string | null = null;
  if (inMatch) duelBlocker = 'Finish or leave the current match first.';
  else if (joinedOthers === 0) duelBlocker = 'Needs one friend who has joined the party.';
  else if (joinedOthers > 1) duelBlocker = 'A duel is 1v1: keep exactly one friend in the party.';

  return (
    <PixelCard titleId="party-title" title="Party" icon={<ScreenIcon screen="friends" />}>
      <RowList
        empty="Nobody in the party."
        rows={party.members.map((m) => ({
          key: m.userId,
          name: `${nameOf(m.userId)}${m.userId === party.leaderId ? ' (leader)' : ''}${m.userId === me ? ' (you)' : ''}`,
          meta: m.status.toLowerCase(),
          data: { 'data-user-id': m.userId },
          actions:
            isLeader && m.userId !== me ? (
              <PixelButton disabled={busy} aria-label={`Remove ${nameOf(m.userId)} from the party`} onClick={() => void removeFromMyParty(m.userId)}>
                Remove
              </PixelButton>
            ) : undefined,
        }))}
      />

      {isLeader ? (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (invitee) void inviteToMyParty(invitee).then(() => setInvitee(''));
          }}
        >
          <Field id="party-invitee" label="Invite a friend" hint={invitable.length ? undefined : 'All your friends are in the party, or you have none yet.'}>
            <select value={invitee} onChange={(e) => setInvitee(e.target.value)} disabled={invitable.length === 0}>
              <option value="">{invitable.length ? 'Choose a friend' : 'No friend to invite'}</option>
              {invitable.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
            </select>
          </Field>
          <PixelButton type="submit" disabled={busy || !invitee}>
            Send party invite
          </PixelButton>
        </form>
      ) : (
        <p className="status-line">{nameOf(party.leaderId)} leads this party and starts the duel. Accept the duel invite when it appears at the top.</p>
      )}

      <div className="px-actions">
        {isLeader ? (
          <PixelButton disabled={busy || duelBlocker !== null} aria-describedby={duelBlocker ? 'duel-blocker' : undefined} onClick={() => void startPrivateDuel()}>
            Start a Private Duel
          </PixelButton>
        ) : null}
        <PixelButton disabled={busy} onClick={() => void leaveMyParty()}>
          Leave the party
        </PixelButton>
      </div>
      {isLeader && duelBlocker ? (
        <p id="duel-blocker" className="status-line">
          {duelBlocker}
        </p>
      ) : null}
    </PixelCard>
  );
}
