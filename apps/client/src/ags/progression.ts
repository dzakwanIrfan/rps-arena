import { AchievementsApi, UserAchievementsApi } from '@accelbyte/sdk-achievement';
import { PublicPlayerRecordApi } from '@accelbyte/sdk-cloudsave';
import { LeaderboardDataV3Api } from '@accelbyte/sdk-leaderboard';
import { UserStatisticApi } from '@accelbyte/sdk-social';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { skinMove, type Loadout } from '@rps-arena/shared/skins';
import { MOVES } from '@rps-arena/shared/types';
import { httpStatusOf } from './errors';
import { sdk } from './sdk';

export interface StatValues {
  wins: number;
  matches: number;
}

export interface RankRow {
  userId: string;
  point: number;
}

export interface AchievementView {
  code: string;
  unlocked: boolean;
  progress: number;
}

export interface PlayerSettings {
  // One skin per move (ADR 006). A missing move shows the default drawing.
  loadout: Loadout;
}

// Reads both shapes of rps-settings: { loadout } and the older { equippedSkin } (a rock skin). An entry whose skin does
// not belong to its move is dropped, because the referee would refuse it anyway.
export function settingsFrom(value: unknown): PlayerSettings {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const loadout: Loadout = {};
  const saved = record.loadout && typeof record.loadout === 'object' ? (record.loadout as Record<string, unknown>) : {};
  for (const move of MOVES) {
    const sku = saved[move];
    if (typeof sku === 'string' && skinMove(sku) === move) loadout[move] = sku;
  }
  const legacy = record.equippedSkin;
  if (typeof legacy === 'string' && !loadout.rock && skinMove(legacy) === 'rock') loadout.rock = legacy;
  return { loadout };
}

// AGS: read-only for players. The stats are "Set By Server", so only the backend can change them.
export async function myStats(): Promise<StatValues> {
  const { data } = await UserStatisticApi(sdk).getUsersMeStatitemsValueBulk({ statCodes: [AGS_CONFIG.stats.wins, AGS_CONFIG.stats.matches] });
  const value = (code: string) => data.find((item) => item.statCode === code)?.value ?? 0;
  return { wins: value(AGS_CONFIG.stats.wins), matches: value(AGS_CONFIG.stats.matches) };
}

// AGS: the leaderboard is derived from rps-wins; nobody writes to it.
export async function topWinners(limit = 10): Promise<RankRow[]> {
  const { data } = await LeaderboardDataV3Api(sdk).getAlltime_ByLeaderboardCode_v3(AGS_CONFIG.leaderboards.winsAllTime, { limit });
  return data.data.map((row) => ({ userId: row.userId, point: row.point }));
}

// A player who has never won is not on the leaderboard yet: 404 means "no rank", not a failure.
export async function myRank(userId: string): Promise<{ rank: number; point: number } | null> {
  try {
    const { data } = await LeaderboardDataV3Api(sdk).getUser_ByLeaderboardCode_ByUserId_v3(AGS_CONFIG.leaderboards.winsAllTime, userId);
    return data.allTime ? { rank: data.allTime.rank, point: data.allTime.point } : null;
  } catch (err) {
    if (httpStatusOf(err) === 404) return null;
    throw err;
  }
}

// AGS: achievements unlock themselves when rps-wins reaches the goal. Verified live: status 2 = unlocked (first-win after
// one win), status 1 = in progress (ten-wins with latestValue 1).
export async function myAchievements(userId: string): Promise<AchievementView[]> {
  const { data } = await UserAchievementsApi(sdk).getAchievements_ByUserId(userId, { limit: 20 });
  return data.data.map((a) => ({ code: a.achievementCode, unlocked: a.status === 2 || Boolean(a.achievedAt), progress: a.latestValue }));
}

export interface AchievementDefinition {
  code: string;
  name: string;
  // The rps-wins value that unlocks it; null for a non-incremental achievement.
  goal: number | null;
}

// AGS: the public (player) list of achievement definitions, with the name in the requested language and the goal.
// VERIFY: that the player role holds NAMESPACE:{namespace}:ACHIEVEMENT [READ] in this namespace (checked live).
export async function achievementDefinitions(): Promise<AchievementDefinition[]> {
  const { data } = await AchievementsApi(sdk).getAchievements({ language: 'en', limit: 20 });
  return data.data.map((a) => ({ code: a.achievementCode, name: a.name || a.achievementCode, goal: a.goalValue ?? null }));
}

// AGS: rps-settings is a player record with the default set_by CLIENT, so the player may change it.
export async function loadSettings(userId: string): Promise<PlayerSettings> {
  try {
    const { data } = await PublicPlayerRecordApi(sdk).getRecord_ByUserId_ByKey(userId, AGS_CONFIG.records.settings);
    return settingsFrom(data.value);
  } catch (err) {
    if (httpStatusOf(err) === 404) return { loadout: {} };
    throw err;
  }
}

export async function saveSettings(userId: string, settings: PlayerSettings): Promise<void> {
  await PublicPlayerRecordApi(sdk).updateRecord_ByUserId_ByKey(userId, AGS_CONFIG.records.settings, { ...settings });
}
