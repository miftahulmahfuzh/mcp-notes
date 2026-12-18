import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { jiraWatchIssues, jiraWatchState } from '../db/schema.js';
import { MERGE_RESULTS, type MergeResult } from './markers.js';
import type { TicketSource } from './prompt.js';
import type { WatchStore } from './watch.js';

const ERROR_MAX = 500;

/**
 * Where the auto-merge queue is with a ticket. Null (on the row): never typed into. `sent`: claimed, and the prompt is
 * being or was typed. The three results are final: a ticket is typed into at most once, ever.
 */
export type MergeState = 'sent' | MergeResult;
const MERGE_STATES: readonly MergeState[] = ['sent', ...MERGE_RESULTS];

/** The auto-merge switch and the queue's halt, as stored. */
export interface AutoMergeState {
  enabled: boolean;
  /** The ticket whose merge failed, why, and when; null while the queue may run. */
  halted: { key: string; reason: string; at: Date } | null;
}

/** The newest stored reply of a session: `seq` is the number of the prompt it answers. */
export interface LastReply {
  seq: number;
  at: Date | null;
  text: string;
}

export interface TicketSessionRow {
  key: string;
  summary: string;
  spawnedAt: Date;
  sessionId: string | null;
  nodeId: string | null;
  repo: string | null;
  /** The newest stored prompt after the first (the first is the watch's own); null while there is none. */
  lastPromptAt: Date | null;
  source: TicketSource;
  noteId: string | null;
  mergeState: MergeState | null;
  mergeSentAt: Date | null;
  mergeDoneAt: Date | null;
  mergeDetail: string | null;
  /** The session's reply with the highest `seq`; null while it has none. */
  lastReply: LastReply | null;
  /** The highest stored prompt `seq`; null while none is stored. The reply answers the last prompt when the two are equal. */
  lastPromptSeq: number | null;
}

function dateOrNull(value: Date | string | null): Date | null {
  return value === null ? null : new Date(value);
}

function mergeStateOf(value: string | null): MergeState | null {
  return MERGE_STATES.find((s) => s === value) ?? null;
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
   * Every ticket a session was opened for, with what the session tables know of that session: its node, when a prompt
   * was last typed into it (the newest stored prompt after the first, which is the watch's own), the number of its
   * newest prompt, and its newest reply. Also the auto-merge queue's state of the ticket.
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
      last_prompt_seq: number | null;
      source: string;
      note_id: string | null;
      merge_state: string | null;
      merge_sent_at: Date | string | null;
      merge_done_at: Date | string | null;
      merge_detail: string | null;
      reply_seq: number | null;
      reply_at: Date | string | null;
      reply_text: string | null;
    }>(sql`
      select i.key, i.summary, i.spawned_at, i.session_id, i.source, i.note_id,
             i.merge_state, i.merge_sent_at, i.merge_done_at, i.merge_detail,
             s.node_id, s.repo,
             (select max(p.at) from cc_session_prompts p where p.session_id = i.session_id and p.seq > 1) as last_prompt_at,
             (select max(p.seq) from cc_session_prompts p where p.session_id = i.session_id) as last_prompt_seq,
             r.seq as reply_seq, r.at as reply_at, r.text as reply_text
      from jira_watch_issues i
      left join cc_sessions s on s.session_id = i.session_id
      left join lateral (
        select x.seq, x.at, x.text from cc_session_replies x where x.session_id = i.session_id order by x.seq desc limit 1
      ) r on true
      where i.status = 'spawned' and i.spawned_at is not null`);
    return rows.rows.map((r) => ({
      key: r.key,
      summary: r.summary,
      spawnedAt: new Date(r.spawned_at),
      sessionId: r.session_id,
      nodeId: r.node_id,
      repo: r.repo,
      lastPromptAt: dateOrNull(r.last_prompt_at),
      source: r.source === 'manual' ? 'manual' : 'watch',
      noteId: r.note_id,
      mergeState: mergeStateOf(r.merge_state),
      mergeSentAt: dateOrNull(r.merge_sent_at),
      mergeDoneAt: dateOrNull(r.merge_done_at),
      mergeDetail: r.merge_detail,
      lastReply: r.reply_seq === null || r.reply_text === null ? null : { seq: Number(r.reply_seq), at: dateOrNull(r.reply_at), text: r.reply_text },
      lastPromptSeq: r.last_prompt_seq === null ? null : Number(r.last_prompt_seq),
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

  /** The switch and the halt. Creates nothing: a database never switched answers off and not halted. */
  async autoMerge(): Promise<AutoMergeState> {
    const rows = await this.db
      .select({
        enabled: jiraWatchState.autoMerge,
        key: jiraWatchState.autoMergeHaltedKey,
        reason: jiraWatchState.autoMergeHaltedReason,
        at: jiraWatchState.autoMergeHaltedAt,
      })
      .from(jiraWatchState)
      .where(eq(jiraWatchState.id, 1));
    const row = rows[0];
    if (row === undefined) return { enabled: false, halted: null };
    const halted = row.key !== null && row.reason !== null && row.at !== null ? { key: row.key, reason: row.reason, at: row.at } : null;
    return { enabled: row.enabled, halted };
  }

  /**
   * Store the switch. A switch flipped before the watch ever ran creates the one row, with `since = now`: the watch,
   * when it is turned on later, then counts from this moment.
   */
  async setAutoMerge(enabled: boolean, now: Date): Promise<AutoMergeState> {
    await this.db
      .insert(jiraWatchState)
      .values({ id: 1, since: now, autoMerge: enabled })
      .onConflictDoUpdate({ target: jiraWatchState.id, set: { autoMerge: enabled } });
    return this.autoMerge();
  }

  /** Stop the queue at `key`: nothing more is typed until clearAutoMergeHalt. The reason is cut to 500 characters. */
  async haltAutoMerge(key: string, reason: string, at: Date): Promise<void> {
    const halt = { autoMergeHaltedKey: key, autoMergeHaltedReason: reason.slice(0, ERROR_MAX), autoMergeHaltedAt: at };
    await this.db
      .insert(jiraWatchState)
      .values({ id: 1, since: at, ...halt })
      .onConflictDoUpdate({ target: jiraWatchState.id, set: halt });
  }

  /** The owner's resume: the halt goes, the failed ticket stays `failed`. With no halt stored it changes nothing. */
  async clearAutoMergeHalt(): Promise<AutoMergeState> {
    await this.db
      .update(jiraWatchState)
      .set({ autoMergeHaltedKey: null, autoMergeHaltedReason: null, autoMergeHaltedAt: null })
      .where(eq(jiraWatchState.id, 1));
    return this.autoMerge();
  }

  /**
   * null -> 'sent', written BEFORE the prompt is typed. One conditional update, so of two claims at once exactly one
   * wins. False when the ticket has no opened session, or its merge_state was not null (claimed already, or final).
   */
  async claimMerge(key: string, at: Date): Promise<boolean> {
    const rows = await this.db
      .update(jiraWatchIssues)
      .set({ mergeState: 'sent', mergeSentAt: at })
      .where(and(eq(jiraWatchIssues.key, key), eq(jiraWatchIssues.status, 'spawned'), isNull(jiraWatchIssues.mergeState)))
      .returning({ key: jiraWatchIssues.key });
    return rows.length > 0;
  }

  /** 'sent' -> a final state, with the time and a detail cut to 500 characters. A ticket that is not 'sent' is left as it is. */
  async finishMerge(key: string, state: MergeResult, detail: string | null, at: Date): Promise<void> {
    await this.db
      .update(jiraWatchIssues)
      .set({ mergeState: state, mergeDoneAt: at, mergeDetail: detail === null ? null : detail.slice(0, ERROR_MAX) })
      .where(and(eq(jiraWatchIssues.key, key), eq(jiraWatchIssues.mergeState, 'sent')));
  }
}
