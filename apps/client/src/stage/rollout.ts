// ADR 015, docs/threejs-immersion/05: which gameplay surfaces players see in 3D. Each flips to true only after the
// user approves its phase (the duel after Fase 4, the table after Fase 5); until then ?stage=3d is the only way in.
export const STAGE_ROLLOUT: Readonly<Record<'duel' | 'table', boolean>> = { duel: false, table: false };
