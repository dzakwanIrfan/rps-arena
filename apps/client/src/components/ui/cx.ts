// Joins class names, skipping falsy entries, so components can toggle modifiers inline.
export const cx = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(' ');
