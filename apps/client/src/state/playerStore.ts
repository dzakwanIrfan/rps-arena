import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import type { AchievementDefinition, AchievementView, RankRow, StatValues } from '../ags/progression';
import type { ProfileSummary } from '../ags/profile';
import type { SkinOffer } from '../ags/commerce';
import type { Loadout } from '@rps-arena/shared/skins';
import type { Move } from '@rps-arena/shared/types';
import { LOADING, valueOf, type Load } from './load';

export interface Inventory {
  // The /skins catalog of the published store, already filtered to SKUs the client can draw.
  offers: SkinOffer[];
  // SKUs of ACTIVE entitlements.
  owned: string[];
  // One equipped skin per move (ADR 006).
  loadout: Loadout;
}

export interface ProgressData {
  stats: StatValues;
  top: RankRow[];
  rank: { rank: number; point: number } | null;
  achievements: AchievementView[];
  definitions: AchievementDefinition[];
}

export type RewardStatus = 'pending' | 'received' | 'unconfirmed';

export interface PlayerState {
  userId: string | null;
  profile: Load<ProfileSummary>;
  wallet: Load<number>;
  inventory: Load<Inventory>;
  progress: Load<ProgressData>;
  // True while the post-match refresh waits for AGS to show the new stats and coins.
  updating: boolean;
  // The win reward of the last round, confirmed only once the wallet really grew (never assumed). matchKey is
  // "<sessionId>#<round>" (ADR 012), so round 2 of a rematch gets its own reward line.
  reward: { matchKey: string; status: RewardStatus } | null;
}

// Everything the store reads or writes, injected so tests run without AGS.
export interface PlayerDeps {
  profile: (userId: string) => Promise<ProfileSummary>;
  wallet: () => Promise<number>;
  inventory: (userId: string) => Promise<Inventory>;
  progress: (userId: string) => Promise<ProgressData>;
  buy: (userId: string, offer: SkinOffer) => Promise<void>;
  equip: (userId: string, loadout: Loadout) => Promise<void>;
  describe: (err: unknown, action: string) => string;
  wait: (ms: number) => Promise<void>;
}

const INITIAL: PlayerState = { userId: null, profile: LOADING, wallet: LOADING, inventory: LOADING, progress: LOADING, updating: false, reward: null };

// AGS updates stats, the leaderboard, and the wallet a moment after the referee resolves a match; these are the
// waits before each re-read (replaces the two fixed 3-second timers, D-10).
export const REFRESH_DELAYS_MS = [1_500, 3_000, 5_000];

export function createPlayerStore(deps: PlayerDeps) {
  let state = INITIAL;
  // Bumped on every user change, so a slow answer for the previous player can never land in the new one's state.
  let generation = 0;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<PlayerState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  async function load<K extends 'profile' | 'wallet' | 'inventory' | 'progress'>(
    key: K,
    read: () => Promise<PlayerState[K] extends Load<infer T> ? T : never>,
    action: string,
    gen: number,
  ): Promise<void> {
    try {
      const value = await read();
      if (gen === generation) set({ [key]: { kind: 'ready', value } } as Partial<PlayerState>);
    } catch (err) {
      if (gen === generation) set({ [key]: { kind: 'error', message: deps.describe(err, action) } } as Partial<PlayerState>);
    }
  }

  const readAll = (userId: string, gen: number) =>
    Promise.all([
      load('profile', () => deps.profile(userId), 'Loading the Basic profile', gen),
      load('wallet', deps.wallet, 'Loading your coins', gen),
      load('inventory', () => deps.inventory(userId), 'Loading the store', gen),
      load('progress', () => deps.progress(userId), 'Loading your progress', gen),
    ]);

  return {
    get: (): PlayerState => state,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // A different player means a clean slate first: no flash of the previous account's coins or rank (UX-25).
    setUser(userId: string | null): Promise<void> {
      if (userId === state.userId) return Promise.resolve();
      generation += 1;
      state = { ...INITIAL, userId };
      for (const listener of listeners) listener();
      return userId ? readAll(userId, generation).then(() => undefined) : Promise.resolve();
    },

    // Re-reads coins and progress until AGS shows the finished match, a few times at most (UX-24).
    async matchResolved(matchKey: string, winnerUserId: string | null): Promise<void> {
      const userId = state.userId;
      if (!userId) return;
      const gen = generation;
      const matchesBefore = valueOf(state.progress)?.stats.matches ?? null;
      const walletBefore = valueOf(state.wallet);
      const won = winnerUserId === userId;
      set({ updating: true, reward: won ? { matchKey, status: 'pending' } : null });
      for (const delay of REFRESH_DELAYS_MS) {
        await deps.wait(delay);
        if (gen !== generation) return;
        await Promise.all([load('wallet', deps.wallet, 'Loading your coins', gen), load('progress', () => deps.progress(userId), 'Loading your progress', gen)]);
        const statsMoved = matchesBefore === null || (valueOf(state.progress)?.stats.matches ?? 0) > matchesBefore;
        const paid = walletBefore !== null && (valueOf(state.wallet) ?? 0) >= walletBefore + RPS_WIN_REWARD;
        if (statsMoved && (!won || paid)) break;
      }
      if (gen !== generation) return;
      const paid = walletBefore !== null && (valueOf(state.wallet) ?? 0) >= walletBefore + RPS_WIN_REWARD;
      set({ updating: false, reward: won ? { matchKey, status: paid ? 'received' : 'unconfirmed' } : null });
    },

    // A profile the player just saved (ADR 011): shown at once, without another read.
    setProfile(profile: ProfileSummary): void {
      if (state.userId) set({ profile: { kind: 'ready', value: profile } });
    },

    async refreshProgress(): Promise<void> {
      const userId = state.userId;
      if (!userId) return;
      const gen = generation;
      set({ updating: true });
      await Promise.all([load('wallet', deps.wallet, 'Loading your coins', gen), load('progress', () => deps.progress(userId), 'Loading your progress', gen)]);
      if (gen === generation) set({ updating: false });
    },

    // Errors propagate to the caller, which shows them next to the action that failed.
    async buy(offer: SkinOffer): Promise<void> {
      const userId = state.userId;
      if (!userId) return;
      await deps.buy(userId, offer);
      const gen = generation;
      await Promise.all([load('wallet', deps.wallet, 'Loading your coins', gen), load('inventory', () => deps.inventory(userId), 'Loading the store', gen)]);
    },

    // Puts a skin on one move, or clears that move with null; the other two moves keep their skins.
    async equip(move: Move, sku: string | null): Promise<void> {
      const userId = state.userId;
      const inventory = valueOf(state.inventory);
      if (!userId || !inventory) return;
      const loadout: Loadout = { ...inventory.loadout };
      if (sku) loadout[move] = sku;
      else delete loadout[move];
      await deps.equip(userId, loadout);
      set({ inventory: { kind: 'ready', value: { ...inventory, loadout } } });
    },
  };
}

export type PlayerStore = ReturnType<typeof createPlayerStore>;
