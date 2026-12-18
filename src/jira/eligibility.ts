import type { LiveSession } from '../sessions/registry.js';
import { sessionReportOf, type SessionReport } from './markers.js';
import type { TicketSessionRow } from './repo.js';

/**
 * The session's report: the `JIRA-SESSION-RESULT:` value of its newest reply, but only when that reply answers its
 * newest prompt. A reply to an older prompt says nothing about what the session is doing now.
 */
export function reportOf(row: TicketSessionRow): SessionReport | null {
  const reply = row.lastReply;
  if (reply === null || row.lastPromptSeq === null || reply.seq !== row.lastPromptSeq) return null;
  return sessionReportOf(reply.text);
}

/**
 * Free to be typed into: closed, or running and `idle` by Claude Code's own word. A running session with no status
 * (or any other) counts as busy: the queue never guesses.
 */
function free(row: TicketSessionRow, live: ReadonlyMap<string, LiveSession>): boolean {
  const alive = row.sessionId === null ? undefined : live.get(row.sessionId);
  return alive === undefined || alive.status === 'idle';
}

/**
 * The tickets the auto-merge queue may type `p` into, the one to take first at the head: never typed into, with a
 * session and a node, free, and the reply to its last prompt says `ready-fix` or `ready-no-fix`. Who opened the
 * session (the watch, or the owner with /fix-jira-ticket) is not looked at. Oldest opened first, then by key. Whether
 * the switch is on, a halt is stored or a merge is in flight is the caller's to check.
 */
export function eligibleForMerge(rows: readonly TicketSessionRow[], live: ReadonlyMap<string, LiveSession>): TicketSessionRow[] {
  return rows
    .filter((row) => {
      if (row.mergeState !== null || row.sessionId === null || row.nodeId === null) return false;
      if (!free(row, live)) return false;
      const report = reportOf(row);
      return report === 'ready-fix' || report === 'ready-no-fix';
    })
    .sort((a, b) => a.spawnedAt.getTime() - b.spawnedAt.getTime() || a.key.localeCompare(b.key));
}
