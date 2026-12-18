import { describe, expect, it } from 'vitest';
import { DEFAULT_JIRA_WATCH_CONFIG, parseJiraWatch } from '../../../src/config.js';
import { JiraClient } from '../../../src/jira/client.js';
import { parseTicketRef, startTicketByHand, type ManualStartDeps } from '../../../src/jira/manual.js';
import { linkTicketNotes, singleFlight, ticketNoteBody } from '../../../src/jira/notes.js';
import { ticketPrompt } from '../../../src/jira/prompt.js';
import { ticketSessions } from '../../../src/jira/sessionsView.js';
import { TicketGate, runPass, type OpenOutcome, type WatchDeps, type WatchIssue, type WatchStore } from '../../../src/jira/watch.js';

// Made-up tickets only.
const BASE = 'https://jira.test';
const NOW = new Date('2026-12-07T09:00:00Z');
const SINCE = new Date('2026-12-07T08:00:00Z');

function issue(key: string, over: Partial<WatchIssue> = {}): WatchIssue {
  return { key, summary: `[BE][acme-ai] summary of ${key}`, created: new Date('2026-12-07T08:30:00Z'), assignee: 'owner', labels: [], components: [], ...over };
}

function memoryStore() {
  const rows = new Map<string, { status: 'spawned' | 'failed'; attempts: number; at: Date | null; source: string; sessionId?: string }>();
  const store: WatchStore = {
    since: async () => SINCE,
    known: async () => new Map([...rows].map(([k, v]) => [k, { status: v.status, attempts: v.attempts }])),
    hasSession: async (key) => rows.get(key)?.status === 'spawned',
    spawnedSince: async (from) => [...rows.values()].filter((r) => r.status === 'spawned' && r.source === 'watch' && r.at !== null && r.at >= from).length,
    recordSpawned: async (i, opened, at, source = 'watch') =>
      void rows.set(i.key, { status: 'spawned', attempts: (rows.get(i.key)?.attempts ?? 0) + 1, at, source, sessionId: opened.sessionId }),
    recordFailed: async (i) => void rows.set(i.key, { status: 'failed', attempts: (rows.get(i.key)?.attempts ?? 0) + 1, at: null, source: 'watch' }),
  };
  return { store, rows };
}

function world(known: WatchIssue[] = [issue('BUG-7')]) {
  const { store, rows } = memoryStore();
  const opened: Array<{ key: string; prompt: string }> = [];
  const lines: string[] = [];
  const asked: string[] = [];
  const gate = new TicketGate();
  const open = async (key: string, prompt: string): Promise<OpenOutcome> => {
    opened.push({ key, prompt });
    return { ok: true, window: `work:${opened.length}`, sessionId: `sid-${opened.length}` };
  };
  const manual: ManualStartDeps = {
    jira: {
      issue: async (key) => {
        asked.push(key);
        return known.find((i) => i.key === key) ?? null;
      },
    },
    store,
    open,
    now: () => NOW,
    log: (l) => lines.push(l),
    gate,
  };
  const watch: WatchDeps = { jira: { me: async () => 'owner', search: async () => known }, store, open, now: () => NOW, log: (l) => lines.push(l), gate };
  return { store, rows, opened, lines, asked, gate, manual, watch };
}

const SETTINGS = { baseUrl: BASE, jql: 'resolution = Unresolved', match: null, dailyCap: 5 };

describe('parseTicketRef', () => {
  it('takes a key in any case and the two address forms of the configured Jira', () => {
    expect(parseTicketRef('BUG-7', BASE)).toEqual({ key: 'BUG-7' });
    expect(parseTicketRef('  bug-7 ', BASE)).toEqual({ key: 'BUG-7' });
    expect(parseTicketRef(`${BASE}/browse/BUG-7`, BASE)).toEqual({ key: 'BUG-7' });
    expect(parseTicketRef(`${BASE}/browse/BUG-7?focusedCommentId=12#comment-12`, BASE)).toEqual({ key: 'BUG-7' });
    expect(parseTicketRef(`${BASE}/secure/RapidBoard.jspa?rapidView=3&selectedIssue=BUG-7`, BASE)).toEqual({ key: 'BUG-7' });
  });
  it('refuses what is not a ticket, and an address on another Jira', () => {
    for (const bad of ['', 'BUG', '7', 'BUG-7; rm -rf /', 'BUG-7 BUG-8', `${BASE}/browse/`, `${BASE}/projects/BUG`, 'http://']) {
      expect(parseTicketRef(bad, BASE)).toEqual({ error: 'invalid' });
    }
    expect(parseTicketRef('https://other.example/browse/BUG-7', BASE)).toEqual({ error: 'other_host' });
  });
});

describe('ticketPrompt by hand', () => {
  it('is the watch\'s six steps and says the owner started it', () => {
    const byHand = ticketPrompt('BUG-7', `${BASE}/browse/BUG-7`, 'manual');
    const byWatch = ticketPrompt('BUG-7', `${BASE}/browse/BUG-7`);
    expect(byHand).toContain('started this bug-fix session for by hand');
    expect(byHand).not.toContain('matches my bug watch');
    expect(byWatch).toContain('was just filed and matches my bug watch');
    expect(byHand.split('\n').slice(1)).toEqual(byWatch.split('\n').slice(1));
  });
});

describe('startTicketByHand', () => {
  it('opens the session the watch would, and records it as started by hand', async () => {
    const w = world();
    const result = await startTicketByHand(w.manual, `${BASE}/browse/BUG-7`, BASE);
    expect(result).toEqual({ status: 'opened', key: 'BUG-7', summary: '[BE][acme-ai] summary of BUG-7', window: 'work:1', sessionId: 'sid-1' });
    expect(w.opened).toHaveLength(1);
    expect(w.opened[0]!.prompt).toContain(`Jira ticket BUG-7 (${BASE}/browse/BUG-7)`);
    expect(w.opened[0]!.prompt).toContain('JIRA-SESSION-RESULT: ready-fix');
    expect(w.rows.get('BUG-7')).toMatchObject({ status: 'spawned', source: 'manual', sessionId: 'sid-1' });
    expect(w.lines.join('\n')).toContain('opened a session for BUG-7 in work:1 (started by hand)');
  });

  it('a ticket older than the watch, unmatched and unassigned still opens: the owner asked for it', async () => {
    const w = world([issue('OLD-1', { created: new Date('2020-01-01T00:00:00Z'), assignee: null, summary: 'nothing the watch matches' })]);
    expect((await startTicketByHand(w.manual, 'OLD-1', BASE)).status).toBe('opened');
  });

  it('started twice: the second stops at once, before Jira is asked, and opens nothing', async () => {
    const w = world();
    await startTicketByHand(w.manual, 'BUG-7', BASE);
    w.asked.length = 0;
    expect(await startTicketByHand(w.manual, 'bug-7', BASE)).toEqual({ status: 'already_started', key: 'BUG-7' });
    expect(w.opened).toHaveLength(1);
    expect(w.asked).toEqual([]);
  });

  it('a ticket the watch opened is "already started" by hand too', async () => {
    const w = world();
    await runPass(w.watch, SETTINGS);
    expect(w.rows.get('BUG-7')).toMatchObject({ source: 'watch' });
    expect(await startTicketByHand(w.manual, 'BUG-7', BASE)).toEqual({ status: 'already_started', key: 'BUG-7' });
    expect(w.opened).toHaveLength(1);
  });

  it('two starts at the same moment open one session', async () => {
    const w = world();
    const results = await Promise.all([startTicketByHand(w.manual, 'BUG-7', BASE), startTicketByHand(w.manual, 'BUG-7', BASE)]);
    expect(results.map((r) => r.status).sort()).toEqual(['already_started', 'opened']);
    expect(w.opened).toHaveLength(1);
  });

  it('opens nothing for a ticket Jira does not have, a non-ticket, or without tmux, and records nothing', async () => {
    const w = world();
    expect(await startTicketByHand(w.manual, 'NOPE-1', BASE)).toEqual({ status: 'unknown_ticket' });
    expect(await startTicketByHand(w.manual, 'not a ticket', BASE)).toEqual({ status: 'invalid_ticket' });
    expect(await startTicketByHand(w.manual, 'https://other.example/browse/BUG-7', BASE)).toEqual({ status: 'other_host' });
    expect(await startTicketByHand({ ...w.manual, open: async () => ({ ok: false, reason: 'no_tmux' }) }, 'BUG-7', BASE)).toEqual({ status: 'no_tmux' });
    expect(await startTicketByHand({ ...w.manual, open: async () => ({ ok: false, reason: 'failed', message: 'boom' }) }, 'BUG-7', BASE)).toEqual({ status: 'failed', message: 'boom' });
    expect(w.opened).toEqual([]);
    expect(w.rows.size).toBe(0);
  });

  it('a ticket whose watch attempts failed can still be started by hand', async () => {
    const w = world();
    await w.store.recordFailed(issue('BUG-7'), 'tmux said no', NOW);
    expect((await startTicketByHand(w.manual, 'BUG-7', BASE)).status).toBe('opened');
    expect(w.rows.get('BUG-7')).toMatchObject({ status: 'spawned', source: 'manual' });
  });
});

describe('the watch and a start by hand', () => {
  it('the watch skips a ticket started by hand before its pass', async () => {
    const w = world();
    await startTicketByHand(w.manual, 'BUG-7', BASE);
    const pass = await runPass(w.watch, SETTINGS);
    expect(pass).toMatchObject({ candidates: 0, opened: [] });
    expect(w.opened).toHaveLength(1);
  });

  it('the watch skips a ticket started by hand DURING its pass, after it read what is known', async () => {
    const w = world();
    // The pass has read `known` (empty) and is about to open BUG-7 when the owner starts it by hand.
    let started: Promise<unknown> | null = null;
    const search = w.watch.jira.search;
    w.watch.jira.search = async (jql) => {
      const found = await search(jql);
      started = startTicketByHand(w.manual, 'BUG-7', BASE);
      await started;
      return found;
    };
    const pass = await runPass(w.watch, SETTINGS);
    expect(pass.opened).toEqual([]);
    expect(w.opened).toHaveLength(1);
    expect(w.rows.get('BUG-7')).toMatchObject({ source: 'manual', attempts: 1 });
    expect(w.lines.join('\n')).toContain('BUG-7 already has a session (started by hand), skipped');
    expect(started).not.toBeNull();
  });

  it('a pass and a start by hand at the same moment open one session between them', async () => {
    const w = world();
    const [pass, manual] = await Promise.all([runPass(w.watch, SETTINGS), startTicketByHand(w.manual, 'BUG-7', BASE)]);
    expect(w.opened).toHaveLength(1);
    expect([pass.opened.length === 1, manual.status === 'opened'].filter(Boolean)).toHaveLength(1);
  });

  it('sessions started by hand do not use up the watch\'s daily cap', async () => {
    const tickets = ['H-1', 'H-2', 'H-3', 'W-1', 'W-2'].map((k) => issue(k));
    const w = world(tickets);
    for (const key of ['H-1', 'H-2', 'H-3']) await startTicketByHand(w.manual, key, BASE);
    const pass = await runPass(w.watch, { ...SETTINGS, dailyCap: 2 });
    expect(pass.opened.sort()).toEqual(['W-1', 'W-2']);
    expect(pass.waiting).toEqual([]);
  });
});

describe('JiraClient.issue', () => {
  const client = (answer: { ok: boolean; status: number; body?: unknown }, seen: string[] = []) =>
    new JiraClient({
      baseUrl: BASE,
      auth: async () => 'Bearer t',
      fetch: async (url) => {
        seen.push(url);
        return { ok: answer.ok, status: answer.status, json: async () => answer.body };
      },
    });

  it('reads one issue, answers null for a 404 and throws for anything else', async () => {
    const seen: string[] = [];
    const found = await client({ ok: true, status: 200, body: { key: 'BUG-7', fields: { summary: 'x', created: '2026-12-07T08:30:00.000+0700' } } }, seen).issue('BUG-7');
    expect(found).toMatchObject({ key: 'BUG-7', summary: 'x' });
    expect(seen[0]).toBe(`${BASE}/rest/api/2/issue/BUG-7?fields=summary,created,assignee,labels,components`);
    expect(await client({ ok: false, status: 404 }).issue('NOPE-1')).toBeNull();
    await expect(client({ ok: false, status: 401 }).issue('BUG-7')).rejects.toThrow('Jira answered HTTP 401');
  });
});

describe('ticket link notes', () => {
  function notesWorld(pending: Array<{ key: string; summary: string; nodeId: string }>) {
    const created: string[] = [];
    const links: Array<[string, string]> = [];
    const set = new Map<string, string>();
    const lines: string[] = [];
    const deps = {
      store: {
        withoutNote: async () => pending.filter((p) => !set.has(p.key)),
        setNote: async (key: string, noteId: string) => void set.set(key, noteId),
      },
      notes: {
        create: async (input: { body: string }) => {
          created.push(input.body);
          return { id: `N-00${created.length}` };
        },
        linkSession: async (noteId: string, nodeId: string) => {
          links.push([noteId, nodeId]);
          return {};
        },
      },
      log: (l: string) => lines.push(l),
    };
    return { deps, created, links, set, lines };
  }

  it('the note is the key, the ticket\'s address on its own line, and the tag', () => {
    expect(ticketNoteBody('BUG-7', ' Totals are rounded ', `${BASE}/browse/BUG-7`)).toBe(`BUG-7: Totals are rounded\n${BASE}/browse/BUG-7\n#jira`);
    expect(ticketNoteBody('BUG-7', '', `${BASE}/browse/BUG-7`)).toBe(`BUG-7\n${BASE}/browse/BUG-7\n#jira`);
  });

  it('writes one note per ticket, links it to the session\'s node, and never twice', async () => {
    const w = notesWorld([{ key: 'BUG-7', summary: 'Totals are rounded', nodeId: 'A0-3G' }, { key: 'BUG-8', summary: 'Other', nodeId: 'B1-4H' }]);
    expect(await linkTicketNotes(w.deps, BASE)).toEqual(['BUG-7', 'BUG-8']);
    expect(w.created[0]).toContain(`${BASE}/browse/BUG-7`);
    expect(w.links).toEqual([['N-001', 'A0-3G'], ['N-002', 'B1-4H']]);
    expect(await linkTicketNotes(w.deps, BASE)).toEqual([]);
    expect(w.created).toHaveLength(2);
  });

  it('one ticket failing does not stop the others, and without a Jira address nothing is written', async () => {
    const w = notesWorld([{ key: 'BUG-7', summary: 'a', nodeId: 'A0-3G' }, { key: 'BUG-8', summary: 'b', nodeId: 'B1-4H' }]);
    const link = w.deps.notes.linkSession;
    w.deps.notes.linkSession = async (noteId, nodeId) => {
      if (nodeId === 'A0-3G') throw new Error('no such node');
      return link(noteId, nodeId);
    };
    expect(await linkTicketNotes(w.deps, BASE)).toEqual(['BUG-8']);
    expect(w.lines.join('\n')).toContain("could not link BUG-7's note to A0-3G: no such node");
    // The failed one is recorded as written, so the next run does not write a second note for it.
    expect(await linkTicketNotes(w.deps, BASE)).toEqual([]);
    expect(w.created).toHaveLength(2);

    const none = notesWorld([{ key: 'BUG-9', summary: 'c', nodeId: 'C2-5J' }]);
    expect(await linkTicketNotes(none.deps, '')).toEqual([]);
    expect(none.created).toEqual([]);
  });

  it('runs one at a time', async () => {
    let runs = 0;
    let release: (keys: string[]) => void = () => undefined;
    const flight = singleFlight(() => {
      runs += 1;
      return new Promise<string[]>((resolve) => {
        release = resolve;
      });
    });
    const a = flight();
    const b = flight();
    release(['BUG-7']);
    expect(await a).toEqual(['BUG-7']);
    expect(await b).toEqual(['BUG-7']);
    expect(runs).toBe(1);
    void flight();
    expect(runs).toBe(2);
    release([]);
  });
});

describe('the pane rows', () => {
  it('say who opened the session and which note holds its ticket link', () => {
    const merge = { mergeState: null, mergeSentAt: null, mergeDoneAt: null, mergeDetail: null, lastReply: null, lastPromptSeq: null };
    const rows = [
      { key: 'BUG-7', summary: 's', spawnedAt: NOW, sessionId: 'sid-1', nodeId: 'A0-3G', repo: 'r', lastPromptAt: null, source: 'manual' as const, noteId: 'N-001', ...merge },
      { key: 'BUG-8', summary: 's', spawnedAt: SINCE, sessionId: 'sid-2', nodeId: null, repo: 'r', lastPromptAt: null, source: 'watch' as const, noteId: null, ...merge },
    ];
    const out = ticketSessions(rows, new Map(), BASE);
    expect(out[0]).toMatchObject({ key: 'BUG-7', source: 'manual', note_id: 'N-001', url: `${BASE}/browse/BUG-7` });
    expect(out[1]).toMatchObject({ key: 'BUG-8', source: 'watch', note_id: null });
  });
});

describe('parseJiraWatch with the watch off', () => {
  it('keeps the address, the checkout and the session settings, for a start by hand', () => {
    const off = parseJiraWatch({ NOTESD_JIRA_WATCH: 'off', JIRA_WATCH_BASE_URL: 'https://jira.test/', JIRA_WATCH_REPO_DIR: '/repo', JIRA_WATCH_MODEL: 'claude-opus-5-5' });
    expect(off).toMatchObject({ enabled: false, baseUrl: 'https://jira.test', repoDir: '/repo', model: 'claude-opus-5-5', permissionMode: 'auto' });
    expect(parseJiraWatch({})).toEqual(DEFAULT_JIRA_WATCH_CONFIG);
  });
});
