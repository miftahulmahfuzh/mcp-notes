import type { LiveSession } from '../sessions/registry.js';
import { eligibleForMerge, reportOf } from './eligibility.js';
import type { SessionReport } from './markers.js';
import type { AutoMergeState, MergeState, TicketSessionRow } from './repo.js';

/** The auto-merge queue's record of one ticket. Times are ISO 8601 UTC. */
export interface TicketMerge {
  state: MergeState;
  sent_at: string;
  /** Null while `state` is `sent`. */
  done_at: string | null;
  /** Why it failed, or what the session said; null when there is nothing to say. */
  detail: string | null;
}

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
  /** When a prompt was last typed into it (by the owner or the auto-merge queue); null while only the first prompt is there. */
  last_prompt_at: string | null;
  /** What the list is sorted by, newest first: the later of the two times above. */
  sort_at: string;
  /** `watch`: the watch opened it. `manual`: the owner did, with `/fix-jira-ticket`. */
  source: 'watch' | 'manual';
  /** The note with the ticket's link that is linked to the session's node; null until the node exists. */
  note_id: string | null;
  /** The `JIRA-SESSION-RESULT:` of the reply to the last prompt; null when that reply is missing or has none readable. */
  report: SessionReport | null;
  /** Null until the auto-merge queue claims the ticket. */
  merge: TicketMerge | null;
  /** Who typed `last_prompt_at`: `auto` (the queue), `owner`, or null with it. Rule: lastPromptBy. */
  last_prompt_by: 'owner' | 'auto' | null;
}

/** The pane's auto-merge header. */
export interface AutoMergeView {
  /** The stored switch; false on a database never switched. */
  enabled: boolean;
  halted: { key: string; reason: string; at: string } | null;
  /** The ticket whose merge is in flight (`sent`); null when none is. */
  current: string | null;
  /** The tickets the queue would take, in its order; empty while the switch is off. */
  queued: string[];
}

function paneOf(tmux: string | null): string | null {
  const m = tmux === null ? null : /(%\d+)$/.exec(tmux);
  return m === null ? null : m[1]!;
}

function mergeOf(row: TicketSessionRow): TicketMerge | null {
  if (row.mergeState === null || row.mergeSentAt === null) return null;
  return {
    state: row.mergeState,
    sent_at: row.mergeSentAt.toISOString(),
    done_at: row.mergeDoneAt === null ? null : row.mergeDoneAt.toISOString(),
    detail: row.mergeDetail,
  };
}

/**
 * Who typed the newest prompt after the first. `auto` when it falls inside the queue's one merge of this ticket: at or
 * after `merge_sent_at` (the claim is written before the prompt is typed, so the queue's own prompt is never earlier)
 * and, once the merge has ended, at or before `merge_done_at` (the result is recorded after the reply that carries it,
 * so a later prompt is the owner's). Everything else is `owner`; null while only the first prompt is stored. A prompt
 * the owner types while the queue's merge is still running counts as `auto`: time cannot tell the two apart, and the
 * pane only uses this for a label.
 */
export function lastPromptBy(row: TicketSessionRow): 'owner' | 'auto' | null {
  const at = row.lastPromptAt;
  if (at === null) return null;
  const sent = row.mergeSentAt;
  const done = row.mergeDoneAt;
  if (sent !== null && at.getTime() >= sent.getTime() && (done === null || at.getTime() <= done.getTime())) return 'auto';
  return 'owner';
}

/** The pane's list: a ticket moves to the top when its session opens and again each time a prompt is typed into it. */
export function ticketSessions(rows: readonly TicketSessionRow[], live: ReadonlyMap<string, LiveSession>, baseUrl: string): TicketSession[] {
  return rows
    .map((row): TicketSession => {
      const alive = row.sessionId === null ? undefined : live.get(row.sessionId);
      const sortAt = row.lastPromptAt !== null && row.lastPromptAt > row.spawnedAt ? row.lastPromptAt : row.spawnedAt;
      return {
        key: row.key,
        url: `${baseUrl}/browse/${row.key}`,
        summary: row.summary,
        node_id: row.nodeId,
        repo: row.repo,
        state: alive === undefined ? 'closed' : 'running',
        status: alive?.status ?? null,
        pane: alive === undefined ? null : paneOf(alive.tmux),
        spawned_at: row.spawnedAt.toISOString(),
        last_prompt_at: row.lastPromptAt === null ? null : row.lastPromptAt.toISOString(),
        sort_at: sortAt.toISOString(),
        source: row.source,
        note_id: row.noteId,
        report: reportOf(row),
        merge: mergeOf(row),
        last_prompt_by: lastPromptBy(row),
      };
    })
    .sort((a, b) => (a.sort_at < b.sort_at ? 1 : a.sort_at > b.sort_at ? -1 : a.key.localeCompare(b.key)));
}

/** The switch and the halt as stored, the merge in flight, and what the queue would take next (by the queue's own rule). */
export function autoMergeView(state: AutoMergeState, rows: readonly TicketSessionRow[], live: ReadonlyMap<string, LiveSession>): AutoMergeView {
  return {
    enabled: state.enabled,
    halted: state.halted === null ? null : { key: state.halted.key, reason: state.halted.reason, at: state.halted.at.toISOString() },
    current: rows.find((r) => r.mergeState === 'sent')?.key ?? null,
    queued: state.enabled ? eligibleForMerge(rows, live).map((r) => r.key) : [],
  };
}
