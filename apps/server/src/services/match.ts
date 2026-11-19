import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { resolveMatch } from '@rps-arena/shared/rules';
import { skinMove } from '@rps-arena/shared/skins';
import type { MatchResult, MatchStatusResponse, Move } from '@rps-arena/shared/types';
import type { AgsClient } from '../ags/agsClient.js';
import { HttpError } from '../errors.js';

// AGS: members stay listed after leaving; only these statuses count as "in the session". JOINED is verified live
// (Auto Join puts both Quick Match players in JOINED). VERIFY: CONNECTED, which a dedicated server would set.
const ACTIVE_STATUSES = new Set(['JOINED', 'CONNECTED']);
// Both duel templates are the same game; rps-duel-ams only differs in who referees it (an AMS server, ADR 007).
const DUEL_TEMPLATES = new Set<string>([AGS_CONFIG.sessionTemplates.duel, AGS_CONFIG.sessionTemplates.duelAms]);

interface MatchEntry {
  // SECURITY: moves live only in this process's memory until the match resolves, never in session attributes,
  // which every member of the session can read.
  moves: Map<string, Move>;
  // Skins that passed both checks (right move, owned), revealed only inside the result.
  skins: Map<string, string>;
  firstMoveAt: number;
  result: MatchResult | null;
}

export interface MatchService {
  submitMove(sessionId: string, userId: string, move: Move, equippedSkin?: string): Promise<MatchStatusResponse>;
  status(sessionId: string, userId: string): Promise<MatchStatusResponse>;
}

export interface MatchServiceOptions {
  ags: Pick<AgsClient, 'getGameSession'>;
  // Runs exactly once per match (notifications, telemetry, progression, rewards); it must not throw.
  onResolved: (result: MatchResult, durationMs: number) => void;
  // Phase 6: rejects a skin the player does not own.
  verifyEquippedSkin?: (userId: string, sku: string) => Promise<void>;
  // Phase 5: every refused move (outsider, repeat, late) is reported for the rps-integrity record; must not throw.
  onRejected?: (userId: string, code: string) => void;
  // ADR 007: a dedicated server referees only the game session that claimed it. The local backend accepts all.
  // Async, so a server that has not noticed its claim yet can ask Session before it answers.
  acceptSession?: (sessionId: string) => boolean | Promise<boolean>;
  now?: () => number;
}

export function createMatchService({ ags, onResolved, verifyEquippedSkin, onRejected, acceptSession = () => true, now = Date.now }: MatchServiceOptions): MatchService {
  const matches = new Map<string, MatchEntry>();

  function refuse(userId: string, statusCode: number, code: string, message: string): never {
    onRejected?.(userId, code);
    throw new HttpError(statusCode, code, message);
  }

  // SECURITY: the token says who the caller is; this check, made against AGS with the server token, says whether
  // that player may act in this session at all.
  async function assertMember(sessionId: string, userId: string): Promise<void> {
    // SECURITY: checked before any AGS call, so a server cannot be pointed at another session's match.
    if (!(await acceptSession(sessionId))) refuse(userId, 403, 'wrong_server', 'This server referees a different game session.');
    const session = await ags.getGameSession(sessionId);
    if (!DUEL_TEMPLATES.has(session.template)) refuse(userId, 403, 'not_a_duel', 'This game session is not an RPS duel.');
    if (!session.members.some((m) => m.userId === userId && ACTIVE_STATUSES.has(m.status))) {
      refuse(userId, 403, 'not_a_member', 'You are not a member of this game session.');
    }
  }

  function view(sessionId: string, userId: string, entry: MatchEntry | undefined): MatchStatusResponse {
    const movers = [...(entry?.moves.keys() ?? [])];
    return {
      sessionId,
      status: entry?.result ? 'resolved' : 'waiting',
      youMoved: movers.includes(userId),
      opponentMoved: movers.some((id) => id !== userId),
      result: entry?.result ?? null,
    };
  }

  function resolve(sessionId: string, entry: MatchEntry): void {
    const [first, second] = [...entry.moves.entries()];
    if (!first || !second || entry.result) return;
    const outcome = resolveMatch(first[1], second[1]);
    entry.result = {
      sessionId,
      moves: Object.fromEntries(entry.moves),
      skins: Object.fromEntries(entry.skins),
      winnerUserId: outcome === 'draw' ? null : outcome === 'a' ? first[0] : second[0],
      resolvedAt: new Date(now()).toISOString(),
    };
    onResolved(entry.result, now() - entry.firstMoveAt);
  }

  return {
    async submitMove(sessionId, userId, move, equippedSkin) {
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
      let entry = matches.get(sessionId);
      if (!entry) {
        entry = { moves: new Map(), skins: new Map(), firstMoveAt: now(), result: null };
        matches.set(sessionId, entry);
      }
      if (entry.result) refuse(userId, 409, 'match_resolved', 'This match is already resolved.');
      if (entry.moves.has(userId)) refuse(userId, 409, 'move_already_submitted', 'You already chose a move for this match.');
      entry.moves.set(userId, move);
      if (equippedSkin) entry.skins.set(userId, equippedSkin);
      if (entry.moves.size === 2) resolve(sessionId, entry);
      return view(sessionId, userId, entry);
    },

    async status(sessionId, userId) {
      await assertMember(sessionId, userId);
      return view(sessionId, userId, matches.get(sessionId));
    },
  };
}
