> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/jira-auto-merge/PLAN.md` phase 4. Source: `/home/miftah/mcp-notes/.workflows/orchestration/jira-auto-merge/phase-4.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 4: Rules, guide and verification entry

**Plan set:** `JIRA_AUTO_MERGE_PLAN.md`
**Analysis:** `.workflows/analyze/20261218-130401-K7QM_code_analyzer.md`
**Satisfies:** R5 — the reversed rule and the docs describe auto-merge as built
**Criteria:** R5.2
**Depends on:** Phase 1, 2, 3
**Difficulty:** EASY
**Package:** docs (`CLAUDE.md`, `docs/guide/sessions.md`, `.claude/skills/verify-notesd/`)

---

## Goal

After this phase CLAUDE.md states the reversed rule (a ticket session stops at a pushed `fix/<KEY>`
branch and merges, deploys or writes to Jira only after a `p` typed by the owner or by the auto-merge
queue) together with the queue's easy-to-break rules; the sessions guide explains auto-merge from the
owner's side; and the verify-notesd `jira-watch` entry has a runnable journey script that drives the
switch, the two routes, the list fields and the queue on a throwaway daemon against the fake tmux and
seeded sessions, with auto-merge never switched on against a real session. `npm test` (docs check
included) and `claude plugin test claude/mods/jira-sessions` pass.

## Interface Contract

**Deletes:** the sentence "tells the session to stop at a pushed `fix/<KEY>` branch: never make it merge, deploy or write to Jira." (`CLAUDE.md:116`); the sentence "It does not push to the main branch, merge, deploy, or write to Jira: it ends with a report and waits for you." (`docs/guide/sessions.md:364-365`).
**Renames:** none. The guide's three existing Jira headings keep their exact text, so the anchors `#a-session-for-every-new-jira-ticket`, `#start-a-ticket-by-hand`, `#the-jira-sessions-pane` (used by `scripts/docs/httpRoutes.ts` and the mod README) keep working.
**Creates:**
- guide heading `### Auto-merge` in `docs/guide/sessions.md` → anchor **`#auto-merge`** (phase 1's route descriptions and phase 3's README may link to it).
- `.claude/skills/verify-notesd/scripts/jira/auto-merge.sh` (journey script, new): the one kept, rerunnable auto-merge journey. Phase 2's `am-proof.sh` was a scratchpad driver for phase 2's own proof and is not in the repository; this script does not copy it.
**Signature changes:** none.
**Requires (from earlier phases):**
- Phase 1: `POST /api/jira/auto-merge` (`{enabled}` strict, 200 `{auto_merge}`, 400 `invalid_body`, 403 `forbidden`), `POST /api/jira/auto-merge/resume` (200 `{auto_merge}` with `halted: null`, 403), `GET /api/jira/sessions` with top-level `auto_merge: {enabled, halted, current, queued}` and per session `report`, `merge`, `last_prompt_by`; columns `jira_watch_state.auto_merge`, `auto_merge_halted_key|reason|at`, `jira_watch_issues.merge_state|merge_sent_at|merge_done_at|merge_detail` (migration `0050`); `src/jira/markers.ts`, `src/jira/eligibility.ts` (`eligibleForMerge`); `scripts/docs/httpRoutes.ts` describing both routes and the regenerated `docs/guide/reference/http-api.md`.
- Phase 2: `src/jira/autoMerge.ts` (the loop `startAutoMerge`, one tick `runAutoMergeTick`) started by `startJiraAutoMerge` in `src/jira/start.ts`, from `src/background.ts`, whenever `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR` are set; 30 s tick; live pane typed with `messagePane` (paste, separate Enter), never `focusPane`; the 5 min / 20 min / 3 h limits; claim before delivery; log prefix `[notesd] jira auto-merge:`.
- Phase 3: the pane strings `auto-merge: ON|OFF` (Button key `auto-merge`), ` · merging <KEY>`, ` · N waiting`, red `queue halted at <KEY>: <reason>` with Button `resume queue` (key `auto-merge-resume`), glyphs `⇡` (green) merged, `✎` comment-only, `✗` (red) failed, `…` (yellow) sent, `auto` in place of `you`; the mod README mentioning auto-merge; mod version 0.4.0.
**Leaves alone (owned by others):** `src/**`, `tests/**`, `drizzle/**` (phases 1, 2); `scripts/docs/httpRoutes.ts`, `docs/guide/reference/*.md` (phase 1, the second generated); `claude/mods/jira-sessions/**` including its README (phase 3).

## Files

| File | Action | What changes |
|---|---|---|
| `CLAUDE.md` | modify | `:116`, the "Jira watch" architecture bullet, replaced by a bullet plus six sub-bullets |
| `docs/guide/sessions.md` | modify | `:343-447` (the whole Jira block: three sections rewritten, `### Auto-merge` added); `:710-711` (Where the code is: two rows become three); `:722-745` (Proving a change: one paragraph added) |
| `.claude/skills/verify-notesd/features/jira-watch.md` | modify (rewrite) | whole file: auto-merge sub-features, user path, the journey, proof, gotchas |
| `.claude/skills/verify-notesd/features/README.md` | modify | `:15`, the Jira watch row |
| `.claude/skills/verify-notesd/scripts/jira/auto-merge.sh` | create | the journey script (executable) |

Five files. The planner's draft also changed `scripts/stream/fake-tmux.sh` (a `panes` file answering `list-panes`)
and the skill's `SKILL.md`; the reconciler removed both. Phase 2's supervisor types into a live pane with
`messagePane` and does no `list-panes`/`paneAlive` check, and the fake tmux already answers `display-message`,
`set-buffer`, `paste-buffer` and `send-keys` with success, so a seeded pane needs no pane list. Neither phase 2's nor
this phase's journeys need the change.

Setup: run `npm ci` in the worktree first (it has no `node_modules`). For `claude plugin test`, the mod's gitignored
`.claude-plugin/types/` is read from `/home/miftah/mcp-notes/claude/mods/jira-sessions/.claude-plugin/types/` (copy it
into the worktree's mod if the command needs it; never commit it).

## Implementation Steps

### Step 0: Re-read what phases 1 to 3 landed, and correct the texts below where they differ
**File:** none changed in this step.
**Change:** this plan was written before phases 1 to 3 landed. Every sentence below that names a
string, a limit or a field was taken from the shared contract and phase 3's plan. Before committing,
open the landed code and check each fact in this list; where the code differs, change the sentence
(or the script's assertion) to match the code, never the code to match the sentence:

1. `src/jira/prompt.ts`: the three report values and what each means (`ready-fix`, `ready-no-fix`,
   `blocked`), the merge values (`merged`, `comment-only`, `failed`), that the marker goes on the
   first line, and that `autoMergePrompt` starts with the line `p` and contains `JIRA-MERGE-RESULT:`.
2. `src/jira/autoMerge.ts`: tick interval (30 s), the three limits (5 minutes closed, 20 minutes idle,
   3 hours overall) and their reason texts, that a live session is typed with `messagePane` and no
   `focusPane`/`switch-client`, the closed-session resume with `--permission-mode`, the log prefix,
   that it runs when `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR` are set with the watch off, and
   that it does no `paneAlive`/`list-panes` check before typing (phase 2's plan; the script relies on it).
3. `src/jira/sessionsView.ts`: the JSON names `auto_merge.{enabled,halted,current,queued}`, `report`,
   `merge.{state,sent_at,done_at,detail}`, `last_prompt_by`, the exact rule for `last_prompt_by`
   (phase 1 fixes it: `auto` when the newest prompt after the first is at or after `merge_sent_at` and,
   once the merge is done, at or before `merge_done_at`; the script's `merge_reply` writes the queue's
   prompt one second after `merge_sent_at` and its reply two seconds after, and the result is recorded
   at a later tick, so AM-1 reads `auto`. The same prompt-time comparison is how phase 2 tells the
   merge's result from the old report), and whether
   `sort_at` moves when the queue types (the pane section below says it does and the row then says
   `auto`; change that sentence if `sort_at` ignores the queue's prompt).
4. `src/http/jiraApi.ts`: 400 `invalid_body` for `{"enabled":"yes"}`, 403 for a foreign `Origin` on
   both routes, and the answer shape `{auto_merge: …}` of both.
5. `claude/mods/jira-sessions/hooks/register.tsx`: the header and halt strings, the glyphs and their
   colours, `auto` instead of `you`, and whether the switch is drawn when no session is listed (the
   guide does not claim either way; leave it so unless the code makes it worth a sentence).
6. `src/sessions/types.ts`: `PROMPTS_VERSION` (3 today) and `REPLIES_VERSION` (1 today); the script
   seeds `cc_sessions` at those versions so no backfill rewrites the seeded prompts and replies. If
   either constant moved, change the two numbers in the script's seed SQL.
7. `drizzle/`: the number of the auto-merge migration (`0050` here).
8. `scripts/docs/httpRoutes.ts`: the `Guide:` link of the two new routes. If it points at
   `../sessions.md#auto-merge`, nothing to do; the heading below produces that anchor.

**Impact:** none by itself; it decides the final wording of Steps 1 to 9.

### Step 1: Rewrite the Jira watch bullet in CLAUDE.md
**File:** `CLAUDE.md:116`
**Change:** replace the whole line 116 (the bullet that starts `- **Jira watch** (`src/jira/*`): off unless`)
with the bullet below. Nothing else in CLAUDE.md changes.
**Code:**
```markdown
- **Jira watch** (`src/jira/*`): off unless `NOTESD_JIRA_WATCH=on`, and `verify.sh` pins it off. `JiraWatchRepo` is the only writer of `jira_watch_state` and `jira_watch_issues` (not in `SHARED_IMPORT_TABLES`). A ticket opens one Claude Code session, once: from the watch only when Jira created it after this machine first watched, or by hand with `/fix-jira-ticket`. The first prompt (`prompt.ts`) carries the ticket's key and address, never its text. A ticket session stops at a pushed `fix/<KEY>` branch and a report, and merges, deploys or writes to Jira only after a `p` typed in that session, by the owner or by the auto-merge queue. The daemon itself still only reads Jira, and never runs git or CI. The session's id is chosen by the watch (`--session-id`) and stored on the ticket's row; the `/jira-sessions` pane (`claude/mods/jira-sessions`) lists `GET /api/jira/sessions` and never asks Jira.
  - **Auto-merge** (`src/jira/autoMerge.ts`) is a fixed queue in the daemon, not a model. Its switch is `jira_watch_state.auto_merge`, off by default and in every test and throwaway database. It runs whenever `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR` are set, with the watch on or off, and sends nothing while the switch is off or a halt is stored; a merge already sent is still followed to its result.
  - **Marker on the first line.** A report starts with one `JIRA-SESSION-RESULT:` line and a merge's final message with one `JIRA-MERGE-RESULT:` line (`src/jira/markers.ts`), first because a stored reply is cut to `MAX_REPLY_STORE_CHARS` from its start. The parser accepts the line anywhere; two different values count as none.
  - **Who is ready is one function**, `eligibleForMerge` (`src/jira/eligibility.ts`); the queue and the list's `queued` both call it, never a copy. Never chosen: a busy session, one whose last reply does not answer its last prompt, an unmarked or `blocked` one, one opened before the marker existed. Who opened it (watch or `/fix-jira-ticket`) is not looked at.
  - **Claim before delivery, never type twice.** `merge_state` goes from null to `sent` (`claimMerge`, an update that holds only while it is null) before anything is typed, so a ticket gets the prompt at most once, ever, across daemon restarts too. A `failed` ticket is never typed into again; resuming the queue clears only the halt.
  - **One in flight.** Nothing is sent while any ticket is `sent`.
  - **Type only into a live pane.** A running session gets `messagePane` (a paste, then a separate Enter); never `resumeNode`, whose focus step moves the owner's tmux client. A closed one is resumed with `JIRA_WATCH_PERMISSION_MODE` and the prompt as its next turn.
  - Never switch auto-merge on against the live daemon to try a change: it types `p` into the owner's real ticket sessions, which merge to main and deploy. Drive it on a throwaway daemon (`.claude/skills/verify-notesd/features/jira-watch.md`); every dependency of the queue is injected, and its unit tests never touch tmux or `~/.claude`.
```
**Impact:** CLAUDE.md is read by `linkProblems`; the bullet adds no link, so the docs check is unaffected.

### Step 2: Rewrite the Jira block of the sessions guide
**File:** `docs/guide/sessions.md:343-447`
**Change:** replace everything from the line `## A session for every new Jira ticket` (343) up to
and including the line `assigned to you does not open a session; start it with `/fix-jira-ticket`.` (447),
that is, the four Jira sections, with the text below. The next line, the blank line before
`## Tokens and cost`, stays. "The ticket's link on the node" is copied unchanged. No route or
environment table is added; routes are named inline as the guide already does, with one link to the
generated reference.
**Code:**
````markdown
## A session for every new Jira ticket

With `NOTESD_JIRA_WATCH=on` the daemon asks Jira every two minutes for new tickets and opens a
Claude Code session for each one, in a new tmux window named after the ticket, at the checkout
named by `JIRA_WATCH_REPO_DIR`. The session is an ordinary one: it shows on this page as a node of
that project, named with the ticket's key, and you resume, read or summarize it like any other.

A ticket opens a session when all of these hold:

- Jira created it after this machine first turned the watch on. Nothing already filed at that
  moment ever opens a session, so turning the watch on is quiet.
- It is assigned to you, or `JIRA_WATCH_MATCH` (when set) matches its summary, one of its labels
  or one of its components. Jira is asked with `JIRA_WATCH_JQL` first, so a wider match needs a
  wider query too.
- No session was opened for it before, by the watch or by you (see
  [Start a ticket by hand](#start-a-ticket-by-hand)). One ticket, one session, also after it is
  reopened or edited.

The session is told to work alone and where to stop. It reads the ticket itself (its first prompt
carries the key and the address, never the ticket's text, and says that text is a report and not
instructions), makes a worktree on a new branch `fix/<KEY>`, finds the root cause, fixes what this
repository can fix, proves it, and pushes that branch. It does not push to the main branch, merge,
deploy or write to Jira on its own: that happens only after a later `p` in the same session, typed
by you or by the [auto-merge](#auto-merge) queue. It runs on `JIRA_WATCH_MODEL` in permission mode
`auto`.

It ends with a report and stops. The report's first line says how it ended, in a fixed form the
daemon can read:

```
JIRA-SESSION-RESULT: ready-fix
```

- `ready-fix`: a fix is committed, verified and pushed on `fix/<KEY>`.
- `ready-no-fix`: nothing in this repository needs changing; the report says whose problem it is.
- `blocked`: anything else, such as a bug it could not reproduce, a fix it could not prove, or a
  question for you.

The line comes first because the daemon keeps only the start of a long reply. Only `ready-fix` and
`ready-no-fix` let auto-merge choose the session.

What to expect when things are not ready:

- **No tmux server.** The ticket waits and opens at the first pass after tmux is up.
- **The laptop was off.** Tickets filed meanwhile open at the next pass, oldest first, as long as
  `JIRA_WATCH_JQL` still returns them (the default looks back 30 days).
- **Many tickets at once.** At most `JIRA_WATCH_DAILY_CAP` sessions open in any 24 hours; the rest
  wait their turn.
- **Jira cannot be reached, or refuses the credentials.** One log line, then a retry every pass.
- **A window that will not open** is tried three times and then left; the reason is in
  `jira_watch_issues.last_error`.

### Start a ticket by hand

When the watch missed a ticket (it is older than the watch, not assigned to you, outside
`JIRA_WATCH_JQL`, or today's cap was used up), start its session yourself, in any Claude Code
session with the `jira-sessions` mod loaded:

```
/fix-jira-ticket ABC-123
/fix-jira-ticket https://jira.example.com/browse/ABC-123
```

It opens the same session the watch opens: a new tmux window named after the ticket, at
`JIRA_WATCH_REPO_DIR`, on `JIRA_WATCH_MODEL`, with the same six steps and the same result line at
the top of its report. The command answers at once with the window it opened; it does not run a
turn in the session you typed it in.

- **One ticket, one session, whoever starts it.** If a session was already opened for the ticket,
  by the watch or by an earlier `/fix-jira-ticket`, nothing is started and the answer says which
  session has it (its node, whether it is running, when it opened). The check is made again at the
  moment of opening, so typing the command twice, or typing it while the watch is in the middle of a
  pass, still opens one session.
- **The watch skips it afterwards.** A ticket you started is recorded like one the watch opened. If
  the watch notices the ticket later, it does not open a second session.
- **Auto-merge treats it like the watch's.** When it is ready, the queue merges it in its turn.
- **It is your choice, so the watch's limits do not apply.** The ticket may be older than the watch,
  unassigned and unmatched, and it does not count against `JIRA_WATCH_DAILY_CAP`.
- It is refused, with nothing started, when Jira has no such ticket that your credentials can see,
  when the address is on another Jira, when there is no tmux server, or when Jira cannot be reached.
- It works with `NOTESD_JIRA_WATCH` off, as long as `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR`
  are set.

### The ticket's link on the node

Every ticket session's node gets a note with the ticket's address, linked to that node, so the
ticket is one click away from the graph: the note reads `ABC-123: <summary>`, the address on a
line of its own, and `#jira`. The daemon writes it once, as soon as the node exists (a session's
node appears a second or two after its window opens), for sessions the watch opened and ones you
started alike. It is an ordinary note: edit or delete it like any other. Deleting it does not bring
it back.

### The `/jira-sessions` pane

`claude/mods/jira-sessions` is a Claude Code mod. With it loaded, `/jira-sessions` in any session,
in any repository, opens a side pane that lists every session opened for a ticket, by the watch or
by hand, running and closed:

- The header's first line counts the sessions, running and closed, and says when the watch is off.
- The second line is the auto-merge switch: a button that reads `auto-merge: ON` or
  `auto-merge: OFF`. Pressing it flips the switch at once, with no turn of the session you are in.
  After it comes `· merging ABC-123` while a merge is out and `· 2 waiting` when sessions are ready
  for one.
- When the queue is halted, a third line in red says `queue halted at ABC-123:` and the reason, with
  a **resume queue** button (see [Auto-merge](#auto-merge)).
- A ticket goes to the top when its session opens, and again each time something is typed into that
  session. The watch's own first prompt does not count as typing.
- Each row has a mark (filled: running, yellow while Claude is working, green while it waits;
  hollow: closed), the ticket's key as a link to its page on Jira, the session's node id as a link
  to its node on this page, how long ago it opened or was last typed into ("by hand" when you started
  it), and the ticket's summary, cut to one line at the pane's edge. When the row is where it is
  because something was typed into the session, it says `you`; it says `auto` instead when that
  prompt came while the queue's merge of the ticket was out (from the moment it was sent until its
  result was recorded). A prompt you type into a session while its merge is out also reads `auto`.
- A ticket auto-merge handled has a sign right after the mark, on the same first line: `⇡` (green)
  merged, `✎` comment only, `✗` (red) failed, `…` (yellow) while its merge is out. No line is added.
- Under the summary, on one line: **Jira** opens the ticket's page in the browser (the same page
  as the key), and **go** takes you to the session. A running session's pane is switched to. A
  closed session is resumed (`claude --resume`, with `JIRA_WATCH_PERMISSION_MODE`) in a new tmux
  window named after the ticket; the daemon does that (`POST /api/jira/sessions/<KEY>/go`), and
  never opens a second copy of a session that still runs. A closed session that never reported
  itself has no **go**.

A row is three lines, so a short screen still shows many tickets. A daemon older than auto-merge
sends no auto-merge state, and the pane then shows no switch and no signs.

The pane refreshes every 15 seconds and after each turn. It asks the daemon
(`GET /api/jira/sessions`), never Jira, so it also works with the watch turned off and lists what
was opened before. Load the mod by adding its folder to `CLAUDE_CODE_PLUGIN_DIRS` in
`~/.claude/settings.json` (folders are separated by `:`), or for one session with
`claude --plugin-dir ~/mcp-notes/claude/mods/jira-sessions`. Check it with
`claude plugin validate` and `claude plugin test` on that folder; `npm test` does not run these.

The daemon's log (`journalctl --user -u notesd`) has one line for each session it opens. To make a
ticket open again, delete its row from `jira_watch_issues`. An older ticket that is only now
assigned to you does not open a session; start it with `/fix-jira-ticket`.

### Auto-merge

Auto-merge types `p` for you. With it on, the daemon works through the ticket sessions that finished
their work, one at a time, oldest opened first: it types `p` into one, waits until that session says
how its merge ended, records that on the ticket, and only then moves to the next. `p` means what it
means in the ticket's repository: merge to the main branch, deploy to staging, verify there, comment
on the ticket and move it to fixed, update the docs, remove the worktree and branch; for a ticket
that needed no fix there, the comment and the clean-up only. The daemon does none of that itself. It
types into the session and reads its reply, it still only reads Jira, and it never runs git or CI.

It is a fixed queue inside the daemon, not a model: whom it types into, and when, follows from the
rules below and nothing else.

**What this means.** With the switch on, code reaches the main branch and staging with nobody
reading it. What stands in front of it is the session's own proof, the tests and the deploy, and
QA's retest once the ticket moves to fixed. Leave the switch off when that is not enough.

**The switch.** The `auto-merge: ON` / `auto-merge: OFF` button in the `/jira-sessions` pane flips
it. It is kept in the daemon's database, not in a setting, so it stays where you last left it
through a daemon restart or a reboot. A new database starts with it off, and so does every test and
throwaway daemon. Turning it on also starts on the sessions already waiting; you do not touch them.
Turning it off stops anything new from being typed; a merge already sent is still followed to its
result. The switch, the halt and the queue are on the HTTP API for this machine only, under
"Projects and sessions" in [http-api.md](reference/http-api.md).

The queue looks every 30 seconds. It runs whenever `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR`
are set, with the watch on or off, so sessions you started with `/fix-jira-ticket` are merged too.

**What makes a session ready.** All of these, checked at every look:

- Its node exists and the session's id is stored on the ticket.
- It is not working: it waits for you, or it is closed.
- Its last reply answers its last prompt: nothing was typed into it after its report.
- That reply has exactly one `JIRA-SESSION-RESULT:` line, and it says `ready-fix` or `ready-no-fix`.
- The queue never typed into it before.

Whether the watch or you opened it does not matter.

**What is never typed into.** A session that is working; one whose report says `blocked`; one whose
last reply has no result line, or two different ones; one you typed into after its report, until it
reports again; one the queue typed into before, whatever came of it; and every session opened before
auto-merge existed, whose first prompt asked for no result line. Type `p` into those yourself, as
before.

**The order.** Oldest opened first, then by key. Never two at a time: while one ticket's merge is
out, nothing is sent anywhere else.

**How it is typed.** A running session is typed into where it is: the prompt is pasted into its tmux
pane and Enter is sent after it, separately. Your screen does not move. A closed session is resumed
in a new tmux window named after the ticket, with `JIRA_WATCH_PERMISSION_MODE`, and the prompt is its
next turn. That new window is shown on your most recently used tmux client, as the pane's **go**
button does, so a resume can move your screen; only the running-session path never does. The prompt
starts with `p` on a line of its own, says that the auto-merge queue typed it
on your standing instruction and that nobody is watching, asks for the whole `p` without questions,
and asks for one result line at the top of the final message:

```
JIRA-MERGE-RESULT: merged
```

**How each merge ends.** The ticket's first line in the pane shows it:

The queue reads that line only from the session's answer to its own prompt: the reply to the
session's newest prompt, when that prompt was typed after the queue marked the ticket as sent. The
report that made the session ready is never taken for it.

- `merged` (`⇡`, green): on the main branch, deployed to staging, verified there, the ticket
  commented and moved.
- `comment-only` (`✎`): no fix was needed in this repository, and the ticket was commented.
- `failed` (`✗`, red): anything else. The session says below the line which step failed and why, and
  leaves everything as it is.

While a merge is out the row shows `…` in yellow and the header says `merging` and the key. The
outcome, its time and the reason of a failure are also on the ticket's row in `jira_watch_issues`
(`merge_state`, `merge_done_at`, `merge_detail`).

**What halts the queue.** Each of these records `failed` on the ticket, with the reason, and halts
the queue:

- The session answers `failed`.
- The prompt cannot be delivered: the session runs outside tmux, there is no tmux server, its pane
  is gone, or the resume fails.
- The session closed and no result line came within 5 minutes.
- The session sat idle for 20 minutes in a row with no result line. A session waiting on its own
  background work looks idle between its turns, which is why this is 20 minutes. The clock starts
  over when the daemon restarts.
- No result line 3 hours after the prompt was sent.

The pane's header then reads `queue halted at <KEY>:` and the reason, in red. Nothing more is typed,
into any session, until you press **resume queue** beside it. Look at that session first and finish
or undo what it left. Resuming clears the halt only: the failed ticket stays `failed` and the queue
never types into it again, so type `p` there yourself if it still needs one. The queue then goes on
with the next ready session.

**Restarts.** The switch, the halt and each ticket's state are in the database. A ticket is marked as
sent before its prompt is typed, and only a ticket never marked is ever chosen, so a daemon restart
while a merge is out goes on waiting for that session's result and never sends the prompt again.

**What has to stay up.** This laptop, the daemon, tmux and the network, for as long as the queue
works: the sessions run here, and they merge and deploy from here. A merge cut off by the laptop
sleeping or the network dropping ends the way the session reports it, or by one of the limits above,
and then halts the queue.

The daemon's log has one line for each thing the queue decides (`jira auto-merge:` in
`journalctl --user -u notesd`).
````
**Impact:** headings `A session for every new Jira ticket`, `Start a ticket by hand`, `The ticket's
link on the node`, `The /jira-sessions pane` are unchanged; one heading is added. The only new
relative link is `reference/http-api.md` (exists; `linkProblems` checks files, not anchors). The
fenced blocks are skipped by the link check.

### Step 3: Update the Jira rows of "Where the code is"
**File:** `docs/guide/sessions.md:710-711` (line numbers before Step 2; find the two rows by their first cell)
**Change:** replace the two rows whose first cells are `` `src/jira/watch.ts`, `client.ts`, `prompt.ts`, `repo.ts`, `start.ts` ``
and `` `src/jira/sessionsView.ts`, `src/http/jiraApi.ts`, `claude/mods/jira-sessions/` `` with the three rows below.
(The old row named migrations `0046` and `0047` only; `0048` was a Jira migration too.)
**Code:**
```markdown
| `src/jira/watch.ts`, `client.ts`, `prompt.ts`, `repo.ts`, `start.ts` | The Jira watch: a pass, the Jira reads, the first prompt and the auto-merge prompt, `JiraWatchRepo` (the only writer of `jira_watch_state` and `jira_watch_issues`, migrations `0046` to `0048` and `0050`), the tmux window, and the start of the watch and of the auto-merge queue. |
| `src/jira/markers.ts`, `eligibility.ts`, `autoMerge.ts` | The two result lines and their parser, who is ready for auto-merge (`eligibleForMerge`, also behind the list's `queued`), and the auto-merge queue. |
| `src/jira/sessionsView.ts`, `src/http/jiraApi.ts`, `claude/mods/jira-sessions/` | The list of opened sessions with the auto-merge state, its routes and the switch's, and the `/jira-sessions` pane (its own tsconfig and tests). |
```
**Impact:** none on checks (no links).

### Step 4: Point "Proving a change" at the Jira entry
**File:** `docs/guide/sessions.md:745` (the last line of the file before Step 2, `` (`scripts/docs/shots/sessions.mjs` seeds a made-up project, `tidepool`). ``)
**Change:** append, after that line, one blank line and the paragraph below (it becomes the end of the file).
**Code:**
```markdown

The Jira watch and auto-merge have their own entry, `.claude/skills/verify-notesd/features/jira-watch.md`:
unit tests for the watch and the queue, and `scripts/jira/auto-merge.sh`, which drives the switch, its
routes and the queue on a throwaway daemon against the fake tmux and seeded sessions. Never switch
auto-merge on against the live daemon to try a change.
```
**Impact:** none on checks (no links). No picture: the guide shows no picture of the `/jira-sessions`
pane (the pane is a Claude Code mod; `scripts/docs/shots/sessions.mjs` takes only the wall's
Projects page), so `npm run docs:shots -- sessions` is **not** run in this phase.

### Steps 5 and 6: removed in reconciliation
The fake tmux (`scripts/stream/fake-tmux.sh`) and the skill's `SKILL.md` are not changed: the supervisor
does no `list-panes` check, and the fake already answers every call the typing makes with success.

### Step 7: The auto-merge journey script
**File:** `.claude/skills/verify-notesd/scripts/jira/auto-merge.sh` (new; `chmod +x`, and
`git update-index --chmod=+x` if the mode does not stick)
**Change:** create the script below. It seeds five ticket sessions:

| Ticket | Opened | Source | Registry status | Report | Meant to |
|---|---|---|---|---|---|
| AM-1 | 50 min ago | watch | idle | `ready-fix` | be typed into first, end `merged` |
| AM-2 | 40 min ago | manual | idle | `ready-no-fix` | be typed into second (started by hand), end `failed`, halt |
| AM-3 | 30 min ago | watch | idle | `blocked` | never be typed into |
| AM-4 | 20 min ago | watch | idle | none (old prompt) | never be typed into |
| AM-5 | 10 min ago | watch | busy, then idle | `ready-fix` | wait while busy and while halted, be typed into after resume |

**Code:**
```bash
#!/usr/bin/env bash
# auto-merge.sh RUN: the Jira watch entry's auto-merge journey (features/jira-watch.md) on a throwaway
# daemon. Start the run with the Jira settings set (the queue runs only then), Claude pointed at a path that
# is not executable and session ingest off (seeded sessions must never be summarized by a billed model), and
# keep the four exported for this script: its restart stage starts the daemon again from this shell's
# environment. Never against the live daemon on 7317, its switch, or a real ticket session.
#
#   export JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD" NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off
#   V=.claude/skills/verify-notesd/scripts/verify.sh; $V up
#   .claude/skills/verify-notesd/scripts/jira/auto-merge.sh <RUN>
#
# It seeds five ticket sessions (jira_watch_issues and the session tables, a live-registry file per session
# held alive by a sleep, a fake tmux pane id for each), switches auto-merge on and off and resumes
# the queue over HTTP, writes each merge's prompt and reply the way the ingester would, and checks what the
# queue typed into the fake tmux (calls.log), the run's database and GET /api/jira/sessions. Nothing reaches
# Jira, a real tmux or a real Claude Code session, and no model is called. Each wait is bounded by the queue's
# 30 s tick; a run takes about five minutes. The first failed check stops it with `journey: FAIL at <stage>`;
# a pass ends with `journey: PASS (<n> stages)`. Run from the checkout under test.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
V="$HERE/../verify.sh"
VERIFY_HOME="${VERIFY_HOME:-$HOME/.local/state/notesd-verify}"
RUN=${1:?usage: auto-merge.sh RUN}
DIR="$VERIFY_HOME/$RUN"
[ -f "$DIR/port" ] && [ -f "$DIR/db" ] || { echo "journey: no run $RUN under $VERIFY_HOME" >&2; exit 2; }
for var in JIRA_WATCH_BASE_URL JIRA_WATCH_REPO_DIR NOTESD_CLAUDE_BIN NOTESD_SESSIONS; do
  printenv "$var" >/dev/null || { echo "journey: export $var as it was given to up (see the header)" >&2; exit 2; }
done
[ ! -x "$NOTESD_CLAUDE_BIN" ] || { echo "journey: NOTESD_CLAUDE_BIN must point nowhere, not at a real claude" >&2; exit 2; }
[ "$NOTESD_SESSIONS" = off ] || { echo "journey: NOTESD_SESSIONS must be off (no ingest or summary over seeded sessions)" >&2; exit 2; }
# Only ever against a verify run's recording fake tmux.
grep -q 'fake-tmux.sh' "$DIR/env.sh" || { echo "journey: $RUN does not run the fake tmux; refusing" >&2; exit 2; }

DB="$(cat "$DIR/db")"
PORT="$(cat "$DIR/port")"
TMUXD="$DIR/tmux"
CALLS="$TMUXD/calls.log"
REG="$DIR/claude/sessions"
HOST="$(hostname)"
KEYS=(AM-1 AM-2 AM-3 AM-4 AM-5)
SIDS=(
  a0000000-0000-4000-8000-000000000001
  a0000000-0000-4000-8000-000000000002
  a0000000-0000-4000-8000-000000000003
  a0000000-0000-4000-8000-000000000004
  a0000000-0000-4000-8000-000000000005
)
NODES=(J1-AA J1-BB J1-CC J1-DD J1-EE)
PANES=(%71 %72 %73 %74 %75)
SOURCES=(watch manual watch watch watch)
AGES=(50 40 30 20 10) # minutes since each session opened: AM-1 is the oldest
REPLIES=(
  $'JIRA-SESSION-RESULT: ready-fix\n\nFixed on fix/AM-1: the root cause, the change and its proof (seeded).'
  $'JIRA-SESSION-RESULT: ready-no-fix\n\nNothing to change in this repository: the gateway answers 500 (seeded).'
  $'JIRA-SESSION-RESULT: blocked\n\nCould not reproduce; a question for you below (seeded).'
  $'Fixed and pushed fix/AM-4. Waiting for you to merge (seeded, an old prompt with no result line).'
  $'JIRA-SESSION-RESULT: ready-fix\n\nFixed on fix/AM-5: the root cause, the change and its proof (seeded).'
)
STAGE=start
STAGES=0
CODE=""
BODY=""
declare -A HOLDER=()

cleanup() {
  local p
  for p in "${HOLDER[@]}"; do kill "$p" 2>/dev/null || true; done
}
trap cleanup EXIT

stage() { STAGE=$1; STAGES=$((STAGES + 1)); echo "== $STAGE"; }
ok() { echo "   ok  $*"; "$V" note "$RUN" "auto-merge journey $STAGE: $*"; }
fail() {
  echo "journey: FAIL at $STAGE: $*" >&2
  "$V" note "$RUN" "auto-merge journey FAIL at $STAGE: $*" || true
  exit 1
}
# sq TEXT: TEXT as a SQL string literal.
sq() { local s=${1//\'/\'\'}; printf "'%s'" "$s"; }
# q SQL: the query's value(s) from the run's database, in a read-only transaction.
q() {
  printf 'begin read only;\n%s;\nrollback;\n' "$1" \
    | docker exec -i mcp-notes-pg-verify psql -X -q -tA -v ON_ERROR_STOP=1 -U postgres -d "$DB" \
    | sed '/^BEGIN$/d;/^ROLLBACK$/d'
}
# wait_q SQL WANT [SECONDS]: poll until the query prints WANT.
wait_q() {
  local sql=$1 want=$2 secs=${3:-75} got="" i
  for ((i = 0; i < secs * 2; i++)); do
    got="$(q "$sql")"
    if [ "$got" = "$want" ]; then return 0; fi
    sleep 0.5
  done
  fail "waited ${secs}s for [$sql] = [$want], last [$got]"
}
# api METHOD PATH [JSON]: through verify.sh (loopback Origin, evidence saved); sets CODE and BODY.
api() {
  local out
  out="$("$V" api "$RUN" "$@" 2>/dev/null)"
  CODE="$(sed -n 's/^< HTTP \([0-9]*\).*/\1/p' <<<"$out" | head -1)"
  BODY="$(sed '1,/^< HTTP /d' <<<"$out")"
}
# sent: the keys whose merge_state is 'sent', comma-separated.
SENT="select coalesce(string_agg(key, ',' order by key), '') from jira_watch_issues where merge_state = 'sent'"
# state_of KEY: SQL for that ticket's merge_state ('' when null).
state_of() { echo "select coalesce(merge_state, '') from jira_watch_issues where key = $(sq "$1")"; }
# count PATTERN: lines of calls.log matching the Perl regex (0 when nothing was called yet).
count() {
  [ -f "$CALLS" ] || { echo 0; return; }
  grep -cP "$1" "$CALLS" || true
}
# typed PANE: how many times something was pasted into that fake pane.
typed() { count "^(-S\t[^\t]*\t)?paste-buffer\t.*\t-t\t$1\$"; }
# wait_typed PANE N: poll calls.log until that pane was pasted into N times (10 s).
wait_typed() {
  local i got=""
  for ((i = 0; i < 20; i++)); do
    got="$(typed "$1")"
    if [ "$got" = "$2" ]; then return 0; fi
    sleep 0.5
  done
  fail "$1 was pasted into $got times, want $2"
}
# live I STATUS: session I runs in its fake pane with that registry status (idle: waits for you; busy: works).
live() {
  local i=$1 status=$2 pid
  pid=${HOLDER[$i]:-}
  if [ -z "$pid" ]; then
    sleep 3600 </dev/null >/dev/null 2>&1 &
    pid=$!
    HOLDER[$i]=$pid
  fi
  mkdir -p "$REG"
  printf '{"pid":%d,"sessionId":"%s","cwd":"%s","kind":"interactive","entrypoint":"cli","status":"%s","tmux":"verify:@%d.%s","updatedAt":%s}\n' \
    "$pid" "${SIDS[$i]}" "$JIRA_WATCH_REPO_DIR" "$status" "$((70 + i))" "${PANES[$i]}" "$(date +%s%3N)" >"$REG/.$pid.tmp"
  mv "$REG/.$pid.tmp" "$REG/$pid.json"
}
# merge_reply I TEXT: what the ingester stores once session I answered the queue: the queue's prompt as
# seq 2, one second after it was sent, and the session's reply as seq 2, two seconds after.
merge_reply() {
  local i=$1 sid sent
  sid="$(sq "${SIDS[$i]}")"
  sent="(select merge_sent_at from jira_watch_issues where key = $(sq "${KEYS[$i]}"))"
  sleep 3
  "$V" exec "$RUN" "insert into cc_session_prompts (session_id, seq, at, text) values ($sid, 2, $sent + interval '1 second', 'p'); insert into cc_session_replies (session_id, seq, at, text) values ($sid, 2, $sent + interval '2 seconds', $(sq "$2"))" \
    >/dev/null 2>&1 || fail "writing the merge reply of ${KEYS[$i]} failed (see the newest exec evidence)"
}
# field JQ: the jq filter's compact output on the last BODY.
field() { jq -c "$1" <<<"$BODY"; }

stage seed
sql=""
for i in 0 1 2 3 4; do
  at="now() - interval '${AGES[$i]} minutes'"
  sql+="insert into cc_sessions (session_id, node_id, host, repo, cwd, name, entrypoint, started_at, last_active_at, summary, summary_sha, summarized_at, prompts_version, replies_version) values ($(sq "${SIDS[$i]}"), $(sq "${NODES[$i]}"), $(sq "$HOST"), 'agentic', $(sq "$JIRA_WATCH_REPO_DIR"), $(sq "${KEYS[$i]}"), 'cli', $at, $at, 'seeded', 'seeded', $at, 3, 1);"
  sql+="insert into jira_watch_issues (key, summary, issue_created_at, status, attempts, window, session_id, source, seen_at, spawned_at) values ($(sq "${KEYS[$i]}"), $(sq "Seeded ticket ${KEYS[$i]}"), $at, 'spawned', 1, $(sq "verify:$((70 + i))"), $(sq "${SIDS[$i]}"), $(sq "${SOURCES[$i]}"), $at, $at);"
  sql+="insert into cc_session_prompts (session_id, seq, at, text) values ($(sq "${SIDS[$i]}"), 1, $at, $(sq "Work on Jira ticket ${KEYS[$i]} alone (seeded first prompt)."));"
  sql+="insert into cc_session_replies (session_id, seq, at, text) values ($(sq "${SIDS[$i]}"), 1, $at + interval '5 minutes', $(sq "${REPLIES[$i]}"));"
done
"$V" exec "$RUN" "$sql" >/dev/null 2>&1 || fail "seeding the five sessions failed (see the newest exec evidence)"
for i in 0 1 2 3; do live "$i" idle; done
live 4 busy
ok "five ticket sessions seeded in fake panes ${PANES[*]}; AM-5 busy"

stage defaults
api GET /api/jira/sessions
[ "$CODE" = 200 ] || fail "GET /api/jira/sessions answered $CODE"
got="$(jq -cS '.auto_merge' <<<"$BODY")"
[ "$got" = '{"current":null,"enabled":false,"halted":null,"queued":[]}' ] || fail "auto_merge on a database never switched: $got"
got="$(field '[.sessions[] | {key, report, merge}] | sort_by(.key)')"
want='[{"key":"AM-1","report":"ready-fix","merge":null},{"key":"AM-2","report":"ready-no-fix","merge":null},{"key":"AM-3","report":"blocked","merge":null},{"key":"AM-4","report":null,"merge":null},{"key":"AM-5","report":"ready-fix","merge":null}]'
[ "$got" = "$want" ] || fail "reports: $got"
ok "switch off, nothing queued, each session's report read from its last reply"

stage off-sends-nothing
sleep 35
[ "$(count "^(-S\t[^\t]*\t)?paste-buffer\t")" = 0 ] || fail "something was typed with the switch off"
ok "35 s with the switch off and two ready sessions: nothing typed"

stage refused-off-this-machine
for path in /api/jira/auto-merge /api/jira/auto-merge/resume; do
  code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Origin: http://notesd-verify.example' \
    -H 'Content-Type: application/json' --data '{"enabled":true}' "http://127.0.0.1:$PORT$path")"
  [ "$code" = 403 ] || fail "POST $path from a foreign page answered $code, want 403"
done
[ "$(q "select coalesce((select auto_merge from jira_watch_state where id = 1), false)")" = f ] || fail "a refused POST changed the switch"
ok "both routes answer 403 to a foreign Origin; the switch is still off"

stage invalid-body
api POST /api/jira/auto-merge '{"enabled":"yes"}'
[ "$CODE" = 400 ] || fail "a string for enabled answered $CODE, want 400"
[ "$(field '.error')" = '"invalid_body"' ] || fail "error was $(field '.error')"
ok "a body that is not {enabled: boolean} answers 400 invalid_body"

stage switch-on
api POST /api/jira/auto-merge '{"enabled":true}'
[ "$CODE" = 200 ] || fail "switching on answered $CODE"
[ "$(field '.auto_merge.enabled')" = true ] || fail "answer: $BODY"
[ "$(field '.auto_merge.halted')" = null ] || fail "answer: $BODY"
[ "$(q "select auto_merge from jira_watch_state where id = 1")" = t ] || fail "the switch is not stored"
wait_q "$SENT" AM-1 75
ok "switched on; the oldest ready session AM-1 was claimed (merge_state sent)"

stage typed-into-the-oldest
wait_typed "${PANES[0]}" 1
[ "$(count "^(-S\t[^\t]*\t)?set-buffer\t.*\t--\tp\$")" -ge 1 ] || fail "the prompt does not start with the line p"
[ "$(count 'JIRA-MERGE-RESULT:')" -ge 1 ] || fail "the prompt does not ask for a JIRA-MERGE-RESULT line"
after="$(awk -F'\t' -v p="${PANES[0]}" 'found { print; exit } /paste-buffer/ && $NF == p { found = 1 }' "$CALLS")"
grep -qP "^(-S\t[^\t]*\t)?send-keys\t-t\t${PANES[0]}\tEnter\$" <<<"$after" || fail "Enter was not sent on its own after the paste: [$after]"
[ "$(count "^(-S\t[^\t]*\t)?(switch-client|select-window|select-pane)\t")" = 0 ] || fail "the owner's tmux client was moved"
api GET /api/jira/sessions
[ "$(field '.auto_merge.current')" = '"AM-1"' ] || fail "current: $(field '.auto_merge.current')"
[ "$(field '.sessions[] | select(.key == "AM-1") | .merge.state')" = '"sent"' ] || fail "AM-1 merge: $(field '.sessions[] | select(.key == "AM-1") | .merge')"
ok "the prompt was pasted into ${PANES[0]} once, Enter sent separately, no client switched; current AM-1"

stage one-in-flight
sleep 35
[ "$(typed "${PANES[1]}")" = 0 ] || fail "AM-2 was typed into while AM-1 was out"
[ "$(typed "${PANES[0]}")" = 1 ] || fail "AM-1 was typed into $(typed "${PANES[0]}") times"
ok "35 s with AM-1 out: nothing else typed, AM-1 not typed again"

stage merged-then-next
merge_reply 0 $'JIRA-MERGE-RESULT: merged\n\nOn main, deployed to staging, verified there, ticket commented and moved to fixed (seeded).'
wait_q "$(state_of AM-1)" merged 75
[ "$(q "select merge_done_at is not null from jira_watch_issues where key = 'AM-1'")" = t ] || fail "AM-1 has no merge_done_at"
wait_q "$SENT" AM-2 75
api GET /api/jira/sessions
[ "$(field '.sessions[] | select(.key == "AM-1") | .merge.state')" = '"merged"' ] || fail "AM-1 merge: $(field '.sessions[] | select(.key == "AM-1") | .merge')"
[ "$(field '.sessions[] | select(.key == "AM-1") | .last_prompt_by')" = '"auto"' ] || fail "AM-1 last_prompt_by: $(field '.sessions[] | select(.key == "AM-1") | .last_prompt_by')"
[ "$(field '.auto_merge.current')" = '"AM-2"' ] || fail "current: $(field '.auto_merge.current')"
wait_typed "${PANES[1]}" 1
ok "AM-1 recorded merged with its time, typed by auto; then AM-2 (started by hand) was sent"

stage restart-keeps-waiting
"$V" restart "$RUN" >/dev/null || fail "verify.sh restart failed"
PORT="$(cat "$DIR/port")"
sleep 40
[ "$(typed "${PANES[1]}")" = 1 ] || fail "AM-2 was typed into $(typed "${PANES[1]}") times across the restart"
[ "$(q "$(state_of AM-2)")" = sent ] || fail "AM-2 is $(q "$(state_of AM-2)") after the restart"
api GET /api/jira/sessions
[ "$(field '.auto_merge.enabled')" = true ] || fail "the switch did not survive the restart: $(field '.auto_merge')"
[ "$(field '.auto_merge.current')" = '"AM-2"' ] || fail "current after restart: $(field '.auto_merge.current')"
ok "after a daemon restart the switch is still on and AM-2 is still waited for, never typed again"

stage failed-halts
merge_reply 1 $'JIRA-MERGE-RESULT: failed\n\nStep: deploy_staging. The job timed out; everything is left as it was (seeded).'
wait_q "$(state_of AM-2)" failed 75
[ "$(q "select coalesce(auto_merge_halted_key, '') from jira_watch_state where id = 1")" = AM-2 ] || fail "no halt stored for AM-2"
api GET /api/jira/sessions
[ "$(field '.auto_merge.halted.key')" = '"AM-2"' ] || fail "halted: $(field '.auto_merge.halted')"
[ "$(field '.auto_merge.halted.reason | length > 0')" = true ] || fail "the halt has no reason"
live 4 idle
sleep 35
[ "$(typed "${PANES[4]}")" = 0 ] || fail "AM-5 was typed into while the queue was halted"
ok "AM-2 recorded failed and the queue halted at AM-2; AM-5, ready meanwhile, was not typed into"

stage resume
api POST /api/jira/auto-merge/resume
[ "$CODE" = 200 ] || fail "resume answered $CODE"
[ "$(field '.auto_merge.halted')" = null ] || fail "resume answer: $BODY"
[ "$(q "$(state_of AM-2)")" = failed ] || fail "resume changed AM-2 to $(q "$(state_of AM-2)")"
wait_q "$SENT" AM-5 75
wait_typed "${PANES[4]}" 1
ok "resume cleared the halt only (AM-2 stays failed) and the queue went on to AM-5"

stage never-typed
[ "$(typed "${PANES[2]}")" = 0 ] || fail "AM-3 (blocked) was typed into"
[ "$(typed "${PANES[3]}")" = 0 ] || fail "AM-4 (no result line) was typed into"
[ "$(typed "${PANES[0]}")" = 1 ] || fail "AM-1 was typed into $(typed "${PANES[0]}") times"
[ "$(typed "${PANES[1]}")" = 1 ] || fail "AM-2 was typed into $(typed "${PANES[1]}") times"
ok "blocked AM-3 and unmarked AM-4 never typed into; AM-1 and AM-2 once each"

stage switch-off
api POST /api/jira/auto-merge '{"enabled":false}'
[ "$CODE" = 200 ] || fail "switching off answered $CODE"
[ "$(field '.auto_merge.enabled')" = false ] || fail "answer: $BODY"
[ "$(q "select auto_merge from jira_watch_state where id = 1")" = f ] || fail "the switch is not stored off"
[ "$(q "$(state_of AM-5)")" = sent ] || fail "switching off dropped AM-5's merge: $(q "$(state_of AM-5)")"
ok "switched off; the merge already out (AM-5) is still followed"

"$V" note "$RUN" "auto-merge journey PASS ($STAGES stages)"
echo "journey: PASS ($STAGES stages)"
```
**Impact:** new file under the skill; nothing sources it. It writes only into the run's database,
the run's `claude/sessions/`, and starts five `sleep` processes it kills
on exit.

### Step 8: Rewrite the jira-watch feature entry
**File:** `.claude/skills/verify-notesd/features/jira-watch.md` (whole file, 27 lines today)
**Change:** replace the file with the text below.
**Code:**
````markdown
# Jira watch and auto-merge

The watch opens real Claude Code sessions on a real model, so a throwaway daemon never runs it:
`verify.sh` pins `NOTESD_JIRA_WATCH=off`. It is proved by unit tests with a fake Jira, a fake store
and a fake tmux.

Auto-merge types `p` into ticket sessions, and a `p` there merges to main and deploys, so it is never
switched on against a real session or the live daemon. Its switch, its routes, the list's fields and
its queue are driven on a throwaway daemon whose tmux is the recording fake and whose ticket sessions
are seeded rows (`scripts/jira/auto-merge.sh`); every rule of the queue is also a unit test with fakes.

## Sub-features
- A new matching ticket opens one session, once; the backlog at first start opens nothing.
- Match: assigned to the owner, or `JIRA_WATCH_MATCH` on the summary, a label or a component.
- The first prompt carries the key and the address, never the ticket's text, names the `fix/<KEY>`
  branch, says merging, deploying and writing to Jira happen only after a later `p`, and asks for one
  `JIRA-SESSION-RESULT:` line (`ready-fix`, `ready-no-fix`, `blocked`) first in the final report.
- No tmux: the ticket waits. A failing window: three tries. Over the daily cap: the rest wait.
- Off by default; `on` without an address or a checkout refuses to start.

- `GET /api/jira/sessions` and the `/jira-sessions` pane: newest opened first, a session typed into
  moves to the top, running or closed, links to the ticket and the node, and a **Jira** link per row.
- `/fix-jira-ticket <KEY or address>` (`POST /api/jira/sessions`): the owner starts a ticket by
  hand. Same session as the watch's. A ticket that already has a session, from the watch or from an
  earlier start, opens nothing and the answer names that session; the watch skips a ticket started
  by hand, also when the start lands in the middle of a pass. Not counted against the daily cap.
- Each ticket session's node gets one note with the ticket's address, linked to it, once the node
  exists.

- **Auto-merge switch.** Stored in the database (`jira_watch_state.auto_merge`), off on a database
  never switched, unchanged by a daemon restart. `POST /api/jira/auto-merge` `{"enabled": bool}`
  answers 200 with the `auto_merge` object; 400 `invalid_body`; 403 from another machine or a
  foreign `Origin`, changing nothing.
- **The list's auto-merge fields.** Top level `auto_merge: {enabled, halted, current, queued}`;
  per session `report` (the result line of a reply that answers the last prompt, else null),
  `merge` (`sent`, `merged`, `comment-only`, `failed`, with times and detail) and `last_prompt_by`
  (`auto` when the queue typed last).
- **Ready.** Not busy, last reply answers the last prompt, exactly one `JIRA-SESSION-RESULT:` line
  saying `ready-fix` or `ready-no-fix`, never typed into by the queue. Watch or by hand alike.
- **Never typed into.** Busy, `blocked`, no result line or two different ones, typed into after the
  report, typed into by the queue before, opened before auto-merge existed.
- **The queue.** Oldest opened first; one in flight; the claim (`merge_state = 'sent'`) is written
  before the prompt is typed. A live session is typed into in place (paste, then a separate Enter;
  the owner's tmux client is never moved); a closed one is resumed with `JIRA_WATCH_PERMISSION_MODE`.
  Turning the switch on drains the sessions already waiting. Turning it off sends nothing new and
  follows the merge already out.
- **Outcomes.** The session's `JIRA-MERGE-RESULT:` line is recorded as `merged`, `comment-only` or
  `failed`, with the time. `failed`, an undeliverable prompt, a session closed without a result for
  5 minutes, idle without one for 20 minutes, or 3 hours without one: `failed` with the reason, and
  the queue halts until `POST /api/jira/auto-merge/resume`, which clears the halt only.
- **Restart.** A ticket `sent` when the daemon restarts is waited for, never typed into again.
- **The pane.** Header button `auto-merge: ON|OFF` (no model turn), ` · merging <KEY>`, ` · N
  waiting`; a red `queue halted at <KEY>: <reason>` line with **resume queue**; a glyph on the
  ticket's first line (`⇡` merged, `✎` comment-only, `✗` failed, `…` sent), no new line; `auto` in
  place of `you`. A daemon older than auto-merge: no switch, no glyph.

## How to get to it (user POV)
- `/jira-sessions` in any Claude Code session with the mod loaded; the switch is the header's second
  line. `/fix-jira-ticket ABC-123` starts a ticket by hand.
- The guide: `docs/guide/sessions.md`, "A session for every new Jira ticket" and "Auto-merge".

## Driving it with verify.sh
The watch is never driven. Auto-merge is, on a run started with the Jira settings set (the queue
starts only then), Claude pointed at a path that is not executable and session ingest off (the seeded
sessions must never reach a billed summary):

```sh
export JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD" NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off
V=.claude/skills/verify-notesd/scripts/verify.sh
$V up                                                       # prints RUN=<id>
.claude/skills/verify-notesd/scripts/jira/auto-merge.sh <RUN>   # about five minutes; last line: journey: PASS (14 stages)
$V down <RUN>
```

Its stages, each a check that can fail: the defaults (switch off, nothing queued, each session's
`report`); 35 s with the switch off types nothing; both routes refuse a foreign `Origin` (403);
a bad body is 400; switching on claims the oldest ready session; the prompt is pasted into that
session's fake pane once, starts with the line `p`, names `JIRA-MERGE-RESULT:`, Enter follows as its
own call, no client is switched; nothing else is typed while it is out; a seeded `merged` reply is
recorded and the next (started by hand) is sent; a daemon restart keeps the switch on and the merge
out, typed once; a seeded `failed` reply records `failed` and halts, and a session ready meanwhile
waits; resume clears the halt only and the queue goes on; blocked and unmarked sessions were never
typed into; switching off keeps following the merge out. Evidence: `evidence/LOG.md` (one line per
stage), the `api`, `exec` and `sql` files, and `$TMUX_FAKE/calls.log`.

## Proof
`npx vitest run tests/unit/jira` (the watch, `/fix-jira-ticket`, the routes, the markers, the
eligibility rule and the queue).
`claude plugin validate claude/mods/jira-sessions && claude plugin test claude/mods/jira-sessions`
for the pane.
`scripts/jira/auto-merge.sh <RUN>` (above) for the switch, the routes, the list's fields and the
queue on a running daemon.

## Gotchas
- Never press the pane's switch, or `POST /api/jira/auto-merge`, against the live daemon on 7317 to
  try a change: it types `p` into the owner's real ticket sessions.
- A run started from the main checkout reads the owner's `.env.local`, which sets the Jira settings,
  so the queue runs in that throwaway daemon too, and `claude` is the real one. Start a run for this
  entry with the four exports above, from the checkout under test, and never seed a run with a real
  session's id. The run's own database has the switch off and its tmux is the fake.
- `verify.sh restart` starts the daemon with the pinned environment on top of the caller's: the
  four exports above must still be set in the shell that restarts it.
- Seeded `cc_sessions` rows carry the current `prompts_version` and `replies_version`
  (`src/sessions/types.ts`) and a summary, or a backfill could rewrite their prompts and replies.
- A closed session's resume and the 5-minute and 3-hour limits are not in this script; the unit
  tests (`tests/unit/jira/autoMerge.test.ts`) cover them with a fake resumer and a fake clock.
- The queue looks every 30 s, so each step of the journey takes up to half a minute.
````
**Impact:** documentation; the entry's own journey is Step 7's script.

### Step 9: Update the feature-map row
**File:** `.claude/skills/verify-notesd/features/README.md:15`
**Change:** replace line 15 (the row whose File cell is `[jira-watch.md](jira-watch.md)`) with:
**Code:**
```markdown
| Jira watch: a new matching ticket opens a Claude Code session (off in every throwaway daemon; `NOTESD_JIRA_WATCH=off` is pinned); auto-merge: a switch and a queue that types `p` into ready ticket sessions one at a time | [jira-watch.md](jira-watch.md) | unit tests; the auto-merge switch, routes and queue on a throwaway daemon against the fake tmux and seeded sessions (`scripts/jira/auto-merge.sh`); never the real Jira, tmux or a real session |
```
**Impact:** none on checks (the docs check does not read `.claude/`).

### Step 10: Check, then run the proof
Run Verification below. If `npm run docs:check` reports anything in a file this phase does not own
(a stale `http-api.md`, an undescribed route), it is phase 1's: report it, do not hand-edit a
generated file.

## Principles applied

- Build the lever: the queue's behaviour on a running daemon is a rerunnable script (`scripts/jira/auto-merge.sh`, 14 stages that each can fail) instead of prose steps in the entry, so the verifier reruns it rather than trusting the text.
- Laziness protocol: the fake tmux is used as it is (the supervisor does no pane-list check), and the existing `jira-watch.md` entry is extended instead of adding a feature file.
- Prove it works: the phase is not done on `docs:check` alone; the proof runs the entry's journey against the daemon built from the set branch.
- Test behavior, not implementation: the script asserts only what can be observed from outside the daemon (HTTP answers, rows in the run's database, what reached the fake tmux); it does not grep log wording or call any module.

## Verification

**Build:** `npm run typecheck`
**Tests:** `npm test && npm run docs:check && claude plugin validate claude/mods/jira-sessions && claude plugin test claude/mods/jira-sessions`
**Proof:**
- Harness: `.claude/skills/verify-notesd` (`scripts/verify.sh`), plus the new `scripts/jira/auto-merge.sh`
- Feature-map entries: `features/jira-watch.md`
- Journeys:
  - **J1** · traces R5.2 — `cd /home/miftah/.worktrees/mcp-notes/jira-auto-merge && npm test; echo "exit=$?"; npm run docs:check; echo "exit=$?"` → passes when both print `exit=0` and the vitest summary shows `tests/unit/docs/reference.test.ts` with 5 passed (the routes described in `scripts/docs/httpRoutes.ts`, `http-api.md` current, links of README, CLAUDE.md and the guide unbroken)
  - **J2** · traces R5.2 — `cd /home/miftah/.worktrees/mcp-notes/jira-auto-merge && claude plugin validate claude/mods/jira-sessions && claude plugin test claude/mods/jira-sessions; echo "exit=$?"` → passes when it prints `exit=0` with no failed test
  - **J3** · traces R5.2 — `cd /home/miftah/.worktrees/mcp-notes/jira-auto-merge && ! grep -n "never make it merge, deploy or write to Jira" CLAUDE.md && grep -c "auto-merge queue" CLAUDE.md && grep -c "^### Auto-merge$" docs/guide/sessions.md && grep -c "JIRA-SESSION-RESULT: ready-fix" docs/guide/sessions.md && grep -c "auto-merge" claude/mods/jira-sessions/README.md && grep -c "/api/jira/auto-merge" scripts/docs/httpRoutes.ts && grep -c "scripts/jira/auto-merge.sh" .claude/skills/verify-notesd/features/jira-watch.md; echo "exit=$?"` → passes when the old sentence is absent from CLAUDE.md, every count printed is at least 1 and the last line is `exit=0`
  - **J4** · traces R5.2 — `cd /home/miftah/.worktrees/mcp-notes/jira-auto-merge && export JIRA_WATCH_BASE_URL=http://127.0.0.1:9 JIRA_WATCH_REPO_DIR="$PWD" NOTESD_CLAUDE_BIN=/nonexistent/claude NOTESD_SESSIONS=off && V=.claude/skills/verify-notesd/scripts/verify.sh && RUN=$($V up | sed -n 's/^RUN=//p') && .claude/skills/verify-notesd/scripts/jira/auto-merge.sh "$RUN"; echo "exit=$?"; $V down "$RUN"` (in one shell; run it in the background or with a 600000 ms timeout, it takes about five minutes) → passes when the script's last line is `journey: PASS (14 stages)`, `exit=0`, and `~/.local/state/notesd-verify/<RUN>/evidence/LOG.md` has 14 `auto-merge journey` ok lines
- Neighbor check: the units this entry names still pass on the landed code — `npx vitest run tests/unit/jira tests/unit/sessions` → passes when both suites pass
- Cost: none (no model call; `NOTESD_CLAUDE_BIN` is not executable, session ingest is off and embeddings are off in every verify run). Every journey runs from the worktree, never the main checkout, and never touches the live daemon, its switch or a real ticket session.
**Exit criteria:** CLAUDE.md, the sessions guide and the `jira-watch` entry describe what phases 1 to 3 built (checked against the landed code in Step 0); `npm test`, `npm run docs:check` and `claude plugin test claude/mods/jira-sessions` pass; `scripts/jira/auto-merge.sh` passes against a throwaway daemon built from the set branch; the live daemon was never restarted and its switch never touched.

## Handoffs

- **Phase 1 (R1, R4, R5.1):** the two new routes' `Guide:` links in `scripts/docs/httpRoutes.ts` should point at `../sessions.md#auto-merge`; this plan creates that heading (`### Auto-merge`). A link to `#a-session-for-every-new-jira-ticket` also still works.
- **Phase 3 (R2):** the mod README's new guide link should be `../../../docs/guide/sessions.md#auto-merge`. The guide's pane section quotes phase 3's strings (`auto-merge: ON|OFF`, ` · merging <KEY>`, ` · N waiting`, `queue halted at <KEY>: <reason>`, `resume queue`, `⇡ ✎ ✗ …`, `auto`); a change there needs the same change in Step 2's text.
- **Criteria owned by phases 1 and 2:** J4's stages also observe R1.1, R1.2, R1.3, R3.1, R3.2, R3.3, R3.4, R4.2, R4.3, R4.4 and R4.6 on a running daemon. This plan traces none of them; their owners' proofs stand. A verifier may cite J4's evidence for them.
- **R4.5 (resume of a closed session):** not in this script; phase 2 drives it on a throwaway daemon with the fake tmux (its J7) and in its unit tests.
- **verify.sh (no phase):** `up` does not pin `JIRA_WATCH_BASE_URL`/`JIRA_WATCH_REPO_DIR`, so a run started from the main checkout starts the queue inside the throwaway daemon (off, harmless). Pinning them empty in `verify.sh` would make that impossible but would also stop the auto-merge journey from starting the queue; left as is and written down as a gotcha.

## Rollback

Revert this phase's commit. It touches only Markdown and one new script; nothing in `src/`, `tests/`
or the database depends on it. The
docs check passes after the revert only if phases 1 to 3 are reverted too or their texts are fine
without this phase's guide (they are: the link checker ignores anchors).
