// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fakeVideo } from '../testing/streamFakes';
import { fakeHost, fakeSession } from './fakeHost';
import { Reconnect } from './reconnect';
import { screenFromLocation } from './session';

function tab(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** A page whose daemon lost its session: every continue body it posts, answered as the daemon answers a soak page. */
function lost(screen: 'soak' | null) {
  const bodies: Record<string, unknown>[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    bodies.push(body);
    return body.screen === 'soak'
      ? new Response(JSON.stringify({ error: 'unknown_session', message: 'not carried on' }), { status: 403 })
      : new Response(JSON.stringify({ error: 'no_source', message: 'nothing' }), { status: 502 });
  }) as typeof globalThis.fetch;
  const host = fakeHost(fakeVideo().video, { memory: tab(), fetch, ...(screen === null ? {} : { screen }) });
  const reconnect = new Reconnect({ ...host, generation: () => 0, hasEngine: () => true, swapTo: async () => {} });
  reconnect.remember(fakeSession(), 40);
  return { host, reconnect, bodies };
}

describe('the soak page (R2.1, R2.2 across a daemon restart)', () => {
  it('reads ?screen=soak from its address, and nothing else', () => {
    expect(screenFromLocation({ search: '?screen=soak' })).toBe('soak');
    expect(screenFromLocation({ search: '' })).toBeNull();
    expect(screenFromLocation({ search: '?screen=main' })).toBeNull();
    expect(screenFromLocation({ search: '?muted=1' })).toBeNull();
  });

  it('says it is a soak page when it asks to carry its play on, and stops when the daemon refuses', async () => {
    const t = lost('soak');
    await t.reconnect.carryOn('unknown_session');
    expect(t.bodies).toHaveLength(1);
    expect(t.bodies[0]).toMatchObject({ screen: 'soak' });
    expect(t.host.failures).toHaveLength(1);
    expect((t.host.failures[0] as { code: string }).code).toBe('unknown_session');
  });

  it("an owner's page asks exactly as before, with no screen key", async () => {
    const t = lost(null);
    await t.reconnect.carryOn('unknown_session');
    expect(t.bodies).toHaveLength(1);
    expect(t.bodies[0]).not.toHaveProperty('screen');
  });
});
