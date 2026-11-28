import type { Move } from '@rps-arena/shared/types';
import { duelShot, duelSpotlight, type ShotName } from './camera/shots';

// ADR 015, docs/threejs-immersion/02 sections 6-8: the one place that maps what happens in a classic duel to the
// stage, the way audio/director.ts maps it to sound. It only listens: to the match store, to the player's own
// loadout, and to hover and focus on the move buttons (the DOM stays the only place that takes input).
//
// SECURITY: the match view has no field for the opponent's move or skin. Before the referee resolves the round the
// stage only knows THAT they chose, so their card is a face-down card back and nothing else (doc 02 section 9.3).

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

export interface StageMatchView {
  phase: string;
  // "<sessionId>#<round>" while a round is on, else null.
  key: string | null;
  myMove: Move | null;
  opponentMoved: boolean;
}

export interface StageCommands {
  show(view: 'duel' | null): void;
  setShot(name: ShotName, ms: number): void;
  setDuel(state: DuelStage): void;
}

type Subscribe = (listener: () => void) => () => void;

export interface StageDirectorDeps {
  stage: StageCommands;
  match: { get(): StageMatchView; subscribe: Subscribe };
  loadout: { get(): Partial<Record<Move, string>>; subscribe: Subscribe };
  // How long a camera move takes (--dur-beat); 0 with reduced motion or ?motion=instant, which makes every move a cut.
  beatMs(): number;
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
  let lastShot: ShotName | null = null;
  let replaying = false;

  const update = () => {
    const m = deps.match.get();
    const inRound = m.phase === 'in_session' && m.key !== null;
    if (!inRound) {
      if (showing) stage.show(null);
      showing = false;
      roundKey = null;
      hover = null;
      lastShot = null;
      return;
    }
    if (!showing) {
      stage.show('duel');
      showing = true;
    }
    const fresh = m.key !== roundKey;
    roundKey = m.key;
    const myMove = m.myMove !== null;
    // Once you chose, the hover preview is gone: the piece has become your face-down card.
    if (myMove) hover = null;
    const shot = duelShot({ fresh, myMove, opponentMoved: m.opponentMoved });
    if (shot !== lastShot) {
      // A new round cuts to the establishing shot; everything after it is a move of one beat.
      stage.setShot(shot, fresh || replaying ? 0 : deps.beatMs());
      lastShot = shot;
    }
    stage.setDuel({ spotlight: duelSpotlight({ myMove, opponentMoved: m.opponentMoved }), myCard: myMove, theirCard: m.opponentMoved, hover, myMove: m.myMove, loadout: deps.loadout.get() });
  };

  const onEnter = (e: Event) => {
    if (e.type === 'pointerover' && (e as PointerEvent).pointerType !== 'mouse') return;
    const move = moveOfButton(e.target as Element | null);
    if (!move || move === hover || deps.match.get().myMove) return;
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

  const stops = [deps.match.subscribe(update), deps.loadout.subscribe(update)];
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
      replaying = true;
      update();
      replaying = false;
    },
  };
}
