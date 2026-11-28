import { describe, expect, it } from 'vitest';
import { editRuleOf } from './account';

describe('editRuleOf', () => {
  it('reads the three AGS restriction types', () => {
    expect(editRuleOf({ type: 'unlimited' })).toEqual({ kind: 'unlimited' });
    expect(editRuleOf({ type: 'initial_only' })).toEqual({ kind: 'locked' });
    expect(editRuleOf({ type: 'limited', remainingTimeInSeconds: 3_600 }, 1_000)).toEqual({ kind: 'wait', nextAt: 1_000 + 3_600_000 });
  });

  it('lets a limited field change when no time remains, and treats a missing status as unlimited', () => {
    expect(editRuleOf({ type: 'limited', remainingTimeInSeconds: 0 })).toEqual({ kind: 'unlimited' });
    expect(editRuleOf({ type: 'limited' })).toEqual({ kind: 'unlimited' });
    expect(editRuleOf(undefined)).toEqual({ kind: 'unlimited' });
  });
});
