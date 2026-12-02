# jira-sessions

`/jira-sessions` opens a side pane listing the Claude Code sessions the mcp-notes Jira watch opened
for tickets: running or closed, newest first, each with a link to the ticket and to the session's
node on the wall, and a button that switches tmux to a running session.

How it behaves is in [the sessions guide](../../../docs/guide/sessions.md#the-jira-sessions-pane).

```sh
claude plugin validate claude/mods/jira-sessions
claude plugin test claude/mods/jira-sessions
```

Option `wallUrl` (default `http://localhost:7317`) is the daemon's address.
