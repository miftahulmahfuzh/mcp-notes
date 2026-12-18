# Code Analysis: Jira watch auto-merge

**Type:** Feature Implementation
**Date:** 2026-12-18 13:04
**Session ID:** 20261218-130401-K7QM
**Plan:** `.workflows/plan/JIRA_AUTO_MERGE_PLAN.md` (4 phases)
**Worktree:** `/home/miftah/.worktrees/mcp-notes/jira-auto-merge`, branch `feature/jira-auto-merge` (base `origin/main` @ `dcb2a98`)

---

## User Input

### Original User Request

Add a persistent `auto_merge` switch (default off) to the Jira bug-watch pipeline in /home/miftah/mcp-notes (src/jira/*, src/http/jiraApi.ts, claude/mods/jira-sessions), then ship it. Requirements: (1) state persisted in the daemon's Postgres (new column on one-row `jira_watch_state`), survives reboot; loopback-only endpoint to flip it; returned by GET /api/jira/sessions. (2) /jira-sessions pane: a Button in the header that shows and toggles auto-merge ON/OFF (no dedicated toggle element exists; Button press runs code with no model turn); sessions merged via auto-merge get a glyph on the ticket's FIRST line, no new row; show "queue halted at <KEY>" when halted. (3) Supervisor is a deterministic sequential queue inside the notes daemon, NOT an LLM agent: when a ticket session has finished its report and is idle, and auto-merge is on, queue it; type `p` into one session's tmux pane at a time (note: text+Enter in a single send-keys burst does not submit; send separately), wait for completion, record the outcome per ticket, then next. `p` keeps its existing meaning in agentic_golang (merge to main -> deploy_staging -> verify on staging -> Jira comment/move to fixed -> TRD/docs update -> worktree+branch cleanup; comment-only path for not-our-bug tickets). Turning the toggle on also drains sessions already waiting. (4) Robustness: idle != done, so the ticket prompt (src/jira/prompt.ts) must end its report with a fixed machine-readable marker line (ready with fix / ready no fix / blocked) and only marked sessions get `p`; `p` outcome must also be machine-readable (merged / comment-only / failed); a failed `p` HALTS the queue until the owner clears it; queue state survives a daemon restart and never types `p` twice into the same session; closed sessions that are ready must be resumed (with the ticket permission mode) before `p`; sessions started by hand with /fix-jira-ticket are included. (5) Rewrite the now-reversed rule ("never make it merge, deploy or write to Jira") in prompt.ts and mcp-notes CLAUDE.md line ~116 as "unless auto-merge is on"; update docs/guide/sessions.md, http-api.md, the mod README, the verify-notesd jira-watch feature entry, and tests (tests/unit/jira/*, mod tests). Owner decisions already made: no human code review is wanted (QA retests after the ticket moves to fixed); reversing the 2026-12-02 rule is accepted; laptop-must-stay-up is accepted. Defaults: halt on failure, manual sessions included, backlog drained on toggle-on.

### User-Provided Context

The owner's motive (their words, 2026-12-18): "100% of the time, i always typed 'p' in every jira session"; on 16 Dec 2026 nine implemented ticket sessions were waiting and "this merging process MUST BE DONE sequentially ... i need to wait one by one, watching one session done, then manually typed 'p' in the next session. i hate this." They want to arrive with every fix merged, deployed to staging, verified there, the tickets commented, and the docs updated. They asked for the state to be visible and switchable in the `/jira-sessions` side pane ("toggle"), for sessions merged this way to be shown differently "maybe a simple icon, and DON'T add a new row, maybe put it in the first row of the ticket", and for the state to "stay in its last changed state" after a laptop restart.

The ticket sessions run in another repository (`JIRA_WATCH_REPO_DIR`, the owner's `agentic_golang`). There `p` is defined by that repository's CLAUDE.md and the owner's memory: push/merge to main, trigger `deploy_staging`, check staging `/health`, verify on staging, comment on the ticket and move it to `fixed`, update the TRD when needed, remove the worktree and `fix/<KEY>` branch; for a ticket that needs no fix there, comment only and clean up. This repository's own `p` (CLAUDE.md, last line) means something else and is not involved.

### User-Provided Files

None marked with `@`. Named: `src/jira/*`, `src/http/jiraApi.ts`, `claude/mods/jira-sessions`, `CLAUDE.md`, `docs/guide/sessions.md`, `docs/guide/reference/http-api.md`, the mod README, `.claude/skills/verify-notesd/features/jira-watch.md`, `tests/unit/jira/*`, the mod tests.

### Requirement IDs

| ID | What the user asked for (verbatim) |
|---|---|
| R1 | (1) state persisted in the daemon's Postgres (new column on one-row `jira_watch_state`), survives reboot; loopback-only endpoint to flip it; returned by GET /api/jira/sessions. |
| R2 | (2) /jira-sessions pane: a Button in the header that shows and toggles auto-merge ON/OFF (no dedicated toggle element exists; Button press runs code with no model turn); sessions merged via auto-merge get a glyph on the ticket's FIRST line, no new row; show "queue halted at <KEY>" when halted. |
| R3 | (3) Supervisor is a deterministic sequential queue inside the notes daemon, NOT an LLM agent: when a ticket session has finished its report and is idle, and auto-merge is on, queue it; type `p` into one session's tmux pane at a time (note: text+Enter in a single send-keys burst does not submit; send separately), wait for completion, record the outcome per ticket, then next. `p` keeps its existing meaning in agentic_golang (merge to main -> deploy_staging -> verify on staging -> Jira comment/move to fixed -> TRD/docs update -> worktree+branch cleanup; comment-only path for not-our-bug tickets). Turning the toggle on also drains sessions already waiting. |
| R4 | (4) Robustness: idle != done, so the ticket prompt (src/jira/prompt.ts) must end its report with a fixed machine-readable marker line (ready with fix / ready no fix / blocked) and only marked sessions get `p`; `p` outcome must also be machine-readable (merged / comment-only / failed); a failed `p` HALTS the queue until the owner clears it; queue state survives a daemon restart and never types `p` twice into the same session; closed sessions that are ready must be resumed (with the ticket permission mode) before `p`; sessions started by hand with /fix-jira-ticket are included. |
| R5 | (5) Rewrite the now-reversed rule ("never make it merge, deploy or write to Jira") in prompt.ts and mcp-notes CLAUDE.md line ~116 as "unless auto-merge is on"; update docs/guide/sessions.md, http-api.md, the mod README, the verify-notesd jira-watch feature entry, and tests (tests/unit/jira/*, mod tests). |

#### Acceptance Criteria

| ID | Pattern | Criterion |
|---|---|---|
| R1.1 | event | WHEN `POST /api/jira/auto-merge` with `{"enabled": true}` or `{"enabled": false}` arrives from this machine THE SYSTEM SHALL store that value in `jira_watch_state` and answer 200 with the new `auto_merge` object |
| R1.2 | ubiquitous | THE SYSTEM SHALL return `auto_merge.enabled` in `GET /api/jira/sessions` as the value stored in the database, `false` on a database that was never switched, and unchanged by a daemon restart |
| R1.3 | unwanted | IF `POST /api/jira/auto-merge` or `POST /api/jira/auto-merge/resume` arrives with a non-loopback address or a non-loopback `Origin` THEN THE SYSTEM SHALL answer 403 and change nothing |
| R2.1 | event | WHEN the pane's auto-merge Button is pressed THE SYSTEM SHALL post the opposite of the shown value to `POST /api/jira/auto-merge` and redraw the header with the daemon's answer, without a model turn |
| R2.2 | state | WHILE a listed session's `merge.state` is `merged` or `comment-only` THE SYSTEM SHALL draw a glyph on that ticket's first line and add no line to its row |
| R2.3 | state | WHILE `auto_merge.halted` is not null THE SYSTEM SHALL draw "queue halted at <KEY>" in the pane header with a Button that posts `POST /api/jira/auto-merge/resume` |
| R3.1 | complex | WHILE auto-merge is on and not halted and no merge is in flight WHEN a ticket session is not busy and the reply to its last prompt carries `JIRA-SESSION-RESULT: ready-fix` or `JIRA-SESSION-RESULT: ready-no-fix` and its `merge_state` is null THE SYSTEM SHALL deliver the auto-merge prompt to exactly that one session, oldest opened first |
| R3.2 | state | WHILE one ticket's `merge_state` is `sent` THE SYSTEM SHALL deliver the auto-merge prompt to no other session |
| R3.3 | event | WHEN the session of a `sent` ticket is not busy and its newest reply written after the prompt was sent carries a `JIRA-MERGE-RESULT:` line THE SYSTEM SHALL record `merged`, `comment-only` or `failed` on that ticket with the time |
| R3.4 | event | WHEN auto-merge is switched on while ready sessions already wait THE SYSTEM SHALL work through them one at a time without any further request |
| R4.1 | ubiquitous | THE SYSTEM SHALL tell every ticket session, in its first prompt, to begin its final report with exactly one `JIRA-SESSION-RESULT:` line (`ready-fix`, `ready-no-fix` or `blocked`) |
| R4.2 | unwanted | IF a session's last reply has no `JIRA-SESSION-RESULT:` line, has two different ones, or says `blocked` THEN THE SYSTEM SHALL never deliver the auto-merge prompt to it |
| R4.3 | unwanted | IF a merge ends `failed`, cannot be delivered, its session closes without a result line, or it exceeds the time limits THEN THE SYSTEM SHALL record `failed` with the reason on the ticket, store the halt (key, reason, time) and deliver no further prompt until `POST /api/jira/auto-merge/resume` clears it |
| R4.4 | unwanted | IF the daemon restarts while a ticket is `sent` THEN THE SYSTEM SHALL keep waiting for that ticket's result and never deliver the prompt to it a second time |
| R4.5 | event | WHEN the next ready session is closed THE SYSTEM SHALL resume it in a new tmux window with `JIRA_WATCH_PERMISSION_MODE` and the auto-merge prompt as its next turn |
| R4.6 | ubiquitous | THE SYSTEM SHALL treat a session started with `/fix-jira-ticket` the same as one the watch opened when choosing what to merge |
| R5.1 | ubiquitous | THE SYSTEM SHALL word the first prompt's steps 5 and 6 so that merging, deploying and writing to Jira are done only after a later `p` in that session, typed by the owner or by the auto-merge queue |
| R5.2 | ubiquitous | THE SYSTEM SHALL pass `npm test` (which includes the docs reference check) and `claude plugin test claude/mods/jira-sessions` with the new routes described in `scripts/docs/httpRoutes.ts` and the guide, the mod README, CLAUDE.md and the verify-notesd `jira-watch` entry describing auto-merge |

---

## Detailed Requirements Understanding

**Problem/Requirement Statement**: Today a ticket session stops at a pushed `fix/<KEY>` branch and a report, and nothing further happens until the owner types `p` into that session's pane. With several sessions waiting, the owner has to do this one at a time, waiting for each `p` to finish. The request is a stored on/off switch that makes the daemon do the typing: one ready session at a time, waiting for each to end, recording how it ended, and stopping the line when one fails. The pane shows and flips the switch and shows what happened.

**Success Criteria**: With the switch on, every session whose report says it is ready receives the prompt once, in order, never two at a time; each ticket row ends in `merged`, `comment-only` or `failed`; a failure stops the line visibly until cleared; nothing is typed into a session that is busy, unmarked, blocked or already handled; the switch and all queue state survive a restart of the daemon or the machine.

**Key Considerations**:

- The registry's `status` is only `busy` or `idle` (measured on this machine today: 11 busy, 19 idle, no third value). A session that crashed, stopped half-way or asked a question is also `idle`. Readiness therefore needs the report marker, not the status.
- The daemon already stores each prompt's reply (`cc_session_replies`: the assistant text after the turn's last tool call, redacted, cut to `MAX_REPLY_STORE_CHARS` = 16 384 from the START of the text). A marker on the last line of a long report can be cut off; a marker on the first line cannot.
- `resumeNode` moves the owner's tmux client to the pane before typing (`focusPane`). An unattended queue must not move the owner's screen; `messagePane` alone types (bracketed paste, then a separate `Enter`).
- A closed session is resumed with `claude --resume <sid> [--permission-mode …] <prompt>`; the positional prompt becomes its next turn (measured 2026-11-02, header of `src/sessions/resume.ts`).
- `jira_watch_state`'s one row is created lazily by `JiraWatchRepo.since()`. A switch flipped before the watch ever ran has to create it.
- The supervisor must be able to run with the watch off (sessions started by hand exist with `NOTESD_JIRA_WATCH` off, as long as `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR` are set), and must do nothing in the throwaway verification daemon (database default `false`).
- Sessions opened before this change were given the old prompt and have no marker: they are never chosen.
- The prompt the queue types counts as a stored prompt of the session (`cc_session_prompts`), so `last_prompt_at` moves and the pane would label the row "you"; the view has to tell the two apart.

**Assumptions**: the session in the other repository obeys a message that starts with `p` and explains that the queue typed it; the reply to that turn is ingested within a few minutes of the turn ending (the ingester tails the transcript files); one merge takes well under three hours.

---

## Analysis Scope

### Explicitly Mentioned Files
- `src/jira/prompt.ts`, `src/jira/watch.ts`, `src/jira/start.ts`, `src/jira/repo.ts`, `src/jira/manual.ts`, `src/jira/notes.ts`, `src/jira/sessionsView.ts`, `src/jira/client.ts`
- `src/http/jiraApi.ts`
- `claude/mods/jira-sessions/hooks/register.tsx`, `tests/register.test.tsx`, `README.md`, `.claude-plugin/plugin.json`
- `CLAUDE.md`, `docs/guide/sessions.md`, `docs/guide/reference/http-api.md`, `.claude/skills/verify-notesd/features/jira-watch.md`
- `tests/unit/jira/{api,manual,watch}.test.ts`

### Discovered Related Files
- `src/db/schema.ts:2105-2147` (`jiraWatchState`, `jiraWatchIssues`), `drizzle/0046..0048_jira_watch*.sql`, newest migration `0049_stream_play_log_soak.sql`
- `src/background.ts` (starts `startJiraWatch`, closes it)
- `src/sessions/resume.ts` (`messagePane:434`, `resumeNode:609`, `createSessionResumer:698`, `openClaudeWindow:536`, `pickTmuxSession:354`, `paneAlive:396`, `defaultResumeDeps:757`)
- `src/sessions/registry.ts` (`readLiveRegistry`, `LiveSession.status`, `.tmux`)
- `src/http/sessionResume.ts` (`defaultSessionResumer`), `src/http/sameOrigin.ts` (`isLoopbackUrl`)
- `src/db/schema.ts:707` `ccSessionPrompts`, `:763` `ccSessionReplies` (`session_id`, `seq`, `at`, `text`, `truncated`)
- `src/sessions/types.ts:155` `MAX_REPLY_STORE_CHARS`
- `scripts/docs/httpRoutes.ts:158-163` (the three Jira routes' descriptions), `tests/unit/docs/reference.test.ts`
- `src/config.ts:514-560, 894-930` (`JiraWatchConfig`)
- `.claude/skills/verify-notesd/scripts/verify.sh:258` (pins `NOTESD_JIRA_WATCH=off`)

---

## Current Dataflow

### Entry Point: the watch pass

**Location:** `src/jira/watch.ts:runPass`, started by `src/jira/start.ts:startJiraWatch` from `src/background.ts`
**Trigger:** timer, every `JIRA_WATCH_POLL_MS` (120 s), only with `NOTESD_JIRA_WATCH=on`
**Processing:** Jira search, filter by `since` / match / known rows, then per ticket inside `ticketGate`: `hasSession` check, `openTicketWindow` (new tmux window, `claude --model … --permission-mode … --name KEY --session-id <uuid> <prompt>`), `recordSpawned`.
**Prompt:** `src/jira/prompt.ts:ticketPrompt` — six steps; step 5 forbids pushing to main, merging, deploying and touching the ticket; step 6 ends "Then stop. I will come to this session to merge and deploy."

### Entry Point: start by hand

**Location:** `POST /api/jira/sessions` (`src/http/jiraApi.ts`) → `TicketSessions.startByHand` → `src/jira/manual.ts:startTicketByHand`. Same window, same prompt with `source` `manual`, same table.

### Entry Point: the pane

**Location:** `claude/mods/jira-sessions/hooks/register.tsx`
**Trigger:** `/jira-sessions` (opens the pane, starts a 15 s poll), `turn.complete`, button presses.
**Reads:** `GET /api/jira/sessions` → `{watching, sessions[]}` (`src/jira/sessionsView.ts:ticketSessions` over `JiraWatchRepo.sessions()` and the live registry).
**Draws:** a bold header line (`N running, M closed`, plus `(watch off)`), then per session three lines: line 1 state dot, key link, node link, status and age; line 2 the summary; line 3 `Jira` link and `go` Button.
**Writes:** `go` → `tmux switch-client` locally, else `POST /api/jira/sessions/:key/go` (resumes a closed session with `--permission-mode`).

### Data Persistence

- `jira_watch_state` (one row, `id = 1`): `since`. Created on the first `since()` call.
- `jira_watch_issues` (one row per ticket): `key`, `summary`, `issue_created_at`, `status` (`spawned` | `failed`), `attempts`, `window`, `session_id`, `source`, `note_id`, `last_error`, `seen_at`, `spawned_at`.
- `cc_sessions`, `cc_session_prompts`, `cc_session_replies`: written by the session ingester only (`SessionsRepo`); `JiraWatchRepo` reads them with raw SQL joins.

### Exit Points

Nothing today merges, deploys, types into a ticket session after its first prompt, or writes to Jira.

---

## Key Data Structures

- `TicketSessionRow` (`src/jira/repo.ts:9`) and `TicketSession` (`src/jira/sessionsView.ts:5`, mirrored by hand in the mod's `register.tsx:22`).
- `LiveSession` (`src/sessions/registry.ts`): `sessionId`, `pid`, `status`, `tmux` (`"note:@0.%7"`).
- `ResumeRequest` (`src/sessions/resume.ts:46`): `prompt`, `fresh`, `claudeArgs`. `ResumeOutcome`: 200 `{action}`, 404, 409 `no_tmux` / `live_outside_tmux`, 500 `spawn_failed`.
- `TicketGate` (`src/jira/watch.ts`): a promise chain serialising session opens.

---

## Dependencies

- **Configuration:** `JiraWatchConfig` (`enabled`, `baseUrl`, `repoDir`, `model`, `permissionMode`, `pollMs`, `dailyCap`, …). No auto-merge setting exists; the request puts the switch in the database, not the environment.
- **Environment:** tmux server reachable by the daemon; the `claude` binary; the other repository's own tooling for `p`.
- **External:** none new. The daemon itself still only reads Jira.

---

## Reference List

| Symbol / key | File:line | Kind | Package |
|---|---|---|---|
| `ticketPrompt` | `src/jira/prompt.ts:10` | def | jira |
| `ticketPrompt` | `src/jira/watch.ts` (runPass), `src/jira/manual.ts` | call | jira |
| `ticketPrompt` text assertions | `tests/unit/jira/watch.test.ts`, `manual.test.ts` | test | tests |
| `jiraWatchState`, `jiraWatchIssues` | `src/db/schema.ts:2111, 2120` | def | db |
| `JiraWatchRepo` | `src/jira/repo.ts:22` | def | jira |
| `JiraWatchRepo` | `src/jira/start.ts`, `src/http/jiraApi.ts` | call | jira, http |
| `ticketSessions`, `TicketSession` | `src/jira/sessionsView.ts` | def | jira |
| `TicketSession` (copy) | `claude/mods/jira-sessions/hooks/register.tsx:22` | def | mod |
| `jiraApiRoutes` | `src/http/jiraApi.ts:37` | def | http |
| route descriptions | `scripts/docs/httpRoutes.ts:158-163` | doc | docs tooling |
| generated routes | `docs/guide/reference/http-api.md` | doc (generated) | docs |
| `startJiraWatch` | `src/jira/start.ts:119`, `src/background.ts:40` | def, call | jira |
| "never make it merge, deploy or write to Jira" | `CLAUDE.md:116` | doc | root |
| "deploy, or write to Jira: it ends with a report and waits for you" | `docs/guide/sessions.md:365` | doc | docs |
| pane section, start-by-hand section | `docs/guide/sessions.md` (`#the-jira-sessions-pane`, `#start-a-ticket-by-hand`, `#a-session-for-every-new-jira-ticket`) | doc | docs |
| pane | `claude/mods/jira-sessions/hooks/register.tsx:262-323` | def | mod |
| pane tests | `claude/mods/jira-sessions/tests/register.test.tsx` | test | mod |
| mod README, version | `claude/mods/jira-sessions/README.md`, `.claude-plugin/plugin.json` | doc | mod |
| feature entry | `.claude/skills/verify-notesd/features/jira-watch.md`, `features/README.md` | doc | verify skill |
| `messagePane`, `resumeNode`, `createSessionResumer` | `src/sessions/resume.ts:434, 609, 698` | def | sessions |
| `defaultSessionResumer` | `src/http/sessionResume.ts` | def | http |
| `readLiveRegistry` | `src/sessions/registry.ts` | def | sessions |

---

## Impact Points (files that WILL need changes)

1. `src/db/schema.ts`, new `drizzle/0050_*.sql` + snapshot/journal — new columns (phase 1)
2. `src/jira/repo.ts` — switch, halt, merge-state reads and writes, last-reply read (phase 1)
3. `src/jira/markers.ts` (new) — the two marker lines and their parser (phase 1)
4. `src/jira/prompt.ts` — steps 5 and 6, the report marker, the auto-merge prompt text (phase 1)
5. `src/jira/sessionsView.ts` — `report`, `merge`, the `auto_merge` object (phase 1)
6. `src/http/jiraApi.ts`, `scripts/docs/httpRoutes.ts`, generated `http-api.md` — list fields, two new routes (phase 1)
7. `tests/unit/jira/{api,watch,manual}.test.ts`, new `markers.test.ts` (phase 1)
8. `src/jira/autoMerge.ts` (new), `src/jira/start.ts`, `src/background.ts`, new `tests/unit/jira/autoMerge.test.ts` — the supervisor (phase 2)
9. `claude/mods/jira-sessions/hooks/register.tsx`, `tests/register.test.tsx`, `README.md`, `.claude-plugin/plugin.json` — the pane (phase 3)
10. `CLAUDE.md`, `docs/guide/sessions.md`, `.claude/skills/verify-notesd/features/jira-watch.md` (and `features/README.md` if it lists the entry's journeys) — rules and guides (phase 4)

**This document describes. The plan files prescribe.**
