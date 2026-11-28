import { parseFriendInput } from '@rps-arena/shared/profile';
import type { Friend } from '../ags/lobby';

// What the player typed: a friend code (8 letters and digits, ADR 011) or a user ID (32 hex characters). Checked here
// for a message next to the field (UX-11); ags/lobby.ts still checks the user ID again before sending, as the guard.
export function friendIdProblem(raw: string): string | null {
  if (!raw.trim()) return null;
  if (!parseFriendInput(raw)) return 'Enter a friend code (8 letters and digits, like DKBC11RU) or a 32-character user ID. Both are on your friend’s Account screen.';
  return null;
}

const ACTIVITY: Record<string, string> = { menu: 'in the menu', queue: 'in the queue', match: 'in a match' };

// Readable presence (UX-20). The activity words menu and queue stay in the text: the E2E scripts look for them.
export function presenceText(friend: Friend): string {
  if (!friend.presence) return 'Presence unknown';
  const { availability, activity } = friend.presence;
  const state = availability ? availability.charAt(0).toUpperCase() + availability.slice(1) : 'Unknown';
  if (availability === 'offline' || !activity) return state;
  return `${state}, ${ACTIVITY[activity] ?? activity}`;
}
