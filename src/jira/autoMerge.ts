import type { LiveSession } from '../sessions/registry.js';
import { parseRegistryTmux, type ResumeOutcome, type SessionResumer } from '../sessions/resume.js';
import { eligibleForMerge } from './eligibility.js';
import { mergeResultOf } from './markers.js';
import { autoMergePrompt } from './prompt.js';
import type { JiraWatchRepo, TicketSessionRow } from './repo.js';

/*
 * The Jira auto-merge queue (JIRA_AUTO_MERGE_PLAN phase 2). Deterministic code in the daemon, not a model.
 *
 * A tick:
 * 1. Settles every ticket whose merge_state is `sent`, whatever the switch says: a result line ends it (read only while
 *    the session is closed or `idle`, and only from a reply that answers the session's last prompt when that prompt was
 *    stored at or after merge_sent_at; see resultReply); so do 3 hours since it was sent, 5 minutes of the session being
 *    closed, or 20 minutes of it being idle without a result. `failed` halts the queue. A tick that saw a `sent` row
 *    sends nothing.
 * 2. Only while the switch is on, no halt is stored and nothing is in flight: claims the first of eligibleForMerge
 *    (the claim is written BEFORE delivery and wins only when merge_state is still null), then delivers
 *    autoMergePrompt: typed into the live session's pane with messagePane (never resumeNode, whose focus step would
 *    move the owner's tmux client), or, for a closed session, SessionResumer.resume with the ticket sessions'
 *    --permission-mode. Any delivery error records `failed` and halts. Nothing is ever retried: a ticket gets the
 *    prompt at most once, ever.
 * Every decision is one `[notesd] jira auto-merge: ...` line; a repeated waiting line is logged once.
 */

export const AUTO_MERGE_TICK_MS = 30_000;
/** A merge whose session is not alive for this long (since a tick first saw it closed) ends failed. */
export const MERGE_GONE_MS = 5 * 60_000;
/** A merge whose live session stays idle without a result line for this long ends failed. */
export const MERGE_IDLE_MS = 20 * 60_000;
/** A merge with no result this long after the prompt was sent ends failed, busy or not. */
export const MERGE_MAX_MS = 3 * 60 * 60_000;
/** How much of a failed merge's own words is kept in the reason. */
export const FAILED_EXCERPT_CHARS = 300;

export const REASON_CLOSED = 'the session closed without a result line';
export const REASON_IDLE = 'the session went idle without a result line';
export const REASON_TIMEOUT = 'no result after 3 hours';
export const REASON_OUTSIDE_TMUX = 'the session is running outside tmux, so nothing could be typed into it';
export const REASON_REPORTED_FAILED = 'the session reported failed';

const LOG = '[notesd] jira auto-merge:';

/** What the supervisor reads and writes. JiraWatchRepo stays the only writer of both Jira tables. */
export type AutoMergeStore = Pick<JiraWatchRepo, 'autoMerge' | 'sessions' | 'claimMerge' | 'finishMerge' | 'haltAutoMerge'>;

export interface AutoMergeDeps {
  store: AutoMergeStore;
  /** Claude Code's live registry on this machine, by session id. A read that fails fails the tick (never "all closed"). */
  live(): Promise<Map<string, LiveSession>>;
  /** Types text into a live tmux pane: one bracketed paste, then a separate Enter. Never moves a tmux client. */
  typeIntoPane(paneId: string, text: string): Promise<void>;
  /** Resumes a closed session in a new tmux window with the prompt as its next turn. */
  resumer: Pick<SessionResumer, 'resume'>;
  /** JIRA_WATCH_PERMISSION_MODE: `claude --resume` does not bring the session's mode back. */
  permissionMode: string;
  now(): Date;
  log(line: string): void;
}

/** What one supervisor remembers between ticks. Lost on a restart, on purpose: the clocks then start over. */
export interface AutoMergeMemory {
  /** Ticket key -> ms when a tick first saw its live session idle without a result. */
  idleSince: Map<string, number>;
  /** Ticket key -> ms when a tick first saw its session not alive. */
  goneSince: Map<string, number>;
  /** The last waiting/holding line logged, so a merge waiting for hours is one line, not hundreds. */
  lastNote: string;
}

export function createAutoMergeMemory(): AutoMergeMemory {
  return { idleSince: new Map(), goneSince: new Map(), lastNote: '' };
}

/** How a merge ended. A reason exists exactly when it failed. */
type Ending = { state: 'merged' | 'comment-only'; reason: null } | { state: 'failed'; reason: string };

export type TickSettled = { key: string } & Ending;

export type TickNext =
  | { kind: 'sent'; key: string; via: 'pane' | 'resume' }
  | { kind: 'held'; why: 'in_flight' | 'off' | 'halted' | 'none_ready' | 'claim_lost' | 'delivery_failed' };

export interface TickReport {
  /** Merges that ended in this tick. */
  settled: TickSettled[];
  /** Whether this tick delivered the prompt, or why not. */
  next: TickNext;
}

type Verdict = { kind: 'wait'; why: 'busy' | 'idle' | 'closed' } | { kind: 'end'; ending: Ending };

type Delivery = { ok: true; via: 'pane' | 'resume'; where: string } | { ok: false; reason: string };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** "the session reported failed: <its words without the marker lines, on one line, cut>". */
export function failedReason(reply: string): string {
  const rest = reply
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^JIRA-(MERGE|SESSION)-RESULT:/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ');
  const excerpt = rest.length > FAILED_EXCERPT_CHARS ? `${rest.slice(0, FAILED_EXCERPT_CHARS - 1)}…` : rest;
  return excerpt === '' ? REASON_REPORTED_FAILED : `${REASON_REPORTED_FAILED}: ${excerpt}`;
}

/**
 * The reply that can carry this merge's result, or null. It must answer the session's newest stored prompt, and that
 * prompt must be the queue's or a later one: stored at or after merge_sent_at, which is written before the prompt is
 * typed. The reply's own time is not used (cc_session_replies.at may be null). The report reply that made the ticket
 * eligible answers a prompt stored before the claim, so it is never read as a result: until the queue's prompt is
 * stored the last prompt is older than the claim (or is the first, whose lastPromptAt is null), and once it is stored
 * the old reply no longer answers the last prompt.
 */
function resultReply(row: TicketSessionRow, sentMs: number): string | null {
  const reply = row.lastReply;
  if (reply === null || row.lastPromptSeq === null || reply.seq !== row.lastPromptSeq) return null;
  if (row.lastPromptAt === null || row.lastPromptAt.getTime() < sentMs) return null;
  return reply.text;
}

/** Where the merge in flight stands. Updates the clocks in `memory`. */
function verdict(row: TicketSessionRow, alive: LiveSession | undefined, memory: AutoMergeMemory, nowMs: number): Verdict {
  const key = row.key;
  const sentMs = (row.mergeSentAt ?? new Date(nowMs)).getTime();
  // The same rule as eligibleForMerge: a live session is free only when Claude Code says `idle`.
  const busy = alive !== undefined && alive.status !== 'idle';
  if (!busy) {
    const text = resultReply(row, sentMs);
    const result = mergeResultOf(text);
    // A result is read only from a reply, so `text` is never null here; `?? ''` is for the compiler.
    if (result === 'failed') return { kind: 'end', ending: { state: 'failed', reason: failedReason(text ?? '') } };
    if (result !== null) return { kind: 'end', ending: { state: result, reason: null } };
  }
  if (nowMs - sentMs > MERGE_MAX_MS) return { kind: 'end', ending: { state: 'failed', reason: REASON_TIMEOUT } };
  if (busy) {
    memory.idleSince.delete(key);
    memory.goneSince.delete(key);
    return { kind: 'wait', why: 'busy' };
  }
  if (alive === undefined) {
    memory.idleSince.delete(key);
    const since = memory.goneSince.get(key) ?? nowMs;
    memory.goneSince.set(key, since);
    return nowMs - since >= MERGE_GONE_MS ? { kind: 'end', ending: { state: 'failed', reason: REASON_CLOSED } } : { kind: 'wait', why: 'closed' };
  }
  memory.goneSince.delete(key);
  const since = memory.idleSince.get(key) ?? nowMs;
  memory.idleSince.set(key, since);
  return nowMs - since >= MERGE_IDLE_MS ? { kind: 'end', ending: { state: 'failed', reason: REASON_IDLE } } : { kind: 'wait', why: 'idle' };
}

/** A resume's answer as a delivery: only `resumed` (new window, prompt as its next turn) or `messaged` delivered it. */
function resumeDelivery(out: ResumeOutcome): Delivery {
  if (out.status === 200) {
    const body = out.body;
    if (body.action === 'resumed') return { ok: true, via: 'resume', where: body.window ?? 'a new window' };
    if (body.action === 'messaged') return { ok: true, via: 'pane', where: body.window ?? 'its pane' };
    return { ok: false, reason: `the resume answered "${body.action}" and did not deliver the prompt` };
  }
  const body = out.body;
  if (body.error === 'no_tmux') return { ok: false, reason: 'there is no tmux server to resume the session in' };
  if (body.error === 'live_outside_tmux') return { ok: false, reason: `the session is running outside tmux (pid ${body.pid}), so nothing could be typed into it` };
  if (body.error === 'not_on_this_machine') return { ok: false, reason: `the session ran on ${body.host}, not on this machine` };
  if (body.error === 'not_found') return { ok: false, reason: "the session's node is no longer known" };
  return { ok: false, reason: `could not open a window to resume the session: ${body.message}` };
}

async function deliver(deps: AutoMergeDeps, row: TicketSessionRow, alive: LiveSession | undefined): Promise<Delivery> {
  const prompt = autoMergePrompt(row.key);
  try {
    if (alive !== undefined) {
      const paneId = alive.tmux === null ? null : (parseRegistryTmux(alive.tmux)?.paneId ?? null);
      if (paneId === null) return { ok: false, reason: REASON_OUTSIDE_TMUX };
      // A pane that is gone makes messagePane throw ("can't find pane"): the catch below records it.
      await deps.typeIntoPane(paneId, prompt);
      return { ok: true, via: 'pane', where: `pane ${paneId}` };
    }
    if (row.nodeId === null) return { ok: false, reason: 'the session has no node to resume' };
    return resumeDelivery(await deps.resumer.resume(row.nodeId, { prompt, claudeArgs: ['--permission-mode', deps.permissionMode] }));
  } catch (err) {
    return { ok: false, reason: `could not deliver the prompt: ${errorMessage(err)}` };
  }
}

/** One tick. Throws only when the store or the registry cannot be read or written; the loop logs that and goes on. */
export async function runAutoMergeTick(deps: AutoMergeDeps, memory: AutoMergeMemory = createAutoMergeMemory()): Promise<TickReport> {
  const note = (line: string): void => {
    if (line === memory.lastNote) return;
    memory.lastNote = line;
    deps.log(line);
  };
  const say = (line: string): void => {
    memory.lastNote = line;
    deps.log(line);
  };
  const [state, rows, live] = await Promise.all([deps.store.autoMerge(), deps.store.sessions(), deps.live()]);
  const aliveOf = (row: TicketSessionRow): LiveSession | undefined => (row.sessionId === null ? undefined : live.get(row.sessionId));

  // 1. Settle what is in flight, switch on or off.
  const inFlight = rows
    .filter((row) => row.mergeState === 'sent')
    .sort((a, b) => (a.mergeSentAt?.getTime() ?? 0) - (b.mergeSentAt?.getTime() ?? 0));
  const flying = new Set(inFlight.map((row) => row.key));
  for (const key of [...memory.idleSince.keys()]) if (!flying.has(key)) memory.idleSince.delete(key);
  for (const key of [...memory.goneSince.keys()]) if (!flying.has(key)) memory.goneSince.delete(key);

  const settled: TickSettled[] = [];
  for (const row of inFlight) {
    const now = deps.now();
    const v = verdict(row, aliveOf(row), memory, now.getTime());
    if (v.kind === 'wait') {
      note(`${LOG} waiting for ${row.key} (its session is ${v.why})`);
      continue;
    }
    const ending = v.ending;
    await deps.store.finishMerge(row.key, ending.state, ending.reason, now);
    memory.idleSince.delete(row.key);
    memory.goneSince.delete(row.key);
    settled.push({ key: row.key, ...ending });
    if (ending.state === 'failed') {
      await deps.store.haltAutoMerge(row.key, ending.reason, now);
      say(`${LOG} ${row.key} ended failed, queue halted: ${ending.reason}`);
    } else {
      say(`${LOG} ${row.key} ended ${ending.state}`);
    }
  }
  if (inFlight.length > 0) return { settled, next: { kind: 'held', why: 'in_flight' } };

  // 2. Send the next one.
  if (!state.enabled) {
    note(`${LOG} off`);
    return { settled, next: { kind: 'held', why: 'off' } };
  }
  if (state.halted !== null) {
    note(`${LOG} halted at ${state.halted.key}; nothing is sent until the queue is resumed`);
    return { settled, next: { kind: 'held', why: 'halted' } };
  }
  const next = eligibleForMerge(rows, live)[0];
  if (next === undefined) {
    note(`${LOG} on, nothing ready`);
    return { settled, next: { kind: 'held', why: 'none_ready' } };
  }
  if (!(await deps.store.claimMerge(next.key, deps.now()))) {
    say(`${LOG} ${next.key} was already claimed; nothing typed`);
    return { settled, next: { kind: 'held', why: 'claim_lost' } };
  }
  const delivery = await deliver(deps, next, aliveOf(next));
  if (!delivery.ok) {
    const failedAt = deps.now();
    await deps.store.finishMerge(next.key, 'failed', delivery.reason, failedAt);
    await deps.store.haltAutoMerge(next.key, delivery.reason, failedAt);
    say(`${LOG} could not deliver the merge prompt to ${next.key}, queue halted: ${delivery.reason}`);
    return { settled, next: { kind: 'held', why: 'delivery_failed' } };
  }
  say(`${LOG} sent the merge prompt to ${next.key} (${delivery.via === 'pane' ? 'typed into' : 'resumed in'} ${delivery.where})`);
  return { settled, next: { kind: 'sent', key: next.key, via: delivery.via } };
}

export interface AutoMergeTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface AutoMergeSupervisor {
  /** Stops the timer and waits for a tick in flight. */
  close(): Promise<void>;
}

/** Runs a tick now and then every `intervalMs`, never two at once. A tick that throws is logged; the next one runs. */
export function startAutoMerge(deps: AutoMergeDeps, intervalMs: number = AUTO_MERGE_TICK_MS, timers: AutoMergeTimers = globalThis): AutoMergeSupervisor {
  const memory = createAutoMergeMemory();
  let running: Promise<void> | null = null;
  let closed = false;
  const tick = (): void => {
    if (running !== null || closed) return;
    running = runAutoMergeTick(deps, memory)
      .then(
        () => undefined,
        (err: unknown) => deps.log(`${LOG} tick failed: ${errorMessage(err)}`),
      )
      .finally(() => {
        running = null;
      });
  };
  tick();
  const handle = timers.setInterval(tick, intervalMs);
  return {
    async close() {
      closed = true;
      timers.clearInterval(handle);
      if (running !== null) await running;
    },
  };
}
