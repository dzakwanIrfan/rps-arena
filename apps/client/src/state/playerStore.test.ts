import { defaultLook } from '@rps-arena/shared/profile';
import { describe, expect, it, vi } from 'vitest';
import { createPlayerStore, REFRESH_DELAYS_MS, type PlayerDeps, type ProgressData } from './playerStore';

const progressWith = (matches: number): ProgressData => ({ stats: { wins: 0, matches }, top: [], rank: null, achievements: [], definitions: [] });

function deps(overrides: Partial<PlayerDeps> = {}): PlayerDeps {
  return {
    profile: async (userId: string) => ({
      created: false,
      language: 'en',
      timeZone: null,
      publicId: 'TESTCODE',
      look: defaultLook(userId),
      lookChosen: false,
      settings: null,
      customAttributes: {},
    }),
    wallet: async () => 90,
    inventory: async () => ({ offers: [], owned: [], loadout: {} }),
    progress: async () => progressWith(3),
    buy: async () => undefined,
    equip: async () => undefined,
    describe: (_err, action) => `${action} failed.`,
    wait: async () => undefined,
    ...overrides,
  };
}

describe('player store: switching accounts', () => {
  it('loads every section for the signed-in player', async () => {
    const store = createPlayerStore(deps());
    await store.setUser('a');
    const s = store.get();
    expect([s.profile.kind, s.wallet.kind, s.inventory.kind, s.progress.kind]).toEqual(['ready', 'ready', 'ready', 'ready']);
  });

  it('never shows the previous player’s data to the next one (UX-25)', async () => {
    const pending: Array<(n: number) => void> = [];
    const slowWallet = vi.fn(() => new Promise<number>((resolve) => pending.push(resolve)));
    const store = createPlayerStore(deps({ wallet: slowWallet }));
    const first = store.setUser('a');
    void store.setUser('b');
    expect(store.get().wallet.kind).toBe('loading');
    pending[0]!(999); // A's late answer arrives after B signed in
    await first;
    expect(store.get().userId).toBe('b');
    expect(store.get().wallet).toEqual({ kind: 'loading' });
  });

  it('keeps one failed section from hiding the others', async () => {
    const store = createPlayerStore(deps({ wallet: async () => Promise.reject(new Error('down')) }));
    await store.setUser('a');
    expect(store.get().wallet).toEqual({ kind: 'error', message: 'Loading your coins failed.' });
    expect(store.get().progress.kind).toBe('ready');
  });
});

describe('player store: loadout', () => {
  it('equips one move and leaves the other moves as they were', async () => {
    const saved: unknown[] = [];
    const store = createPlayerStore(
      deps({
        inventory: async () => ({ offers: [], owned: [], loadout: { rock: 'skin-rock-gold' } }),
        equip: async (_userId, loadout) => void saved.push(loadout),
      }),
    );
    await store.setUser('a');
    await store.equip('scissors', 'skin-scissors-crab');
    await store.equip('rock', null);
    expect(saved).toEqual([{ rock: 'skin-rock-gold', scissors: 'skin-scissors-crab' }, { scissors: 'skin-scissors-crab' }]);
    expect(store.get().inventory).toMatchObject({ kind: 'ready', value: { loadout: { scissors: 'skin-scissors-crab' } } });
  });
});

describe('player store: after a match', () => {
  it('re-reads until the finished match shows up, then confirms the reward', async () => {
    let matches = 3;
    let coins = 90;
    const wait = vi.fn(async () => {
      matches = 4; // AGS catches up after the first wait
      coins = 100;
    });
    const store = createPlayerStore(deps({ wallet: async () => coins, progress: async () => progressWith(matches), wait }));
    await store.setUser('a');
    const done = store.matchResolved('s1#1', 'a');
    expect(store.get()).toMatchObject({ updating: true, reward: { matchKey: 's1#1', status: 'pending' } });
    await done;
    expect(wait).toHaveBeenCalledTimes(1);
    expect(store.get()).toMatchObject({ updating: false, reward: { status: 'received' } });
  });

  it('gives up after the last retry and says the reward is unconfirmed, never assumed', async () => {
    const wait = vi.fn(async () => undefined);
    const store = createPlayerStore(deps({ wait }));
    await store.setUser('a');
    await store.matchResolved('s1#1', 'a');
    expect(wait).toHaveBeenCalledTimes(REFRESH_DELAYS_MS.length);
    expect(store.get().reward).toEqual({ matchKey: 's1#1', status: 'unconfirmed' });
  });

  it('records no reward for a loss or a draw', async () => {
    const store = createPlayerStore(deps());
    await store.setUser('a');
    await store.matchResolved('s1#1', 'b');
    expect(store.get().reward).toBeNull();
  });
});
