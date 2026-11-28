import { describe, expect, it } from 'vitest';
import { AGS_CONFIG } from './ags-config.js';
import { MOVES } from './types.js';

describe('AGS_CONFIG', () => {
  // AGS: a failure means a name changed in code; change it in Admin Portal too (templates cannot be renamed).
  it('matches the names configured in Admin Portal', () => {
    expect(AGS_CONFIG).toEqual({
      sessionTemplates: { party: 'rps-party', duel: 'rps-duel', duelAms: 'rps-duel-ams', table: 'rps-table' },
      matchmaking: { pool: 'rps-quick', poolAms: 'rps-quick-ams', poolTable: 'rps-table', ruleset: 'rps-1v1' },
      ams: { fleet: 'rps-arena-ds', claimKey: 'rps-arena-v1', imagePrefix: 'rps-arena-ds', region: 'us-east-1' },
      stats: { wins: 'rps-wins', matches: 'rps-matches' },
      leaderboards: { winsAllTime: 'rps-wins-alltime' },
      achievements: { firstWin: 'first-win', tenWins: 'ten-wins' },
      currencies: { coin: 'RPSC' },
      itemSkus: { skinRockGold: 'skin-rock-gold' },
      skins: {
        'skin-rock-gold': 'rock',
        'skin-rock-moss': 'rock',
        'skin-rock-geode': 'rock',
        'skin-paper-map': 'paper',
        'skin-paper-leaf': 'paper',
        'skin-paper-plane': 'paper',
        'skin-scissors-garden': 'scissors',
        'skin-scissors-gold': 'scissors',
        'skin-scissors-crab': 'scissors',
      },
      records: { history: 'rps-history', settings: 'rps-settings', integrity: 'rps-integrity' },
      identity: { devicePlatform: 'device', discordPlatform: 'discord', upgradeCodeContext: 'upgradeHeadlessAccount', emailChangeCodeContext: 'UpdateEmailAddress' },
      lobbyTopics: { matchResolved: 'rps_match_resolved', rematchUpdate: 'rps_rematch_update', tableUpdate: 'rps_table_update', tableSettled: 'rps_table_settled' },
      extend: { houseRules: 'rps-house-rules', liarsTable: 'rps-liars-table', treasurer: 'rps-table-treasurer', tableEventsTopic: 'rps-table-events' },
    });
  });
});

describe('MOVES', () => {
  it('lists exactly rock, paper, scissors', () => {
    expect(MOVES).toEqual(['rock', 'paper', 'scissors']);
  });
});
