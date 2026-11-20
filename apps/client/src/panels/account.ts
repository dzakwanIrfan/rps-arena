import type { AccountIdentity, LinkedPlatform, UpgradeField } from '../ags/account';
import { agsErrorCode, describeError } from '../ags/errors';
import type { Load } from '../state/load';

// Display text for the Account and Log screens (ADR 008). The labels are read by scripts/e2e-account.mjs.
const PLATFORM_NAMES: Record<string, string> = { device: 'Device ID (guest)', discord: 'Discord' };

export const platformName = (platformId: string): string => PLATFORM_NAMES[platformId] ?? platformId;

const linkedDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

// The second line of a sign-in row: who the account is on that platform and since when. Device rows say which browser
// the link belongs to instead of an ID, because the device ID is the guest's credential (ADR 008).
export function signInDetails(platform: LinkedPlatform): string[] {
  const details: string[] = [];
  if (platform.displayName) details.push(platform.displayName);
  if (platform.platformId === 'device') details.push(platform.onThisBrowser ? 'This browser' : 'Another browser');
  else if (platform.platformUserId) details.push(`ID ${platform.platformUserId}`);
  const linked = new Date(platform.linkedAt);
  if (!Number.isNaN(linked.getTime())) details.push(`Linked ${linkedDate.format(linked)}`);
  return details;
}

export function accountTypeText(identity: Load<AccountIdentity>): string {
  if (identity.kind === 'loading') return 'loading…';
  if (identity.kind === 'error') return 'not loaded';
  return identity.value.kind === 'headless' ? 'Headless (guest)' : 'Full';
}

export function linkedText(identity: Load<AccountIdentity>): string {
  if (identity.kind === 'loading') return 'loading…';
  if (identity.kind === 'error') return 'not loaded';
  return identity.value.linked.map((p) => platformName(p.platformId)).join(', ') || 'none';
}

// --- Upgrade errors -------------------------------------------------------------------------------------------------

export interface UpgradeProblem {
  // The form field the answer is about; none means the whole form.
  field?: UpgradeField;
  text: string;
}

// AGS: every error code the two upgrade endpoints list in the IAM spec (7.40.1): `users/me/code/request` and v4
// `users/me/headless/code/verify`. Anything else falls back to IAM's own message.
const UPGRADE_ERRORS: Record<number, UpgradeProblem> = {
  // Sending the code.
  10133: { field: 'email', text: 'That email already belongs to an AccelByte account. Use another email.' },
  10171: { field: 'email', text: 'IAM could not find that email address. Check it and send a code again.' },
  10140: { field: 'email', text: 'That email is already verified on an account. Use another email.' },
  // Using the code.
  10152: { field: 'code', text: 'No code is waiting for this email. Send a new code.' },
  10136: { field: 'code', text: 'That code was already used or is no longer valid. Send a new code.' },
  10138: { field: 'code', text: 'That code is not right. Check the latest email.' },
  10137: { field: 'code', text: 'That code expired. Send a new code.' },
  10148: { field: 'code', text: 'That code was sent for something else. Send a new code from this form.' },
  10149: { field: 'code', text: 'That code was sent for something else. Send a new code from this form.' },
  // The new account.
  10222: { field: 'name', text: 'That name is taken. Choose another one.' },
  10153: { field: 'name', text: 'An account with that name or email already exists. Choose another name, or use another email.' },
  10130: { field: 'dateOfBirth', text: 'This date of birth is under the minimum age for your country.' },
  10155: { text: 'IAM has no country for this account, so it cannot check the minimum age. Try again later.' },
  10154: { text: 'IAM does not recognize the country of this account, so it cannot check the minimum age.' },
  10213: { text: 'New accounts from your country are blocked for this game.' },
  10170: { text: 'This account is already a full account.' },
  10139: { text: 'IAM could not find this guest’s sign-in. Sign out, choose Play as guest, and try again.' },
  // Any IAM call.
  20007: { text: 'Too many attempts. Wait a minute, then try again.' },
  20001: { text: 'Your session expired. Sign in again.' },
  20022: { text: 'Your session expired. Sign in again.' },
};

export function upgradeProblem(err: unknown, action: string): UpgradeProblem {
  const code = agsErrorCode(err);
  return (code !== null ? UPGRADE_ERRORS[code] : undefined) ?? { text: describeError(err, action) };
}
