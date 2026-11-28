import { useId, useRef, type Ref, type ToggleEvent } from 'react';
import { percent, setEffects, setMuted, setMusic, testSound, useAudio } from '../audio/useAudio';
import type { AudioSnapshot } from '../audio/audioManager';
import { SpeakerIcon } from '../components/pixel-art/icons';
import { Field } from '../components/ui/Field';
import { PixelButton } from '../components/ui/PixelButton';
import { cx } from '../components/ui/cx';

// ADR 014, doc 04 section 8. Quick mute is one press at every width; the levels live in a popover on wide screens and
// in the Account screen's "Sound" card everywhere.

// One stable label; aria-pressed says whether sound is off (ui-design.md section 7, like "Dark theme").
export function MuteToggle({ className, labelClassName }: { className?: string; labelClassName?: string }) {
  const { muted } = useAudio();
  return (
    // data-sfx="none": unmuting confirms itself with its own click (doc 04 section 3.5); muting stays silent.
    <PixelButton className={cx('sound-mute', className)} data-sfx="none" pressed={muted} icon={<SpeakerIcon muted={muted} />} onClick={() => setMuted(!muted)}>
      <span className={labelClassName}>Mute</span>
    </PixelButton>
  );
}

function stateNote(s: AudioSnapshot): string | null {
  if (s.state === 'locked' || s.state === 'unlocking') return 'Sound starts after your first click.';
  if (s.state === 'suspended' || s.state === 'interrupted') return 'The browser paused sound. It resumes after your next click.';
  if (s.muted) return 'Sound is muted.';
  return null;
}

function Level({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (level: number) => void }) {
  return (
    <div className="sound-level">
      <Field id={id} label={label}>
        <input type="range" min={0} max={100} step={10} value={Math.round(value * 100)} aria-valuetext={percent(value)} onChange={(e) => onChange(Number(e.target.value) / 100)} />
      </Field>
      <output className="sound-level__value" htmlFor={id}>
        {percent(value)}
      </output>
    </div>
  );
}

// The levels and the test button; shared by the popover and the Account card, each with its own ids.
export function SoundSettings({ idPrefix, firstRef }: { idPrefix: string; firstRef?: Ref<HTMLDivElement> }) {
  const s = useAudio();
  const note = stateNote(s);
  return (
    <div className="sound-settings" ref={firstRef}>
      <Level id={`${idPrefix}-music`} label="Music" value={s.music} onChange={setMusic} />
      <Level id={`${idPrefix}-effects`} label="Effects" value={s.effects} onChange={setEffects} />
      <div className="px-actions">
        <PixelButton data-sfx="none" disabled={s.muted} onClick={() => void testSound()}>
          Test sound
        </PixelButton>
      </div>
      {note ? <p className="status-line sound-settings__note">{note}</p> : null}
    </div>
  );
}

// The status bar control: Mute, and from 600 px a "Sound settings" button that opens a native popover (top layer,
// non-modal, Escape and outside click close it).
export function SoundControl() {
  const popoverId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const onToggle = (event: ToggleEvent<HTMLDivElement>) => {
    if (event.newState === 'open') {
      body.current?.querySelector<HTMLInputElement>('input[type="range"]')?.focus();
      return;
    }
    // Back to the button, unless the player already moved focus somewhere else by clicking outside.
    const active = document.activeElement;
    if (!active || active === document.body || event.currentTarget.contains(active)) trigger.current?.focus();
  };
  return (
    <div className="statusbar__sound">
      <MuteToggle className="statusbar__mute" labelClassName="statusbar__mute-label" />
      <PixelButton ref={trigger} className="statusbar__sound-settings" popoverTarget={popoverId}>
        Sound settings
      </PixelButton>
      <div id={popoverId} popover="auto" className="sound-popover px-frame" aria-label="Sound settings" onToggle={onToggle}>
        <SoundSettings idPrefix="hud" firstRef={body} />
      </div>
    </div>
  );
}
