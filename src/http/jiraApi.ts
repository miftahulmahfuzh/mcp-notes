import { Hono } from 'hono';
import { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { JiraWatchRepo } from '../jira/repo.js';
import { ticketSessions, type TicketSession } from '../jira/sessionsView.js';
import { createTicketSessions, type TicketSessions } from '../jira/start.js';
import { readLiveRegistry, type LiveSession } from '../sessions/registry.js';
import { isLoopbackUrl } from './sameOrigin.js';

export interface JiraApiOptions {
  /** Tests pass a fake; default: Claude Code's live-session registry under CLAUDE_HOME. */
  live?: () => Promise<Map<string, LiveSession>>;
  /** Tests pass a fake; default: the real Jira, tmux and notes service. */
  tickets?: TicketSessions;
}

/** `{ticket}`: a key or its address on the configured Jira. Unknown keys are refused, like every other body here. */
export const startTicketBodySchema = z.strictObject({ ticket: z.string().min(1).max(500) });

/**
 * GET  /api/jira/sessions   the sessions opened for tickets, for the `/jira-sessions` pane (claude/mods/jira-sessions).
 *                           Reads this machine's database and live registry only; Jira is not asked. `watching` is
 *                           false when the watch is off, and the sessions opened earlier are still listed. Reading
 *                           the list also links the ticket note of any session whose node has appeared since.
 * POST /api/jira/sessions   `/fix-jira-ticket`: start a ticket's session by hand. Loopback only: it opens a Claude
 *                           Code session on this machine, so a page of another site must not be able to ask for one.
 */
export function jiraApiRoutes(deps: AppDeps, options: JiraApiOptions = {}): Hono {
  const r = new Hono();
  const repo = new JiraWatchRepo(deps.db);
  const live = options.live ?? (() => readLiveRegistry({ claudeHome: deps.config.sessions.claudeHome }));
  const tickets = options.tickets ?? createTicketSessions(deps);

  const listing = async (): Promise<TicketSession[]> => {
    const [rows, alive] = await Promise.all([repo.sessions(), live().catch(() => new Map<string, LiveSession>())]);
    return ticketSessions(rows, alive, tickets.baseUrl);
  };

  r.get('/api/jira/sessions', async (c) => {
    await tickets.linkNotes();
    return c.json({ watching: deps.config.jiraWatch?.enabled === true, sessions: await listing() });
  });

  r.post('/api/jira/sessions', async (c) => {
    // Claude Code sends no Origin. A browser does, and only the wall's own (loopback) page may ask.
    const origin = c.req.header('origin');
    if (!isLoopbackUrl(c.req.url) || (origin !== undefined && !isLoopbackUrl(origin))) {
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
