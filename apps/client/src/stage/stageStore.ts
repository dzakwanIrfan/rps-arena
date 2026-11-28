import { useSyncExternalStore } from 'react';
import type { StageMode, StageMotion, StageReason } from './capability';
import type { Tier } from './tier';

// ADR 015: what the stage is doing right now, for the Arena's data-stage attributes, the Debug Drawer, and the
// gallery card. The controller (stage/controller.ts) is its only writer.

export type StageState = 'off' | 'loading' | 'running' | 'paused' | 'lost';

export interface StageSnapshot {
  mode: StageMode;
  reason: StageReason;
  state: StageState;
  tier: Tier;
  // The tier is fixed (a forced stage, or pinned from the gallery) rather than adapting (doc 04 section 3).
  tierFixed: boolean;
  // p95 of the frame interval and of the JS work per frame, in ms, over the last 120 drawn frames; null before.
  frameP95: number | null;
  jsP95: number | null;
  motion: StageMotion;
  // The G-buffer size and buffer pixels per art pixel, "190×72 @4"; empty before the first resize.
  artSize: string;
  frames: number;
  drawCalls: number;
  geometries: number;
  textures: number;
  programs: number;
  losses: number;
  // compileAsync time when the runtime started, in ms; null before.
  warmupMs: number | null;
  renderer: string;
  // The slot the canvas is docked in (stage/slots.ts), or null.
  slot: string | null;
  // The camera (docs/threejs-immersion/02 section 9.1): the shot on screen, how it got there, and whether it moves.
  shot: string;
  transition: 'cut' | 'spring' | 'none';
  busy: boolean;
}

export const INITIAL_STAGE: StageSnapshot = {
  mode: 'flat',
  reason: 'pending',
  state: 'off',
  tier: 'medium',
  tierFixed: false,
  frameP95: null,
  jsP95: null,
  motion: 'full',
  artSize: '',
  frames: 0,
  drawCalls: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
  losses: 0,
  warmupMs: null,
  renderer: '',
  slot: null,
  shot: '',
  transition: 'none',
  busy: false,
};

let snapshot: StageSnapshot = INITIAL_STAGE;
const listeners = new Set<() => void>();

export const getStage = (): StageSnapshot => snapshot;

export function setStage(patch: Partial<StageSnapshot>): void {
  const next = { ...snapshot, ...patch };
  if ((Object.keys(next) as (keyof StageSnapshot)[]).every((k) => next[k] === snapshot[k])) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

export function resetStage(patch: Partial<StageSnapshot> = {}): void {
  snapshot = { ...INITIAL_STAGE, ...patch };
  for (const listener of listeners) listener();
}

export function subscribeStage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useStage = (): StageSnapshot => useSyncExternalStore(subscribeStage, getStage, getStage);
