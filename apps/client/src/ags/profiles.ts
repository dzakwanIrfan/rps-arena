import { UserProfileApi } from '@accelbyte/sdk-basic';
import { parseLook, type Look } from '@rps-arena/shared/profile';
import { httpStatusOf } from './errors';
import { sdk } from './sdk';

// Other players' public game profiles (ADR 011): their look and friend code. Display names stay in ./users, because
// Basic's public profile has no name. SECURITY: every look goes through parseLook, which only accepts known values.

const looks = new Map<string, Look>();
const listeners = new Set<() => void>();

export const lookOf = (userId: string): Look => looks.get(userId) ?? parseLook(undefined, userId);

export function subscribeLooks(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let version = 0;
export const looksVersion = (): number => version;

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

// The player's own look after a save, without waiting for another read.
export function rememberLook(userId: string, look: Look): void {
  looks.set(userId, look);
  changed();
}

// AGS: bulk public profiles by user ID. Players who never opened the game have no Basic profile and are left out of
// the answer; they keep their default look. `force` re-reads players already cached (a friends list refresh).
export async function resolveLooks(userIds: string[], { force = false } = {}): Promise<void> {
  const wanted = [...new Set(userIds)].filter((id) => force || !looks.has(id));
  if (!wanted.length) return;
  let any = false;
  // VERIFY: no documented page size; 20 IDs per call keeps the query string short.
  for (let i = 0; i < wanted.length; i += 20) {
    const { data } = await UserProfileApi(sdk).getProfilesPublic({ userIds: wanted.slice(i, i + 20).join(',') });
    for (const profile of data) {
      if (!profile.userId) continue;
      looks.set(profile.userId, parseLook(profile.customAttributes, profile.userId));
      any = true;
    }
  }
  if (any) changed();
}

// A friend code (Basic publicId) to the user ID behind it; null when no player in this game has that code.
export async function findByFriendCode(code: string): Promise<string | null> {
  try {
    const { data } = await UserProfileApi(sdk).getProfilesPublicByPublicId({ publicId: code });
    return data.userId ?? null;
  } catch (err) {
    // AGS: 404 errorCode 11469 "User profile with publicId [...] not found" (checked live 2026-11-28).
    if (httpStatusOf(err) === 404) return null;
    throw err;
  }
}
