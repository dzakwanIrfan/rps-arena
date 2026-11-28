import { useState } from 'react';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { ScoreRow } from '../components/ui/ScoreRow';
import { showCalibration, startStage } from '../stage/controller';
import { setActiveSlot } from '../stage/slots';
import { StageSlot } from '../stage/StageSlot';
import { useStage } from '../stage/stageStore';

// ADR 015, Fase 1 (docs/threejs-immersion/05): the stage pipeline on a test chart, for the palette audit, the pixel
// scale, docking, and context loss. Dev only; scripts/e2e-stage.mjs drives it. Nothing here reaches the Arena.
export function StageCard() {
  const stage = useStage();
  const [slot, setSlot] = useState<'a' | 'b'>('a');
  const [audit, setAudit] = useState('not run yet');
  const running = stage.mode === '3d' && stage.state === 'running';

  const draw = () => {
    setActiveSlot(`gallery-${slot}`);
    void startStage('gallery').then(showCalibration);
  };
  const moveSlot = () => {
    const next = slot === 'a' ? 'b' : 'a';
    setSlot(next);
    setActiveSlot(`gallery-${next}`);
  };
  const runAudit = () => {
    const result = globalThis.__rpsStageDebug?.audit() ?? null;
    setAudit(result ? `${result.colors.length} colours, ${result.outside.length} outside the palette (${result.pixels} px)` : 'no picture to audit');
  };

  return (
    <PixelCard titleId="g-stage" title="Stage 3D (dev)">
      <div className="stage-card" data-stage-card data-stage={stage.mode} data-stage-reason={stage.reason} data-stage-state={stage.state}>
        <p>A test chart, not a scene: one board per palette ramp, light running left to right, at three depths.</p>
        <div className="stage-card__slots">
          <StageSlot name="gallery-a" className="stage-card__slot" />
          <StageSlot name="gallery-b" className="stage-card__slot" />
        </div>
        <div className="px-actions">
          <PixelButton variant="primary" onClick={draw}>
            Draw calibration
          </PixelButton>
          <PixelButton onClick={moveSlot}>Move to the other slot</PixelButton>
          <PixelButton disabled={!running} onClick={() => globalThis.__rpsStageDebug?.loseContext()}>
            Lose context
          </PixelButton>
          <PixelButton disabled={stage.state !== 'lost'} onClick={() => globalThis.__rpsStageDebug?.restoreContext()}>
            Restore context
          </PixelButton>
          <PixelButton disabled={!running} onClick={runAudit}>
            Run palette audit
          </PixelButton>
        </div>
        <dl className="score">
          <ScoreRow label="Stage" value={stage.mode} />
          <ScoreRow label="Stage reason" value={stage.reason} />
          <ScoreRow label="Stage state" value={stage.state} />
          <ScoreRow label="Stage slot" value={stage.slot ?? 'none'} />
          <ScoreRow label="Art size" value={stage.artSize || 'not drawn yet'} />
          <ScoreRow label="Frames" value={String(stage.frames)} />
          <ScoreRow label="Draw calls" value={String(stage.drawCalls)} />
          <ScoreRow label="Geometries" value={String(stage.geometries)} />
          <ScoreRow label="Textures" value={String(stage.textures)} />
          <ScoreRow label="Programs" value={String(stage.programs)} />
          <ScoreRow label="Context losses" value={String(stage.losses)} />
          <ScoreRow label="Warm-up" value={stage.warmupMs === null ? 'not run yet' : `${stage.warmupMs} ms`} />
          <ScoreRow label="Renderer" value={stage.renderer || 'not probed yet'} />
          <ScoreRow label="Palette audit" value={audit} />
        </dl>
      </div>
    </PixelCard>
  );
}
