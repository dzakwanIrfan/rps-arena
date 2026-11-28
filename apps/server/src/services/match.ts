import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { REMATCH_OFFER_SECONDS, resolveMatch } from '@rps-arena/shared/rules';
import { canMove, presenceOf, type Presence } from '@rps-arena/shared/session-status';
import { skinMove } from '@rps-arena/shared/skins';
import type { MatchResult, MatchStatusResponse, Move, RematchRequest } from '@rps-arena/shared/types';
import type { AgsClient, SessionMembers } from '../ags/agsClient.js';
import { HttpError } from '../errors.js';
import { NO_REMATCH, nextRematch, rematchView, type RematchEvent, type RematchOutcome, type RematchState } from './rematch.js';

// Both duel templates are the same game; rps-duel-ams only differs in who referees it (an AMS server, ADR 007).
const DUEL_TEMPLATES = new Set<string>([AGS_CONFIG.sessionTemplates.duel, AGS_CONFIG.sessionTemplates.duelAms]);

interface RoundEntry {
  // SECURITY: moves live only in this process's memory until the match resolves, never in session attributes,
  // which every member of the session can read.
  moves: Map<string, Move>;
  // Skins that passed both checks (right move, owned), revealed only inside the result.
  skins: Map<string, string>;
  firstMoveAt: number;
  result: MatchResult | null;
}

// ADR 012: one entry per game session, holding every round played in it. Rounds after the first come from a rematch.
interface SessionMatch {
  round: number;
  rounds: Map<number, RoundEntry>;
  rematch: RematchState;
  // Cancels the pending expiry timer of the open offer, if any.
  cancelExpiry: (() => void) | null;
  // For the memory sweep: the last time anyone asked about this session.
  lastSeenAt: number;
}

// What a rematch change means outside the referee: Lobby notifications and telemetry (services/afterMatch.ts).
export interface RematchEffect {
  sessionId: string;
  // The round the referee is on after the change (the new round when one started).
  round: number;
  // Players to tell over Lobby that something changed.
  notify: string[];
  // An offer ended or became a round: the round it followed and how long it waited, for telemetry.
  outcome: RematchOutcome | null;
  offerRound: number;
  waitedMs: number;
}

export interface MatchService {
  submitMove(sessionId: string, userId: string, move: Move, round: number, equippedSkin?: string): Promise<MatchStatusResponse>;
  status(sessionId: string, userId: string): Promise<MatchStatusResponse>;
  rematch(sessionId: string, userId: string, request: RematchRequest): Promise<MatchStatusResponse>;
  // Forgets sessions nobody asked about for idleMs (finished matches used to stay in memory forever).
  sweep(idleMs: number): void;
}

export interface MatchServiceOptions {
  ags: Pick<AgsClient, 'getGameSession'>;
  // Runs exactly once per round (notifications, telemetry, progression, rewards); it must not throw.
  onResolved: (result: MatchResult, durationMs: number) => void;
  // Phase 6: rejects a skin the player does not own.
  verifyEquippedSkin?: (userId: string, sku: string) => Promise<void>;
  // Phase 5: every refused move (outsider, repeat, late) is reported for the rps-integrity record; must not throw.
  onRejected?: (userId: string, code: string) => void;
  // ADR 007: a dedicated server referees only the game session that claimed it. The local backend accepts all.
  // Async, so a server that has not noticed its claim yet can ask Session before it answers.
  acceptSession?: (sessionId: string) => boolean | Promise<boolean>;
  // ADR 012: rematch changes to report; it must not throw.
  onRematchEvent?: (effect: RematchEffect) => void;
  // Whether new rematch offers are taken now. The AMS dedicated server answers false once it drains or is leaving,
  // because then no further round can be played on it (ds/lifecycle.ts, docs/rematch-clash-audio/02 §10).
  allowRematch?: boolean | (() => boolean);
  // Schedules the expiry of an offer; returns a cancel function. Injected so tests control time.
  setTimer?: (run: () => void, ms: number) => () => void;
  now?: () => number;
}

const defaultTimer = (run: () => void, ms: number): (() => void) => {
  const id = setTimeout(run, ms);
  id.unref?.();
  return () => clearTimeout(id);
};

export function createMatchService({
  ags,
  onResolved,
  verifyEquippedSkin,
  onRejected,
  acceptSession = () => true,
  onRematchEvent,
  allowRematch = true,
  setTimer = defaultTimer,
  now = Date.now,
}: MatchServiceOptions): MatchService {
  const matches = new Map<string, SessionMatch>();
  const offerMs = REMATCH_OFFER_SECONDS * 1000;

  function entryFor(sessionId: string): SessionMatch {
    let match = matches.get(sessionId);
    if (!match) {
      match = { round: 1, rounds: new Map(), rematch: NO_REMATCH, cancelExpiry: null, lastSeenAt: now() };
      matches.set(sessionId, match);
    }
    match.lastSeenAt = now();
    return match;
  }

  const playersOf = (match: SessionMatch): string[] => [...(match.rounds.get(match.round)?.moves.keys() ?? [])];

  // Applies one rematch step to the session: state, a new round, the expiry timer, and the effects outside.
  // `players`: who can be told about the change; the round's movers, plus the session's members when the caller knows them.
  function apply(sessionId: string, match: SessionMatch, event: RematchEvent, opponent: Presence, caller: string | null, members: string[] = []) {
    const round = match.round;
    const result = nextRematch(match.rematch, event, {
      now: now(),
      round,
      roundResolved: Boolean(match.rounds.get(round)?.result),
      opponent,
      offerMs,
    });
    const players = [...new Set([...playersOf(match), ...members])];
    const opened = !match.rematch.offer && result.state.offer;
    if (match.rematch.offer && !result.state.offer) {
      match.cancelExpiry?.();
      match.cancelExpiry = null;
    }
    match.rematch = result.state;
    if (result.startRound) {
      match.round = round + 1;
      match.rounds.set(match.round, { moves: new Map(), skins: new Map(), firstMoveAt: now(), result: null });
    }
    if (opened && result.state.offer) {
      match.cancelExpiry = setTimer(() => {
        match.cancelExpiry = null;
        apply(sessionId, match, { type: 'expire' }, 'active', null);
      }, result.state.offer.expiresAt - now());
    }
    const notify = result.notify === 'both' ? players : result.notify === 'other' ? players.filter((id) => id !== caller) : [];
    if (notify.length || result.outcome) {
      onRematchEvent?.({ sessionId, round: match.round, notify, outcome: result.outcome, offerRound: round, waitedMs: result.waitedMs });
    }
    return result;
  }

  // An offer whose time is up ends now, even if its timer has not fired yet (a busy process, a paused test clock).
  function expireIfDue(sessionId: string, match: SessionMatch | undefined): void {
    if (match?.rematch.offer && now() >= match.rematch.offer.expiresAt) apply(sessionId, match, { type: 'expire' }, 'active', null);
  }

  function refuse(userId: string, statusCode: number, code: string, message: string): never {
    onRejected?.(userId, code);
    throw new HttpError(statusCode, code, message);
  }

  // SECURITY: the token says who the caller is; this check, made against AGS with the server token, says whether
  // that player may act in this session at all.
  async function assertMember(sessionId: string, userId: string): Promise<SessionMembers> {
    // SECURITY: checked before any AGS call, so a server cannot be pointed at another session's match.
    if (!(await acceptSession(sessionId))) refuse(userId, 403, 'wrong_server', 'This server referees a different game session.');
    const session = await ags.getGameSession(sessionId);
    if (!DUEL_TEMPLATES.has(session.template)) refuse(userId, 403, 'not_a_duel', 'This game session is not an RPS duel.');
    // AGS: members stay listed after they leave. A disconnected player still holds the seat (shared/session-status.ts).
    if (!session.members.some((m) => m.userId === userId && canMove(presenceOf(m.status)))) {
      refuse(userId, 403, 'not_a_member', 'You are not a member of this game session.');
    }
    return session;
  }

  function view(sessionId: string, userId: string, match: SessionMatch | undefined): MatchStatusResponse {
    const round = match?.round ?? 1;
    const entry = match?.rounds.get(round);
    const movers = [...(entry?.moves.keys() ?? [])];
    return {
      sessionId,
      round,
      status: entry?.result ? 'resolved' : 'waiting',
      youMoved: movers.includes(userId),
      opponentMoved: movers.some((id) => id !== userId),
      result: entry?.result ?? null,
      rematch: rematchView(match?.rematch ?? NO_REMATCH, userId, round, now()),
    };
  }

  function resolve(sessionId: string, round: number, entry: RoundEntry): void {
    const [first, second] = [...entry.moves.entries()];
    if (!first || !second || entry.result) return;
    const outcome = resolveMatch(first[1], second[1]);
    entry.result = {
      sessionId,
      round,
      moves: Object.fromEntries(entry.moves),
      skins: Object.fromEntries(entry.skins),
      winnerUserId: outcome === 'draw' ? null : outcome === 'a' ? first[0] : second[0],
      resolvedAt: new Date(now()).toISOString(),
    };
    onResolved(entry.result, now() - entry.firstMoveAt);
  }

  return {
    async submitMove(sessionId, userId, move, round, equippedSkin) {
      await assertMember(sessionId, userId);
      // SECURITY: a skin repaints one move only; naming a rock skin with paper is a forged request, not a display choice.
      if (equippedSkin && skinMove(equippedSkin) !== move) {
        refuse(userId, 400, 'skin_wrong_move', `That skin is for ${skinMove(equippedSkin) ?? 'no move'}, not ${move}.`);
      }
      if (equippedSkin && verifyEquippedSkin) {
        // SECURITY: a refused skin is a cheat attempt too, so it goes through the same onRejected record as refuse().
        await verifyEquippedSkin(userId, equippedSkin).catch((err: unknown) => {
          if (err instanceof HttpError) onRejected?.(userId, err.code);
          throw err;
        });
      }
      // No await from here on: two requests cannot interleave between these checks and the write.
      const match = entryFor(sessionId);
      // A move from a screen that is behind (or ahead) never lands in the round being played.
      if (round !== match.round) refuse(userId, 409, 'stale_round', 'That move was for another round.');
      let entry = match.rounds.get(match.round);
      if (!entry) {
        entry = { moves: new Map(), skins: new Map(), firstMoveAt: now(), result: null };
        match.rounds.set(match.round, entry);
      }
      if (entry.result) refuse(userId, 409, 'match_resolved', 'This match is already resolved.');
      if (entry.moves.has(userId)) refuse(userId, 409, 'move_already_submitted', 'You already chose a move for this match.');
      entry.moves.set(userId, move);
      if (equippedSkin) entry.skins.set(userId, equippedSkin);
      if (entry.moves.size === 2) resolve(sessionId, match.round, entry);
      return view(sessionId, userId, match);
    },

    async status(sessionId, userId) {
      await assertMember(sessionId, userId);
      const match = matches.get(sessionId);
      if (match) match.lastSeenAt = now();
      expireIfDue(sessionId, match);
      return view(sessionId, userId, match);
    },

    async rematch(sessionId, userId, { round, intent }) {
      const session = await assertMember(sessionId, userId);
      // No await from here on: two players asking at the same moment are applied one after the other, so exactly one
      // of the two requests starts the next round.
      const match = entryFor(sessionId);
      const rematchOpen = typeof allowRematch === 'function' ? allowRematch() : allowRematch;
      if (intent === 'request' && !rematchOpen) throw new HttpError(409, 'rematch_closed', 'The rematch is closed for this round.');
      expireIfDue(sessionId, match);
      // The opponent is the other player of this round, or (before anyone moved) the other member of the session; AGS
      // says whether they are still here.
      const opponentId = playersOf(match).find((id) => id !== userId) ?? session.members.find((m) => m.userId !== userId)?.userId;
      const member = session.members.find((m) => m.userId === opponentId);
      const opponent: Presence = member ? presenceOf(member.status) : 'gone';
      const members = session.members.map((m) => m.userId);
      const result = apply(sessionId, match, { type: intent, by: userId, round }, opponent, userId, members);
      if (result.error) throw new HttpError(result.error.status, result.error.code, result.error.message);
      return view(sessionId, userId, match);
    },

    sweep(idleMs) {
      const cutoff = now() - idleMs;
      for (const [sessionId, match] of matches) {
        if (match.lastSeenAt >= cutoff) continue;
        match.cancelExpiry?.();
        matches.delete(sessionId);
      }
    },
  };
}
