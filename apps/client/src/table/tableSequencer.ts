import type { TableView } from '../ags/liarsTable';
import { createSequencer, useSequencer, type SequencerState } from '../components/game/sequencer';
import { motionDurations, motionMode } from '../lib/motion';
import { beatsBetween, type TableBeat, type TableSnapshot } from './tableBeats';
import { getTableStore, subscribeTable } from './tableStore';

// The Liar's Table presentation queue (ADR 010). It follows the table store and turns every accepted view into beats;
// it never writes to the store. The store keeps deciding which controls exist (tableStep); this only decides what the
// board shows now and whether new controls wait for a blocking beat.

export type TableStage = SequencerState<TableSnapshot | null, TableBeat>;

const chipsOf = (view: TableView): [number, number] => [view.seats[0]?.chips ?? 0, view.seats[1]?.chips ?? 0];
const snapshotOf = (view: TableView | null): TableSnapshot | null => (view ? { view, chips: chipsOf(view) } : null);

// Less than this left in the phase: show the table as it is now, so watching a reveal never costs the decision.
const FLUSH_BEFORE_DEADLINE_MS = 5_000;

const sequencer = createSequencer<TableSnapshot | null, TableBeat>(null, {
  shouldFlush: () => {
    const view = getTableStore().view;
    return view?.status === 'ACTIVE' && view.phaseDeadline !== null && view.phaseDeadline - Date.now() < FLUSH_BEFORE_DEADLINE_MS;
  },
});

// The view the queue has already turned into beats (not necessarily on screen yet).
let target: TableView | null = null;
let session: string | null = null;

subscribeTable(() => {
  const { sessionId, view } = getTableStore();
  if (sessionId !== session) {
    session = sessionId;
    target = view;
    sequencer.reset(snapshotOf(view));
    return;
  }
  if (!view || view === target) return;
  const beats = beatsBetween(target, view, motionDurations(motionMode()));
  target = view;
  sequencer.push(beats, snapshotOf(view));
});

export const skipBeats = (): void => sequencer.skip();

export const useTableStage = (): TableStage => useSequencer(sequencer);

// ADR 015 (docs/threejs-immersion/05 Fase 5): the 3D stage follows the same queue as the board, without React.
export const getTableStage = (): TableStage => sequencer.getState();
export const subscribeTableStage = (listener: () => void): (() => void) => sequencer.subscribe(listener);
