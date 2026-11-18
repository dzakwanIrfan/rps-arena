import { describe, expect, it } from 'vitest';
import {
  availabilityLabel,
  backoffDelayMs,
  decodeNotificationPayload,
  list,
  parseLobbyMessage,
  presenceFromStatus,
  serializeLobbyMessage,
  summarizeForLog,
  text,
  userIdOf,
  userIdsOf,
} from './lobbyProtocol';

describe('parseLobbyMessage', () => {
  it('reads a notification into fields', () => {
    const msg = parseLobbyMessage('type: userStatusNotif\nuserId: abc\navailability: 1\nactivity: queue\nlastSeenAt: 2026-11-18T06:00:00Z');
    expect(msg).toEqual({ type: 'userStatusNotif', userId: 'abc', availability: '1', activity: 'queue', lastSeenAt: '2026-11-18T06:00:00Z' });
  });

  it('turns bracketed values into lists, including the empty list', () => {
    const msg = parseLobbyMessage('type: listOfFriendsResponse\nid: 7\ncode: 0\nfriendIds: [a1,b2]\nempty: []');
    expect(list(msg, 'friendIds')).toEqual(['a1', 'b2']);
    expect(list(msg, 'empty')).toEqual([]);
  });

  it('splits on the first ": " only and tolerates CRLF and empty values', () => {
    const msg = parseLobbyMessage('type: messageNotif\r\ntopic: OnMatchFound\r\npayload: a: b: c\r\nfrom:\r\n');
    expect(text(msg, 'payload')).toBe('a: b: c');
    expect(text(msg, 'from')).toBe('');
  });

  it('round-trips through serializeLobbyMessage', () => {
    const fields = { type: 'listOfFriendsRequest', id: 'rps-1', tags: ['a', 'b'] };
    expect(serializeLobbyMessage(fields)).toBe('type: listOfFriendsRequest\nid: rps-1\ntags: [a,b]');
    expect(parseLobbyMessage(serializeLobbyMessage(fields))).toEqual(fields);
  });

  it('marks frames without a type as unknown instead of throwing', () => {
    expect(parseLobbyMessage('garbage without separator').type).toBe('unknown');
  });
});

describe('summarizeForLog', () => {
  it('redacts token fields and truncates long values', () => {
    const summary = summarizeForLog({ type: 'refreshTokenRequest', id: '1', token: 'eyJhbGciOi.secret', note: 'x'.repeat(80) });
    expect(summary).toContain('token=<redacted>');
    expect(summary).not.toContain('eyJ');
    expect(summary).toContain(`note=${'x'.repeat(57)}...`);
  });
});

describe('helpers', () => {
  it('labels availability codes and passes unknown values through', () => {
    expect(availabilityLabel('1')).toBe('online');
    expect(availabilityLabel(0)).toBe('offline');
    expect(availabilityLabel('online')).toBe('online');
  });

  it('zips a live friendsStatusResponse (trailing commas, words, "nil") into presence per friend', () => {
    // Shape copied from a real frame in this environment's Lobby log.
    const msg = parseLobbyMessage(
      'type: friendsStatusResponse\ncode: 0\nfriendsId: [a,b,]\navailability: [offline,online,]\nactivity: [nil,queue,]\nlastSeenAt: [2026-11-18T00:36:51Z,,]',
    );
    expect(presenceFromStatus(msg)).toEqual(
      new Map([
        ['a', { availability: 'offline', activity: '', lastSeenAt: '2026-11-18T00:36:51Z' }],
        ['b', { availability: 'online', activity: 'queue', lastSeenAt: null }],
      ]),
    );
  });

  it('reads the user id of a live userStatusNotif (`userID`) and of the SDK shape (`userId`)', () => {
    expect(userIdOf(parseLobbyMessage('type: userStatusNotif\nuserID: a\navailability: online\nactivity: queue'))).toBe('a');
    expect(userIdOf(parseLobbyMessage('type: userStatusNotif\nuserId: b'))).toBe('b');
  });

  it('reads user lists under the live name and the SDK names', () => {
    expect(userIdsOf(parseLobbyMessage('type: listOfFriendsResponse\nfriendsId: [a,]'))).toEqual(['a']);
    expect(userIdsOf(parseLobbyMessage('type: listIncomingFriendsResponse\nuserIds: [b]'))).toEqual(['b']);
    expect(userIdsOf(parseLobbyMessage('type: listOutgoingFriendsResponse\nfriendsId: []'))).toEqual([]);
  });

  it('decodes a base64 JSON notification payload', () => {
    const payload = Buffer.from(JSON.stringify({ ticketID: 't-1' })).toString('base64');
    expect(decodeNotificationPayload(payload)).toEqual({ ticketID: 't-1' });
  });

  it('backs off exponentially with jitter and caps at 30 s', () => {
    expect(backoffDelayMs(1, () => 0)).toBe(500);
    expect(backoffDelayMs(1, () => 1)).toBe(1_000);
    expect(backoffDelayMs(3, () => 0)).toBe(2_000);
    expect(backoffDelayMs(20, () => 1)).toBe(30_000);
  });
});
