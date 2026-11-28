import { describe, expect, it } from 'vitest';
import type { RematchControl, RematchKind } from '../match/rematchControl';
import { canAskForRematch, rematchLine, secondsLeft } from './rematchCopy';

const control = (kind: RematchKind, patch: Partial<RematchControl> = {}): RematchControl => ({ kind, endedBy: null, canceledByThem: false, busy: false, ...patch });
const line = (c: RematchControl, verdict: 'win' | 'lose' | 'draw' = 'win') => rematchLine(c, 'RPS Tester 2', verdict, 2);

describe('rematchLine', () => {
  it('says where the rematch stands, in player words', () => {
    expect(line(control('idle'))).toBe('Play again, or leave the match to free your seat.');
    expect(line(control('idle'), 'draw')).toBe('Draw. Play again to settle it.');
    expect(line(control('idle', { canceledByThem: true }))).toBe('RPS Tester 2 canceled the rematch.');
    expect(line(control('waiting'))).toBe('Waiting for RPS Tester 2 to accept.');
    expect(line(control('incoming'))).toBe('RPS Tester 2 wants a rematch.');
    expect(line(control('starting'))).toBe('Rematch on. Round 2.');
    expect(line(control('disconnected'))).toBe('RPS Tester 2 lost connection. The rematch waits for them.');
    expect(line(control('left'))).toBe('RPS Tester 2 left the session.');
    expect(line(control('terminated'))).toBe('This session has ended.');
    expect(line(control('declined', { endedBy: 'them' }))).toBe('RPS Tester 2 declined the rematch.');
    expect(line(control('declined', { endedBy: 'you' }))).toBe('You declined the rematch.');
    expect(line(control('expired'))).toBe('The rematch offer ran out. Play again to ask once more.');
    expect(line(control('offline'))).toBeNull();
    expect(line(control('none'))).toBeNull();
  });

  it('never uses an em dash', () => {
    const kinds: RematchKind[] = ['idle', 'waiting', 'incoming', 'starting', 'disconnected', 'left', 'terminated', 'declined', 'expired'];
    for (const kind of kinds) expect(line(control(kind)) ?? '').not.toContain('—');
  });
});

describe('secondsLeft and canAskForRematch', () => {
  it('counts down from the moment this screen received the offer, never below zero', () => {
    expect(secondsLeft(1_000, 15_000, 4_500)).toBe(12);
    expect(secondsLeft(1_000, 15_000, 99_000)).toBe(0);
    expect(secondsLeft(1_000, null, 2_000)).toBeNull();
  });

  it('allows asking only from an open, idle control', () => {
    expect(canAskForRematch(control('idle'))).toBe(true);
    expect(canAskForRematch(control('expired'))).toBe(true);
    expect(canAskForRematch(control('idle', { busy: true }))).toBe(false);
    expect(canAskForRematch(control('declined'))).toBe(false);
  });
});
