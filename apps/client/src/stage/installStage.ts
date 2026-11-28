import { matchKey } from '@rps-arena/shared/types';
import { getAuthState, subscribeAuth } from '../ags/auth';
import { motionDurations, motionMode } from '../lib/motion';
import { getClashCue, getClashStage, subscribeClash } from '../match/clashSequencer';
import { seedFrom } from '../match/clashScript';
import { getMatchStore, subscribeMatch } from '../match/matchStore';
import { valueOf } from '../state/load';
import { player } from '../state/player';
import { getTableStage, subscribeTableStage } from '../table/tableSequencer';
import { getTableStore, subscribeTable } from '../table/tableStore';
import type { StageSurface } from './capability';
import { audio } from '../audio/audioManager';
import { setStageAudioClock, setStageMotion, setStagePointer, stageCommands, startStage, stopStage, tableCommands } from './controller';
import { createTableDirector } from './tableDirector';
import { createStageDirector, type StageMatchView } from './director';
import { currentMotion } from './env';
import { activeSlotElement, setActiveSlot } from './slots';
import { subscribeStage, getStage } from './stageStore';

// ADR 015: wires the stage to the signed-in app once, at module level like audio/installDirector.ts, so StrictMode's
// double effects can never install it twice. main.tsx calls it for the app only; the #__ui gallery drives the
// controller by hand. Until a surface is rolled out (stage/rollout.ts) the decision is flat without any probe, so
// three.js is never downloaded unless ?stage=3d (or the E2E override) asks for it.

let stop: (() => void) | null = null;

// The match as the stage may see it: whether the opponent chose, never what (doc 02 section 9.3). Their move and
// skin come in `result`, which exists only once the referee resolved the round, the same frame the DOM shows them.
// The Arena's 3D surface: the Liar's Table while a session on the table template is on, else the classic duel.
const surfaceNow = (): Exclude<StageSurface, 'gallery'> => {
  const s = getMatchStore();
  return s.match.phase === 'in_session' && s.referee.kind === 'table' ? 'table' : 'duel';
};

function matchView(): StageMatchView {
  const s = getMatchStore();
  const m = s.match;
  // A Liar's Table is no classic round: the table director has the stage.
  if (surfaceNow() === 'table') return { phase: 'table', key: null, myMove: null, opponentMoved: false, result: null };
  const key = m.phase === 'in_session' || m.phase === 'resolved' ? matchKey(m.sessionId, m.round) : null;
  let result: StageMatchView['result'] = null;
  if (m.phase === 'resolved' && key) {
    const auth = getAuthState();
    const me = auth.kind === 'signed-in' ? auth.session.userId : '';
    const opponent = Object.keys(m.result.moves).find((id) => id !== me);
    const mine = m.result.moves[me];
    const theirs = opponent ? m.result.moves[opponent] : undefined;
    if (mine && theirs) {
      result = { mine, theirs, mySkin: m.result.skins?.[me] ?? null, theirSkin: (opponent && m.result.skins?.[opponent]) || null, seed: seedFrom(key) };
    }
  }
  return { phase: m.phase, key, myMove: s.myMove, opponentMoved: s.opponentMoved, result };
}

function clashView() {
  const st = getClashStage();
  return { beat: st.beat, displayed: st.displayed, cue: getClashCue() };
}

const loadout = () => valueOf(player.get().inventory)?.loadout ?? {};

// Stage motion and the camera's beat, from the player's settings and the motion tokens (doc 02 section 4.2).
export function applyStageMotion(): void {
  setStageMotion(currentMotion() === 'full', motionDurations(motionMode()).beat);
}

// The player changed a stage setting (panels/StageSettingsCard.tsx). Calm applies at once and never restarts
// anything; switching the 3D stage on or off waits for the round to end, so the layout never jumps mid-round
// (doc 02 section 4.1).
let restartWhenIdle = false;
export function stageSettingsChanged(what: 'calm' | 'enabled'): void {
  applyStageMotion();
  if (what === 'calm' || getAuthState().kind !== 'signed-in') return;
  if (getMatchStore().match.phase === 'in_session') {
    restartWhenIdle = true;
    return;
  }
  stopStage();
  void startStage(surfaceNow());
}

export function installStage(): void {
  if (stop || typeof document === 'undefined') return;
  // Fase 6: the room hears the music (docs/threejs-immersion/03 section 9), read from the clock, never analysed.
  setStageAudioClock(() => audio.musicClock());
  let surface = surfaceNow();
  setActiveSlot(surface);
  let signedIn = false;
  const onAuth = () => {
    const now = getAuthState().kind === 'signed-in';
    if (now === signedIn) return;
    signedIn = now;
    if (now) void startStage(surface);
    else stopStage();
  };
  // Moving between the duel and the table docks the canvas into the other slot; the controller keeps the runtime when
  // both may draw in 3D (the table stays flat until its rollout).
  const unsubscribeSurface = subscribeMatch(() => {
    const next = surfaceNow();
    if (next === surface) return;
    surface = next;
    setActiveSlot(next);
    if (signedIn) void startStage(next);
  });
  const unsubscribe = subscribeAuth(onAuth);
  onAuth();

  const director = createStageDirector({
    stage: stageCommands,
    match: { get: matchView, subscribe: subscribeMatch },
    clash: { get: clashView, subscribe: subscribeClash },
    loadout: { get: loadout, subscribe: player.subscribe },
    reward: { get: () => player.get().reward, subscribe: player.subscribe },
    beatMs: () => motionDurations(motionMode()).beat,
    clashMs: () => {
      const d = motionDurations(motionMode());
      return { faceoff: d.faceoff, charge: d.charge, hitstop: d.hitstop, effect: d.effect, shake: d.shake };
    },
    doc: document,
  });

  const motion = () => motionDurations(motionMode());
  const tableDirector = createTableDirector({
    stage: tableCommands,
    active: { get: () => surfaceNow() === 'table', subscribe: subscribeMatch },
    table: { get: getTableStore, subscribe: subscribeTable },
    sequencer: { get: getTableStage, subscribe: subscribeTableStage },
    ms: () => {
      const d = motion();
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

  const unsubscribeIdle = subscribeMatch(() => {
    if (!restartWhenIdle || getMatchStore().match.phase === 'in_session') return;
    restartWhenIdle = false;
    stopStage();
    void startStage(surfaceNow());
  });

  // When the runtime comes up (or back after a context loss), give it the motion setting and the current round.
  let wasRunning = false;
  const unsubscribeStage = subscribeStage(() => {
    const running = getStage().mode === '3d' && getStage().state === 'running';
    if (running && !wasRunning) {
      applyStageMotion();
      director.replay();
      tableDirector.replay();
    }
    wasRunning = running;
  });

  // Mouse parallax (Full only, doc 02 section 5.3): the pointer over the stage slot, -1..1; touch never counts.
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const slot = activeSlotElement();
    const r = slot?.getBoundingClientRect();
    if (!r || r.width === 0 || !(e.target as Element | null)?.closest?.('.arena')) {
      setStagePointer(null);
      return;
    }
    const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    setStagePointer([nx, ny]);
  };
  document.addEventListener('pointermove', onPointer, { passive: true });

  stop = () => {
    unsubscribe();
    unsubscribeStage();
    unsubscribeIdle();
    unsubscribeSurface();
    setStageAudioClock(null);
    director.stop();
    tableDirector.stop();
    document.removeEventListener('pointermove', onPointer);
    stopStage();
  };
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stop?.();
    stop = null;
  });
}
