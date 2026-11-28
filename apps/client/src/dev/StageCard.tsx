import { useState } from 'react';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { ScoreRow } from '../components/ui/ScoreRow';
import type { Move } from '@rps-arena/shared/types';
import { motionDurations, motionMode } from '../lib/motion';
import { setStageArtCss, setStageMotion, showStageView, stageCommands, startStage } from '../stage/controller';
import { createStageDirector, type StageDirector, type StageMatchView } from '../stage/director';
import { currentMotion } from '../stage/env';
import type { StageView } from '../stage/runtime/StageRuntime';
import { setActiveSlot } from '../stage/slots';
import { StageSlot } from '../stage/StageSlot';
import { useStage } from '../stage/stageStore';

// ADR 015 (docs/threejs-immersion/05): the stage in the dev gallery. Fase 1 put the pipeline on a test chart; Fase 2
// adds the room, every voxel piece and skin, and the props, for the user's approval (R-23) before any of it reaches
// the Arena. Dev only; scripts/e2e-stage.mjs drives it.

// The duel preview (Fase 3): the real stage director on a fixture round, no AGS. Each fixture button is one state
// of a classic round; "Nobody chose yet" starts a fresh round (the establishing shot).
let fixture: StageMatchView = { phase: 'in_session', key: 'gallery#1', myMove: null, opponentMoved: false };
let round = 1;
const fixtureListeners = new Set<() => void>();
const setFixture = (patch: Partial<StageMatchView>) => {
  fixture = { ...fixture, ...patch };
  for (const l of fixtureListeners) l();
};
let director: StageDirector | null = null;
const FIXTURES: { label: string; patch: () => Partial<StageMatchView> }[] = [
  { label: 'Nobody chose yet', patch: () => ({ key: `gallery#${++round}`, myMove: null, opponentMoved: false }) },
  { label: 'You chose', patch: () => ({ myMove: 'rock' as Move, opponentMoved: false }) },
  { label: 'They chose', patch: () => ({ myMove: null, opponentMoved: true }) },
  { label: 'Both chose', patch: () => ({ myMove: 'rock' as Move, opponentMoved: true }) },
];

function startDuelPreview(): void {
  setStageMotion(currentMotion() === 'full', motionDurations(motionMode()).beat);
  // A new director opens on the establishing shot; an existing one sends its state again.
  if (director) {
    director.replay();
    return;
  }
  director = createStageDirector({
    stage: stageCommands,
    match: { get: () => fixture, subscribe: (l) => (fixtureListeners.add(l), () => fixtureListeners.delete(l)) },
    loadout: { get: () => ({ rock: 'skin-rock-gold' }), subscribe: () => () => undefined },
    beatMs: () => motionDurations(motionMode()).beat,
    doc: null,
  });
}

function stopDuelPreview(): void {
  director?.stop();
  director = null;
}

const VIEWS: { view: StageView; label: string }[] = [
  { view: 'duel', label: 'Show the duel preview' },
  { view: 'room', label: 'Show the room' },
  { view: 'pieces', label: 'Show the pieces' },
  { view: 'props', label: 'Show the props' },
  { view: 'calibration', label: 'Show the calibration chart' },
];

export function StageCard() {
  const stage = useStage();
  const [slot, setSlot] = useState<'a' | 'b'>('a');
  const [view, setView] = useState<StageView | null>(null);
  const [artCss, setArtCss] = useState(2);
  const [audit, setAudit] = useState('not run yet');
  const running = stage.mode === '3d' && stage.state === 'running';

  const show = (next: StageView) => {
    setView(next);
    setActiveSlot(`gallery-${slot}`);
    void startStage('gallery').then(() => {
      setStageArtCss(artCss);
      if (next === 'duel') startDuelPreview();
      else {
        stopDuelPreview();
        showStageView(next);
      }
    });
  };
  const moveSlot = () => {
    const next = slot === 'a' ? 'b' : 'a';
    setSlot(next);
    setActiveSlot(`gallery-${next}`);
  };
  const pickArt = (px: number) => {
    setArtCss(px);
    setStageArtCss(px);
  };
  const runAudit = () => {
    const result = globalThis.__rpsStageDebug?.audit() ?? null;
    setAudit(result ? `${result.colors.length} colours, ${result.outside.length} outside the palette (${result.pixels} px)` : 'no picture to audit');
  };

  return (
    <PixelCard titleId="g-stage" title="Stage 3D (pending approval)">
      <div className="stage-card" data-stage-card data-stage={stage.mode} data-stage-reason={stage.reason} data-stage-state={stage.state} data-stage-view={view ?? ''}>
        <p>Every 3D asset, still, for approval: the room, each piece and skin with its clash frames, and the props. The calibration chart checks the palette.</p>
        <div className="stage-card__slots">
          <StageSlot name="gallery-a" className="stage-card__slot" />
          <StageSlot name="gallery-b" className="stage-card__slot" />
        </div>
        <div className="px-actions">
          {VIEWS.map((v) => (
            <PixelButton key={v.view} pressed={view === v.view} onClick={() => show(v.view)}>
              {v.label}
            </PixelButton>
          ))}
        </div>
        <div className="px-actions">
          {FIXTURES.map((f) => (
            <PixelButton key={f.label} disabled={view !== 'duel' || !running} onClick={() => setFixture(f.patch())}>
              {f.label}
            </PixelButton>
          ))}
        </div>
        <div className="px-actions">
          <PixelButton pressed={artCss === 2} onClick={() => pickArt(2)}>
            Art pixel 2 px
          </PixelButton>
          <PixelButton pressed={artCss === 3} onClick={() => pickArt(3)}>
            Art pixel 3 px
          </PixelButton>
          <PixelButton onClick={moveSlot}>Move to the other slot</PixelButton>
        </div>
        <div className="px-actions">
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
          <ScoreRow label="Stage shot" value={stage.shot || 'none'} />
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
