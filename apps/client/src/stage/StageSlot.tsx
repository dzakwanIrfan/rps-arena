import { useCallback } from 'react';
import { cx } from '../components/ui/cx';
import { registerSlot } from './slots';
import { useStage } from './stageStore';

// ADR 015: an empty element the stage canvas is docked into (docs/threejs-immersion/02 section 1). Decorative: the
// DOM around it says everything in words, so it is hidden from assistive tech and never takes a click.
export function useStageSlot(name: string): (el: HTMLDivElement | null) => void {
  return useCallback((el: HTMLDivElement | null) => registerSlot(name, el), [name]);
}

export function StageSlot({ name, className }: { name: string; className?: string }) {
  const ref = useStageSlot(name);
  const stage = useStage();
  const here = stage.slot === name;
  return (
    <div
      ref={ref}
      className={cx('stage-slot', className)}
      data-stage-slot={name}
      data-stage-state={here ? stage.state : 'off'}
      data-stage-shot={here ? stage.shot : ''}
      data-stage-transition={here ? stage.transition : 'none'}
      data-stage-busy={here && stage.busy ? 'true' : 'false'}
      aria-hidden="true"
    />
  );
}
