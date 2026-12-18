import { describe, expect, it } from 'vitest';
import { eligibleForMerge, reportOf } from '../../../src/jira/eligibility.js';
import type { TicketSessionRow } from '../../../src/jira/repo.js';
import type { LiveSession } from '../../../src/sessions/registry.js';

// Made-up tickets only.
function row(key: string, over: Partial<TicketSessionRow> = {}): TicketSessionRow {
  return {
    key,
    summary: `summary of ${key}`,
    spawnedAt: new Date('2026-12-16T08:00:00Z'),
    sessionId: `sid-${key}`,
    nodeId: 'A0-3G',
    repo: 'the-repo',
    lastPromptAt: null,
    source: 'watch',
    noteId: null,
    mergeState: null,
    mergeSentAt: null,
    mergeDoneAt: null,
    mergeDetail: null,
    lastReply: { seq: 1, at: new Date('2026-12-16T09:00:00Z'), text: 'JIRA-SESSION-RESULT: ready-fix\n\nreport' },
    lastPromptSeq: 1,
    ...over,
  };
}

function live(entries: Array<[string, string | null]>): Map<string, LiveSession> {
  return new Map(entries.map(([sessionId, status]) => [sessionId, { sessionId, status, tmux: 'work:@1.%5' } as LiveSession]));
}

const keys = (rows: TicketSessionRow[]) => rows.map((r) => r.key);

describe('reportOf', () => {
  it('reads the reply only when it answers the last prompt', () => {
    expect(reportOf(row('A-1'))).toBe('ready-fix');
    expect(reportOf(row('A-1', { lastPromptSeq: 2 }))).toBeNull();
    expect(reportOf(row('A-1', { lastPromptSeq: null }))).toBeNull();
    expect(reportOf(row('A-1', { lastReply: null }))).toBeNull();
  });
});

describe('eligibleForMerge', () => {
  it('takes ready sessions, closed or idle, by the watch or by hand, oldest opened first then by key', () => {
    const rows = [
      row('C-3', { spawnedAt: new Date('2026-12-16T10:00:00Z') }),
      row('B-2', { source: 'manual', lastReply: { seq: 1, at: null, text: 'JIRA-SESSION-RESULT: ready-no-fix' } }),
      row('A-1'),
    ];
    expect(keys(eligibleForMerge(rows, live([['sid-C-3', 'idle']])))).toEqual(['A-1', 'B-2', 'C-3']);
  });

  it('never takes a busy session, or a running one whose status is unknown', () => {
    const rows = [row('A-1'), row('B-2'), row('C-3')];
    expect(keys(eligibleForMerge(rows, live([['sid-A-1', 'busy'], ['sid-B-2', null]])))).toEqual(['C-3']);
  });

  it('never takes a ticket the queue already claimed or finished', () => {
    const sentAt = new Date('2026-12-16T11:00:00Z');
    const doneAt = new Date('2026-12-16T12:00:00Z');
    const rows = [
      row('A-1', { mergeState: 'sent', mergeSentAt: sentAt }),
      row('B-2', { mergeState: 'merged', mergeSentAt: sentAt, mergeDoneAt: doneAt }),
      row('C-3', { mergeState: 'comment-only', mergeSentAt: sentAt, mergeDoneAt: doneAt }),
      row('D-4', { mergeState: 'failed', mergeSentAt: sentAt, mergeDoneAt: doneAt }),
      row('E-5'),
    ];
    expect(keys(eligibleForMerge(rows, new Map()))).toEqual(['E-5']);
  });

  it('never takes a session with no id or no node', () => {
    expect(keys(eligibleForMerge([row('A-1', { sessionId: null }), row('B-2', { nodeId: null }), row('C-3')], new Map()))).toEqual(['C-3']);
  });

  it('never takes an unmarked, blocked, ambiguous or stale report', () => {
    const rows = [
      row('A-1', { lastReply: { seq: 1, at: null, text: 'Done. The fix is pushed.' } }),
      row('B-2', { lastReply: { seq: 1, at: null, text: 'JIRA-SESSION-RESULT: blocked' } }),
      row('C-3', { lastReply: { seq: 1, at: null, text: 'JIRA-SESSION-RESULT: ready-fix\nJIRA-SESSION-RESULT: blocked' } }),
      row('D-4', { lastPromptSeq: 2 }),
      row('E-5', { lastReply: null }),
      row('F-6'),
    ];
    expect(keys(eligibleForMerge(rows, new Map()))).toEqual(['F-6']);
  });
});
