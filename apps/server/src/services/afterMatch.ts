import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { TELEMETRY_EVENTS, TELEMETRY_SCHEMA_VERSION, type MatchResolvedPayload, type RematchPayload } from '@rps-arena/shared/telemetry-events';
import type { MatchResult } from '@rps-arena/shared/types';
import type { AgsClient } from '../ags/agsClient.js';
import type { createEconomy } from './economy.js';
import type { RematchEffect } from './match.js';
import type { createProgression } from './progression.js';

type Economy = ReturnType<typeof createEconomy>;
type Progression = ReturnType<typeof createProgression>;

export interface AfterMatchDeps {
  ags: Pick<AgsClient, 'notifyUser' | 'sendTelemetry'>;
  progression: Pick<Progression, 'apply'>;
  economy: Pick<Economy, 'rewardWinner'>;
  warn: (err: unknown, msg: string) => void;
}

// Side effects after the referee decides, shared by the local backend and the AMS dedicated server (ADR 007).
// Each one is best-effort: a failed notification never undoes a result. Resolves when all have settled, so a
// dedicated server can wait for them before it exits.
export function createAfterMatch({ ags, progression, economy, warn }: AfterMatchDeps) {
  return (result: MatchResult, durationMs: number): Promise<void> => {
    const telemetry: MatchResolvedPayload = {
      schema_version: TELEMETRY_SCHEMA_VERSION,
      sessionId: result.sessionId,
      round: result.round,
      result: result.winnerUserId ? 'decisive' : 'draw',
      durationMs,
    };
    const effects = [
      // AGS: tells both players over Lobby; clients then fetch the result from the referee (polling is the fallback).
      ...Object.keys(result.moves).map((userId) => ags.notifyUser(userId, AGS_CONFIG.lobbyTopics.matchResolved, JSON.stringify({ sessionId: result.sessionId, round: result.round }))),
      ags.sendTelemetry([{ name: TELEMETRY_EVENTS.matchResolved, payload: { ...telemetry } }]),
      // AGS: stats are the event source; the leaderboard and achievements react to them without our code.
      // The win reward follows the same once-per-match guarantee as the stats.
      progression.apply(result).then((counted) => economy.rewardWinner(result, counted)),
    ];
    return Promise.allSettled(effects).then((outcomes) => {
      for (const outcome of outcomes) if (outcome.status === 'rejected') warn(outcome.reason, 'post-match side effect failed');
    });
  };
}

// ADR 012: what a rematch change does outside the referee, shared by the local backend and the AMS server. Best effort
// like afterMatch: a lost notification is covered by the clients' 3 s poll.
export function createRematchEffects({ ags, warn }: Pick<AfterMatchDeps, 'ags' | 'warn'>) {
  return (effect: RematchEffect): void => {
    const message = JSON.stringify({ sessionId: effect.sessionId, round: effect.round });
    const effects: Promise<void>[] = effect.notify.map((userId) => ags.notifyUser(userId, AGS_CONFIG.lobbyTopics.rematchUpdate, message));
    if (effect.outcome) {
      const payload: RematchPayload = {
        schema_version: TELEMETRY_SCHEMA_VERSION,
        sessionId: effect.sessionId,
        round: effect.offerRound,
        outcome: effect.outcome,
        waitedMs: effect.waitedMs,
      };
      effects.push(ags.sendTelemetry([{ name: TELEMETRY_EVENTS.rematch, payload: { ...payload } }]));
    }
    void Promise.allSettled(effects).then((outcomes) => {
      for (const outcome of outcomes) if (outcome.status === 'rejected') warn(outcome.reason, 'rematch side effect failed');
    });
  };
}
