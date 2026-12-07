import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraWatchIssues, jiraWatchState } from '../db/schema.js';
import type { TicketSource } from './prompt.js';
import type { WatchStore } from './watch.js';

const ERROR_MAX = 500;

export interface TicketSessionRow {
  key: string;
  summary: string;
  spawnedAt: Date;
  sessionId: string | null;
  nodeId: string | null;
  repo: string | null;
  lastPromptAt: Date | null;
  source: TicketSource;
  noteId: string | null;
}

/** The only writer of `jira_watch_state` and `jira_watch_issues`. */
export class JiraWatchRepo implements WatchStore {
  constructor(private readonly db: Db) {}

  /** When this machine first watched: stored on the first call, the same answer ever after. */
  async since(now: Date): Promise<Date> {
    await this.db.insert(jiraWatchState).values({ id: 1, since: now }).onConflictDoNothing();
    const rows = await this.db.select({ since: jiraWatchState.since }).from(jiraWatchState).where(eq(jiraWatchState.id, 1));
    return rows[0]?.since ?? now;
  }

  async known(): Promise<Map<string, { status: 'spawned' | 'failed'; attempts: number }>> {
    const rows = await this.db
      .select({ key: jiraWatchIssues.key, status: jiraWatchIssues.status, attempts: jiraWatchIssues.attempts })
      .from(jiraWatchIssues);
    return new Map(rows.map((r) => [r.key, { status: r.status === 'spawned' ? 'spawned' : 'failed', attempts: r.attempts }]));
  }

  async hasSession(key: string): Promise<boolean> {
    const rows = await this.db
      .select({ key: jiraWatchIssues.key })
      .from(jiraWatchIssues)
      .where(and(eq(jiraWatchIssues.key, key), eq(jiraWatchIssues.status, 'spawned')));
    return rows.length > 0;
  }

  /** Sessions the watch opened since `from`. One the owner started by hand is theirs and does not use up the watch's cap. */
  async spawnedSince(from: Date): Promise<number> {
    const rows = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(jiraWatchIssues)
      .where(and(gte(jiraWatchIssues.spawnedAt, from), eq(jiraWatchIssues.source, 'watch')));
    return rows[0]?.n ?? 0;
  }

  async recordSpawned(
    issue: { key: string; summary: string; created: Date },
    opened: { window: string; sessionId: string },
    at: Date,
    source: TicketSource = 'watch',
  ): Promise<void> {
    const { window, sessionId } = opened;
    await this.db
      .insert(jiraWatchIssues)
      .values({ key: issue.key, summary: issue.summary, issueCreatedAt: issue.created, status: 'spawned', attempts: 1, window, sessionId, source, spawnedAt: at, seenAt: at })
      .onConflictDoUpdate({
        target: jiraWatchIssues.key,
        set: { status: 'spawned', window, sessionId, source, spawnedAt: at, lastError: null, attempts: sql`${jiraWatchIssues.attempts} + 1` },
      });
  }

  /** Tickets whose session has a node by now and no link note yet: what linkTicketNotes works through. */
  async withoutNote(): Promise<Array<{ key: string; summary: string; nodeId: string }>> {
    const rows = await this.db.execute<{ key: string; summary: string; node_id: string }>(sql`
      select i.key, i.summary, s.node_id
      from jira_watch_issues i
      join cc_sessions s on s.session_id = i.session_id
      where i.status = 'spawned' and i.note_id is null and s.node_id is not null
      order by i.spawned_at`);
    return rows.rows.map((r) => ({ key: r.key, summary: r.summary, nodeId: r.node_id }));
  }

  async setNote(key: string, noteId: string): Promise<void> {
    await this.db.update(jiraWatchIssues).set({ noteId }).where(eq(jiraWatchIssues.key, key));
  }

  /**
   * Every ticket a session was opened for, with what the session tables know of that session: its node, and when
   * the owner last typed into it (the newest stored prompt after the first, which is the watch's own).
   */
  async sessions(): Promise<TicketSessionRow[]> {
    const rows = await this.db.execute<{
      key: string;
      summary: string;
      spawned_at: Date | string;
      session_id: string | null;
      node_id: string | null;
      repo: string | null;
      last_prompt_at: Date | string | null;
      source: string;
      note_id: string | null;
    }>(sql`
      select i.key, i.summary, i.spawned_at, i.session_id, i.source, i.note_id, s.node_id, s.repo,
             (select max(p.at) from cc_session_prompts p where p.session_id = i.session_id and p.seq > 1) as last_prompt_at
      from jira_watch_issues i
      left join cc_sessions s on s.session_id = i.session_id
      where i.status = 'spawned' and i.spawned_at is not null`);
    return rows.rows.map((r) => ({
      key: r.key,
      summary: r.summary,
      spawnedAt: new Date(r.spawned_at),
      sessionId: r.session_id,
      nodeId: r.node_id,
      repo: r.repo,
      lastPromptAt: r.last_prompt_at === null ? null : new Date(r.last_prompt_at),
      source: r.source === 'manual' ? 'manual' : 'watch',
      noteId: r.note_id,
    }));
  }

  async recordFailed(issue: { key: string; summary: string; created: Date }, message: string, at: Date): Promise<void> {
    const lastError = message.slice(0, ERROR_MAX);
    await this.db
      .insert(jiraWatchIssues)
      .values({ key: issue.key, summary: issue.summary, issueCreatedAt: issue.created, status: 'failed', attempts: 1, lastError, seenAt: at })
      .onConflictDoUpdate({
        target: jiraWatchIssues.key,
        set: { status: 'failed', lastError, attempts: sql`${jiraWatchIssues.attempts} + 1` },
      });
  }
}
