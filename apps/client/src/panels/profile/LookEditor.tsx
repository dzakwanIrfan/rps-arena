import { useState } from 'react';
import { AVATAR_BACKGROUNDS, AVATAR_ICONS, TITLES, type AvatarBackground, type AvatarIcon, type Look, type Title } from '@rps-arena/shared/profile';
import { describeError } from '../../ags/errors';
import { saveLook } from '../../ags/profile';
import { rememberLook } from '../../ags/profiles';
import { PixelAvatar } from '../../components/game/PixelAvatar';
import { cx } from '../../components/ui/cx';
import { Field } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { PixelButton } from '../../components/ui/PixelButton';
import { PixelCard } from '../../components/ui/PixelCard';
import { player } from '../../state/player';

const ICON_NAME: Record<AvatarIcon, string> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors', chip: 'Chip', coin: 'Coin', trophy: 'Trophy' };
const BG_NAME: Record<AvatarBackground, string> = { stone: 'Stone', sage: 'Sage', ochre: 'Ochre', terracotta: 'Clay', ash: 'Ash', paper: 'Paper' };

// The look editor (ADR 011): pick an icon, a background, and a title. Every change previews on the player card at
// once through onDraft; nothing reaches AGS until "Save look".
export function LookEditor({ userId, saved, draft, onDraft }: { userId: string; saved: Look; draft: Look; onDraft: (look: Look) => void }) {
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const changed = draft.icon !== saved.icon || draft.bg !== saved.bg || draft.title !== saved.title;
  const set = (patch: Partial<Look>) => {
    setState({ kind: 'idle' });
    onDraft({ ...draft, ...patch });
  };

  const save = async () => {
    setState({ kind: 'saving' });
    try {
      const summary = await saveLook(userId, draft);
      player.setProfile(summary);
      rememberLook(userId, summary.look);
      setState({ kind: 'saved' });
    } catch (err) {
      setState({ kind: 'error', message: describeError(err, 'Saving your look') });
    }
  };

  return (
    <PixelCard titleId="look-title" title="Look" level={3} data-look-editor="">
      <p className="status-line">Other players see this avatar and title next to your name in this game.</p>

      <fieldset className="choice-group">
        <legend>Avatar</legend>
        <div className="choice-grid choice-grid--icons">
          {AVATAR_ICONS.map((icon) => (
            <label key={icon} className={cx('choice-tile', 'px-frame', draft.icon === icon && 'is-chosen')}>
              <input type="radio" name="look-icon" value={icon} checked={draft.icon === icon} onChange={() => set({ icon })} />
              <span aria-hidden="true">
                <PixelAvatar icon={icon} bg={draft.bg} scale={2} />
              </span>
              <span className="choice-tile__name">{ICON_NAME[icon]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="choice-group">
        <legend>Background</legend>
        <div className="choice-grid choice-grid--swatches">
          {AVATAR_BACKGROUNDS.map((bg) => (
            <label key={bg} className={cx('choice-tile', 'choice-tile--swatch', 'px-frame', draft.bg === bg && 'is-chosen')}>
              <input type="radio" name="look-bg" value={bg} checked={draft.bg === bg} onChange={() => set({ bg })} />
              <span className={cx('swatch', `px-avatar--${bg}`)} aria-hidden="true" />
              <span className="choice-tile__name">{BG_NAME[bg]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field id="look-title-select" label="Title" hint="Shown under your name on your card and in the Arena.">
        <select value={draft.title} onChange={(e) => set({ title: e.target.value as Title })}>
          {TITLES.map((title) => (
            <option key={title} value={title}>
              {title}
            </option>
          ))}
        </select>
      </Field>

      <div className="px-actions">
        {/* The screen's one primary action only while there is something to save. */}
        <PixelButton variant={changed ? 'primary' : 'secondary'} disabled={!changed || state.kind === 'saving'} onClick={() => void save()}>
          {state.kind === 'saving' ? 'Saving…' : 'Save look'}
        </PixelButton>
        <PixelButton disabled={!changed || state.kind === 'saving'} onClick={() => onDraft(saved)}>
          Undo changes
        </PixelButton>
      </div>
      {state.kind === 'saved' ? <Notice>Look saved. Friends see it the next time their list loads.</Notice> : null}
      {state.kind === 'error' ? (
        <Notice tone="error" onDismiss={() => setState({ kind: 'idle' })}>
          {state.message}
        </Notice>
      ) : null}
      {changed && state.kind === 'idle' ? <p className="status-line">Not saved yet. The card above shows how it will look.</p> : null}
    </PixelCard>
  );
}
