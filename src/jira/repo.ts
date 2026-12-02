import { eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraWatchIssues, jiraWatchState } from '../db/schema.js';
import type { WatchStore } from './watch.js';

const ERROR_MAX = 500;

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

  async spawnedSince(from: Date): Promise<number> {
    const rows = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(jiraWatchIssues)
      .where(gte(jiraWatchIssues.spawnedAt, from));
    return rows[0]?.n ?? 0;
  }

  async recordSpawned(issue: { key: string; summary: string; created: Date }, window: string, at: Date): Promise<void> {
    await this.db
      .insert(jiraWatchIssues)
      .values({ key: issue.key, summary: issue.summary, issueCreatedAt: issue.created, status: 'spawned', attempts: 1, window, spawnedAt: at, seenAt: at })
      .onConflictDoUpdate({
        target: jiraWatchIssues.key,
        set: { status: 'spawned', window, spawnedAt: at, lastError: null, attempts: sql`${jiraWatchIssues.attempts} + 1` },
      });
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
