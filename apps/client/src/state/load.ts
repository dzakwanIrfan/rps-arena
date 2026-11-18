// The state of one async read, shared by every screen (replaces three hand-written copies, D-09 in UX_AUDIT.md).
export type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; message: string };

export const LOADING = { kind: 'loading' } as const;

export const valueOf = <T>(load: Load<T>): T | null => (load.kind === 'ready' ? load.value : null);
