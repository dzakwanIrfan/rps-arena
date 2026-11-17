import { UserProfileApi } from '@accelbyte/sdk-basic';
import { httpStatusOf } from './errors';
import { sdk } from './sdk';

export interface ProfileSummary {
  created: boolean;
  language: string | null;
}

const inFlight = new Map<string, Promise<ProfileSummary>>();

// AGS: Basic keeps a per-namespace profile next to the IAM account; a brand-new player has none until it is created.
// Single-flight per user: StrictMode (and a fast double click) would otherwise race two creates into a 409.
export function loadOrCreateProfile(userId: string): Promise<ProfileSummary> {
  let pending = inFlight.get(userId);
  if (!pending) {
    pending = getOrCreate().finally(() => inFlight.delete(userId));
    inFlight.set(userId, pending);
  }
  return pending;
}

async function getOrCreate(): Promise<ProfileSummary> {
  const api = UserProfileApi(sdk);
  try {
    const { data } = await api.getUsersMeProfiles();
    return { created: false, language: data.language ?? null };
  } catch (err) {
    if (httpStatusOf(err) !== 404) throw err;
  }
  try {
    const { data } = await api.createUserMeProfile({ language: 'en' });
    return { created: true, language: data.language ?? null };
  } catch (err) {
    // 409: another tab or device created it first, so the profile exists and a re-read is the idempotent answer.
    if (httpStatusOf(err) !== 409) throw err;
    const { data } = await api.getUsersMeProfiles();
    return { created: false, language: data.language ?? null };
  }
}
