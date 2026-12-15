# Configuration

Every environment variable the code reads. `npm test` fails when the code reads one that has no row
here, or when a row names one nothing reads (`scripts/docs/reference.ts` scans `src/`, `claude/`,
`scripts/` and the two root configs; names that are not settings, such as `HOME` and `PATH`, are
listed with a reason in `scripts/docs/envVars.ts`).

The daemon reads `.env.local` at the root of the checkout it runs from, then the process
environment, and the process environment wins. Settings are read once at start unless a row says
otherwise, so after a change run `systemctl --user restart notesd`. A bad value (a port out of
range, a relative path where an absolute one is needed, `CHAT_BRAIN=glm` without the `LLM_*` keys)
stops the daemon at start with a `ConfigError` that names the variable. Switches take `on` / `off`
(also `1` / `0`, `true` / `false`, `yes` / `no`).

The systemd unit sets only `NOTES_DATA_DIR`, `NOTESD_CLAUDE_BIN`, `HOME`, `PATH` and
`NODE_ENV`; everything else belongs in `.env.local`. Secrets are never written into the unit.

## Core

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | required | The Postgres notesd runs on. `scripts/install.sh` points `DATABASE_URL` at a Postgres on this machine (the Docker container `mcp-notes-pg`, 127.0.0.1:55437, database `mcp_notes`); a URL of that kind named in `.env.local` is waited for and migrated at every start. A `DATABASE_URL` exported in the real environment wins outright and is neither waited for nor migrated (tests, a throwaway daemon). Two Neon hosts are still understood: the daemon takes the pooled one and `npm run db:migrate` the direct one, chosen by host name (`-pooler`), not by which key holds it. A URL that is not a Neon host goes through `node-postgres`. See [architecture.md](../architecture.md#the-local-database). |
| `IMPORT_DATABASE_URL` | unset | The old shared (Neon) database, read once: the daemon stages its tables into the local database as soon as it answers (asked at start, then hourly), merges them at its next start and never asks it again. `scripts/install.sh` moves the Neon address here when it switches `DATABASE_URL` to the local Postgres. Read from `.env.local` only when `DATABASE_URL` also comes from there. See [architecture.md](../architecture.md#the-one-time-copy). It is also the hosted database `npm run movies:push` and `npm run movies:pull` carry the movie data through ([architecture.md](../architecture.md#carrying-the-movie-data-to-the-other-machine)). |
| `NOTESD_PORT` | `7317` | HTTP port. The MCP instructions give Claude `http://localhost:<port>` as the wall URL, and the hooks post to it. `scripts/install.sh` registers the MCP server and checks health on 7317 only. `0` means any free port (tests). |
| `NOTESD_HOST` | `127.0.0.1` | Not a setting: any other value stops the daemon. notesd has no authentication and binds loopback only. |
| `NOTES_DATA_DIR` | `~/mcp-notes-data` | Photos, files, derived images, the inbox, handoff files and the VLC health log. The layout is in [architecture.md](../architecture.md#on-disk). Also read by `scripts/install.sh`, which writes it into the unit. |
| `NOTESD_EXPLORER_BIN` | `explorer.exe` on `PATH`, else `/mnt/c/Windows/explorer.exe` | The Windows Explorer that "open file location" starts. The unit's `PATH` has no `/mnt/c`, so the fallback is what normally runs. A wrong value turns the feature off. |
| `NOTESD_EGRESS_METER` | on | `off` disables the query meter (`GET /api/debug/egress`, the hourly `[notesd] egress` log line) and the Neon quota breaker. Read from the process environment only. |

## Chat

The chat bar is described in [chat.md](../chat.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHAT_BRAIN` | `claude` | `claude` or `glm`. `glm` runs the chat bar on GLM only and needs the three `LLM_*` keys. |
| `CHAT_MAX_TURNS` | `24` | Agent turn cap per chat message. |
| `CHAT_TIMEOUT_MS` | `180000` | Wall clock per chat message; the run is aborted after it. |
| `NOTESD_CLAUDE_BIN` | `claude` | The Claude Code executable every Claude run starts: the chat bar, session summaries, the Seer Adversarial reviewer, the movie title fallback, and resume from the wall. A bare name is looked up on `PATH`. The unit sets it to the real path of `claude`; to change it re-run `CLAUDE_BIN=/path/to/claude scripts/install.sh`. |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | unset | The GLM endpoint (z.ai), key and model. All three set: a Claude run that fails on a usage limit or the login before any text is retried once on GLM. Unset: no fallback. |

## Search and embeddings

| Variable | Default | Meaning |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | unset | OpenRouter key for note, photo, session and reply embeddings. Unset: notes save as usual, `search` is full text only and says so in `fallback`, `related` answers only for notes that already have a vector, and `similar_images` cannot compare pictures. See [search.md](../search.md). |

## Connectors

Read on every call, from the process environment and then `.env.local`, so a change needs no
restart. See [connectors.md](../connectors.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `EXPENSE_TRACKING_DIR` | `~/expense-tracking` | The expense-tracking repo. Its `.env.local` gives the database the `expenses_*` tools read. |
| `RUN_INSIGHTS_DIR` | `~/run-insights` | The run-insights repo, for the `runs_*` tools. |
| `SEER_DIR` | `~/seer` | The Seer repo, for the `seer_*` tools, the Seer Adversarial reviewer and its nightly dispatch. |
| `DAILY_WORDS_DIR` | `~/daily-words` | The daily-words repo, for the `dword_*` tools. |
| `CONNECTOR_TIMEOUT_MS` | `10000` | Statement timeout per connector query, 100 to 300000. A value outside that range is ignored. |
| `DWORD_USER_EMAIL` | unset | The owner's `users.email` in daily-words, resolved to a user id on every call of a curated dword tool. Unset or no matching row: all five (`dword_vocab_lookup`, `dword_vocab_add`, `dword_journal_find_similar`, `dword_journal_add`, `dword_journal_set_source`) refuse and write nothing; `dword_schema` and `dword_sql` still work. Read from `.env.local` on every call, so a change needs no restart. |

## Sessions

The project session graph is described in [sessions.md](../sessions.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_SESSIONS` | on | `off` stops this daemon reading Claude Code transcripts and summarizing sessions. The graph then shows only what is already in the database. |
| `CLAUDE_HOME` | `~/.claude` | Where Claude Code keeps `projects/` (transcripts), `sessions/` (which sessions are running) and `jobs/` (background jobs). Read, never written. |
| `NOTES_WORKTREES_DIR` | `~/.worktrees` | Root of the `<repo>/<slug>` worktrees. A session run in one is filed under its repo, even after the worktree is deleted. |
| `NOTESD_SWARM_SCRIPT` | `skills/swarm/swarm.py` under `CLAUDE_HOME` | The swarm script asked whether an orchestrator still has phases to do (the "unfinished" badge). Missing file: no badge. |
| `NOTESD_TMUX_BIN` | `tmux` | The tmux binary that resume from the wall runs. Read from the process environment only. |
| `NOTESD_TMUX_SOCKET` | unset | A tmux socket path for resume (`tmux -S`). Unset: the default socket, which the systemd user unit reaches. Read from the process environment only. |
| `CC_PARENT_SESSION` | set by the spawner | Not for `.env.local`. The session id of the session that starts a child, put in the child's environment by "Spawn fresh" and by the swarm script. The notes-session hook reads it and reports the parent, which links the two with source `env`. |

## Jira watch

The watch is described in [sessions.md](../sessions.md#a-session-for-every-new-jira-ticket). It is off unless turned on.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_JIRA_WATCH` | off | `on` watches Jira and opens a Claude Code session in tmux for each new matching ticket. Needs the next two. Anything a test or the throwaway daemon starts keeps it off. With it off, `/fix-jira-ticket` still starts a ticket you name when the next two are set. |
| `JIRA_WATCH_BASE_URL` | none | The Jira address, such as `https://jira.example.com`. Jira Server or Data Center (REST `api/2`). |
| `JIRA_WATCH_REPO_DIR` | none | Absolute path of the checkout a ticket's session starts in. Its project on `/projects` is where the sessions show. |
| `JIRA_WATCH_JQL` | unresolved bugs of the last 30 days that are assigned to you | The candidates Jira is asked for at each pass. `ORDER BY created DESC` is added. Keep a `created >=` bound: at most 500 candidates are read. |
| `JIRA_WATCH_MATCH` | none | Case-insensitive regular expression, such as `my[\s_-]*product`. A candidate counts when it is assigned to you, or this matches its summary, a label or a component. Unset: only tickets assigned to you count. To use it, widen `JIRA_WATCH_JQL` too, since Jira is asked first. |
| `JIRA_WATCH_CREDENTIALS_FILE` | the `issue-ticket-reader` skill's file, then the `confluence-reader` skill's | A `KEY=VALUE` file holding `JIRA_PAT`, or `JIRA_USER` and `JIRA_PASS` (the `CONFLUENCE_*` names work too). Read at every pass and never logged. |
| `JIRA_WATCH_MODEL` | `claude-fable-5-2` | The model of a ticket's session. |
| `JIRA_WATCH_PERMISSION_MODE` | `auto` | Claude Code's permission mode for a ticket's session. `auto` keeps the permission classifier between a ticket's text and the shell. |
| `JIRA_WATCH_POLL_MS` | `120000` | Pause between passes, at least 30000. |
| `JIRA_WATCH_DAILY_CAP` | `5` | Sessions the watch opens in any 24 hours. Tickets over the cap wait and open later. A session you start with `/fix-jira-ticket` does not count. |

## Seer Adversarial

The reviewer is described in [adversary.md](../adversary.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_ADVERSARY` | on | `off` stops the reviewer on this machine: no reviews, no `paused` marks, no leases. The ON/OFF toggle on `/adversary` is a different switch, kept in this machine's database. |
| `ADVERSARY_DAILY_CAP` | `15` | Deep reviews (one per stock) per WIB day, counted on this machine. A pick over the cap is left unreviewed and logged as `skipped_budget`. |
| `ADVERSARY_GATHER_MODEL` | `sonnet` | Claude model alias or id for the gathering stage (news, filings, prices). |
| `ADVERSARY_VERDICT_MODEL` | `opus` | Claude model alias or id that writes the verdict. Its exact id is stored on every verdict. |
| `ADVERSARY_GATHER_MAX_TURNS` | `20` | Turn cap of the gathering stage for one stock. A stock that runs out is judged on what was gathered. |
| `ADVERSARY_STOCK_TIMEOUT_MS` | `420000` | Wall clock for one stock, both stages together. A stock that times out gets no verdict. |
| `ADVERSARY_POLL_MS` | `600000` | Pause between automatic review passes. "Review now" starts a pass at once. |
| `NOTESD_SEER_DISPATCH` | on | Each automatic pass starts Seer's GitHub nightly (`gh workflow run`) once it is due and none has succeeded, because GitHub's own cron fires after the US open. Needs `gh` logged in on this machine; a no-op without it. `off` leaves the nightly to GitHub's cron. |
| `NOTESD_GH_BIN` | `gh` on `PATH`, then `~/.local/bin`, `/usr/local/bin`, `/usr/bin` | The `gh` binary the dispatch runs. Read from the process environment only. |

## Movies and VLC

The library and playback are described in [movies.md](../movies.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_MOVIES` | on | `off` stops the Movies library on this machine: no scan, no TMDB call, no VLC, and every `/api/movies` route answers 503 `movies_off`. |
| `NOTESD_MOVIES_ROOTS` | unset | The folders scanned for films and series: absolute paths separated by `:`, searched recursively. Spaces are fine. Unset: nothing is scanned, but the library, playback and the routes still work. |
| `NOTESD_MOVIES_DONE_DIRS` | `Done` | Folder names (not paths) separated by `:`, any case. A file found in or moved into one, at any depth below a root, counts as finished. |
| `NOTESD_MOVIES_SCAN_MS` | `120000` | Pause between library passes. The folders are polled, never watched: `/mnt/c` sends WSL no file events. |
| `NOTESD_MOVIES_MIN_SECONDS` | `900` | Videos shorter than this go to the unmatched list as `too_short`, without a TMDB lookup. |
| `NOTESD_MOVIES_STORY_MODEL` | `sonnet` | Claude model that writes a story when you press a book icon: an episode's, or a season's from its row, with WebSearch as its one tool, from published recaps; an episode no recap covers is written from its dialogue instead, and a season never is. One run per story, and the story is kept. `off`: no story is written; stored ones still open. The same model, with WebSearch, collates what a genre means for a title when you click the genre on its page (once per title and genre); `off` stops that too. See [What a title says](../streaming.md#what-a-title-says-its-story). |
| `NOTESD_MOVIES_FALLBACK_MODEL` | `haiku` | Claude model asked for a title and year when a file name has no confident TMDB match: one short call per such file. `off`: no fallback. |
| `TMDB_API_READ_ACCESS_TOKEN` | unset | TMDB v4 read access token, sent as a Bearer header. Preferred. |
| `TMDB_API_KEY` | unset | TMDB v3 API key, used only when there is no token. With neither, files are registered but all unmatched as `no_tmdb_credentials`. |
| `TMDB_API_BASE` | `https://api.themoviedb.org/3` | TMDB API root. Tests and `verify.sh up --movies` point it at a fake. |
| `TMDB_IMAGE_BASE` | `https://image.tmdb.org/t/p` | Where poster URLs point. Posters are linked, never stored. |
| `NOTESD_FFPROBE_BIN` | `ffprobe` | Reads each video's duration. |
| `NOTESD_VLC_BIN` | `/mnt/c/Program Files/VideoLAN/VLC/vlc.exe` | The Windows VLC that Play starts. |
| `NOTESD_VLC_HTTP_PORT` | `47318` | First port of the HTTP interface notesd turns on in a VLC it starts (Windows loopback, a new password each launch). |
| `NOTESD_VLC_POLL_MS` | `5000` | How often a playing VLC's position is read into its play event. |
| `NOTESD_VLC_INI` | unset | Absolute path of VLC's `vlc-qt-interface.ini`, read on every pass for its recent files list, so films opened from Explorer count too. Unset: only plays started from notesd are recorded. |
| `NOTESD_VLC_HEALTH_MS` | `30000` | How often every `vlc.exe` is sampled into the health log. `0` turns the log, crash incidents and hang detection off; 1 to 4999 is rejected. |
| `NOTESD_VLC_EXTRA_ARGS` | unset | Extra `vlc.exe` arguments for every VLC notesd starts, split on whitespace, for example `--avcodec-hw=none`. `--http-*`, `--extraintf`, `--intf` and `-I` are rejected. |
| `NOTESD_CURL_EXE` | `/mnt/c/Windows/System32/curl.exe` | The Windows `curl.exe` that reads VLC's status. WSL's NAT networking cannot reach Windows loopback, so the request is made from the Windows side. |
| `NOTESD_TASKLIST_EXE` | `/mnt/c/Windows/System32/tasklist.exe` | The Windows tasklist the health log runs each interval. Missing: the health log is off. Read from the process environment only. |
| `NOTESD_POWERSHELL_EXE` | `/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe` | Reads each `vlc.exe`'s memory and handles and the Windows events for a crash incident, and puts a VLC that notesd starts in front. Missing: thinner samples, and VLC opens behind the window in use. Read from the process environment only. |

## Streaming sites

The `/pahe`, `/idlix`, `/lk21`, `/flicksy` and `/dramacool` skills and the streaming tools are described in [streaming.md](../streaming.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_STREAMING` | on | `off` turns the `streaming_find` and `streaming_play` tools off on this machine: both answer `streaming_off` and no script is run. The skills are not affected. |
| `IDLIX_ORIGIN` | `https://z3.idlixku.com` | The address of idlix, read by `claude/streaming/sites/idlix.mjs` (the `/idlix` skill and the streaming tools). Set it when the site has moved to another host: in the shell for the skill, in the unit's environment for the daemon. See [streaming.md](../streaming.md). idlix moves between numbered hosts (`z2`, `z3`) and the old one forwards to the new: the scripts follow such a move by themselves, so this is only where the site is first looked for. |
| `LK21_ORIGIN` | `https://tv12.lk21official.cc` | The same for lk21, read by `claude/streaming/sites/lk21.mjs`. |
| `FLICKSY_ORIGIN` | `https://flicksy.pro` | The same for flicksy, read by `claude/streaming/sites/flicksy.mjs`. |
| `DRAMACOOL_ORIGIN` | `https://dramacool9.com.ro` | The same for dramacool, read by `claude/streaming/sites/dramacool.mjs`. |
| `NOTESD_STREAM_WARP` | on | `off` stops notesd from switching Cloudflare WARP by itself. Otherwise: when a streaming site does not answer and WARP is installed on the Windows side, the streaming command switches it the other way round (on when it was off, off when it was on), asks the site once more and, when that worked, leaves WARP that way and says so (`warp` in its answer); when it did not, WARP is put back. And a torrent play that found no peer at all on the office network (SSID `Employee`) with WARP off switches WARP on and asks once more, leaving it on only when that played (an attempt `WARP` says which); see [streaming.md](../streaming.md#cloudflare-warp-for-torrents). A torrent download the owner asked for does the same before it goes on to the cloud, and holds WARP on while its torrent is in the swarm; WARP goes back off when the download is done, paused, failed or cancelled, unless a torrent play or another download still holds it (a torrent playing on screen keeps it on). The owner's own switch (the `warp` tool, `/warp`) works either way. WARP carries the whole laptop's traffic while it is on. Every `verify.sh` daemon sets it `off`. |

## Direct streaming

Films played straight from a provider's stream host through the daemon, described in
[streaming.md](../streaming.md#direct-streaming). It needs `NOTESD_MOVIES` on.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_DIRECT_STREAM` | on | `off` turns direct streaming off on this machine: the provider seed is not loaded, every `/api/stream/*` route answers 503 `direct_stream_off` and the resolver never runs, so no Chrome tab is opened for it. It is off too whenever `NOTESD_MOVIES=off`. |
| `NOTESD_STREAM_FRESH_DAYS` | `7` | How many days a stream source verified on this machine counts as playable. |
| `NOTESD_DIRECT_STREAM_CLI` | `claude/streaming/direct/cli.mjs` in this checkout | Absolute path of the resolver the daemon runs as `node <path>`. `verify.sh up --direct-stream` points it at a fake; a relative path is rejected. |
| `NOTESD_ANIME_MAP_URL` | `https://api.ani.zip` | The public index asked for a Japanese title's AniList id and episode numbers, which the anime embeds are keyed by. One plain request per title, kept for 6 hours. `off`: no lookup, and an anime resolves through the ordinary providers. See [streaming.md](../streaming.md#anime). |
| `NOTESD_STREAM_PICTURE_MODEL` | `haiku` | The model that looks at two frames of a stream before a provider's first play of a title and says whether it is a proper copy, a cinema recording or carries a burned-in advert; a rejected stream is passed over for the next provider. One call per title and provider on the owner's login, kept in `<data dir>/movies/stream-pictures.json`. `off`: no stream is looked at. See [streaming.md](../streaming.md#the-picture-check). |
| `NOTESD_STREAM_AHEAD` | on | While an episode of a series is watched in the player, the next one is downloaded to this machine: a cloud play into the stream cache, a torrent play from a torrent. `off`: nothing is fetched ahead. See [streaming](../streaming.md#the-next-episode-fetched-ahead). |
| `NOTESD_STREAM_DOWNLOADS` | on | Downloads the owner asks for: one film or episode at a time, kept on this machine until it is deleted on the Cache page (neither the torrent age prune nor `NOTESD_TORRENT_BUDGET_GB` deletes it). With no source named, a 1080p torrent with live seeds first, then a cloud source at 1080p or lower, then a torrent below 1080p, on every network: on the office network (SSID `Employee`) a torrent that reaches no peer at all is asked once more through Cloudflare WARP (see `NOTESD_STREAM_WARP`) before the next source. A torrent download pauses while a torrent plays on screen, and a restart carries every unfinished download on. It needs `NOTESD_TORRENT` or the stream cache. `off`: nothing is downloaded and what was queued waits. See [streaming.md](../streaming.md#downloading-a-title). |
| `NOTESD_STREAM_DOWNLOAD_SSID` | unset | The Wi-Fi network a download takes this machine to be on, for the office rule (SSID `Employee`: a torrent that reaches no peer at all is asked once more through Cloudflare WARP). Unset: read from Cloudflare WARP's status, at most once a minute. Set: that value is the network and no SSID is read (WARP's own state is still read when a download would switch it). Every `verify.sh` daemon sets it to `verify-home`. |
| `NOTESD_TRENDING` | on | Once a day the torrent indexes' most seeded films and series that you have not seen are listed under the Stream side's grid as "Trending on torrents". `off`: no index is asked and the section says it is off. It also needs `NOTESD_MOVIES`, `NOTESD_DIRECT_STREAM`, `NOTESD_TORRENT` and a TMDB credential. See [movies.md](../movies.md#trending-on-torrents). |
| `NOTESD_TRENDING_SIZE` | `100` | Films, and series, on the trending list. |
| `NOTESD_STREAM_AUDIO_CHECK` | on | Before a cloud provider's first play of a foreign-language title, ~30 s of its audio goes through Whisper to hear which language is actually spoken, and a provider serving a dub is passed over for one that serves the original; the verdict is kept per title and provider in `<data dir>/movies/stream-audio.json`. Runs only when Whisper is installed and the title's original language is known and is not English; a dub still plays when nothing else does. A torrent whose file tags no audio language is heard too, behind the play, for any known original language (English included), and what was heard is kept per info hash. `off`: no cloud stream's or torrent's audio is heard. See [streaming.md](../streaming.md#the-audio-language-check). |
| `NOTESD_FFMPEG_BIN` | `ffmpeg` | The one `ffmpeg`. It reads those frames from the stream (without it every picture is `unsure`, which plays), and the torrent source runs it for the remux, the subtitle extraction and Whisper's audio cuts. A bare name is looked up on `PATH`. (`ffprobe` is the existing `NOTESD_FFPROBE_BIN`.) |
| `NOTESD_STREAM_CANARY` | on | A few minutes after start and once a day, every cloud provider is asked for one known film in a tab out of sight (no sound, no play), only to keep its health on this machine current. Nothing is asked while something plays. `off`: never. |
| `NOTESD_STREAM_CACHE_DIR` | `<NOTES_DATA_DIR>/movies/stream-cache` | Absolute path of the folder where this machine keeps its stream caches, one folder per cache id. The other machine keeps its own; a relative path is rejected. See [streaming.md](../streaming.md#caching-a-film-or-an-episode). |
| `NOTESD_STREAM_PREVIEWS` | on | Seek previews: the frames the player shows over its timeline. Sprite sheets are made in the background from the part of a film that is on this machine (the stream cache it plays from, or a torrent's file or remux), one `ffmpeg` (`NOTESD_FFMPEG_BIN`) at a time at the lowest CPU priority, the film on screen first, and kept beside the video, counted in its size on disk and deleted with it. A sheet ffmpeg fails is tried three times per run, and nothing of it is kept. `off`: nothing is made and the player shows the time alone. See [Seek previews](../streaming.md#seek-previews). |
| `NOTESD_SOAK_SCREEN` | on | The soak screen: a torrent play asked with `screen: "soak"` (`POST /api/stream/play`, the torrent soak's driver) opens in a second Chrome notesd starts itself out of sight, never in the streaming Chrome, and never counts as the stream on screen: it writes no play or watch state, is never listed as starting nor keeps the daemon busy, pauses no download and fetches no next episode; only the title's torrent channel is recorded once its page plays. One soak session at a time. `off`: a soak play answers 503 `soak_off` and starts nothing. See [streaming.md](../streaming.md). |

## Torrents

A torrent is a source direct streaming downloads from a swarm, described in
[streaming.md](../streaming.md#torrents). It needs direct streaming on.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NOTESD_TORRENT` | on | `off` turns torrents off on this machine: nothing is built, no swarm is joined, and every `/api/stream/torrent` route answers 503 `torrent_off`. |
| `NOTESD_TORRENT_DIR` | `<NOTES_DATA_DIR>/movies/torrents` | Absolute path of the folder where this machine keeps its torrent downloads, one folder per info hash. The other machine keeps its own; a relative path is rejected. |
| `NOTESD_TORRENT_UPLOAD_KBPS` | 100 | The upload cap in kB/s (1 kB = 1000 bytes), all torrents together. A torrent client uploads to its peers while it downloads; this keeps that small. |
| `NOTESD_TORRENT_KEEP_DAYS` | 7 | A download not played for this many days is deleted with its files. |
| `NOTESD_TORRENT_BUDGET_GB` | 40 | The torrent folder (downloads, their remuxes and cue files) is kept under this many GiB: at start, every 6 h and after a download finishes, whole torrents are deleted, those of titles marked Watched or Not interested first, then never-played ones, then the least recently played, until it is. A torrent in use is never deleted; one played or finished in the last 24 h only when nothing else is left. See [streaming.md](../streaming.md#the-torrent-engine-and-its-file-route). |
| `NOTESD_TORRENT_SUBTITLE_WAIT_MS` | 1500 | How long a torrent play may wait for its subtitle before the film starts without one; the search then goes on behind the play and the player adds the track when it arrives. See [streaming.md](../streaming.md#subtitles-for-a-torrent). |
| `NOTESD_TORRENT_DISCOVERY` | on | `off`: no DHT and no trackers, so peers come only from `NOTESD_TORRENT_PEERS`. `verify.sh up --torrent` sets it with a loopback seeder. |
| `NOTESD_TORRENT_PEERS` | unset | `host:port` addresses, separated by `,`, added as a peer to every torrent. For the verify harness's loopback seeder; empty in normal use. |
| `NOTESD_TORRENT_TRACKER_LISTS` | on | A minute after the daemon starts, and once a day after that, the public tracker lists ngosang `trackers_best` and newtrackon `stable` are read (one plain request each, saying it is notesd). Each UDP tracker on them that this machine does not hold yet is asked for a BEP 15 connect only (no torrent named, nothing announced, no peer contacted), and up to 20 that answer are kept in `<NOTESD_TORRENT_DIR>/tracker-lists.json` and added to every torrent opened and every tracker scrape, after the torrent's own trackers and the tracker book's. A list that cannot be read, or a day no tracker answers, keeps the trackers kept before; a play never waits for it. `off`: no list is read and none of its trackers is used. `NOTESD_TORRENT_DISCOVERY=off` does the same. Every `verify.sh` daemon sets it `off`. See [streaming.md](../streaming.md#public-tracker-lists). |
| `NOTESD_TORRENT_MIN_SEEDS` | the finder's own | A torrent with fewer seeds than this is never picked. See [streaming.md](../streaming.md#playing-from-a-torrent). |
| `NOTESD_TORRENT_MAX_GB` | the finder's own | A release bigger than this many GiB is left out. |
| `NOTESD_TORRENT_TORRENTIO_URL` | the finder's own (Torrentio) | Address of the Torrentio index; `off` never asks it. `verify.sh up --torrent` points it at a fake. |
| `NOTESD_TORRENT_APIBAY_URL` | the finder's own (apibay) | Address of the apibay index; `off` never asks it. |
| `NOTESD_TORRENT_EZTV_URL` | the finder's own (EZTV) | Address of the EZTV index (series only); `off` never asks it. |
| `NOTESD_TORRENT_TORRENTSDB_URL` | the finder's own (TorrentsDB) | Address of the TorrentsDB Stremio add-on, asked by IMDb id for every film and episode beside Torrentio; it lists sites Torrentio does not. `off` never asks it. `verify.sh` sets it `off`. |
| `NOTESD_TORRENT_PEERFLIX_URL` | the finder's own (Peerflix) | Address of the Peerflix Stremio add-on, asked only for a title whose original language is Spanish (it lists Spanish releases, nearly all dubs). `off` never asks it. `verify.sh` sets it `off`. |
| `NOTESD_TORRENT_KNABEN_URL` | the finder's own (Knaben, `https://api.knaben.org/v1`) | Address of the Knaben index, asked by title (a film by title and year, an episode by title and `SxxEyy`) with one JSON POST; `off` never asks it. `verify.sh` sets it `off`. See [streaming.md](../streaming.md#playing-from-a-torrent). |
| `NOTESD_TORRENT_BITSEARCH_URL` | the finder's own (Bitsearch, `https://bitsearch.to/api/v1`) | Address of the Bitsearch index, asked by title the same way; `off` never asks it. |
| `NOTESD_TORRENT_TORRENTSCSV_URL` | the finder's own (torrents-csv, `https://torrents-csv.com/service`) | Address of the torrents-csv index, asked by title the same way; `off` never asks it. |
| `NOTESD_TORRENT_1337X_ORIGIN` | `https://1337x.la` | The address of 1337x, which the torrent finder asks through the streaming Chrome when the JSON indexes have nothing usable. Scheme and host only. `off`: 1337x is never asked. See [streaming.md](../streaming.md). |
| `NOTESD_TORRENT_EXT_ORIGIN` | `https://ext.to` | The address of ext.to, asked the same way and at the same time. Scheme and host only. `off`: ext.to is never asked. |
| `NOTESD_TORRENT_RUTRACKER_ORIGIN` | `https://rutracker.net` | The address of RuTracker, asked the same way and at the same time, once the owner has logged in there by hand (`cli.mjs rutracker gate`). The default is the mirror this network reaches. Scheme and host only. `off`: RuTracker is never asked. |
| `NOTESD_TORRENT_SITES_CLI` | `claude/streaming/torrent/cli.mjs` in this checkout | Absolute path of the torrent sites script the daemon runs as `node <path>`. `verify.sh up --direct-stream` points it at a fake; a relative path is rejected. |
| `NOTESD_TORRENT_REMUX` | on | `off`: a torrent file Chrome cannot play as is (an MKV, AC3/E-AC3/DTS sound, HEVC) is `unplayable` and the next torrent is tried, instead of playing an ffmpeg remux of it. See [streaming.md](../streaming.md#the-remux-for-files-chrome-cannot-play). |
| `NOTESD_TORRENT_SUBTITLE_URL` | `https://opensubtitles-v3.strem.io` | The subtitle service asked for an English subtitle when a torrent holds no subtitle file (Stremio's OpenSubtitles add-on; no key). One plain request by the file's OpenSubtitles hash, then one by the IMDb id, each saying it is notesd. `off`: never asked; a cloud provider's subtitle is tried next. A cloud stream with no English subtitle asks it too, by the IMDb id ([streaming.md](../streaming.md#a-stream-with-no-english-subtitle)). See [streaming.md](../streaming.md#subtitles-for-a-torrent). |
| `WYZIE_API_KEY` | unset | A Wyzie Subs key (a secret, kept in `.env.local`). Set: Wyzie is asked for the English subtitle before the add-on above, for at most 12 s. Unset or blank: Wyzie is never asked. It applies to every stream session: a torrent's subtitle service tier, and a cloud stream with no English subtitle. The key is never logged or written into a play's attempts or a kept file. |
| `NOTESD_TORRENT_WYZIE_URL` | `https://sub.wyzie.io` | Where Wyzie Subs and Wyzie Synced are asked when `WYZIE_API_KEY` is set. `off`: never asked, key or not. |
| `NOTESD_TORRENT_WYZIE_SYNC` | on (with `WYZIE_API_KEY`) | Wyzie Synced: a stream session's subtitle that came from outside the stream (a torrent's subtitle-service or borrowed file, a cloud stream's outside file) is re-timed against the film's audio behind the play, and the open page takes the synced file. It needs a Wyzie Pro key (60 requests per successful sync) and Whisper's Python (`NOTESD_TORRENT_WHISPER_PYTHON`, whether or not the Whisper tier is on) for the speech detector. `off`: no subtitle is re-timed. See [streaming.md](../streaming.md#wyzie-synced-a-subtitle-re-timed-to-the-audio). |
| `NOTESD_TORRENT_WHISPER` | on | `off`: no Whisper tier. A torrent session whose other subtitle tiers find nothing, and a cloud stream the subtitle services have nothing for, play without an English subtitle, and no Whisper worker ever starts. `scripts/install.sh` then skips installing it. See [streaming.md](../streaming.md#whisper-the-last-resort). |
| `NOTESD_TORRENT_WHISPER_DIR` | `<NOTES_DATA_DIR>/whisper` | Absolute path of the folder holding Whisper's virtual environment (`venv/`), its models (`models/`) and Hugging Face's cache (`hf/`). `scripts/install.sh` installs into the same folder. A relative path is rejected. |
| `NOTESD_TORRENT_WHISPER_PYTHON` | `<NOTESD_TORRENT_WHISPER_DIR>/venv/bin/python` | Absolute path of the Python that runs `claude/streaming/torrent/whisper.py`. When it is not there at start, the tier is off and the daemon log says so. Wyzie Synced runs its speech detector (`claude/streaming/torrent/vad.py`) with the same Python, also with `NOTESD_TORRENT_WHISPER=off`. |
| `NOTESD_TORRENT_WHISPER_MODEL` | `small` | The faster-whisper model: `tiny`, `base`, `small`, `medium`, `large-v3`, an `.en` variant, or a Hugging Face repo id. Downloaded once into the models folder (`small`: about 460 MB). |
| `NOTESD_TORRENT_WHISPER_STRETCH_S` | `300` | Seconds of audio transcribed at a time, at least 5. A stretch's cues arrive together. |

## Install script and hooks

Read by `scripts/install.sh`, `scripts/uninstall.sh` and the Claude Code hooks, not by the daemon.
See [install.md](../install.md).

| Variable | Default | Meaning |
| --- | --- | --- |
| `NODE_BIN` | `node` on `PATH`, then `~/tools/node-v22.23.1-linux-x64/bin/node` | The Node 22 binary the unit and the hooks run with. |
| `CLAUDE_BIN` | `claude` on `PATH`, then next to node | The `claude` CLI used to register the MCP server. Its real path becomes the unit's `NOTESD_CLAUDE_BIN`. |
| `SKIP_CHAT_CHECK` | unset | `1` skips the one real chat message in the installer's verification (offline runs). |
| `NOTES_INSTALL_FORCE` | `0` | `1` lets the installer restart the daemon while a film plays or a play is being started. Same as `--force`. Without it the installer changes nothing and exits 75 ([install.md](../install.md#it-never-restarts-under-a-film)). |
| `NOTES_INSTALL_WAIT_SECONDS` | `21600` | How long `scripts/install.sh --wait` waits for the daemon to be idle before it gives up with exit 75. |
| `NOTES_SKIP_HOOKS` | `0` | `1` leaves `~/.claude/settings.json` alone: no hooks, no `cleanupPeriodDays`. Same as `--skip-hooks`. |
| `NOTES_PASTE_STRATEGY` | `updatedInput` | `deny` registers the notes-paste hook in its fallback mode (see `claude/hooks/notes-paste.mjs`). The installer writes it into the hook's command; the hook reads it. |
| `NOTES_CLAUDE_RETENTION_DAYS` | `3650` | The minimum `cleanupPeriodDays` the installer writes to `~/.claude/settings.json`, so Claude Code keeps the transcripts the session graph reads. A higher value already there is kept. |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code's own setting. When it is an absolute path the notes-session hook looks for the running-session registry there. The daemon passes it through to the Claude children it starts, because the login lives there. |

## Tests

None of these belong in `.env.local`. See [install.md](../install.md#tests).

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITEST_INTEGRATION` | set by `test:int` | `1` switches the single `vitest.config.ts` from the unit suite to `tests/integration/**`. |
| `TEST_DATABASE_URL` | set by `test:int` | The notes test database in the `mcp-notes-pg-test` container. |
| `TEST_CONNECTORS_URL` | set by `test:int` | The admin URL of the `mcp-notes-pg-connectors` container, where one database per connector is rebuilt. Not set for `test:live`. |
| `TEST_DB_SUFFIX` | none in the main checkout, `_wt_<hash>` in a worktree | Appended to the test database names, so two checkouts can run `test:int` at once. Set it to override. |
| `CHAT_LIVE_TEST` | set by `test:live` | `1` runs only the live chat suite: real, billed Claude and GLM calls. |
| `CONNECTORS_LIVE_TEST` | set by `test:live:connectors` | `1` runs only the live connector suite: each `*_schema` tool against the real databases, read-only. |
| `EMBEDDINGS_LIVE_TEST` | set by `test:live:embeddings` | `1` runs only the live embeddings suite: one real, billed OpenRouter call. |
| `IMAGE_EMBEDDINGS_LIVE_TEST` | set by `test:live:imageEmbeddings` | `1` runs only the live image embeddings suite: a few real, billed calls. |
| `WEB_STORY_LIVE_TEST` | set by `test:live:webStory` | `1` runs only the live web story suite: one real, billed Claude run with WebSearch, the owner's login. |

## Docs tooling

Read by the picture scripts under `scripts/docs/shots/` (`npm run docs:shots`).

| Variable | Default | Meaning |
| --- | --- | --- |
| `DOCS_CHAT_BILLED` | unset | `1` lets the chat guide's shots send real chat messages (a billed Claude agent). Unset: those pictures are kept as they are. |
| `DOCS_CHAT_STEPS` | `answer,image,reply` | Which of the billed chat steps run when `DOCS_CHAT_BILLED=1`. |
| `DOCS_SHOTS_CHAT` | unset | `1` lets the movies guide's live shots (`docs:shots -- --live movies`) retake the pictures that need a real chat answer. They are billed and stay in the chat history. |
| `DOCS_SHOTS_NAMES` | unset | `1` makes `docs:shots -- --live movies` retake only `person.png`, `studio.png`, `genre.png` and `play-menu.png`: the pop-ups of a person, a studio and a genre (a genre only when its guide is already written) and the play menu, which only look. |
| `DOCS_SHOTS_PLAY` | unset | `1` makes `docs:shots -- --live movies` retake only `play.gif` and `playing.png`, with one real play of a few seconds in VLC. The one live run that writes; see [movies.md](../movies.md#proving-a-change). |
| `DOCS_SHOTS_FILM_DIR` | `~/.local/state/notesd-verify/.docs-film` | Where `docs:shots -- streaming` keeps the film its player pictures show: the Sintel trailer, fetched once, and the HLS stream cut from it. |
| `DOCS_LIVE_URL` | `http://127.0.0.1:7317` | The running daemon that `docs:shots -- --live` looks at. Only the movies guide has live pictures. |
| `VERIFY_HOME` | `~/.local/state/notesd-verify` | Where the verify-notesd skill keeps the state of its throwaway instances; the sessions shots find their instance's `CLAUDE_HOME` there. |
