import { useEffect, useState } from 'react';
import { checkDisplayName, fieldHints, loadEditRules, loadUpgradeRules, updateIdentity, type EditField, type EditRule, type IdentityPatch } from '../../ags/account';
import { refreshAccount } from '../../ags/auth';
import { agsErrorCode, describeError } from '../../ags/errors';
import { loadPickers, saveGameSettings, type Pickers } from '../../ags/profile';
import { rememberDisplayName } from '../../ags/users';
import { Field } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { PixelButton } from '../../components/ui/PixelButton';
import { PixelCard } from '../../components/ui/PixelCard';
import { reloadIdentity, useIdentity } from '../../state/identity';
import { valueOf } from '../../state/load';
import { player, usePlayer } from '../../state/player';
import { EditableRow } from './EditableRow';

type Row = 'name' | 'country' | 'dob' | 'language' | 'timeZone';
type Check = { kind: 'idle' } | { kind: 'checking' } | { kind: 'ok' } | { kind: 'problem'; message: string };

const UNLIMITED: EditRule = { kind: 'unlimited' };
const ROW_FIELD: Partial<Record<Row, EditField>> = { name: 'display_name', country: 'country', dob: 'dob' };

// What IAM's refusal means for this form, in the player's words. Unknown codes fall back to the general message.
function identityProblem(err: unknown, action: string): string {
  switch (agsErrorCode(err)) {
    case 10130:
      return 'That date of birth is under the minimum age for your country.';
    case 10155:
      return 'IAM does not accept that country. Choose another one.';
    default:
      return describeError(err, action);
  }
}

// The account details every game on this account shares (IAM), and this game's own language and time zone (Basic).
export function IdentityEditor({ userId }: { userId: string }) {
  const identity = useIdentity();
  const { profile } = usePlayer();
  const account = valueOf(identity);
  const summary = valueOf(profile);
  const [rules, setRules] = useState<Record<EditField, EditRule> | null>(null);
  const [unique, setUnique] = useState(false);
  const [hints, setHints] = useState<string[]>([]);
  const [pickers, setPickers] = useState<Pickers | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [draft, setDraft] = useState('');
  const [check, setCheck] = useState<Check>({ kind: 'idle' });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([loadEditRules(), loadUpgradeRules(), fieldHints('displayName'), loadPickers()]).then(
      ([r, upgrade, h, p]) => {
        if (!live) return;
        setRules(r);
        setUnique(upgrade.uniqueDisplayName);
        setHints(h);
        setPickers(p);
      },
      (err: unknown) => live && setLoadProblem(describeError(err, 'Loading the account rules')),
    );
    return () => {
      live = false;
    };
  }, []);

  // The display name is checked with IAM while it is typed (rules, profanity filter, and whether it is taken).
  useEffect(() => {
    if (editing !== 'name') return;
    const name = draft.trim();
    if (!name || name === account?.displayName) {
      setCheck({ kind: 'idle' });
      return;
    }
    setCheck({ kind: 'checking' });
    let live = true;
    const timer = setTimeout(() => {
      checkDisplayName(name, { uniqueDisplayName: unique }).then(
        (message) => live && setCheck(message ? { kind: 'problem', message } : { kind: 'ok' }),
        (err: unknown) => live && setCheck({ kind: 'problem', message: describeError(err, 'Checking the name') }),
      );
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [draft, editing, unique, account?.displayName]);

  const ruleFor = (row: Row): EditRule => {
    const field = ROW_FIELD[row];
    return field && rules ? rules[field] : UNLIMITED;
  };

  const open = (row: Row, value: string) => {
    setEditing(row);
    setDraft(value);
    setProblem(null);
    setDone(null);
    setCheck({ kind: 'idle' });
  };
  const close = () => {
    setEditing(null);
    setProblem(null);
  };

  const save = async (row: Row) => {
    setSaving(true);
    setProblem(null);
    try {
      if (row === 'language' || row === 'timeZone') {
        player.setProfile(await saveGameSettings(userId, row === 'language' ? { language: draft } : { timeZone: draft }));
      } else {
        const patch: IdentityPatch = row === 'name' ? { displayName: draft.trim() } : row === 'country' ? { country: draft } : { dateOfBirth: draft };
        await updateIdentity(patch, { uniqueDisplayName: unique });
        if (patch.displayName) rememberDisplayName(userId, patch.displayName);
        // The status bar name comes from the session; the rows above from the identity store. Both re-read IAM.
        await Promise.all([refreshAccount(), reloadIdentity(), loadEditRules().then(setRules)]);
      }
      setDone(row === 'name' ? 'Name saved. Friends see it the next time their list loads.' : 'Saved.');
      setEditing(null);
    } catch (err) {
      setProblem(identityProblem(err, 'Saving your account'));
    } finally {
      setSaving(false);
    }
  };

  const actions = (row: Row, canSave: boolean) => (
    <div className="px-actions">
      <PixelButton disabled={!canSave || saving} onClick={() => void save(row)}>
        {saving ? 'Saving…' : 'Save'}
      </PixelButton>
      <PixelButton disabled={saving} onClick={close}>
        Cancel
      </PixelButton>
    </div>
  );

  if (identity.kind === 'error' || loadProblem) {
    return (
      <PixelCard titleId="identity-title" title="Identity" level={3}>
        <Notice tone="error">{identity.kind === 'error' ? identity.message : loadProblem}</Notice>
        <p className="status-line">Open this screen again in a moment to retry.</p>
      </PixelCard>
    );
  }
  if (!account || !rules || !pickers) {
    return (
      <PixelCard titleId="identity-title" title="Identity" level={3}>
        <p className="status-line">Loading your account…</p>
      </PixelCard>
    );
  }

  const countryName = (code: string | null) => pickers.countries.find((c) => c.code === code)?.name ?? code ?? '';
  const languageName = (code: string | null) => pickers.languages.find((l) => l.code === code)?.name ?? code ?? '';
  const today = new Date().toISOString().slice(0, 10);
  const nameOk = check.kind === 'ok';

  return (
    <PixelCard titleId="identity-title" title="Identity" level={3} data-identity-editor="">
      <p className="status-line">Shared with every game on this account.</p>

      <EditableRow id="name" label="Display name" value={account.displayName} rule={ruleFor('name')} editing={editing === 'name'} onEdit={() => open('name', account.displayName)} onCancel={close}>
        <Field
          id="profile-display-name"
          label="New display name"
          hint={hints.join(' ') || undefined}
          error={check.kind === 'problem' ? check.message : null}
        >
          <input value={draft} maxLength={70} autoComplete="nickname" onChange={(e) => setDraft(e.target.value)} />
        </Field>
        <p className="status-line" aria-live="polite" data-name-check={check.kind}>
          {check.kind === 'checking' ? 'Checking the name…' : check.kind === 'ok' ? 'That name is free and allowed.' : ''}
        </p>
        {actions('name', nameOk)}
      </EditableRow>

      <EditableRow id="country" label="Country" value={countryName(account.country)} rule={ruleFor('country')} editing={editing === 'country'} onEdit={() => open('country', account.country ?? '')} onCancel={close}>
        <Field id="profile-country" label="Country" hint="Decides the minimum age for your account.">
          <select value={draft} onChange={(e) => setDraft(e.target.value)}>
            {pickers.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        {actions('country', draft !== '' && draft !== account.country)}
      </EditableRow>

      <EditableRow id="dob" label="Date of birth" value={account.dateOfBirth ?? ''} rule={ruleFor('dob')} editing={editing === 'dob'} onEdit={() => open('dob', account.dateOfBirth ?? '')} onCancel={close}>
        <Field id="profile-dob" label="Date of birth" hint="Only you see it. IAM checks it against the minimum age for your country.">
          <input type="date" value={draft} max={today} autoComplete="bday" onChange={(e) => setDraft(e.target.value)} />
        </Field>
        {actions('dob', /^\d{4}-\d{2}-\d{2}$/.test(draft) && draft !== account.dateOfBirth)}
      </EditableRow>

      <h4 className="edit-group">In this game only</h4>

      <EditableRow id="language" label="Language" value={languageName(summary?.language ?? null)} rule={UNLIMITED} editing={editing === 'language'} onEdit={() => open('language', summary?.language ?? 'en')} onCancel={close}>
        <Field id="profile-language" label="Language">
          <select value={draft} onChange={(e) => setDraft(e.target.value)}>
            {pickers.languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        {actions('language', draft !== '' && draft !== summary?.language)}
      </EditableRow>

      <EditableRow id="timeZone" label="Time zone" value={summary?.timeZone ?? ''} rule={UNLIMITED} editing={editing === 'timeZone'} onEdit={() => open('timeZone', summary?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)} onCancel={close}>
        <Field id="profile-time-zone" label="Time zone" hint="Your browser's zone is chosen first.">
          <select value={draft} onChange={(e) => setDraft(e.target.value)}>
            {pickers.timeZones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </Field>
        {actions('timeZone', draft !== '' && draft !== summary?.timeZone)}
      </EditableRow>

      {problem ? (
        <Notice tone="error" onDismiss={() => setProblem(null)}>
          {problem}
        </Notice>
      ) : null}
      {done ? <Notice>{done}</Notice> : null}
    </PixelCard>
  );
}
