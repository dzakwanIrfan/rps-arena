import { describe, expect, it } from 'vitest';
import { AGS_CONFIG } from './ags-config.js';
import { MOVES } from './types.js';

describe('AGS_CONFIG', () => {
  // AGS: a failure means a name changed in code; change it in Admin Portal too (templates cannot be renamed).
  it('matches the names configured in Admin Portal', () => {
    expect(AGS_CONFIG).toEqual({
      sessionTemplates: { party: 'rps-party', duel: 'rps-duel' },
      matchmaking: { pool: 'rps-quick', ruleset: 'rps-1v1' },
      stats: { wins: 'rps-wins', matches: 'rps-matches' },
      leaderboards: { winsAllTime: 'rps-wins-alltime' },
      achievements: { firstWin: 'first-win', tenWins: 'ten-wins' },
      currencies: { coin: 'RPSC' },
      itemSkus: { skinRockGold: 'skin-rock-gold' },
      records: { history: 'rps-history', settings: 'rps-settings', integrity: 'rps-integrity' },
      lobbyTopics: { matchResolved: 'rps_match_resolved' },
    });
  });
});

describe('MOVES', () => {
  it('lists exactly rock, paper, scissors', () => {
    expect(MOVES).toEqual(['rock', 'paper', 'scissors']);
  });
});
