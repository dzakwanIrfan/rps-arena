import { ConfigApi, InputValidationsApi, OAuth20ExtensionApi, UsersApi, UsersV4Api } from '@accelbyte/sdk-iam';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { readDeviceId } from './deviceId';
import { authorizeWithDiscord } from './discord';
import { httpStatusOf } from './errors';
import { sdk } from './sdk';

// Account identity and linking (ADR 008). Every call here runs with the player's own token on /users/me endpoints, so
// the backend and rps-backend are not involved; data the game keeps is keyed by the game user ID (`sub`) regardless.
const { devicePlatform, discordPlatform, upgradeCodeContext, emailChangeCodeContext } = AGS_CONFIG.identity;

export type AccountKind = 'headless' | 'full';

export interface LinkedPlatform {
  platformId: string;
  // The name on the platform side (for Discord, the Discord username), when IAM knows it.
  displayName: string | null;
  // The account's ID on the platform (for Discord, the Discord user ID). Always null for `device`: see linkedPlatform.
  platformUserId: string | null;
  // For `device`: the linked device ID is the one this browser stores, so this browser signs in to the account.
  onThisBrowser: boolean;
  linkedAt: string;
}

export type DistinctPlatform = Awaited<ReturnType<ReturnType<typeof UsersApi>['getDistinctPlatforms_ByUserId_v3']>>['data']['platforms'][number];

export function linkedPlatform(p: DistinctPlatform, localDeviceId: string | null): LinkedPlatform {
  const isDevice = p.platformName === devicePlatform;
  return {
    platformId: p.platformName,
    // AGS: the account name sits in `details` (one per namespace); `platformDisplayName` is often empty.
    displayName: p.details?.find((d) => d.displayName)?.displayName ?? p.platformDisplayName ?? null,
    // SECURITY: for `device`, IAM returns the raw device ID here (checked live 2026-11-20), and that ID is the guest's
    // credential. It is only compared, never kept or shown.
    platformUserId: isDevice ? null : (p.platformUserId ?? null),
    onThisBrowser: isDevice && localDeviceId !== null && p.platformUserId === localDeviceId,
    linkedAt: p.linkedAt,
  };
}

export interface AccountIdentity {
  // AGS: one user per game namespace. This is the `sub` claim; stats, wallet, and Cloud Save all hang off it.
  gameUserId: string;
  gameNamespace: string;
  // AGS: the studio (publisher) user above every game user of the same account; null when IAM has none for it.
  publisher: { userId: string; namespace: string } | null;
  kind: AccountKind;
  email: string | null;
  linked: LinkedPlatform[];
  // ADR 011: the account details every game on this account shares (IAM, publisher level).
  displayName: string;
  // AGS: set when the namespace enables unique display names; IAM may have generated it ("rpstester33f4269").
  uniqueDisplayName: string | null;
  // ISO 3166-1 alpha-2.
  country: string | null;
  // YYYY-MM-DD.
  dateOfBirth: string | null;
  emailVerified: boolean;
}

// VERIFY: IAM has no "headless" flag on the user (spec 7.44.2). A headless account is one without AccelByte
// credentials, so no email address and no username; checked live against a Device ID guest before and after upgrade.
export function accountKindOf(user: { emailAddress?: string | null; userName?: string | null }): AccountKind {
  return user.emailAddress || user.userName ? 'full' : 'headless';
}

const storedDeviceId = (): string | null => {
  try {
    return readDeviceId(window.localStorage);
  } catch {
    return null; // storage blocked: this browser simply is not recognised
  }
};

export async function loadIdentity(): Promise<AccountIdentity> {
  const users = UsersApi(sdk);
  const { data: me } = await users.getUsersMe_v3();
  const [publisher, platforms] = await Promise.all([
    // AGS: maps the game user to its studio user; `{namespace}` must be the game namespace (400 7239 otherwise).
    users.getPublisher_ByUserId_v3(me.userId).then(
      ({ data }) => (data.UserId ? { userId: data.UserId, namespace: data.Namespace } : null),
      (err: unknown) => {
        if (httpStatusOf(err) === 404) return null;
        throw err;
      },
    ),
    // AGS: one entry per platform (the oldest link); `userId` must be the caller's own.
    users.getDistinctPlatforms_ByUserId_v3(me.userId),
  ]);
  return {
    gameUserId: me.userId,
    gameNamespace: me.namespace,
    publisher,
    kind: accountKindOf(me),
    email: me.emailAddress || null,
    linked: (platforms.data.platforms ?? []).map((p) => linkedPlatform(p, storedDeviceId())),
    displayName: me.displayName,
    uniqueDisplayName: me.uniqueDisplayName ?? null,
    country: me.country || null,
    // AGS: IAM answers a timestamp ("2000-01-01T00:00:00Z"); the form and patchUserMe use the date only.
    dateOfBirth: me.dateOfBirth ? me.dateOfBirth.slice(0, 10) : null,
    emailVerified: me.emailVerified,
  };
}

// --- Upgrade a headless account to a full one ---------------------------------------------------------------------

// AGS: what IAM requires of a new full account depends on namespace config, so the form reads it instead of assuming.
export interface UpgradeRules {
  // `uniqueDisplayNameEnabled`: the display name must be unique and is sent as `uniqueDisplayName`.
  uniqueDisplayName: boolean;
  // `usernameDisabled`: players sign in with their email; the unique display name stands in for a username.
  usernameDisabled: boolean;
  // The namespace's own password rules in words (input validation description), for the hint under the field.
  passwordHints: string[];
}

// The form fields an IAM answer can point at.
export type UpgradeField = 'email' | 'code' | 'name' | 'password' | 'dateOfBirth';
export type FieldProblems = Partial<Record<UpgradeField, string>>;

export interface UpgradeInput {
  code: string;
  emailAddress: string;
  // The one name the player picks: display name, unique display name, and username (see upgradeAccount).
  name: string;
  password: string;
  // YYYY-MM-DD.
  dateOfBirth: string;
}

// AGS: step 1 mails a code to the address. The context tells IAM what the code is for; a code sent for another
// context is refused at step 2 (10148).
export async function requestUpgradeCode(emailAddress: string): Promise<void> {
  await UsersApi(sdk).createUserMeCodeRequest_v3({ emailAddress, context: upgradeCodeContext });
}

const configFlag = async (key: string): Promise<boolean> => {
  // AGS: answered for the studio (publisher) namespace, also when asked through the game namespace.
  const { data } = await ConfigApi(sdk).getConfig_ByConfigKey_v3(key);
  return data.result[key] === true;
};

async function fetchUpgradeRules(): Promise<UpgradeRules> {
  const [uniqueDisplayName, usernameDisabled, validations] = await Promise.all([
    configFlag('uniqueDisplayNameEnabled'),
    configFlag('usernameDisabled'),
    InputValidationsApi(sdk).getInputValidations_v3(),
  ]);
  const password = validations.data.data.find((v) => v.field === 'password')?.validation.description;
  const passwordHints = (password?.message ?? []).map((line) => line.trim()).filter(Boolean);
  return { uniqueDisplayName, usernameDisabled, passwordHints };
}

// Namespace config changes rarely, so one successful read serves the session; a failed one is retried next time.
let rules: Promise<UpgradeRules> | null = null;
export function loadUpgradeRules(): Promise<UpgradeRules> {
  rules ??= fetchUpgradeRules().catch((err: unknown) => {
    rules = null;
    throw err;
  });
  return rules;
}

// AGS: IAM's validation answer reads "<field> violates input validation, error: <reasons>"; keep the reasons only.
// Some answers carry no reasons at all ("uniqueDisplayName violates input validation", seen live 2026-11-28 for a
// name the namespace regex refuses); the player then gets a sentence pointing at the rules under the field.
const NO_REASON = 'This does not fit the rules shown under the field.';
export function validationReason(message: string | null | undefined): string {
  const text = (message ?? '').trim();
  if (!/error:/i.test(text)) return NO_REASON;
  const reasons = text.replace(/^.*?error:\s*/, '').trim();
  if (!reasons) return NO_REASON;
  return `${reasons.charAt(0).toUpperCase()}${reasons.slice(1)}.`;
}

async function validateField(field: 'username' | 'uniqueDisplayName' | 'displayName' | 'password', value: string): Promise<string | null> {
  // AGS: checks the namespace input rules and, when enabled, the profanity filter. One field per call so each
  // answer belongs to one form field.
  const { data } = await UsersApi(sdk).createUserInputValidation_v3({ [field]: value });
  return data.valid ? null : validationReason(data.message);
}

async function nameTaken(field: 'uniqueDisplayName' | 'username', value: string): Promise<boolean> {
  try {
    // AGS: 204 means another account holds the value; 404 means it is free. The caller's own user is excluded.
    await UsersApi(sdk).getUsersAvailability_v3({ field, query: value });
    return true;
  } catch (err) {
    if (httpStatusOf(err) === 404) return false;
    throw err;
  }
}

// Asks IAM about every field before the emailed code is spent, so a bad name or password costs no code.
export async function checkUpgradeInput(input: Pick<UpgradeInput, 'name' | 'password'>, r: UpgradeRules): Promise<FieldProblems> {
  const nameField = r.uniqueDisplayName ? 'uniqueDisplayName' : 'displayName';
  const [nameRule, usernameRule, passwordRule, taken] = await Promise.all([
    validateField(nameField, input.name),
    // The name doubles as the username (upgradeAccount), so it must pass the username rules too, unless IAM ignores
    // the username anyway.
    r.usernameDisabled ? Promise.resolve(null) : validateField('username', input.name),
    validateField('password', input.password),
    r.uniqueDisplayName ? nameTaken('uniqueDisplayName', input.name) : r.usernameDisabled ? Promise.resolve(false) : nameTaken('username', input.name),
  ]);
  const problems: FieldProblems = {};
  const name = nameRule ?? usernameRule ?? (taken ? 'That name is taken. Choose another one.' : null);
  if (name) problems.name = name;
  if (passwordRule) problems.password = passwordRule;
  return problems;
}

// AGS: step 2 verifies the code and turns the same user into a full account; the game user ID does not change, so
// nothing the game stored moves. Body rules seen live 2026-11-20, each a refusal until it was sent:
// - `dateOfBirth` and `country` (10130 "user under age", 10155 "country is not defined"): IAM checks the minimum age
//   of the country. The country is the one IAM already holds for the guest.
// - `uniqueDisplayName` when the namespace enables it (20002 "uniqueDisplayName can not be empty").
// - `username` is required by the v4 schema and gets the same name. With `usernameDisabled` IAM ignores it (seen live:
//   the upgraded user has displayName and uniqueDisplayName, and the name stays free as a username).
export async function upgradeAccount(input: UpgradeInput, r: UpgradeRules): Promise<void> {
  const country = await accountCountry();
  await UsersV4Api(sdk).createUserMeHeadlesCodeVerify_v4({
    code: input.code,
    emailAddress: input.emailAddress,
    password: input.password,
    dateOfBirth: input.dateOfBirth,
    country,
    username: input.name,
    displayName: input.name,
    ...(r.uniqueDisplayName ? { uniqueDisplayName: input.name } : {}),
  });
}

// ISO 3166-1 alpha-2. A Device ID guest gets its country from the sign-in IP; IAM's IP lookup is the fallback.
async function accountCountry(): Promise<string> {
  const { data: me } = await UsersApi(sdk).getUsersMe_v3();
  if (me.country) return me.country;
  const { data } = await OAuth20ExtensionApi(sdk).getLocationCountry_v3();
  return data.countryCode;
}

// --- Linked sign-ins ---------------------------------------------------------------------------------------------

// SECURITY: IAM lets a headless account unlink its only platform (seen live 2026-11-20: 204, not 10255), which
// locks that account for good: nothing can sign in to it again. A full account always keeps email and password.
export function canUnlink(account: Pick<AccountIdentity, 'kind' | 'linked'>): boolean {
  return account.kind === 'full' || account.linked.length > 1;
}

// AGS: unlinks the platform in every namespace. Callers check canUnlink first.
export async function unlinkPlatform(platformId: string): Promise<void> {
  await UsersApi(sdk).deleteAllMeUser_ByPlatformId_v3(platformId);
}

// --- Link Discord -------------------------------------------------------------------------------------------------

// AGS: links the Discord account behind a fresh authorization code to this user. AGS exchanges the code with the
// Discord secret it holds (never the browser), using the same redirect URI the popup used.
export async function linkDiscord(): Promise<void> {
  const { code, redirectUri } = await authorizeWithDiscord();
  await UsersApi(sdk).postUserMePlatform_ByPlatformId_v3(discordPlatform, { ticket: code, redirectUri });
}

// --- Edit the account (ADR 011) -----------------------------------------------------------------------------------

// AGS: the namespace can limit how often a field changes (docs: "Restrict account profile editing"): unlimited,
// limited (one change per interval), or initial_only (set at sign-up, admins change it after). The player's own
// status says which applies and, when limited, when the next change is allowed.
export type EditField = 'display_name' | 'country' | 'dob' | 'username';
// nextAt: epoch milliseconds of the next allowed change.
export type EditRule = { kind: 'unlimited' } | { kind: 'locked' } | { kind: 'wait'; nextAt: number };

// VERIFY: the SDK types nextAvailableEditTime as a number without a unit; remainingTimeInSeconds names its unit, so
// the next allowed time is computed from it. Checked live 2026-11-28 only with every field "unlimited".
export function editRuleOf(entry: { type: string; remainingTimeInSeconds?: number | null } | undefined, now = Date.now()): EditRule {
  if (!entry || entry.type === 'unlimited') return { kind: 'unlimited' };
  if (entry.type === 'initial_only') return { kind: 'locked' };
  // limited: free now unless IAM says time remains.
  const remaining = entry.remainingTimeInSeconds ?? 0;
  return remaining > 0 ? { kind: 'wait', nextAt: now + remaining * 1000 } : { kind: 'unlimited' };
}

export async function loadEditRules(): Promise<Record<EditField, EditRule>> {
  const { data } = await UsersApi(sdk).getUsersMeProfileStatus_v3();
  const byField = new Map(data.status.map((s) => [s.field, s]));
  return {
    display_name: editRuleOf(byField.get('display_name')),
    country: editRuleOf(byField.get('country')),
    dob: editRuleOf(byField.get('dob')),
    username: editRuleOf(byField.get('username')),
  };
}

export interface IdentityPatch {
  displayName?: string;
  country?: string;
  dateOfBirth?: string;
}

// AGS: one PATCH for any of the fields. With unique display names on, the name goes to both displayName and
// uniqueDisplayName, the same way the upgrade does, so the two never drift apart.
export async function updateIdentity(patch: IdentityPatch, r: Pick<UpgradeRules, 'uniqueDisplayName'>): Promise<void> {
  await UsersV4Api(sdk).patchUserMe_v4({
    ...(patch.displayName !== undefined ? { displayName: patch.displayName, ...(r.uniqueDisplayName ? { uniqueDisplayName: patch.displayName } : {}) } : {}),
    ...(patch.country !== undefined ? { country: patch.country } : {}),
    ...(patch.dateOfBirth !== undefined ? { dateOfBirth: patch.dateOfBirth } : {}),
  });
}

// Checks a new display name before saving: namespace rules (and the profanity filter, when on), then, with unique
// display names, that nobody else holds it. Answers the problem in words, or null when the name is fine.
export async function checkDisplayName(name: string, r: Pick<UpgradeRules, 'uniqueDisplayName'>): Promise<string | null> {
  const field = r.uniqueDisplayName ? 'uniqueDisplayName' : 'displayName';
  const [rule, taken] = await Promise.all([validateField(field, name), r.uniqueDisplayName ? nameTaken('uniqueDisplayName', name) : Promise.resolve(false)]);
  return rule ?? (taken ? 'Another player already uses that name. Try another one.' : null);
}

// The namespace's own rules for a field, in its words (Admin Portal input validation descriptions).
export async function fieldHints(field: 'displayName' | 'password'): Promise<string[]> {
  const { data } = await InputValidationsApi(sdk).getInputValidations_v3();
  const description = data.data.find((v) => v.field === field)?.validation.description;
  return (description?.message ?? []).map((line) => line.trim()).filter(Boolean);
}

// SECURITY: the passwords go straight to IAM over TLS and are never stored, logged, or kept in state after the call.
export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  await UsersApi(sdk).updateUserMePassword_v3({ oldPassword, newPassword, languageTag: 'en' });
}

export async function checkPassword(password: string): Promise<string | null> {
  return validateField('password', password);
}

// AGS: changing the email is two steps: a code mailed to the new address, then the code and address together.
export async function requestEmailChangeCode(newEmail: string): Promise<void> {
  await UsersApi(sdk).createUserMeCodeRequest_v3({ emailAddress: newEmail, context: emailChangeCodeContext });
}

export async function changeEmail(newEmail: string, code: string): Promise<void> {
  await UsersV4Api(sdk).updateUserMeEmail_v4({ emailAddress: newEmail, code });
}
