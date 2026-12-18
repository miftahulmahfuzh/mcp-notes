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
