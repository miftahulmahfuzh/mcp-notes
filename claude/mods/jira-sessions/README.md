# jira-sessions

`/jira-sessions` opens a side pane listing the Claude Code sessions opened for Jira tickets, by the
mcp-notes Jira watch or by hand: running or closed, newest first, each with a link to the ticket and
to the session's node on the wall, and a `go` button that switches tmux to a running session or
resumes a closed one in a new tmux window.

`/fix-jira-ticket <KEY or the ticket address>` starts a ticket's session by hand, the same one the
watch opens. If the ticket already has a session, nothing is started and the answer says which.

How they behave is in the sessions guide:
[the pane](../../../docs/guide/sessions.md#the-jira-sessions-pane),
[starting by hand](../../../docs/guide/sessions.md#start-a-ticket-by-hand).

```sh
claude plugin validate claude/mods/jira-sessions
claude plugin test claude/mods/jira-sessions
```

Option `wallUrl` (default `http://localhost:7317`) is the daemon's address.
