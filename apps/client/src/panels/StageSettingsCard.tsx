import { useState } from 'react';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { motionMode } from '../lib/motion';
import { currentSettings } from '../stage/env';
import { stageSettingsChanged } from '../stage/installStage';
import { saveStageSettings, type StageSettings } from '../stage/settings';
import { useStage } from '../stage/stageStore';

// ADR 015, docs/threejs-immersion/02 section 4.3: the player's stage settings. Hidden while no gameplay surface is
// rolled out yet (stage/rollout.ts), so it never offers a switch that changes nothing (R-26). Toggles keep a fixed
// label with aria-pressed (ui-design.md section 7).

const UNAVAILABLE = new Set(['no-webgl2', 'software-renderer', 'forced-colors', 'context-lost', 'save-data', 'slow']);

const storage = () => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
};

export function StageSettingsCard() {
  const stage = useStage();
  const [settings, setSettings] = useState<StageSettings>(currentSettings);
  // Only the rollout hides it: a "pending" moment (the stage restarting after "3D stage" is switched) must not take
  // the button away from under the pointer and the keyboard focus.
  if (stage.reason === 'rollout') return null;
  const unavailable = UNAVAILABLE.has(stage.reason);
  const reduced = motionMode() !== 'normal';
  const change = (patch: Partial<StageSettings>, what: 'calm' | 'enabled') => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveStageSettings(storage(), next);
    stageSettingsChanged(what);
  };
  return (
    <PixelCard titleId="stage-title" title="Stage" level={3}>
      <div data-stage-settings>
        <p className="status-line">The 3D table is drawn behind the controls; every word and button stays where it is.</p>
        <div className="px-actions">
          <PixelButton pressed={settings.enabled && !unavailable} disabled={unavailable} aria-describedby="stage-enabled-hint" onClick={() => change({ enabled: !settings.enabled }, 'enabled')}>
            3D stage
          </PixelButton>
          <PixelButton pressed={settings.calm || reduced} disabled={reduced || unavailable} aria-describedby="stage-calm-hint" onClick={() => change({ calm: !settings.calm }, 'calm')}>
            Calm stage
          </PixelButton>
        </div>
        <p id="stage-enabled-hint" className="status-line">
          {stage.reason === 'slow'
            ? 'This device drew the 3D stage too slowly, so the table stays flat until you reload.'
            : unavailable
              ? 'This browser cannot draw the 3D stage, so the table stays flat.'
              : 'Draws the table in 3D behind the controls.'}
        </p>
        <p id="stage-calm-hint" className="status-line">
          {reduced ? 'Your system asks for reduced motion, so the stage stays calm.' : 'Keeps the camera and the room still between moves.'}
        </p>
      </div>
    </PixelCard>
  );
}
