import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import type { MatchResult, Move } from '@rps-arena/shared/types';
import type { AgsClient, JsonRecord, StatIncrement } from '../ags/agsClient.js';

const HISTORY_LIMIT = 20;

export interface HistoryEntry {
  sessionId: string;
  outcome: 'win' | 'loss' | 'draw';
  move: Move | null;
  opponentId: string | null;
  resolvedAt: string;
}

// Which stats one resolved match changes: every player plays a match, and the winner (if any) also gets a win.
// AGS: Leaderboard rps-wins-alltime and the first-win/ten-wins achievements follow rps-wins on their own;
// nothing here writes a leaderboard or unlocks an achievement.
export function statUpdatesFor(result: MatchResult): StatIncrement[] {
  const players = Object.keys(result.moves);
  return [
    ...players.map((userId) => ({ userId, statCode: AGS_CONFIG.stats.matches, inc: 1 })),
    ...(result.winnerUserId ? [{ userId: result.winnerUserId, statCode: AGS_CONFIG.stats.wins, inc: 1 }] : []),
  ];
}

export function historyEntryFor(result: MatchResult, userId: string): HistoryEntry {
  const opponentId = Object.keys(result.moves).find((id) => id !== userId) ?? null;
  return {
    sessionId: result.sessionId,
    outcome: result.winnerUserId === null ? 'draw' : result.winnerUserId === userId ? 'win' : 'loss',
    move: result.moves[userId] ?? null,
    opponentId,
    resolvedAt: result.resolvedAt,
  };
}

function entriesOf(history: JsonRecord | null): JsonRecord[] {
  const matches = history?.matches;
  return Array.isArray(matches) ? matches.filter((m): m is JsonRecord => typeof m === 'object' && m !== null && !Array.isArray(m)) : [];
}

export type ProgressionAgs = Pick<AgsClient, 'incrementStats' | 'getPlayerRecord' | 'putServerPlayerRecord' | 'getAdminRecord' | 'putAdminRecord'>;

export function createProgression(ags: ProgressionAgs) {
  const applied = new Set<string>();
  const historyKey = AGS_CONFIG.records.history;

  return {
    // Idempotent per sessionId: an in-memory guard for this process, then each player's rps-history (durable, in AGS)
    // is checked so a match already counted for that player is never counted again. Returns the players counted now.
    async apply(result: MatchResult): Promise<string[]> {
      if (applied.has(result.sessionId)) return [];
      applied.add(result.sessionId);
      try {
        const players = Object.keys(result.moves);
        const histories = await Promise.all(players.map((id) => ags.getPlayerRecord(id, historyKey)));
        const pending = players.filter((_, i) => !entriesOf(histories[i] ?? null).some((m) => m.sessionId === result.sessionId));
        if (!pending.length) return [];
        await ags.incrementStats(statUpdatesFor(result).filter((u) => pending.includes(u.userId)));
        await Promise.all(
          pending.map((id) => {
            const previous = entriesOf(histories[players.indexOf(id)] ?? null);
            return ags.putServerPlayerRecord(id, historyKey, { matches: [historyEntryFor(result, id), ...previous].slice(0, HISTORY_LIMIT) });
          }),
        );
        return pending;
      } catch (err) {
        applied.delete(result.sessionId);
        throw err;
      }
    },

    // Counts refused moves per player in an admin record: evidence for moderation that the player cannot see or edit.
    async recordRejection(userId: string, code: string): Promise<void> {
      const key = AGS_CONFIG.records.integrity;
      const current = (await ags.getAdminRecord(userId, key)) ?? {};
      const counts = typeof current.rejected === 'object' && current.rejected !== null ? (current.rejected as Record<string, unknown>) : {};
      const previous = typeof counts[code] === 'number' ? counts[code] : 0;
      await ags.putAdminRecord(userId, key, { rejected: { ...counts, [code]: previous + 1 }, lastRejectedAt: new Date().toISOString() });
    },
  };
}
