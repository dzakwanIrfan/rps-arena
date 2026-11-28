import type { Move } from '@rps-arena/shared/types';
import type { ClashBeat, ClashKind, ClashScript, ClashWinner } from '../match/clashScript';
import { duelShot, duelSpotlight, SHOTS, type ShotName } from './camera/shots';
import { clashLean, clashShot, PUNCH_DEGREES, TRAUMA } from './choreo/clash3d';

// ADR 015, docs/threejs-immersion/02 sections 6-8: the one place that maps what happens in a classic duel to the
// stage, the way audio/director.ts maps it to sound. It only listens: to the match store, to the clash sequencer
// (match/clashSequencer.ts), to the player's own loadout, and to hover and focus on the move buttons (the DOM stays
// the only place that takes input).
//
// SECURITY: before the referee resolves the round the match view has no field for the opponent's move or skin; the
// stage only knows THAT they chose, so their card is a face-down card back (doc 02 section 9.3). The result (both
// moves and skins) arrives with `resolved`, exactly when the DOM shows it (ADR 006).

export type Spotlight = 'you' | 'them' | 'none';

export interface DuelStage {
  spotlight: Spotlight;
  myCard: boolean;
  theirCard: boolean;
  // The move under the mouse or the keyboard focus, before you choose: it rises from your side of the table.
  hover: Move | null;
  myMove: Move | null;
  // Your own skins per move (the loadout); never the opponent's.
  loadout: Partial<Record<Move, string>>;
}

// What the referee decided, from this player's side; present only once the round is resolved.
export interface StageResult {
  mine: Move;
  theirs: Move;
  mySkin: string | null;
  theirSkin: string | null;
  seed: number;
}

export interface StageMatchView {
  phase: string;
  // "<sessionId>#<round>" while a round is on (in_session or resolved), else null.
  key: string | null;
  myMove: Move | null;
  opponentMoved: boolean;
  result?: StageResult | null;
}

// The clash to play (Fase 4): who, what, and how far into the script the picture is.
export interface ClashStage extends StageResult {
  key: string;
  kind: ClashKind;
  winner: ClashWinner;
  script: ClashScript;
  // Time since the result, at the beat now on screen; the runtime animates on from here until the next beat.
  atMs: number;
  // The final still frame (the end, a Skip, or a clash nobody watched).
  done: boolean;
  // The win's coins were really credited (the wallet grew, state/player.ts): a coin lands on your side (R-38).
  coin: boolean;
}

export interface StageImpulse {
  punchDegrees: number;
  holdMs: number;
  backMs: number;
  trauma: number;
  shakeMs: number;
}

export interface StageCommands {
  show(view: 'duel' | null): void;
  setShot(name: ShotName, ms: number, lean?: number): void;
  setDuel(state: DuelStage): void;
  setClash(state: ClashStage | null): void;
  impulse(i: StageImpulse): void;
}

// The clash sequencer's state and cue, as audio/director.ts reads them.
export interface StageClashView {
  beat: ClashBeat | null;
  displayed: string | null;
  cue: { key: string; kind: ClashKind; winner: ClashWinner; script: ClashScript | null; skipped: boolean } | null;
}

type Subscribe = (listener: () => void) => () => void;

export interface StageDirectorDeps {
  stage: StageCommands;
  match: { get(): StageMatchView; subscribe: Subscribe };
  clash: { get(): StageClashView; subscribe: Subscribe };
  loadout: { get(): Partial<Record<Move, string>>; subscribe: Subscribe };
  // The player's reward for a round, as audio/director.ts reads it; only 'received' shows a coin.
  reward: { get(): { matchKey: string; status: string } | null; subscribe: Subscribe };
  // How long a camera move takes (--dur-beat); 0 with reduced motion or ?motion=instant, which makes every move a cut.
  beatMs(): number;
  // The clash's own durations, for its camera moves and impulses (--dur-faceoff, --dur-charge, --dur-hitstop,
  // --dur-effect, --shake-dur); 0 with reduced motion.
  clashMs(): { faceoff: number; charge: number; hitstop: number; effect: number; shake: number };
  doc: { addEventListener(type: string, fn: (e: Event) => void): void; removeEventListener(type: string, fn: (e: Event) => void): void } | null;
}

const MOVES: readonly Move[] = ['rock', 'paper', 'scissors'];

// The move a button stands for: its data-move, or its label text (the E2E contract keeps the label lowercase).
export function moveOfButton(el: Element | null): Move | null {
  const button = el?.closest?.('.move-button');
  if (!button) return null;
  const named = button.getAttribute('data-move') ?? button.querySelector('.move-button__label')?.textContent?.trim() ?? '';
  return (MOVES as readonly string[]).includes(named) ? (named as Move) : null;
}

export interface StageDirector {
  stop(): void;
  // Sends the current state again, with cuts: for a runtime that came up (or back) in the middle of a round.
  replay(): void;
}

export function createStageDirector(deps: StageDirectorDeps): StageDirector {
  const { stage } = deps;
  let roundKey: string | null = null;
  let showing = false;
  let hover: Move | null = null;
  let lastShot: string | null = null;
  let replaying = false;
  let clashKey: string | null = null;
  let clashBeat: string | null = null;
  let impulseFor: string | null = null;

  const shoot = (shot: ShotName, ms: number, lean = 0) => {
    const key = `${shot}|${lean}`;
    if (key === lastShot) return;
    stage.setShot(shot, replaying ? 0 : ms, lean);
    lastShot = key;
  };
  const ensureShown = () => {
    if (showing) return;
    stage.show('duel');
    showing = true;
  };

  const playClash = (m: StageMatchView): boolean => {
    const c = deps.clash.get();
    if (m.phase !== 'resolved' || !m.result || !c.cue?.script || c.cue.key !== m.key) return false;
    ensureShown();
    const { cue } = c;
    const script = cue.script!;
    const done = c.displayed === 'done' || cue.skipped;
    const beat = done ? 'done' : (c.beat?.kind ?? null);
    if (beat === null) return true;
    if (clashKey !== cue.key) {
      clashKey = cue.key;
      clashBeat = null;
    }
    // A clash that ends on its own eases into the last shot; a Skip (or one nobody watched) cuts to it. Each move
    // takes its beat's own length (doc 02 section 6.1): the faceoff, the charge (the impact holds the charge's
    // framing), then one beat back out.
    const natural = clashBeat === 'reward';
    const r = deps.reward.get();
    const coin = cue.winner === 'you' && r?.matchKey === cue.key && r.status === 'received';
    stage.setClash({ ...m.result, key: cue.key, kind: cue.kind, winner: cue.winner, script, atMs: done ? script.totalMs : (c.beat?.atMs ?? 0), done, coin });
    const ms = deps.clashMs();
    const shot = clashShot(beat as never);
    const moveMs = shot === 'clash_faceoff' ? ms.faceoff : shot === 'clash_charge' || shot === 'clash_impact' ? ms.charge : deps.beatMs();
    shoot(shot, done && !natural ? 0 : moveMs, clashLean(beat as never, cue.winner, SHOTS[shot].width));
    // The impact: one FOV punch and (except a seal) one shake per round, none with reduced motion.
    if (beat === 'impact' && impulseFor !== cue.key && ms.hitstop > 0) {
      impulseFor = cue.key;
      stage.impulse({ punchDegrees: PUNCH_DEGREES, holdMs: ms.hitstop, backMs: ms.effect, trauma: TRAUMA[cue.kind], shakeMs: ms.shake });
    }
    clashBeat = beat;
    return true;
  };

  const update = () => {
    const m = deps.match.get();
    if (playClash(m)) return;
    const inRound = m.phase === 'in_session' && m.key !== null;
    if (!inRound) {
      if (showing && m.phase !== 'resolved') {
        stage.setClash(null);
        stage.show(null);
        showing = false;
      }
      if (m.phase !== 'resolved') {
        roundKey = null;
        lastShot = null;
      }
      hover = null;
      return;
    }
    ensureShown();
    const fresh = m.key !== roundKey;
    if (fresh) stage.setClash(null);
    roundKey = m.key;
    const myMove = m.myMove !== null;
    // Once you chose, the hover preview is gone: the piece has become your face-down card.
    if (myMove) hover = null;
    // A new round cuts to the establishing shot; everything after it is a move of one beat.
    shoot(duelShot({ fresh, myMove, opponentMoved: m.opponentMoved }), fresh ? 0 : deps.beatMs());
    stage.setDuel({ spotlight: duelSpotlight({ myMove, opponentMoved: m.opponentMoved }), myCard: myMove, theirCard: m.opponentMoved, hover, myMove: m.myMove, loadout: deps.loadout.get() });
  };

  const onEnter = (e: Event) => {
    if (e.type === 'pointerover' && (e as PointerEvent).pointerType !== 'mouse') return;
    const move = moveOfButton(e.target as Element | null);
    if (!move || move === hover || deps.match.get().myMove || deps.match.get().phase !== 'in_session') return;
    hover = move;
    update();
  };
  const onLeave = (e: Event) => {
    const from = moveOfButton(e.target as Element | null);
    const to = moveOfButton(((e as FocusEvent | PointerEvent).relatedTarget as Element | null) ?? null);
    if (!from || from !== hover || to === hover) return;
    hover = to;
    update();
  };

  const stops = [deps.match.subscribe(update), deps.clash.subscribe(update), deps.loadout.subscribe(update), deps.reward.subscribe(update)];
  for (const t of ['pointerover', 'focusin']) deps.doc?.addEventListener(t, onEnter);
  for (const t of ['pointerout', 'focusout']) deps.doc?.addEventListener(t, onLeave);
  update();
  return {
    stop() {
      for (const stop of stops) stop();
      for (const t of ['pointerover', 'focusin']) deps.doc?.removeEventListener(t, onEnter);
      for (const t of ['pointerout', 'focusout']) deps.doc?.removeEventListener(t, onLeave);
      if (showing) stage.show(null);
    },
    replay() {
      showing = false;
      lastShot = null;
      clashKey = null;
      replaying = true;
      update();
      replaying = false;
    },
  };
}
