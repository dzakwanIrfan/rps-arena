import { useState } from 'react';
import { LIARS_TABLE } from '@rps-arena/shared/liars';
import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import { MOVES, type MatchResult, type Move } from '@rps-arena/shared/types';
import { isActiveStatus, type SessionView } from '../ags/session';
import { displayNameOf } from '../ags/users';
import { MoveIcon, ScreenIcon } from '../components/pixel-art/icons';
import { cx } from '../components/ui/cx';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelBadge } from '../components/ui/PixelBadge';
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
import { isTableOver, tableHeadline, tableHint, tableStep } from '../table/tableMachine';
import { usePlayer } from '../state/player';
import { useAuth } from '../useAuth';
import { useLobby } from '../useLobby';
import { useMatch } from '../useMatch';
import { headline, nextStepFor, opponentStatus, VERDICT_TEXT, verdictOf } from './arena';
import { nameForSku } from './store';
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
  let status = headline(match, myMove, opponentMoved, referee);
  let hint = match.phase === 'in_session' && referee.kind === 'waiting' ? 'AMS is assigning a dedicated server to this duel; the moves open once it answers.' : subline(match.phase);
  if (atTable) {
    status = table.loading ? 'Opening the table' : tableHeadline(step, table.view);
    hint = table.loading ? 'Reading the table from the Liar\'s Table referee.' : tableHint(step, table.view);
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
        <p className="status-line">{hint}</p>

        {match.phase === 'idle' && match.notice ? <Notice live={false}>{match.notice}</Notice> : null}
        {store.error ? (
          <Notice tone="error" onDismiss={clearError} action={nextStep(store.errorCode)}>
            {store.error}
          </Notice>
        ) : null}
        {!connected ? <Notice live={false}>Waiting for the Lobby connection; match updates arrive through it.</Notice> : null}
        {opponent.kind === 'left' && match.phase === 'in_session' ? (
          <Notice>{nameOf(opponent.userId)} left the match. Leave it to play again.</Notice>
        ) : null}

        {duel ? (
          <dl className="score arena__info">
            <ScoreRow label="Opponent" value={opponentText(opponent)} />
            <ScoreRow label="Game session" value={shortId(duel.id)} />
          </dl>
        ) : null}

        {atTable ? <TableView opponentName={opponent.kind === 'waiting' ? 'Your opponent' : nameOf(opponent.userId)} /> : null}
        {match.phase === 'in_session' && !atTable ? <MovePicker myMove={myMove} busy={busy || referee.kind === 'waiting' || referee.kind === 'failed'} /> : null}
        {match.phase === 'resolved' ? <VerdictCard me={me} result={match.result} /> : null}

        <ActionSlot connected={connected} tableOver={atTable && isTableOver(table.view)} />
      </PixelCard>

      <PartyCard me={me} party={store.party} busy={busy} inMatch={match.phase !== 'idle'} />
    </div>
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
      return 'Pick once. The referee keeps both moves hidden until the round is decided.';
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
      {myMove ? <p className="status-line">You chose {myMove}. It stays hidden from your opponent until the referee decides.</p> : null}
    </div>
  );
}

// The referee's stamp, both moves drawn, and what the match earned: the reward shows as received only after the
// wallet really grew (state/player.ts), never assumed (R-38). Both skins come from the referee's result (ADR 006),
// so both screens draw the same thing, and nothing about a skin exists before the round is decided.
function VerdictCard({ me, result }: { me: string; result: MatchResult }) {
  const { reward, updating, progress, inventory } = usePlayer();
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
    <div className={cx('verdict-card', `verdict-card--${verdict}`)} data-verdict={verdict}>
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
        {updating ? <PixelBadge tone="info">Updating</PixelBadge> : null} {earned}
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
