import { Hono } from 'hono';
import type { AppDeps } from '../deps.js';
import { JiraWatchRepo } from '../jira/repo.js';
import { ticketSessions } from '../jira/sessionsView.js';
import { readLiveRegistry, type LiveSession } from '../sessions/registry.js';

export interface JiraApiOptions {
  /** Tests pass a fake; default: Claude Code's live-session registry under CLAUDE_HOME. */
  live?: () => Promise<Map<string, LiveSession>>;
}

/**
 * GET /api/jira/sessions   the sessions the Jira watch opened, for the `/jira-sessions` pane (claude/mods/jira-sessions).
 * Reads this machine's database and live registry only; Jira is not asked. `watching` is false when the watch is off,
 * and the sessions it opened earlier are still listed.
 */
export function jiraApiRoutes(deps: AppDeps, options: JiraApiOptions = {}): Hono {
  const r = new Hono();
  const repo = new JiraWatchRepo(deps.db);
  const live = options.live ?? (() => readLiveRegistry({ claudeHome: deps.config.sessions.claudeHome }));
  r.get('/api/jira/sessions', async (c) => {
    const cfg = deps.config.jiraWatch;
    const [rows, alive] = await Promise.all([repo.sessions(), live().catch(() => new Map<string, LiveSession>())]);
    return c.json({ watching: cfg?.enabled === true, sessions: ticketSessions(rows, alive, cfg?.baseUrl ?? '') });
  });
  return r;
}
