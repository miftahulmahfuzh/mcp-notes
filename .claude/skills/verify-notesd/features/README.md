# notesd feature map

What notesd does, from the user's side, and what proves each feature works. One file per
feature. Most files have four sections: `Sub-features`, `How to get to it (user POV)`,
`Driving it with verify.sh`, `Gotchas`; the larger ones repeat them per phase or add sections. A plan's **Proof** section cites entries by file name.

| Feature | File | Surfaces |
| --- | --- | --- |
| Notes: create, edit, append, tags, revisions, soft delete | [notes.md](notes.md) | API, MCP, wall |
| Search and related notes | [search.md](search.md) | MCP, chat |
| Photos and files in notes | [images-files.md](images-files.md) | API upload, MCP, wall, inbox folder |
| Recycle bin (restore, delete forever) | [recycle-bin.md](recycle-bin.md) | API, wall |
| The wall: live updates, editor, sidebar and rail, views, tag filters, deep links, polling, static fallback | [wall.md](wall.md) | wall, API |
| Projects: Claude Code session graph | [projects.md](projects.md) | API, MCP, wall `/projects` |
| Jira watch: a new matching ticket opens a Claude Code session (off in every throwaway daemon; `NOTESD_JIRA_WATCH=off` is pinned); auto-merge: a switch and a queue that types `p` into ready ticket sessions one at a time | [jira-watch.md](jira-watch.md) | unit tests; the auto-merge switch, routes and queue on a throwaway daemon against the fake tmux and seeded sessions (`scripts/jira/auto-merge.sh`); never the real Jira, tmux or a real session |
| Reminders: `remind` tool, due reminders in a fresh Claude Code session's start context, the daemon's one-week seed | [reminders.md](reminders.md) | MCP, the SessionStart hook route, database |
| Chat bar and chat history | [chat.md](chat.md) | wall, API (billed) |
| Claude Code integration: the `/mcp` transport and its guard, the `/n` capture hook, pasted pictures, hook parent links, clickable ids (`note-links`, `/open`), the hook merge | [claude-code.md](claude-code.md) | MCP, the hook routes (curl), hook scripts, unit tests |
| Connectors: expense-tracking, run-insights and Seer, read-only, and the SQL guard | [connectors.md](connectors.md) | MCP, integration tests against the sibling repos' schemas |
| Seer Adversarial: reviewer, verdicts in Seer, toggle, budget, read API, MCP, SSE, wall | [adversary.md](adversary.md) | background job (`up --adversary`), Seer DB, API, MCP, SSE, wall |
| dword vocabulary (`/v`) and journal (`/j`) | [dword.md](dword.md) | MCP, Claude Code skills |
| Egress meter and quota breaker (`/api/debug/egress`, `NOTESD_EGRESS_METER`) | [egress.md](egress.md) | HTTP (loopback) |
| Movies: library sync, TMDB metadata, Play/Resume in VLC with progress, deleted vs watched, unmatched list, the Stream side (titles verified to stream here), the Download buttons, the Cache page and its Downloading view, the Stream health page (`direct_stream_health`), episode and season stories, `movies_*` tools | [movies.md](movies.md) | background sync (`up --movies`), API, MCP, fake VLC, wall `/movies` |
| Direct streaming: provider registry and health, play, sessions, the stream pass-through (`/api/stream/*`), the daily provider canary, torrent downloads and their file route (`--torrent`), downloads asked for (`/api/stream/downloads`), seek previews on the player's timeline, the play log (`stream_play_log`), the soak screen (`screen: "soak"`, a second hidden Chrome for the torrent soak) | [direct-streaming.md](direct-streaming.md) | API, fake resolver and fixture stream host (`up --direct-stream`), database, loopback torrent seeder (`up --torrent`) |
| Streaming sites (pahe, idlix, lk21, flicksy, dramacool), the site fallback, the direct-stream resolver | [streaming.md](streaming.md) | MCP (`streaming_off` on a throwaway daemon), unit tests, live CLI |
| The local database, the one-time copy from Neon, the loopback bind guard | [database.md](database.md) | integration and unit tests only (a throwaway daemon's database is never imported into) |

Add an entry when a change ships a new user-facing feature; fix an entry when the app's behavior
changed on purpose. A journey that fails because the app is broken is a product bug: report it,
do not edit the entry to match.
