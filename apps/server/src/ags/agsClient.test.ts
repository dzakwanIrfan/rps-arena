import { describe, expect, it } from 'vitest';
import { parseSessionMembers } from './agsClient.js';

describe('parseSessionMembers', () => {
  it('combines status, statusV2, and previousStatus (AGS Session v2)', () => {
    const body = {
      configuration: { name: 'rps-duel' },
      members: [
        { id: 'alice', status: 'JOINED', statusV2: 'JOINED' },
        { id: 'bob', status: 'JOINED' },
        { id: 'carol', status: 'LEFT', statusV2: 'DISCONNECTED', previousStatus: 'CONNECTED' },
        { id: 'dave', status: 'LEFT', statusV2: 'DROPPED' },
      ],
    };
    expect(parseSessionMembers(body, 'GET test')).toEqual({
      template: 'rps-duel',
      members: [
        { userId: 'alice', status: 'JOINED' },
        { userId: 'bob', status: 'JOINED' },
        { userId: 'carol', status: 'DISCONNECTED' },
        { userId: 'dave', status: 'DROPPED' },
      ],
    });
  });
});
