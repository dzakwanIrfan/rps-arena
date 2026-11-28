import type { MatchResult } from '@rps-arena/shared/types';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VerdictCard } from '../../panels/MatchPanel';
import { ClashStage } from './ClashStage';

const result: MatchResult = { sessionId: 's-1', round: 1, moves: { me: 'rock', them: 'scissors' }, winnerUserId: 'me', skins: { them: 'skin-scissors-crab' }, resolvedAt: '' };

describe('ClashStage (ADR 013)', () => {
  it('is hidden from assistive tech and carries the E2E attributes', () => {
    const html = renderToString(<ClashStage you={{ name: 'You', move: 'rock' }} them={{ name: 'RPS Tester 2', move: 'scissors' }} kind="smash" winner="you" frame="charge" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-clash="playing"');
    expect(html).toContain('data-clash-kind="smash"');
    expect(html).toContain('data-clash-winner="you"');
    expect(html).toContain('data-clash-beat="charge"');
    // Speed lines only behind the attacker.
    expect(html).toContain('clash-stage__lines--you');
    expect(html).not.toContain('clash-stage__lines--them');
  });

  it('marks the still final frame as done', () => {
    const html = renderToString(<ClashStage you={{ name: 'You', move: 'paper' }} them={{ name: 'B', move: 'paper' }} kind="recoil" winner="none" frame="done" />);
    expect(html).toContain('data-clash="done"');
    expect(html).toContain('clash-stage__lines--you');
    expect(html).toContain('clash-stage__lines--them');
  });
});

describe('VerdictCard with the clash', () => {
  it('has the verdict, both captions, and the opponent move from the first frame, while the clash still plays', () => {
    const html = renderToString(<VerdictCard me="me" result={result} frame="faceoff" />);
    expect(html).toContain('class="verdict"');
    expect(html).toContain('You win');
    expect(html).toContain('data-role="opponent-move"');
    expect(html).toContain('data-skin="skin-scissors-crab"');
    expect(html).toContain('verdict-card--playing');
    // The captions do not draw the moves again: the stage does.
    expect(html).not.toContain('verdict__sprite');
  });
});
