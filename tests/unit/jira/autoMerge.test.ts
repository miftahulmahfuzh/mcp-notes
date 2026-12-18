import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_JIRA_WATCH_CONFIG } from '../../../src/config.js';
import {
  AUTO_MERGE_TICK_MS,
  FAILED_EXCERPT_CHARS,
  MERGE_GONE_MS,
  MERGE_IDLE_MS,
  MERGE_MAX_MS,
  REASON_CLOSED,
  REASON_IDLE,
  REASON_OUTSIDE_TMUX,
  REASON_TIMEOUT,
  createAutoMergeMemory,
  failedReason,
  runAutoMergeTick,
  startAutoMerge,
  type AutoMergeDeps,
  type AutoMergeStore,
  type AutoMergeTimers,
} from '../../../src/jira/autoMerge.js';
import { autoMergePrompt } from '../../../src/jira/prompt.js';
import type { AutoMergeState, TicketSessionRow } from '../../../src/jira/repo.js';
import { startJiraAutoMerge } from '../../../src/jira/start.js';
import type { LiveSession } from '../../../src/sessions/registry.js';
import type { ResumeOutcome, ResumeRequest, SessionResumer, TmuxDeps } from '../../../src/sessions/resume.js';

const T0 = new Date('2026-12-18T09:00:00Z');
const min = (n: number): Date => new Date(T0.getTime() + n * 60_000);

const READY_FIX = 'JIRA-SESSION-RESULT: ready-fix\n\nFixed on fix/KEY, pushed and verified.';
const READY_NO_FIX = 'JIRA-SESSION-RESULT: ready-no-fix\n\nNothing to change here: the BE sends the wrong field.';
const BLOCKED = 'JIRA-SESSION-RESULT: blocked\n\nCannot reproduce on dev.';
const UNMARKED = 'Fixed on fix/KEY. Waiting for you.';
const TWO_MARKERS = 'JIRA-SESSION-RESULT: ready-fix\n\nJIRA-SESSION-RESULT: blocked';
const MERGED = 'JIRA-MERGE-RESULT: merged\n\nOn main, deployed to staging, verified, ticket moved to fixed.';
const COMMENT_ONLY = 'JIRA-MERGE-RESULT: comment-only\n\nCommented on the ticket; nothing to change here.';
const FAILED = 'JIRA-MERGE-RESULT: failed\n\nStep 2, deploy_staging: pipeline 4411 is red.';

const RESUMED: ResumeOutcome = { status: 200, body: { action: 'resumed', window: 'work:9', cwd: '/repo' } };

/** A ticket whose session answered its last (only) prompt with a ready-fix report, 30 minutes before T0. */
function ticket(key: string, over: Partial<TicketSessionRow> = {}): TicketSessionRow {
  return {
    key,
    summary: `bug ${key}`,
    spawnedAt: min(-60),
    sessionId: `sid-${key}`,
    nodeId: `node-${key}`,
    repo: 'agentic_golang',
    lastPromptAt: null,
    source: 'watch',
    noteId: null,
    mergeState: null,
    mergeSentAt: null,
    mergeDoneAt: null,
    mergeDetail: null,
    lastReply: { seq: 1, at: min(-30), text: READY_FIX },
    lastPromptSeq: 1,
    ...over,
  };
}

/** A ticket the queue claimed `sentMin` minutes after T0; its newest reply is still the report from before. */
function inFlight(key: string, sentMin: number, over: Partial<TicketSessionRow> = {}): TicketSessionRow {
  return ticket(key, { mergeState: 'sent', mergeSentAt: min(sentMin), ...over });
}

/**
 * What the ingester stores once a session answered the queue: the queue's prompt as seq 2 at `promptMin`, and the
 * session's reply to it as seq 2 (its time one minute later, or unknown with `replyAt` null).
 */
function answered(promptMin: number, text: string, replyAt: Date | null = min(promptMin + 1)): Partial<TicketSessionRow> {
  return { lastPromptAt: min(promptMin), lastPromptSeq: 2, lastReply: { seq: 2, at: replyAt, text } };
}

function session(key: string, status: 'idle' | 'busy', pane: string | null): LiveSession {
  return {
    sessionId: `sid-${key}`,
    pid: 4242,
    cwd: '/repo',
    status,
    tmux: pane === null ? null : `work:@3.${pane}`,
    name: key,
    nameSource: 'derived',
    entrypoint: 'cli',
    version: '2.1.400',
    startedAt: null,
    updatedAt: null,
    messagingSocketPath: null,
    kind: 'interactive',
    jobId: null,
  };
}

interface FakeStore extends AutoMergeStore {
  rows: TicketSessionRow[];
  state: AutoMergeState;
}

/** The contract's repo semantics in memory: the claim wins only while merge_state is null. */
function memoryStore(rows: TicketSessionRow[], state: AutoMergeState = { enabled: true, halted: null }): FakeStore {
  const find = (key: string): TicketSessionRow => {
    const row = store.rows.find((r) => r.key === key);
    if (row === undefined) throw new Error(`no ticket ${key}`);
    return row;
  };
  const store: FakeStore = {
    rows,
    state,
    autoMerge: async () => ({ enabled: store.state.enabled, halted: store.state.halted }),
    sessions: async () => store.rows.map((r) => ({ ...r })),
    claimMerge: async (key, at) => {
      const row = find(key);
      if (row.mergeState !== null) return false;
      row.mergeState = 'sent';
      row.mergeSentAt = at;
      return true;
    },
    finishMerge: async (key, mergeState, detail, at) => {
      const row = find(key);
      row.mergeState = mergeState;
      row.mergeDetail = detail;
      row.mergeDoneAt = at;
    },
    haltAutoMerge: async (key, reason, at) => {
      store.state = { ...store.state, halted: { key, reason, at } };
    },
  };
  return store;
}

function row(store: FakeStore, key: string): TicketSessionRow {
  const found = store.rows.find((r) => r.key === key);
  if (found === undefined) throw new Error(`no ticket ${key}`);
  return found;
}

interface HarnessOptions {
  live?: LiveSession[];
  permissionMode?: string;
  type?: (paneId: string, text: string) => Promise<void>;
  resume?: (nodeId: string, req: ResumeRequest) => Promise<ResumeOutcome>;
}

function harness(store: FakeStore, opts: HarnessOptions = {}) {
  const clock = { now: T0 };
  const live = new Map<string, LiveSession>((opts.live ?? []).map((s) => [s.sessionId, s] as const));
  const typed: Array<{ pane: string; text: string }> = [];
  const resumed: Array<{ nodeId: string; req: ResumeRequest }> = [];
  const lines: string[] = [];
  const deps: AutoMergeDeps = {
    store,
    live: async () => live,
    typeIntoPane: async (pane, text) => {
      if (opts.type !== undefined) return opts.type(pane, text);
      typed.push({ pane, text });
    },
    resumer: {
      resume: async (nodeId, req) => {
        resumed.push({ nodeId, req });
        return opts.resume !== undefined ? opts.resume(nodeId, req) : RESUMED;
      },
    },
    permissionMode: opts.permissionMode ?? 'auto',
    now: () => clock.now,
    log: (line) => lines.push(line),
  };
  const memory = createAutoMergeMemory();
  return {
    deps,
    typed,
    resumed,
    lines,
    tick: (at?: Date) => {
      if (at !== undefined) clock.now = at;
      return runAutoMergeTick(deps, memory);
    },
    setLive: (s: LiveSession) => void live.set(s.sessionId, s),
  };
}

type Harness = ReturnType<typeof harness>;

/** The ticket ended failed with `reason` at `at`, the halt holds it, and the next tick sends nothing. */
async function expectHalted(store: FakeStore, h: Harness, key: string, reason: string, at: Date): Promise<void> {
  expect(row(store, key)).toMatchObject({ mergeState: 'failed', mergeDetail: reason, mergeDoneAt: at });
  expect(store.state.halted).toEqual({ key, reason, at });
  const typed = h.typed.length;
  const resumed = h.resumed.length;
  const later = await h.tick(new Date(at.getTime() + 60_000));
  expect(later.next).toEqual({ kind: 'held', why: 'halted' });
  expect(h.typed.length).toBe(typed);
  expect(h.resumed.length).toBe(resumed);
}

describe('runAutoMergeTick: choosing and sending', () => {
  it('sends nothing while the switch is off', async () => {
    const store = memoryStore([ticket('A-1')], { enabled: false, halted: null });
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'off' });
    expect(h.typed).toEqual([]);
    expect(h.resumed).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBeNull();
  });

  it('sends nothing while the queue is halted', async () => {
    const store = memoryStore([ticket('A-1')], { enabled: true, halted: { key: 'Z-9', reason: 'no result after 3 hours', at: min(-5) } });
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'halted' });
    expect(h.typed).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBeNull();
  });

  it('types the prompt into exactly one ready session, the oldest opened first (then by key)', async () => {
    const store = memoryStore([
      ticket('A-1', { spawnedAt: min(-10) }),
      ticket('C-3', { spawnedAt: min(-50), lastReply: { seq: 1, at: min(-30), text: READY_NO_FIX } }),
      ticket('B-2', { spawnedAt: min(-50) }),
    ]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1'), session('B-2', 'idle', '%2'), session('C-3', 'idle', '%3')] });
    expect((await h.tick()).next).toEqual({ kind: 'sent', key: 'B-2', via: 'pane' });
    expect(h.typed).toEqual([{ pane: '%2', text: autoMergePrompt('B-2') }]);
    expect(h.resumed).toEqual([]);
    expect(store.rows.map((r) => [r.key, r.mergeState])).toEqual([
      ['A-1', null],
      ['C-3', null],
      ['B-2', 'sent'],
    ]);
    expect(row(store, 'B-2').mergeSentAt).toEqual(T0);
  });

  it('writes the claim before it types', async () => {
    const store = memoryStore([ticket('A-1')]);
    const seen: Array<string | null> = [];
    const h = harness(store, {
      live: [session('A-1', 'idle', '%1')],
      type: async () => {
        seen.push(row(store, 'A-1').mergeState);
      },
    });
    await h.tick();
    expect(seen).toEqual(['sent']);
  });

  it('sends to no other session while one is in flight', async () => {
    const store = memoryStore([inFlight('A-1', -2), ticket('B-2', { spawnedAt: min(-90) })]);
    const h = harness(store, { live: [session('A-1', 'busy', '%1'), session('B-2', 'idle', '%2')] });
    for (const m of [0, 1, 5, 30]) expect((await h.tick(min(m))).next).toEqual({ kind: 'held', why: 'in_flight' });
    expect(h.typed).toEqual([]);
    expect(row(store, 'B-2').mergeState).toBeNull();
  });

  const skipped: Array<[string, TicketSessionRow, LiveSession | null]> = [
    ['busy', ticket('A-1'), session('A-1', 'busy', '%1')],
    ['unmarked', ticket('A-1', { lastReply: { seq: 1, at: min(-30), text: UNMARKED } }), session('A-1', 'idle', '%1')],
    ['marked blocked', ticket('A-1', { lastReply: { seq: 1, at: min(-30), text: BLOCKED } }), session('A-1', 'idle', '%1')],
    ['marked twice, differently', ticket('A-1', { lastReply: { seq: 1, at: min(-30), text: TWO_MARKERS } }), session('A-1', 'idle', '%1')],
    ['answering an earlier prompt, not its last', ticket('A-1', { lastPromptSeq: 2 }), session('A-1', 'idle', '%1')],
    ['without a reply', ticket('A-1', { lastReply: null }), session('A-1', 'idle', '%1')],
    ['closed and marked blocked', ticket('A-1', { lastReply: { seq: 1, at: min(-30), text: BLOCKED } }), null],
    ['already merged', ticket('A-1', { mergeState: 'merged', mergeSentAt: min(-50), mergeDoneAt: min(-40) }), session('A-1', 'idle', '%1')],
    ['already failed', ticket('A-1', { mergeState: 'failed', mergeSentAt: min(-50), mergeDoneAt: min(-40), mergeDetail: REASON_IDLE }), session('A-1', 'idle', '%1')],
  ];
  it.each(skipped)('never delivers to a session that is %s', async (_label, ticketRow, alive) => {
    const before = ticketRow.mergeState;
    const store = memoryStore([ticketRow]);
    const h = harness(store, { live: alive === null ? [] : [alive] });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'none_ready' });
    expect(h.typed).toEqual([]);
    expect(h.resumed).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBe(before);
  });

  it('chooses a session started by hand like one the watch opened', async () => {
    const store = memoryStore([ticket('A-1', { spawnedAt: min(-10) }), ticket('M-2', { spawnedAt: min(-20), source: 'manual' })]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1'), session('M-2', 'idle', '%2')] });
    expect((await h.tick()).next).toEqual({ kind: 'sent', key: 'M-2', via: 'pane' });
    expect(h.typed).toEqual([{ pane: '%2', text: autoMergePrompt('M-2') }]);
  });

  it('resumes a closed ready session with the permission mode and the prompt as its next turn', async () => {
    const store = memoryStore([ticket('A-1')]);
    const h = harness(store, { permissionMode: 'plan' });
    expect((await h.tick()).next).toEqual({ kind: 'sent', key: 'A-1', via: 'resume' });
    expect(h.resumed).toEqual([{ nodeId: 'node-A-1', req: { prompt: autoMergePrompt('A-1'), claudeArgs: ['--permission-mode', 'plan'] } }]);
    expect(h.typed).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBe('sent');
  });

  it('types nothing and records nothing when the claim is lost', async () => {
    const store = memoryStore([ticket('A-1')]);
    store.claimMerge = async () => false;
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'claim_lost' });
    expect(h.typed).toEqual([]);
    expect(h.resumed).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBeNull();
    expect(store.state.halted).toBeNull();
  });
});

describe('runAutoMergeTick: settling the merge in flight', () => {
  it.each([
    ['merged', MERGED],
    ['comment-only', COMMENT_ONLY],
  ] as const)('records %s with the time once the session answers after the prompt', async (mergeState, text) => {
    const store = memoryStore([inFlight('A-1', 0)]);
    const h = harness(store, { live: [session('A-1', 'busy', '%1')] });
    expect((await h.tick(min(5))).settled).toEqual([]);
    Object.assign(row(store, 'A-1'), answered(1, text));
    h.setLive(session('A-1', 'idle', '%1'));
    expect((await h.tick(min(13))).settled).toEqual([{ key: 'A-1', state: mergeState, reason: null }]);
    expect(row(store, 'A-1')).toMatchObject({ mergeState, mergeDoneAt: min(13), mergeDetail: null });
    expect(store.state.halted).toBeNull();
  });

  it('does not read a result while the session is still busy', async () => {
    const store = memoryStore([inFlight('A-1', 0, answered(1, MERGED))]);
    const h = harness(store, { live: [session('A-1', 'busy', '%1')] });
    expect((await h.tick(min(11))).next).toEqual({ kind: 'held', why: 'in_flight' });
    expect(row(store, 'A-1').mergeState).toBe('sent');
    h.setLive(session('A-1', 'idle', '%1'));
    expect((await h.tick(min(12))).settled).toEqual([{ key: 'A-1', state: 'merged', reason: null }]);
  });

  it('ignores a result written before the prompt was sent, and a reply without a result line', async () => {
    const store = memoryStore([inFlight('A-1', 0, { lastReply: { seq: 1, at: min(-1), text: MERGED } })]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    expect((await h.tick(min(1))).settled).toEqual([]);
    Object.assign(row(store, 'A-1'), answered(2, 'Done, I think.'));
    expect((await h.tick(min(5))).settled).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBe('sent');
  });

  it('reads a result whose reply time is unknown, once the queue\'s prompt is stored and answered', async () => {
    const store = memoryStore([inFlight('A-1', 0, answered(1, MERGED, null))]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    expect((await h.tick(min(5))).settled).toEqual([{ key: 'A-1', state: 'merged', reason: null }]);
  });

  it('never reads the old report reply as the result, even with no times and a result line in it', async () => {
    // The report that made A-1 eligible answers an owner prompt (seq 2) typed before the claim; its time is unknown.
    const old = { lastPromptAt: min(-40), lastPromptSeq: 2, lastReply: { seq: 2, at: null, text: `${READY_FIX}\nJIRA-MERGE-RESULT: merged` } };
    const store = memoryStore([inFlight('A-1', 0, old)]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    expect((await h.tick(min(1))).settled).toEqual([]);
    // The queue's prompt is stored (seq 3) and not answered yet: the old reply no longer answers the last prompt.
    Object.assign(row(store, 'A-1'), { lastPromptAt: min(0), lastPromptSeq: 3 });
    expect((await h.tick(min(2))).settled).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBe('sent');
  });

  it('treats a live session with no status as busy: no result is read and no idle clock runs', async () => {
    const store = memoryStore([inFlight('A-1', 0, answered(1, MERGED))]);
    const h = harness(store, { live: [{ ...session('A-1', 'idle', '%1'), status: null }] });
    expect((await h.tick(min(5))).settled).toEqual([]);
    expect((await h.tick(min(40))).settled).toEqual([]);
    expect(row(store, 'A-1').mergeState).toBe('sent');
  });

  it('still settles the merge in flight after the switch is turned off, and sends nothing new', async () => {
    const store = memoryStore([inFlight('A-1', 0, answered(1, MERGED)), ticket('B-2')], { enabled: false, halted: null });
    const h = harness(store, { live: [session('A-1', 'idle', '%1'), session('B-2', 'idle', '%2')] });
    expect((await h.tick(min(11))).settled).toEqual([{ key: 'A-1', state: 'merged', reason: null }]);
    expect((await h.tick(min(12))).next).toEqual({ kind: 'held', why: 'off' });
    expect(h.typed).toEqual([]);
    expect(row(store, 'B-2').mergeState).toBeNull();
  });
});

describe('runAutoMergeTick: a daemon restart', () => {
  it('keeps waiting for a ticket sent before the restart and never delivers to it again', async () => {
    // A fresh memory is what a restarted daemon has; the database still says A-1 is sent.
    const store = memoryStore([inFlight('A-1', -3), ticket('B-2', { spawnedAt: min(-90) })]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1'), session('B-2', 'idle', '%2')] });
    for (const m of [0, 5, 15]) expect((await h.tick(min(m))).next).toEqual({ kind: 'held', why: 'in_flight' });
    expect(h.typed).toEqual([]);
    expect(h.resumed).toEqual([]);
    Object.assign(row(store, 'A-1'), answered(-2, MERGED, min(16)));
    expect((await h.tick(min(17))).settled).toEqual([{ key: 'A-1', state: 'merged', reason: null }]);
    expect((await h.tick(min(18))).next).toEqual({ kind: 'sent', key: 'B-2', via: 'pane' });
    expect(h.typed.map((t) => t.pane)).toEqual(['%2']);
  });
});

describe('runAutoMergeTick: every failure halts the queue', () => {
  it('halts when the session reports failed, keeping its words', async () => {
    const store = memoryStore([inFlight('A-1', 0, answered(1, FAILED, min(30))), ticket('B-2')]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1'), session('B-2', 'idle', '%2')] });
    const reason = 'the session reported failed: Step 2, deploy_staging: pipeline 4411 is red.';
    expect((await h.tick(min(31))).settled).toEqual([{ key: 'A-1', state: 'failed', reason }]);
    await expectHalted(store, h, 'A-1', reason, min(31));
  });

  it('halts when typing into the pane fails', async () => {
    const store = memoryStore([ticket('A-1', { spawnedAt: min(-90) }), ticket('B-2')]);
    const h = harness(store, {
      live: [session('A-1', 'idle', '%1'), session('B-2', 'idle', '%2')],
      type: async () => {
        throw new Error("can't find pane: %1");
      },
    });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'delivery_failed' });
    await expectHalted(store, h, 'A-1', "could not deliver the prompt: can't find pane: %1", T0);
    expect(row(store, 'B-2').mergeState).toBeNull();
  });

  it('halts when the live session is outside tmux', async () => {
    const store = memoryStore([ticket('A-1', { spawnedAt: min(-90) }), ticket('B-2')]);
    const h = harness(store, { live: [session('A-1', 'idle', null), session('B-2', 'idle', '%2')] });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'delivery_failed' });
    await expectHalted(store, h, 'A-1', REASON_OUTSIDE_TMUX, T0);
  });

  it('halts when there is no tmux server to resume a closed session in', async () => {
    const store = memoryStore([ticket('A-1', { spawnedAt: min(-90) }), ticket('B-2')]);
    const h = harness(store, { live: [session('B-2', 'idle', '%2')], resume: async () => ({ status: 409, body: { error: 'no_tmux' } }) });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'delivery_failed' });
    await expectHalted(store, h, 'A-1', 'there is no tmux server to resume the session in', T0);
  });

  it('halts when the resume opens a window that cannot take the prompt', async () => {
    const store = memoryStore([ticket('A-1')]);
    const h = harness(store, { resume: async () => ({ status: 200, body: { action: 'attached', job_id: 'e3650501', prompt_delivered: false } }) });
    expect((await h.tick()).next).toEqual({ kind: 'held', why: 'delivery_failed' });
    await expectHalted(store, h, 'A-1', 'the resume answered "attached" and did not deliver the prompt', T0);
  });

  it('halts when the session stays closed without a result line for 5 minutes', async () => {
    const store = memoryStore([inFlight('A-1', 0), ticket('B-2')]);
    const h = harness(store, { live: [session('B-2', 'idle', '%2')] });
    expect((await h.tick(min(1))).settled).toEqual([]);
    expect((await h.tick(new Date(min(1).getTime() + MERGE_GONE_MS - 1))).settled).toEqual([]);
    const at = new Date(min(1).getTime() + MERGE_GONE_MS);
    expect((await h.tick(at)).settled).toEqual([{ key: 'A-1', state: 'failed', reason: REASON_CLOSED }]);
    await expectHalted(store, h, 'A-1', REASON_CLOSED, at);
  });

  it('halts when the live session stays idle without a result line for 20 minutes', async () => {
    const store = memoryStore([inFlight('A-1', 0), ticket('B-2')]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1'), session('B-2', 'idle', '%2')] });
    expect((await h.tick(min(1))).settled).toEqual([]);
    expect((await h.tick(new Date(min(1).getTime() + MERGE_IDLE_MS - 1))).settled).toEqual([]);
    const at = new Date(min(1).getTime() + MERGE_IDLE_MS);
    expect((await h.tick(at)).settled).toEqual([{ key: 'A-1', state: 'failed', reason: REASON_IDLE }]);
    await expectHalted(store, h, 'A-1', REASON_IDLE, at);
  });

  it('starts the idle clock over each time the session is busy again', async () => {
    const store = memoryStore([inFlight('A-1', 0)]);
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    await h.tick(min(1));
    h.setLive(session('A-1', 'busy', '%1'));
    await h.tick(min(15));
    h.setLive(session('A-1', 'idle', '%1'));
    await h.tick(min(30));
    expect((await h.tick(min(49))).settled).toEqual([]);
    expect((await h.tick(min(50))).settled).toEqual([{ key: 'A-1', state: 'failed', reason: REASON_IDLE }]);
  });

  it('halts a merge with no result after 3 hours, even while its session is busy', async () => {
    const store = memoryStore([inFlight('A-1', 0), ticket('B-2')]);
    const h = harness(store, { live: [session('A-1', 'busy', '%1'), session('B-2', 'idle', '%2')] });
    expect((await h.tick(new Date(T0.getTime() + MERGE_MAX_MS))).settled).toEqual([]);
    const at = new Date(T0.getTime() + MERGE_MAX_MS + 60_000);
    expect((await h.tick(at)).settled).toEqual([{ key: 'A-1', state: 'failed', reason: REASON_TIMEOUT }]);
    await expectHalted(store, h, 'A-1', REASON_TIMEOUT, at);
  });
});

describe('runAutoMergeTick: draining the backlog', () => {
  it('works through the sessions already waiting when the switch goes on, one at a time', async () => {
    const keys = ['A-1', 'B-2', 'C-3'];
    const store = memoryStore(
      keys.map((k, i) => ticket(k, { spawnedAt: min(-90 + i) })),
      { enabled: false, halted: null },
    );
    const h = harness(store, { live: keys.map((k, i) => session(k, 'idle', `%${i + 1}`)) });
    let m = 0;
    expect((await h.tick(min(m))).next).toEqual({ kind: 'held', why: 'off' });
    store.state = { enabled: true, halted: null };
    for (const key of keys) {
      m += 1;
      expect((await h.tick(min(m))).next).toEqual({ kind: 'sent', key, via: 'pane' });
      expect(store.rows.filter((r) => r.mergeState === 'sent').map((r) => r.key)).toEqual([key]);
      m += 1;
      expect((await h.tick(min(m))).next).toEqual({ kind: 'held', why: 'in_flight' });
      Object.assign(row(store, key), answered(m - 1, MERGED, min(m)));
      m += 1;
      expect((await h.tick(min(m))).settled).toEqual([{ key, state: 'merged', reason: null }]);
    }
    expect(h.typed.map((t) => t.pane)).toEqual(['%1', '%2', '%3']);
    expect(store.rows.map((r) => r.mergeState)).toEqual(['merged', 'merged', 'merged']);
  });
});

describe('failedReason', () => {
  it('drops the marker lines and keeps the rest on one line, cut', () => {
    expect(failedReason('JIRA-MERGE-RESULT: failed')).toBe('the session reported failed');
    expect(failedReason('JIRA-MERGE-RESULT: failed\n\nstep 3:\n  staging /health is down')).toBe('the session reported failed: step 3: staging /health is down');
    const long = failedReason(`JIRA-MERGE-RESULT: failed\n${'x'.repeat(1000)}`);
    expect(long).toBe(`the session reported failed: ${'x'.repeat(FAILED_EXCERPT_CHARS - 1)}…`);
  });
});

function manualTimers() {
  const holder: { fn: (() => void) | null; cleared: unknown[] } = { fn: null, cleared: [] };
  const timers: AutoMergeTimers = {
    setInterval: (fn) => {
      holder.fn = fn;
      return 'handle';
    },
    clearInterval: (handle) => void holder.cleared.push(handle),
  };
  return { holder, timers, fire: () => holder.fn?.() };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('startAutoMerge', () => {
  it('ticks at once and then on each interval, never two at once', async () => {
    const store = memoryStore([]);
    let reads = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    store.sessions = async () => {
      reads += 1;
      if (reads === 1) await held;
      return [];
    };
    const h = harness(store);
    const { timers, fire } = manualTimers();
    const supervisor = startAutoMerge(h.deps, AUTO_MERGE_TICK_MS, timers);
    await settle();
    expect(reads).toBe(1);
    fire();
    fire();
    await settle();
    expect(reads).toBe(1);
    release();
    await settle();
    fire();
    await settle();
    expect(reads).toBe(2);
    await supervisor.close();
  });

  it('logs a tick that throws and runs the next one', async () => {
    const store = memoryStore([ticket('A-1')]);
    const real = store.sessions;
    let calls = 0;
    store.sessions = async () => {
      calls += 1;
      if (calls === 1) throw new Error('database unreachable');
      return real();
    };
    const h = harness(store, { live: [session('A-1', 'idle', '%1')] });
    const { timers, fire } = manualTimers();
    const supervisor = startAutoMerge(h.deps, AUTO_MERGE_TICK_MS, timers);
    await settle();
    expect(h.lines).toContain('[notesd] jira auto-merge: tick failed: database unreachable');
    expect(h.typed).toEqual([]);
    fire();
    await settle();
    expect(h.typed).toEqual([{ pane: '%1', text: autoMergePrompt('A-1') }]);
    await supervisor.close();
  });

  it('close stops the timer and waits for the tick in flight', async () => {
    const store = memoryStore([]);
    let reads = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    store.sessions = async () => {
      reads += 1;
      await held;
      return [];
    };
    const h = harness(store);
    const { holder, timers, fire } = manualTimers();
    const supervisor = startAutoMerge(h.deps, AUTO_MERGE_TICK_MS, timers);
    let closed = false;
    const closing = supervisor.close().then(() => {
      closed = true;
    });
    await settle();
    expect(holder.cleared).toEqual(['handle']);
    expect(closed).toBe(false);
    release();
    await closing;
    expect(closed).toBe(true);
    fire();
    await settle();
    expect(reads).toBe(1);
  });
});

describe('startJiraAutoMerge', () => {
  const resumer: SessionResumer = { resume: async () => ({ status: 404, body: { error: 'not_found' } }) };
  const configured = { ...DEFAULT_JIRA_WATCH_CONFIG, enabled: false, baseUrl: 'https://jira.test', repoDir: '/repo', permissionMode: 'plan' };
  const config = { jiraWatch: configured, sessions: { claudeHome: '/nowhere' }, chat: { claudeBin: 'claude' } };

  it('starts nothing without a Jira address and a checkout', () => {
    const start = vi.fn((_deps: AutoMergeDeps, _ms: number) => ({ close: async () => undefined }));
    expect(startJiraAutoMerge({ config: {}, db: {} } as never, { resumer, start, log: () => undefined })).toBeNull();
    expect(startJiraAutoMerge({ config: { jiraWatch: DEFAULT_JIRA_WATCH_CONFIG }, db: {} } as never, { resumer, start, log: () => undefined })).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it('starts with the watch off, a tick every 30 s, the ticket sessions\' permission mode and the given resumer', () => {
    const start = vi.fn((_deps: AutoMergeDeps, _ms: number) => ({ close: async () => undefined }));
    const lines: string[] = [];
    const supervisor = startJiraAutoMerge({ config, db: {} } as never, { resumer, start, store: memoryStore([]), log: (l) => lines.push(l) });
    expect(supervisor).not.toBeNull();
    expect(start).toHaveBeenCalledTimes(1);
    const [deps, ms] = start.mock.calls[0]!;
    expect(ms).toBe(30_000);
    expect(deps.permissionMode).toBe('plan');
    expect(deps.resumer).toBe(resumer);
    expect(lines).toEqual(['[notesd] jira auto-merge supervisor on: a tick every 30 s; it sends only while the switch in /jira-sessions is ON']);
  });

  it('types into a live session with a paste and a separate Enter, and never moves a tmux client', async () => {
    const calls: string[][] = [];
    const tmux: TmuxDeps = {
      run: async (_cmd, args) => {
        calls.push([...args]);
        return '';
      },
      tmuxBin: 'tmux',
      tmuxSocket: null,
    };
    const { timers } = manualTimers();
    const supervisor = startJiraAutoMerge({ config, db: {} } as never, {
      resumer,
      store: memoryStore([ticket('A-1')]),
      log: () => undefined,
      window: () => tmux,
      live: async () => new Map<string, LiveSession>([['sid-A-1', session('A-1', 'idle', '%7')]]),
      start: (deps, ms) => startAutoMerge(deps, ms, timers),
    });
    await settle();
    expect(calls.map((c) => c[0])).toEqual(['display-message', 'set-buffer', 'paste-buffer', 'send-keys']);
    expect(calls[1]!.slice(-1)).toEqual([autoMergePrompt('A-1')]);
    expect(calls[2]!.slice(-2)).toEqual(['-t', '%7']);
    expect(calls[3]).toEqual(['send-keys', '-t', '%7', 'Enter']);
    expect(calls.some((c) => ['select-window', 'select-pane', 'switch-client'].includes(c[0]!))).toBe(false);
    await supervisor?.close();
  });
});
