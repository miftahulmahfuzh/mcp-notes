import { describe, expect, it } from 'vitest';
import type { AppDeps } from '../../../src/deps.js';
import { jiraApiRoutes, type JiraApiStore } from '../../../src/http/jiraApi.js';
import type { ManualStartResult } from '../../../src/jira/manual.js';
import type { AutoMergeState, TicketSessionRow } from '../../../src/jira/repo.js';
import type { TicketSessions } from '../../../src/jira/start.js';
import type { LiveSession } from '../../../src/sessions/registry.js';
import type { ResumeOutcome, ResumeRequest, SessionResumer } from '../../../src/sessions/resume.js';

// Made-up tickets only. The store is a fake that holds the rows and the switch a test gives it.
const BASE = 'https://jira.test';
const NOW = new Date('2026-12-18T06:00:00Z');
const HALT = { key: 'BUG-3', reason: 'deploy_staging failed', at: new Date('2026-12-18T04:00:00Z') };

const ROW: TicketSessionRow = {
  key: 'BUG-7',
  summary: 'Totals are rounded',
  spawnedAt: new Date('2026-12-07T09:00:00Z'),
  sessionId: 'sid-1',
  nodeId: 'A0-3G',
  repo: 'the-repo',
  lastPromptAt: null,
  source: 'manual',
  noteId: 'N-001',
  mergeState: null,
  mergeSentAt: null,
  mergeDoneAt: null,
  mergeDetail: null,
  lastReply: null,
  lastPromptSeq: 1,
};
/** Ready: the reply to its only prompt starts with the marker. */
const READY: TicketSessionRow = {
  ...ROW,
  key: 'BUG-8',
  sessionId: 'sid-2',
  nodeId: 'A0-3H',
  source: 'watch',
  noteId: null,
  lastReply: { seq: 1, at: new Date('2026-12-07T10:00:00Z'), text: 'JIRA-SESSION-RESULT: ready-fix\n\nThe fix is on fix/BUG-8.' },
};

function fakeStore(rows: TicketSessionRow[], initial: AutoMergeState) {
  let state = initial;
  const writes: string[] = [];
  const store: JiraApiStore = {
    sessions: async () => rows,
    autoMerge: async () => state,
    setAutoMerge: async (enabled, now) => {
      writes.push(`set ${enabled} at ${now.toISOString()}`);
      state = { ...state, enabled };
      return state;
    },
    clearAutoMergeHalt: async () => {
      writes.push('clear');
      state = { ...state, halted: null };
      return state;
    },
  };
  return { store, writes, state: () => state };
}

function app(
  result: ManualStartResult | { status: 'not_configured' } | Error,
  rows: TicketSessionRow[] = [],
  initial: AutoMergeState = { enabled: false, halted: null },
  live: Map<string, LiveSession> = new Map(),
) {
  const asked: string[] = [];
  const lines: string[] = [];
  let linked = 0;
  const tickets: TicketSessions = {
    configured: true,
    baseUrl: BASE,
    startByHand: async (ticket) => {
      asked.push(ticket);
      if (result instanceof Error) throw result;
      return result;
    },
    linkNotes: async () => {
      linked += 1;
      return [];
    },
  };
  const fake = fakeStore(rows, initial);
  const deps = { db: {}, config: { jiraWatch: { enabled: true, baseUrl: BASE }, sessions: { claudeHome: '/nowhere' } } } as unknown as AppDeps;
  const routes = jiraApiRoutes(deps, { tickets, live: async () => live, store: fake.store, now: () => NOW, log: (line) => lines.push(line) });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    routes.request('http://127.0.0.1:7317/api/jira/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const send = (path: string, body?: unknown, host = '127.0.0.1', headers: Record<string, string> = {}) =>
    routes.request(`http://${host}:7317${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  const list = async () => (await routes.request('http://127.0.0.1:7317/api/jira/sessions')).json() as Promise<{ watching: boolean; auto_merge: unknown; sessions: Array<Record<string, unknown>> }>;
  return { routes, post, send, list, asked, lines, writes: fake.writes, state: fake.state, linked: () => linked };
}

describe('POST /api/jira/sessions', () => {
  it('opens a session and answers 201 with its row', async () => {
    const a = app({ status: 'opened', key: 'BUG-7', summary: 'Totals are rounded', window: 'work:3', sessionId: 'sid-1' }, [ROW]);
    const res = await a.post({ ticket: `${BASE}/browse/BUG-7` });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { status: string; key: string; window: string; session: { source: string; url: string; node_id: string } };
    expect(body).toMatchObject({ status: 'opened', key: 'BUG-7', window: 'work:3' });
    expect(body.session).toMatchObject({ source: 'manual', url: `${BASE}/browse/BUG-7`, node_id: 'A0-3G' });
    expect(a.asked).toEqual([`${BASE}/browse/BUG-7`]);
  });

  it('answers 409 with the session that is already on the ticket', async () => {
    const a = app({ status: 'already_started', key: 'BUG-7' }, [{ ...ROW, source: 'watch' }]);
    const res = await a.post({ ticket: 'BUG-7' });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; key: string; message: string; session: { source: string; state: string; node_id: string } };
    expect(body).toMatchObject({ error: 'already_started', key: 'BUG-7' });
    expect(body.message).toContain('Nothing was started');
    expect(body.session).toMatchObject({ source: 'watch', state: 'closed', node_id: 'A0-3G' });
  });

  it('maps every refusal to its status', async () => {
    const cases: Array<[ManualStartResult | { status: 'not_configured' } | Error, number, string]> = [
      [{ status: 'invalid_ticket' }, 400, 'invalid_ticket'],
      [{ status: 'other_host' }, 400, 'other_host'],
      [{ status: 'unknown_ticket' }, 404, 'unknown_ticket'],
      [{ status: 'no_tmux' }, 503, 'no_tmux'],
      [{ status: 'not_configured' }, 503, 'not_configured'],
      [{ status: 'failed', message: 'tmux said no' }, 500, 'failed'],
      [new Error('Jira answered HTTP 401'), 502, 'jira_unreachable'],
    ];
    for (const [result, status, error] of cases) {
      const res = await app(result).post({ ticket: 'BUG-7' });
      expect(res.status).toBe(status);
      expect(((await res.json()) as { error: string }).error).toBe(error);
    }
  });

  it('refuses a body that is not {ticket}, and a page of another site', async () => {
    const a = app({ status: 'opened', key: 'BUG-7', summary: '', window: 'w', sessionId: 's' });
    expect((await a.post({})).status).toBe(400);
    expect((await a.post({ ticket: 'BUG-7', force: true })).status).toBe(400);
    expect((await a.post({ ticket: 'BUG-7' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect(a.asked).toEqual([]);
    expect((await a.post({ ticket: 'BUG-7' }, { origin: 'http://localhost:7317' })).status).toBe(201);
    const remote = await a.routes.request('http://203.0.113.7:7317/api/jira/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket: 'BUG-7' }) });
    expect(remote.status).toBe(403);
  });
});

describe('POST /api/jira/sessions/:key/go', () => {
  function goApp(outcome: ResumeOutcome, rows: TicketSessionRow[] = [ROW]) {
    const resumed: Array<{ nodeId: string; req: ResumeRequest }> = [];
    const resumer: SessionResumer = {
      resume: async (nodeId, req) => {
        resumed.push({ nodeId, req });
        return outcome;
      },
    };
    const deps = {
      db: {},
      config: { jiraWatch: { enabled: true, baseUrl: BASE, permissionMode: 'auto' }, sessions: { claudeHome: '/nowhere' } },
    } as unknown as AppDeps;
    const routes = jiraApiRoutes(deps, {
      resumer,
      store: fakeStore(rows, { enabled: false, halted: null }).store,
      live: async () => new Map(),
      tickets: { configured: true, baseUrl: BASE, startByHand: async () => ({ status: 'no_tmux' }), linkNotes: async () => [] },
    });
    const go = (key: string, host = '127.0.0.1', headers: Record<string, string> = {}) =>
      routes.request(`http://${host}:7317/api/jira/sessions/${key}/go`, { method: 'POST', headers });
    return { go, resumed };
  }

  it('resumes the ticket session by its node, with the ticket sessions permission mode', async () => {
    const a = goApp({ status: 200, body: { action: 'resumed', window: 'work:4', cwd: '/repo' } });
    const res = await a.go('bug-7');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ key: 'BUG-7', action: 'resumed', window: 'work:4', cwd: '/repo' });
    expect(a.resumed).toEqual([{ nodeId: 'A0-3G', req: { claudeArgs: ['--permission-mode', 'auto'] } }]);
  });

  it('a ticket with no session, or a session with no node, resumes nothing', async () => {
    const a = goApp({ status: 200, body: { action: 'focused' } }, [{ ...ROW, nodeId: null }]);
    const unknown = await a.go('BUG-9');
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: string }).error).toBe('unknown_session');
    const noNode = await a.go('BUG-7');
    expect(noNode.status).toBe(409);
    expect(((await noNode.json()) as { error: string }).error).toBe('no_node');
    expect(a.resumed).toEqual([]);
  });

  it('passes a refusal on with a sentence, and refuses another machine or site', async () => {
    const a = goApp({ status: 409, body: { error: 'no_tmux' } });
    const res = await a.go('BUG-7');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'no_tmux', key: 'BUG-7', message: expect.stringContaining('no tmux server') });
    expect((await a.go('BUG-7', '203.0.113.7')).status).toBe(403);
    expect((await a.go('BUG-7', '127.0.0.1', { origin: 'https://evil.example' })).status).toBe(403);
    expect(a.resumed).toHaveLength(1);
  });
});

describe('GET /api/jira/sessions', () => {
  it('links pending ticket notes, then lists with source and note', async () => {
    const a = app({ status: 'no_tmux' }, [ROW]);
    const res = await a.routes.request('http://127.0.0.1:7317/api/jira/sessions');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { watching: boolean; sessions: Array<Record<string, unknown>> };
    expect(body.watching).toBe(true);
    expect(body.sessions[0]).toMatchObject({ key: 'BUG-7', source: 'manual', note_id: 'N-001', url: `${BASE}/browse/BUG-7` });
    expect(a.linked()).toBe(1);
  });

  it('a database never switched says off, and queues nothing even with a ready session', async () => {
    const body = await app({ status: 'no_tmux' }, [ROW, READY]).list();
    expect(body.auto_merge).toEqual({ enabled: false, halted: null, current: null, queued: [] });
    expect(body.sessions.find((s) => s.key === 'BUG-8')).toMatchObject({ report: 'ready-fix', merge: null, last_prompt_by: null });
  });

  it('carries the stored switch and halt, the merge in flight, and each session\'s report and merge', async () => {
    const SENT: TicketSessionRow = {
      ...READY,
      key: 'BUG-9',
      sessionId: 'sid-3',
      nodeId: 'A0-3J',
      mergeState: 'sent',
      mergeSentAt: new Date('2026-12-18T05:00:00Z'),
      lastPromptAt: new Date('2026-12-18T05:00:02Z'),
      lastPromptSeq: 2,
    };
    const BLOCKED: TicketSessionRow = {
      ...ROW,
      key: 'BUG-10',
      sessionId: 'sid-4',
      nodeId: 'A0-3K',
      lastReply: { seq: 1, at: new Date('2026-12-07T11:00:00Z'), text: 'JIRA-SESSION-RESULT: blocked\n\nCould not reproduce.' },
    };
    const live = new Map<string, LiveSession>([['sid-2', { sessionId: 'sid-2', status: 'idle', tmux: 'work:@1.%5' } as LiveSession]]);
    const body = await app({ status: 'no_tmux' }, [ROW, READY, SENT, BLOCKED], { enabled: true, halted: HALT }, live).list();
    expect(body.auto_merge).toEqual({
      enabled: true,
      halted: { key: 'BUG-3', reason: 'deploy_staging failed', at: '2026-12-18T04:00:00.000Z' },
      current: 'BUG-9',
      queued: ['BUG-8'],
    });
    const byKey = new Map(body.sessions.map((s) => [s.key, s]));
    expect(byKey.get('BUG-7')).toMatchObject({ report: null, merge: null, last_prompt_by: null });
    expect(byKey.get('BUG-8')).toMatchObject({ report: 'ready-fix', merge: null });
    expect(byKey.get('BUG-9')).toMatchObject({
      report: null,
      merge: { state: 'sent', sent_at: '2026-12-18T05:00:00.000Z', done_at: null, detail: null },
      last_prompt_by: 'auto',
    });
    expect(byKey.get('BUG-10')).toMatchObject({ report: 'blocked', merge: null });
  });
});

describe('POST /api/jira/auto-merge', () => {
  it('stores the value sent and answers with the new auto_merge object', async () => {
    const a = app({ status: 'no_tmux' }, [ROW, READY]);
    const on = await a.send('/api/jira/auto-merge', { enabled: true });
    expect(on.status).toBe(200);
    expect(await on.json()).toEqual({ auto_merge: { enabled: true, halted: null, current: null, queued: ['BUG-8'] } });
    expect((await a.list()).auto_merge).toMatchObject({ enabled: true });
    const off = await a.send('/api/jira/auto-merge', { enabled: false });
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ auto_merge: { enabled: false, halted: null, current: null, queued: [] } });
    expect(a.writes).toEqual(['set true at 2026-12-18T06:00:00.000Z', 'set false at 2026-12-18T06:00:00.000Z']);
    expect(a.lines).toEqual(['[notesd] jira auto-merge: switched on', '[notesd] jira auto-merge: switched off']);
  });

  it('refuses a body that is not {enabled}, and stores nothing', async () => {
    const a = app({ status: 'no_tmux' });
    for (const body of [{}, { enabled: 'yes' }, { enabled: 1 }, { enabled: null }, { enabled: true, key: 'BUG-7' }, 'not json']) {
      const res = await a.send('/api/jira/auto-merge', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('invalid_body');
    }
    expect(a.writes).toEqual([]);
  });

  it('refuses another machine and a page of another site on both routes, and changes nothing', async () => {
    const initial: AutoMergeState = { enabled: false, halted: HALT };
    const a = app({ status: 'no_tmux' }, [READY], initial);
    for (const path of ['/api/jira/auto-merge', '/api/jira/auto-merge/resume']) {
      const remote = await a.send(path, { enabled: true }, '203.0.113.7');
      expect(remote.status).toBe(403);
      expect(((await remote.json()) as { error: string }).error).toBe('forbidden');
      const page = await a.send(path, { enabled: true }, '127.0.0.1', { origin: 'https://evil.example' });
      expect(page.status).toBe(403);
      expect(((await page.json()) as { error: string }).error).toBe('forbidden');
    }
    expect(a.writes).toEqual([]);
    expect(a.state()).toEqual(initial);
    expect((await a.send('/api/jira/auto-merge', { enabled: true }, 'localhost', { origin: 'http://localhost:7317' })).status).toBe(200);
  });
});

describe('POST /api/jira/auto-merge/resume', () => {
  it('clears the halt, leaves the failed ticket failed, and is a no-op 200 when nothing is halted', async () => {
    const FAILED: TicketSessionRow = {
      ...READY,
      key: 'BUG-3',
      mergeState: 'failed',
      mergeSentAt: new Date('2026-12-18T03:00:00Z'),
      mergeDoneAt: new Date('2026-12-18T04:00:00Z'),
      mergeDetail: 'deploy_staging failed',
    };
    const a = app({ status: 'no_tmux' }, [FAILED], { enabled: true, halted: HALT });
    const res = await a.send('/api/jira/auto-merge/resume');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ auto_merge: { enabled: true, halted: null, current: null, queued: [] } });
    expect(a.lines).toEqual(['[notesd] jira auto-merge: queue resumed (was halted at BUG-3; it stays failed)']);
    const again = await a.send('/api/jira/auto-merge/resume');
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ auto_merge: { enabled: true, halted: null, current: null, queued: [] } });
    expect(a.lines).toHaveLength(1);
    expect((await a.list()).sessions[0]).toMatchObject({ key: 'BUG-3', merge: { state: 'failed', detail: 'deploy_staging failed' } });
  });
});
