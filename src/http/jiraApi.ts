import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { JiraWatchRepo, type AutoMergeState } from '../jira/repo.js';
import { autoMergeView, ticketSessions, type AutoMergeView, type TicketSession } from '../jira/sessionsView.js';
import { createTicketSessions, type TicketSessions } from '../jira/start.js';
import { readLiveRegistry, type LiveSession } from '../sessions/registry.js';
import type { SessionResumer } from '../sessions/resume.js';
import { defaultSessionResumer } from './sessionResume.js';
import { isLoopbackUrl } from './sameOrigin.js';

/** What the routes use of JiraWatchRepo. */
export type JiraApiStore = Pick<JiraWatchRepo, 'sessions' | 'autoMerge' | 'setAutoMerge' | 'clearAutoMergeHalt'>;

export interface JiraApiOptions {
  /** Tests pass a fake; default: Claude Code's live-session registry under CLAUDE_HOME. */
  live?: () => Promise<Map<string, LiveSession>>;
  /** Tests pass a fake; default: the real Jira, tmux and notes service. */
  tickets?: TicketSessions;
  /** createApp passes the one it shares with the wall and the MCP tool; default: defaultSessionResumer(deps), made on first use. */
  resumer?: SessionResumer;
  /** Tests pass a fake; default: JiraWatchRepo on this machine's database. */
  store?: JiraApiStore;
  /** Tests pass a fixed clock; default: the real one. */
  now?: () => Date;
  /** Default: console.log. */
  log?: (line: string) => void;
}

/** `{ticket}`: a key or its address on the configured Jira. Unknown keys are refused, like every other body here. */
export const startTicketBodySchema = z.strictObject({ ticket: z.string().min(1).max(500) });

/** `{enabled}`: the auto-merge switch's new value. Nothing else is accepted. */
export const autoMergeBodySchema = z.strictObject({ enabled: z.boolean() });

/**
 * GET  /api/jira/sessions   the sessions opened for tickets, for the `/jira-sessions` pane (claude/mods/jira-sessions).
 *                           Reads this machine's database and live registry only; Jira is not asked. `watching` is
 *                           false when the watch is off, and the sessions opened earlier are still listed. Reading
 *                           the list also links the ticket note of any session whose node has appeared since.
 *                           `auto_merge` is the stored switch and halt, the merge in flight and what would be taken next.
 * POST /api/jira/sessions   `/fix-jira-ticket`: start a ticket's session by hand. Loopback only: it opens a Claude
 *                           Code session on this machine, so a page of another site must not be able to ask for one.
 * POST /api/jira/sessions/:key/go   the pane's go button: show the ticket's session. A running one is switched to;
 *                           a closed one is resumed (`claude --resume`, with the ticket sessions' permission mode) in a
 *                           new tmux window named after the ticket. Never a second copy of a running session. Loopback only.
 * POST /api/jira/auto-merge `{enabled}`: store the auto-merge switch. Loopback only: switched on, it makes this machine
 *                           merge and deploy, so a page of another site must not be able to flip it.
 * POST /api/jira/auto-merge/resume   clear the queue's halt; the failed ticket stays failed. Loopback only.
 */
export function jiraApiRoutes(deps: AppDeps, options: JiraApiOptions = {}): Hono {
  const r = new Hono();
  const store = options.store ?? new JiraWatchRepo(deps.db);
  const live = options.live ?? (() => readLiveRegistry({ claudeHome: deps.config.sessions.claudeHome }));
  const tickets = options.tickets ?? createTicketSessions(deps);
  const now = options.now ?? (() => new Date());
  const log = options.log ?? ((line: string) => console.log(line));

  // Claude Code sends no Origin. A browser does, and only the wall's own (loopback) page may ask.
  const fromThisMachine = (url: string, origin: string | undefined): boolean => isLoopbackUrl(url) && (origin === undefined || isLoopbackUrl(origin));

  const snapshot = async (): Promise<{ rows: Awaited<ReturnType<JiraApiStore['sessions']>>; alive: Map<string, LiveSession> }> => {
    const [rows, alive] = await Promise.all([store.sessions(), live().catch(() => new Map<string, LiveSession>())]);
    return { rows, alive };
  };

  const listing = async (): Promise<TicketSession[]> => {
    const { rows, alive } = await snapshot();
    return ticketSessions(rows, alive, tickets.baseUrl);
  };

  const autoMergeNow = async (state: AutoMergeState): Promise<AutoMergeView> => {
    const { rows, alive } = await snapshot();
    return autoMergeView(state, rows, alive);
  };

  r.get('/api/jira/sessions', async (c) => {
    await tickets.linkNotes();
    const [{ rows, alive }, state] = await Promise.all([snapshot(), store.autoMerge()]);
    return c.json({
      watching: deps.config.jiraWatch?.enabled === true,
      auto_merge: autoMergeView(state, rows, alive),
      sessions: ticketSessions(rows, alive, tickets.baseUrl),
    });
  });

  r.post('/api/jira/auto-merge', async (c) => {
    if (!fromThisMachine(c.req.url, c.req.header('origin'))) {
      return c.json({ error: 'forbidden', message: 'Switching auto-merge is for this machine only.' }, 403);
    }
    const parsed = autoMergeBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_body', message: 'Send {"enabled": true} or {"enabled": false}.' }, 400);
    const state = await store.setAutoMerge(parsed.data.enabled, now());
    log(`[notesd] jira auto-merge: switched ${state.enabled ? 'on' : 'off'}`);
    return c.json({ auto_merge: await autoMergeNow(state) }, 200);
  });

  r.post('/api/jira/auto-merge/resume', async (c) => {
    if (!fromThisMachine(c.req.url, c.req.header('origin'))) {
      return c.json({ error: 'forbidden', message: 'Resuming the auto-merge queue is for this machine only.' }, 403);
    }
    const before = await store.autoMerge();
    const state = await store.clearAutoMergeHalt();
    if (before.halted !== null) log(`[notesd] jira auto-merge: queue resumed (was halted at ${before.halted.key}; it stays failed)`);
    return c.json({ auto_merge: await autoMergeNow(state) }, 200);
  });

  let resumer = options.resumer;
  const getResumer = (): SessionResumer => {
    resumer ??= defaultSessionResumer(deps);
    return resumer;
  };

  r.post('/api/jira/sessions/:key/go', async (c) => {
    if (!fromThisMachine(c.req.url, c.req.header('origin'))) {
      return c.json({ error: 'forbidden', message: 'Going to a ticket session is for this machine only.' }, 403);
    }
    const key = c.req.param('key').trim().toUpperCase();
    const row = (await store.sessions()).find((s) => s.key === key);
    if (row === undefined) return c.json({ error: 'unknown_session', message: `No session was opened for ${key}.`, key }, 404);
    if (row.nodeId === null) {
      return c.json({ error: 'no_node', message: `The session of ${key} never reported itself, so there is nothing to resume.`, key }, 409);
    }
    // `claude --resume` does not bring the permission mode back; a ticket's session keeps the one it was opened with.
    const mode = deps.config.jiraWatch?.permissionMode;
    const out = await getResumer().resume(row.nodeId, { claudeArgs: mode ? ['--permission-mode', mode] : [] });
    if (out.status === 200) return c.json({ key, ...out.body }, 200);
    const body = out.body;
    const message =
      body.error === 'no_tmux'
        ? 'There is no tmux server to open the session in. Start tmux and press go again.'
        : body.error === 'live_outside_tmux'
          ? `The session of ${key} is running outside tmux (pid ${body.pid}); it was not resumed a second time.`
          : body.error === 'not_on_this_machine'
            ? `The session of ${key} ran on ${body.host}, not on this machine.`
            : body.error === 'spawn_failed'
              ? body.message
              : `The session of ${key} is no longer known.`;
    return c.json({ ...body, key, message }, out.status);
  });

  r.post('/api/jira/sessions', async (c) => {
    if (!fromThisMachine(c.req.url, c.req.header('origin'))) {
      return c.json({ error: 'forbidden', message: 'Starting a ticket session is for this machine only.' }, 403);
    }
    const parsed = startTicketBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_body', message: 'Send {"ticket": "<KEY or its Jira address>"}.' }, 400);

    let result: Awaited<ReturnType<TicketSessions['startByHand']>>;
    try {
      result = await tickets.startByHand(parsed.data.ticket);
    } catch (err) {
      // Jira did not answer or refused the credentials. Nothing was opened or recorded.
      return c.json({ error: 'jira_unreachable', message: err instanceof Error ? err.message : String(err) }, 502);
    }
    switch (result.status) {
      case 'opened': {
        const session = (await listing()).find((s) => s.key === result.key) ?? null;
        return c.json({ status: 'opened', key: result.key, window: result.window, session }, 201);
      }
      case 'already_started': {
        const session = (await listing()).find((s) => s.key === result.key) ?? null;
        return c.json({ error: 'already_started', message: `${result.key} already has a session. Nothing was started.`, key: result.key, session }, 409);
      }
      case 'invalid_ticket':
        return c.json({ error: 'invalid_ticket', message: 'That is not a Jira key (like ABC-123) or a ticket address.' }, 400);
      case 'other_host':
        return c.json({ error: 'other_host', message: `That address is not on the configured Jira (${tickets.baseUrl}).` }, 400);
      case 'unknown_ticket':
        return c.json({ error: 'unknown_ticket', message: 'Jira has no such ticket that these credentials can see.' }, 404);
      case 'no_tmux':
        return c.json({ error: 'no_tmux', message: 'There is no tmux server to open the session in. Start tmux and run it again.' }, 503);
      case 'not_configured':
        return c.json({ error: 'not_configured', message: 'Set JIRA_WATCH_BASE_URL and JIRA_WATCH_REPO_DIR for the daemon first.' }, 503);
      case 'failed':
        return c.json({ error: 'failed', message: result.message }, 500);
    }
  });
  return r;
}
