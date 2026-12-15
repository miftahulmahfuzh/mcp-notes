# Plan: Soak screen

**Slug:** soak-screen
**Date:** 2026-12-15 14:16 WIB
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Worktree:** `/home/miftah/.worktrees/mcp-notes/soak-screen`
**Branch:** `feature/soak-screen` (base: `origin/main` @ `4217d75`)
**Phases:** 6
**Status:** phase 3/6 complete
**Coordinator:** —

---

## Why

The owner, verbatim:

> i am wondering . can we technically make it so unbounded torrent soak runs in the background, while i am streaming a series undisturbed?
> i want to watch jujutsu kaisen (M-73K6) , but at the same time i also want to do an unbounded torrent soak.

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

## Requirements

| ID | What the user asked for (verbatim) | Phases |
|---|---|---|
| R1 | A soak play target: a play can ask for the "soak screen", a second Chrome notesd starts itself (own profile, e.g. notesd-soak-chrome, own CDP port, muted, off-screen, anti-backgrounding flags so a hidden window is not throttled), driven through cdp.ps1 like the first. The soak still measures a real player (first frame, stalls) in stream_play_log. Never the owner's Chrome, never the streaming Chrome's tab. — with: Risk to prove: Chrome throttling a hidden/off-screen window would stall the soak player and fake bad results; needs a proof run comparing a soak-screen play with an on-screen play of the same torrent. | 1, 3 |
| R2 | Soak sessions never count as "on screen": never mark the owner's play replaced, never pause torrent downloads, never write watch state, play events, the title's last-played channel or interested/in-progress state; play-log rows carry that they were soak plays. | 2, 3 |
| R3 | The owner's play goes first: a play the owner asks for jumps ahead of a soak resolve/open in the queue (or the soak gets its own chain where it does not need the streaming Chrome). | 3, 4 |
| R4 | WARP is frozen while a stream is on screen or being started: a soak play never switches WARP then; on SSID Employee with no peers it holds/defers the title instead. | 5 |
| R5 | The soak yields the line: it pauses while the on-screen player reports a stall or a thin buffer, and soak rows measured while a stream was on screen are marked shared-line so health does not read them as a bad torrent. | 2, 5 |
| R6 | Update soak.py's ask (the new target field), docs/guide/streaming.md, CLAUDE.md rules ("Only what notesd started", WARP, single writers), verify.sh pins and the verify-notesd feature map; every path, binary, clock and Chrome injected in tests. | 3, 6 |

### Acceptance Criteria

| ID | Pattern | Criterion | Phases | Journeys |
|---|---|---|---|---|
| R1.1 | event | WHEN `cli.mjs open <daemon url> --screen soak` runs THE SYSTEM SHALL navigate a tab of a Chrome it started with the profile `notesd-soak-chrome` on its own debugging port, without showing, focusing or full-screening any window and without sending any command to the Chrome of profile `notesd-stream-chrome` | 1 | P1.J1 |
| R1.2 | event | WHEN the soak proof command plays a local video in the soak Chrome's off-screen window for 60 s THE SYSTEM SHALL report a played time of at least 95 % of the wall time | 1 | P1.J2 |
| R1.3 | event | WHEN `POST /api/stream/play` carries `screen: "soak"` with `provider: "torrent"` or a `magnet` THE SYSTEM SHALL open the session's player page through `open <url> --screen soak` and answer `{ok, page_url, session, attempts}` as any play does | 3 | P3.J1 |
| R1.4 | unwanted | IF `POST /api/stream/play` carries `screen: "soak"` with neither `provider: "torrent"` nor a `magnet` THEN THE SYSTEM SHALL answer 400 `invalid_body` and start nothing | 3 | P3.J2 |
| R1.5 | optional | WHERE `NOTESD_SOAK_SCREEN=off` THE SYSTEM SHALL answer a soak play 503 `soak_off` and start nothing | 3 | P3.J9 |
| R2.1 | complex | WHILE an owner's stream is on screen WHEN a soak session's page reports its position THE SYSTEM SHALL keep `GET /api/movies/player` answering the owner's session as `stream` and SHALL NOT end the owner's `stream_play_log` row as `replaced` | 3 | P3.J5, P3.J10 |
| R2.2 | event | WHEN a soak session's page reports its position THE SYSTEM SHALL write no `movie_plays` row for it | 3 | P3.J5, P3.J10 |
| R2.3 | event | WHEN a soak session's page first reports the film playing THE SYSTEM SHALL record the title's channel as `torrent` with the session's info hash | 3 | P3.J5 |
| R2.4 | state | WHILE a soak play is being started THE SYSTEM SHALL leave it out of `starting` and SHALL NOT count it in `busy` of `GET /api/movies/player` | 3 | P3.J3 |
| R2.5 | state | WHILE a soak session holds a torrent in the swarm THE SYSTEM SHALL NOT pause a torrent download for it and SHALL NOT fetch the next episode for it | 3 | P3.J7 |
| R2.6 | event | WHEN a soak ask is answered with a session or fails THE SYSTEM SHALL write its `stream_play_log` row with `soak = true` | 2, 3 | P2.J1, P3.J6 |
| R2.7 | event | WHEN a soak play opens while an earlier soak session still holds its torrent THE SYSTEM SHALL let go of the earlier session's torrent and end its `stream_play_log` row as `replaced` | 3 | P3.J4 |
| R3.1 | ubiquitous | THE SYSTEM SHALL open a soak session's page outside the streaming Chrome's queue, so the open completes while a resolve of the streaming Chrome is still running | 3 | P3.J8 |
| R3.2 | complex | WHILE a soak session's subtitle borrow waits in the streaming Chrome's queue WHEN an owner's resolve or open is queued THE SYSTEM SHALL run the owner's job before the soak's | 4 | P4.J1 |
| R3.3 | state | WHILE a stream is on screen or an owner's play is being started THE SYSTEM SHALL skip a soak session's subtitle borrow tier | 4 | P4.J2 |
| R4.1 | complex | WHILE a stream is on screen or an owner's play is being started WHEN a soak torrent ask finds no peer at all on SSID `Employee` with WARP off THE SYSTEM SHALL NOT switch WARP and SHALL answer 409 `soak_held` with reason `warp_frozen`, writing no `stream_play_log` row and no channel failure | 5 | P5.J1 |
| R4.2 | complex | WHILE a stream is on screen or an owner's play is being started WHEN the last hold of a WARP this service switched on for a soak ask is released THE SYSTEM SHALL leave WARP on and put it back off only once nothing is on screen or being started | 5 | P5.J2 |
| R4.3 | complex | WHILE nothing is on screen or being started WHEN a soak torrent ask finds no peer at all on SSID `Employee` with WARP off THE SYSTEM SHALL switch WARP on and ask the torrents again, as any torrent play does | 5 | P5.J3 |
| R5.1 | complex | WHILE the on-screen player reported a stall within the last 30 s, or a buffer under 10 s while playing WHEN a soak play is asked THE SYSTEM SHALL answer 409 `soak_held` with reason `screen_pressure` and start nothing | 5 | P5.J4, P5.J7 |
| R5.2 | event | WHEN the on-screen player reports a stall, or a buffer under 10 s while playing, while a soak session holds a torrent THE SYSTEM SHALL let go of that torrent, end the soak session with its `stream_play_log` row ended `yielded`, and refuse to continue that session | 5 | P5.J5, P5.J7 |
| R5.3 | event | WHEN a soak ask ends and a stream was on screen or an owner's play was being started at any time since the ask began THE SYSTEM SHALL write its `stream_play_log` row with `shared_line = true` | 5 | P5.J6, P5.J7 |
| R5.4 | ubiquitous | THE SYSTEM SHALL leave `shared_line` rows out of the stream health view's figures and its could-not-be-played list and SHALL report how many it left out as `shared_line` | 2 | P2.J2 |
| R6.1 | event | WHEN `soak.py` plays a title THE SYSTEM SHALL send `screen: "soak"` in the ask and, on a 409 `soak_held`, wait and ask the same title again without counting it as tried | 6 | P6.J1, P6.J4 |
| R6.2 | ubiquitous | THE SYSTEM SHALL describe the soak screen in `docs/guide/streaming.md` and state its rules in `CLAUDE.md`, with `npm run docs:check` passing | 6 | P6.J2 |
| R6.3 | optional | WHERE the throwaway daemon of verify-notesd runs with `--direct-stream --torrent` THE SYSTEM SHALL play a soak ask end to end through the fake CLI, and the feature map SHALL name that journey | 6 | P6.J3 |

## Scope

**In scope:** a second Chrome for soak plays (`claude/streaming`), the `screen: "soak"` play target over HTTP, the separation of soak sessions from everything that reads "the stream on screen", a priority in the streaming Chrome's queue, the WARP freeze, the line yield, the play log's `soak` / `shared_line` / `yielded` marks and the health view's reading of them, the soak driver's ask, docs and the verify map.

**Out of scope, and why:**
- A `screen` parameter on the MCP tool `direct_stream_play`: the soak driver speaks HTTP, and no client was asked to soak through MCP.
- Cloud plays on the soak screen: a cloud resolve cannot leave the streaming Chrome, and the request is the torrent soak.
- The torrent site indexes' background tabs in the streaming Chrome (1337x, ext.to, rutracker): already out of sight and off the queue.
- Torrent ranking, `titleSearchExclusion`, the subtitle rounds: untouched.
- Throttling a single torrent's download rate: the engine has no per-torrent limit; the yield ends the soak session instead.
- WARP held by a download the owner asked for (`downloads/warp.ts`): its rules stay as they are.

## Invariants

1. The tree builds, `npm run typecheck` and `npm test` pass at the end of every phase; a phase that changes the schema or a route also passes `npm run test:int`.
2. Without `screen: "soak"` in the ask, every play behaves exactly as before this plan set: same answers, same rows, same Chrome calls. Existing tests are not weakened to fit.
3. No test, and no throwaway daemon, starts a Chrome, touches the network, the real `~/.claude` or WARP: the soak Chrome is reached only through the injected runner (`DirectStreamRunner`, the fake CLI) and through `evaluate` seams in `claude/streaming` tests.
4. Nothing ever drives the owner's everyday Chrome; the soak Chrome is one notesd started itself (profile `notesd-soak-chrome`), and a soak open never sends a command to the streaming Chrome (profile `notesd-stream-chrome`).
5. `PlayLog` stays unable to fail, delay or change a play; `PlayLogRepo` stays the only writer of `stream_play_log`; `MoviesRepo` the only writer of `movie_*`.
6. `warp-cli` and `netsh` run only in `claude/streaming/warp.mjs`; a WARP the owner turned on is never switched.
7. `titleSearchExclusion` and the `/sync-subtitle` rounds are not touched.
8. Docs follow the code in the same phase: a new route field goes into `scripts/docs/httpRoutes.ts` + `npm run docs:gen`, a new environment variable gets its row in `docs/guide/reference/configuration.md`, in the phase that adds it (`tests/unit/docs/reference.test.ts` enforces it).
9. Wall-clock intervals that decide behaviour (the 30 s stall window) are measured with an injected clock; tests never sleep on real time.

## Interface contracts (fixed here so the phases agree)

**C1 — soak Chrome (phase 1 provides).**
- `claude/streaming/cdp.ps1` gains `-ProfileName` (`notesd-*` only, default `notesd-stream-chrome`) and `-Soak` (switch); its existing `-Port` (default 9333) is reused. With `-Soak`: Chrome is started with the soak flags (window off-screen, `--mute-audio`, `--autoplay-policy=no-user-gesture-required`, `--disable-background-timer-throttling`, `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`, `--disable-background-media-suspend`, `--disable-features=CalculateNativeWinOcclusion`), and `-Show`, a `-WindowState` other than `normal`, `-CloseOtherTabs`, `-CloseHosts`, the streaming profile and port 9333 are refused (`soak_refused`); a soak window that cannot be placed is `no_window`.
- Constants exported from `claude/streaming/chrome.mjs`: `SOAK_PROFILE = 'notesd-soak-chrome'`, `SOAK_PORT = 9334`, and `cdpArgs(...)` (the argument list, pure). `evaluateInChrome(origin, expression, { screen: 'soak', ... })` passes `-ProfileName notesd-soak-chrome -Port 9334 -Soak`; `screen: 'main'` (default) passes exactly today's arguments.
- `cli.mjs open <http://localhost:<port>/...> --screen soak` (never with `--fullscreen`: exit 2): assigns the whole `href` (query included) in the soak tab, calls no `start()`, prints `{"ok":true,"url":…,"screen":"soak","fullscreen":false,"started":null}`; failures print `{"ok":false,"url":…,"error":…,"detail":…}` as `open` does today.
- `cli.mjs soak-proof [--seconds <n>]` (default 60, minimum 5) plays a local clip (no torrent, no network) in the soak window and prints `{"ok":true,"passed":…,"seconds":n,"played_ratio":0..1,"played_s","wall_s","loops","stalls","dropped_frames","hidden":{visibility_state, focused, off_screen, minimized, window}}`; `passed` and exit 0 only when `played_ratio >= 0.95` **and** the window was off-screen, not minimized and `visible` to the page. The real run is recorded in `.workflows/plan/soak-screen/phase-1-proof.json`.

**C2 — play log marks (phase 2 provides).**
- `stream_play_log.soak boolean not null default false`, `stream_play_log.shared_line boolean not null default false`; `ended` also allows `'yielded'` (`StreamPlayEnd`); check `stream_play_log_shared_line_check (soak or not shared_line)`: only a soak row can be on a shared line. Migration `drizzle/0049_stream_play_log_soak.sql`.
- `PlayAsk` gains `soak?: boolean` and `sharedLine?: boolean` (both read when the row is written: `answered`, `failed`, `site`); `sharedLine` without `soak` is written `false`. A failed soak ask with `sharedLine` writes `soak = true, shared_line = true`, which the check allows.
- `PlayLog.shared(sessionId: string): void`: marks an open soak play's row `shared_line`, sticky: written at once and kept on every later write and at the end. A no-op for a session that is not open or not a soak play. In `PlayLogSink` and `PlayLogFeed`. Phase 5 sets `ask.sharedLine` only on soak asks and calls `shared()` only for soak sessions' reports.
- `ReattachedRow` carries `soak` and `sharedLine`, so a carried-on play keeps its marks.
- `PlayLog.ended(session, 'yielded')` is valid.
- `HealthAnswer` gains `shared_line: number` (rows left out); `shared_line` rows are in no figure and not on the could-not-be-played list.

**C3 — soak target (phase 3 provides).**
- `playBody`: optional `screen: z.literal('soak')`.
- `DirectStreamService.play / playWithin (input, { resumeS?, provider?, magnet?, screen?: 'soak' | null })`. `playKey` distinguishes the screen.
- `StreamSession.screen: 'main' | 'soak'` (set by the store; default `'main'`; `playDirect` sets `'soak'` once the session exists).
- `PlayTrack.soak?: boolean` (`PlayInFlight.soak: boolean`): `begin` hands the play's entry down as `track`, so inside the play (`torrentSession`, `magnetSession`) a soak play is `track?.soak === true`. This is the one threading of the soak flag; phases 4 and 5 read it.
- The soak page's address is `${pageBase()}/stream/<id>?screen=soak` (the play's `page_url`). The page (`web/src/stream`: `screenFromLocation`, `ControllerDeps.screen`) sends `screen: "soak"` with `POST /api/stream/continue` (`continueFrom.screen`, `ContinueFrom.screen`); `continueSession` answers a soak session it no longer holds with 403 `unknown_session` and makes nothing, so a soak play never comes back as a `main` session after a restart. `switchEpisode` throws `no_episode` (404) for a soak session before any neighbour is looked up, so the previous/next buttons never make a `main` session of a soak page either; the address bar keeps `?screen=soak` whenever the page moves to another session.
- `DirectStreamError` code `soak_off` → 503 `{error: 'soak_off', message}`.
- `DirectStreamConfig.soakScreen?: boolean` from `NOTESD_SOAK_SCREEN` (default on; unset in a `Config` literal: off). `DirectStreamServiceOptions.soakScreen?: boolean`.
- Soak open: `runner(['open', pageUrl, '--screen', 'soak'])` on a queue of its own (`soakChain`), never `serial()`.
- `torrentsOnScreen()` and `starting()` leave soak out; `watched()` ignores a soak session.
- `MovieStreams.recordSoakChannel(session): Promise<void>` (ensures the title, records the `torrent` channel; no play row, no event).
- The fake CLI (`tests/fixtures/direct-stream/fake-cli.mjs`) answers `open … --screen soak` with `screen: 'soak'`.
- `verify.sh` passes `NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}` under `--direct-stream` (a caller's value passes through).

**C4 — owner first (phase 4 provides).**
- `serial(job, priority: 'normal' | 'low' = 'normal')`: a `low` job starts only when no `normal` job is queued or running ahead of it.
- `subtitleText(input, { deadlineS?, outside?, low?: boolean })`; `SubtitleLender = (ref, { deadlineS, low? })`.
- `TorrentResolveOptions.soak?: boolean`, carried to the subtitle chain's tier context (`PlayFacts.soak`, `SubtitleContext.soak`). Set from C3's `track?.soak` in `torrentSession` / `magnetSession`, from a new `diskSession(ref, resumeS, soak = false)` parameter (passed by `playDirect`), and from `session.screen` in `awayFromTorrent` / `nextTorrent`.
- The private `chain` field is replaced by the two-priority queue; a `low` job whose caller timed out still runs once (accepted, see Decisions).
- `DirectStreamServiceOptions.screenBusy?: () => boolean` (true while a non-soak stream is on screen or an owner's play is being started), wired in `start.ts`.

**C5 — screen guard (phase 5 provides).**
- `src/directStream/screenWatch.ts`: `class ScreenWatch { busy(): boolean; busySince(at: Date): boolean; pressure(): boolean; note(report): void; onPressure(listener): void }`; phase 4's `screenBusy` is wired to `screenWatch.busy`.
- `positionBody` gains optional `buffer_s`; the player page sends it.
- `DirectStreamError` code `soak_held` with `reason: 'warp_frozen' | 'screen_pressure'` → 409 `{error: 'soak_held', reason, message, attempts}`.
- `throughWarp(ref, out, again, soak)` gets C3's `track?.soak` (via phase 4's `soak` local); `soakAsks` (the soak plays being started) is used only by the yield. `continueSession` also refuses a session that yielded (403 `unknown_session`).

## Phases

| # | Title | Satisfies | Package | Files | Depends on | Difficulty | Plan | TaskID | Card |
|---|-------|-----------|---------|-------|-----------|------------|------|--------|------|
| 1 | The soak Chrome | R1 | `claude/streaming` | 8 | — | HARD | `.workflows/plan/soak-screen/phase-1.md` | P1-NOTES-SK01 | — |
| 2 | Play log marks: soak, shared line, yielded (complete) | R2, R5 | `src/directStream/playLog`, `src/db` | 25 | — | NORMAL | `.workflows/plan/soak-screen/phase-2.md` | P1-NOTES-SK02 | — |
| 3 | The soak play target, kept off the screen (complete) | R1, R2, R3, R6 | `src/directStream`, `src/http`, `src/movies`, `web/src/stream` | 21 | 2 | HARD | `.workflows/plan/soak-screen/phase-3.md` | P1-NOTES-SK03 | — |
| 4 | The owner's play goes first | R3 | `src/directStream` | 17 | 3 | NORMAL | `.workflows/plan/soak-screen/phase-4.md` | — | — |
| 5 | Screen guard: WARP freeze and line yield | R4, R5 | `src/directStream`, `src/http`, `web/src/stream` | 20 | 2, 3, 4 | HARD | `.workflows/plan/soak-screen/phase-5.md` | — | — |
| 6 | Driver, guide, rules and the verify map | R6 | `docs`, `.claude/skills/verify-notesd`, soak driver | 6 | 1, 3, 5 | NORMAL | `.workflows/plan/soak-screen/phase-6.md` | — | — |

Phases 2, 3 and 5 each serve more than one R. The couplings are real: one schema migration carries both the `soak` mark (R2) and the `shared_line` / `yielded` marks (R5); the soak target (R1) cannot ship without its separation from the screen (R2), since a soak session that counted as on screen would write the owner's state; and the soak's own open queue (R3.1) is how the target opens at all. Phases 3, 4 and 5 all edit `service.ts`, `directStreamApi.ts` / `start.ts` in that order, and each later plan quotes the earlier phase's result by symbol. Phase 3 also carries one line of R6 (`verify.sh`'s `NOTESD_SOAK_SCREEN` pass-through), because its own journeys and phase 5's J7 run throwaway daemons before phase 6 lands. File counts are after reconciliation (phase 1 +1: the proof record; phase 3 +7: the soak page's restart safety and the `verify.sh` line; phase 6 −1: that line; phase 2 counted per file: 25).

### Phase 1 — The soak Chrome
**Satisfies:** R1
**Criteria:** R1.1, R1.2
**Owns:** `claude/streaming/cdp.ps1` (`-ProfileName`, `-Soak`, the existing `-Port`), `claude/streaming/chrome.mjs` (`screen: 'soak'`, `SOAK_PROFILE`, `SOAK_PORT`, `cdpArgs`), `claude/streaming/direct/cli.mjs` (`open --screen soak`, `soak-proof`), a local proof page, clip and `soakProof.mjs` under `claude/streaming/direct/`, their unit tests (`tests/unit/scripts/soakChrome.test.ts`), and the real proof run on this machine with its numbers recorded in `.workflows/plan/soak-screen/phase-1-proof.json` (contract C1).
**Does not touch:** anything under `src/`, `web/`, `docs/guide/`; `tab.ps1`, `torrent/browser.mjs` and the sites' `play.mjs` keep driving the streaming Chrome with their defaults.
**Exit criteria:** `open --screen soak` drives only the soak Chrome (asserted through the `evaluate` seam and by reading the arguments cdp.ps1 would get); `soak-proof` ran for real on this machine and passed (≥ 0.95, the window off-screen, not minimized, `visible` to the page), recorded in `.workflows/plan/soak-screen/phase-1-proof.json`; `npm test` passes.

### Phase 2 — Play log marks: soak, shared line, yielded
**Satisfies:** R2, R5
**Criteria:** R2.6, R5.4
**Owns:** `src/db/schema.ts` (`streamPlayLog`: `soak`, `sharedLine`, `ended` check with `yielded`, `stream_play_log_shared_line_check`), `drizzle/0049_stream_play_log_soak.sql` via `npm run db:generate`, `src/directStream/playLog/{types,log,repo,health}.ts`, the health route text in `scripts/docs/httpRoutes.ts` / `direct_stream_health` tool / `web/src/moviesApi.ts` / `web/src/components/movies/HealthPage.tsx` reading `shared_line`, `docs/guide/movies.md` ("Stream health" bullet) and `features/movies.md` (Stream health entry), generated reference docs, tests (contract C2). `src/db/moviesTransfer.ts` needs no change (columns are read from the table).
**Does not touch:** `service.ts`, `directStreamApi.ts`'s play and position routes (phase 3 and 5 call the new API).
**Exit criteria:** a `PlayAsk` with `soak: true` writes `soak = true` on answered and failed rows; `shared()` and `sharedLine` write `shared_line = true`; `ended('yielded')` passes the check; the health view leaves `shared_line` rows out and counts them; `npm test` and `npm run test:int` pass.

### Phase 3 — The soak play target, kept off the screen
**Satisfies:** R1, R2, R3, R6 (the `verify.sh` pass-through only)
**Criteria:** R1.3, R1.4, R1.5, R2.1, R2.2, R2.3, R2.4, R2.5, R2.6, R2.7, R3.1
**Owns:** `playBody.screen` and the play route, `DirectStreamService` (`screen` option, `PlayTrack.soak`, `playKey`, `starting`, `torrentsOnScreen`, `watched`, the soak open on `soakChain` at `?screen=soak`, one soak session at a time, `soak_off`, `continueSession`'s refusal of a lost soak session, `switchEpisode`'s refusal of a soak session), `StreamSession.screen`, `continueFrom.screen`, the position route's soak branch (no `StreamLive`, no `replaced` of the owner's play, no `recordPosition`, no previews priority; play log still fed; `recordSoakChannel` once), `MovieStreams.recordSoakChannel`, the soak page's restart safety in `web/src/stream` (`screenFromLocation`, `ControllerDeps.screen`, the continue body, the address bar), `NOTESD_SOAK_SCREEN` in `src/config.ts` with its configuration row and its `verify.sh` pass-through line, `scripts/docs/httpRoutes.ts` (play, continue, position) + `docs:gen` on top of phase 2's entry, the fake CLI, tests (contract C3).
**Does not touch:** `claude/streaming/*` (phase 1), `playLog/*` internals (phase 2), `serial()`'s ordering, the borrow tier and `diskSession`'s soak parameter (phase 4), WARP, the yield and the page's `buffer_s` (phase 5), the feature map and `soak.sh` (phase 6).
**Exit criteria:** every criterion above shown by a unit or integration test through the injected runner; a soak page's continue after a restart is refused (J10); a play and a continue without `screen` are byte for byte as before; `npm test` and `npm run test:int` pass.

### Phase 4 — The owner's play goes first
**Satisfies:** R3
**Criteria:** R3.2, R3.3
**Owns:** `serial(job, priority)` in `service.ts` (replacing the `chain` field), `subtitleText`'s `low`, `TorrentResolveOptions.soak` and its way to the subtitle chain (`torrent/source/*`, `torrent/subtitles/{chain,borrow}.ts`) from C3's `track?.soak` and `diskSession`'s new `soak` parameter, `startTorrents.ts`'s `screenBusy` beside `lend`, `DirectStreamServiceOptions.screenBusy` and its wiring in `start.ts`, tests (contract C4).
**Does not touch:** the position route, WARP, `ScreenWatch` (phase 5 replaces the `screenBusy` wiring with it).
**Exit criteria:** a queued `low` job runs after a `normal` job queued later; a soak session's borrow tier is `skipped` while `screenBusy()`; non-soak plays' subtitle chains unchanged; `npm test` passes.

### Phase 5 — Screen guard: WARP freeze and line yield
**Satisfies:** R4, R5
**Criteria:** R4.1, R4.2, R4.3, R5.1, R5.2, R5.3
**Owns:** `src/directStream/screenWatch.ts` (busy, busy-since, pressure from the on-screen page's `stats` deltas and `buffer_s`), `positionBody.buffer_s` and the page's sending of it (`web/src/stream/positionReports.ts`, `PositionReport` in `session.ts`), the soak gate (`soak_held`), the yield of a playing soak session (torrent let go, `ended('yielded')`, `continueSession` refused for it), `throughWarp`'s soak freeze (from C3's `track?.soak`) and `WarpHolds`' deferred put-back, the `shared_line` wiring (`ask.sharedLine`, `playLog.shared`), `soak_held` in `directStreamErrorResponse`, route docs on top of phase 3's (`docs:gen`), tests (contract C5).
**Does not touch:** `claude/streaming/warp.mjs`, `downloads/warp.ts`'s rules, the play log's internals (phase 2).
**Exit criteria:** every criterion above shown by tests with an injected clock and a fake WARP switch; an owner's torrent play still switches WARP exactly as before; `npm test` and `npm run test:int` pass.

### Phase 6 — Driver, guide, rules and the verify map
**Satisfies:** R6
**Criteria:** R6.1, R6.2, R6.3
**Owns:** `~/mcp-notes-data/soak/soak.py` (edited in place, dated backup beside it: `screen: "soak"`, the `soak_held` wait, a self-test against a fake server), `docs/guide/streaming.md` ("The soak screen" with phase 1's measured numbers read from `.workflows/plan/soak-screen/phase-1-proof.json` and reported as a throttling proof, "The rules in the code"), `CLAUDE.md` (Only what notesd started, WARP, single writers, tests), `.claude/skills/verify-notesd/features/{direct-streaming,README}.md` and `scripts/direct-stream/soak.sh`.
**Does not touch:** `src/`, `web/`, `claude/streaming/`, `verify.sh` (phase 3's line), `docs/guide/movies.md` and `features/movies.md` (phase 2), the generated reference docs.
**Exit criteria:** the driver's self-test passes; `npm run docs:check` passes; the soak journey passes against a throwaway daemon.

## Reconciliation Log

| Conflict | Phases | Resolution |
|---|---|---|
| Gap: after a daemon restart a soak page posts `/api/stream/continue`, gets a `main` session, and its reports feed StreamLive and write `movie_plays` (R2.1, R2.2 broken). Phase 3 handed it to phase 5; phase 5 recorded it as "not done anywhere" | 3, 5 | Assigned to phase 3 (owns `StreamSession.screen` and the soak open). The soak page's address is `/stream/<id>?screen=soak`; `web/src/stream` reads it (`screenFromLocation`, `ControllerDeps.screen`), sends `screen: "soak"` with its continue and keeps it on the address bar; `continueFrom.screen` → `continueSession` answers a soak session it no longer holds 403 `unknown_session` after its alive check. Tests: `soakScreen.test.ts` "restart", `web/src/stream/soakPage.test.tsx`; journey P3.J10. Phase 5's plan now says closed by phase 3; its `yielded` refusal stays (head of `continueSession`, no overlap) |
| Unmet assumption / contract drift: how a soak play is known inside the play. Phase 3 set `session.screen` only after the session exists; phase 4 required "the screen in scope" in `torrentSession` / `magnetSession` and offered two shapes; phase 5 keyed a `soakAsks` set by `PlayTrack` identity and "did not rely on" phase 4 | 3, 4, 5 | One threading: phase 3's `PlayTrack.soak?` (declared `soak: boolean` on `PlayInFlight`, which `begin` hands down as `track`). Phase 4 reads `const soak = track?.soak === true;` in `torrentSession` / `magnetSession` (no new parameters there), adds `diskSession(ref, resumeS, soak = false)` and passes `options.screen === 'soak'` from phase 3's `playDirect` line (quoted). Phase 5 passes that `soak` local to `throughWarp`; its `isSoak` is removed, `soakAsks` kept only for `yieldToScreen`; its `PlayTrack` replacement keeps phase 3's `soak?` |
| Unmet assumption: phase 4's Step 8 was conditional ("if phase 3 put it somewhere else ...") | 4 | Rewritten against phase 3's real code: the `playDirect` torrent line as phase 3 leaves it, the `soak` local, the `diskSession` signature and its two owner callers |
| Contract drift: C1 said exit 0 at `played_ratio >= 0.95`, listed `-Port` as new, and lacked `--disable-background-media-suspend` | 1 | C1 rewritten to phase 1's plan: `passed` needs ≥ 0.95 and an off-screen, not minimized, `visible` window; `-Port` reused; the extra flag; `soak_refused` / `no_window`; `cdpArgs`; the record file |
| Gap: phase 1 recorded its proof numbers only "in the phase's report"; phase 6 had to grep `.workflows/` for them | 1, 6 | Phase 1 Step 8 writes `.workflows/plan/soak-screen/phase-1-proof.json` (`{at, what, open, before, after, proof}`), listed in its Files and exit criteria; phase 6 Step 0 / Step 7 read that file |
| Phase 6's guide paragraph offered to report "the comparison of a soak-screen play and an on-screen play of the same torrent" that no phase measures | 1, 6 | The **Measured** paragraph now reports the local-clip throttling proof with its numbers (played_s, wall_s, ratio, stalls, dropped frames, window state) and says no same-torrent comparison was made (Decision below) |
| Contract drift: C2 said `shared()` writes "with the next write and at the end"; phase 2 writes at once too, is a no-op for a non-soak session and adds `stream_play_log_shared_line_check` | 2, 5 | C2 rewritten to phase 2's plan. Checked phase 5: `ask.sharedLine` is set only through `soakAsk` (soak asks), `shared()` is called only in the position route's soak branch; a failed soak ask with `sharedLine` writes `soak = true, shared_line = true`, which the check allows |
| File collision: `scripts/docs/httpRoutes.ts` and the generated `http-api.md` edited by 2, 3, 5 | 2, 3, 5 | Different entries (health; play, continue, position; play, continue, position). Phase 3 and phase 5 each say they edit the text as the earlier phase left it and re-run `npm run docs:gen` on top of it; phase 5's continue anchor (`400 \`invalid_body\`. Same-origin only.`) survives phase 3's inserted sentence. `configuration.md` gets `NOTESD_SOAK_SCREEN` in phase 3 only |
| Ordering violation: `verify.sh`'s `NOTESD_SOAK_SCREEN` line was phase 6's, but phase 3's J1–J10 and phase 5's J7 run throwaway daemons before phase 6 | 3, 6 | Moved to phase 3 (Step 9c), the phase that adds the variable; R6 follows the step (phase 3 Satisfies R6 for that line; Requirements row R6 → 3, 6). The pass-through form keeps J9's `NOTESD_SOAK_SCREEN=off $V up --torrent` working (`--torrent` implies `--direct-stream`). Phase 6 Step 2 now only checks the line is there; its Files, rollback and principles no longer name it |
| Follow-on of the restart fix: phase 3's R1.3 test and J1, phase 6's `soak.sh` and J3 expected the soak page at `/stream/<id>` | 3, 6 | All four now expect `/stream/<id>?screen=soak` (phase 1's `openInSoakChrome` assigns the whole href) |
| Possible overlap of docs: phase 2 edits `docs/guide/movies.md` (Stream health) and `features/movies.md`; phase 6 owns `docs/guide/streaming.md`, `CLAUDE.md`, `features/direct-streaming.md` | 2, 6 | No overlap. Phase 6's handoff on `movies.md` is answered by phase 2 (its bullet; `health.png` stays true with no shared-line row, not retaken); phase 6's handoff text says so |
| Risk: a soak borrow that timed out leaves its `low` job queued; it still runs | 4 | Accepted with its bound (Decision below); written into phase 4 Step 1 as an accepted limit |
| Recorded limit: a soak torrent resolve in flight when pressure begins cannot be aborted | 5 | Checked against R5.2: no contradiction (Decision below); phase 5's Handoffs carry the bound |
| Deleted-then-used check: phase 4 deletes `DirectStreamService.chain`; phase 3 adds `soakChain` right after it and `soakQueue` | 3, 4 | No use of `this.chain` after phase 4 (phase 3's code uses `soakChain` only); phase 4 Step 1 says `soakChain` / `soakQueue` stay |
| Sequential edits of `service.ts`, `directStreamApi.ts`, `start.ts`, `types.ts`, `sessions.ts`, `positionRoute.test.ts`, `directStreamStart.test.ts` by 3 → 4 → 5 | 3, 4, 5 | Every later plan anchors to symbols and quotes the earlier phase's result (phase 5's `begin`, `play`/`playWithin`, `playDirect`, the position route's soak branch, phase 4's `screenBusy` closure; `DirectStreamErrorCode` keeps `soak_off` beside `soak_held`) |
| Round 2 gap: the soak page's previous/next episode buttons (`switchEpisode`) made a new session with `sessionFor`, which is `main` and may resolve in the streaming Chrome; the page's address kept `?screen=soak` (phase 3's `onSession`) but the daemon did not | 3, 6 | Phase 3 Step 5l: `switchEpisode` throws `no_episode` (404) for a soak session before `neighborsOf`; `httpRoutes.ts` episode text, a `soakScreen.test.ts` test ("another episode"), J10's `-t` widened to it; phase 6's guide paragraph names it. Checked the other session changes: the daemon's source moves keep the same session object (`screen` stays), a carry-on is refused (4f′), the address bar keeps the mark (9b) |
| Round 2: `plan_graph.py` could not read the write sets of phases 2, 5 and 6 (`path:line` cells, several paths in one cell), so it saw 13 / 14 / 11 files and missed shared files (`httpRoutes.ts` 2→3→5, `directStreamApi.ts`, `start.ts`, `types.ts`, `sessions.ts`, `web/src/stream/session.ts` 3→5) | 2, 5, 6 | Files tables rewritten one bare path per row, the line anchors moved into "What changes" (no content change). Every shared file is written in different waves (dependencies are a chain from wave 1 on) |
| Round 2: phase 1's Files row and phase 6 Step 7 gave the proof record as `{at, open, after, proof}`; phase 1 Step 8's `jq -n` writes `{at, what, open, before, after, proof}` | 1, 6 | Both now name Step 8's shape |
| Phase table: file counts and difficulty were estimates | all | Filled from the planners and adjusted for the moves: 8 / 24 / 21 / 17 / 20 / 6; HARD, NORMAL, HARD, NORMAL, HARD, NORMAL |

## Decisions

| Fork | Chosen | Rung |
|---|---|---|
| Item 2 says a soak play never writes "the title's last-played channel"; the soak exists to put titles in the registry, and the Stream side lists a torrent title only through that channel row | the soak records the `torrent` channel (R2.3) and writes no `movie_plays` row, play event or watch state (R2.2) | 4: the index's Why (the soak's product), over the letter of one clause |
| Which plays may ask for the soak screen | torrent plays only (`provider: "torrent"` or a magnet); anything else is 400 | 5: the user's raw input ("unbounded torrent soak") |
| What "the soak pauses" means for a soak session already playing | the session is ended and its torrent let go (`yielded`); new asks are held with 409 `soak_held` | 6: convention (the engine has no per-torrent throttle; downloads already yield by letting go) |
| Whether a held ask is logged | no row, no channel failure: a hold says nothing about the title | 4: the Why ("so health does not read them as a bad torrent") |
| Whether a soak play in flight makes the daemon `busy` | no: `starting` and `busy` leave it out, so a restart and the canary do not wait on an unbounded soak | 5: raw input ("never count as on screen") |
| How the soak Chrome is muted | Chrome's `--mute-audio`; the page runs in its normal mode (not `?muted=1`, which changes the player's behaviour) and is never given the `start()` gesture | 5: raw input ("still measures a real player") |
| Thin-buffer and stall thresholds | a stall within the last 30 s, or under 10 s buffered while playing | 6: convention (the page reports every 5 s; the live TTL is 20 s) |
| A `screen` parameter on the MCP play tool | none; HTTP only | 6: convention (YAGNI; the driver speaks HTTP) |
| Where `soak.py` lives | stays outside the repo, edited in place with a dated backup | 6: convention (it holds the owner's own rules and state files) |
| A soak page whose session a restart ended: carry it on as a soak session, or refuse it | refused: `continueSession` answers 403 `unknown_session` for `screen: "soak"` after its alive check (an alive soak session is still answered `continued: false`); the driver asks its next title. A carried-on soak session would bypass `soak_off`, the pressure gate and one-at-a-time, which all sit in `play` | 6: convention (a `?muted=1` page never carries on; every play start goes through `play`'s checks) |
| A soak page's previous/next episode: carry the soak mark to the new session, or refuse | refused with `no_episode` (404) before any neighbour is looked up; the page keeps playing what it has | 6: convention, as the row above (a new session made outside `play` would bypass `soak_off`, the pressure gate and one-at-a-time, and `sessionFor` may resolve in the streaming Chrome) |
| How a soak play is known inside the play (an explicit `screen` parameter on five functions, a set keyed by track identity, or a flag on the track) | `PlayTrack.soak`, set by `begin` on the `PlayInFlight` it already hands down as `track`; `diskSession` alone gets a `soak` parameter (it has no track); live sessions read `session.screen` | 3: the plans' code blocks (phase 3's `begin` already passes its entry as `track`; phase 4 offered reading it there; one flag cannot disagree with itself) |
| The request's "proof run comparing a soak-screen play with an on-screen play of the same torrent" vs phase 1's local-clip proof | phase 1's `soak-proof` (a local clip in the off-screen soak window, ≥ 95 % of wall time, window off-screen, not minimized, `visible`) is the proof; no same-torrent comparison is run. The risk named is window throttling, which does not depend on where the bytes come from; a torrent comparison would mix in swarm and line noise. The guide reports it as a throttling proof with the measured numbers from `.workflows/plan/soak-screen/phase-1-proof.json` | 4: the Requirements table's R1.2 (the criterion written for that risk) |
| `soak-proof`'s pass: ratio alone (C1 draft) or ratio plus window state (phase 1) | ratio ≥ 0.95 **and** off-screen, not minimized, `visible` | 2: phase 1's exit criteria (a reading from a visible or minimized window proves nothing about the soak window) |
| A soak borrow that timed out while its `low` job still waits in the streaming Chrome's queue: remove the job, or let it run | it runs, accepted with its bound: it starts only when no `normal` job waits, one `low` job runs at a time, and its resolve carries `--deadline-s` ≤ 45 s (`BORROW_DEADLINE_S`), so an owner's job asked meanwhile waits at most that one resolve. Removing it needs an abort seam through `subtitleText` → `resolve` → `resolveSource` → `runResolve` → `serial`, and failing it at its start would still run `resolveSource`'s `recordResolve` hook | 3: the plans' code blocks (phase 4's queue cannot do it in a few lines) |
| A soak torrent resolve already searching when the screen comes under pressure | it runs to its end (no abort seam in the torrent source), bounded by `TORRENT_DEADLINE_MS` (90 s); it then ends `soak_held` / `screen_pressure` before its page opens, its session (if any) is ended and its torrent let go, and it writes no row. Not a breach of R5.2, which is about a soak session holding a torrent: none exists until the resolve returns. New soak asks are held meanwhile (R5.1) | 4: the Requirements table's R5.2 / R5.1 |

## Open Questions

## Rollback

Per phase: revert the phase's commit(s) on `feature/soak-screen`. Phase 2's migration only adds two columns with defaults and widens a check; reverting the code leaves the columns harmless, and a down step is `alter table stream_play_log drop column soak, drop column shared_line` plus the old check. As a whole: do not merge the branch, or revert its merge; then restore `~/mcp-notes-data/soak/soak.py` from its dated backup (the old driver's ask has no `screen` key and works against any daemon). `NOTESD_SOAK_SCREEN=off` in `.env.local` turns the target off without a revert.

## Next

Execute the phases one at a time, starting at phase 1:

    /implement -f .workflows/plan/SOAK_SCREEN_PLAN.md --phase 1

Or run the whole set as a swarm — a session per phase, concurrent wherever `Depends on` allows, resumable on any machine:

    /analyze-orchestrator -f .workflows/plan/SOAK_SCREEN_PLAN.md
