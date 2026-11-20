import { useEffect, useState, type ChangeEvent } from 'react';
import {
  canUnlink,
  checkUpgradeInput,
  linkDiscord,
  loadUpgradeRules,
  requestUpgradeCode,
  unlinkPlatform,
  upgradeAccount,
  type AccountIdentity,
  type FieldProblems,
  type UpgradeField,
  type UpgradeRules,
} from '../ags/account';
import { refreshAccount } from '../ags/auth';
import { agsErrorCode, describeError } from '../ags/errors';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { RowList } from '../components/ui/RowList';
import { reloadIdentity, useIdentity } from '../state/identity';
import { DiscordCancelled, discordAvailable } from '../ags/discord';
import { PlatformIcon } from '../components/pixel-art/icons';
import { platformName, signInDetails, upgradeProblem } from './account';

// ADR 008: what a player can do with their account in IAM. A guest (headless) account can be upgraded to a full one;
// a full account can link Discord; both list and unlink sign-ins. Folding a guest into an existing account (one-time
// link code) was cut: IAM on this environment refuses the code for Device ID guests.
export function AccountLinking() {
  const identity = useIdentity();
  if (identity.kind === 'loading') {
    return (
      <PixelCard titleId="signins-title" title="Sign-ins" level={3}>
        <p className="status-line" role="status">
          Loading your sign-in options…
        </p>
      </PixelCard>
    );
  }
  if (identity.kind === 'error') {
    return (
      <PixelCard titleId="signins-title" title="Sign-ins" level={3}>
        <Notice tone="error" action={<PixelButton onClick={() => void reloadIdentity()}>Load again</PixelButton>}>
          {identity.message}
        </Notice>
      </PixelCard>
    );
  }
  const account = identity.value;
  return (
    <>
      {account.kind === 'headless' ? <UpgradeCard /> : null}
      <SignInsCard account={account} />
    </>
  );
}

// After an upgrade, both the session (display name) and the identity (type, links) changed in IAM.
async function reloadAll(): Promise<void> {
  await Promise.all([refreshAccount(), reloadIdentity()]);
}

type Feedback = { tone: 'status' | 'error'; text: string } | null;

// --- Guest: upgrade to a full account -------------------------------------------------------------------------------

const FIELD_IDS: Record<UpgradeField, string> = {
  email: 'upgrade-email',
  code: 'upgrade-code',
  name: 'upgrade-name',
  password: 'upgrade-password',
  dateOfBirth: 'upgrade-dob',
};

// The local calendar date as YYYY-MM-DD, the format of <input type="date"> and of IAM's dateOfBirth.
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nameHint(rules: UpgradeRules | null): string {
  if (!rules) return 'Other players see it.';
  if (rules.usernameDisabled) return 'Other players see it, so it must be unique. You sign in with your email.';
  return 'Other players see it, and you can sign in with it or your email.';
}

function UpgradeCard() {
  const [rules, setRules] = useState<UpgradeRules | null>(null);
  const [email, setEmail] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<FieldProblems>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Hints only: without the rules the form still works, and submitting loads them again.
  useEffect(() => {
    let live = true;
    loadUpgradeRules().then(
      (value) => live && setRules(value),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  const showProblems = (found: FieldProblems) => {
    setProblems(found);
    const first = (Object.keys(FIELD_IDS) as UpgradeField[]).find((field) => found[field]);
    if (first) requestAnimationFrame(() => document.getElementById(FIELD_IDS[first])?.focus());
  };

  // One typed field clears its own problem; the others stay until the next submit.
  const edit = (field: UpgradeField, set: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    set(event.target.value);
    setProblems((current) => ({ ...current, [field]: undefined }));
  };

  const run = async (action: string, work: () => Promise<void>) => {
    setBusy(true);
    setFormError(null);
    try {
      await work();
    } catch (err) {
      const problem = upgradeProblem(err, action);
      if (problem.field) showProblems({ [problem.field]: problem.text });
      else setFormError(problem.text);
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run('Sending the code', async () => {
      setProblems({});
      await requestUpgradeCode(email.trim());
      setCodeSentTo(email.trim());
    });

  const upgrade = (sentTo: string) =>
    run('The upgrade', async () => {
      const current = await loadUpgradeRules();
      setRules(current);
      const input = { code: code.trim(), emailAddress: sentTo, name: name.trim(), password, dateOfBirth };
      // The emailed code is single use: check everything IAM can check first.
      const found = await checkUpgradeInput(input, current);
      if (Object.keys(found).length > 0) return showProblems(found);
      await upgradeAccount(input, current);
      await reloadAll();
    });

  return (
    <PixelCard titleId="upgrade-title" title="Keep this account" level={3}>
      <p className="status-line">
        A guest account has no email or password, so clearing this browser loses it. Add both to make it a full AccelByte account: same player, same progress.
      </p>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void sendCode();
        }}
      >
        <Field id={FIELD_IDS.email} label="Email" error={problems.email}>
          <input type="email" autoComplete="email" required value={email} onChange={edit('email', setEmail)} />
        </Field>
        <PixelButton type="submit" disabled={busy || !email.trim()}>
          {codeSentTo ? 'Send a new code' : 'Send code'}
        </PixelButton>
      </form>
      {codeSentTo ? (
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            void upgrade(codeSentTo);
          }}
        >
          <p className="status-line">We sent a code to {codeSentTo}. Enter it with a name, a password, and your date of birth.</p>
          <Field id={FIELD_IDS.code} label="Code from the email" error={problems.code}>
            <input className="mono" autoComplete="one-time-code" required value={code} onChange={edit('code', setCode)} spellCheck={false} />
          </Field>
          <Field id={FIELD_IDS.name} label="Player name" hint={nameHint(rules)} error={problems.name}>
            <input autoComplete="username" required value={name} onChange={edit('name', setName)} spellCheck={false} />
          </Field>
          <Field id={FIELD_IDS.password} label="Password" hint={rules?.passwordHints.join(' ') || 'IAM checks the password rules of this namespace.'} error={problems.password}>
            <input type="password" autoComplete="new-password" required value={password} onChange={edit('password', setPassword)} />
          </Field>
          <Field id={FIELD_IDS.dateOfBirth} label="Date of birth" hint="IAM checks it against the minimum age for your country." error={problems.dateOfBirth}>
            <input type="date" autoComplete="bday" required min="1905-01-01" max={today()} value={dateOfBirth} onChange={edit('dateOfBirth', setDateOfBirth)} />
          </Field>
          <div>
            <PixelButton type="submit" disabled={busy}>
              {busy ? 'Checking…' : 'Upgrade account'}
            </PixelButton>
          </div>
        </form>
      ) : null}
      {formError ? <Notice tone="error">{formError}</Notice> : null}
    </PixelCard>
  );
}

// --- Both: linked sign-ins ------------------------------------------------------------------------------------------

function unlinkErrorText(err: unknown): string {
  // AGS: 10255 is IAM's "last way to sign in" refusal. canUnlink already hides that case; kept for an account state
  // the client does not know about.
  if (agsErrorCode(err) === 10255) return 'This is the only way into this account. Upgrade it before you unlink it.';
  return describeError(err, 'Unlinking');
}

function SignInsCard({ account }: { account: AccountIdentity }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const act = async (key: string, action: () => Promise<void>, done: string, describe: (err: unknown) => string) => {
    setBusy(key);
    setFeedback(null);
    try {
      await action();
      setFeedback({ tone: 'status', text: done });
      await reloadIdentity();
    } catch (err) {
      // Closing the Discord window is the player's choice, not a failure.
      setFeedback(err instanceof DiscordCancelled ? null : { tone: 'error', text: describe(err) });
    } finally {
      setBusy(null);
    }
  };

  const hasDiscord = account.linked.some((p) => p.platformId === 'discord');
  const unlinkable = canUnlink(account);
  const rows = account.linked.map((p) => ({
    key: p.platformId,
    icon: <PlatformIcon platformId={p.platformId} />,
    name: (
      <span className="signin">
        <span>{platformName(p.platformId)}</span>
        <span className="signin__details">{signInDetails(p).join(' · ')}</span>
      </span>
    ),
    data: { 'data-platform': p.platformId },
    actions: unlinkable ? (
      <PixelButton
        disabled={busy !== null}
        onClick={() => void act(p.platformId, () => unlinkPlatform(p.platformId), `${platformName(p.platformId)} unlinked.`, unlinkErrorText)}
      >
        Unlink
      </PixelButton>
    ) : undefined,
  }));

  return (
    <PixelCard titleId="signins-title" title="Sign-ins" level={3}>
      <p className="status-line">
        {account.kind === 'full'
          ? account.email
            ? `Sign in with ${account.email} and your password, or with these linked accounts.`
            : 'Your AccelByte email and password, plus these linked accounts.'
          : unlinkable
            ? 'This guest account has no email or password, only these linked accounts.'
            : 'This guest account signs in with this browser’s device ID only, so it cannot be unlinked: nothing could sign in to the account again.'}
      </p>
      <RowList title="Linked" empty="Nothing linked yet." rows={rows} />
      {account.kind === 'full' && discordAvailable && !hasDiscord ? (
        <div className="px-actions">
          <PixelButton
            disabled={busy !== null}
            onClick={() => void act('discord', linkDiscord, 'Discord linked.', (err) => describeError(err, 'Linking Discord'))}
          >
            Link Discord
          </PixelButton>
        </div>
      ) : null}
      {busy === 'discord' ? <p className="status-line" role="status">Finish the Discord sign-in in the window that opened.</p> : null}
      {feedback ? <Notice tone={feedback.tone}>{feedback.text}</Notice> : null}
    </PixelCard>
  );
}
