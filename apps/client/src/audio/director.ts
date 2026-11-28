import type { Move } from '@rps-arena/shared/types';
import type { ClashBeat, ClashScript } from '../match/clashScript';
import type { ClashCue } from '../match/clashSequencer';
import type { RematchKind } from '../match/rematchControl';
import type { PlayOptions } from './audioManager';
import type { CueId } from './cues';
import type { MusicLayer } from './music';

// ADR 014, doc 04 section 4: the one place that maps what happens in the game to a sound. It only listens: to the
// match store, the clash sequencer, the player's reward, the sign-in state, and clicks and hovers on the page. Audio
// follows the picture: a clash cue plays when its beat shows, so a small delay sounds like "sound a touch late",
// never "sound ahead of the picture". Errors make no sound (doc 04 section 1.3).
//
// Built from injected views so every row of the table is a unit test (director.test.ts); installDirector.ts wires the
// real stores at module level, which keeps it safe under StrictMode.

// One timed cue of a clash script.
type ScriptCue = ClashScript['cues'][number];
type Unsubscribe = () => void;
type Subscribe = (listener: () => void) => Unsubscribe;

export interface DirectorAudio {
  play(id: CueId, options?: PlayOptions): boolean;
  duck(db: number, ms: number): void;
  startMusic(): boolean;
  setLayer(layer: MusicLayer, on: boolean): void;
  stopMusic(): void;
  musicReady(): boolean;
  subscribe: Subscribe;
}

export interface MatchView {
  phase: string;
  // "<sessionId>#<round>" while a round is on (in_session or resolved), else null.
  key: string | null;
  myMove: Move | null;
  opponentMoved: boolean;
  rematch: RematchKind;
}

export interface ClashView {
  beat: ClashBeat | null;
  displayed: string | null;
  blocked: boolean;
}

export interface DirectorDeps {
  audio: DirectorAudio;
  match: { get(): MatchView; subscribe: Subscribe };
  clash: { stage(): ClashView; cue(): ClashCue | null; subscribe: Subscribe };
  reward: { get(): { matchKey: string; status: string } | null; subscribe: Subscribe };
  signedIn: { get(): boolean; subscribe: Subscribe };
  doc: { addEventListener(type: string, fn: (e: Event) => void): void; removeEventListener(type: string, fn: (e: Event) => void): void } | null;
  now(): number;
  setTimer(task: () => void, ms: number): unknown;
}

// Gaps from doc 04 section 4: the second card turns a stagger after the first; the hover is rate limited.
const CARD_STAGGER_MS = 60;
const HOVER_EVERY_MS = 70;
// The clash duck: -9 dB from the reveal until 600 ms into the verdict (doc 04 section 4, under the table).
const CLASH_DUCK_DB = -9;
const AFTER_VERDICT_MS = 600;
const FACEOFF_SOFT_DB = -16;
const STINGERS: ReadonlySet<string> = new Set(['win-stinger', 'lose-stinger', 'draw-stinger']);
const CLOSED: ReadonlySet<RematchKind> = new Set(['declined', 'expired', 'left']);

export function createDirector(deps: DirectorDeps): () => void {
  const { audio } = deps;

  // ---- The clash ----
  let clashKey: string | null = null;
  let played = new Set<number>();
  let stingerPlayed = false;

  const fire = (c: ScriptCue, cue: ClashCue) => {
    switch (c.cue) {
      case 'hyoshigi-double':
        audio.play('hyoshigi-double', { levelDb: FACEOFF_SOFT_DB });
        return;
      case 'card-flip':
        audio.play('card-flip');
        deps.setTimer(() => audio.play('card-flip'), CARD_STAGGER_MS);
        return;
      case 'taiko-riser': {
        audio.play('taiko-riser');
        const verdictAt = cue.script?.beats.find((b) => b.kind === 'verdict')?.atMs ?? c.atMs;
        audio.duck(CLASH_DUCK_DB, Math.max(0, verdictAt + AFTER_VERDICT_MS - c.atMs));
        return;
      }
      case 'charge-whoosh':
        audio.play('charge-whoosh', cue.kind === 'seal' ? { variant: 'seal' } : undefined);
        return;
      case 'clash-deflect':
        audio.play('clash-deflect', { variant: cue.material ?? 'scissors' });
        return;
      default:
        if (STINGERS.has(c.cue)) stingerPlayed = true;
        audio.play(c.cue);
    }
  };

  const stinger = (cue: ClashCue): CueId => (cue.winner === 'you' ? 'win-stinger' : cue.winner === 'them' ? 'lose-stinger' : 'draw-stinger');

  const onClash = () => {
    const cue = deps.clash.cue();
    if (!cue) {
      clashKey = null;
      offerRin();
      return;
    }
    if (cue.key !== clashKey) {
      clashKey = cue.key;
      played = new Set();
      stingerPlayed = false;
    }
    const stage = deps.clash.stage();
    if (stage.beat && cue.script && !cue.skipped) {
      // Everything due by the beat now on screen; zero-length beats (reduced motion) are not announced, so their
      // cues catch up here.
      const reach = stage.beat.atMs;
      cue.script.cues.forEach((c, i) => {
        if (played.has(i) || c.atMs > reach) return;
        played.add(i);
        fire(c, cue);
      });
    } else if (stage.displayed === 'done') {
      // The end, a Skip, or a clash nobody watched: what has not played yet is dropped, and the verdict is heard.
      if (cue.script) cue.script.cues.forEach((_, i) => played.add(i));
      if (!stingerPlayed) {
        stingerPlayed = true;
        audio.play(stinger(cue));
      }
    }
    offerRin();
  };

  // ---- The match ----
  let roundKey: string | null = null;
  let duelLayer = false;
  let hadMove = false;
  let opponentReady = false;
  let rematch: RematchKind = 'none';
  let rinWaiting = false;

  // The rematch offer is heard once it is on screen: after the clash has played or been skipped (doc 02 section 8.2).
  // Effects are not faded in a background tab, so the bell reaches a player who is elsewhere.
  const offerRin = () => {
    if (!rinWaiting || deps.clash.stage().blocked) return;
    rinWaiting = false;
    audio.play('rematch-rin');
  };

  const onMatch = () => {
    const m = deps.match.get();
    if (m.phase === 'in_session' && m.key !== null && m.key !== roundKey) {
      roundKey = m.key;
      hadMove = false;
      opponentReady = false;
      audio.play('hyoshigi-double');
    }
    const wantDuel = m.phase === 'in_session';
    if (wantDuel !== duelLayer) {
      duelLayer = wantDuel;
      audio.setLayer('duel', wantDuel);
    }
    if (m.phase === 'in_session') {
      if (m.myMove && !hadMove) audio.play('move-lock');
      if (m.opponentMoved && !opponentReady) audio.play('opponent-ready');
    }
    hadMove = m.myMove !== null;
    opponentReady = m.opponentMoved;

    if (m.rematch !== rematch) {
      if (m.rematch === 'incoming') rinWaiting = true;
      else rinWaiting = false;
      if (CLOSED.has(m.rematch)) audio.play('rematch-closed');
      rematch = m.rematch;
    }
    offerRin();
  };

  // ---- The reward ----
  let rewardKey: string | null = null;
  const onReward = () => {
    const r = deps.reward.get();
    if (!r || r.status !== 'received' || r.matchKey === rewardKey) return;
    rewardKey = r.matchKey;
    audio.play('coin-chime');
  };

  // ---- The music: after sign-in, once baked; never on the title screen ----
  let musicOn = false;
  const onSession = () => {
    const signedIn = deps.signedIn.get();
    if (signedIn && !musicOn && audio.musicReady()) {
      musicOn = true;
      audio.startMusic();
    } else if (!signedIn && musicOn) {
      musicOn = false;
      audio.stopMusic();
    }
  };

  // ---- Clicks and hovers, delegated from the document ----
  let lastHover = -Infinity;
  const onClick = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.('.px-btn, .move-button');
    if (!el || el.closest('[data-sfx="none"]')) return;
    audio.play('ui-click');
  };
  const onPointerOver = (e: Event) => {
    if ((e as PointerEvent).pointerType !== 'mouse') return;
    const el = (e.target as Element | null)?.closest?.('[data-sfx="hover"]');
    if (!el) return;
    // Only on entering the control, not when the pointer moves between its children.
    const from = (e as PointerEvent).relatedTarget as Node | null;
    if (from && el.contains(from)) return;
    const now = deps.now();
    if (now - lastHover < HOVER_EVERY_MS) return;
    lastHover = now;
    audio.play('ui-hover');
  };

  const stops = [
    deps.match.subscribe(onMatch),
    deps.clash.subscribe(onClash),
    deps.reward.subscribe(onReward),
    deps.signedIn.subscribe(onSession),
    audio.subscribe(onSession),
  ];
  deps.doc?.addEventListener('click', onClick);
  deps.doc?.addEventListener('pointerover', onPointerOver);
  // Start from what is already true, without replaying it: a reload into a running duel is not a new round.
  const first = deps.match.get();
  roundKey = first.key;
  hadMove = first.myMove !== null;
  opponentReady = first.opponentMoved;
  rematch = first.rematch;
  duelLayer = first.phase === 'in_session';
  if (duelLayer) audio.setLayer('duel', true);
  rewardKey = deps.reward.get()?.matchKey ?? null;
  clashKey = deps.clash.cue()?.key ?? null;
  stingerPlayed = true;
  onSession();

  return () => {
    for (const stop of stops) stop();
    deps.doc?.removeEventListener('click', onClick);
    deps.doc?.removeEventListener('pointerover', onPointerOver);
  };
}
