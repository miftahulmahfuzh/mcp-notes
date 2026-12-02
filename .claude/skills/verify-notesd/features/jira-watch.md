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
  typed into moves to the top, running or closed, links to the ticket and the node.

## Proof
`claude plugin test claude/mods/jira-sessions` for the pane.
`npx vitest run tests/unit/jira` (`tests/unit/jira/watch.test.ts`).
