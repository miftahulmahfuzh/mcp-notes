# Jira watch

The watch opens real Claude Code sessions on a real model, so a throwaway daemon never runs it:
`verify.sh` pins `NOTESD_JIRA_WATCH=off`. It is proved by unit tests with a fake Jira, a fake store
and a fake tmux.

## Sub-features
- A new matching ticket opens one session, once; the backlog at first start opens nothing.
- Match: assigned to the owner, or `JIRA_WATCH_MATCH` on the summary, a label or a component.
- The first prompt carries the key and the address, never the ticket's text, and names the
  `fix/<KEY>` branch and where the session stops.
- No tmux: the ticket waits. A failing window: three tries. Over the daily cap: the rest wait.
- Off by default; `on` without an address or a checkout refuses to start.

- `GET /api/jira/sessions` and the `/jira-sessions` pane: newest opened first, a session the owner
  typed into moves to the top, running or closed, links to the ticket and the node, and a **Jira**
  link per row.
- `/fix-jira-ticket <KEY or address>` (`POST /api/jira/sessions`): the owner starts a ticket by
  hand. Same session as the watch's. A ticket that already has a session, from the watch or from an
  earlier start, opens nothing and the answer names that session; the watch skips a ticket started
  by hand, also when the start lands in the middle of a pass. Not counted against the daily cap.
- Each ticket session's node gets one note with the ticket's address, linked to it, once the node
  exists.

## Proof
`claude plugin test claude/mods/jira-sessions` for the pane.
`npx vitest run tests/unit/jira` (`watch.test.ts`, `manual.test.ts`, `api.test.ts`).
