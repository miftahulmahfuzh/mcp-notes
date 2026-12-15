# Code Analysis: Soak screen

**Type:** Feature Implementation
**Date:** 2026-12-15 14:16 WIB
**Session ID:** 20261215-141646-SK7Q
**Plan:** `.workflows/plan/SOAK_SCREEN_PLAN.md` (6 phases)
**Worktree:** `/home/miftah/.worktrees/mcp-notes/soak-screen`, branch `feature/soak-screen` (base `origin/main` @ `4217d75`)

---

## User Input

### Original User Request

The conversation before `/analyze` (the owner's own words):

> i am wondering . can we technically make it so unbounded torrent soak runs in the background, while i am streaming a series undisturbed?
> i want to watch jujutsu kaisen (M-73K6) , but at the same time i also want to do an unbounded torrent soak.
>
> wdyt?

> go, build it, /analyze so we ship it robust

The `/analyze` arguments, verbatim:

> Soak screen: let an unbounded torrent soak run in the background while the owner streams a series undisturbed in the streaming Chrome.
>
> Verified collisions today:
> - soak driver (~/mcp-notes-data/soak/soak.py) calls POST /api/stream/play with provider "torrent": a real play; `claude/streaming/direct/cli.mjs open` does location.assign in the one player tab of the streaming Chrome (profile notesd-stream-chrome) and shows the window, so each soak title replaces the stream on screen (src/http/directStreamApi.ts marks the other play `replaced`).
> - DirectStreamService (src/directStream/service.ts) runs every resolve and every open one at a time on one chain, so the owner's next episode waits behind a soak resolve.
> - On SSID Employee a torrent play that found no peer switches WARP for the whole machine (src/directStream/torrentWarp.ts), cutting the stream on screen.
> - Soak swarms and the on-screen stream share the line.
>
> Build:
> 1. A soak play target: a play can ask for the "soak screen", a second Chrome notesd starts itself (own profile, e.g. notesd-soak-chrome, own CDP port, muted, off-screen, anti-backgrounding flags so a hidden window is not throttled), driven through cdp.ps1 like the first. The soak still measures a real player (first frame, stalls) in stream_play_log. Never the owner's Chrome, never the streaming Chrome's tab.
> 2. Soak sessions never count as "on screen": never mark the owner's play replaced, never pause torrent downloads, never write watch state, play events, the title's last-played channel or interested/in-progress state; play-log rows carry that they were soak plays.
> 3. The owner's play goes first: a play the owner asks for jumps ahead of a soak resolve/open in the queue (or the soak gets its own chain where it does not need the streaming Chrome).
> 4. WARP is frozen while a stream is on screen or being started: a soak play never switches WARP then; on SSID Employee with no peers it holds/defers the title instead.
> 5. The soak yields the line: it pauses while the on-screen player reports a stall or a thin buffer, and soak rows measured while a stream was on screen are marked shared-line so health does not read them as a bad torrent.
> 6. Update soak.py's ask (the new target field), docs/guide/streaming.md, CLAUDE.md rules ("Only what notesd started", WARP, single writers), verify.sh pins and the verify-notesd feature map; every path, binary, clock and Chrome injected in tests.
>
> Risk to prove: Chrome throttling a hidden/off-screen window would stall the soak player and fake bad results; needs a proof run comparing a soak-screen play with an on-screen play of the same torrent.
>
> Constraints from CLAUDE.md: never loosen titleSearchExclusion; PlayLog writes never fail or delay a play; WARP switching only in claude/streaming/warp.mjs; a flow must work with and without uBlock Origin Lite; tests touch no network, no real ~/.claude, no streaming Chrome.
> retry

### User-Provided Context

- The owner said "ship it robust".
- Owner memory that bears on the soak: the soak exists to put titles in the registry (Stream side) and to produce play-log evidence; the office wifi (SSID `Employee`) reaches no torrent peer without WARP; a miss on a slow or shared line says nothing about the torrent.
- The soak is not running now (`pgrep -f soak.py` finds nothing; `soak-status.txt` ends 2026-12-14 14:22).

### User-Provided Files

None marked with `@`. Named in the request: `~/mcp-notes-data/soak/soak.py`, `claude/streaming/direct/cli.mjs`, `claude/streaming/cdp.ps1`, `src/http/directStreamApi.ts`, `src/directStream/service.ts`, `src/directStream/torrentWarp.ts`, `claude/streaming/warp.mjs`, `docs/guide/streaming.md`, `CLAUDE.md`, `.claude/skills/verify-notesd/scripts/verify.sh`.

### Requirement IDs

| ID | What the user asked for (verbatim) |
|---|---|
| R1 | A soak play target: a play can ask for the "soak screen", a second Chrome notesd starts itself (own profile, e.g. notesd-soak-chrome, own CDP port, muted, off-screen, anti-backgrounding flags so a hidden window is not throttled), driven through cdp.ps1 like the first. The soak still measures a real player (first frame, stalls) in stream_play_log. Never the owner's Chrome, never the streaming Chrome's tab. — with: Risk to prove: Chrome throttling a hidden/off-screen window would stall the soak player and fake bad results; needs a proof run comparing a soak-screen play with an on-screen play of the same torrent. |
| R2 | Soak sessions never count as "on screen": never mark the owner's play replaced, never pause torrent downloads, never write watch state, play events, the title's last-played channel or interested/in-progress state; play-log rows carry that they were soak plays. |
| R3 | The owner's play goes first: a play the owner asks for jumps ahead of a soak resolve/open in the queue (or the soak gets its own chain where it does not need the streaming Chrome). |
| R4 | WARP is frozen while a stream is on screen or being started: a soak play never switches WARP then; on SSID Employee with no peers it holds/defers the title instead. |
| R5 | The soak yields the line: it pauses while the on-screen player reports a stall or a thin buffer, and soak rows measured while a stream was on screen are marked shared-line so health does not read them as a bad torrent. |
| R6 | Update soak.py's ask (the new target field), docs/guide/streaming.md, CLAUDE.md rules ("Only what notesd started", WARP, single writers), verify.sh pins and the verify-notesd feature map; every path, binary, clock and Chrome injected in tests. |

#### Acceptance Criteria

| ID | Pattern | Criterion |
|---|---|---|
| R1.1 | event | WHEN `cli.mjs open <daemon url> --screen soak` runs THE SYSTEM SHALL navigate a tab of a Chrome it started with the profile `notesd-soak-chrome` on its own debugging port, without showing, focusing or full-screening any window and without sending any command to the Chrome of profile `notesd-stream-chrome` |
| R1.2 | event | WHEN the soak proof command plays a local video in the soak Chrome's off-screen window for 60 s THE SYSTEM SHALL report a played time of at least 95 % of the wall time |
| R1.3 | event | WHEN `POST /api/stream/play` carries `screen: "soak"` with `provider: "torrent"` or a `magnet` THE SYSTEM SHALL open the session's player page through `open <url> --screen soak` and answer `{ok, page_url, session, attempts}` as any play does |
| R1.4 | unwanted | IF `POST /api/stream/play` carries `screen: "soak"` with neither `provider: "torrent"` nor a `magnet` THEN THE SYSTEM SHALL answer 400 `invalid_body` and start nothing |
| R1.5 | optional | WHERE `NOTESD_SOAK_SCREEN=off` THE SYSTEM SHALL answer a soak play 503 `soak_off` and start nothing |
| R2.1 | complex | WHILE an owner's stream is on screen WHEN a soak session's page reports its position THE SYSTEM SHALL keep `GET /api/movies/player` answering the owner's session as `stream` and SHALL NOT end the owner's `stream_play_log` row as `replaced` |
| R2.2 | event | WHEN a soak session's page reports its position THE SYSTEM SHALL write no `movie_plays` row for it |
| R2.3 | event | WHEN a soak session's page first reports the film playing THE SYSTEM SHALL record the title's channel as `torrent` with the session's info hash |
| R2.4 | state | WHILE a soak play is being started THE SYSTEM SHALL leave it out of `starting` and SHALL NOT count it in `busy` of `GET /api/movies/player` |
| R2.5 | state | WHILE a soak session holds a torrent in the swarm THE SYSTEM SHALL NOT pause a torrent download for it and SHALL NOT fetch the next episode for it |
| R2.6 | event | WHEN a soak ask is answered with a session or fails THE SYSTEM SHALL write its `stream_play_log` row with `soak = true` |
| R2.7 | event | WHEN a soak play opens while an earlier soak session still holds its torrent THE SYSTEM SHALL let go of the earlier session's torrent and end its `stream_play_log` row as `replaced` |
| R3.1 | ubiquitous | THE SYSTEM SHALL open a soak session's page outside the streaming Chrome's queue, so the open completes while a resolve of the streaming Chrome is still running |
| R3.2 | complex | WHILE a soak session's subtitle borrow waits in the streaming Chrome's queue WHEN an owner's resolve or open is queued THE SYSTEM SHALL run the owner's job before the soak's |
| R3.3 | state | WHILE a stream is on screen or an owner's play is being started THE SYSTEM SHALL skip a soak session's subtitle borrow tier |
| R4.1 | complex | WHILE a stream is on screen or an owner's play is being started WHEN a soak torrent ask finds no peer at all on SSID `Employee` with WARP off THE SYSTEM SHALL NOT switch WARP and SHALL answer 409 `soak_held` with reason `warp_frozen`, writing no `stream_play_log` row and no channel failure |
| R4.2 | complex | WHILE a stream is on screen or an owner's play is being started WHEN the last hold of a WARP this service switched on for a soak ask is released THE SYSTEM SHALL leave WARP on and put it back off only once nothing is on screen or being started |
| R4.3 | complex | WHILE nothing is on screen or being started WHEN a soak torrent ask finds no peer at all on SSID `Employee` with WARP off THE SYSTEM SHALL switch WARP on and ask the torrents again, as any torrent play does |
| R5.1 | complex | WHILE the on-screen player reported a stall within the last 30 s, or a buffer under 10 s while playing WHEN a soak play is asked THE SYSTEM SHALL answer 409 `soak_held` with reason `screen_pressure` and start nothing |
| R5.2 | event | WHEN the on-screen player reports a stall, or a buffer under 10 s while playing, while a soak session holds a torrent THE SYSTEM SHALL let go of that torrent, end the soak session with its `stream_play_log` row ended `yielded`, and refuse to continue that session |
| R5.3 | event | WHEN a soak ask ends and a stream was on screen or an owner's play was being started at any time since the ask began THE SYSTEM SHALL write its `stream_play_log` row with `shared_line = true` |
| R5.4 | ubiquitous | THE SYSTEM SHALL leave `shared_line` rows out of the stream health view's figures and its could-not-be-played list and SHALL report how many it left out as `shared_line` |
| R6.1 | event | WHEN `soak.py` plays a title THE SYSTEM SHALL send `screen: "soak"` in the ask and, on a 409 `soak_held`, wait and ask the same title again without counting it as tried |
| R6.2 | ubiquitous | THE SYSTEM SHALL describe the soak screen in `docs/guide/streaming.md` and state its rules in `CLAUDE.md`, with `npm run docs:check` passing |
| R6.3 | optional | WHERE the throwaway daemon of verify-notesd runs with `--direct-stream --torrent` THE SYSTEM SHALL play a soak ask end to end through the fake CLI, and the feature map SHALL name that journey |

---

## Detailed Requirements Understanding

**Problem/Requirement Statement.** The torrent soak is an external driver that asks the live daemon for one real torrent play after another. A play has exactly one place to appear: the player tab of the streaming Chrome. The soak therefore shares four things with the owner's own stream: the tab (and with it the in-memory "stream on screen" slot and everything that reads it), the streaming Chrome's serial queue, the machine-wide WARP switch, and the network line. The feature gives the soak a second, hidden player (its own Chrome) and makes every shared mechanism tell a soak play from an owner's play.

**Success Criteria.** With an owner's stream on screen and `soak.py` running: the owner's tab is never navigated, focused or replaced; `GET /api/movies/player` keeps showing the owner's stream; the owner's next-episode resolve is not queued behind soak work; WARP is not switched under the owner's stream; a stall on the owner's player stops the soak's swarm use; soak rows in `stream_play_log` are marked (`soak`, `shared_line`) so the health view stays truthful; and the soak's player still measures first frame and stalls like a visible one (proved by the proof run).

**Key Considerations.**

- A torrent play already runs outside the streaming Chrome's queue (`torrentSession` is "never inside serial()"). The queue is entered by `openPage` and by the subtitle chain's borrow tier (`subtitleText` → `resolve` → `runResolve` → `serial`). So the queue collision is narrower than the request's wording: the open and the borrow.
- The torrent site indexes (1337x, ext.to, rutracker) are asked in background tabs of the streaming Chrome (`torrent/browser.mjs`, `tab.ps1`): out of sight and not on the queue. They are left as they are.
- `StreamLive` holds one stream: "the page that reported last". A soak page that reports becomes the stream on screen today; every reader of `StreamLive.current()` is affected (player route, `busy`, canary, import restart wait, evidence snapshot, Cache page, /sync-subtitle's `onScreen`, play log's `replaced`).
- `MovieStreams.recordPosition` does three writes on a report: the `movie_plays` row (watch state, "in progress"), the play event, and `recordChannel` (how the title streams: `movie_title_channels` / `movie_title_methods`). The Stream side lists a title while its channel is `torrent` (`listStreamTitles`, `onChannel`).
- `DirectStreamService.torrentsOnScreen()` lists every session holding a torrent; the download queue pauses for any of them. `watched()` starts the fetch-ahead of the next episode from any session's reports.
- `starting()` lists every play in flight; `busy` and `playingNow` read it. An unbounded soak keeps the daemon `busy` nearly always today.
- WARP: `throughWarp` → `torrentThroughWarp` switches WARP on after `noPeersAtAll` on SSID `Employee`; `WarpHolds.release` puts it back off when the last holder lets go and nothing played through it. Both switches cut every connection of the machine.
- The player page sends `stats` (stalls, stalled_ms, waits) with each position report and `buffer_s` only on its evidence log lines; the position report carries no buffer figure.
- `playBody` is a `z.strictObject`: an unknown key such as `screen` is a 400 on a daemon that predates the feature.
- `stream_play_log` is in `MOVIES_TRANSFER_TABLES` (pushed/pulled by column list read from the table) and has check constraints on `ended`.
- `tests/unit/docs/reference.test.ts` fails `npm test` when a route or environment variable is not documented in the same change.
- The throwaway daemon of verify-notesd runs the fake CLI (`tests/fixtures/direct-stream/fake-cli.mjs`) for `open`; it never starts a Chrome.

**Assumptions (inferences, stated).**

- A1. The soak screen is for torrent plays only (`provider: "torrent"` or a magnet). The request is about the torrent soak, and a cloud resolve cannot leave the streaming Chrome.
- A2. A soak play still records the title's torrent channel. The request's item 2 lists "the title's last-played channel" among the things not to write; the owner's standing wish (memory, 2026-12-11/14) is that soak titles land in the registry, and the Stream side lists a torrent title only through that channel row. The `movie_plays` row, the play event and all watch state are not written. Recorded as a decision in the plan index.
- A3. "Pauses" (item 5) means: new soak asks are held (409 `soak_held`), and a soak session already playing is ended and its torrent let go. Throttling one torrent is not something the engine offers per torrent.
- A4. A held ask is not evidence about its title: no play-log row, no channel failure.
- A5. The `screen` field is HTTP only; `direct_stream_play` (MCP) gains no parameter. The soak driver uses HTTP.
- A6. `soak.py` lives outside the repository; it is edited in place with a dated backup beside it.

---

## Analysis Scope

### Explicitly Mentioned Files

- `claude/streaming/direct/cli.mjs`, `claude/streaming/cdp.ps1`, `claude/streaming/warp.mjs`
- `src/http/directStreamApi.ts`, `src/directStream/service.ts`, `src/directStream/torrentWarp.ts`
- `~/mcp-notes-data/soak/soak.py` (and its helpers `waitff.sh`, `hold.sh`)
- `docs/guide/streaming.md`, `CLAUDE.md`, `.claude/skills/verify-notesd/scripts/verify.sh`

### Discovered Related Files

- `claude/streaming/chrome.mjs` (WSL half of cdp.ps1; `evaluateInChrome`), `claude/streaming/torrent/tab.ps1`, `torrent/browser.mjs` (background tabs; same profile and port constants)
- `src/directStream/runner.ts` (`DirectStreamRunner`, `parseOpenOutput`)
- `src/directStream/sessions.ts` (`StreamSession`, `SessionStore`)
- `src/movies/streamLive.ts` (`StreamLive`), `src/movies/streams.ts` (`MovieStreams.recordPosition`, `recordChannel` call)
- `src/http/moviesPlayApi.ts` (`GET /api/movies/player`: `stream`, `starting`, `busy`)
- `src/directStream/start.ts`, `startExtras.ts` (wiring; `playingNow`; canary; subtitle check `onScreen`), `startTorrents.ts` (borrow `lend`)
- `src/directStream/ahead.ts` (`watched`), `src/directStream/downloads/service.ts` (`playingTorrents`, `playFirst`, `WarpRounds`), `downloads/warp.ts`
- `src/directStream/torrent/subtitles/borrow.ts`, `chain.ts`, `torrent/source/subtitles.ts`, `torrent/source/types.ts` (`TorrentResolveOptions`)
- `src/directStream/playLog/{types,log,repo,derive,health,tally}.ts`, `src/db/schema.ts` (`streamPlayLog`), `drizzle/` (next migration `0049`), `src/db/moviesTransfer.ts`
- `src/http/` health route and `src/mcp/` `direct_stream_health`, `web/src/components/movies/HealthPage.tsx`
- `src/config.ts` (`DirectStreamConfig`, `parseDirectStream`), `docs/guide/reference/configuration.md`, `scripts/docs/httpRoutes.ts`, `scripts/docs/envVars.ts`
- `web/src/stream/{controller,positionReports,session,evidenceLog,playStats}.ts` (the player page: `stats`, `bufferAheadOf`, autoplay, `window.notesdStream.start`)
- `tests/fixtures/direct-stream/fake-cli.mjs`; `tests/unit/directStream/{playInFlight,positionRoute,playLogService,playLogHealth,torrentPlay,continueSession,sessions}.test.ts`, `tests/unit/directStream/playLog/`, `tests/unit/scripts/directResolve.test.ts`; `tests/integration/{directStream.api,directStream.playLog,streamPlayLog.health,movies.streams,moviesTransfer}.int.test.ts`
- `.claude/skills/verify-notesd/features/direct-streaming.md`, `scripts/` journeys

---

## Current Dataflow

### Entry Point: `POST /api/stream/play`

**Location:** `src/http/directStreamApi.ts:105`
**Trigger:** HTTP POST, same-origin only. `soak.py` sends `{kind, tmdb_id, provider: "torrent"}` (+ `season: 1, episode: 1` for a series) with `Origin: http://127.0.0.1:7317`.
**Input Schema:** `playBody` (`:42`), a discriminated union of two `z.strictObject`s: `kind`, `tmdb_id`, `season`, `episode`, `resume_s`, `provider`, `magnet`, `audio_lang`.
**Validation:** zod; unknown keys refused (400 `invalid_body`).
**Next Step:** `service().play(ref, {resumeS, provider, magnet})` at `:123`.

### Processing Chain

1. **`DirectStreamService.play` / `begin`** — `service.ts:677`, `:770`. One `PlayInFlight` per `playKey(ref, provider, magnet)` in `inFlight`; a `PlayAsk {at, via: 'play', ref, asked}` for the play log. On success `playLog.answered(ask, session)`; on failure `logFailedPlay` + `playLog.failed(ask, err)`.
2. **`playNow` → `playDirect`** — `:862`, `:898`. `provider: "torrent"`: `diskSession(ref)` (a finished download, no swarm) else `torrentAgain` → `lastTorrentOrIndexes` → `torrentSession` / `magnetSession`. Sets `session.lock = 'torrent'`. Then `openPage(session)`.
3. **`torrentSession`** — `:1101`. Never inside `serial()`. `source.resolve(ref, {audioLang, imdbId, names, resumeS, cloudTried, progress})` (TorrentSource: indexes, the side-by-side race, the subtitle chain). Then `throughWarp(ref, out, ask)`. On failure `this.failed(ref, 'torrent')` (the `channelFailed` hook) and `no_source`. On success `sessions.createTorrent(...)`, `followTorrent`, `watchTorrents`.
4. **`throughWarp`** — `:1261` → `torrentThroughWarp` (`torrentWarp.ts:100`): only after `noPeersAtAll`, on `OFFICE_SSID`, with WARP `disconnected` (or on by this service's own hold): `holds.hold()` switches WARP on, `again()` asks once more, `holds.release(second.ok)` puts it back off unless it played or another ask holds it.
5. **Subtitle chain's borrow tier** — `torrent/subtitles/borrow.ts:48`: `lend(ctx.ref, {deadlineS ≤ 45})` = `directStream.subtitleText` (`service.ts:1951`) → `resolve` → `resolveSource` → `runResolve` (`:2075`) → **`serial()`**: the cloud resolver runs in the streaming Chrome, out of sight, one at a time.
6. **`openPage`** — `service.ts:1369`. `serial(() => runner(['open', pageUrl, '--fullscreen']))`. The runner is `node claude/streaming/direct/cli.mjs` (`runner.ts`).
7. **`cli.mjs open`** — `claude/streaming/direct/cli.mjs:284` `openInChrome`: `evaluateInChrome(origin, "location.assign(...)", {show: true, ...closeHosts})`, then up to `START_TRIES` evaluations of `window.notesdStream.start()` as a user gesture (full screen + sound).
8. **`chrome.mjs` → `cdp.ps1`** — `evaluateInChrome` runs `powershell.exe -File cdp.ps1 -Origin … -JsB64 … [-Show -WindowState …] [-CloseHosts …]`. `cdp.ps1`: `$Port = 9333`, `$ProfileName = 'notesd-stream-chrome'`; starts Chrome minimized with `--remote-debugging-port`, `--user-data-dir`, `--disable-features=CalculateNativeWinOcclusion` when it is not up; picks (or opens) the tab on the origin's host; with `-Show` restores the window, `Page.bringToFront`, focus emulation, `AppActivate` on the browser process of that profile, then the window state.
9. **The player page** (`web/src/stream/`): loads `GET /api/stream/sessions/:id`, plays (sound first, muted when autoplay with sound is refused; `?muted=1` is a muted check mode that never moves, caches or carries on), and every 5 s posts `POST /api/stream/sessions/:id/position` with `{position_s, duration_s, paused, beat, ended, closed, stats}`.

### Entry Point: `POST /api/stream/sessions/:id/position`

**Location:** `src/http/directStreamApi.ts:374` (`streamPositionRoutes`)

1. `service.letGo(id)` when over; `service.watched(id, …)` (fetch-ahead); `service.reported(id, …)` (a pending move).
2. Play log: `onScreen = live.current()?.session_id`; `if (!over && onScreen !== null && onScreen !== session.id) playLog.replaced(onScreen)`; `playLog.report(session.id, {stats, over, quiet})`.
3. `previews.reported(session.id)`.
4. A paused beat of the stream on screen: `live.report(...)` and return.
5. `torrents.played(infoHash, fileIndex)` (keep clock).
6. `new MovieStreams(movies).recordPosition(session, …)` (`src/movies/streams.ts:418`): `repo.recordStreamPosition` (the `movie_plays` row), `emit('play')`, and on the first report `repo.recordChannel({channel: 'torrent', infoHash})`.
7. `live.end(id)` or `live.report({...})`: the session becomes the stream on screen.

### Readers of the on-screen state

| Reader | Location | Reads |
|---|---|---|
| Player state route | `src/http/moviesPlayApi.ts:49` | `streamLive.current()`, `directStream.starting(onScreen)`, `busy` |
| `playingNow` (canary, import restart wait) | `src/directStream/startExtras.ts:22` | `streamLive.current()`, `starting(null)` |
| Evidence snapshot | `src/directStream/start.ts:122` | `streamLive.current()?.session_id` |
| Cache page | `src/directStream/cacheShelf.ts:30`, `liveSlots` | `streamLive.current()` |
| /sync-subtitle | `src/directStream/startExtras.ts:98` | `streamLive.current()` |
| Play log `replaced` / `quiet` | `src/http/directStreamApi.ts:406` | `live.current()`, `live.has()` |
| Downloads' play-first | `src/directStream/downloads/service.ts:148`, `:327`, `:336` | `ds.torrentsOnScreen()` |
| Fetch ahead | `service.ts:594` `watched` | any session's reports |

### Data Persistence

- `stream_play_log` (written only through `PlayLog`, `PlayLogRepo`): one row per ask; `ended in ('finished','closed','replaced','expired','restart')`.
- `movie_plays`, play events, `movie_title_channels`, `movie_title_methods` (written only by `MoviesRepo`, through `MovieStreams`).
- In memory: `SessionStore` (sessions), `StreamLive` (one stream), `inFlight` / `outcomes` (plays), `WarpHolds`.

### Exit Points

- HTTP 200 `{ok: true, page_url, session, attempts}`; 502 `no_source` / `resolve_failed` / `open_failed`; 503 `torrent_off`; 400 `invalid_body`.
- Side effects: the streaming Chrome's tab navigated and raised; WARP switched; swarms joined; rows written as above.

---

## Key Data Structures

### `StreamSession` — `src/directStream/sessions.ts:83`
Fields relevant here: `id`, `ref`, `torrent: SessionTorrent | null` (`held`, `infoHash`, `candidate`), `lock`, `attempts`. No field says which screen a session plays on.

### `PlayInFlight` / `StartingPlay` — `src/directStream/service.ts:249`, `:279`
`inFlight` keyed by `playKey(ref, provider, magnet)`; `starting()` lists every entry.

### `PlayAsk`, `PageReport`, `SessionTally` — `src/directStream/playLog/types.ts`, `log.ts`
`PlayAsk {at, via, ref, asked}`; `PageReport {stats, over, quiet}`. No soak or shared-line field.

### `streamPlayLog` — `src/db/schema.ts:1942`
Columns listed above; checks on `via`, `asked`, `outcome`, `ended`.

### `WarpHolds`, `TorrentWarp` — `src/directStream/torrentWarp.ts`
`hold()`, `release(played)`, `ours`.

### `StreamLive` — `src/movies/streamLive.ts`
`report`, `end`, `has`, `current`; one `latest`.

### `DirectStreamConfig` — `src/config.ts:158`
No soak setting.

---

## Dependencies

### Configuration / Environment
- `NOTESD_DIRECT_STREAM`, `NOTESD_DIRECT_STREAM_CLI` (the fake CLI in tests and verify), `NOTESD_TORRENT`, `NOTESD_STREAM_WARP`, `NOTESD_STREAM_AHEAD`, `NOTESD_STREAM_DOWNLOADS`.
- cdp.ps1 constants: port 9333, profile `notesd-stream-chrome`.

### External Services
- Windows Chrome through PowerShell (WSL cannot reach Windows loopback).
- Cloudflare WARP through `claude/streaming/warp.mjs` only.
- Torrent indexes, swarms; TMDB.

---

## Reference List

| Symbol / key | File:line | Kind | Package |
|---|---|---|---|
| `playBody` | `src/http/directStreamApi.ts:42` | def | http |
| `POST /api/stream/play` handler | `src/http/directStreamApi.ts:105` | def | http |
| `POST /api/stream/continue` handler | `src/http/directStreamApi.ts:131` | def | http |
| `streamPositionRoutes` | `src/http/directStreamApi.ts:372` | def | http |
| `positionBody` | `src/http/directStreamApi.ts:290` | def | http |
| `directStreamErrorResponse` | `src/http/directStreamApi.ts:65` | def | http |
| `DirectStreamService.play` / `playWithin` / `begin` | `src/directStream/service.ts:677`, `:686`, `:770` | def | directStream |
| `playKey` | `src/directStream/service.ts:406` | def | directStream |
| `starting` | `src/directStream/service.ts:730` | def | directStream |
| `playDirect` | `src/directStream/service.ts:898` | def | directStream |
| `torrentSession` / `magnetSession` | `src/directStream/service.ts:1101`, `:1164` | def | directStream |
| `throughWarp` | `src/directStream/service.ts:1261` | def | directStream |
| `openPage` | `src/directStream/service.ts:1369` | def | directStream |
| `torrentsOnScreen` | `src/directStream/service.ts:616` | def | directStream |
| `watched` | `src/directStream/service.ts:594` | def | directStream |
| `continueSession` | `src/directStream/service.ts:1821` | def | directStream |
| `subtitleText` | `src/directStream/service.ts:1951` | def | directStream |
| `runResolve` / `serial` | `src/directStream/service.ts:2075`, `:2565` | def | directStream |
| `DirectStreamServiceOptions` / `buildDirectStreamService` | `src/directStream/service.ts:311`, `:2615` | def | directStream |
| `DirectStreamError` codes | `src/directStream/types.ts` | def | directStream |
| `torrentThroughWarp`, `WarpHolds` | `src/directStream/torrentWarp.ts:100`, `:38` | def | directStream |
| `downloadWarpOf` | `src/directStream/downloads/warp.ts` | call | directStream |
| `StreamSession`, `SessionStore.create` | `src/directStream/sessions.ts:83`, `:176` | def | directStream |
| `borrowTier`, `SubtitleLender` | `src/directStream/torrent/subtitles/borrow.ts:48`, `:26` | def | torrent |
| borrow `lend` wiring | `src/directStream/startTorrents.ts:82` | call | directStream |
| `TorrentResolveOptions` | `src/directStream/torrent/source/types.ts` | def | torrent |
| `PlayAsk`, `PageReport` | `src/directStream/playLog/types.ts` | def | playLog |
| `PlayLog.answered/failed/report/replaced/ended` | `src/directStream/playLog/log.ts` | def | playLog |
| `PlayLogInsert`, `PlayLogPatch`, `PlayLogRepo` | `src/directStream/playLog/repo.ts` | def | playLog |
| `buildHealth`, `HealthRow`, `HealthAnswer` | `src/directStream/playLog/health.ts:227`, `:23`, `:123` | def | playLog |
| `streamPlayLog` | `src/db/schema.ts:1942` | def | db |
| `stream_play_log` transfer | `src/db/moviesTransfer.ts:57`, `:447` | call | db |
| `StreamLive` | `src/movies/streamLive.ts:38` | def | movies |
| `MovieStreams.recordPosition` | `src/movies/streams.ts:418` | def | movies |
| `GET /api/movies/player` | `src/http/moviesPlayApi.ts:49` | call | http |
| `playingNow` | `src/directStream/startExtras.ts:22` | call | directStream |
| stream wiring | `src/directStream/start.ts:95-200` | call | directStream |
| `playingTorrents` | `src/directStream/downloads/service.ts:65`, `:862` | call | downloads |
| `DirectStreamConfig`, `parseDirectStream` | `src/config.ts:158`, `:1072` | config | config |
| env var table | `docs/guide/reference/configuration.md` | doc | docs |
| route descriptions | `scripts/docs/httpRoutes.ts:249` | doc | docs |
| `openInChrome`, `wantsStart`, `open` command parse | `claude/streaming/direct/cli.mjs:284`, `:267`, `:145` | def | claude/streaming |
| `evaluateInChrome` | `claude/streaming/chrome.mjs:33` | def | claude/streaming |
| `$Port`, `$ProfileName`, Chrome start, `-Show` block | `claude/streaming/cdp.ps1:9`, `:28`, `:52`, `:172` | def | claude/streaming |
| fake CLI `open` | `tests/fixtures/direct-stream/fake-cli.mjs:42` | test | tests |
| CLI tests | `tests/unit/scripts/directResolve.test.ts` | test | tests |
| position report sender | `web/src/stream/positionReports.ts`, `session.ts` (`postPosition`) | def | web |
| `bufferAheadOf` | `web/src/stream/evidenceLog.ts:15` | def | web |
| verify pins | `.claude/skills/verify-notesd/scripts/verify.sh:247-387` | config | verify |
| feature map | `.claude/skills/verify-notesd/features/direct-streaming.md` | doc | verify |
| soak driver `play()` | `~/mcp-notes-data/soak/soak.py:190` | call | outside the repo |

---

## Impact Points (files that WILL need changes)

1. `claude/streaming/cdp.ps1`, `chrome.mjs`, `direct/cli.mjs` — the soak Chrome and `open --screen soak`, the proof command (phase 1)
2. `src/db/schema.ts`, `drizzle/0049_*.sql`, `src/directStream/playLog/*`, health route/tool/page, `src/db/moviesTransfer.ts` — `soak`, `shared_line`, `yielded` (phase 2)
3. `src/http/directStreamApi.ts`, `src/directStream/service.ts`, `sessions.ts`, `src/movies/streams.ts`, `src/config.ts`, `start.ts`, `tests/fixtures/direct-stream/fake-cli.mjs`, reference docs — the soak target and its separation from the screen (phase 3)
4. `src/directStream/service.ts` (`serial`), `torrent/subtitles/borrow.ts`, `chain.ts`, `torrent/source/types.ts`, `startTorrents.ts`, `start.ts` — owner first (phase 4)
5. `src/directStream/screenWatch.ts` (new), `torrentWarp.ts`, `service.ts`, `directStreamApi.ts`, `types.ts`, `web/src/stream/positionReports.ts` + `session.ts` — WARP freeze, yield, shared line (phase 5)
6. `docs/guide/streaming.md`, `CLAUDE.md`, `.claude/skills/verify-notesd/*`, `~/mcp-notes-data/soak/soak.py` — docs, map, driver (phase 6)

**This document describes. The plan files prescribe.**
