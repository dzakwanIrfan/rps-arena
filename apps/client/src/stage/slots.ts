// ADR 015, docs/threejs-immersion/02 section 1: the DOM elements the one canvas can be docked into. Slots register
// through a callback ref (StageSlot.tsx), never through an effect that starts something, so StrictMode is safe.

const slots = new Map<string, HTMLElement>();
let active: string | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

export function registerSlot(name: string, el: HTMLElement | null): void {
  const before = slots.get(name) ?? null;
  if (el) slots.set(name, el);
  else slots.delete(name);
  if (name === active && before !== el) emit();
}

export function setActiveSlot(name: string | null): void {
  if (name === active) return;
  active = name;
  emit();
}

export const activeSlotName = (): string | null => active;

// The element the canvas belongs in now: the active slot, when it is mounted.
export const activeSlotElement = (): HTMLElement | null => (active ? (slots.get(active) ?? null) : null);

export function subscribeSlots(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
