import type { Friend } from '../ags/lobby';

// A user ID is 32 lowercase hex characters. Checked here for a message next to the field (UX-11); ags/lobby.ts still
// checks again before sending, as the guard.
export function friendIdProblem(raw: string): string | null {
  const id = raw.trim().toLowerCase();
  if (!id) return null;
  if (!/^[0-9a-f]{32}$/.test(id)) return 'That is not a user ID: it has 32 characters, 0-9 and a-f. Copy it from your friend’s Account screen.';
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
