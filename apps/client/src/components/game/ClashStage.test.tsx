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

describe('ClashStage per outcome (phase 7)', () => {
  const stage = (you: 'rock' | 'paper' | 'scissors', them: 'rock' | 'paper' | 'scissors', winner: 'you' | 'them' | 'none', kind: 'slash' | 'smash' | 'seal' | 'recoil', skin?: string) =>
    renderToString(<ClashStage you={{ name: 'You', move: you }} them={{ name: 'B', move: them, skin }} kind={kind} winner={winner} frame="done" seed={7} />);

  it('slash: the loser paper is replaced by its two halves; the blades close only during the blow', () => {
    const html = stage('scissors', 'paper', 'you', 'slash');
    expect(html).toContain('clash-actor__frame--cut-a');
    expect(html).toContain('clash-actor__frame--cut-b');
    expect(html).toContain('clash-actor__frame--closed');
    expect(html).toContain('clash-fx__slash');
    expect(html).toContain('clash-flash');
  });

  it('smash: the scissors break, the rings go out, sparks and shards fly', () => {
    const html = stage('scissors', 'rock', 'them', 'smash');
    expect(html).toContain('clash-actor--you clash-actor--loser');
    expect(html).toContain('clash-actor__frame--broken');
    expect(html.match(/clash-fx__ring--/g)).toHaveLength(3);
    expect(html.match(/clash-fx__particle/g)).toHaveLength(10);
  });

  it('seal: the rock is sealed by two ofuda, quietly (no flash, no burst, no particles)', () => {
    const html = stage('paper', 'rock', 'you', 'seal');
    expect(html).toContain('clash-actor__frame--sealed');
    expect(html.match(/clash-fx__ofuda--/g)).toHaveLength(2);
    expect(html).not.toContain('clash-flash');
    expect(html).not.toContain('clash-fx__star');
    expect(html).not.toContain('clash-fx__particle');
  });

  it('draw: nothing is replaced; the blow sits in the middle', () => {
    const html = stage('rock', 'rock', 'none', 'recoil');
    expect(html).toContain('clash-fx--at-center');
    expect(html).not.toContain('clash-actor__frame');
  });

  it('a skin with its own drawing keeps it after the blow (03 section 6.5)', () => {
    const html = stage('scissors', 'paper', 'you', 'slash', 'skin-paper-plane');
    expect(html).not.toContain('clash-actor__frame--cut-a');
    expect(html).toContain('clash-fx__slash');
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
