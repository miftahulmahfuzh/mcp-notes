import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { Db } from '../../src/db/client.js'
import { JiraWatchRepo } from '../../src/jira/repo.js'
import { SessionsRepo } from '../../src/sessions/repo.js'
import { closeTestDb, openTestDb, truncateAll } from './setup.js'

// Made-up tickets only.
const T0 = new Date('2026-12-18T01:00:00.000Z')
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000)
const issue = (key: string) => ({ key, summary: `summary of ${key}`, created: at(-60) })

describe('JiraWatchRepo auto-merge', () => {
  let db: Db
  let repo: JiraWatchRepo

  beforeAll(() => {
    db = openTestDb()
  })
  afterAll(async () => {
    await closeTestDb(db)
  })
  beforeEach(async () => {
    await truncateAll(db)
    await db.execute(sql`truncate table jira_watch_issues, jira_watch_state`)
    repo = new JiraWatchRepo(db)
  })

  it('is off on a database never switched, and switching creates the one row and keeps since after that', async () => {
    expect(await repo.autoMerge()).toEqual({ enabled: false, halted: null })
    expect((await db.execute<{ n: number }>(sql`select count(*)::int as n from jira_watch_state`)).rows[0]).toEqual({ n: 0 })
    expect(await repo.setAutoMerge(true, at(0))).toEqual({ enabled: true, halted: null })
    expect(await repo.since(at(5))).toEqual(at(0))
    expect(await repo.setAutoMerge(false, at(10))).toEqual({ enabled: false, halted: null })
    expect(await repo.autoMerge()).toEqual({ enabled: false, halted: null })
    expect(await repo.since(at(20))).toEqual(at(0))
  })

  it('switching does not move the since the watch stored first', async () => {
    expect(await repo.since(at(0))).toEqual(at(0))
    await repo.setAutoMerge(true, at(30))
    expect(await repo.since(at(40))).toEqual(at(0))
  })

  it('halts with the key, the reason cut to 500 characters and the time, and clears only the halt', async () => {
    await repo.setAutoMerge(true, at(0))
    await repo.haltAutoMerge('BUG-7', 'x'.repeat(600), at(1))
    expect(await repo.autoMerge()).toEqual({ enabled: true, halted: { key: 'BUG-7', reason: 'x'.repeat(500), at: at(1) } })
    expect(await repo.clearAutoMergeHalt()).toEqual({ enabled: true, halted: null })
    expect(await repo.clearAutoMergeHalt()).toEqual({ enabled: true, halted: null })
  })

  it('a halt with no state row creates it, switch off', async () => {
    await repo.haltAutoMerge('BUG-7', 'the session closed without a result line', at(1))
    expect(await repo.autoMerge()).toEqual({ enabled: false, halted: { key: 'BUG-7', reason: 'the session closed without a result line', at: at(1) } })
  })

  it('claims a ticket once, only one with an opened session, and of two claims at once exactly one wins', async () => {
    await repo.recordSpawned(issue('BUG-7'), { window: 'work:1', sessionId: 'sid-7' }, at(0))
    await repo.recordSpawned(issue('BUG-8'), { window: 'work:2', sessionId: 'sid-8' }, at(0))
    await repo.recordFailed(issue('BUG-9'), 'no tmux', at(0))
    expect(await repo.claimMerge('BUG-7', at(1))).toBe(true)
    expect(await repo.claimMerge('BUG-7', at(2))).toBe(false)
    expect(await repo.claimMerge('BUG-9', at(2))).toBe(false)
    expect(await repo.claimMerge('BUG-404', at(2))).toBe(false)
    const both = await Promise.all([repo.claimMerge('BUG-8', at(3)), repo.claimMerge('BUG-8', at(3))])
    expect(both.filter(Boolean)).toHaveLength(1)
    const rows = new Map((await repo.sessions()).map((r) => [r.key, r]))
    expect(rows.get('BUG-7')).toMatchObject({ mergeState: 'sent', mergeSentAt: at(1), mergeDoneAt: null, mergeDetail: null })
  })

  it('finishes a sent merge once; a final state never changes, and an unclaimed ticket is left alone', async () => {
    await repo.recordSpawned(issue('BUG-7'), { window: 'work:1', sessionId: 'sid-7' }, at(0))
    await repo.recordSpawned(issue('BUG-8'), { window: 'work:2', sessionId: 'sid-8' }, at(0))
    await repo.claimMerge('BUG-7', at(1))
    await repo.finishMerge('BUG-7', 'failed', 'y'.repeat(600), at(5))
    await repo.finishMerge('BUG-7', 'merged', null, at(6))
    await repo.finishMerge('BUG-8', 'merged', null, at(6))
    expect(await repo.claimMerge('BUG-7', at(7))).toBe(false)
    const rows = new Map((await repo.sessions()).map((r) => [r.key, r]))
    expect(rows.get('BUG-7')).toMatchObject({ mergeState: 'failed', mergeSentAt: at(1), mergeDoneAt: at(5), mergeDetail: 'y'.repeat(500) })
    expect(rows.get('BUG-8')).toMatchObject({ mergeState: null, mergeSentAt: null, mergeDoneAt: null })
  })

  it('the database refuses merge columns that contradict each other, and a partial halt', async () => {
    await repo.recordSpawned(issue('BUG-7'), { window: 'work:1', sessionId: 'sid-7' }, at(0))
    await repo.setAutoMerge(false, at(0))
    await expect(db.execute(sql`update jira_watch_issues set merge_state = 'merged' where key = 'BUG-7'`)).rejects.toThrow()
    await expect(db.execute(sql`update jira_watch_issues set merge_state = 'done', merge_sent_at = now() where key = 'BUG-7'`)).rejects.toThrow()
    await expect(db.execute(sql`update jira_watch_issues set merge_sent_at = now() where key = 'BUG-7'`)).rejects.toThrow()
    await expect(db.execute(sql`update jira_watch_state set auto_merge_halted_key = 'BUG-7' where id = 1`)).rejects.toThrow()
  })

  it('reads the newest reply and the newest prompt number of the session', async () => {
    await repo.recordSpawned(issue('BUG-7'), { window: 'work:1', sessionId: 'sid-7' }, at(0))
    const session = await new SessionsRepo(db).ensureSession('sid-7', 'host-a')
    let [row] = await repo.sessions()
    expect(row).toMatchObject({ key: 'BUG-7', nodeId: session.nodeId, lastReply: null, lastPromptSeq: null, lastPromptAt: null })

    await db.execute(sql`insert into cc_session_prompts (session_id, seq, at, text) values ('sid-7', 1, ${at(1)}, 'the first prompt'), ('sid-7', 2, ${at(30)}, 'p')`)
    await db.execute(sql`insert into cc_session_replies (session_id, seq, at, text) values ('sid-7', 1, ${at(20)}, 'JIRA-SESSION-RESULT: ready-fix\nreport')`)
    ;[row] = await repo.sessions()
    expect(row).toMatchObject({ lastPromptSeq: 2, lastPromptAt: at(30), lastReply: { seq: 1, at: at(20), text: 'JIRA-SESSION-RESULT: ready-fix\nreport' } })

    await db.execute(sql`insert into cc_session_replies (session_id, seq, at, text) values ('sid-7', 2, ${at(40)}, 'JIRA-MERGE-RESULT: merged')`)
    ;[row] = await repo.sessions()
    expect(row!.lastReply).toEqual({ seq: 2, at: at(40), text: 'JIRA-MERGE-RESULT: merged' })
  })
})
