> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/jira-auto-merge/PLAN.md` phase 2. Source: `.workflows/plan/jira-auto-merge/phase-2.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 2: The auto-merge supervisor

**Plan set:** `JIRA_AUTO_MERGE_PLAN.md`
**Analysis:** `.workflows/analyze/20261218-130401-K7QM_code_analyzer.md`
**Satisfies:** R3, R4: the deterministic queue in the daemon that types the merge prompt into one ready ticket session at a time, records how it ended, and halts on a failure
**Criteria:** R3.1, R3.2, R3.3, R3.4, R4.2, R4.3, R4.4, R4.5, R4.6
**Depends on:** Phase 1
**Difficulty:** HARD
**Package:** `src/jira`

---

## Goal

After this phase the notes daemon runs a supervisor beside the Jira watch whenever `JIRA_WATCH_BASE_URL` and
`JIRA_WATCH_REPO_DIR` are set (watch on or off). Every 30 s it settles the one merge in flight from the stored
reply, and, only while the switch is on, no halt is stored and nothing is in flight, claims the oldest eligible
ticket and delivers `autoMergePrompt(key)` to it: typed into its live pane with `messagePane` (the owner's tmux
client never moves), or through `SessionResumer.resume` with `--permission-mode` when the session is closed. Any
failure is recorded as `failed` with its reason and halts the queue.

Everything here is written against the code as it is **after phase 1** (the shared contract): `JiraWatchRepo`
has `autoMerge`, `haltAutoMerge`, `claimMerge`, `finishMerge`; `TicketSessionRow` has `mergeState`,
`mergeSentAt`, `mergeDoneAt`, `mergeDetail`, `lastReply`, `lastPromptSeq`; `src/jira/markers.ts`,
`src/jira/eligibility.ts` and `autoMergePrompt` in `src/jira/prompt.ts` exist; migration `0050` and the two
routes `POST /api/jira/auto-merge` and `POST /api/jira/auto-merge/resume` exist.

## Interface Contract

**Deletes:** nothing.
**Renames:** nothing.
**Creates:**
- `src/jira/autoMerge.ts` (new):
  - constants `AUTO_MERGE_TICK_MS = 30_000`, `MERGE_GONE_MS = 300_000`, `MERGE_IDLE_MS = 1_200_000`,
    `MERGE_MAX_MS = 10_800_000`, `FAILED_EXCERPT_CHARS = 300`
  - reason strings `REASON_CLOSED` (`'the session closed without a result line'`), `REASON_IDLE`
    (`'the session went idle without a result line'`), `REASON_TIMEOUT` (`'no result after 3 hours'`),
    `REASON_OUTSIDE_TMUX`, `REASON_REPORTED_FAILED` (`'the session reported failed'`)
  - `type AutoMergeStore = Pick<JiraWatchRepo, 'autoMerge' | 'sessions' | 'claimMerge' | 'finishMerge' | 'haltAutoMerge'>`
  - `interface AutoMergeDeps { store; live(): Promise<Map<string, LiveSession>>; typeIntoPane(paneId, text): Promise<void>; resumer: Pick<SessionResumer, 'resume'>; permissionMode: string; now(): Date; log(line): void }`
  - `interface AutoMergeMemory`, `function createAutoMergeMemory(): AutoMergeMemory`
  - `type TickSettled`, `type TickNext`, `interface TickReport`
  - `function failedReason(reply: string): string`
  - `function runAutoMergeTick(deps: AutoMergeDeps, memory?: AutoMergeMemory): Promise<TickReport>`
  - `interface AutoMergeTimers`, `interface AutoMergeSupervisor { close(): Promise<void> }`
  - `function startAutoMerge(deps: AutoMergeDeps, intervalMs?: number, timers?: AutoMergeTimers): AutoMergeSupervisor` (the timer loop)
- `src/jira/start.ts`: `interface StartJiraAutoMergeIo`, `function startJiraAutoMerge(deps: Pick<AppDeps, 'config' | 'db'>, io: StartJiraAutoMergeIo): AutoMergeSupervisor | null`
  (named after `startJiraWatch`, its neighbour; `startAutoMerge` is the loop in `autoMerge.ts`, as `startWatcher` is in `watch.ts`)
- `src/background.ts`: `BackgroundOptions.sessionResumer?: SessionResumer`
- `tests/unit/jira/autoMerge.test.ts` (new)

**Signature changes:**
- `messagePane(deps: ResumeDeps, paneId, text)` -> `messagePane(deps: TmuxDeps, paneId, text)` (`src/sessions/resume.ts:434`).
  Type-only widening (`ResumeDeps` is a superset of `TmuxDeps`, the body uses only tmux); every existing caller compiles unchanged.
- `src/daemon.ts`: builds the one `SessionResumer` (`defaultSessionResumer(deps)`) and hands it to both `createApp(deps, { chat, sessionResume })` and `startBackground(deps, { …, sessionResumer })`.

**Requires (from earlier phases):** all from Phase 1, exactly as the index's Shared contract states:
- `src/jira/repo.ts`: `export interface AutoMergeState`; `JiraWatchRepo.autoMerge()`, `.haltAutoMerge(key, reason, at)`,
  `.claimMerge(key, at): Promise<boolean>` (null -> `sent`, setting `merge_sent_at = at`), `.finishMerge(key, state, detail, at)`;
  `TicketSessionRow` with exactly the contract's added fields (`mergeState: 'sent' | 'merged' | 'comment-only' | 'failed' | null`,
  `mergeSentAt`, `mergeDoneAt: Date | null`, `mergeDetail: string | null`, `lastReply: { seq; at: Date | null; text } | null`,
  `lastPromptSeq: number | null`); `sessions()` returns every spawned ticket including those with a final `mergeState`.
- `src/jira/eligibility.ts`: `eligibleForMerge(rows: readonly TicketSessionRow[], live: ReadonlyMap<string, LiveSession>): TicketSessionRow[]`, the eligible rows themselves, oldest `spawnedAt` first, then key. A live session counts as free only when its `status` is exactly `'idle'`; null or any other status is busy. The settle step below uses the same rule.
- The merge-result read rule (phase 1's contract, settled by the reconciler): a `sent` ticket's result is `mergeResultOf(lastReply.text)` only when `lastReply.seq === lastPromptSeq` and `lastPromptAt !== null && lastPromptAt >= mergeSentAt`. `lastReply.at` (`cc_session_replies.at`, nullable) is never used.
- `src/jira/markers.ts`: `mergeResultOf(reply: string | null): MergeResult | null`, `type MergeResult`.
- `src/jira/prompt.ts`: `autoMergePrompt(key: string): string`, whose first line is `p`.
- Migration `0050` columns (used by the Proof seeds): `jira_watch_state.auto_merge`, `.auto_merge_halted_key`, `.auto_merge_halted_reason`, `.auto_merge_halted_at`; `jira_watch_issues.merge_state` (check allows `sent`), `.merge_sent_at`, `.merge_done_at`, `.merge_detail`.
- Routes `POST /api/jira/auto-merge` `{"enabled": true}` and `POST /api/jira/auto-merge/resume` (used by the Proof only).

**Leaves alone (owned by others):** `src/db/schema.ts`, `drizzle/*`, `src/jira/repo.ts`, `src/jira/markers.ts`,
`src/jira/eligibility.ts`, `src/jira/prompt.ts`, `src/jira/sessionsView.ts`, `src/http/jiraApi.ts`,
`scripts/docs/httpRoutes.ts` (Phase 1); `claude/mods/**` (Phase 3); `CLAUDE.md`, `docs/**`,
`.claude/skills/verify-notesd/**` (Phase 4).

## Files

| File | Action | What changes |
|---|---|---|
| `src/jira/autoMerge.ts` | create | the pure tick `runAutoMergeTick` and the timer loop `startAutoMerge` |
| `src/jira/start.ts` | modify | imports (lines 1-8); new `startJiraAutoMerge` appended after line 146 |
| `src/background.ts` | modify | start `startJiraAutoMerge` after `startJiraWatch` (line 40), close it in the stop (line 47), new `sessionResumer` option |
| `src/daemon.ts` | modify | import (after line 22); one shared resumer at line 151, passed at line 163 |
| `src/sessions/resume.ts` | modify | line 434: `messagePane` takes `TmuxDeps` |
| `tests/unit/jira/autoMerge.test.ts` | create | every supervisor rule as a unit test with fakes |

## Implementation Steps

Run `npm ci` in the worktree first if it has no `node_modules`.

Invariant 0 (no older rule outranks this feature): the files this phase edits (`src/jira/start.ts`, `src/background.ts`,
`src/daemon.ts`, `src/sessions/resume.ts`) hold no sentence saying a ticket session never merges, deploys or writes to
Jira, or that only the owner types `p` (checked by the reconciler with grep); the new comments below name the queue.

### Step 1: Let `messagePane` take only what it uses
**File:** `src/sessions/resume.ts:433-441`
**Change:** the parameter type goes from `ResumeDeps` to `TmuxDeps` (defined at line 150; type aliases are hoisted).
The body is unchanged. The supervisor types with the tmux of `defaultClaudeWindowDeps`, which has no `live`,
`repoCwds` or `loadHandoff`.
**Code:**
```ts
/** Type text into the pane as one bracketed paste, then Enter. Leaves copy mode first. */
export async function messagePane(deps: TmuxDeps, paneId: string, text: string): Promise<void> {
  const inMode = (await tmux(deps, ['display-message', '-p', '-t', paneId, '#{pane_in_mode}'])).trim();
  if (inMode === '1') await tmux(deps, ['send-keys', '-t', paneId, '-X', 'cancel']);
  const buffer = `notesd-resume-${randomBytes(4).toString('hex')}`;
  await tmux(deps, ['set-buffer', '-b', buffer, '--', clipUtf8(text, TMUX_TEXT_MAX_BYTES)]);
  await tmux(deps, ['paste-buffer', '-p', '-d', '-b', buffer, '-t', paneId]);
  await tmux(deps, ['send-keys', '-t', paneId, 'Enter']);
}
```
**Impact:** none at runtime. `resumeNode` (line 630) still passes its `ResumeDeps`. `npm run typecheck` proves it.

### Step 2: The supervisor
**File:** `src/jira/autoMerge.ts` (new)
**Change:** the whole module. `runAutoMergeTick` is one tick, deterministic given its deps and memory; the idle and
closed clocks live in `AutoMergeMemory` (in memory, so they start over after a daemon restart, as the contract
says). `startAutoMerge` runs a tick now and every `intervalMs`, never two at once, and logs a tick that throws.
**Code:**
```ts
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
    if (text !== null && result === 'failed') return { kind: 'end', ending: { state: 'failed', reason: failedReason(text) } };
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
```
**Impact:** new module, imported only by `src/jira/start.ts` (step 3) and the test (step 6). If phase 1 typed
`eligibleForMerge`'s `live` parameter as `Map`, the `Map` from `deps.live()` still fits; if as `ReadonlyMap`, too.

### Step 3: Start it from the Jira settings, watch on or off
**File:** `src/jira/start.ts:1-8` (imports) and after line 146 (end of file)
**Change:** replace the import block (lines 1-8) with the one below, and append `StartJiraAutoMergeIo` and
`startJiraAutoMerge`. The resumer is passed in (step 4 gives it the daemon's one), so `src/jira` does not import
`src/http`. The live registry and the tmux deps are made lazily, so a test that passes fakes never reads
`config.sessions` or `config.chat`.
**Code (imports, lines 1-8):**
```ts
import { randomUUID } from 'node:crypto';
import type { AppDeps } from '../deps.js';
import { readLiveRegistry, type LiveSession } from '../sessions/registry.js';
import {
  defaultClaudeWindowDeps,
  messagePane,
  openClaudeWindow,
  pickTmuxSession,
  promptArgs,
  type ClaudeWindowDeps,
  type SessionResumer,
  type TmuxDeps,
} from '../sessions/resume.js';
import { AUTO_MERGE_TICK_MS, startAutoMerge, type AutoMergeDeps, type AutoMergeStore, type AutoMergeSupervisor } from './autoMerge.js';
import { JiraClient, defaultCredentialFiles, loadAuth } from './client.js';
import { startTicketByHand, type ManualStartResult } from './manual.js';
import { linkTicketNotes, singleFlight } from './notes.js';
import { JiraWatchRepo } from './repo.js';
import { startWatcher, type OpenOutcome, type WatchDeps, type Watcher } from './watch.js';
```
**Code (appended after line 146):**
```ts

export interface StartJiraAutoMergeIo {
  /** The daemon's one SessionResumer (shared with the HTTP routes): closed ticket sessions are resumed through it. */
  resumer: SessionResumer;
  log?: (line: string) => void;
  /** Tests pass a fake; default: Claude Code's live-session registry under CLAUDE_HOME. */
  live?: () => Promise<Map<string, LiveSession>>;
  /** Tests pass a fake; default: this machine's tmux (NOTESD_TMUX_BIN, NOTESD_TMUX_SOCKET). */
  window?: () => TmuxDeps;
  /** Tests pass a fake; default: JiraWatchRepo on the daemon's database. */
  store?: AutoMergeStore;
  /** Tests pass a fake loop or one with fake timers; default: startAutoMerge. */
  start?: (deps: AutoMergeDeps, intervalMs: number) => AutoMergeSupervisor;
}

/**
 * The Jira auto-merge supervisor (src/jira/autoMerge.ts). Started whenever `JIRA_WATCH_BASE_URL` and
 * `JIRA_WATCH_REPO_DIR` are set, with the watch on or off, because sessions started by hand with `/fix-jira-ticket`
 * exist with the watch off. It sends only while the switch stored in `jira_watch_state` is on (off by default, and
 * on every throwaway or test database). Returns the supervisor to close, or null when the Jira settings are absent.
 */
export function startJiraAutoMerge(deps: Pick<AppDeps, 'config' | 'db'>, io: StartJiraAutoMergeIo): AutoMergeSupervisor | null {
  const cfg = deps.config.jiraWatch;
  if (cfg === undefined || cfg.baseUrl === '' || cfg.repoDir === '') return null;
  const log = io.log ?? ((line: string) => console.log(line));
  let tmuxDeps: TmuxDeps | undefined;
  const window = io.window ?? (() => (tmuxDeps ??= defaultClaudeWindowDeps({ claudeBin: deps.config.chat.claudeBin })));
  const autoMergeDeps: AutoMergeDeps = {
    store: io.store ?? new JiraWatchRepo(deps.db),
    live: io.live ?? (() => readLiveRegistry({ claudeHome: deps.config.sessions.claudeHome })),
    // messagePane only: resumeNode would focus the pane first and move the owner's tmux client.
    typeIntoPane: (paneId, text) => messagePane(window(), paneId, text),
    resumer: io.resumer,
    permissionMode: cfg.permissionMode,
    now: () => new Date(),
    log,
  };
  log(
    `[notesd] jira auto-merge supervisor on: a tick every ${Math.round(AUTO_MERGE_TICK_MS / 1000)} s; it sends only while the switch in /jira-sessions is ON`,
  );
  return (io.start ?? startAutoMerge)(autoMergeDeps, AUTO_MERGE_TICK_MS);
}
```
**Impact:** `startJiraWatch` and `createTicketSessions` are unchanged; the only edits above them are imports.

### Step 4: Start and stop it with the other background jobs
**File:** `src/background.ts` (whole file, 49 lines)
**Change:** new imports, the `sessionResumer` option, `startJiraAutoMerge` after `startJiraWatch` (line 40), and its
`close()` in the stop's `Promise.all` (line 47). The doc comment names the new job.
**Code:**
```ts
import { startAdversary } from './adversary/start.js';
import { startEgressLine } from './db/egressStart.js';
import type { AppDeps } from './deps.js';
import { startStreamJobs } from './directStream/startJobs.js';
import { startEmbeddingWorkers } from './embeddings/start.js';
import { defaultSessionResumer } from './http/sessionResume.js';
import { startImagesBackground } from './images/start.js';
import { startJiraAutoMerge, startJiraWatch } from './jira/start.js';
import { startMoviesSync } from './movies/start.js';
import type { SessionResumer } from './sessions/resume.js';
import { startSessionsBackground } from './sessions/start.js';
import type { Summarizer } from './sessions/summarize.js';

export { REPLY_EMBED_KICK_MS, SUMMARY_DUE_MARGIN_MS } from './sessions/start.js';

export type StopBackground = () => Promise<void>;

export interface BackgroundOptions {
  /**
   * Session summarizer (phase 6). Omitted or null: summaries off, session embeddings still run
   * when an embedder is configured. The daemon passes the Agent SDK Haiku summarizer; tests pass
   * a fake or nothing.
   */
  sessionSummarizer?: Summarizer | null;
  /**
   * The daemon's one SessionResumer, the one createApp's routes use (src/daemon.ts passes it). The Jira auto-merge
   * resumes closed ticket sessions through it, so its memory of windows opened moments ago also covers the pane's go
   * button and a session is never resumed twice. Omitted (tests): one is made here.
   */
  sessionResumer?: SessionResumer;
}

/**
 * Long-running work beside the HTTP server, each started by a function beside its subsystem, in this order: the inbox
 * (after the legacy images are copied in), the note and image embedding workers, the Claude Code session jobs, the
 * Seer Adversarial reviewer, the movies library's poll loop, the Stream side's jobs, the hourly egress line, the Jira
 * watch (off unless asked for), and the Jira auto-merge supervisor (started whenever the Jira settings are set; it
 * sends only while its switch in the database is on).
 * Returns one stop: timers first, then the inbox, then the seek previews and the downloads, then every other closer
 * in parallel (each bounded by its grace, well under main.ts's 10 s exit).
 */
export async function startBackground(deps: AppDeps, options: BackgroundOptions = {}): Promise<StopBackground> {
  const images = await startImagesBackground(deps);
  const embeddings = startEmbeddingWorkers(deps);
  const sessions = startSessionsBackground(deps, options.sessionSummarizer ?? null);
  startAdversary(deps);
  startMoviesSync(deps);
  const stream = startStreamJobs(deps);
  const stopEgress = startEgressLine(deps.db);
  const jiraWatch = startJiraWatch(deps);
  const jiraAutoMerge = startJiraAutoMerge(deps, { resumer: options.sessionResumer ?? defaultSessionResumer(deps) });

  return async () => {
    stopEgress();
    sessions.halt();
    await images.close();
    await stream.closeFirst();
    await Promise.all([
      ...embeddings.closers(),
      ...sessions.closers(),
      deps.adversary?.close(),
      deps.movies?.close(),
      jiraWatch?.close(),
      jiraAutoMerge?.close(),
      ...stream.closers(),
    ]);
  };
}
```
**Impact:** integration tests that call `startBackground(d)` build configs without Jira settings, so
`startJiraAutoMerge` returns null there. `defaultSessionResumer(deps)` does no I/O when built.

### Step 5: One resumer for the routes and the supervisor
**File:** `src/daemon.ts` (import after line 22; lines 151 and 163)
**Change:** `createSessionResumer` keeps the windows it opened in the last 20 s (`RecentSpawns`, `resume.ts:556`), which
is what stops a second resume of a session the registry does not list yet. Two resumers would not see each
other's windows: the supervisor's resume and a press of the pane's go button seconds later would open two copies.
So the daemon builds one and hands it to both.
**Code (new import line, after `import { createApp } from './http/app.js';`):**
```ts
import { defaultSessionResumer } from './http/sessionResume.js';
```
**Code (replaces line 151 `const app = createApp(deps, { chat });`):**
```ts
  // One resumer for the routes, the MCP tool and the Jira auto-merge: its memory of windows opened moments ago is
  // what stops a session from being resumed twice before the registry lists it.
  const sessionResume = defaultSessionResumer(deps);
  const app = createApp(deps, { chat, sessionResume });
```
**Code (replaces line 163):**
```ts
  const stopBackground = await startBackground(deps, { sessionSummarizer: buildSessionSummarizer(config), sessionResumer: sessionResume });
```
**Impact:** `createApp` already accepts `sessionResume` (`src/http/app.ts:74`) and used `defaultSessionResumer(deps)` when it
was absent, so the routes behave as before.

### Step 6: Unit tests
**File:** `tests/unit/jira/autoMerge.test.ts` (new)
**Change:** every supervisor rule, with a fake store (claim semantics of the contract), a fake registry, a recording
pane typist and resumer, and a settable clock. The wiring test drives the real `messagePane` through a recording
tmux runner. Nothing touches tmux, `~/.claude`, the database or the network.
**Code:**
```ts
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
```
**Impact:** new file; `npx vitest run tests/unit/jira/autoMerge.test.ts` runs it. It depends on phase 1's
`autoMergePrompt`, markers and `eligibleForMerge`, which is how it proves the supervisor honours them (busy,
unmarked, blocked, two markers, stale reply, final states) end to end through the tick.

## Principles applied

Laziness protocol: no tmux helper of its own; `messagePane` is reused by widening its parameter to `TmuxDeps` (step 1), closed sessions go through the existing `SessionResumer`, the choice is phase 1's `eligibleForMerge`, and there is no `paneAlive` pre-check (a gone pane makes `messagePane` throw, which is the same `failed` + halt path as every other delivery error).
Make illegal states unrepresentable: `TickNext` is either `sent` (with key and route) or `held` (with one reason), and an `Ending`/`TickSettled` carries a reason exactly when the state is `failed`, so a merged ticket with a failure reason, or a halt without one, cannot be built.
Encode lessons in structure: `RecentSpawns` only prevents a double resume inside one `SessionResumer`, so `src/daemon.ts` now builds one resumer and hands it to both `createApp` and the supervisor (step 5), not two.
Test behavior, not implementation: the tests drive `runAutoMergeTick` through its injected boundary (store, registry, typist, resumer, clock) and assert what is observable (text typed and where, resume requests, rows and halt written); the wiring test runs the real `messagePane` against a recording tmux runner and asserts no client-moving command is sent.
Prove it works: the Proof drives a verify-notesd throwaway daemon whose tmux is the recording fake, with seeded tickets, sessions and registry files, and reads the rows and the tmux call log back.

## Verification

**Build:** `npm run typecheck`
**Tests:** `npm test`
**Proof:** the supervisor runs in a throwaway daemon built from this worktree and is driven only through seeded rows,
seeded registry files and the two phase 1 routes; its tmux is verify-notesd's recording fake.
- Harness: `.claude/skills/verify-notesd` (`scripts/verify.sh up|exec|sql|api|restart|down`). The journeys use the
  driver below. Save it as `<your scratchpad>/am-proof.sh` and run it from the worktree root, never from the main
  checkout (whose `.env.local` sets the owner's Jira settings). It is this phase's one-off proof driver and is never
  committed: the kept, rerunnable journey of the feature entry is phase 4's `.claude/skills/verify-notesd/scripts/jira/auto-merge.sh`,
  which covers the switch, the routes and the live-pane path; this driver additionally drives what that script
  does not (a closed session's resume, the 3-hour and 5-minute limits, the go route through the shared resumer).
  It exports, for every `up` and `restart`: `JIRA_WATCH_BASE_URL=http://127.0.0.1:9`, `JIRA_WATCH_REPO_DIR="$PWD"`
  (the supervisor starts with these; `verify.sh` still pins the watch off and nothing calls Jira),
  `JIRA_WATCH_PERMISSION_MODE=plan`, `NOTESD_CLAUDE_BIN=/nonexistent/claude` (not executable: no `claude` can run and
  session summaries are off) and `NOTESD_SESSIONS=off` (no session ingest over the seeded sessions). It never touches
  the live daemon on 7317, its switch, or a real ticket session. A live session is a registry file with `pid` 1
  (always alive), `status` idle, in fake pane `%N`. The fake tmux answers every call with success, so typing into a
  seeded pane needs no pane list (the supervisor does no `list-panes` check).

```bash
#!/usr/bin/env bash
# am-proof.sh: drives the Jira auto-merge supervisor (JIRA_AUTO_MERGE phase 2) on a verify-notesd throwaway daemon.
# Never the live daemon on 7317, never the owner's tmux (verify.sh pins every run's tmux to its recording fake,
# scripts/stream/fake-tmux.sh), never a real Claude Code session. Run from the worktree root.
#   am-proof.sh up                                         prints RUN=<id>
#   am-proof.sh restart RUN
#   am-proof.sh seed RUN KEY NODE SOURCE AGE_MIN PANE REPLY  PANE: N (live, idle, pane %N) or - (closed)
#                                                          REPLY: ready-fix | ready-no-fix | blocked | unmarked | two
#   am-proof.sh seed-sent RUN KEY NODE SENT_MIN_AGO        a ticket the queue claimed long ago; its session is closed
#   am-proof.sh reply RUN KEY TEXT                         the queue's prompt and the session's reply to it, stored now (\n is a new line)
#   am-proof.sh on RUN | resume RUN                        POST /api/jira/auto-merge {"enabled":true} | .../resume
#   am-proof.sh wait RUN KEY STATE SECONDS                 PASS when KEY's merge_state is STATE within SECONDS
#   am-proof.sh hold RUN KEY STATE SECONDS                 sleeps SECONDS, PASS when KEY's merge_state is still STATE
#   am-proof.sh show RUN                                   every ticket's merge state and detail, and the halt
#   am-proof.sh typed RUN N                                how many pastes went into pane %N
#   am-proof.sh moved RUN                                  how many select-window / select-pane / switch-client calls
#   am-proof.sh resumed RUN KEY                            new windows running claude --resume <KEY's session> --permission-mode plan p
#   am-proof.sh pastes RUN                                 how many pastes went anywhere
#   am-proof.sh started RUN                                how many times the daemon logged the supervisor's start
set -euo pipefail
V=.claude/skills/verify-notesd/scripts/verify.sh
VH="${VERIFY_HOME:-$HOME/.local/state/notesd-verify}"
export JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD" JIRA_WATCH_PERMISSION_MODE=plan NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off
[ -f src/jira/autoMerge.ts ] && [ ! -f .env.local ] || { echo "run from the worktree root (no .env.local)" >&2; exit 2; }

reply_text() {
  case "$1" in
    ready-fix) printf '%s' 'JIRA-SESSION-RESULT: ready-fix\n\nFixed on fix/KEY, pushed and verified.' ;;
    ready-no-fix) printf '%s' 'JIRA-SESSION-RESULT: ready-no-fix\n\nNothing to change here.' ;;
    blocked) printf '%s' 'JIRA-SESSION-RESULT: blocked\n\nCannot reproduce.' ;;
    unmarked) printf '%s' 'Fixed on fix/KEY. Waiting for you.' ;;
    two) printf '%s' 'JIRA-SESSION-RESULT: ready-fix\n\nJIRA-SESSION-RESULT: blocked' ;;
    *) echo "unknown reply $1" >&2; exit 2 ;;
  esac
}

registry() { # RUN KEY PANE STATUS
  mkdir -p "$VH/$1/claude/sessions"
  printf '{"pid":1,"sessionId":"verify-%s","status":"%s","tmux":"verify:@1.%%%s","kind":"interactive"}\n' "$2" "$4" "$3" >"$VH/$1/claude/sessions/$3.json"
}

state_of() { # RUN KEY
  "$V" sql "$1" "select 'STATE:' || coalesce(merge_state, 'null') from jira_watch_issues where key = '$2'" 2>/dev/null \
    | grep -oE 'STATE:[a-z-]+' | tail -1 | cut -d: -f2
}

calls() { local f="$VH/$1/tmux/calls.log"; if [ -f "$f" ]; then grep -cP "$2" "$f" || true; else echo 0; fi; }

cmd="${1:?command}"; shift
case "$cmd" in
  up)
    out="$("$V" up)"; echo "$out" >&2
    echo "RUN=$(sed -n 's/^RUN=//p' <<<"$out")" ;;
  restart) "$V" restart "$1" ;;
  seed)
    run=$1 key=$2 node=$3 source=$4 age=$5 pane=$6; text="$(reply_text "$7")"; sid="verify-$key"
    "$V" exec "$run" "insert into cc_sessions (session_id, node_id, host) values ('$sid', '$node', '$(hostname)');
insert into cc_session_prompts (session_id, seq, at, text) values ('$sid', 1, now() - interval '$age minutes', 'first prompt of $key');
insert into cc_session_replies (session_id, seq, at, text) values ('$sid', 1, now() - interval '$age minutes' + interval '30 seconds', E'$text');
insert into jira_watch_issues (key, summary, issue_created_at, status, attempts, session_id, source, spawned_at, seen_at)
  values ('$key', 'verify $key', now() - interval '2 days', 'spawned', 1, '$sid', '$source', now() - interval '$age minutes', now())"
    if [ "$pane" != - ]; then registry "$run" "$key" "$pane" idle; fi ;;
  seed-sent)
    run=$1 key=$2 node=$3 ago=$4; sid="verify-$key"; text="$(reply_text ready-fix)"
    "$V" exec "$run" "insert into cc_sessions (session_id, node_id, host) values ('$sid', '$node', '$(hostname)');
insert into cc_session_prompts (session_id, seq, at, text) values ('$sid', 1, now() - interval '$((ago + 60)) minutes', 'first prompt of $key');
insert into cc_session_replies (session_id, seq, at, text) values ('$sid', 1, now() - interval '$((ago + 30)) minutes', E'$text');
insert into jira_watch_issues (key, summary, issue_created_at, status, attempts, session_id, source, spawned_at, seen_at, merge_state, merge_sent_at)
  values ('$key', 'verify $key', now() - interval '2 days', 'spawned', 1, '$sid', 'watch', now() - interval '$((ago + 60)) minutes', now(), 'sent', now() - interval '$ago minutes')" ;;
  reply)
    # What the ingester stores once the session answered the queue: the queue's prompt as the next prompt seq,
    # stored now (after the claim), and the reply to it under the same seq. The settle rule needs both.
    run=$1 key=$2; sid="verify-$key"
    "$V" exec "$run" "insert into cc_session_prompts (session_id, seq, at, text)
  values ('$sid', (select coalesce(max(seq), 0) + 1 from cc_session_prompts where session_id = '$sid'), now(), 'p');
insert into cc_session_replies (session_id, seq, at, text)
  values ('$sid', (select max(seq) from cc_session_prompts where session_id = '$sid'), now(), E'$3')" ;;
  on) "$V" api "$1" POST /api/jira/auto-merge '{"enabled":true}' ;;
  resume) "$V" api "$1" POST /api/jira/auto-merge/resume ;;
  wait)
    run=$1 key=$2 want=$3 secs=$4; end=$((SECONDS + secs)); got=""
    while [ $SECONDS -le $end ]; do
      got="$(state_of "$run" "$key")"
      [ "$got" = "$want" ] && { echo "PASS $key=$want"; exit 0; }
      sleep 5
    done
    echo "FAIL $key=$got, wanted $want within ${secs}s"; exit 1 ;;
  hold)
    run=$1 key=$2 want=$3; sleep "$4"; got="$(state_of "$run" "$key")"
    if [ "$got" = "$want" ]; then echo "PASS $key=$want after $4s"; else echo "FAIL $key=$got, wanted $want"; exit 1; fi ;;
  show)
    "$V" sql "$1" "select key, coalesce(merge_state, 'null') as merge_state, merge_sent_at is not null as sent_at, merge_done_at is not null as done_at, merge_detail from jira_watch_issues order by key"
    "$V" sql "$1" "select auto_merge, auto_merge_halted_key, auto_merge_halted_reason, auto_merge_halted_at is not null as halted_at from jira_watch_state" ;;
  typed) calls "$1" "^paste-buffer\t.*\t-t\t%$2\$" ;;
  pastes) calls "$1" '^paste-buffer\t' ;;
  moved) calls "$1" '^(select-window|select-pane|switch-client)\t' ;;
  resumed) calls "$1" "\t--resume\tverify-$2\t--permission-mode\tplan\tp\$" ;;
  started) grep -c 'jira auto-merge supervisor on' "$VH/$1/daemon.log" || true ;;
  *) echo "unknown command $cmd" >&2; exit 2 ;;
esac
```

- Feature-map entries: `.claude/skills/verify-notesd/features/jira-watch.md` (read only here; Phase 4 owns its update, see Handoffs)
- Journeys (all from the worktree root; `S=<scratchpad>/am-proof.sh`; run A is `RUN=$(bash $S up | sed -n 's/^RUN=//p')`):
  - **J1** · traces R3.1, R3.2, R3.3, R3.4, R4.2, R4.3, R4.4, R4.5, R4.6 — `npx vitest run tests/unit/jira/autoMerge.test.ts` → passes when every test passes, among them "sends nothing while the switch is off", "sends nothing while the queue is halted", "types the prompt into exactly one ready session, the oldest opened first (then by key)", "sends to no other session while one is in flight", the nine "never delivers to a session that is …" cases, "chooses a session started by hand like one the watch opened", "resumes a closed ready session with the permission mode and the prompt as its next turn", "types nothing and records nothing when the claim is lost", "keeps waiting for a ticket sent before the restart and never delivers to it again", the eight "halts …" cases, "reads a result whose reply time is unknown, once the queue's prompt is stored and answered", "never reads the old report reply as the result, even with no times and a result line in it", "treats a live session with no status as busy: no result is read and no idle clock runs", "still settles the merge in flight after the switch is turned off, and sends nothing new", "works through the sessions already waiting when the switch goes on, one at a time" and "logs a tick that throws and runs the next one"
  - **J2** · traces R3.1, R4.2, R4.6 — run A: `bash $S started $RUN` (prints 1); `bash $S seed $RUN VER-1 V1-AA manual 50 7 ready-fix`; `bash $S seed $RUN VER-2 V2-AA watch 40 8 ready-no-fix`; `bash $S seed $RUN VER-3 V3-AA watch 60 9 blocked`; `bash $S seed $RUN VER-4 V4-AA watch 70 10 unmarked`; `bash $S seed $RUN VER-6 V6-AA watch 80 11 two`; `bash $S on $RUN`; `bash $S wait $RUN VER-1 sent 45`; `bash $S show $RUN`; `bash $S typed $RUN 7`; `bash $S pastes $RUN`; `bash $S moved $RUN` → passes when `wait` prints `PASS VER-1=sent` (the manual session opened 50 min ago is chosen although blocked, unmarked and twice-marked sessions were opened earlier), `show` lists VER-2, VER-3, VER-4 and VER-6 with `merge_state` `null`, `typed 7` and `pastes` both print `1`, and `moved` prints `0` (nothing moved a tmux client)
  - **J3** · traces R3.2, R3.3, R3.4, R4.2 — run A after J2: `bash $S hold $RUN VER-2 null 40`; `bash $S typed $RUN 8`; `bash $S reply $RUN VER-1 'JIRA-MERGE-RESULT: merged\n\nOn main, staging verified, ticket moved.'`; `bash $S wait $RUN VER-1 merged 45`; `bash $S wait $RUN VER-2 sent 45`; `bash $S show $RUN`; `bash $S typed $RUN 8`; `bash $S pastes $RUN` → passes when the `hold` prints `PASS VER-2=null after 40s` and the first `typed 8` prints `0` (nothing sent while VER-1 is in flight), both `wait`s print PASS with no request made between them, `show` gives VER-1 `merged` with `done_at` `t`, VER-3, VER-4, VER-6 still `null`, the second `typed 8` prints `1` and `pastes` prints `2`
  - **J4** · traces R4.4 — run A after J3 (VER-2 is `sent`, its session idle with only its old report): `bash $S restart $RUN`; `bash $S started $RUN`; `bash $S hold $RUN VER-2 sent 45`; `bash $S typed $RUN 8`; `bash $S pastes $RUN` → passes when `started` prints `2` (the restarted daemon started the supervisor again), the `hold` prints `PASS VER-2=sent after 45s`, `typed 8` still prints `1` and `pastes` still prints `2` (nothing typed again after the restart)
  - **J5** · traces R4.3 — run A after J4: `bash $S reply $RUN VER-2 'JIRA-MERGE-RESULT: failed\n\nstep 2 deploy_staging: pipeline red'`; `bash $S wait $RUN VER-2 failed 45`; `bash $S seed $RUN VER-7 V7-AA watch 100 12 ready-fix`; `bash $S hold $RUN VER-7 null 40`; `bash $S typed $RUN 12`; `bash $S show $RUN`; `bash $S resume $RUN`; `bash $S wait $RUN VER-7 sent 45`; `bash $S typed $RUN 12` → passes when VER-2 becomes `failed` with `merge_detail` `the session reported failed: step 2 deploy_staging: pipeline red`, `show` gives `auto_merge_halted_key` `VER-2` with that reason and `halted_at` `t`, VER-7 stays `null` and `typed 12` prints `0` while halted, and after the resume VER-7 becomes `sent` and `typed 12` prints `1`; then `.claude/skills/verify-notesd/scripts/verify.sh down $RUN`
  - **J6** · traces R4.3 — run B, a new `RUN=$(bash $S up | sed -n 's/^RUN=//p')`: `bash $S seed-sent $RUN VER-9 V9-AA 240`; `bash $S seed $RUN VER-5 V5-AA watch 30 - ready-fix`; `bash $S on $RUN`; `bash $S wait $RUN VER-9 failed 45`; `bash $S show $RUN`; `bash $S hold $RUN VER-5 null 40`; `bash $S resumed $RUN VER-5` → passes when VER-9 becomes `failed` with `merge_detail` `no result after 3 hours`, `show` gives `auto_merge_halted_key` `VER-9` with reason `no result after 3 hours`, VER-5 stays `null` and `resumed VER-5` prints `0` while halted
  - **J7** · traces R4.5 — run B after J6: `bash $S resume $RUN`; `bash $S wait $RUN VER-5 sent 45`; `bash $S resumed $RUN VER-5`; `bash $S pastes $RUN` → passes when VER-5 becomes `sent`, `resumed VER-5` prints `1` (one `new-window` whose command is `claude --resume verify-VER-5 --permission-mode plan` followed by the prompt whose first line is `p`) and `pastes` prints `0` (a closed session is resumed, not typed into)
  - **J8** · traces R4.3 — run B after J7 (the fake tmux opened no real claude, so VER-5's session never appears in the registry): `bash $S wait $RUN VER-5 failed 420`; `bash $S show $RUN` → passes when VER-5 becomes `failed` with `merge_detail` `the session closed without a result line` and `auto_merge_halted_key` is `VER-5`; then `.claude/skills/verify-notesd/scripts/verify.sh down $RUN`
- Neighbor check: the pane's go button now goes through the same (shared) resumer, and `messagePane`'s type changed: `npx vitest run tests/unit/jira tests/unit/sessions/resume.test.ts tests/unit/sessions/sessionResumeRoute.test.ts tests/unit/sessions/sessionResumeTool.test.ts` → passes when all pass; and in run B after J6, before J7 (VER-9 is `failed`, its session closed): `.claude/skills/verify-notesd/scripts/verify.sh api $RUN POST /api/jira/sessions/VER-9/go` then `grep -cP '\t--resume\tverify-VER-9\t--permission-mode\tplan$' ~/.local/state/notesd-verify/$RUN/tmux/calls.log` → passes when the route answers 200 with `"action":"resumed"` and `"key":"VER-9"`, and the grep prints `1` (the go button still resumes a closed ticket session with its permission mode and no prompt)
- Cost: none billed. No LLM turn: Jira is never called, no real claude runs (the fake tmux records `new-window`), session ingest and summaries are off. Wall time about 14 minutes (ticks are 30 s; J8 waits 5 to 6 minutes).

**Exit criteria:** `npm run typecheck` and `npm test` pass; J1 to J8 print PASS / the stated counts against throwaway
daemons; with the switch never flipped (J2's `started` before `on`) nothing is typed, and the daemon starts,
restarts and stops cleanly with the supervisor running.

## Handoffs

- **Phase 1 (answered by the reconciler from phase 1's plan; build against these):**
  - `eligibleForMerge(rows, live)` returns the eligible `TicketSessionRow`s themselves (not keys), oldest `spawnedAt` first then key, and takes a `ReadonlyMap<string, LiveSession>` (the `Map` from `readLiveRegistry` fits). A live session is free only with `status === 'idle'`.
  - `AutoMergeState` is exported from `src/jira/repo.ts`, as are `MergeState` and `LastReply`.
  - `TicketSessionRow` gains exactly `mergeState`, `mergeSentAt`, `mergeDoneAt`, `mergeDetail`, `lastReply`, `lastPromptSeq`.
  - `claimMerge(key, at)` sets `merge_sent_at = at` in the same update as `merge_state = 'sent'`, and only on a row with `status = 'spawned'`; `sessions()` keeps returning rows whose `merge_state` is final; `finishMerge` writes only a `sent` row and cuts `detail` to 500 characters; `haltAutoMerge` cuts `reason` to 500 and creates the state row when absent.
  - `lastReply.at` is `cc_session_replies.at` and may be null; the settle step does not use it (rule in Step 2's `resultReply`).
  - `autoMergePrompt(key)`'s first line is exactly `p` (J7's `resumed` match depends on it).
- **Phase 4:** the kept journey script is phase 4's `.claude/skills/verify-notesd/scripts/jira/auto-merge.sh`; this phase's `am-proof.sh` stays in the scratchpad and is not promoted. The guide says that a live session is typed into without moving the owner's screen, while a CLOSED session is resumed in a new window that `openClaudeWindow` shows on the most recently active tmux client (`src/sessions/resume.ts:551`), as the pane's go button does (accepted: only the live path is guaranteed not to move the screen).
- **Not done here, by design:** no environment variable for the tick interval or the time limits (the contract fixes them); the throwaway journeys wait for real ticks instead.

## Rollback

Revert this phase's commit. `src/sessions/resume.ts` returns to `ResumeDeps` (no caller relied on the wider type
except this phase), `src/daemon.ts` goes back to letting `createApp` build its own resumer, and nothing writes
`merge_state` any more; phase 1's columns stay, null or final, and the pane keeps showing them. A ticket left `sent`
at rollback time stays `sent` until cleared by hand (`update jira_watch_issues set merge_state = 'failed',
merge_detail = 'rolled back' where merge_state = 'sent'`).
