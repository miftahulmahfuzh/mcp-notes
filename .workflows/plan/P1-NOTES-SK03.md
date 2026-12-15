> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/PLAN.md` phase 3. Source: `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/phase-3.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 3: The soak play target, kept off the screen

**Plan set:** `SOAK_SCREEN_PLAN.md`
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Satisfies:** R1, R2, R3, R6 — a torrent play can ask for the soak screen; a soak session never counts as the stream on screen, a daemon restart included; its page opens outside the streaming Chrome's queue; and (R6, "verify.sh pins") `verify.sh` keeps the new variable on for throwaway daemons
**Criteria:** R1.3, R1.4, R1.5, R2.1, R2.2, R2.3, R2.4, R2.5, R2.6, R2.7, R3.1
**Depends on:** Phase 2
**Difficulty:** HARD
**Package:** `src/directStream`, `src/http`, `src/movies`, `web/src/stream` (the soak page's restart safety)

---

## Goal

`POST /api/stream/play` takes `screen: "soak"` for a torrent play (a named `torrent` provider or a magnet): the session is
marked `screen: 'soak'`, its page opens through `open <url> --screen soak` on a queue of its own (never `serial()`), one
soak session at a time, and its play log ask carries `soak: true`. Everything that reads "the stream on screen" or "a
play being started" leaves a soak session out: its position reports never feed `StreamLive`, never mark the owner's
play `replaced`, never write a `movie_plays` row or a play event, and record only the title's `torrent` channel once.
`NOTESD_SOAK_SCREEN=off` turns the target off (503 `soak_off`). A play without `screen` is exactly as before.

## Interface Contract

**Deletes:** none
**Renames:** none
**Creates:**
- `PlayOptions` (`src/directStream/service.ts`): `{ resumeS?, provider?, magnet?, screen?: 'soak' | null }`, the options of `play`, `playWithin`, `begin`, `playNow`, `playDirect`
- `DirectStreamService.refuseSoakOff(options: Pick<PlayOptions, 'screen'>): void` (public: the play route calls it before any write)
- private `DirectStreamService.checkSoak`, `soakQueue`, `soakChain`, `openWith`, `endEarlierSoak`
- `DirectStreamServiceOptions.soakScreen?: boolean`
- `StreamScreen = 'main' | 'soak'` and `StreamSession.screen: StreamScreen` (`src/directStream/sessions.ts`; the store sets `'main'`)
- `DirectStreamErrorCode` `'soak_off'` (`src/directStream/types.ts`) → 503 `{error: 'soak_off', message}` in `directStreamErrorResponse`
- `MovieStreams.recordSoakChannel(session: StreamSessionRef): Promise<void>` (`src/movies/streams.ts`)
- `DirectStreamConfig.soakScreen?: boolean` from `NOTESD_SOAK_SCREEN` (`src/config.ts`; default on; unset in a `Config` literal: off)
- `playBody.screen`: `z.literal('soak').nullish()`, refined: a soak body names `provider: "torrent"` (any case) or a `magnet`, else 400 `invalid_body` (path `screen`)
- `PositionSession.screen?: StreamScreen` in `src/http/directStreamApi.ts`
- the soak page's address `${pageBase()}/stream/<id>?screen=soak` (built by `openPage` for a soak session; the play's `page_url` is that address)
- `ContinueFrom.screen?: 'soak' | null` (`src/directStream/service.ts`) and `continueFrom.screen: z.literal('soak').nullish()` (`src/http/directStreamApi.ts`): `continueSession` answers a soak page whose session this daemon no longer holds with `unknown_session` (403) and makes no session, so a soak play never comes back as a `main` session after a restart
- web (`web/src/stream/`): `screenFromLocation(loc): 'soak' | null` and `continueSession(memory, fetchImpl, screen: 'soak' | null = null)` (`session.ts`); `ControllerDeps.screen?: 'soak' | null` (`playerState.ts`); `StreamApp`'s `screen` prop (`StreamApp.tsx`, read in `main.tsx`); the address bar keeps `?screen=soak` when the page moves to another session
- `verify.sh`'s `--direct-stream` line `NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}` (`.claude/skills/verify-notesd/scripts/verify.sh`): this phase adds the variable and its journeys run on throwaway daemons
- the fake CLI's `open <url> --screen soak` answer `{ok: true, url, screen: 'soak', fullscreen: false, started: null}`
- test files `tests/unit/directStream/soakScreen.test.ts`, `web/src/stream/soakPage.test.tsx`

**Signature changes:**
- `export function playKey(ref, provider, magnet = null)` -> `playKey(ref, provider, magnet = null, screen: 'soak' | null = null)` (the key gains `|soak` only for a soak play; every existing key is byte for byte the same)
- `DirectStreamService.play(input, options: {resumeS?, provider?, magnet?})` -> `play(input, options: PlayOptions)`; same for `playWithin(input, options, waitMs)`
- `PlayTrack` gains `soak?: boolean`, and `PlayInFlight` (which extends it) declares it `soak: boolean`. This is the one way the rest of the set knows a soak play from inside the play: `begin` passes the `PlayInFlight` as the `track` of `playNow`/`playDirect`/`torrentAgain`/`lastTorrentOrIndexes`/`torrentSession`/`magnetSession`, so phase 4 reads `track?.soak === true` there (no new parameter on those functions), and phase 5 does the same for WARP
- `continueSession(input, from: ContinueFrom)`: `from.screen` added (see Creates)
- `switchEpisode(id, to)`: same signature; a soak session throws `no_episode` (404) before any neighbour is looked up (Step 5l), so the previous/next buttons never turn a soak page into a `main` session

**Requires (from earlier phases):**
- Phase 2: `PlayAsk.soak?: boolean` (`src/directStream/playLog/types.ts`), written as `stream_play_log.soak` on `answered` and `failed` rows; `PlayLog.ended(session, 'replaced')` closes an open row as `replaced` (already true today: `ended`'s reason is `Exclude<StreamPlayEnd, 'restart'>`); `PlayLogSink` / `PlayLogFeed` gain `shared` (this phase never calls it; test fakes provide it)
- Phase 1 (contract C1, not a build dependency): the real `cli.mjs open <url> --screen soak` prints `{ok: true, url, screen: 'soak', fullscreen: false, started: null}`. This phase only depends on the `{ok}` shape `parseOpenOutput` already reads; the fake CLI stands in for it in every test.

**Leaves alone (owned by others):**
- `claude/streaming/*` (phase 1)
- `src/directStream/playLog/*` internals, the schema and the migration (phase 2)
- `serial()`'s body and ordering, `subtitleText`, the borrow tier, `TorrentResolveOptions`, `start.ts` (phase 4)
- WARP (`throughWarp`, `torrentWarp.ts`, `WarpHolds`), `soak_held`, `shared_line`, `positionBody.buffer_s`, the page's `buffer_s` (`web/src/stream/positionReports.ts`, `PositionReport` in `session.ts`), `continueSession`'s refusal of a yielded session (phase 5)
- `docs/guide/streaming.md`, `CLAUDE.md`, the verify-notesd feature map and `scripts/direct-stream/soak.sh`, `soak.py` (phase 6)
- the MCP tool `direct_stream_play` gains no parameter (`src/mcp/directStreamTools.ts` is not edited: its `playWithin` call keeps compiling, it passes no `screen`)

## Files

| File | Action | What changes |
|---|---|---|
| `src/directStream/sessions.ts` | modify | `StreamScreen` type (after `SessionLock`, `:78`); `StreamSession.screen` (`:114`); `create()` sets `screen: 'main'` (`:202`) |
| `src/directStream/types.ts` | modify | `'soak_off'` in `DirectStreamErrorCode` (`:149`) |
| `src/directStream/service.ts` | modify | `PlayOptions`; `PlayTrack.soak?` / `PlayInFlight.soak`; `ContinueFrom.screen`; `soakScreen` option; `playKey`'s screen; `watched`, `torrentsOnScreen`, `starting` leave soak out; `play`/`playWithin`/`begin`/`playNow`/`playDirect` take `PlayOptions`; `refuseSoakOff`/`checkSoak`; `openPage` opens a soak page (`?screen=soak`) on `soakChain`, ending the earlier soak session; `continueSession` refuses a lost soak session and its entry has `soak: false`; `switchEpisode` refuses a soak session; `buildDirectStreamService` wires `soakScreen` |
| `src/http/directStreamApi.ts` | modify | `playBody.screen` + refine; the play route passes `screen` and calls `refuseSoakOff` first; `soak_off` → 503; `continueFrom.screen` and the continue route passes it; the position route's soak branch |
| `web/src/stream/session.ts` | modify | `screenFromLocation` (after `mutedFromLocation`, `:234`); `continueSession`'s `screen` parameter (`:600`) |
| `web/src/stream/playerState.ts` | modify | `ControllerDeps.screen` (after `muted?`, `:168`) |
| `web/src/stream/reconnect.ts` | modify | the `continueSession` call (`:124`) passes `host.deps.screen ?? null` |
| `web/src/stream/StreamApp.tsx` | modify | `screen` prop beside `muted` (`:525-536`), into `useController`'s deps (`:233-249`); `browserDeps().onSession` (`:222`) keeps `?screen=soak` |
| `web/src/stream/main.tsx` | modify | `screen={screenFromLocation(window.location)}` |
| `web/src/stream/soakPage.test.tsx` | create | the soak page's address, its continue body, the refused carry-on |
| `.claude/skills/verify-notesd/scripts/verify.sh` | modify | one line under `--direct-stream` (`:331`): `NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}` |
| `src/movies/streams.ts` | modify | `MovieStreams.recordSoakChannel` (after `recordPosition`, `:457`) |
| `src/config.ts` | modify | `DirectStreamConfig.soakScreen` (`:240`); `parseDirectStream` reads `NOTESD_SOAK_SCREEN` (`:1093`) |
| `docs/guide/reference/configuration.md` | modify | `NOTESD_SOAK_SCREEN` row after `NOTESD_STREAM_PREVIEWS` (`:171`) |
| `scripts/docs/httpRoutes.ts` | modify | `POST /api/stream/play` (`:250`), `POST /api/stream/continue` (`:252`), `POST /api/stream/sessions/:id/episode` (`:271`) and `POST /api/stream/sessions/:id/position` (`:273`) describe `screen` / a soak page / a soak session's report |
| `docs/guide/reference/http-api.md` | regenerate | `npm run docs:gen` (never hand-edited) |
| `tests/fixtures/direct-stream/fake-cli.mjs` | modify | header comment (`:19`) and the `open` answer (`:42`) for `--screen soak` |
| `tests/unit/directStream/soakScreen.test.ts` | create | R1.3, R1.4, R1.5, R2.4, R2.5, R2.6, R2.7, R3.1, `playKey`, the restart and episode refusals |
| `tests/unit/directStream/positionRoute.test.ts` | modify | one test: a soak report (R2.1, R2.2, R2.3, fakes) |
| `tests/integration/movies.streams.int.test.ts` | modify | one `describe`: a soak report against the real `MoviesRepo` and `StreamLive` (R2.1, R2.2, R2.3) |
| `tests/unit/config.test.ts` | modify | `soakScreen: true` in the default expectation (`:479`), the `off` and refused values |

## Implementation Steps

Phase 2 has landed when this runs: `PlayAsk` has `soak?: boolean` and `sharedLine?: boolean`, and `PlayLogSink`/`PlayLogFeed`
include `shared`. Line numbers below are today's (`4217d75`); phase 2 does not edit any of these files except through
`PlayAsk`'s type, so they hold.

### Step 1: The session's screen
**File:** `src/directStream/sessions.ts:78`, `:114`, `:202`
**Change:** add the type after `SessionLock` (line 78), the field after `lock` in `StreamSession` (line 114), and `screen: 'main'` in `create()` after `lock: null,` (line 202).
**Code:**
```ts
/**
 * Where a session's page plays: `main`, the streaming Chrome on the owner's screen; `soak`, the soak Chrome notesd starts
 * out of sight (a torrent soak's play, `screen: "soak"`). A soak session is never the stream on screen: it never feeds
 * StreamLive, is never `starting`, pauses no download and fetches no next episode.
 */
export type StreamScreen = 'main' | 'soak';
```
In `interface StreamSession`, directly after `lock: SessionLock;`:
```ts
  /** See StreamScreen: `main` unless a soak play made the session (DirectStreamService.playDirect sets it before the page opens). */
  screen: StreamScreen;
```
In `SessionStore.create`, the literal gains one line after `lock: null,`:
```ts
      lock: null,
      screen: 'main',
```
**Impact:** every session is `main` as before; `StreamSession` literals exist only in the store (checked: `grep -rln "pastedTorrent:" src tests web` finds only `sessions.ts`), so nothing else needs the field.

### Step 2: The `soak_off` error code
**File:** `src/directStream/types.ts:149`
**Change:** one more code.
**Code:**
```ts
export type DirectStreamErrorCode = 'no_source' | 'resolve_failed' | 'open_failed' | 'unknown_session' | 'no_episode' | 'no_subtitle' | 'torrent_off' | 'bad_info_hash' | 'soak_off';
```
**Impact:** `directStreamErrorResponse`'s exhaustive switch no longer type-checks until Step 6 adds its case (same commit). `failureOf` (play log) reads `err.code` generically; a `soak_off` never reaches the play log anyway (it is thrown before `begin`). `src/mcp/directStreamTools.ts:507` maps any code generically.

### Step 3: The soak setting
**File:** `src/config.ts:240` (interface), `:1093` (parse)
**Change:** in `DirectStreamConfig`, after `downloadSsid?: string | null` (line 240):
```ts
  /**
   * `NOTESD_SOAK_SCREEN`, default on: a torrent play asked with `screen: "soak"` (the torrent soak's driver) opens in the
   * soak Chrome out of sight and never counts as the stream on screen (DirectStreamService, the position route).
   * `off`, or unset in a literal: such a play answers 503 `soak_off` and starts nothing.
   */
  soakScreen?: boolean
```
In `parseDirectStream`, after `downloadSsid: env.NOTESD_STREAM_DOWNLOAD_SSID?.trim() || null,`:
```ts
    soakScreen: parseSwitch('NOTESD_SOAK_SCREEN', env.NOTESD_SOAK_SCREEN),
```
**Impact:** `DEFAULT_DIRECT_STREAM_CONFIG` (`:244`) leaves it unset: every test `Config` literal is off. `tests/unit/config.test.ts:479` compares the whole parsed object, so Step 11 updates it.

### Step 4: The service — options, keys, the in-flight entry
**File:** `src/directStream/service.ts`

4a. After `interface PlayTrack` (line 277), before `interface PlayInFlight`, add:
```ts
/** How a play is asked for (`play`, `playWithin`). */
export interface PlayOptions {
  resumeS?: number | null;
  /** A provider's name, or `torrent` / `cloud` (the codenames' kinds): only that one is asked. */
  provider?: string | null;
  /** A magnet link or a bare info hash the owner pasted: only that torrent is opened. */
  magnet?: string | null;
  /**
   * `soak`: the torrent soak's play. Its page opens in the soak Chrome (`open <url> --screen soak`) on a queue of its own,
   * and the session never counts as the stream on screen (StreamScreen). Only with the torrents or a magnet named.
   */
  screen?: 'soak' | null;
}
```
4b. In `interface PlayTrack` (lines 273–277), after `attempts: ResolveAttempt[];`:
```ts
  /**
   * A soak play (`screen: 'soak'`). `begin` hands its PlayInFlight down as the `track` of the play, so everything below
   * it (the torrent source's options, WARP) reads `track?.soak === true`; unset: an owner's play.
   */
  soak?: boolean;
```
In `interface PlayInFlight` (line 279–292), after `naming: boolean;`:
```ts
  /** A soak play (`screen: 'soak'`): never listed in `starting`, so it never makes the daemon busy. */
  soak: boolean;
```
In `interface ContinueFrom` (lines 477–486), after `positionS?: number | null;`:
```ts
  /** `soak`: the page is a soak page (`?screen=soak`). A soak session this daemon no longer holds is never carried on. */
  screen?: 'soak' | null;
```
4c. In `DirectStreamServiceOptions`, after `playLog?: PlayLogSink | null;` (line 372):
```ts
  /**
   * The soak screen (NOTESD_SOAK_SCREEN): true lets a torrent play ask for `screen: 'soak'`. Unset or false: such a
   * play throws `soak_off` and starts nothing.
   */
  soakScreen?: boolean;
```
4d. Replace `playKey` (lines 405–409):
```ts
/**
 * One play in flight per title (a film, an episode), named provider, pasted magnet and screen: another magnet for the same
 * title is another play, and a soak play of a title is never joined to the owner's play of it.
 */
export function playKey(ref: StreamRef, provider: string | null, magnet: string | null = null, screen: 'soak' | null = null): string {
  const title = `${ref.kind}-${ref.tmdbId}${ref.kind === 'tv' ? `-${ref.season}-${ref.episode}` : ''}`;
  return `${title}|${(provider ?? '').trim().toLowerCase()}${magnet === null ? '' : `|${magnetKey(magnet)}`}${screen === null ? '' : `|${screen}`}`;
}
```
4e. In `continueSession`'s `entry` literal (lines 1836–1848), after `naming: false,` add `soak: false,`:
```ts
      const entry: PlayInFlight = {
        ref,
        provider: from.provider ?? null,
        title: refLabel(ref),
        since: this.now(),
        stage: 'carrying on after a restart',
        attempts: [],
        promise: Promise.resolve(null as unknown as PlayAnswer),
        waited: false,
        opened: null,
        failed: false,
        naming: false,
        soak: false,
      };
```
4f′. In `continueSession` (line 1821), directly after the `if (was !== null) { ... }` block that answers a page whose
session is still alive (`continued: false`) or was already carried on, and before `const key = was ?? playKey(ref, null);`:
```ts
    // A soak page (`?screen=soak`) whose session this daemon no longer holds (a restart ended it): never carried on.
    // A carried-on session would be `main`, its reports would make it the stream on screen and write movie_plays.
    if (from.screen === 'soak') {
      throw new DirectStreamError('unknown_session', 'A soak session this daemon no longer holds is not carried on; the soak asks for its next title.');
    }
```
A page still alive here keeps its soak session (`continued: false`, the session object keeps `screen: 'soak'`).
Update `continueSession`'s doc comment: add "A soak page's lost session (`from.screen: 'soak'`) throws `unknown_session` and makes nothing."

**Impact:** `playKey(ref, p, m)` keys are unchanged (`tests/unit/directStream/playInFlight.test.ts:257-262` still pass). A continue without `screen` runs exactly as before.

### Step 5: The service — what reads "on screen", the play entry points, the soak open
**File:** `src/directStream/service.ts`

5a. Add the soak queue field after `private chain: Promise<void> = Promise.resolve();` (line 515):
```ts
  /**
   * The soak Chrome's queue: one soak page opened at a time (its one tab), never on `chain`, so a soak open never waits
   * behind a resolve of the streaming Chrome and never holds one up.
   */
  private soakChain: Promise<void> = Promise.resolve();
```
5b. Replace `watched` (lines 590–600):
```ts
  /**
   * A position report of the session's page (the position route): an episode that is really being watched has
   * its next one fetched to this machine (ahead.ts). Nothing without `ahead`, for a film, for an unknown id, or for a
   * soak session (nobody watches it).
   */
  watched(id: string, report: AheadReport): void {
    const session = this.ahead === null ? null : this.sessions.peek(id);
    if (session === null || session.screen === 'soak') return;
    // A cache holds HLS and plain files: a DASH stream's next episode would most likely resolve to the same provider.
    const cacheable = session.cache !== null || session.source.manifest_kind !== 'dash';
    this.ahead?.watched({ id: session.id, ref: session.ref, via: session.torrent !== null ? 'torrent' : 'cloud', cacheable }, report);
  }
```
5c. Replace `torrentsOnScreen` (lines 612–620):
```ts
  /**
   * The info hashes of the torrents stream sessions hold in the swarm now: a play from a torrent, on screen or being
   * reloaded. A replay from disk holds none (it joins no swarm), and a soak session is never on screen. Downloads give
   * way to these (play first).
   */
  torrentsOnScreen(): string[] {
    const out: string[] = [];
    for (const session of this.sessions.live()) if (session.screen !== 'soak' && session.torrent !== null && session.torrent.held) out.push(session.torrent.infoHash);
    return out;
  }
```
5d. Replace `play` and `playWithin` (lines 672–724), and add `refuseSoakOff` / `checkSoak` right after `playWithin`:
```ts
  /**
   * Opens this daemon's player page for the title full screen in the streaming Chrome. This host's
   * cache of the title (phase 5), when it can be played (`playable`), makes the session with no
   * resolve; otherwise the title is resolved first, as before. `screen: 'soak'`: a torrent's page in the soak Chrome.
   */
  async play(input: StreamRefInput, options: PlayOptions = {}): Promise<PlayAnswer> {
    const ref = toStreamRef(input);
    this.checkSoak(options);
    return this.begin(ref, options).promise;
  }

  /**
   * `play`, answered within `waitMs`: a caller with a time limit of its own (an MCP client gives a tool call about
   * 60 s) gets `pending` with the stage and the attempts so far instead of nothing. The play goes on in the daemon
   * and opens the player by itself; the same call again joins it, or reads its outcome once it has one.
   */
  async playWithin(input: StreamRefInput, options: PlayOptions, waitMs: number): Promise<{ pending: false; result: PlayAnswer } | PendingPlay> {
    const ref = toStreamRef(input);
    this.checkSoak(options);
    const key = playKey(ref, options.provider ?? null, options.magnet ?? null, options.screen ?? null);
    this.sweepOutcomes();
    const kept = this.outcomes.get(key);
    if (kept !== undefined && !this.inFlightNow(key)) {
      // Read once. A session's outcome only while that session lives: an ask after its play ended starts a new play.
      this.outcomes.delete(key);
      const result = kept.result;
      if (result === null) throw kept.error;
      if (isSitePlay(result) || this.sessions.get(result.session.session_id) !== null) return { pending: false, result };
    }
    const entry = this.begin(ref, options);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), Math.max(0, waitMs));
    });
    // A caller that gets the outcome here takes it: the copy kept for a later ask is dropped, or a new ask of the same
    // play (another try of a pasted magnet a minute later) would read this answer again and start nothing.
    let result: PlayAnswer | null;
    try {
      result = await Promise.race([entry.promise, late]).finally(() => clearTimeout(timer));
    } catch (err) {
      this.outcomes.delete(key);
      throw err;
    }
    if (result !== null) {
      this.outcomes.delete(key);
      return { pending: false, result };
    }
    entry.waited = true;
    return {
      pending: true,
      since: entry.since.toISOString(),
      waited_s: Math.round((this.now().getTime() - entry.since.getTime()) / 100) / 10,
      stage: entry.stage,
      attempts: [...entry.attempts],
    };
  }

  /**
   * A soak play (`screen: 'soak'`) while the soak screen is off (NOTESD_SOAK_SCREEN=off): throws `soak_off`. The play
   * route calls it before anything is written (the title's audio language), and every play checks it again.
   */
  refuseSoakOff(options: Pick<PlayOptions, 'screen'>): void {
    if ((options.screen ?? null) === 'soak' && this.opts.soakScreen !== true) {
      throw new DirectStreamError('soak_off', 'The soak screen is off on this machine (NOTESD_SOAK_SCREEN=off).');
    }
  }

  /**
   * `refuseSoakOff`, and a soak play that names neither the torrents nor a magnet: the route answers that 400
   * (`playBody`), so reaching it here is a caller's bug, never a play to start (it would ask the streaming Chrome).
   */
  private checkSoak(options: PlayOptions): void {
    this.refuseSoakOff(options);
    if ((options.screen ?? null) === 'soak' && (options.magnet ?? null) === null && !namesTorrent(options.provider)) {
      throw new Error('direct stream: a soak play names the torrents or a magnet');
    }
  }
```
5e. Replace the loop of `starting` (lines 730–751):
```ts
  /**
   * The plays being started now: asked for and not answered yet, or opened within PLAY_PAGE_GRACE_MS with a page
   * that does not report yet (`onScreen` is the session the stream on screen belongs to). A soak play is never listed:
   * it is never for the screen, so it keeps nothing busy (a restart, the canary, the import's restart wait).
   */
  starting(onScreen: string | null = null): StartingPlay[] {
    const now = this.now().getTime();
    const out: StartingPlay[] = [];
    for (const [key, e] of this.inFlight) {
      if (e.failed || (e.opened !== null && (e.opened.sessionId === onScreen || now - e.opened.at >= PLAY_PAGE_GRACE_MS))) {
        this.inFlight.delete(key);
        continue;
      }
      if (e.soak) continue;
      this.nameIt(e);
      out.push({
        kind: e.ref.kind,
        tmdb_id: e.ref.tmdbId,
        season: e.ref.kind === 'tv' ? e.ref.season : null,
        episode: e.ref.kind === 'tv' ? e.ref.episode : null,
        title: e.title,
        provider: e.provider,
        since: e.since.toISOString(),
        stage: e.stage,
      });
    }
    return out;
  }
```
5f. Replace `begin` (lines 769–821):
```ts
  /** The play of `ref` in flight, or a new one. Its promise is the play's answer; a rejection nobody waits for is logged, not thrown away. */
  private begin(ref: StreamRef, options: PlayOptions): PlayInFlight {
    const provider = options.provider ?? null;
    const soak = options.screen === 'soak';
    const key = playKey(ref, provider, options.magnet ?? null, soak ? 'soak' : null);
    const running = this.inFlight.get(key);
    if (running !== undefined && this.inFlightNow(key)) return running;
    const entry: PlayInFlight = {
      ref,
      provider,
      title: refLabel(ref),
      since: this.now(),
      stage: 'starting',
      attempts: [],
      promise: Promise.resolve(null as unknown as PlayAnswer),
      waited: false,
      opened: null,
      failed: false,
      naming: false,
      soak,
    };
    // The play log's row of this ask (playLog/): written behind the answer, never part of it. A soak ask's row says so.
    const ask: PlayAsk = { at: entry.since, via: 'play', ref, asked: askedOf(provider, options.magnet ?? null), ...(soak ? { soak: true } : {}) };
    this.nameIt(entry);
    entry.promise = this.playNow(ref, options, entry).then(
      (result) => {
        if (isSitePlay(result)) {
          // A streaming site's own player plays it: no page of this daemon will report, so the play is no longer starting.
          entry.opened = { sessionId: '', at: this.now().getTime() };
          entry.stage = `playing on ${result.site}`;
          if (this.inFlight.get(key) === entry) this.inFlight.delete(key);
          this.opts.playLog?.site(ask, result.site);
        } else {
          entry.opened = { sessionId: result.session.session_id, at: this.now().getTime() };
          entry.stage = 'opened: waiting for the player page';
          const session = this.sessions.peek(result.session.session_id);
          if (session !== null) this.opts.playLog?.answered(ask, session);
        }
        if (entry.waited) this.keepOutcome(key, result, null);
        return result;
      },
      (err: unknown) => {
        entry.failed = true;
        if (this.inFlight.get(key) === entry) this.inFlight.delete(key);
        this.logFailedPlay(entry, err);
        this.opts.playLog?.failed(ask, err);
        if (entry.waited) this.keepOutcome(key, null, err);
        throw err;
      },
    );
    // A caller answered `pending` no longer waits: the failure was logged above.
    entry.promise.catch(() => undefined);
    this.inFlight.set(key, entry);
    return entry;
  }
```
A play without `screen` builds the very same `ask` object as before (the spread adds no key).

5g. Replace `playNow` (lines 857–871):
```ts
  /**
   * The play: direct streaming, and when that found nothing to play and no source was named, the streaming sites
   * (`siteFallback`). It runs inside the play in flight, so a caller answered `pending` gets the site's outcome on its
   * next ask, a second ask joins it, and `starting()` lists the play until a site's player starts or every site failed.
   * A soak play never goes to a site (it names the torrents or a magnet anyway).
   */
  private async playNow(ref: StreamRef, options: PlayOptions, track: PlayTrack): Promise<PlayAnswer> {
    const fallback = this.opts.siteFallback ?? null;
    if (fallback === null || options.screen === 'soak' || (options.provider ?? null) !== null || (options.magnet ?? null) !== null) return this.playDirect(ref, options, track);
    try {
      return await this.playDirect(ref, options, track);
    } catch (err) {
      if (!nothingToPlay(err)) throw err;
      return this.playOnSites(ref, err, fallback, track);
    }
  }
```
5h. Replace `playDirect` (lines 898–922):
```ts
  private async playDirect(ref: StreamRef, options: PlayOptions, track: PlayTrack): Promise<PlayResult> {
    const resumeS = options.resumeS ?? null;
    // The owner named a provider ("stream it from VidLink"): only that one is asked, and a cache is passed over.
    // "torrent" asks the torrent source alone: a finished download on this machine first, else the swarm.
    // "cloud" asks the cloud providers alone: this host's stream cache first, and never a torrent, on disk or in the swarm.
    // A soak play (checkSoak) is always one of the first two: it never reads the stream cache or asks the streaming Chrome.
    const only = options.provider ?? null;
    const magnet = options.magnet ?? null;
    // A magnet is the owner's own word for what to play; anything else of a title not out yet is a trailer or a fake.
    if (magnet === null) await this.refuseUnreleased(ref);
    track.stage = "looking at this machine's cache and downloads";
    let session: StreamSession;
    // The owner pasted a magnet: only that torrent is opened, for the title they named. No index, no cache.
    if (magnet !== null) session = await this.magnetSession(ref, resumeS, magnet, track, true);
    else if (only === null) session = await this.sessionFor(ref, resumeS, track);
    else if (namesTorrent(only)) session = (await this.diskSession(ref, resumeS)) ?? (await this.torrentAgain(ref, resumeS, track));
    else if (namesCloud(only)) session = (await this.cachedSession(ref, resumeS)) ?? (await this.cloudAgain(ref, resumeS, track));
    else session = await this.cloudSession(ref, { resumeS, only }, track);
    // The soak's play: its page opens in the soak Chrome, and nothing that reads the stream on screen sees it.
    if (options.screen === 'soak') session.screen = 'soak';
    // Where an automatic move may take the play: nowhere for a provider named, within the kind for a codename or a magnet.
    session.lock = magnet !== null || (only !== null && namesTorrent(only)) ? 'torrent' : only === null ? null : namesCloud(only) ? 'cloud' : 'provider';
    // The owner's own torrent: a dub heard in it is reported, and the play stays on it.
    if (magnet !== null) session.pastedTorrent = session.torrent?.infoHash ?? null;
    track.stage = 'opening the player page';
    track.attempts = session.attempts;
    return this.openPage(session);
  }
```
5i. Replace `openPage` (lines 1368–1394) and add `openWith`, `soakQueue`, `endEarlierSoak` right after it:
```ts
  /**
   * Opens the session's player page: full screen in the streaming Chrome, one at a time like every resolve; or, for a
   * soak session, in the soak Chrome on its own queue, after every earlier soak session lost the soak Chrome's tab.
   */
  private async openPage(session: StreamSession): Promise<PlayResult> {
    const soak = session.screen === 'soak';
    // A soak page knows it is one (`?screen=soak`): after a restart it never asks to be carried on as a main session.
    const pageUrl = `${this.opts.pageBase()}/stream/${session.id}${soak ? '?screen=soak' : ''}`;
    const opened = soak
      ? await this.soakQueue(async (): Promise<OpenOutput> => {
          this.endEarlierSoak(session);
          return this.openWith(['open', pageUrl, '--screen', 'soak']);
        })
      : await this.serial(() => this.openWith(['open', pageUrl, '--fullscreen']));
    if (!opened.ok) {
      throw new DirectStreamError('open_failed', `The player page could not be opened in the ${soak ? 'soak' : 'streaming'} Chrome: ${opened.detail || opened.error}`, {
        reason: opened.error,
        sessionId: session.id,
        pageUrl,
        attempts: session.attempts,
      });
    }
    const where = soak ? ' on the soak screen' : '';
    this.log(
      session.torrent !== null
        ? `[notesd] direct stream: playing ${refLabel(session.ref)} from the torrent ${session.torrent.name} (${session.torrent.state}${session.torrent.candidate === null ? ', from disk' : ''})${where}`
        : session.cache === null
          ? `[notesd] direct stream: playing ${refLabel(session.ref)} from ${session.source.provider}${where}`
          : `[notesd] direct stream: playing ${refLabel(session.ref)} from the cache ${session.cache.id} (${session.cache.state}, ${session.source.provider})${where}`,
    );
    return { page_url: pageUrl, session: await this.sessionInfo(session), attempts: session.attempts };
  }

  /** `cli.mjs open ...`'s answer; a script that could not run is `script_failed`. */
  private async openWith(args: string[]): Promise<OpenOutput> {
    try {
      return parseOpenOutput(await this.runner(args));
    } catch (err) {
      return { ok: false, error: 'script_failed', detail: messageOf(err) };
    }
  }

  /** One soak page opened at a time (the soak Chrome has one tab), on `soakChain`: never on the streaming Chrome's `serial`. */
  private soakQueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.soakChain.then(job);
    this.soakChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * One soak session at a time: a soak page is about to take the soak Chrome's tab, so every earlier soak session lets
   * go of its torrent (and of its play in flight and kept outcome, as `letGo` does) and its play log row ends `replaced`.
   * `PlayLog.ended`, not `replaced`: the earlier page is gone, so its row is written a last time and forgotten (a row
   * its page already closed keeps `closed`). The owner's sessions are never touched.
   */
  private endEarlierSoak(current: StreamSession): void {
    for (const earlier of this.sessions.live()) {
      if (earlier.screen !== 'soak' || earlier.id === current.id) continue;
      this.letGo(earlier.id);
      this.opts.playLog?.ended(earlier, 'replaced');
    }
  }
```
The non-soak open runs exactly `runner(['open', pageUrl, '--fullscreen'])` inside `serial()` with the same `pageUrl` as before (no query), and logs the same lines (`where` is `''`). Phase 1's `openInSoakChrome` assigns the whole `href`, query included.

5j. Update the class comment (lines 501–506), the one sentence about one-at-a-time:
```ts
/**
 * Direct streaming on this host: the registry, resolves through the resolver CLI, sessions and the
 * pass-through. Every resolve and every `open` of the streaming Chrome runs one at a time, since they share it; a soak
 * page opens in the soak Chrome on a queue of its own. Held in AppDeps.directStream; the routes
 * (src/http/directStreamApi.ts) and the tools (phase 7, 8) call it.
 */
```
5k. In `buildDirectStreamService` (lines 2615–2647), add after `playLog: wiring.playLog ?? null,`:
```ts
    soakScreen: ds.soakScreen === true,
```
5l. In `switchEpisode` (line 1781), directly after its `unknown_session` check
(`if (session === null) throw new DirectStreamError('unknown_session', ...);`) and before `neighborsOf`:
```ts
    // A soak page never moves to another episode: the new session would be `main` (it would count as the stream on
    // screen and write movie_plays) and its resolve would reach the streaming Chrome. The soak asks for its next title.
    if (session.screen === 'soak') throw new DirectStreamError('no_episode', 'A soak session does not move to another episode; the soak asks for its next title.');
```
Add to `switchEpisode`'s doc comment: "A soak session throws `no_episode` and makes nothing." The page keeps playing what
it has (a `no_episode` answer is the page's existing `switchError`). The other places a page changes session keep the
soak mark: the daemon's own source moves (`awayFromTorrent`, `nextTorrent`, `switchSource`) replace the source on the
same session object (`screen` stays `soak`); a carry-on is Step 4f′; and the address bar is Step 9b.

**Impact:** every reader of the service's "on screen" state leaves soak out (see Step 9's table). `serial()` is not edited (phase 4 owns its ordering); `openPage`'s main branch still calls `this.serial(...)` with one argument.

### Step 6: The play route and the error answer
**File:** `src/http/directStreamApi.ts:1-15`, `:42-54`, `:65-87`, `:105-128`
**Change:** import `namesTorrent`; `screen` in `playBody`; `soak_off` → 503; the route.

6a. Imports (after line 12, `import { DirectStreamError, type StreamRef } from '../directStream/types.js';`):
```ts
import type { StreamScreen } from '../directStream/sessions.js';
import { namesTorrent } from '../directStream/torrent/source.js';
```
6b. Replace `playBody` (lines 42–54):
```ts
/** `screen: "soak"`: the torrent soak's play, on the soak screen (DirectStreamService.play): a torrent's only. */
const soakScreen = z.literal('soak').nullish();

export const playBody = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('movie'), tmdb_id: tmdbId, season: z.null().optional(), episode: z.null().optional(), resume_s: resumeS.nullish(), provider: providerName.nullish(), magnet: magnetLink.nullish(), audio_lang: audioLang.nullish(), screen: soakScreen }),
    z.strictObject({
      kind: z.literal('tv'),
      tmdb_id: tmdbId,
      season: z.number().int().min(0).max(1000),
      episode: z.number().int().min(1).max(10_000),
      resume_s: resumeS.nullish(),
      provider: providerName.nullish(),
      magnet: magnetLink.nullish(),
      audio_lang: audioLang.nullish(),
      screen: soakScreen,
    }),
  ])
  .refine((b) => b.screen === null || b.screen === undefined || (b.magnet !== null && b.magnet !== undefined) || namesTorrent(b.provider), {
    message: 'a soak play names provider "torrent" or a magnet',
    path: ['screen'],
  });
```
6c. In `directStreamErrorResponse`, after the `torrent_off` case (line 80):
```ts
    case 'soak_off':
      return c.json({ error: 'soak_off', message: err.message }, 503);
```
6d. Replace the `try` block of `POST /api/stream/play` (lines 116–127):
```ts
    try {
      const ref = refFromBody(body.data);
      const soak = body.data.screen === 'soak';
      // A soak play with the soak screen off starts nothing: not even the audio language below is stored.
      if (soak) service().refuseSoakOff({ screen: 'soak' });
      // The owner's audio language for the title, stored before the play resolves so this play checks for it too.
      if (body.data.audio_lang !== undefined && body.data.audio_lang !== null) {
        await service().setAudioLanguage(ref, audioLanguageArg(body.data.audio_lang) ?? null);
      }
      // No source named: direct streaming first; the streaming sites only when it found nothing (`site`, `site_url`, `site_play`).
      const played = await service().play(ref, { resumeS: body.data.resume_s ?? null, provider: body.data.provider ?? null, magnet: body.data.magnet ?? null, ...(soak ? { screen: 'soak' as const } : {}) });
      return c.json({ ok: true, ...played });
    } catch (err) {
      return directStreamErrorResponse(c, err);
    }
```
6e. The continue body and route (`continueFrom` `:266-271`, the route `:131-148`). In `continueFrom`, after `position_s: resumeS.nullish(),`:
```ts
  /** `soak`: a soak page (`?screen=soak`); its lost session is never carried on (DirectStreamService.continueSession). */
  screen: z.literal('soak').nullish(),
```
In the route's `continueSession(...)` call, after `positionS: from.position_s ?? null,`:
```ts
        ...(from.screen === 'soak' ? { screen: 'soak' as const } : {}),
```
**Impact:** a body without `screen` parses and plays as before (the options object has no `screen` key). An older daemon refuses `screen` (strict object) with 400; phase 6's driver handles that. A continue body without `screen` builds the same `from` as before; `continueBody` is a plain `z.object`, so an old page's body is unchanged in meaning.

### Step 7: The position route's soak branch
**File:** `src/http/directStreamApi.ts:326`, `:352-456`
**Change:** `PositionSession` gains `screen`; the route treats a soak session's report apart. Replace line 326:
```ts
/** The session a report is for: `subtitleRev` counts the times its subtitle changed since the play started (a torrent session's, else a cloud session's outside one); `screen` says a soak session (never on screen). */
type PositionSession = StreamSessionRef & { torrent?: { subtitleRev: number; infoHash?: string; fileIndex?: number } | null; outside?: { subtitleRev: number }; sourceRev?: number; previewRev?: number; screen?: StreamScreen };
```
Replace the doc comment and the whole of `streamPositionRoutes` (lines 352–456):
```ts
/**
 * Direct streaming phase 5 (R2.4): the player page's position reports, written on the one
 * `movie_plays` row of its session (src/movies/streams.ts). Same-origin only: it writes.
 * 503 `direct_stream_off` without the service or the movies store; 404 `unknown_session` for a
 * session the daemon does not hold (the page then asks to continue its play: POST /api/stream/continue);
 * 404 `unknown_title` when the title cannot be stored (no TMDB credential); 400 `invalid_body`;
 * 503 `store_failed` when the database did not take the report (one log line; the page reports again in 5 s).
 *
 * Each report also feeds the live state (src/movies/streamLive.ts): the session is the stream on
 * screen until it ends or closes. A `beat` of a paused page that is already the stream on screen
 * only keeps it there: the position did not move, so nothing is written.
 * The play log hears every report first (its counters, `ended`/`closed`, the session it replaced on screen); it
 * writes in the background and never changes this answer.
 *
 * A soak session's report (`screen: 'soak'`, the soak Chrome) is never the stream on screen: it feeds no live state,
 * takes the screen from nobody in the play log, writes no `movie_plays` row and no play event, and makes no seek
 * previews first. Its torrent's keep clock and the play log's counters still run, and its first report of the film
 * playing records the title's channel as `torrent` with the session's info hash (MovieStreams.recordSoakChannel), once
 * per session. It always answers 200 with `play_id: null`.
 *
 * Every 200 carries `subtitle_rev`, the session's count of subtitle changes (Wyzie Synced re-timed
 * it, or an outside subtitle arrived late): the page loads its subtitle again when the number changes.
 * And `source_rev`, the count of the daemon's own moves of the session to another source (a check behind
 * the play rejected the stream, a torrent kept stalling): the page loads the new source when it changes.
 * And `preview_rev`, the count of changes to the session's seek-preview frames: the page fetches them again when it rises.
 */
export function streamPositionRoutes(deps: StreamPositionDeps, options: { now?: () => Date; log?: (line: string) => void } = {}): Hono {
  const r = new Hono();
  // The soak sessions whose title's torrent channel was recorded: once per session (a session object lives as long as it).
  const soakChannelled = new WeakSet<object>();
  r.post('/api/stream/sessions/:id/position', sameOriginOnly, async (c) => {
    const service = deps.directStream ?? null;
    const movies = deps.movies;
    if (service === null || movies === null) return c.json(DIRECT_STREAM_OFF, 503);
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_body', message: 'The body is not JSON.' }, 400);
    }
    const body = positionBody.safeParse(raw);
    if (!body.success) return c.json({ error: 'invalid_body', message: body.error.issues.map((i) => i.message).join('; ') }, 400);
    const session = await service.session(c.req.param('id'));
    if (session === null) {
      return c.json({ error: 'unknown_session', message: 'No live stream session has this id (it expired, or the daemon restarted).' }, 404);
    }
    const live = deps.live ?? null;
    const report = body.data;
    const over = report.ended === true || report.closed === true;
    const subtitleRev = session.torrent?.subtitleRev ?? session.outside?.subtitleRev ?? 0;
    const sourceRev = session.sourceRev ?? 0;
    const soak = session.screen === 'soak';
    // Torrent phase 3: the page is gone or the film is over, so the session lets go of its torrent (a reload takes it again).
    if (over) service.letGo?.(session.id);
    // An episode that is really being watched has its next one fetched to this machine (src/directStream/ahead.ts); the service ignores a soak session.
    service.watched?.(session.id, { paused: report.paused === true, over, positionS: report.position_s, durationS: report.duration_s ?? null });
    // A check behind the play rejected the stream on screen: the move is made now that the film plays (never when paused).
    service.reported?.(session.id, { paused: report.paused === true, over });
    // The play log: the page's counters always reach memory; a paused page's beat for the stream on screen writes nothing.
    // `quiet` is the very condition of the early return below (live.has(id) is live.current()?.session_id === id), so
    // such a beat reaches only the session's StatsTally: PlayLog.report returns before it queues any write (R1.5).
    // A soak page is never on screen: none of its reports is quiet, and it takes the screen from nobody.
    const playLog = deps.playLog ?? null;
    if (playLog !== null) {
      const quiet = !soak && live !== null && report.beat === true && report.paused === true && !over && live.has(session.id);
      const onScreen = soak ? null : (live?.current()?.session_id ?? null);
      // Another session's page reports while that one is on screen: that play lost the screen.
      if (!over && onScreen !== null && onScreen !== session.id) playLog.replaced(onScreen);
      playLog.report(session.id, { stats: readPageStats(report.stats), over: report.ended === true ? 'finished' : report.closed === true ? 'closed' : null, quiet });
    }
    if (soak) {
      // The soak screen: the torrent's keep clock runs, and the first report of the film playing records how the title
      // streams (the registry). Never the live state, a movie_plays row, a play event or the seek previews' first place.
      const playing = session.torrent?.infoHash;
      if (playing !== undefined) void deps.torrents?.played(playing, session.torrent?.fileIndex);
      if (!over && report.paused !== true && !soakChannelled.has(session)) {
        soakChannelled.add(session);
        await new MovieStreams(movies, options).recordSoakChannel(session);
      }
      return c.json({ ok: true, play_id: null, ended: report.ended === true, subtitle_rev: subtitleRev, source_rev: sourceRev, preview_rev: session.previewRev ?? 0 });
    }
    // Seek previews: the session on screen has its sheets made first and its frames looked at again (preview_rev).
    if (!over) deps.previews?.reported(session.id);
    const previewRev = session.previewRev ?? 0;
    if (live !== null && report.beat === true && report.paused === true && !over && live.has(session.id)) {
      const on = live.current();
      if (on !== null) {
        live.report({ sessionId: session.id, titleId: on.title_id, ref: session.ref, provider: session.source.provider, positionS: report.position_s, durationS: report.duration_s ?? on.duration, paused: true });
        return c.json({ ok: true, play_id: null, ended: false, subtitle_rev: subtitleRev, source_rev: sourceRev, preview_rev: previewRev });
      }
    }
    const playing = session.torrent?.infoHash;
    if (playing !== undefined) void deps.torrents?.played(playing, session.torrent?.fileIndex);
    let written: Awaited<ReturnType<MovieStreams['recordPosition']>>;
    try {
      written = await new MovieStreams(movies, options).recordPosition(session, {
        positionS: body.data.position_s,
        durationS: body.data.duration_s ?? null,
        ended: body.data.ended ?? false,
      });
    } catch (err) {
      // The database did not answer: this report is lost, and the page's next one (5 s on) writes the position.
      (options.log ?? console.error)(`[notesd] direct stream: the position of session ${session.id.slice(0, 6)} was not stored: ${err instanceof Error ? err.message : String(err)}`);
      return c.json({ error: 'store_failed', message: 'The position could not be stored now; the next report is tried again.' }, 503);
    }
    if (written === null) {
      return c.json({ error: 'unknown_title', message: 'The title is not stored and TMDB cannot be asked for it; the play is not recorded.' }, 404);
    }
    if (live !== null) {
      if (over) live.end(session.id);
      else {
        live.report({
          sessionId: session.id,
          titleId: written.play.titleId ?? '',
          ref: session.ref,
          provider: session.source.provider,
          positionS: report.position_s,
          durationS: report.duration_s ?? null,
          paused: report.paused === true,
        });
      }
    }
    return c.json({ ok: true, play_id: written.play.id, ended: written.play.endedAt !== null, subtitle_rev: subtitleRev, source_rev: sourceRev, preview_rev: previewRev });
  });
  return r;
}
```
`playLog.replaced` is the existing `PlayLogFeed` call; for a non-soak session `soak` is false and every line runs as before.
**Impact:** R2.1 (`live` untouched, no `replaced`), R2.2 (no `recordPosition`), R2.3 (`recordSoakChannel` once). Phase 5 later adds `buffer_s` to `positionBody` and the yield here; it builds on this branch.

### Step 8: `MovieStreams.recordSoakChannel`
**File:** `src/movies/streams.ts:457` (after `recordPosition`)
**Code:**
```ts
  /**
   * A soak session's page first reported the film playing (the position route's soak branch): the torrent really plays,
   * so the title's channel on this host is that torrent and the Stream side lists it. Nothing else of a play is written:
   * no `movie_plays` row, no play event, no watch state, no event at all. The title row is ensured first. Never throws:
   * a failure is one log line, and the soak plays on.
   */
  async recordSoakChannel(session: StreamSessionRef): Promise<void> {
    const torrent = session.torrent ?? null;
    if (torrent === null) return;
    try {
      const slot = streamSlot(session.ref);
      if (slot === null) return;
      const id = await this.ensureTitle(session.ref);
      if (id === null) return;
      await this.movies.repo.recordChannel({ titleId: id, host: this.movies.host, season: slot.play.season, episode: slot.play.episode, at: this.now(), channel: 'torrent', infoHash: torrent.infoHash ?? null });
    } catch (err) {
      this.log(`[notesd] direct stream: could not record how ${describeTarget(session.ref)} plays (soak screen): ${messageOf(err)}`);
    }
  }
```
**Impact:** writes only through `MoviesRepo.recordChannel` (`movie_title_channels`, `movie_title_methods`), the single-writer rule holds. The channel is written at the page's first report of the film playing, never at resolve time (CLAUDE.md "Single writers").

### Step 9: Check every other reader of "the stream on screen" (no code)
**Change:** none; each reader was read and is safe because a soak session never feeds `StreamLive` (Step 7) and `starting()` leaves soak out (Step 5e). The implementer re-reads these after Steps 5 and 7 and adds no code:

| Reader | Location | Reads | Why a soak session never appears |
|---|---|---|---|
| `GET /api/movies/player` `stream`, `starting`, `busy` | `src/http/moviesPlayApi.ts:52-60` | `streamLive.current()`, `directStream.starting(...)` | never fed by a soak report; `starting()` skips `e.soak` |
| `playingNow` (canary, import restart wait) | `src/directStream/startExtras.ts:22-24` | `streamLive.current()`, `starting(null)` | same |
| evidence snapshot `onScreen` | `src/directStream/start.ts:122` | `streamLive.current()?.session_id` | same |
| Cache page live slots | `src/directStream/cacheShelf.ts:30-32` | `streamLive.current()`, `starting(null)` | same |
| `/sync-subtitle` `onScreen` | `src/directStream/startExtras.ts:98-101` | `streamLive.current()` | same |
| play log `replaced` / `quiet` | `src/http/directStreamApi.ts` (Step 7) | `live.current()`, `live.has()` | soak branch passes `onScreen = null`, `quiet = false` |
| downloads' play-first | `src/directStream/downloads/service.ts:862` | `ds.torrentsOnScreen()` | Step 5c skips soak |
| fetch ahead | `service.ts` `watched` | any session's reports | Step 5b returns for soak |
| MCP `direct_stream_play` | `src/mcp/directStreamTools.ts:154` | `playWithin(target, {provider?, magnet?}, ms)` | passes no `screen`; compiles against `PlayOptions` unchanged |

### Step 9b: The soak page knows it is one (restart safety)
**Why:** sessions live in memory. After a daemon restart a soak page posts `POST /api/stream/continue` like any page;
without this step the carried-on session would be `main`, so its reports would feed StreamLive and write `movie_plays`
(R2.1, R2.2 broken at a restart). The page's address carries `?screen=soak` (Step 5i), the page sends it with its
continue, and the daemon refuses it (Step 4f′, 6e).

**File:** `web/src/stream/session.ts`. After `mutedFromLocation` (`:234-236`):
```ts
/** `?screen=soak`: the page plays on the soak screen (the soak Chrome); its lost session is never carried on. */
export function screenFromLocation(loc: Pick<Location, 'search'>): 'soak' | null {
  return new URLSearchParams(loc.search).get('screen') === 'soak' ? 'soak' : null;
}
```
Replace `continueSession`'s signature and body literal (`:600-610`):
```ts
export async function continueSession(memory: PlayMemory, fetchImpl: typeof fetch, screen: 'soak' | null = null): Promise<ContinueAnswer> {
  const { ref } = memory;
  const body = {
    kind: ref.kind,
    tmdb_id: ref.tmdbId,
    ...(ref.kind === 'tv' ? { season: ref.season, episode: ref.episode } : {}),
    session_id: memory.sessionId,
    provider: memory.provider,
    info_hash: memory.infoHash,
    position_s: memory.positionS === null ? null : Math.round(memory.positionS * 10) / 10,
    // A soak page says so: the daemon never carries a soak play on as a session for the screen.
    ...(screen === 'soak' ? { screen: 'soak' } : {}),
  };
```
(The rest of the function is unchanged.)

**File:** `web/src/stream/playerState.ts`. In `ControllerDeps`, after `muted?: boolean;`:
```ts
  /** `?screen=soak` (screenFromLocation): a soak page. Sent with a continue, so the daemon never carries it on as the screen's. */
  screen?: 'soak' | null;
```

**File:** `web/src/stream/reconnect.ts:124`:
```ts
          const answer = await continueSession({ ...memory, positionS: at > 0 ? at : memory.positionS }, host.deps.fetch, host.deps.screen ?? null);
```
A refused soak continue (403 `unknown_session`) is not `isDaemonDown`, so the existing `catch` fails the page with
`unknown_session` at once: the page stops reporting.

**File:** `web/src/stream/StreamApp.tsx`.
- `browserDeps()`'s `onSession` (`:222`) keeps the soak mark when the page moves to another session:
```ts
    onSession: (id) => window.history.replaceState(null, '', `/stream/${encodeURIComponent(id)}${screenFromLocation(window.location) === 'soak' ? '?screen=soak' : ''}`),
```
  (import `screenFromLocation` from `./session`; a page without `?screen=soak` gets exactly today's address.)
- `useController(sessionId, video, deps, muted)` gains a fifth parameter `screen: 'soak' | null` and builds the
  controller with `{ ...browserDeps(), ...depsRef.current, muted, ...(screen === 'soak' ? { screen } : {}) }`; add
  `screen` to its effect's dependency list beside `muted`.
- `StreamApp`'s props gain `screen = null` / `screen?: 'soak' | null` beside `muted = false` / `muted?: boolean`, passed to
  `useController(sessionId, video, deps, muted, screen)`.

**File:** `web/src/stream/main.tsx`:
```tsx
import { mutedFromLocation, screenFromLocation, sessionIdFromLocation } from './session';
```
```tsx
      <StreamApp sessionId={sessionIdFromLocation(window.location)} muted={mutedFromLocation(window.location)} screen={screenFromLocation(window.location)} />
```
**Impact:** a page without `?screen=soak` sends the same continue body, builds the same deps and keeps the same address
as today. The soak page plays exactly as an owner's page otherwise (no `?muted=1` mode: the soak Chrome mutes it).

### Step 9c: `verify.sh` keeps the soak screen on under `--direct-stream`
**File:** `.claude/skills/verify-notesd/scripts/verify.sh:331` (inside `if [ "$direct" = 1 ]; then env+=( ... )`, after
`"TORRENT_SITES_FIXTURE=$dir/torrent/fixture.json"`)
**Why here:** this phase adds `NOTESD_SOAK_SCREEN` and its journeys (J1–J10) run throwaway daemons, which read the
checkout's `.env.local` for any variable the real environment does not set; the owner's rollback lever
(`NOTESD_SOAK_SCREEN=off` in `.env.local`) must not turn the journeys' target off. `--torrent` implies `--direct-stream`.
**Code:**
```bash
      "TORRENT_SITES_FIXTURE=$dir/torrent/fixture.json"
      # The soak screen (`screen: "soak"`) opens through this run's CLI, the fake, so it reaches no Chrome either way;
      # it is pinned on so a run never depends on the owner's switch in .env.local. A caller's value passes through
      # (NOTESD_SOAK_SCREEN=off $V up --direct-stream --torrent shows 503 soak_off: J9).
      "NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}"
    )
```
(The closing `)` is the existing one at line 332.) **Impact:** none on any existing journey: the default was already on.
J9's `NOTESD_SOAK_SCREEN=off $V up --torrent` passes `off` through this line.

### Step 10: Docs: the setting and the two routes
**File:** `docs/guide/reference/configuration.md:171`
**Change:** a row after `NOTESD_STREAM_PREVIEWS` (the last row of the Direct streaming table):
```md
| `NOTESD_SOAK_SCREEN` | on | The soak screen: a torrent play asked with `screen: "soak"` (`POST /api/stream/play`, the torrent soak's driver) opens in a second Chrome notesd starts itself out of sight, never in the streaming Chrome, and never counts as the stream on screen: it writes no play or watch state, is never listed as starting nor keeps the daemon busy, pauses no download and fetches no next episode; only the title's torrent channel is recorded once its page plays. One soak session at a time. `off`: a soak play answers 503 `soak_off` and starts nothing. See [streaming.md](../streaming.md). |
```
(No anchor: phase 6 writes the guide's section; it may point this link at it.)

**File:** `scripts/docs/httpRoutes.ts:250`
**Change:** in the `'POST /api/stream/play'` string, replace the opening
`` '`{kind, tmdb_id, season?, episode?, resume_s?, provider?, magnet?, audio_lang?}` (`season` and `episode` together, `tv` only; `` with
`` '`{kind, tmdb_id, season?, episode?, resume_s?, provider?, magnet?, audio_lang?, screen?}` (`season` and `episode` together, `tv` only; ``
and replace the string's closing `` 400 `invalid_json` / `invalid_body`. Same-origin only.' `` with:
```text
 `screen: "soak"` (only with `provider: "torrent"` or a `magnet`; else 400 `invalid_body`) plays on the soak screen: the player page (`page_url` ends `?screen=soak`) opens in the soak Chrome out of sight (`open <url> --screen soak`, on a queue of its own, never behind a resolve of the streaming Chrome), never on a streaming site and never from the stream cache, and the answer is the same `{ok: true, page_url, session, attempts}`. A soak play is never listed in `starting` of `GET /api/movies/player` nor counted in its `busy`, its torrent pauses no download and fetches no next episode, its play log row says `soak`, and it lets go of the torrent of the soak session before it (that row ends `replaced`): one soak session at a time. 503 `soak_off` with `NOTESD_SOAK_SCREEN=off`, and nothing is started. 400 `invalid_json` / `invalid_body`. Same-origin only.'
```
**File:** `scripts/docs/httpRoutes.ts:273`
**Change:** in the `'POST /api/stream/sessions/:id/position'` string, insert before its closing `` 400 `invalid_body`, 404 `unknown_session` ``:
```text
A soak session's report (a `screen: "soak"` play) is never the stream on screen: it writes no `movie_plays` row, takes the screen from no play, and its first report of the film playing records the title's channel as `torrent` with the session's info hash; it answers 200 with `play_id: null`. 
```
**File:** `scripts/docs/httpRoutes.ts:252`
**Change:** in the `'POST /api/stream/continue'` string, add `screen?` to its body list
(`` `{kind, tmdb_id, season?, episode?, session_id?, provider?, info_hash?, position_s?, screen?}` ``) and insert before its
closing `` 400 `invalid_body`. Same-origin only. ``:
```text
A soak page (`screen: "soak"`, its address carries `?screen=soak`) whose session the daemon no longer holds is never carried on: 403 `unknown_session`, nothing is made. 
```
(Phase 5 later inserts its own sentence before the same closing text.)

**File:** `scripts/docs/httpRoutes.ts:271`
**Change:** in the `'POST /api/stream/sessions/:id/episode'` string, replace `404 \`no_episode\` (a film, or no episode on that side)` with
`404 \`no_episode\` (a film, no episode on that side, or a soak session: a soak page never moves to another episode)`.

Then run `npm run docs:gen` (regenerates `docs/guide/reference/http-api.md`; never hand-edit it). Phase 2 has already
changed `scripts/docs/httpRoutes.ts` (`GET /api/stream/health`) and regenerated the reference: this run regenerates on
top of that entry, so both phases' text is in the generated file.
**Impact:** `tests/unit/docs/reference.test.ts` passes: the new variable has its row, the changed route its description.

### Step 11: Tests

11a. **File:** `tests/fixtures/direct-stream/fake-cli.mjs:19`, `:42`. The header's last sentence becomes:
```js
// none, no_source. `open` answers {"ok": true}; `open <url> --screen soak` (the soak Chrome) answers as the real CLI does:
// {"ok": true, "url", "screen": "soak", "fullscreen": false, "started": null}.
```
and line 42 becomes:
```js
  if (args[0] === 'open') {
    if (flag('--screen') === 'soak') return print({ ok: true, url: args[1] ?? null, screen: 'soak', fullscreen: false, started: null });
    return print({ ok: true, url: args[1] ?? null, fullscreen: args.includes('--fullscreen') });
  }
```

11b. **File:** `tests/unit/config.test.ts:479`. Replace the `expect(ds({})).toEqual(...)` line and add three lines after line 481:
```ts
    expect(ds({})).toEqual({ enabled: true, freshDays: 7, cli: DEFAULT_DIRECT_STREAM_CLI, animeMapUrl: 'https://api.ani.zip', cacheDir: null, pictureModel: 'haiku', ffmpegBin: 'ffmpeg', ahead: true, warp: true, firstProvider: 'cinemaos.live', audioCheck: true, canary: true, previews: true, downloads: true, downloadSsid: null, soakScreen: true, trending: { enabled: true, size: 100, skipLanguages: ['hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa'] } })
```
```ts
    // The soak screen: on by default, off by NOTESD_SOAK_SCREEN=off, and off in a hand-built Config.
    expect(ds({ NOTESD_SOAK_SCREEN: 'off' })?.soakScreen).toBe(false)
    expect(() => ds({ NOTESD_SOAK_SCREEN: 'maybe' })).toThrow(ConfigError)
    expect(DEFAULT_DIRECT_STREAM_CONFIG.soakScreen).toBeUndefined()
```

11c. **File:** `tests/unit/directStream/soakScreen.test.ts` (create):
```ts
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { AppDeps } from '../../../src/deps.js';
import type { PlayLogSink } from '../../../src/directStream/playLog/log.js';
import type { PlayAsk } from '../../../src/directStream/playLog/types.js';
import type { DirectStreamRepo } from '../../../src/directStream/repo.js';
import { DirectStreamService, playKey, type PlayResult } from '../../../src/directStream/service.js';
import { SessionStore, type SessionTorrent, type StreamScreen, type StreamSession } from '../../../src/directStream/sessions.js';
import { parseRelease, type TorrentCandidate } from '../../../src/directStream/torrent/find/index.js';
import type { MediaProbe } from '../../../src/directStream/torrent/probe.js';
import { TorrentSource, type FindAnswer, type TorrentSwarm } from '../../../src/directStream/torrent/source.js';
import { DirectStreamError, type ResolvedSource } from '../../../src/directStream/types.js';
import { directStreamRoutes } from '../../../src/http/directStreamApi.js';
import { moviesPlayRoutes } from '../../../src/http/moviesPlayApi.js';

const HEADERS = { origin: 'http://localhost', 'content-type': 'application/json' };
const FILM = { kind: 'movie' as const, tmdbId: 818647 };
const OTHER = { kind: 'movie' as const, tmdbId: 990001 };
const THIRD = { kind: 'movie' as const, tmdbId: 990002 };
const EPISODE = { kind: 'tv' as const, tmdbId: 95479, season: 1, episode: 3 };
const h = (n: number): string => n.toString(16).padStart(40, '0');
const MP4: MediaProbe = { container: 'mov,mp4,m4a,3gp,3g2,mj2', video: { codec: 'h264', height: 1080 }, audio: [{ codec: 'aac', lang: 'spa' }], subtitles: [], durationS: 6802, direct: true };
const RESOLVED = {
  ok: true,
  source: { provider: 'Alpha', manifest_url: 'https://up.example/hls/master.m3u8', manifest_kind: 'hls', subtitles: [], best_height: 1080 },
  attempts: [{ provider: 'Alpha', outcome: 'resolved', took_s: 1, detail: '' }],
};
const SOURCE: ResolvedSource = {
  provider: 'Torrent',
  embed_url: '',
  manifest_url: '/api/stream/torrent/x/f/0',
  manifest_kind: 'mp4',
  headers: { referer: null, origin: null, user_agent: null },
  subtitles: [],
  best_height: 1080,
  en_subtitle: false,
  took_s: null,
};

const candidate = (infoHash: string, name: string): TorrentCandidate => ({
  infoHash, name, fileName: null, fileIdx: null, seeds: 16, sizeBytes: 2_244_598_101, index: 'torrentio', listedBy: ['torrentio'], site: null, trackers: [], scoped: false, release: parseRelease(name),
});

const torrentOf = (infoHash: string): SessionTorrent => ({
  infoHash,
  fileIndex: 0,
  selected: [0],
  name: 'Show.S01E03.1080p.WEB-DL',
  index: 'torrentio',
  seeds: 10,
  state: 'downloading',
  height: 1080,
  manifestUrl: `/api/stream/torrent/${infoHash}/f/0`,
  manifestKind: 'mp4',
  subtitles: [],
  subtitleRev: 0,
  candidates: [],
  durationS: 1440,
  candidate: null,
  held: true,
  imdbId: null,
  query: null,
  stop: new AbortController(),
});

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !check(); i += 1) await tick();
  expect(check()).toBe(true);
}

function gate(): { open: () => void; wait: Promise<void> } {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}

interface Setup {
  /** Held until opened: every cloud resolve (the streaming Chrome's queue). */
  resolveHold?: Promise<void>;
  /** Held until opened: every torrent's file list. */
  swarmHold?: Promise<void>;
  /** NOTESD_SOAK_SCREEN; default on. */
  soakScreen?: boolean;
  candidates?: TorrentCandidate[];
}

interface Logged {
  how: 'answered' | 'failed';
  ask: PlayAsk;
  session: string | null;
}

function setup(o: Setup = {}) {
  const runs: string[][] = [];
  const asks: Logged[] = [];
  const ended: Array<[string, string]> = [];
  let finds = 0;
  let audioSets = 0;
  const swarm: TorrentSwarm = {
    open: async (pick) => {
      await o.swarmHold;
      return { infoHash: pick.infoHash, files: [{ index: 0, path: 'Film.mp4', name: 'Film.mp4', length: 2_244_598_101 }] };
    },
    use: () => undefined,
    release: () => undefined,
    find: async () => null,
    filePath: () => null,
    localUrl: (infoHash, index) => `/api/stream/torrent/${infoHash}/f/${index}`,
    setDuration: () => undefined,
  };
  const answer = (): FindAnswer => ({
    candidates: o.candidates ?? [candidate(h(1), 'Through My Window 2022 1080p WEBRip')],
    indexes: [{ index: 'torrentio', outcome: 'ok', detail: '1 listed', took_s: 0.3, listed: 1 }],
    excluded: [],
    lastResort: [],
  });
  const torrent = new TorrentSource({
    swarm,
    find: async () => {
      finds += 1;
      return answer();
    },
    probe: async () => MP4,
    tiers: [],
    subtitleHeadMs: 5,
    localBase: () => 'http://127.0.0.1:4321',
    log: () => undefined,
  });
  const playLog = {
    answered: (ask: PlayAsk, session: StreamSession) => void asks.push({ how: 'answered', ask, session: session.id }),
    failed: (ask: PlayAsk) => void asks.push({ how: 'failed', ask, session: null }),
    ended: (session: StreamSession, reason: string) => void ended.push([session.id, reason]),
    carriedOn: () => undefined,
    site: () => undefined,
    switched: () => undefined,
    shared: () => undefined,
  } as unknown as PlayLogSink;
  const svc = new DirectStreamService({
    repo: { providers: async () => [], healthFor: async () => [], recordAttempts: async () => undefined } as unknown as DirectStreamRepo,
    runner: async (args: string[]) => {
      runs.push(args);
      if (args[0] === 'open') return { ok: true };
      await o.resolveHold;
      return RESOLVED;
    },
    host: 'host-a',
    seedFile: 'unused.json',
    pageBase: () => 'http://localhost:4321',
    hooks: {
      originalLanguage: async () => 'es',
      imdbId: async () => 'tt11703710',
      titleLabel: async () => 'Through My Window (2022)',
      setAudioLanguage: async () => {
        audioSets += 1;
        return true;
      },
    },
    torrent: () => torrent,
    playLog,
    soakScreen: o.soakScreen ?? true,
    log: () => undefined,
  });
  const app = new Hono();
  app.route('/', directStreamRoutes({ directStream: svc }));
  const player = new Hono();
  player.route('/', moviesPlayRoutes({ db: {} as AppDeps['db'], moviesPlayer: null, directStream: svc }));
  return {
    svc,
    app,
    runs,
    asks,
    ended,
    finds: () => finds,
    audioSets: () => audioSets,
    opens: () => runs.filter((a) => a[0] === 'open'),
    resolves: () => runs.filter((a) => a[0] === 'resolve').length,
    player: async (): Promise<{ starting: Array<{ tmdb_id: number }>; busy: boolean }> => (await (await player.request('/api/movies/player')).json()) as { starting: Array<{ tmdb_id: number }>; busy: boolean },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function post(app: Hono, body: unknown): Promise<{ status: number; json: any }> {
  const res = await app.request('/api/stream/play', { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

/** A service with the next episode fetched ahead, sessions made by hand in its store, and a clock of its own. */
function aheadSetup() {
  let now = Date.parse('2026-12-15T10:00:00.000Z');
  const clock = (): Date => new Date(now);
  const sessions = new SessionStore(clock);
  const asked: string[] = [];
  const svc = new DirectStreamService({
    repo: { providers: async () => [], healthFor: async () => [], recordAttempts: async () => undefined } as unknown as DirectStreamRepo,
    runner: async () => ({ ok: true }),
    host: 'host-a',
    seedFile: 'unused.json',
    pageBase: () => 'http://localhost:4321',
    hooks: {
      neighbors: async (ref) => {
        asked.push(String(ref.tmdbId));
        return { prev: null, next: null };
      },
    },
    sessions,
    ahead: true,
    now: clock,
    log: () => undefined,
  });
  const session = (infoHash: string, screen: StreamScreen): StreamSession => {
    const made = sessions.createTorrent(EPISODE, SOURCE, [], null, 'ja', torrentOf(infoHash));
    made.screen = screen;
    return made;
  };
  return { svc, asked, session, advance: (ms: number) => void (now += ms) };
}

describe('the soak play target (POST /api/stream/play with screen: "soak")', () => {
  it('R1.3 opens the player page through `open <url> --screen soak` and answers {ok, page_url, session, attempts} as any play does', async () => {
    const t = setup();
    const torrent = await post(t.app, { kind: 'movie', tmdb_id: FILM.tmdbId, provider: 'torrent', screen: 'soak' });
    expect(torrent.status).toBe(200);
    expect(Object.keys(torrent.json).sort()).toEqual(['attempts', 'ok', 'page_url', 'session']);
    expect(torrent.json).toMatchObject({ ok: true, page_url: `http://localhost:4321/stream/${torrent.json.session.session_id}?screen=soak`, session: { provider: 'Torrent' } });
    expect(t.opens()).toEqual([['open', torrent.json.page_url, '--screen', 'soak']]);
    // A pasted magnet may ask for the soak screen too.
    const magnet = await post(t.app, { kind: 'movie', tmdb_id: OTHER.tmdbId, magnet: h(2), screen: 'soak' });
    expect(magnet.status).toBe(200);
    expect(t.opens()[1]).toEqual(['open', magnet.json.page_url, '--screen', 'soak']);
    // Without `screen`, the page opens full screen in the streaming Chrome as before.
    const owner = await post(t.app, { kind: 'movie', tmdb_id: FILM.tmdbId, provider: 'torrent' });
    expect(owner.status).toBe(200);
    expect(t.opens()[2]).toEqual(['open', owner.json.page_url, '--fullscreen']);
  });

  it('R1.4 answers 400 invalid_body for a soak play that names neither the torrents nor a magnet, and starts nothing', async () => {
    const t = setup();
    for (const body of [
      { kind: 'movie', tmdb_id: FILM.tmdbId, screen: 'soak' },
      { kind: 'movie', tmdb_id: FILM.tmdbId, provider: 'cloud', screen: 'soak' },
      { kind: 'tv', tmdb_id: EPISODE.tmdbId, season: 1, episode: 3, provider: 'VidFast', screen: 'soak' },
      { kind: 'movie', tmdb_id: FILM.tmdbId, provider: 'torrent', screen: 'main' },
    ]) {
      const res = await post(t.app, body);
      expect(res.status).toBe(400);
      expect(res.json.error).toBe('invalid_body');
    }
    expect(t.runs).toEqual([]);
    expect(t.finds()).toBe(0);
    expect(t.asks).toEqual([]);
    expect(t.svc.starting()).toEqual([]);
  });

  it('R1.5 answers 503 soak_off with the soak screen off and starts nothing; a play without screen still plays', async () => {
    const t = setup({ soakScreen: false });
    const res = await post(t.app, { kind: 'movie', tmdb_id: FILM.tmdbId, provider: 'torrent', screen: 'soak', audio_lang: 'en' });
    expect(res.status).toBe(503);
    expect(res.json).toEqual({ error: 'soak_off', message: 'The soak screen is off on this machine (NOTESD_SOAK_SCREEN=off).' });
    await expect(t.svc.play(FILM, { provider: 'torrent', screen: 'soak' })).rejects.toBeInstanceOf(DirectStreamError);
    await expect(t.svc.playWithin(FILM, { magnet: h(2), screen: 'soak' }, 1_000)).rejects.toMatchObject({ code: 'soak_off' });
    expect(t.runs).toEqual([]);
    expect(t.finds()).toBe(0);
    expect(t.asks).toEqual([]);
    expect(t.audioSets()).toBe(0);
    expect(t.svc.starting()).toEqual([]);
    const owner = await post(t.app, { kind: 'movie', tmdb_id: FILM.tmdbId, provider: 'torrent' });
    expect(owner.status).toBe(200);
  });

  it('keys a soak play apart from the same play for the screen, and every other key as before', () => {
    expect(playKey(FILM, 'torrent', null, 'soak')).not.toBe(playKey(FILM, 'torrent'));
    expect(playKey(FILM, 'torrent', null, null)).toBe(playKey(FILM, 'torrent'));
    expect(playKey(FILM, null, h(2), 'soak')).not.toBe(playKey(FILM, null, h(2)));
  });
});

describe('a soak session never counts as on screen', () => {
  it('R2.4 leaves a soak play being started out of `starting` and `busy`, and still lists the owner\'s', async () => {
    const held = gate();
    const t = setup({ swarmHold: held.wait });
    const soak = t.svc.play(FILM, { provider: 'torrent', screen: 'soak' });
    await until(() => t.finds() === 1);
    expect(t.svc.starting()).toEqual([]);
    expect(await t.player()).toMatchObject({ starting: [], busy: false });
    const owner = t.svc.play(OTHER, { provider: 'torrent' });
    await until(() => t.finds() === 2);
    expect(t.svc.starting().map((s) => s.tmdb_id)).toEqual([OTHER.tmdbId]);
    expect(await t.player()).toMatchObject({ busy: true });
    held.open();
    await Promise.all([soak, owner]);
    // Both pages opened and neither reported: the owner's is still starting (PLAY_PAGE_GRACE_MS), the soak's never was.
    expect(t.svc.starting().map((s) => s.tmdb_id)).toEqual([OTHER.tmdbId]);
  });

  it('R2.5 a soak session\'s torrent pauses no download and fetches no next episode; the owner\'s does both', async () => {
    const a = aheadSetup();
    const main = a.session(h(1), 'main');
    const soak = a.session(h(2), 'soak');
    // Downloads give way to the torrents on screen (downloads/service.ts playingTorrents): the owner's only.
    expect(a.svc.torrentsOnScreen()).toEqual([h(1)]);
    const half = { paused: false, over: false, positionS: 1300, durationS: 1440 };
    a.svc.watched(soak.id, half);
    a.advance(5_000);
    a.svc.watched(soak.id, half);
    await tick();
    await tick();
    expect(a.asked).toEqual([]);
    a.svc.watched(main.id, half);
    a.advance(5_000);
    a.svc.watched(main.id, half);
    await until(() => a.asked.length === 1);
    expect(a.asked).toEqual([String(EPISODE.tmdbId)]);
  });

  it('R2.6 marks the play log ask of a soak play, answered or failed, and leaves the owner\'s ask as it was', async () => {
    const t = setup();
    const soak = (await t.svc.play(FILM, { provider: 'torrent', screen: 'soak' })) as PlayResult;
    const owner = (await t.svc.play(OTHER, { provider: 'torrent' })) as PlayResult;
    expect(t.asks.find((a) => a.session === soak.session.session_id)).toMatchObject({ how: 'answered', ask: { via: 'play', soak: true } });
    expect(t.asks.find((a) => a.session === owner.session.session_id)?.ask).not.toHaveProperty('soak');
    const failing = setup({ candidates: [] });
    await expect(failing.svc.play(FILM, { provider: 'torrent', screen: 'soak' })).rejects.toMatchObject({ code: 'no_source' });
    expect(failing.asks).toHaveLength(1);
    expect(failing.asks[0]).toMatchObject({ how: 'failed', ask: { via: 'play', soak: true } });
  });

  it('R2.7 a new soak play lets go of the earlier soak session\'s torrent and ends its row as replaced; the owner\'s play is left alone', async () => {
    const t = setup();
    const owner = (await t.svc.play(OTHER, { provider: 'torrent' })) as PlayResult;
    const first = (await t.svc.play(FILM, { magnet: h(2), screen: 'soak' })) as PlayResult;
    expect(t.svc.session(first.session.session_id)?.torrent?.held).toBe(true);
    expect(t.ended).toEqual([]);
    const second = (await t.svc.play(THIRD, { magnet: h(3), screen: 'soak' })) as PlayResult;
    expect(t.svc.session(first.session.session_id)?.torrent?.held).toBe(false);
    expect(t.ended).toEqual([[first.session.session_id, 'replaced']]);
    expect(t.svc.session(second.session.session_id)?.torrent?.held).toBe(true);
    expect(t.svc.session(owner.session.session_id)?.torrent?.held).toBe(true);
  });

  it('R2.1 R2.2 a soak page whose session a restart ended is never carried on as a session for the screen', async () => {
    const t = setup();
    const alive = (await t.svc.play(FILM, { magnet: h(2), screen: 'soak' })) as PlayResult;
    // The daemon still holds it (it was only slow to answer): the same soak session, as for any page.
    const kept = await t.svc.continueSession(FILM, { was: alive.session.session_id, infoHash: h(2), screen: 'soak' });
    expect(kept).toMatchObject({ continued: false, session: { session_id: alive.session.session_id } });
    expect(t.svc.session(alive.session.session_id)?.screen).toBe('soak');
    // A session this daemon never held (a restart): 403 unknown_session over HTTP, and nothing is made or opened.
    const finds = t.finds();
    const runs = t.runs.length;
    const res = await t.app.request('/api/stream/continue', { method: 'POST', headers: HEADERS, body: JSON.stringify({ kind: 'movie', tmdb_id: OTHER.tmdbId, session_id: 'L'.repeat(32), info_hash: h(3), screen: 'soak' }) });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe('unknown_session');
    expect(t.finds()).toBe(finds);
    expect(t.runs.length).toBe(runs);
    expect(t.asks.filter((a) => a.ask.ref.tmdbId === OTHER.tmdbId)).toEqual([]);
    // The same continue without `screen` (an owner's page) still carries the play on, as before.
    const owner = await t.app.request('/api/stream/continue', { method: 'POST', headers: HEADERS, body: JSON.stringify({ kind: 'movie', tmdb_id: OTHER.tmdbId, session_id: 'M'.repeat(32), info_hash: h(3) }) });
    expect(owner.status).toBe(200);
  });

  it('R2.1 R2.2 a soak session never moves to another episode (no new main session); the owner\'s still looks its neighbours up', async () => {
    const t = aheadSetup();
    const soak = t.session('c'.repeat(40), 'soak');
    await expect(t.svc.switchEpisode(soak.id, 'next')).rejects.toMatchObject({ code: 'no_episode' });
    expect(t.asked).toEqual([]);
    const owner = t.session('d'.repeat(40), 'main');
    // The hook answers no neighbour: the owner's ask still reaches it (then `no_episode` for the missing episode, as today).
    await expect(t.svc.switchEpisode(owner.id, 'next')).rejects.toMatchObject({ code: 'no_episode' });
    expect(t.asked).toHaveLength(1);
  });
});

describe('the soak page opens outside the streaming Chrome\'s queue', () => {
  it('R3.1 opens a soak page while a resolve of the streaming Chrome still runs', async () => {
    const held = gate();
    const t = setup({ resolveHold: held.wait });
    let ownerDone = false;
    const owner = t.svc.play(OTHER).then((r) => {
      ownerDone = true;
      return r;
    });
    await until(() => t.resolves() === 1);
    const soak = (await t.svc.play(FILM, { magnet: h(2), screen: 'soak' })) as PlayResult;
    expect(t.opens()).toEqual([['open', soak.page_url, '--screen', 'soak']]);
    expect(ownerDone).toBe(false);
    held.open();
    const played = (await owner) as PlayResult;
    expect(t.opens()[1]).toEqual(['open', played.page_url, '--fullscreen']);
  });
});
```

11d. **File:** `tests/unit/directStream/positionRoute.test.ts` — add inside the `describe('the position route', ...)`, after the last `it` (line 81):
```ts
  it('a soak session\'s report never takes the screen, writes no play and records its torrent channel once (R2.1, R2.2, R2.3)', async () => {
    const AT = new Date('2026-12-15T10:00:00.000Z');
    const HASH = 'a'.repeat(40);
    const SOAK = { id: 'K'.repeat(32), ref: { kind: 'movie' as const, tmdbId: 551 }, source: { provider: 'Torrent' }, torrent: { subtitleRev: 0, infoHash: HASH, fileIndex: 0 }, screen: 'soak' as const };
    const OWNER = 'O'.repeat(32);
    const replaced: string[] = [];
    const reported: string[] = [];
    const playLog = { report: (id: string) => void reported.push(id), replaced: (id: string) => void replaced.push(id), shared: () => undefined };
    const liveCalls: string[] = [];
    const live = { has: () => false, current: () => ({ session_id: OWNER, title_id: 'movie-550', duration: 7200 }), report: () => void liveCalls.push('report'), end: () => void liveCalls.push('end') } as unknown as StreamLive;
    const channels: unknown[] = [];
    const positions: unknown[] = [];
    const played: string[] = [];
    const previewed: string[] = [];
    const movies = {
      host: 'host-a',
      tmdb: null,
      events: { changed: () => undefined },
      repo: {
        titleById: async () => ({ id: 'movie-551' }),
        recordChannel: async (input: unknown) => {
          channels.push(input);
          return {};
        },
        recordStreamPosition: async (input: unknown) => {
          positions.push(input);
          throw new Error('a soak report never writes a play');
        },
      },
    } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route(
      '/',
      streamPositionRoutes(
        { movies, directStream: { session: () => SOAK }, live, playLog: playLog as never, torrents: { played: async (hash: string) => void played.push(hash) }, previews: { reported: (id: string) => void previewed.push(id) } },
        { now: () => AT, log: () => undefined },
      ),
    );
    const post = (body: unknown) => app.request(`/api/stream/sessions/${SOAK.id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
    const first = await post({ position_s: 5, duration_s: 6000, paused: true });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, play_id: null, ended: false, subtitle_rev: 0, source_rev: 0, preview_rev: 0 });
    // Paused: the film is not known to play yet, so no channel.
    expect(channels).toEqual([]);
    expect((await post({ position_s: 6, duration_s: 6000 })).status).toBe(200);
    expect((await post({ position_s: 11, duration_s: 6000 })).status).toBe(200);
    expect(channels).toEqual([{ titleId: 'movie-551', host: 'host-a', season: null, episode: null, at: AT, channel: 'torrent', infoHash: HASH }]);
    expect(positions).toEqual([]);
    expect(replaced).toEqual([]);
    expect(liveCalls).toEqual([]);
    expect(previewed).toEqual([]);
    expect(reported).toEqual([SOAK.id, SOAK.id, SOAK.id]);
    expect(played).toEqual([HASH, HASH, HASH]);
  });
```

11e. **File:** `tests/integration/movies.streams.int.test.ts` — add before the closing `})` of the top-level `describe('direct streaming in the movies store', ...)` (the file's last line, `:572`):
```ts
  describe('a soak session\'s reports (the soak screen)', () => {
    const SOAK_FILM = { kind: 'movie' as const, tmdbId: 551 }
    const HASH = 'a'.repeat(40)
    const bySession = new Map<string, StreamSessionRef & { screen: 'main' | 'soak'; torrent?: { subtitleRev: number; infoHash?: string } | null }>()
    const player = async (a: Hono) => (await (await a.request('/api/movies/player')).json()) as { stream: StreamLiveSnapshot | null; busy: boolean }

    function soakApp(live: StreamLive, replaced: string[]): Hono {
      const a = new Hono()
      const playLog = { report: () => undefined, replaced: (id: string) => void replaced.push(id), shared: () => undefined }
      a.route('/', streamPositionRoutes({ movies: moviesOf(), directStream: { session: (id: string) => bySession.get(id) ?? null }, live, playLog: playLog as never }, { now: () => clock, log: () => undefined }))
      a.route('/', moviesPlayRoutes({ db, moviesPlayer: null, streamLive: live }))
      return a
    }

    it('R2.1 R2.2 R2.3 keeps the owner on screen, writes no play row and records the torrent channel once', async () => {
      bySession.clear()
      bySession.set('owner-1', { id: 'owner-1', ref: FIGHT_CLUB, source: { provider: 'VidFast' }, screen: 'main', torrent: null })
      bySession.set('soak-1', { id: 'soak-1', ref: SOAK_FILM, source: { provider: 'Torrent' }, screen: 'soak', torrent: { subtitleRev: 0, infoHash: HASH } })
      const live = new StreamLive(() => clock)
      const replaced: string[] = []
      const a = soakApp(live, replaced)
      expect((await report(a, 'owner-1', { position_s: 120, duration_s: 8340 })).status).toBe(200)
      clock = at(1)
      const first = await report(a, 'soak-1', { position_s: 5, duration_s: 6000 })
      expect(first.status).toBe(200)
      expect(await first.json()).toEqual({ ok: true, play_id: null, ended: false, subtitle_rev: 0, source_rev: 0, preview_rev: 0 })
      clock = at(2)
      expect((await report(a, 'soak-1', { position_s: 10, duration_s: 6000 })).status).toBe(200)

      // R2.1: the owner's stream is still the one on screen, and no play lost the screen.
      expect((await player(a)).stream).toMatchObject({ session_id: 'owner-1', title_id: 'movie-550', state: 'playing' })
      expect(replaced).toEqual([])
      // R2.2: the owner's play is the only movie_plays row; no play event for the soak's title.
      expect((await streamRows()).map((row) => row.streamSession)).toEqual(['owner-1'])
      expect(seen.filter((e) => e.title_ids.includes('movie-551') && e.reason === 'play')).toEqual([])
      // R2.3: the title streams through that torrent now, recorded at the first report only (at(1), not at(2)).
      expect(await repo.channelOf('movie-551', HOST)).toMatchObject({ channel: 'torrent', infoHash: HASH, playedAt: at(1) })
    })

    it('a soak page that is paused or closing records no channel', async () => {
      bySession.clear()
      bySession.set('soak-2', { id: 'soak-2', ref: SOAK_FILM, source: { provider: 'Torrent' }, screen: 'soak', torrent: { subtitleRev: 0, infoHash: HASH } })
      const live = new StreamLive(() => clock)
      const a = soakApp(live, [])
      expect((await report(a, 'soak-2', { position_s: 5, duration_s: 6000, paused: true })).status).toBe(200)
      expect((await report(a, 'soak-2', { position_s: 5, duration_s: 6000, closed: true })).status).toBe(200)
      expect(await repo.channelOf('movie-551', HOST)).toBeNull()
      expect((await player(a)).stream).toBeNull()
      expect(await streamRows()).toEqual([])
    })
  })
```
(`moviesPlayRoutes`, `StreamLive`, `StreamLiveSnapshot`, `StreamSessionRef`, `report`, `streamRows`, `seen`, `repo`, `at`, `clock`, `HOST`, `FIGHT_CLUB`, `moviesOf` are already in scope in that file.)

11f. **File:** `web/src/stream/soakPage.test.tsx` (create):
```tsx
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fakeVideo } from '../testing/streamFakes';
import { fakeHost, fakeSession } from './fakeHost';
import { Reconnect } from './reconnect';
import { screenFromLocation } from './session';

function tab(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** A page whose daemon lost its session: every continue body it posts, answered as the daemon answers a soak page. */
function lost(screen: 'soak' | null) {
  const bodies: Record<string, unknown>[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    bodies.push(body);
    return body.screen === 'soak'
      ? new Response(JSON.stringify({ error: 'unknown_session', message: 'not carried on' }), { status: 403 })
      : new Response(JSON.stringify({ error: 'no_source', message: 'nothing' }), { status: 502 });
  }) as typeof globalThis.fetch;
  const host = fakeHost(fakeVideo().video, { memory: tab(), fetch, ...(screen === null ? {} : { screen }) });
  const reconnect = new Reconnect({ ...host, generation: () => 0, hasEngine: () => true, swapTo: async () => {} });
  reconnect.remember(fakeSession(), 40);
  return { host, reconnect, bodies };
}

describe('the soak page (R2.1, R2.2 across a daemon restart)', () => {
  it('reads ?screen=soak from its address, and nothing else', () => {
    expect(screenFromLocation({ search: '?screen=soak' })).toBe('soak');
    expect(screenFromLocation({ search: '' })).toBeNull();
    expect(screenFromLocation({ search: '?screen=main' })).toBeNull();
    expect(screenFromLocation({ search: '?muted=1' })).toBeNull();
  });

  it('says it is a soak page when it asks to carry its play on, and stops when the daemon refuses', async () => {
    const t = lost('soak');
    await t.reconnect.carryOn('unknown_session');
    expect(t.bodies).toHaveLength(1);
    expect(t.bodies[0]).toMatchObject({ screen: 'soak' });
    expect(t.host.failures).toHaveLength(1);
    expect((t.host.failures[0] as { code: string }).code).toBe('unknown_session');
  });

  it("an owner's page asks exactly as before, with no screen key", async () => {
    const t = lost(null);
    await t.reconnect.carryOn('unknown_session');
    expect(t.bodies).toHaveLength(1);
    expect(t.bodies[0]).not.toHaveProperty('screen');
  });
});
```

**Impact:** every criterion is shown by a test through the injected runner, store and fakes; no test starts a Chrome or touches the network.

## Principles applied

- Boundary discipline: the torrent-only rule is validated once, in `playBody`'s refine at the HTTP boundary (400); the service keeps a single assertion (`checkSoak`) that throws a plain `Error` (a caller's bug) rather than re-answering the user; `soak_off` is one service method (`refuseSoakOff`) the route calls before its first write, so "start nothing" holds for `audio_lang` too.
- Make illegal states unrepresentable: `StreamSession.screen` is a required `'main' | 'soak'` set by the store (no optional field whose absence means `main`), and `PlayOptions.screen` is `'soak' | null` (there is no way to ask for `main` explicitly, and `playBody` refuses `"main"`).
- Laziness protocol: one soak session at a time reuses `letGo` (torrent, in-flight entry, kept outcome) and the existing `PlayLog.ended(session, 'replaced')` instead of a new play log API; the readers of the stream on screen (Step 9) need no change because a soak report never feeds `StreamLive`; `PlayOptions` replaces five copies of the same inline options type instead of adding `screen` five times; the soak open needs no new runner, only other arguments.
- Test behavior, not implementation: R2.5's next-episode check observes the `neighbors` hook (the service's dependency boundary) and `torrentsOnScreen()` instead of spying on the private `ahead` field; R2.7 observes `session().torrent.held` and the play log sink's calls; R2.4 reads `GET /api/movies/player`.
- Prove it works: the Proof drives a throwaway daemon (`verify.sh up --torrent`) over HTTP and reads the rows back, besides the unit and integration tests.

## Verification

**Build:** `npm run typecheck && npm run docs:gen && npm run docs:check`
**Tests:** `npm test && npm run test:int`
**Proof:** a throwaway daemon with torrents against the loopback seeder drives soak plays over HTTP; position reports are posted as the player page would (the fake CLI opens no page); rows are read back read-only.
- Harness: `.claude/skills/verify-notesd` (`verify.sh up --torrent`; one extra run with `NOTESD_SOAK_SCREEN=off`)
- Feature-map entries: `features/direct-streaming.md` (phase 6 adds the soak journey to it; this phase drives the existing `--torrent` setup)
- Setup (run once, from the worktree; every journey below uses these names, in this order):
  ```sh
  cd /home/miftah/.worktrees/mcp-notes/soak-screen
  V=.claude/skills/verify-notesd/scripts/verify.sh
  eval "$($V up --torrent | grep -E '^(RUN|URL|TORRENT)=')"
  D=$HOME/.local/state/notesd-verify/$RUN; DB=$(cat "$D/db")
  q() { printf 'begin read only;\n%s;\nrollback;\n' "$1" | docker exec -i mcp-notes-pg-verify psql -X -q -tA -v ON_ERROR_STOP=1 -U postgres -d "$DB" | sed '/^BEGIN$/d;/^ROLLBACK$/d'; }
  post() { curl -sS -X POST -H 'content-type: application/json' -H "Origin: $URL" -d "$2" "$URL$1"; }
  code() { curl -sS -o "$D/last.json" -w '%{http_code}' -X POST -H 'content-type: application/json' -H "Origin: $URL" -d "$2" "$URL$1"; }
  calls() { cat "$D/direct/calls.jsonl" 2>/dev/null | wc -l; }
  ```
- Journeys:
  - **J1** · traces R1.3 — `S1=$(post /api/stream/play '{"kind":"movie","tmdb_id":990001,"provider":"torrent","screen":"soak"}'); SOAK1=$(jq -r .session.session_id <<<"$S1"); jq -e '. as $a | $a.ok == true and ($a.page_url | endswith("/stream/" + $a.session.session_id + "?screen=soak")) and ($a.attempts | type == "array")' <<<"$S1" && tail -1 "$D/direct/calls.jsonl" | jq -e --arg u "$(jq -r .page_url <<<"$S1")" '.args == ["open",$u,"--screen","soak"]'` → passes when both `jq -e` print `true` (the answer is `{ok, page_url, session, attempts}` with the page at `/stream/<session>?screen=soak`, and the fake CLI's last call is exactly `open <page_url> --screen soak`, no `--fullscreen`)
  - **J2** · traces R1.4 — `N=$(calls); R=$(q "select count(*) from stream_play_log"); code /api/stream/play '{"kind":"movie","tmdb_id":990002,"screen":"soak"}'; jq -r .error "$D/last.json"; code /api/stream/play '{"kind":"movie","tmdb_id":990002,"provider":"cloud","screen":"soak"}'; sleep 1; [ "$(calls)" = "$N" ] && [ "$(q "select count(*) from stream_play_log")" = "$R" ] && echo unchanged` → passes when both `code` calls print `400`, the error is `invalid_body`, and it prints `unchanged` (no resolver or open call, no play log row)
  - **J3** · traces R2.4 — `printf 'slow:5000\n' > "$TORRENT/index-mode"; (post /api/stream/play '{"kind":"movie","tmdb_id":990003,"provider":"torrent","screen":"soak"}' > "$D/s3.json") & sleep 2; curl -sS "$URL/api/movies/player" | jq -c '{starting: [.starting[].tmdb_id], busy}'; wait; printf 'ok\n' > "$TORRENT/index-mode"; SOAK3=$(jq -r .session.session_id "$D/s3.json"); HASH3=$(jq -r .session.torrent.info_hash "$D/s3.json"); echo "$SOAK3"` → passes when the player read prints `{"starting":[],"busy":false}` while the soak ask was still waiting on the index, and `SOAK3` is a session id afterwards
  - **J4** · traces R2.7 — `sleep 1; q "select coalesce(ended,'-') from stream_play_log where session = '$SOAK1'"; q "select coalesce(ended,'-') from stream_play_log where session = '$SOAK3'"; npx vitest run tests/unit/directStream/soakScreen.test.ts -t "R2.7"` → passes when the first query prints `replaced` (J3's soak open ended J1's soak session), the second prints `-`, and the test passes (the earlier session's torrent is let go, `held` false, the owner's stays held)
  - **J5** · traces R2.1, R2.2, R2.3 — `printf 'hls\n' > "$D/direct/mode"; OWNER=$(post /api/stream/play '{"kind":"movie","tmdb_id":467905}' | jq -r .session.session_id); code /api/stream/sessions/$OWNER/position '{"position_s":10,"duration_s":600}'; code /api/stream/sessions/$SOAK3/position '{"position_s":5,"duration_s":600}'; code /api/stream/sessions/$SOAK3/position '{"position_s":10,"duration_s":600}'; sleep 1; curl -sS "$URL/api/movies/player" | jq -r .stream.session_id; q "select coalesce(ended,'-') from stream_play_log where session = '$OWNER'"; q "select count(*) from movie_plays where stream_session = '$SOAK3'"; q "select channel || '|' || info_hash from movie_title_channels where title_id = 'movie-990003'"` → passes when the three `code` calls print `200`, the player's stream is `$OWNER`, the owner's row prints `-` (never `replaced`), the soak's `movie_plays` count is `0`, and the channel prints `torrent|$HASH3`
  - **J6** · traces R2.6 — `printf 'empty\n' > "$TORRENT/index-mode"; code /api/stream/play '{"kind":"movie","tmdb_id":990002,"provider":"torrent","screen":"soak"}'; printf 'ok\n' > "$TORRENT/index-mode"; sleep 1; q "select string_agg(soak::text, ',' order by id) from stream_play_log where session in ('$SOAK1','$SOAK3')"; q "select soak from stream_play_log where session = '$OWNER'"; q "select soak from stream_play_log where tmdb_id = 990002 and outcome = 'failed'"` → passes when the play prints `502`, the soak sessions' rows print `true,true` (a `::text` cast), the owner's prints `f`, and the failed soak row prints `t` (psql `-tA` prints a boolean as `t`/`f`)
  - **J7** · traces R2.5 — `npx vitest run tests/unit/directStream/soakScreen.test.ts -t "R2.5"` → passes when the test passes: `torrentsOnScreen()` (what downloads pause for) lists only the owner's torrent, and two half-watched reports of a soak episode never ask for its next episode while the owner's do
  - **J8** · traces R3.1 — `npx vitest run tests/unit/directStream/soakScreen.test.ts -t "R3.1"` → passes when the test passes: with the streaming Chrome's resolve held open, the soak play answers and its `open --screen soak` was run before the held resolve ended, and the owner's open still runs with `--fullscreen` after it
  - **J9** · traces R1.5 — `eval "$(NOTESD_SOAK_SCREEN=off $V up --torrent | grep -E '^(RUN|URL)=' | sed 's/^/OFF_/')"; curl -sS -o /dev/null -w '%{http_code} ' -X POST -H 'content-type: application/json' -H "Origin: $OFF_URL" -d '{"kind":"movie","tmdb_id":990001,"provider":"torrent","screen":"soak"}' "$OFF_URL/api/stream/play"; curl -sS -X POST -H 'content-type: application/json' -H "Origin: $OFF_URL" -d '{"kind":"movie","tmdb_id":990001,"provider":"torrent","screen":"soak"}' "$OFF_URL/api/stream/play" | jq -r .error; cat "$HOME/.local/state/notesd-verify/$OFF_RUN/direct/calls.jsonl" 2>/dev/null | wc -l; $V down "$OFF_RUN"` → passes when it prints `503`, then `soak_off`, then `0` (the fake CLI was never called)
  - **J10** · traces R2.1, R2.2 — on the J1 run (before `$V down`): `code /api/stream/continue "{\"kind\":\"movie\",\"tmdb_id\":990001,\"session_id\":\"$(printf 'L%.0s' {1..32})\",\"screen\":\"soak\"}"; jq -r .error "$D/last.json"; q "select count(*) from movie_plays where stream_session is not null and title_id = 'movie-990001'"; npx vitest run tests/unit/directStream/soakScreen.test.ts web/src/stream/soakPage.test.tsx -t "restart|another episode"` → passes when the continue prints `403`, the error is `unknown_session`, the count is `0`, and vitest reports the restart and episode tests passed (a soak page's continue carries `screen: "soak"`, the daemon refuses a soak session it no longer holds and makes nothing, an alive soak session is answered `continued: false` and stays `soak`, a soak session never moves to another episode, and an owner's page continues and switches as before)
- Neighbor check: a play without `screen` must be untouched — on a separate `verify.sh up --direct-stream` run, `.claude/skills/verify-notesd/scripts/direct-stream/playlog.sh <RUN> replaced` (an owner's play replaced by another owner's play still ends `replaced`) and `.claude/skills/verify-notesd/scripts/direct-stream/journey.sh <RUN>` (its open is still `["open",".../stream/<sid>","--fullscreen"]`, `journey.sh:94`) both end in `PASS`; then `$V down` that run and `$V down "$RUN"`.
- Cost: none (no model call, no real network; the fake TMDB, fake resolver and loopback seeder answer everything).

**Exit criteria:** `npm run typecheck`, `npm test` (with `tests/unit/docs/reference.test.ts` and `web/src/stream/soakPage.test.tsx`) and `npm run test:int` pass; J1–J10 pass on throwaway daemons; a play without `screen` answers, opens and writes exactly as before (the neighbor check and the unchanged existing tests).

## Handoffs

- **Restart (closed in this phase, reconciler):** a soak page whose session a daemon restart ended asks `POST /api/stream/continue` like any page. Step 9b and Step 4f′ close it here: the soak page's address carries `?screen=soak`, the page sends `screen: "soak"` with its continue, and `continueSession` answers a soak session it no longer holds with 403 `unknown_session` and makes nothing. Phase 5 adds its own refusal of a yielded session (`was` in its `yielded` set) at the head of `continueSession`, before the alive check; the two do not overlap. Phase 5's `PositionReport.buffer_s` edit of `web/src/stream/session.ts` is in another place of the file (`:123`).
- **Phase 4 (serial priority):** `openPage`'s main branch calls `this.serial(() => this.openWith([...'--fullscreen']))` with one argument; phase 4's `serial(job, priority)` keeps that `normal`. `soakQueue` duplicates `serial`'s five lines on purpose (another chain); phase 4 should not merge them. Phase 4's `TorrentResolveOptions.soak` needs the soak flag at resolve time: `torrentSession` and `magnetSession` read it from their `track` (`track?.soak === true`, Step 4b), which `begin` fills; `diskSession` has no track, so phase 4 adds a trailing `soak = false` parameter to it and passes `options.screen === 'soak'` from `playDirect`'s `diskSession` call. This phase sets `session.screen` only after the session exists.
- **Phase 5 (gate):** the `soak_held` gate belongs before `begin()` in `play`/`playWithin`, next to `checkSoak`, so a held ask has no in-flight entry and no play log row. A soak ask whose torrents all fail still records `channelFailed(ref, 'torrent')` in `torrentSession` (as every torrent play does today); phase 5 decides that only for held asks (R4.1).
- **Phase 6 (docs, map, driver):** `docs/guide/streaming.md` ("The soak screen", the rules, the soak page's `?screen=soak` and that a soak play is never carried on after a restart), `CLAUDE.md`, `features/direct-streaming.md` and a soak journey script (J1–J6 above are a ready recipe; the soak page's address ends `?screen=soak`), and `soak.py` sending `screen: "soak"`. The configuration row links to `../streaming.md` with no anchor; phase 6 may point it at its new section. `verify.sh`'s `NOTESD_SOAK_SCREEN` line is this phase's (Step 9c); phase 6 does not add it again.
- A soak play with `provider: "torrent"` still tries this machine's finished download of the title first (`diskSession`), exactly as an owner's `torrent` play does; it never reads the cloud stream cache (`cachedSession` is only reached with no provider or `cloud`, which the route refuses for a soak play). If the soak should always measure a swarm, that is a later change, not this phase's.

## Rollback

Revert this phase's commit. No schema change and no migration here; the play log's `soak` column (phase 2) stays and is
simply never set true. Without the revert, `NOTESD_SOAK_SCREEN=off` in `.env.local` makes every soak ask 503 `soak_off`
and starts nothing, leaving every other play as before.
