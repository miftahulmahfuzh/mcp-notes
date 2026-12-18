# Plan: Jira watch auto-merge

**Slug:** jira-auto-merge
**Date:** 2026-12-18 13:04
**Analysis:** `.workflows/analyze/20261218-130401-K7QM_code_analyzer.md`
**Worktree:** `/home/miftah/.worktrees/mcp-notes/jira-auto-merge`
**Branch:** `feature/jira-auto-merge` (base: `origin/main` @ `dcb2a98`)
**Phases:** 4
**Status:** complete
**Coordinator:** —

---

## Why

Add a persistent `auto_merge` switch (default off) to the Jira bug-watch pipeline in /home/miftah/mcp-notes (src/jira/*, src/http/jiraApi.ts, claude/mods/jira-sessions), then ship it. Requirements: (1) state persisted in the daemon's Postgres (new column on one-row `jira_watch_state`), survives reboot; loopback-only endpoint to flip it; returned by GET /api/jira/sessions. (2) /jira-sessions pane: a Button in the header that shows and toggles auto-merge ON/OFF (no dedicated toggle element exists; Button press runs code with no model turn); sessions merged via auto-merge get a glyph on the ticket's FIRST line, no new row; show "queue halted at <KEY>" when halted. (3) Supervisor is a deterministic sequential queue inside the notes daemon, NOT an LLM agent: when a ticket session has finished its report and is idle, and auto-merge is on, queue it; type `p` into one session's tmux pane at a time (note: text+Enter in a single send-keys burst does not submit; send separately), wait for completion, record the outcome per ticket, then next. `p` keeps its existing meaning in agentic_golang (merge to main -> deploy_staging -> verify on staging -> Jira comment/move to fixed -> TRD/docs update -> worktree+branch cleanup; comment-only path for not-our-bug tickets). Turning the toggle on also drains sessions already waiting. (4) Robustness: idle != done, so the ticket prompt (src/jira/prompt.ts) must end its report with a fixed machine-readable marker line (ready with fix / ready no fix / blocked) and only marked sessions get `p`; `p` outcome must also be machine-readable (merged / comment-only / failed); a failed `p` HALTS the queue until the owner clears it; queue state survives a daemon restart and never types `p` twice into the same session; closed sessions that are ready must be resumed (with the ticket permission mode) before `p`; sessions started by hand with /fix-jira-ticket are included. (5) Rewrite the now-reversed rule ("never make it merge, deploy or write to Jira") in prompt.ts and mcp-notes CLAUDE.md line ~116 as "unless auto-merge is on"; update docs/guide/sessions.md, http-api.md, the mod README, the verify-notesd jira-watch feature entry, and tests (tests/unit/jira/*, mod tests). Owner decisions already made: no human code review is wanted (QA retests after the ticket moves to fixed); reversing the 2026-12-02 rule is accepted; laptop-must-stay-up is accepted. Defaults: halt on failure, manual sessions included, backlog drained on toggle-on.

The owner's motive: on 16 Dec 2026 nine implemented ticket sessions were waiting, and typing `p` into each one after the last had finished took a morning. They type `p` every time and never review the code; QA retests when the ticket moves to `fixed`.

## Requirements

| ID | What the user asked for (verbatim) | Phases |
|---|---|---|
| R1 | (1) state persisted in the daemon's Postgres (new column on one-row `jira_watch_state`), survives reboot; loopback-only endpoint to flip it; returned by GET /api/jira/sessions. | 1 |
| R2 | (2) /jira-sessions pane: a Button in the header that shows and toggles auto-merge ON/OFF (no dedicated toggle element exists; Button press runs code with no model turn); sessions merged via auto-merge get a glyph on the ticket's FIRST line, no new row; show "queue halted at <KEY>" when halted. | 3 |
| R3 | (3) Supervisor is a deterministic sequential queue inside the notes daemon, NOT an LLM agent: when a ticket session has finished its report and is idle, and auto-merge is on, queue it; type `p` into one session's tmux pane at a time (note: text+Enter in a single send-keys burst does not submit; send separately), wait for completion, record the outcome per ticket, then next. `p` keeps its existing meaning in agentic_golang (merge to main -> deploy_staging -> verify on staging -> Jira comment/move to fixed -> TRD/docs update -> worktree+branch cleanup; comment-only path for not-our-bug tickets). Turning the toggle on also drains sessions already waiting. | 2 |
| R4 | (4) Robustness: idle != done, so the ticket prompt (src/jira/prompt.ts) must end its report with a fixed machine-readable marker line (ready with fix / ready no fix / blocked) and only marked sessions get `p`; `p` outcome must also be machine-readable (merged / comment-only / failed); a failed `p` HALTS the queue until the owner clears it; queue state survives a daemon restart and never types `p` twice into the same session; closed sessions that are ready must be resumed (with the ticket permission mode) before `p`; sessions started by hand with /fix-jira-ticket are included. | 1, 2 |
| R5 | (5) Rewrite the now-reversed rule ("never make it merge, deploy or write to Jira") in prompt.ts and mcp-notes CLAUDE.md line ~116 as "unless auto-merge is on"; update docs/guide/sessions.md, http-api.md, the mod README, the verify-notesd jira-watch feature entry, and tests (tests/unit/jira/*, mod tests). | 1, 4 |

### Acceptance Criteria

| ID | Pattern | Criterion | Phases | Journeys |
|---|---|---|---|---|
| R1.1 | event | WHEN `POST /api/jira/auto-merge` with `{"enabled": true}` or `{"enabled": false}` arrives from this machine THE SYSTEM SHALL store that value in `jira_watch_state` and answer 200 with the new `auto_merge` object | 1 | P1.J1 |
| R1.2 | ubiquitous | THE SYSTEM SHALL return `auto_merge.enabled` in `GET /api/jira/sessions` as the value stored in the database, `false` on a database that was never switched, and unchanged by a daemon restart | 1 | P1.J1, P1.J4 |
| R1.3 | unwanted | IF `POST /api/jira/auto-merge` or `POST /api/jira/auto-merge/resume` arrives with a non-loopback address or a non-loopback `Origin` THEN THE SYSTEM SHALL answer 403 and change nothing | 1 | P1.J2 |
| R2.1 | event | WHEN the pane's auto-merge Button is pressed THE SYSTEM SHALL post the opposite of the shown value to `POST /api/jira/auto-merge` and redraw the header with the daemon's answer, without a model turn | 3 | P3.J1, P3.J2, P3.J3, P3.J7 |
| R2.2 | state | WHILE a listed session's `merge.state` is `merged` or `comment-only` THE SYSTEM SHALL draw a glyph on that ticket's first line and add no line to its row | 3 | P3.J4, P3.J5, P3.J7 |
| R2.3 | state | WHILE `auto_merge.halted` is not null THE SYSTEM SHALL draw "queue halted at <KEY>" in the pane header with a Button that posts `POST /api/jira/auto-merge/resume` | 3 | P3.J5, P3.J6, P3.J7 |
| R3.1 | complex | WHILE auto-merge is on and not halted and no merge is in flight WHEN a ticket session is not busy and the reply to its last prompt carries `JIRA-SESSION-RESULT: ready-fix` or `JIRA-SESSION-RESULT: ready-no-fix` and its `merge_state` is null THE SYSTEM SHALL deliver the auto-merge prompt to exactly that one session, oldest opened first | 2 | P2.J1, P2.J2 |
| R3.2 | state | WHILE one ticket's `merge_state` is `sent` THE SYSTEM SHALL deliver the auto-merge prompt to no other session | 2 | P2.J1, P2.J3 |
| R3.3 | event | WHEN the session of a `sent` ticket is not busy and its newest reply written after the prompt was sent carries a `JIRA-MERGE-RESULT:` line THE SYSTEM SHALL record `merged`, `comment-only` or `failed` on that ticket with the time | 2 | P2.J1, P2.J3 |
| R3.4 | event | WHEN auto-merge is switched on while ready sessions already wait THE SYSTEM SHALL work through them one at a time without any further request | 2 | P2.J1, P2.J3 |
| R4.1 | ubiquitous | THE SYSTEM SHALL tell every ticket session, in its first prompt, to begin its final report with exactly one `JIRA-SESSION-RESULT:` line (`ready-fix`, `ready-no-fix` or `blocked`) | 1 | P1.J3 |
| R4.2 | unwanted | IF a session's last reply has no `JIRA-SESSION-RESULT:` line, has two different ones, or says `blocked` THEN THE SYSTEM SHALL never deliver the auto-merge prompt to it | 2 | P2.J1, P2.J2, P2.J3 |
| R4.3 | unwanted | IF a merge ends `failed`, cannot be delivered, its session closes without a result line, or it exceeds the time limits THEN THE SYSTEM SHALL record `failed` with the reason on the ticket, store the halt (key, reason, time) and deliver no further prompt until `POST /api/jira/auto-merge/resume` clears it | 2 | P2.J1, P2.J5, P2.J6, P2.J8 |
| R4.4 | unwanted | IF the daemon restarts while a ticket is `sent` THEN THE SYSTEM SHALL keep waiting for that ticket's result and never deliver the prompt to it a second time | 2 | P2.J1, P2.J4 |
| R4.5 | event | WHEN the next ready session is closed THE SYSTEM SHALL resume it in a new tmux window with `JIRA_WATCH_PERMISSION_MODE` and the auto-merge prompt as its next turn | 2 | P2.J1, P2.J7 |
| R4.6 | ubiquitous | THE SYSTEM SHALL treat a session started with `/fix-jira-ticket` the same as one the watch opened when choosing what to merge | 2 | P2.J1, P2.J2 |
| R5.1 | ubiquitous | THE SYSTEM SHALL word the first prompt's steps 5 and 6 so that merging, deploying and writing to Jira are done only after a later `p` in that session, typed by the owner or by the auto-merge queue | 1 | P1.J3 |
| R5.2 | ubiquitous | THE SYSTEM SHALL pass `npm test` (which includes the docs reference check) and `claude plugin test claude/mods/jira-sessions` with the new routes described in `scripts/docs/httpRoutes.ts` and the guide, the mod README, CLAUDE.md and the verify-notesd `jira-watch` entry describing auto-merge | 4 | P4.J1, P4.J2, P4.J3, P4.J4 |

## Scope

**In scope:** the switch and queue state in Postgres; two new loopback routes and new fields on the list route; the marker lines and the two prompt texts; a supervisor loop in the daemon; the pane's toggle, glyph and halt line; tests; CLAUDE.md, the sessions guide, the mod README, the verify-notesd entry.

**Out of scope:**
- Anything in the repository the ticket sessions run in. `p` keeps its meaning there; this plan only types it.
- The daemon writing to Jira, git or CI itself. It still only reads Jira; the session does the work.
- An environment variable for the switch. The owner flips it in the pane and it lives in the database.
- Sessions opened before this change (old prompt, no marker). They are never chosen; the owner types `p` in those as before.
- Retrying a failed merge. A `failed` ticket is never typed into again.
- Restarting the live daemon from a phase session (see Invariants and Landing).

## Shared contract (every phase plans against exactly this)

### Marker lines (`src/jira/markers.ts`, phase 1)

A marker is a whole line of a reply (trimmed, nothing else on the line, case-sensitive):

```
JIRA-SESSION-RESULT: ready-fix
JIRA-SESSION-RESULT: ready-no-fix
JIRA-SESSION-RESULT: blocked
JIRA-MERGE-RESULT: merged
JIRA-MERGE-RESULT: comment-only
JIRA-MERGE-RESULT: failed
```

```ts
export type SessionReport = 'ready-fix' | 'ready-no-fix' | 'blocked';
export type MergeResult = 'merged' | 'comment-only' | 'failed';
/** The one report value among the reply's lines; null when there is none or two different ones. */
export function sessionReportOf(reply: string | null): SessionReport | null;
/** The one merge result among the reply's lines; null when there is none or two different ones. */
export function mergeResultOf(reply: string | null): MergeResult | null;
```

Sessions are told to put the marker on the FIRST line of the final message, because a stored reply is cut to 16 384 characters from its start. The parser accepts the line anywhere in the stored text. A trimmed line that starts with the prefix but names no known value makes the result null (ambiguous), like two different values. `markers.ts` also exports `SESSION_RESULT_PREFIX`, `MERGE_RESULT_PREFIX`, `SESSION_REPORTS`, `MERGE_RESULTS`, `sessionResultLine(report)` and `mergeResultLine(result)`; both prompts build their marker text from these.

### Prompts (`src/jira/prompt.ts`, phase 1)

- `ticketPrompt(key, url, source)`: step 5 keeps "commit on `fix/<KEY>` and push that branch; do not push to main, merge, deploy or touch the ticket on your own", and adds that those happen only when a later message in the session says `p`, typed by the owner or by the notes daemon's auto-merge queue on the owner's standing instruction. Step 6: the report's first line is exactly one `JIRA-SESSION-RESULT:` line (`ready-fix`: a fix is committed and pushed on the branch and verified; `ready-no-fix`: nothing in this repository needs changing and the report says whose it is; `blocked`: anything else), then the report as today, then stop.
- `autoMergePrompt(key)`: its first line is exactly `p`, then a blank line, then says that the notes daemon's auto-merge queue typed it on the owner's standing instruction, nobody is watching, run the whole `p` sequence for this Jira ticket session without asking anything (including the comment-only path for a ticket that needs no fix here), and that the FIRST line of the final message must be exactly one `JIRA-MERGE-RESULT:` line (`merged`: on main, deployed to staging, verified there, ticket commented and moved; `comment-only`: no fix was needed and the ticket was commented; `failed`: anything else, with the step and the reason below the line, leaving everything as it is).

### Database (migration `0050`, phase 1)

`jira_watch_state`: `auto_merge boolean not null default false`, `auto_merge_halted_key text`, `auto_merge_halted_reason text`, `auto_merge_halted_at timestamptz`.

`jira_watch_issues`: `merge_state text` (null, or one of `sent`, `merged`, `comment-only`, `failed`; a check constraint), `merge_sent_at timestamptz`, `merge_done_at timestamptz`, `merge_detail text` (cut to 500 characters).

Checks (phase 1): `jira_watch_state_halt_check` (the three halt columns are all set or all null); `jira_watch_issues_merge_state_check`; `jira_watch_issues_merge_times_check` (null state: no times; `sent`: a sent time and no done time; a final state: both). Migration name `0050_jira_auto_merge`, generated with `DATABASE_URL_UNPOOLED=postgres://generate:unused@127.0.0.1:1/none npm run db:generate -- --name jira_auto_merge` (the worktree has no `.env.local`; `generate` never connects).

`merge_state` is set only by the queue. null: never typed into. `sent`: the prompt was (or is being) delivered; written BEFORE delivery, by an update that succeeds only when the value is still null. The other three are final.

### Repo (`JiraWatchRepo`, phase 1; still the only writer of both tables)

```ts
export type MergeState = 'sent' | MergeResult;
export interface AutoMergeState { enabled: boolean; halted: { key: string; reason: string; at: Date } | null }
export interface LastReply { seq: number; at: Date | null; text: string }
autoMerge(): Promise<AutoMergeState>;                       // creates nothing; {enabled:false, halted:null} when the row is absent
setAutoMerge(enabled: boolean, now: Date): Promise<AutoMergeState>;  // creates the one row (since = now) when absent
haltAutoMerge(key: string, reason: string, at: Date): Promise<void>; // creates the one row (since = at) when absent; reason cut to 500
clearAutoMergeHalt(): Promise<AutoMergeState>;              // no-op on no halt
/** null -> 'sent' with merge_sent_at = at, one conditional UPDATE … RETURNING; only on a row with status = 'spawned'.
 *  False when the ticket has no opened session or its merge_state was not null (claimed, or final). */
claimMerge(key: string, at: Date): Promise<boolean>;
/** 'sent' -> final, with merge_done_at = at and detail cut to 500. A row that is not 'sent' is left as it is. */
finishMerge(key: string, state: MergeResult, detail: string | null, at: Date): Promise<void>;
```

`TicketSessionRow` gains `mergeState: MergeState | null`, `mergeSentAt`, `mergeDoneAt`, `mergeDetail`, and from the session tables `lastReply: LastReply | null` (the reply with the highest `seq`; `at` is `cc_session_replies.at` and may be null) and `lastPromptSeq: number | null` (the highest prompt `seq`). A reply answers the last prompt when `lastReply.seq === lastPromptSeq`. `lastPromptAt` stays the newest prompt time with `seq > 1`.

**Reading a merge's result (one rule, phase 2 implements it in `autoMerge.ts`):** a `sent` ticket's result is `mergeResultOf(lastReply.text)` only when `lastReply.seq === lastPromptSeq` AND `lastPromptAt !== null && lastPromptAt >= mergeSentAt`. `lastReply.at` is never used. The claim is written before the prompt is typed, so the queue's own prompt is stored at or after `merge_sent_at`; the report reply that made the ticket eligible answers a prompt stored before the claim, so it is never read as a result (before the queue's prompt is stored the last prompt is older than the claim, or is the first with `lastPromptAt` null; after, the old reply no longer answers the last prompt). A prompt whose own `at` is null does not count; the merge then ends `failed` on the idle limit, which halts the queue visibly.

### HTTP (`src/http/jiraApi.ts`, phase 1)

`GET /api/jira/sessions` adds, top level:

```json
"auto_merge": { "enabled": false, "halted": null, "current": null, "queued": [] }
```

`halted`: `{ "key", "reason", "at" }` or null. `current`: the key whose `merge_state` is `sent`, or null. `queued`: keys that are eligible right now (rule below), oldest opened first; empty when the switch is off.

Each session adds:

```json
"report": "ready-fix" | "ready-no-fix" | "blocked" | null,
"merge": null | { "state": "sent" | "merged" | "comment-only" | "failed", "sent_at": "…", "done_at": "…" | null, "detail": "…" | null },
"last_prompt_by": "owner" | "auto" | null
```

`report` is `sessionReportOf` of the last reply when that reply answers the last prompt, else null (`reportOf(row)` in `eligibility.ts`). `last_prompt_by` (`lastPromptBy(row)` in `sessionsView.ts`): null when `lastPromptAt` is null; `auto` when `mergeSentAt` is not null, `lastPromptAt >= mergeSentAt`, and `mergeDoneAt` is null or `lastPromptAt <= mergeDoneAt`; `owner` otherwise. `auto_merge` is built by `autoMergeView(state, rows, live)`.

`jiraApiRoutes(deps, options)`: `JiraApiOptions` gains `store?: JiraApiStore` (`Pick<JiraWatchRepo, 'sessions' | 'autoMerge' | 'setAutoMerge' | 'clearAutoMergeHalt'>`), `now?` and `log?`; `resumer?` stays and is the daemon's one shared resumer (phase 2 makes `src/daemon.ts` pass it). The loopback guard accepts a request with no `Origin` (the mod sends none).

`POST /api/jira/auto-merge` `{ "enabled": boolean }` (strict object, `autoMergeBodySchema`) → 200 `{ "auto_merge": {…} }` with all four fields; 400 `invalid_body`; 403 `forbidden` off this machine.

`POST /api/jira/auto-merge/resume` (no body) → 200 `{ "auto_merge": {…} }` with `halted` null; 403 `forbidden`. Clearing with no halt stored is a 200 no-op. The failed ticket stays `failed`.

### Eligibility (one pure function in `src/jira/autoMerge.ts`, phase 2; phase 1's `queued` calls the same rule)

A row is eligible when all hold: `mergeState` is null; it has a `nodeId` and a `sessionId`; its session is free: closed (not in the live registry) or live with `status` exactly `'idle'` (a live session with a null or any other status is busy); `lastReply` answers the last prompt; `sessionReportOf(lastReply.text)` is `ready-fix` or `ready-no-fix`. Source (`watch` or `manual`) is not looked at. Order: `spawnedAt` ascending, then key.

Because phase 1 needs the rule for `queued` and phase 2 owns the supervisor, **phase 1 creates `src/jira/eligibility.ts` with the pure functions `reportOf(row)` and `eligibleForMerge(rows: readonly TicketSessionRow[], live: ReadonlyMap<string, LiveSession>): TicketSessionRow[]`** (it returns the rows themselves) and phase 2 imports it; phase 2 does not redefine it.

### Supervisor (`src/jira/autoMerge.ts`, phase 2)

One tick every 30 s, never two at once, started whenever the Jira settings are configured (`JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR`), with the watch on or off. Names: `startJiraAutoMerge(deps, io)` in `src/jira/start.ts` (beside `startJiraWatch`; returns null without the Jira settings) builds the deps and calls the loop `startAutoMerge(deps, intervalMs?, timers?)` in `src/jira/autoMerge.ts`; one tick is `runAutoMergeTick(deps, memory?)`. `src/background.ts` starts and closes it with the daemon's one `SessionResumer` (`BackgroundOptions.sessionResumer`, passed by `src/daemon.ts`, which hands the same resumer to `createApp`). A tick:

1. **Settle the one in flight** (a row with `merge_state = 'sent'`), whatever the switch says:
   - session busy (live with a status other than `idle`) → wait.
   - not busy, and the merge-result rule under "Repo" reads a result → `finishMerge` with it; `failed` also halts.
   - session not alive and no result for 5 minutes since it was last seen alive (or since the tick first saw it dead) → `failed` "the session closed without a result line", halt.
   - alive, not busy, no result for 20 minutes in a row → `failed` "the session went idle without a result line", halt. (A session waiting on its own background work shows idle between turns; 20 minutes covers that. The idle clock is in memory and starts over after a daemon restart.)
   - more than 3 hours since `merge_sent_at` → `failed` "no result after 3 hours", halt.
   - A tick never sends when a row is `sent`.
2. **Send the next**, only when the switch is on, no halt is stored and nothing is `sent`: take the first of `eligibleForMerge`; `claimMerge` (stop if false); deliver:
   - alive with a tmux pane → type `autoMergePrompt(key)` into that pane with `messagePane` (paste, then a separate Enter). The owner's tmux client is NOT moved (`resumeNode`'s focus step is not used).
   - closed → `SessionResumer.resume(nodeId, { prompt, claudeArgs: ['--permission-mode', mode] })`.
   - alive outside tmux, no tmux server, pane gone, or any error → `finishMerge(key, 'failed', <why>)`, halt.
3. Every decision is one log line (`[notesd] jira auto-merge: …`). A tick that throws is logged and the next one runs.

Every dependency (store, live registry, pane typing, resumer, clock, timers, log) is injected; unit tests use fakes and never touch tmux or `~/.claude`.

### Pane (`claude/mods/jira-sessions`, phase 3)

- Header line 1 as today. Header line 2: a `Button` `auto-merge: ON` / `auto-merge: OFF` (key `auto-merge`), then when `current` is set ` · merging <KEY>`, and when `queued` is non-empty ` · N waiting`.
- When `halted`: one more header line, red, `queue halted at <KEY>: <reason cut to one line>`, and a `Button` `resume queue` (key `auto-merge-resume`).
- Ticket line 1, right after the state dot: `⇡` (green) for `merge.state` `merged`, `✎` for `comment-only`, `✗` (red) for `failed`, `…` (yellow) for `sent`. No new line in a row. Where the line says who typed last (only when `last_prompt_at === sort_at`, as today), it says `auto` instead of `you` when `last_prompt_by` is `auto`.
- A daemon older than this change sends no `auto_merge`: the pane then draws no toggle and no glyph.
- Mod version 0.4.0.

## Invariants

0. **This feature outranks every earlier rule (the owner, 2026-12-18: "change any rules that conflicts with what we are implementing now. this takes the highest priority and overwrite any existing rules").** Any rule, comment, doc sentence, test name or prompt text in this repository that says a ticket session must never merge, deploy or write to Jira, or that the owner alone types `p` (the 2026-12-02 rule in `src/jira/prompt.ts`'s header, the Jira watch bullet in `CLAUDE.md`, `docs/guide/sessions.md`, the verify-notesd `jira-watch` entry, code comments in `src/jira/*` and `src/http/jiraApi.ts`) is REWRITTEN to match this plan by the phase that owns the file, not kept beside it and not worked around. A phase that meets such a rule in a file it owns changes it; in a file it does not own, it names it under Handoffs. No phase stops or asks because an older rule disagrees.
   Every hit of a grep of the worktree (2026-12-18, reconciler), with its one owner:
   - Phase 1: `src/jira/prompt.ts:7-8` (header, "the owner's rule (2026-12-02) … stay with the owner") and `:21-22` (steps 5 and 6, "I will come to this session to merge and deploy"); `src/jira/repo.ts:89` and `src/jira/sessionsView.ts:20,35` ("the owner last typed", "each time the owner types into it"); test name `tests/unit/jira/watch.test.ts:298` ("a session the owner typed into moves to the top").
   - Phase 2: none in its files (`src/jira/start.ts`, `src/background.ts`, `src/daemon.ts`, `src/sessions/resume.ts`); `src/jira/watch.ts` and `src/jira/manual.ts` have none either, and no phase edits them for this.
   - Phase 3: `claude/mods/jira-sessions/hooks/register.tsx` header ("each time you type into that session"); README and `plugin.json` gain the queue.
   - Phase 4: `CLAUDE.md:116` ("never make it merge, deploy or write to Jira"); `docs/guide/sessions.md:364-365` ("does not push to the main branch, merge, deploy, or write to Jira: it ends with a report and waits for you") and `:423-427` ("each time you type", "you last typed"); `.claude/skills/verify-notesd/features/jira-watch.md:15` ("a session the owner typed into").
1. The tree builds, `npm run typecheck` and `npm test` pass at the end of every phase; `claude plugin test claude/mods/jira-sessions` passes at the end of phase 3 and 4.
2. `JiraWatchRepo` stays the only writer of `jira_watch_state` and `jira_watch_issues`; the session tables are only read.
3. The auto-merge prompt is delivered to a ticket at most once, ever. The claim is written before delivery.
4. Never two merges in flight.
5. Nothing is typed into a session that is busy, unmarked, `blocked`, or whose last reply does not answer its last prompt.
6. With the switch off (the default, and every throwaway or test database) the supervisor sends nothing.
7. The daemon itself still never writes to Jira, git or CI.
8. No phase session restarts the live daemon, flips the live switch, or types into a real ticket session. Proof uses unit tests and the throwaway daemon of `.claude/skills/verify-notesd` only, started from the WORKTREE (the main checkout's `.env.local` sets the owner's Jira settings) with explicit variables: `JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD"` when the queue must run (plus `JIRA_WATCH_PERMISSION_MODE=plan` for phase 2's driver), and always `NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off`, so no `claude` can run and no session summary is billed.
11. Worktree setup: `npm ci` first (no `node_modules`); `drizzle-kit generate` needs the dummy `DATABASE_URL_UNPOOLED` above (no `.env.local`); the mod's `.claude-plugin/types/` is gitignored, so read it from `/home/miftah/mcp-notes/claude/mods/jira-sessions/.claude-plugin/types/` (copy it into the worktree's mod if `claude plugin test` needs it; never commit it).
9. No test touches the real tmux server, the real `~/.claude`, or the network.
10. Migrations are generated with `npm run db:generate` after editing `src/db/schema.ts`, never written by hand.

## Phases

| # | Title | Satisfies | Package | Files | Depends on | Difficulty | Plan | TaskID | Card |
|---|-------|-----------|---------|-------|-----------|------------|------|--------|------|
| 1 | State, markers, prompts and API | R1, R4, R5 | `src/jira`, `src/http`, `src/db` | 18 | — | NORMAL | `.workflows/plan/jira-auto-merge/phase-1.md` | P1-NOTES-JM01 | — |
| 2 | The auto-merge supervisor | R3, R4 | `src/jira`, `src/sessions`, daemon wiring | 6 | 1 | HARD | `.workflows/plan/jira-auto-merge/phase-2.md` | P1-NOTES-JM02 ✓ | — |
| 3 | The pane: toggle, glyph, halt line | R2 | `claude/mods/jira-sessions` | 4 | — | NORMAL | `.workflows/plan/jira-auto-merge/phase-3.md` | P1-NOTES-JM03 ✓ | — |
| 4 | Rules, guide and verification entry | R5 | docs, `.claude/skills/verify-notesd` | 5 | 1, 2, 3 | EASY | `.workflows/plan/jira-auto-merge/phase-4.md` | P1-NOTES-JM04 ✓ | — |

The dependency edges are the ones the analysis set (2 on 1; 3 on nothing, beside 1; 4 on 1, 2, 3). No file collision forced another edge: phases 1 and 2 share no file, and phase 3 touches nothing outside the mod.

### Phase 1 — State, markers, prompts and API
**Satisfies:** R1, R4 (R4.1), R5 (R5.1)
**Owns:** `src/db/schema.ts` and the generated `drizzle/0050_jira_auto_merge.sql`, `drizzle/meta/0050_snapshot.json`, `drizzle/meta/_journal.json`; `src/jira/repo.ts`; new `src/jira/markers.ts`; new `src/jira/eligibility.ts`; `src/jira/prompt.ts`; `src/jira/sessionsView.ts`; `src/http/jiraApi.ts`; `scripts/docs/httpRoutes.ts` and the regenerated `docs/guide/reference/http-api.md`; `tests/unit/jira/{api,watch,manual}.test.ts`, new `markers.test.ts`, `eligibility.test.ts`; new `tests/integration/jiraWatch.repo.int.test.ts`.
**Does not touch:** `src/jira/autoMerge.ts`, `src/jira/start.ts`, `src/background.ts`, `src/daemon.ts`, `src/sessions/resume.ts`, `tests/unit/jira/autoMerge.test.ts` (phase 2); anything under `claude/mods/` (phase 3); `CLAUDE.md`, `docs/guide/sessions.md`, `.claude/skills/verify-notesd/**` (phase 4).
**Exit criteria:** `npm run typecheck`, `npm test`, `npm run docs:check` and `npm run test:int -- tests/integration/jiraWatch.repo.int.test.ts` pass; on a throwaway daemon (from the worktree, with the invariant 8 variables) J1 to J4 end as stated: the switch is stored and survives a restart, both POSTs answer 403 off this machine and change nothing, and `GET /api/jira/sessions` carries `auto_merge`, `report`, `merge` and `last_prompt_by`. `auto_merge.current` and `queued` are computed but nothing sends yet. The route descriptions link `sessions.md#auto-merge`, which phase 4 creates; the docs check reads only the file part of a link, so it passes before then.

### Phase 2 — The auto-merge supervisor
**Satisfies:** R3, R4 (R4.2 to R4.6)
**Owns:** new `src/jira/autoMerge.ts` (`runAutoMergeTick`, the loop `startAutoMerge`); `src/jira/start.ts` (`startJiraAutoMerge` beside `startJiraWatch`; imports); `src/background.ts` (start and close it; `BackgroundOptions.sessionResumer`); `src/daemon.ts` (one `SessionResumer` for `createApp` and `startBackground`); `src/sessions/resume.ts` (only `messagePane`'s parameter type, `ResumeDeps` → `TmuxDeps`); new `tests/unit/jira/autoMerge.test.ts`.
**Does not touch:** the schema, the repo's method set, the markers, the eligibility rule, the prompts, `src/http/jiraApi.ts` and its tests (phase 1); the mod; the docs and `.claude/skills/verify-notesd/**` (phase 4). Its proof driver `am-proof.sh` lives in the scratchpad and is never committed.
**Exit criteria:** every rule of "Supervisor" above is a passing unit test with fakes, including restart with a row `sent`, the claim losing a race, each failure reason, a closed session, a session started by hand, a result reply with a null time, the old report never read as a result, and a live session with no status treated as busy; on throwaway daemons J1 to J8 print PASS; the daemon starts, restarts and stops cleanly with the supervisor; with the switch off nothing is sent.

### Phase 3 — The pane: toggle, glyph, halt line
**Satisfies:** R2
**Owns:** `claude/mods/jira-sessions/hooks/register.tsx`, `tests/register.test.tsx`, `README.md`, `.claude-plugin/plugin.json`.
**Does not touch:** anything outside `claude/mods/jira-sessions/`; the gitignored `.claude-plugin/types/` is read from the main checkout and never committed.
**Exit criteria:** `claude plugin validate` and `claude plugin test` pass (18 pass, 0 fail); the tests cover the toggle press both ways, the daemon refusing, each glyph, the halt line and its button, `auto` in place of `you` (only when `last_prompt_at === sort_at`), and a daemon that sends no `auto_merge`. The README's `#auto-merge` link is not checked by `docs:check` (it reads only the root README, CLAUDE.md and `docs/guide/**`).

### Phase 4 — Rules, guide and verification entry
**Satisfies:** R5 (R5.2)
**Owns:** `CLAUDE.md` (the Jira watch bullet); `docs/guide/sessions.md` (the Jira sections, a new `### Auto-merge` section with anchor `#auto-merge`, the "Where the code is" rows, a "Proving a change" paragraph); `.claude/skills/verify-notesd/features/jira-watch.md` and `features/README.md`; new `.claude/skills/verify-notesd/scripts/jira/auto-merge.sh` (the one kept, rerunnable auto-merge journey).
**Does not touch:** source code, tests, the mod's files, the two generated reference files, `.claude/skills/verify-notesd/scripts/stream/fake-tmux.sh` and `SKILL.md` (no change needed: the supervisor does no `list-panes` check).
**Exit criteria:** the texts describe what phases 1 to 3 built (read from the landed code, not from this index), including that `auto` shows only for a prompt typed while the queue's merge was out and the row moved because of it, and that resuming a closed session shows its new window on the most recent tmux client; `npm test`, `npm run docs:check` and `claude plugin test claude/mods/jira-sessions` pass; `scripts/jira/auto-merge.sh` passes (14 stages) against a throwaway daemon started from the worktree with the invariant 8 variables.

## Reconciliation Log

| Conflict | Phases | Resolution |
|---|---|---|
| Invariant 0 arrived after planning: stale "never merge/deploy/write to Jira" and "owner types" sentences in owned files | 1, 2, 3, 4 | Grepped the worktree; every hit assigned to exactly one owner (list under invariant 0). Phase 1's test name `watch.test.ts:298` renamed; phase 3's `register.tsx` header rewritten; phase 2 and 4 confirmed/extended. |
| Contract drift: phase 1 tightened the shared contract (idle-only eligibility, `claimMerge` needs `status = 'spawned'`, `finishMerge` only on `sent`, `haltAutoMerge` creates the row, unknown marker = null, three checks, `JiraApiOptions.store/now/log`, `reportOf`, `lastPromptBy`, `autoMergeView`, new integration test) | 1, 2, 3, 4 | Accepted; the index's Shared contract now states each. Phase 2's Requires and Handoffs answered from phase 1's plan (rows returned, `ReadonlyMap`, `AutoMergeState` exported, `lastReply.at` is `cc_session_replies.at`, first prompt line exactly `p`). |
| Contract drift: phase 2's settle step treated only `status === 'busy'` as busy, phase 1's eligibility treats anything but `idle` as busy | 1, 2 | Phase 2's `verdict` uses `status !== 'idle'`; new unit test for a live session with a null status. |
| Unmet assumption: phase 2 read a merge result by `lastReply.at > merge_sent_at`, but `cc_session_replies.at` is nullable, so a real result could never be read | 1, 2, 4 | One rule in the contract, phase 1's plan and phase 2's code (`resultReply`): the reply answers the last prompt and `lastPromptAt >= mergeSentAt`; `lastReply.at` unused. Phase 2's unit fixtures set the queue's prompt (`answered`), two new tests; `am-proof.sh reply` now stores the prompt and the reply. Phase 4's `merge_reply` already does. |
| Ownership drift: phase 2 edits `src/daemon.ts` and `src/sessions/resume.ts` outside its listed files | 2 | Accepted; both added to phase 2's Owns. No collision: phase 1 does not touch them, and phase 1's `jiraApiRoutes` already takes `options.resumer`, which `createApp` passes, so the shared resumer reaches it unchanged. Phases 1 and 2 share no line of `jiraApi.ts` or `api.test.ts` (phase 2 touches neither). |
| Naming drift: index said `startAutoMerge` in `start.ts` | 2, 4 | Index and phase 4's Requires use phase 2's names: `startJiraAutoMerge` in `start.ts`, the loop `startAutoMerge` in `autoMerge.ts`. |
| Duplicate work / file collision: phase 2's `am-proof.sh` and phase 4's `auto-merge.sh`; phase 4 also changed `fake-tmux.sh` (a `panes` file) and `SKILL.md` | 2, 4 | Phase 4's script is the one kept script; phase 2's driver stays in the scratchpad (never committed) and covers only what the kept script does not. The `fake-tmux.sh`/`SKILL.md` change is dropped: the supervisor does no `list-panes` check and the fake answers every typing call with success, so neither phase needs it. Phase 4 is 5 files (its draft said 7, the index 4). |
| Contract drift: phase 4's guide said `auto` whenever the queue typed last; phase 3 draws `auto` only when `last_prompt_by` is `auto` and `last_prompt_at === sort_at` | 3, 4 | Phase 4's pane section rewritten to phase 3's rule and phase 1's time window; its journey's AM-1 `auto` check verified against phase 1's rule (prompt at `merge_sent_at` + 1 s, result recorded later). |
| Guide anchor `#auto-merge` created by phase 4 but linked from phase 1 (`httpRoutes.ts`) and phase 3 (mod README) earlier | 1, 3, 4 | No move: `linkProblems` checks only the file part of a link (`scripts/docs/reference.ts:293-294`) and reads only the root README, CLAUDE.md and `docs/guide/**` (`:276-278`), so neither exit check fails before phase 4. |
| Environment gaps: proofs could start from the main checkout (owner's `.env.local`), or with a real `claude` and summaries on | 1, 2, 3, 4 | Invariant 8 and 11 spell out the variables and setup; phase 1's harness, phase 2's driver and phase 4's script and entry all export `NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off` (phase 4's script refuses otherwise), run from the worktree; `npm ci` and the mod's types noted in phases 2, 3, 4. |
| Guide gap: resuming a closed session shows its new window on the owner's most recent tmux client | 2, 4 | Accepted as is; phase 4's "How it is typed" says so (only the live path never moves the screen). |
| Wrong claim in phase 4: "R4.5 needs a transcript and a real `claude`, not driven anywhere" | 2, 4 | Corrected: phase 2's J7 drives the closed-session resume on a throwaway daemon with the fake tmux; phase 4's entry points at the unit tests for it. |
| Gap check against the analysis's Impact Points 1 to 10 and Reference List | all | Every point owned (1–7 phase 1, 8 phase 2 plus `daemon.ts`/`resume.ts`, 9 phase 3, 10 phase 4). No deleted-then-used symbol (nothing is deleted), no backward dependency, every phase builds on its own. |

## Decisions

| Fork | Chosen | Rung |
|---|---|---|
| Marker "ends its report" (user's words) vs a stored reply cut from its start at 16 384 characters | The marker is the FIRST line of the final message; the parser accepts it anywhere | 5: the user's stated purpose (a machine-readable marker that is reliably read) over the literal position |
| Bare `p` vs `p` followed by an explanation and the result-line instruction | `p`, blank line, explanation | 5: "`p` outcome must also be machine-readable", which a bare `p` in the other repository cannot produce |
| Use `resumeNode` for a live session (moves the owner's tmux client) vs type only | Type only, with `messagePane` | 5: an unattended queue; nothing in the request asks for the screen to move |
| Sessions opened before this change (no marker) | Never chosen | 5: "only marked sessions get `p`" |
| A separate `queued` state in the database vs deriving the queue each tick | Derived; the database holds only `sent` and the three final states | 6: one fact, one place; nothing to repair after a restart |
| What "the owner clears it" does to the failed ticket | Clears the halt only; the ticket stays `failed` and is never typed into again | 5: "never types `p` twice into the same session" |
| Switching off while one merge is in flight | The one in flight is still followed to its result; nothing new is sent | 1: invariant 3 and 4 |
| Supervisor tied to `NOTESD_JIRA_WATCH` | Runs whenever the Jira settings are configured, watch on or off | 5: "sessions started by hand with /fix-jira-ticket are included", and those work with the watch off |
| Phase 1's tightenings of the contract (idle-only, `spawned`-only claim, `sent`-only finish, halt creates the row, unknown marker = null, extra checks, injectable store/clock/log, helper functions) vs the draft contract | Phase 1's, written into the Shared contract; phases 2 to 4 agree | 3: the plans' code blocks (phase 1's), confirmed by the caller |
| Busy in the settle step: `status === 'busy'` (phase 2) vs anything but `idle` (phase 1) | Anything but `idle` is busy, in both places | 1: invariant 5 ("nothing is typed into a session that is busy") read strictly, and one rule for one fact |
| How to tell the merge's result from the session's old report when `cc_session_replies.at` may be null | Reply answers the last prompt AND `lastPromptAt >= merge_sent_at`; the reply's time is never used; a prompt with no time falls to the idle limit (failed, halted) | 1: invariant 3 (claim written before delivery, so the queue's prompt is stored at or after it) makes this the simplest rule that can never read the old report |
| Names of the start function and the loop | `startJiraAutoMerge` (`start.ts`), `startAutoMerge` (`autoMerge.ts`) | 3: phase 2's code block, matching `startJiraWatch`/`startWatcher` |
| `src/daemon.ts` and `src/sessions/resume.ts` edited by phase 2 | Accepted, owned by phase 2 | 3: phase 2's code (one shared resumer keeps `RecentSpawns` from opening a session twice) |
| Proof scripts: phase 2's `am-proof.sh` vs phase 4's `auto-merge.sh`, and the `fake-tmux.sh` `panes` file | Phase 4's script is the one kept; phase 2's stays a scratchpad driver; no `fake-tmux.sh`/`SKILL.md` change | 3: phase 2's code block does no `list-panes` check, so no journey needs the panes file |
| Where `#auto-merge` is created, given phases 1 and 3 link it first | Phase 4, unchanged | 6: `scripts/docs/reference.ts` checks link files, not anchors, and does not read the mod README |
| `auto` label in the pane | `auto` only when `last_prompt_by` is `auto` and `last_prompt_at === sort_at`; phase 1's time window decides `auto`; the guide says the same, including that an owner prompt during an open merge reads `auto` | 3: phase 1's `lastPromptBy` and phase 3's `typedBy` code blocks |
| A closed session's resume moves the owner's screen (new window on the most recent client) | Accepted; the guide says only the live path never moves the screen | 5: the owner's acceptance relayed by the caller; nothing in the request forbids it |
| How proofs run | From the worktree, never the main checkout; `NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off` always, plus `JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD"` where the queue must run | 1: invariant 8 (never the live daemon, switch or a real session) plus no billed model |

## Open Questions

None.

## Rollback

Per phase: revert its commit. Phases 2 to 4 revert cleanly on their own. Reverting phase 1 leaves the `0050` columns in the database; they are nullable or defaulted and nothing else reads them, so no down-migration is needed. As a whole: switch auto-merge off in the pane (or `update jira_watch_state set auto_merge = false`), then revert the set.

## Landing

The set lands on `main` of this repository. It takes effect only after the live daemon is rebuilt and restarted from the main checkout with `scripts/install.sh` (exit 75 → `scripts/install.sh --force`, per CLAUDE.md), which also applies migration `0050`. The pane is loaded from the main checkout by `CLAUDE_CODE_PLUGIN_DIRS`, so a Claude Code session started after the landing shows the toggle. Auto-merge is off after landing; the owner switches it on in the pane.

## Next

Run the whole set as a swarm, a session per phase, concurrent wherever `Depends on` allows:

    /analyze-orchestrator -f .workflows/plan/JIRA_AUTO_MERGE_PLAN.md

Or one phase at a time, starting at phase 1:

    /implement -f .workflows/plan/JIRA_AUTO_MERGE_PLAN.md --phase 1
