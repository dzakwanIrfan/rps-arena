import { ConfigApi, InputValidationsApi, OAuth20ExtensionApi, UsersApi, UsersV4Api } from '@accelbyte/sdk-iam';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { readDeviceId } from './deviceId';
import { httpStatusOf } from './errors';
import { randomToken } from './pkce';
import { sdk } from './sdk';

// Account identity and linking (ADR 008). Every call here runs with the player's own token on /users/me endpoints, so
// the backend and rps-backend are not involved; data the game keeps is keyed by the game user ID (`sub`) regardless.
const { devicePlatform, discordPlatform, upgradeCodeContext } = AGS_CONFIG.identity;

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
export function validationReason(message: string | null | undefined): string {
  const reasons = (message ?? '').replace(/^.*?error:\s*/, '').trim();
  if (!reasons) return 'IAM does not accept this value.';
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

const discordClientId: string = import.meta.env.VITE_DISCORD_CLIENT_ID ?? '';
export const discordLinkAvailable = discordClientId !== '';

// The popup's landing path. Its full URL is registered in the Discord app and in the AGS Discord login method; all
// three must match exactly.
export const DISCORD_LINK_PATH = '/link/discord';
const discordRedirectUri = (): string => new URL(DISCORD_LINK_PATH, import.meta.env.VITE_AB_REDIRECT_URI).toString();
const RELAY_MESSAGE = 'rps:discord-link';

interface RelayMessage {
  type: typeof RELAY_MESSAGE;
  code: string | null;
  state: string | null;
  error: string | null;
}

// AGS: web login through an identity provider is not offered on Shared Cloud, so the game runs the Discord OAuth step
// itself and hands AGS the authorization code; AGS exchanges it with the Discord secret it holds (never the browser).
// A popup keeps this page, and the tokens that live only in its memory, alive during the Discord sign-in. Discord's
// authorize page sends `Cross-Origin-Opener-Policy: unsafe-none` (checked 2026-11-20), so the popup keeps its opener.
export async function linkDiscord(): Promise<void> {
  if (!discordLinkAvailable) throw new Error('Discord linking is not configured for this build');
  const state = randomToken(16);
  const redirectUri = discordRedirectUri();
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({ client_id: discordClientId, response_type: 'code', scope: 'identify', redirect_uri: redirectUri, state }).toString();
  const popup = window.open(url, 'rps-discord-link', 'popup,width=520,height=760');
  if (!popup) throw new Error('the browser blocked the Discord window. Allow pop-ups for this site and try again');
  const code = await waitForDiscordCode(popup, state);
  await UsersApi(sdk).postUserMePlatform_ByPlatformId_v3(discordPlatform, { ticket: code, redirectUri });
}

function waitForDiscordCode(popup: Window, expectedState: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const finish = (outcome: () => void) => {
      window.removeEventListener('message', onMessage);
      clearInterval(closedCheck);
      outcome();
    };
    const onMessage = (event: MessageEvent<unknown>) => {
      // SECURITY: accept only our own relay page, in the popup we opened, answering the state we generated (CSRF).
      if (event.origin !== window.location.origin || event.source !== popup) return;
      const data = event.data as Partial<RelayMessage> | null;
      if (!data || data.type !== RELAY_MESSAGE) return;
      if (data.error) return finish(() => reject(new Error(`Discord returned "${data.error}"`)));
      if (!data.code || data.state !== expectedState) return finish(() => reject(new Error('the Discord answer does not match this request; try again')));
      const { code } = data;
      finish(() => resolve(code));
    };
    window.addEventListener('message', onMessage);
    const closedCheck = setInterval(() => {
      if (popup.closed) finish(() => reject(new Error('the Discord window closed before the link finished')));
    }, 500);
  });
}

// Runs inside the popup at /link/discord: hand the result to the page that opened it, then close. StrictMode runs the
// effect twice in dev; the second run must not post an empty answer, so it only reports whether an opener exists.
let relayed = false;
export function relayDiscordCallback(search: string): boolean {
  if (relayed) return Boolean(window.opener);
  relayed = true;
  const query = new URLSearchParams(search);
  const message: RelayMessage = { type: RELAY_MESSAGE, code: query.get('code'), state: query.get('state'), error: query.get('error') };
  // SECURITY: the single-use code leaves the address bar at once, and the message goes to our own origin only.
  window.history.replaceState(null, '', DISCORD_LINK_PATH);
  if (!window.opener) return false;
  (window.opener as Window).postMessage(message, window.location.origin);
  window.close();
  return true;
}
