import { useState, useSyncExternalStore } from 'react';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { ScoreRow } from '../components/ui/ScoreRow';
import type { Move } from '@rps-arena/shared/types';
import { createSequencer } from '../components/game/sequencer';
import { motionDurations, motionMode, type MotionMode } from '../lib/motion';
import { clashKind, clashScript, seedFrom, type ClashBeat, type ClashBeatKind, type ClashWinner } from '../match/clashScript';
import type { TableView } from '../ags/liarsTable';
import { TableBoard } from '../panels/TableView';
import { beatsBetween, type TableBeat, type TableSnapshot } from '../table/tableBeats';
import type { TableStoreState } from '../table/tableStore';
import { createTableDirector, type TableDirector } from '../stage/tableDirector';
import { REVEAL_DEMO, TABLE_FIXTURES } from './tableFixtures';
import { setStageArtCss, setStageMotion, showStageView, stageCommands, startStage, tableCommands } from '../stage/controller';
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

// The clash demos (Fase 4): the nine classic clashes on a local sequencer, the same director as the Arena. Only the
// gallery's own fixture feeds them, so nothing here touches the match store or AGS.
type DemoFrame = ClashBeatKind | 'done' | null;
const demo = createSequencer<DemoFrame, ClashBeat>(null);
let demoCue: { key: string; kind: ReturnType<typeof clashKind>; winner: ClashWinner; script: ReturnType<typeof clashScript> | null; skipped: boolean } | null = null;
const DEMOS: { label: string; mine: Move; theirs: Move; winner: ClashWinner }[] = [
  { label: 'Slash, you win', mine: 'scissors', theirs: 'paper', winner: 'you' },
  { label: 'Slash, you lose', mine: 'paper', theirs: 'scissors', winner: 'them' },
  { label: 'Smash, you win', mine: 'rock', theirs: 'scissors', winner: 'you' },
  { label: 'Smash, you lose', mine: 'scissors', theirs: 'rock', winner: 'them' },
  { label: 'Seal, you win', mine: 'paper', theirs: 'rock', winner: 'you' },
  { label: 'Seal, you lose', mine: 'rock', theirs: 'paper', winner: 'them' },
  { label: 'Draw, rock', mine: 'rock', theirs: 'rock', winner: 'none' },
  { label: 'Draw, paper', mine: 'paper', theirs: 'paper', winner: 'none' },
  { label: 'Draw, scissors', mine: 'scissors', theirs: 'scissors', winner: 'none' },
];
const LOADOUT: Partial<Record<Move, string>> = { rock: 'skin-rock-gold' };
let demoMode: MotionMode = 'normal';
// A won demo is "paid" a moment after its clash, like the wallet answering (state/player.ts).
let demoReward: { matchKey: string; status: string } | null = null;
let payTimer: ReturnType<typeof setTimeout> | null = null;
const demoMs = () => motionDurations(demoMode === 'normal' ? motionMode() : demoMode);

function playDemo(d: (typeof DEMOS)[number]): void {
  const key = `gallery#${++round}`;
  const kind = clashKind(d.mine, d.theirs);
  const script = clashScript({ kind, winner: d.winner, durations: demoMs() });
  demoCue = { key, kind, winner: d.winner, script, skipped: false };
  demo.reset(null);
  setFixture({
    phase: 'resolved',
    key,
    myMove: d.mine,
    opponentMoved: true,
    result: { mine: d.mine, theirs: d.theirs, mySkin: LOADOUT[d.mine] ?? null, theirSkin: null, seed: seedFrom(key) },
  });
  demo.push(script.beats, 'done');
  if (payTimer) clearTimeout(payTimer);
  demoReward = null;
  if (d.winner === 'you') {
    payTimer = setTimeout(() => {
      demoReward = { matchKey: key, status: 'received' };
      for (const l of fixtureListeners) l();
    }, script.totalMs + 300);
  }
}
const FIXTURES: { label: string; patch: () => Partial<StageMatchView> }[] = [
  { label: 'Nobody chose yet', patch: () => ({ phase: 'in_session', key: `gallery#${++round}`, myMove: null, opponentMoved: false, result: null }) },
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
    clash: {
      get: () => {
        const st = demo.getState();
        return { beat: st.beat, displayed: st.displayed, cue: demoCue };
      },
      subscribe: demo.subscribe,
    },
    loadout: { get: () => LOADOUT, subscribe: () => () => undefined },
    reward: { get: () => demoReward, subscribe: () => () => undefined },
    beatMs: () => demoMs().beat,
    clashMs: () => {
      const d = demoMs();
      return { faceoff: d.faceoff, charge: d.charge, hitstop: d.hitstop, effect: d.effect, shake: d.shake };
    },
    doc: null,
  });
}

function stopDuelPreview(): void {
  director?.stop();
  director = null;
}

// The table preview (Fase 5): the real table director on the gallery's own store snapshots and a local Visual
// Sequencer, no Extend app. Each fixture is one step of a hand; the reveal is the documented hand 3 (24/16 to 36/4).
let tableStore: TableStoreState = TABLE_FIXTURES.Lock!;
const tableListeners = new Set<() => void>();
const tableSeq = createSequencer<TableSnapshot | null, TableBeat>(null);
let tableActive = false;
let tableDirector: TableDirector | null = null;
const snapOf = (view: TableView): TableSnapshot => ({ view, chips: [view.seats[0]?.chips ?? 0, view.seats[1]?.chips ?? 0] });
// The fixtures were made when the page loaded: give each a fresh phase clock, so the senko shows a real length.
const fresh = (s: TableStoreState, leftMs = 24_000): TableStoreState => (s.view ? { ...s, view: { ...s.view, phaseDeadline: s.view.phaseDeadline === null ? null : Date.now() + leftMs } } : s);
const setTableStore = (next: TableStoreState) => {
  tableStore = next;
  for (const l of tableListeners) l();
};
const TABLE_STEPS: { label: string; store: () => TableStoreState }[] = [
  { label: 'Waiting to sit', store: () => fresh(TABLE_FIXTURES.Waiting!, 42_000) },
  { label: 'Declare', store: () => fresh(TABLE_FIXTURES.Declare!) },
  { label: 'Lock', store: () => fresh(TABLE_FIXTURES.Lock!) },
  { label: 'Call', store: () => fresh(TABLE_FIXTURES.Call!, 8_000) },
  { label: 'Table won, paid out', store: () => TABLE_FIXTURES.Finished! },
];
function showTableStep(step: (typeof TABLE_STEPS)[number]): void {
  const next = step.store();
  tableSeq.reset(next.view ? snapOf(next.view) : null);
  setTableStore(next);
}
function playReveal(): void {
  const before = { ...REVEAL_DEMO.before, phaseDeadline: Date.now() + 20_000 };
  const after = { ...REVEAL_DEMO.after, phaseDeadline: Date.now() + 30_000 };
  tableSeq.reset(snapOf(before));
  setTableStore({ ...TABLE_FIXTURES.Lock!, view: before });
  setTableStore({ ...TABLE_FIXTURES.Lock!, view: after });
  tableSeq.push(beatsBetween(before, after, demoMs()), snapOf(after));
}
function startTablePreview(): void {
  setStageMotion(currentMotion() === 'full', motionDurations(motionMode()).beat);
  tableActive = true;
  if (tableDirector) {
    tableDirector.replay();
    return;
  }
  tableDirector = createTableDirector({
    stage: tableCommands,
    active: { get: () => tableActive, subscribe: (l) => (tableListeners.add(l), () => tableListeners.delete(l)) },
    table: { get: () => tableStore, subscribe: (l) => (tableListeners.add(l), () => tableListeners.delete(l)) },
    sequencer: { get: tableSeq.getState, subscribe: tableSeq.subscribe },
    ms: () => {
      const d = demoMs();
      return { beat: d.beat, banner: d.banner, stagger: d.stagger, shake: d.shake };
    },
    now: () => Date.now(),
    timer: {
      set: (run, ms) => {
        const id = setTimeout(run, ms);
        return () => clearTimeout(id);
      },
    },
    doc: document,
  });
}
function stopTablePreview(): void {
  tableActive = false;
  tableDirector?.stop();
  tableDirector = null;
}

const VIEWS: { view: StageView; label: string }[] = [
  { view: 'duel', label: 'Show the duel preview' },
  { view: 'table', label: 'Show the table preview' },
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
  const [mode, setMode] = useState<MotionMode>(demoMode);
  const clash = useSyncExternalStore(demo.subscribe, demo.getState);
  const tableState = useSyncExternalStore(tableSeq.subscribe, tableSeq.getState);
  const tableNow = useSyncExternalStore(
    (l) => (tableListeners.add(l), () => tableListeners.delete(l)),
    () => tableStore,
  );
  const running = stage.mode === '3d' && stage.state === 'running';

  const show = (next: StageView) => {
    setView(next);
    setActiveSlot(next === 'table' ? 'gallery-table' : `gallery-${slot}`);
    void startStage('gallery').then(() => {
      setStageArtCss(artCss);
      if (next !== 'table') stopTablePreview();
      if (next !== 'duel') stopDuelPreview();
      if (next === 'duel') startDuelPreview();
      else if (next === 'table') startTablePreview();
      else showStageView(next);
    });
  };
  const moveSlot = () => {
    const next = slot === 'a' ? 'b' : 'a';
    setSlot(next);
    setActiveSlot(`gallery-${next}`);
  };
  const pickMode = (next: MotionMode) => {
    demoMode = next;
    setMode(next);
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
        <p>Every 3D asset, still, for approval: the room, each piece and skin with its clash frames, and the props. The duel preview plays a round and the nine clashes; the table preview plays each step of a Liar's Table hand and its reveal. The calibration chart checks the palette.</p>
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
        <div className="px-actions" data-clash-demos data-clash-beat={clash.displayed ?? ''}>
          {DEMOS.map((d) => (
            <PixelButton key={d.label} disabled={view !== 'duel' || !running} onClick={() => playDemo(d)}>
              {d.label}
            </PixelButton>
          ))}
          <PixelButton disabled={view !== 'duel' || !running || !clash.playing} onClick={() => demo.skip()}>
            Skip
          </PixelButton>
        </div>
        <div className="px-actions" data-table-demos data-table-beat={tableState.beat?.kind ?? ''}>
          {TABLE_STEPS.map((t) => (
            <PixelButton key={t.label} disabled={view !== 'table' || !running} onClick={() => showTableStep(t)}>
              {t.label}
            </PixelButton>
          ))}
          <PixelButton disabled={view !== 'table' || !running} onClick={playReveal}>
            Play the reveal
          </PixelButton>
        </div>
        {view === 'table' ? <TableBoard table={tableNow} stage={tableState} onSkip={() => tableSeq.skip()} opponentName="RPS Tester 2" stageSlot="gallery-table" /> : null}
        <div className="px-actions">
          <PixelButton pressed={mode === 'normal'} onClick={() => pickMode('normal')}>
            Clash at normal speed
          </PixelButton>
          <PixelButton pressed={mode === 'instant'} onClick={() => pickMode('instant')}>
            Clash instantly
          </PixelButton>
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
          <ScoreRow label="Clash beat" value={clash.displayed ?? 'none'} />
          <ScoreRow label="Table beat" value={tableState.beat?.kind ?? 'none'} />
          <ScoreRow label="Stage tier" value={`${stage.tier}${stage.tierFixed ? ' (fixed)' : ''}`} />
          <ScoreRow label="Frame p95" value={stage.frameP95 === null ? 'not measured' : `${stage.frameP95.toFixed(1)} ms`} />
          <ScoreRow label="JS p95" value={stage.jsP95 === null ? 'not measured' : `${stage.jsP95.toFixed(2)} ms`} />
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
