import { matchKey } from '@rps-arena/shared/types';
import { getAuthState, subscribeAuth } from '../ags/auth';
import { getClashCue, getClashStage, subscribeClash } from '../match/clashSequencer';
import { currentRematch, getMatchStore, subscribeMatch } from '../match/matchStore';
import { player } from '../state/player';
import { audio } from './audioManager';
import { createDirector, type MatchView } from './director';
import { BARS, MUSIC_LAYERS } from './music';

// ADR 014: wires the director (director.ts) to the real stores, once, at module level like state/player.ts, so
// StrictMode's double effects can never install it twice. main.tsx calls it for the app only: the #__ui gallery and
// its Sound board play sounds by hand.

const MUSIC_BARS = BARS * MUSIC_LAYERS.length;

function matchView(): MatchView {
  const s = getMatchStore();
  const m = s.match;
  return {
    phase: m.phase,
    key: m.phase === 'in_session' || m.phase === 'resolved' ? matchKey(m.sessionId, m.round) : null,
    myMove: s.myMove,
    opponentMoved: s.opponentMoved,
    rematch: currentRematch(s).kind,
  };
}

let stop: (() => void) | null = null;

export function installDirector(): void {
  if (stop || typeof document === 'undefined') return;
  stop = createDirector({
    audio: {
      play: (id, options) => audio.play(id, options),
      duck: (db, ms) => audio.duck(db, ms),
      startMusic: () => audio.startMusic(),
      setLayer: (layer, on) => audio.setLayer(layer, on),
      stopMusic: () => audio.stopMusic(),
      musicReady: () => audio.snapshot().musicBars >= MUSIC_BARS,
      subscribe: (listener) => audio.subscribe(listener),
    },
    match: { get: matchView, subscribe: subscribeMatch },
    clash: {
      stage: () => {
        const st = getClashStage();
        return { beat: st.beat, displayed: st.displayed, blocked: st.blocked };
      },
      cue: getClashCue,
      subscribe: subscribeClash,
    },
    reward: { get: () => player.get().reward, subscribe: player.subscribe },
    signedIn: { get: () => getAuthState().kind === 'signed-in', subscribe: subscribeAuth },
    doc: document,
    now: () => performance.now(),
    setTimer: (task, ms) => setTimeout(task, ms),
  });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stop?.();
    stop = null;
  });
}
