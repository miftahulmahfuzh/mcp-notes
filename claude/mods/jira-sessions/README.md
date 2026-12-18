# jira-sessions

`/jira-sessions` opens a side pane listing the Claude Code sessions opened for Jira tickets, by the
mcp-notes Jira watch or by hand: running or closed, newest first, each with a link to the ticket and
to the session's node on the wall, and a `go` button that switches tmux to a running session or
resumes a closed one in a new tmux window.

`/fix-jira-ticket <KEY or the ticket address>` starts a ticket's session by hand, the same one the
watch opens. If the ticket already has a session, nothing is started and the answer says which.

When the notes daemon has the auto-merge queue, the pane's header has a second line: an
`auto-merge: ON` / `auto-merge: OFF` button that switches it (the daemon stores it; no model turn),
then ` · merging <KEY>` and ` · N waiting` while the queue works. After a failed merge a red
`queue halted at <KEY>: <reason>` line follows with a `resume queue` button; the failed ticket stays
failed and is never typed into again. A ticket the queue handled has a mark on its first line, right
after the dot: `⇡` merged, `✎` commented only, `✗` failed, `…` in flight; a row the queue typed into
last says `auto` where it would say `you`. A daemon without the queue draws none of this.

How they behave is in the sessions guide:
[the pane](../../../docs/guide/sessions.md#the-jira-sessions-pane),
[starting by hand](../../../docs/guide/sessions.md#start-a-ticket-by-hand),
[auto-merge](../../../docs/guide/sessions.md#auto-merge).

```sh
claude plugin validate claude/mods/jira-sessions
claude plugin test claude/mods/jira-sessions
```

Option `wallUrl` (default `http://localhost:7317`) is the daemon's address.
