import { UsersApi } from '@accelbyte/sdk-iam';
import { sdk } from './sdk';

const displayNames = new Map<string, string>();

export const displayNameOf = (userId: string): string | null => displayNames.get(userId) ?? null;

// AGS: this environment answers 404 for the public bulk/basic and users/{id} endpoints; users/platforms is the public
// lookup that still returns display names (verified with scripts/ags-call.mjs). It accepts at most 100 IDs per call.
export async function resolveDisplayNames(userIds: string[]): Promise<void> {
  const missing = [...new Set(userIds)].filter((id) => !displayNames.has(id));
  for (let i = 0; i < missing.length; i += 100) {
    const { data } = await UsersApi(sdk).createUserPlatform_v3({ userIds: missing.slice(i, i + 100) });
    for (const user of data.data) {
      if (user.userId && user.displayName) displayNames.set(user.userId, user.displayName);
    }
  }
}

// The player's own new name after an edit (ADR 011), so every list shows it without another lookup.
export function rememberDisplayName(userId: string, displayName: string): void {
  displayNames.set(userId, displayName);
}
