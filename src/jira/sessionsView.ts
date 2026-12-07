import type { LiveSession } from '../sessions/registry.js';
import type { TicketSessionRow } from './repo.js';

/** One row of the `/jira-sessions` pane. Times are ISO 8601 UTC. */
export interface TicketSession {
  key: string;
  /** The ticket's page on Jira. */
  url: string;
  summary: string;
  /** Null until the session's first hook call made its node (a second or two after the window opens). */
  node_id: string | null;
  repo: string | null;
  /** `running`: the session is alive on this machine. `closed`: it is not. */
  state: 'running' | 'closed';
  /** `busy` or `idle` as Claude Code says of a running session; null when closed or unsaid. */
  status: string | null;
  /** The tmux pane of a running session (`%42`), to switch to; null when closed or outside tmux. */
  pane: string | null;
  spawned_at: string;
  /** When the owner last typed into it; null while only the watch's own first prompt is there. */
  last_prompt_at: string | null;
  /** What the list is sorted by, newest first: the later of the two times above. */
  sort_at: string;
  /** `watch`: the watch opened it. `manual`: the owner did, with `/fix-jira-ticket`. */
  source: 'watch' | 'manual';
  /** The note with the ticket's link that is linked to the session's node; null until the node exists. */
  note_id: string | null;
}

function paneOf(tmux: string | null): string | null {
  const m = tmux === null ? null : /(%\d+)$/.exec(tmux);
  return m === null ? null : m[1]!;
}

/** The pane's list: a ticket moves to the top when its session opens and again each time the owner types into it. */
export function ticketSessions(rows: readonly TicketSessionRow[], live: ReadonlyMap<string, LiveSession>, baseUrl: string): TicketSession[] {
  return rows
    .map((row) => {
      const alive = row.sessionId === null ? undefined : live.get(row.sessionId);
      const sortAt = row.lastPromptAt !== null && row.lastPromptAt > row.spawnedAt ? row.lastPromptAt : row.spawnedAt;
      return {
        key: row.key,
        url: `${baseUrl}/browse/${row.key}`,
        summary: row.summary,
        node_id: row.nodeId,
        repo: row.repo,
        state: alive === undefined ? ('closed' as const) : ('running' as const),
        status: alive?.status ?? null,
        pane: alive === undefined ? null : paneOf(alive.tmux),
        spawned_at: row.spawnedAt.toISOString(),
        last_prompt_at: row.lastPromptAt === null ? null : row.lastPromptAt.toISOString(),
        sort_at: sortAt.toISOString(),
        source: row.source,
        note_id: row.noteId,
      };
    })
    .sort((a, b) => (a.sort_at < b.sort_at ? 1 : a.sort_at > b.sort_at ? -1 : a.key.localeCompare(b.key)));
}
