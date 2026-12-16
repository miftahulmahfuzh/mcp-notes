import { describe, expect, it } from 'vitest';
import type { AppDeps } from '../../../src/deps.js';
import { jiraApiRoutes } from '../../../src/http/jiraApi.js';
import type { ManualStartResult } from '../../../src/jira/manual.js';
import type { TicketSessions } from '../../../src/jira/start.js';
import type { ResumeOutcome, ResumeRequest, SessionResumer } from '../../../src/sessions/resume.js';

// Made-up tickets only. The database is a stub that returns the rows a test gives it.
const BASE = 'https://jira.test';

function app(result: ManualStartResult | { status: 'not_configured' } | Error, rows: Array<Record<string, unknown>> = []) {
  const asked: string[] = [];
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
  const deps = { db: { execute: async () => ({ rows }) }, config: { jiraWatch: { enabled: true, baseUrl: BASE }, sessions: { claudeHome: '/nowhere' } } } as unknown as AppDeps;
  const routes = jiraApiRoutes(deps, { tickets, live: async () => new Map() });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    routes.request('http://127.0.0.1:7317/api/jira/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { routes, post, asked, linked: () => linked };
}

const ROW = { key: 'BUG-7', summary: 'Totals are rounded', spawned_at: '2026-12-07T09:00:00Z', session_id: 'sid-1', node_id: 'A0-3G', repo: 'the-repo', last_prompt_at: null, source: 'manual', note_id: 'N-001' };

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
  function goApp(outcome: ResumeOutcome, rows: Array<Record<string, unknown>> = [ROW]) {
    const resumed: Array<{ nodeId: string; req: ResumeRequest }> = [];
    const resumer: SessionResumer = {
      resume: async (nodeId, req) => {
        resumed.push({ nodeId, req });
        return outcome;
      },
    };
    const deps = {
      db: { execute: async () => ({ rows }) },
      config: { jiraWatch: { enabled: true, baseUrl: BASE, permissionMode: 'auto' }, sessions: { claudeHome: '/nowhere' } },
    } as unknown as AppDeps;
    const routes = jiraApiRoutes(deps, { resumer, live: async () => new Map(), tickets: { configured: true, baseUrl: BASE, startByHand: async () => ({ status: 'no_tmux' }), linkNotes: async () => [] } });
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
    const a = goApp({ status: 200, body: { action: 'focused' } }, [{ ...ROW, node_id: null }]);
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
});
