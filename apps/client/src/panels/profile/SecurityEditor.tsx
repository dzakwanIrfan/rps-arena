import { useEffect, useRef, useState } from 'react';
import { maskEmail } from '@rps-arena/shared/profile';
import { changeEmail, changePassword, checkPassword, fieldHints, requestEmailChangeCode } from '../../ags/account';
import { describeError } from '../../ags/errors';
import { Field } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { PixelBadge } from '../../components/ui/PixelBadge';
import { PixelButton } from '../../components/ui/PixelButton';
import { PixelCard } from '../../components/ui/PixelCard';
import { reloadIdentity, useIdentity } from '../../state/identity';
import { valueOf } from '../../state/load';

type Open = 'none' | 'password' | 'email';

// IAM's own errorMessage says what was wrong (a wrong current password, a taken address, a bad code); describeError
// passes it on. VERIFY: the error codes of these endpoints are not documented in the SDK, so none is mapped by hand.
const securityProblem = (err: unknown, action: string): string => describeError(err, action);

// Password and email of a full account (ADR 011). SECURITY: passwords live only in this component's state while the
// form is open, go straight to IAM, and are cleared on success, cancel, and unmount. Guests have no password; they
// see "Keep this account" in the linking card instead.
export function SecurityEditor() {
  const identity = useIdentity();
  const account = valueOf(identity);
  const [open, setOpen] = useState<Open>('none');
  const [done, setDone] = useState<string | null>(null);
  if (!account || account.kind !== 'full') return null;

  return (
    <PixelCard titleId="security-title" title="Security" level={3} data-security-editor="">
      <div className="edit-row">
        <div className="edit-row__view">
          <div className="edit-row__text">
            <p className="edit-row__label">Email</p>
            <p className="edit-row__value">
              {maskEmail(account.email) || 'Not set'}{' '}
              {account.email ? <PixelBadge tone={account.emailVerified ? 'info' : 'neutral'}>{account.emailVerified ? 'verified' : 'not verified'}</PixelBadge> : null}
            </p>
          </div>
          {open !== 'email' ? <PixelButton onClick={() => (setOpen('email'), setDone(null))}>Change email</PixelButton> : null}
        </div>
        {open === 'email' ? <EmailForm onClose={(message) => (setOpen('none'), setDone(message))} /> : null}
      </div>

      <div className="edit-row">
        <div className="edit-row__view">
          <div className="edit-row__text">
            <p className="edit-row__label">Password</p>
            <p className="edit-row__value">Set</p>
          </div>
          {open !== 'password' ? <PixelButton onClick={() => (setOpen('password'), setDone(null))}>Change password</PixelButton> : null}
        </div>
        {open === 'password' ? <PasswordForm onClose={(message) => (setOpen('none'), setDone(message))} /> : null}
      </div>

      {done ? <Notice>{done}</Notice> : null}
    </PixelCard>
  );
}

function PasswordForm({ onClose }: { onClose: (message: string | null) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [hints, setHints] = useState<string[]>([]);
  const [rule, setRule] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    fieldHints('password').then(setHints, () => setHints([]));
  }, []);

  // The new password is checked with IAM's namespace rules while it is typed.
  useEffect(() => {
    if (!next) return setRule(null);
    let live = true;
    const timer = setTimeout(() => {
      checkPassword(next).then(
        (message) => live && setRule(message),
        () => live && setRule(null),
      );
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [next]);

  const mismatch = again !== '' && again !== next;
  const ready = current !== '' && next !== '' && !rule && again === next && next !== current;

  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      await changePassword(current, next);
      onClose('Password changed. Use the new one the next time you sign in. If this tab signs you out, sign in again with it.');
    } catch (err) {
      setProblem(securityProblem(err, 'Changing your password'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="edit-row__form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void save();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose(null)}
    >
      <Field id="security-current-password" label="Current password">
        <input ref={first} type={show ? 'text' : 'password'} value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      <Field id="security-new-password" label="New password" hint={hints.join(' ') || undefined} error={rule ?? (next && next === current ? 'The new password must differ from the current one.' : null)}>
        <input type={show ? 'text' : 'password'} value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />
      </Field>
      <Field id="security-again-password" label="New password again" error={mismatch ? 'The two new passwords are not the same.' : null}>
        <input type={show ? 'text' : 'password'} value={again} autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} />
      </Field>
      <div className="px-actions">
        <PixelButton pressed={show} onClick={() => setShow((s) => !s)}>
          Show passwords
        </PixelButton>
      </div>
      <div className="px-actions">
        <PixelButton type="submit" disabled={!ready || saving}>
          {saving ? 'Changing…' : 'Change password'}
        </PixelButton>
        <PixelButton disabled={saving} onClick={() => onClose(null)}>
          Cancel
        </PixelButton>
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
    </form>
  );
}

function EmailForm({ onClose }: { onClose: (message: string | null) => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'address' | 'code'>('address');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
  }, [step]);

  const validAddress = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const send = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await requestEmailChangeCode(email);
      setStep('code');
    } catch (err) {
      setProblem(securityProblem(err, 'Sending the code'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await changeEmail(email, code.trim());
      await reloadIdentity();
      onClose(`Email changed to ${maskEmail(email)}. Sign in with it from now on.`);
    } catch (err) {
      setProblem(securityProblem(err, 'Changing your email'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="edit-row__form"
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 'address' && validAddress) void send();
        if (step === 'code' && code.trim()) void confirm();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose(null)}
    >
      <Field id="security-new-email" label="New email address" hint={step === 'code' ? undefined : 'We mail a code to this address to make sure it is yours.'}>
        <input ref={first} type="email" value={email} autoComplete="email" readOnly={step === 'code'} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      {step === 'code' ? (
        <Field id="security-email-code" label="Code from the email" hint={`Sent to ${maskEmail(email)}. It can take a minute to arrive.`}>
          <input ref={codeInput} value={code} inputMode="numeric" autoComplete="one-time-code" onChange={(e) => setCode(e.target.value)} />
        </Field>
      ) : null}
      <div className="px-actions">
        {step === 'address' ? (
          <PixelButton type="submit" disabled={!validAddress || busy}>
            {busy ? 'Sending…' : 'Send code'}
          </PixelButton>
        ) : (
          <>
            <PixelButton type="submit" disabled={!code.trim() || busy}>
              {busy ? 'Changing…' : 'Change email'}
            </PixelButton>
            <PixelButton disabled={busy} onClick={() => void send()}>
              Send a new code
            </PixelButton>
          </>
        )}
        <PixelButton disabled={busy} onClick={() => onClose(null)}>
          Cancel
        </PixelButton>
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
    </form>
  );
}
