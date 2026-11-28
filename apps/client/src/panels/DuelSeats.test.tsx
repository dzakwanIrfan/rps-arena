import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DuelSeats, duelSeatStatus } from './DuelSeats';

const base = { myMove: null, opponentMoved: false, opponent: 'present' as const, connecting: false };

describe('duelSeatStatus', () => {
  it('spotlights you until you pick, then the opponent until they do', () => {
    expect(duelSeatStatus('you', base)).toEqual({ state: 'acting', label: 'Your move', spotlight: true });
    expect(duelSeatStatus('them', { ...base, opponent: 'disconnected' })).toEqual({ state: 'absent', label: 'Disconnected', spotlight: false });
    expect(duelSeatStatus('them', base)).toMatchObject({ label: 'Thinking', spotlight: false });
    const picked = { ...base, myMove: 'rock' as const };
    expect(duelSeatStatus('you', picked)).toMatchObject({ label: 'Ready', spotlight: false });
    expect(duelSeatStatus('them', picked)).toMatchObject({ label: 'Thinking', spotlight: true });
    expect(duelSeatStatus('them', { ...picked, opponentMoved: true })).toMatchObject({ label: 'Ready', spotlight: false });
  });

  it('says when nobody can pick yet, and when the opponent is gone', () => {
    expect(duelSeatStatus('you', { ...base, connecting: true })).toMatchObject({ label: 'Connecting', spotlight: false });
    expect(duelSeatStatus('them', { ...base, opponent: 'left' })).toMatchObject({ label: 'Left' });
    expect(duelSeatStatus('them', { ...base, opponent: 'invited' })).toMatchObject({ label: 'Not joined yet' });
  });
});

describe('DuelSeats', () => {
  it('never names or skins the opponent pick before the referee decides', () => {
    const html = renderToString(<DuelSeats opponentName="RPS Tester 2" opponent="present" myMove="scissors" mySkin="skin-scissors-garden" opponentMoved connecting={false} />);
    const theirs = html.slice(0, html.indexOf('data-seat="you"'));
    expect(theirs).not.toMatch(/rock|paper|scissors/);
    expect(theirs).toContain('hidden');
    // e2e-skins treats any non-empty data-skin in the Arena as a leak before the result.
    expect(html).not.toContain('data-skin');
    // Your own pick is open to you, in your skin's palette.
    expect(html).toContain('data-move="scissors"');
    expect(html).toContain('px-skin-garden');
  });
});
