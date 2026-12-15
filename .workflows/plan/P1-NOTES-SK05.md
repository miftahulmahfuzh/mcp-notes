> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/PLAN.md` phase 5. Source: `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/phase-5.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 5: Screen guard: WARP freeze and line yield

**Plan set:** `SOAK_SCREEN_PLAN.md`
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Satisfies:** R4, R5 — WARP stays frozen and the soak gives way to the line while the owner streams
**Criteria:** R4.1, R4.2, R4.3, R5.1, R5.2, R5.3
**Depends on:** Phase 2, 3, 4
**Difficulty:** HARD
**Package:** `src/directStream`

---

## Goal

After this phase notesd tracks, in memory, what the owner's screen is doing. That is one `ScreenWatch`, fed by every position report of a non-soak page.

- While a stream is on screen, or an owner's play is being started, a soak torrent ask never switches Cloudflare WARP. If the ask reached no peer on the office network, it is held (409 `soak_held`, `warp_frozen`). A WARP that a soak ask let go of while the screen was busy is put back off only once the screen is idle.
- While the on-screen player reports a stall or a thin buffer, new soak asks are held (409 `soak_held`, `screen_pressure`).
- When that pressure begins, every soak session holding a torrent gives way: its torrent is let go, the session ends, its row is ended `yielded`, and the session cannot be continued.
- Soak rows measured while the screen was busy carry `shared_line`.

## Assumptions (from phases 2, 3, 4, as their plans and C2–C4 state them)

- **Phase 2 (C2):**
  - `PlayAsk.soak?`, `PlayAsk.sharedLine?` exist.
  - `PlayLog.shared(sessionId)` exists and is in both `PlayLogSink` and `PlayLogFeed`.
  - `PlayLog.ended(session, 'yielded')` is valid.
  - The rows carry `soak` / `sharedLine` (Drizzle names). `MemoryPlayLog` rows therefore have `soak` and `sharedLine` keys.
- **Phase 3 (C3, `phase-3.md` step 5):**
  - `PlayOptions = { resumeS?, provider?, magnet?, screen?: 'soak' | null }`.
  - `play` and `playWithin` call `this.checkSoak(options)` first.
  - `begin` has `const soak = options.screen === 'soak'` and builds `ask` with `...(soak ? { soak: true } : {})`.
  - `PlayTrack.soak?: boolean`, declared `soak: boolean` on `PlayInFlight`: `begin` hands the entry down as the play's `track`, so a soak play is `track?.soak === true` inside `torrentSession` / `magnetSession`.
  - The soak page's address is `/stream/<id>?screen=soak`; the page sends `screen: "soak"` with a continue, and `continueSession` answers a soak session it no longer holds `unknown_session` (403) after its alive check. `web/src/stream/session.ts` has phase 3's `screenFromLocation` and `continueSession(memory, fetchImpl, screen)`; this phase edits only `PositionReport` there.
  - `playDirect` sets `session.screen = 'soak'` and ends with `return this.openPage(session);`.
  - `StreamSession.screen: 'main' | 'soak'`.
  - `starting()` and `torrentsOnScreen()` leave soak out.
  - The position route has `const soak = session.screen === 'soak';` and an `if (soak) { ... return c.json(...) }` block after the play-log block. That block never feeds `StreamLive`.
  - `PositionSession.screen?`.
  - `DirectStreamServiceOptions.soakScreen?: boolean` (tests pass `true`).
  - `soak_off` is in `DirectStreamErrorCode` and `directStreamErrorResponse`.
  - The fake CLI answers `open … --screen soak`.
- **Phase 4 (C4):**
  - `DirectStreamServiceOptions.screenBusy` and `DirectStreamWiring.screenBusy` exist.
  - `start.ts` sets `screenBusy: () => streamLive?.current() != null || (directStream?.starting(null).length ?? 0) > 0,` in the `buildDirectStreamService` wiring literal.
  - `DirectStreamService.screenBusy()` is public.
  - Phase 4 added `const soak = track?.soak === true;` right after `const startS = await this.startAt(ref, resumeS);` in `torrentSession` and in `magnetSession` (the one threading of the set, reconciled), spreads `...(soak ? { soak: true } : {})` into their torrent source options, and gave `diskSession` a trailing `soak = false` parameter. **This phase reads that same `soak` local** for its WARP freeze (steps 5e, 5f). `soakAsks` (step 5) is kept only for `yieldToScreen`, which has to reach every soak play being started from outside the play.
- **What this phase quotes as it stands today** (no other phase owns these): `throughWarp`, `torrentThroughWarp`, `WarpHolds`, `continueSession`'s head, `directStreamErrorResponse`'s cases, `positionBody`, and the web position report.

## Interface Contract

**Deletes:** nothing.

**Renames:** nothing.

**Creates:**
- In `src/directStream/screenWatch.ts` (new file): `ScreenWatch`, `ScreenReport`, `ScreenWatchOptions`, `ScreenGuard` (= `Pick<ScreenWatch, 'busy' | 'busySince' | 'pressure' | 'onPressure'>`), `SCREEN_STALL_WINDOW_MS = 30_000`, `SCREEN_THIN_BUFFER_S = 10`.
- In `src/directStream/torrentWarp.ts`: `WarpFrozen` (Error), `SoakWarp`, `WarpRoundOptions`, `WARP_PUT_BACK_EVERY_MS = 5_000`, `WarpHoldsOptions`, `WarpHolds.releaseSoak(played, busy)`, `WarpHolds.putBackOwed()`, `WarpHolds.owing`. `TorrentWarp` also gains `putBackEvery?`.
- In `src/directStream/types.ts`: `'soak_held'` in `DirectStreamErrorCode`, the `SoakHeldReason` type, and `soakHeld(reason, message, attempts)`.
- `SessionStore.end(session)` (`src/directStream/sessions.ts`).
- In `src/directStream/service.ts`:
  - `DirectStreamServiceOptions.screenWatch?: ScreenGuard | null` and `DirectStreamWiring.screenWatch?: ScreenGuard | null`.
  - `PlayTrack.held?`.
  - private `soakAsks`, `yielded`, `holdForScreen`, `soakAsk`, `unlessHeld`, `dropHeld`, `rememberYielded`, `yieldToScreen`, `yieldSession`.
  - `SCREEN_PRESSURE_HELD`.
- `AppDeps.screenWatch?: ScreenWatch | null` (`src/deps.ts`).
- The start-time `DirectStreamWiring.screenWatch: ScreenWatch | null` (`src/directStream/start.ts`).
- `StreamPositionDeps.screen?`.
- `positionBody.buffer_s`.
- `PositionReport.buffer_s` (`web/src/stream/session.ts`).

**Signature changes:**
- `torrentThroughWarp(warp, holds, first, again, now?)` -> `torrentThroughWarp(warp, holds, first, again, options: WarpRoundOptions = {})`. No caller passes `now` today.
- `new WarpHolds(sw)` -> `new WarpHolds(sw, options: WarpHoldsOptions = {})`.
- Private `throughWarp(ref, out, again)` -> `throughWarp(ref, out, again, soak: boolean)`.
- `positionReport(video, extra, stats)` -> `positionReport(video, extra, stats, bufferS)` (web).
- `directStreamRoutes` deps add `'screenWatch'`.

**HTTP:**
- `POST /api/stream/play` gains 409 `{error: 'soak_held', reason: 'warp_frozen' | 'screen_pressure', message, attempts}`.
- `POST /api/stream/continue` answers 403 `unknown_session` for a soak session that yielded.
- `POST /api/stream/sessions/:id/position` accepts `buffer_s` (number ≥ 0 or null).

**Requires (from earlier phases):** see Assumptions above: C2 `PlayAsk.sharedLine`, `PlayLog.shared`, `'yielded'`; C3 `PlayOptions.screen`, `StreamSession.screen`, `checkSoak`, the route's soak branch; C4 `screenBusy` wiring.

**Leaves alone (owned by others):**
- `claude/streaming/warp.mjs`.
- `src/directStream/downloads/warp.ts`. Its `DownloadWarp.release` still maps to `WarpHolds.release`, unchanged.
- `src/directStream/playLog/*` internals (phase 2).
- `titleSearchExclusion`.
- `docs/guide/streaming.md`, `CLAUDE.md`, `.claude/skills/verify-notesd/*` and `soak.py` (phase 6).

## Files

| File | Action | What changes |
|---|---|---|
| `src/directStream/screenWatch.ts` | create | the screen guard |
| `src/directStream/torrentWarp.ts` | modify (whole file, 146 lines) | `WarpFrozen`, soak options on `torrentThroughWarp`, `WarpHolds` deferred put-back |
| `src/directStream/types.ts` | modify | `:149`, `:163`: `soak_held` code, `SoakHeldReason`, `soakHeld()` |
| `src/directStream/sessions.ts` | modify | (`SessionStore`, after `useCache`, ~`:279`): `end(session)` |
| `src/directStream/service.ts` | modify | the options; `PlayTrack.held`; `play`/`playWithin` gate; `begin`; `playDirect` pre-open check; `torrentSession`/`magnetSession` WARP and held; `throughWarp`; the constructor; yield; `continueSession` refusal; wiring builder |
| `src/directStream/start.ts` | modify | (`streamLive` ~`:107`, the service wiring `:147-164`, return `:187`, interface `:33`): one `ScreenWatch`, given to the service, replaces phase 4's `screenBusy` closure |
| `src/deps.ts` | modify | `:142`: `screenWatch` |
| `src/daemon.ts` | modify | `:144`: `screenWatch: stream.screenWatch` |
| `src/http/directStreamApi.ts` | modify | (`directStreamErrorResponse` `:65`, `directStreamRoutes` `:91`/`:261`, `positionBody` `:290`, `StreamPositionDeps` `:329`, `streamPositionRoutes`): 409, deps, `buffer_s`, note / shared |
| `web/src/stream/session.ts` | modify | `:123`: `PositionReport.buffer_s` |
| `web/src/stream/positionReports.ts` | modify | `:22`, `:63`: sends `buffer_s` |
| `web/src/stream/positionReports.test.tsx` | modify | expectation plus one test |
| `web/src/stream/controller.test.tsx` | modify | `:39-45`: `withoutStats` also drops `buffer_s` |
| `scripts/docs/httpRoutes.ts` | modify | `:250`, `:252`, `:273`: the three route texts |
| `docs/guide/reference/http-api.md` | regenerate | `npm run docs:gen` |
| `tests/unit/directStream/screenWatch.test.ts` | create | the guard's behaviour |
| `tests/unit/streaming.warp.test.ts` | modify | soak WARP rounds and the deferred put-back |
| `tests/unit/directStream/screenGuard.test.ts` | create | the service through the HTTP routes: R4.1–R4.3, R5.1–R5.3 |
| `tests/unit/directStream/positionRoute.test.ts` | modify | the route feeds the guard; soak reports marked shared |
| `tests/unit/start/directStreamStart.test.ts` | modify | the wiring |

## Implementation Steps

### Step 1: The screen guard
**File:** `src/directStream/screenWatch.ts` (new)

**Code:**
```ts
/**
 * The screen guard (soak-screen phase 5): what the soak (a play asked with `screen: "soak"`) gives way to. In memory
 * only. The position route feeds it every report of a page that is not a soak page; DirectStreamService asks it.
 *
 * - busy: a stream is on screen (StreamLive, which a soak page never feeds) or an owner's play is being started
 *   (DirectStreamService.starting, which leaves soak plays out). WARP is never switched for a soak ask then.
 * - busySince(at): busy at any time since `at`, as far as the samples tell. The samples are every report noted here,
 *   every busy() asked (each play's begin and end asks it) and now. A soak row measured then is `shared_line`.
 * - pressure: the page on screen reported a stall within SCREEN_STALL_WINDOW_MS (its `stalls` or `stalled_ms` rose
 *   between two reports of the same page load), or under SCREEN_THIN_BUFFER_S buffered while playing in its last
 *   report, and it is still on screen. A soak ask is held then. When pressure begins, `onPressure` listeners run:
 *   the soak sessions playing give way.
 *
 * The stall window is measured on `clock` (monotonic: performance.now), because this machine's wall clock steps.
 * `now` is the wall clock that PlayAsk.at is read on, used only to compare with it.
 */

export const SCREEN_STALL_WINDOW_MS = 30_000;
export const SCREEN_THIN_BUFFER_S = 10;

/** One position report of a page that is not a soak page, as the position route reads it. */
export interface ScreenReport {
  sessionId: string;
  /** The page's counters since its load (readPageStats); null when the report carried none. */
  stats: { load: string; stalls: number; stalledMs: number } | null;
  /** Seconds buffered ahead of the position; null when the page could not say. */
  bufferS: number | null;
  paused: boolean;
  beat: boolean;
  /** `ended` or `closed`: the page leaves the screen. */
  over: boolean;
}

export interface ScreenWatchOptions {
  /** The session of the stream on screen (StreamLive.current), never a soak page's; null when none. */
  onScreen: () => string | null;
  /** True while an owner's play is being started (DirectStreamService.starting leaves soak plays out). */
  starting: () => boolean;
  now?: () => Date;
  clock?: () => number;
}

/** What DirectStreamService reads of the guard. */
export type ScreenGuard = Pick<ScreenWatch, 'busy' | 'busySince' | 'pressure' | 'onPressure'>;

interface ScreenPage {
  sessionId: string;
  load: string | null;
  stalls: number;
  stalledMs: number;
  /** When (clock) its counters last showed a new stall; null: never. */
  stallAt: number | null;
  /** Its last report said under SCREEN_THIN_BUFFER_S buffered while the film played. */
  thin: boolean;
}

export class ScreenWatch {
  private readonly now: () => Date;
  private readonly clock: () => number;
  private lastBusyAt: Date | null = null;
  private page: ScreenPage | null = null;
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly o: ScreenWatchOptions) {
    this.now = o.now ?? (() => new Date());
    this.clock = o.clock ?? (() => performance.now());
  }

  /** True while a stream is on screen or an owner's play is being started. Every true answer is kept as a sample. */
  busy(): boolean {
    const busy = this.o.onScreen() !== null || this.o.starting();
    if (busy) this.lastBusyAt = this.now();
    return busy;
  }

  /** True when busy now, or when a sample said busy at or after `at`. */
  busySince(at: Date): boolean {
    if (this.busy()) return true;
    return this.lastBusyAt !== null && this.lastBusyAt.getTime() >= at.getTime();
  }

  /** True while the page on screen stalled within the window or is short of buffer while playing. */
  pressure(): boolean {
    const page = this.page;
    return page !== null && this.o.onScreen() === page.sessionId && this.pressing(page);
  }

  /** Called once each time pressure begins. A listener that throws is ignored. */
  onPressure(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** A report of a page that is not a soak page: that page is on screen (the route makes it so unless it is over). */
  note(report: ScreenReport): void {
    this.lastBusyAt = this.now();
    const was = this.pressure();
    if (report.over) {
      if (this.page?.sessionId === report.sessionId) this.page = null;
      return;
    }
    const prev = this.page !== null && this.page.sessionId === report.sessionId ? this.page : null;
    const stats = report.stats;
    let rose = false;
    // Counters run per page load: a new load starts them at 0 again, so only the same load's counters are compared.
    if (prev !== null && stats !== null && prev.load === stats.load) rose = stats.stalls > prev.stalls || stats.stalledMs > prev.stalledMs;
    const page: ScreenPage = {
      sessionId: report.sessionId,
      load: stats?.load ?? prev?.load ?? null,
      stalls: stats?.stalls ?? prev?.stalls ?? 0,
      stalledMs: stats?.stalledMs ?? prev?.stalledMs ?? 0,
      stallAt: rose ? this.clock() : (prev?.stallAt ?? null),
      thin: !report.paused && !report.beat && report.bufferS !== null && report.bufferS < SCREEN_THIN_BUFFER_S,
    };
    this.page = page;
    if (was || !this.pressing(page)) return;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // A listener never stops a report.
      }
    }
  }

  private pressing(page: ScreenPage): boolean {
    if (page.thin) return true;
    return page.stallAt !== null && this.clock() - page.stallAt < SCREEN_STALL_WINDOW_MS;
  }
}
```
**Impact:** this is a new file. Nothing uses it until step 6.

### Step 2: WARP: the soak round and the deferred put-back
**File:** `src/directStream/torrentWarp.ts` (whole file, replace lines 1–146)

**Change:**
- `torrentThroughWarp` takes options. With `soak`, while `busy()`, it throws `WarpFrozen` at the exact point where it would otherwise hold (switch on) WARP. That point is after `noPeersAtAll`, the office SSID check and the owner's-WARP check, so the existing predicates are reused, not copied.
- A soak ask that joins a WARP this service already holds switches nothing and is let in.
- A soak ask lets go through `releaseSoak`. When it is the last holder, nothing played through WARP, and the screen is busy, WARP is left on and a put-back is owed. The put-back is polled every 5 s by an unref'd interval (injectable) and runs once busy is false.
- A new `hold()` cancels the owed put-back: the next last release decides again.
- `release()` is untouched, so downloads keep today's rules.

**Code:**
```ts
import { OFFICE_SSID, type WarpState, type WarpSwitch } from '../streaming/warp.js';
import { NO_FILE_LIST, TORRENT_PROVIDER, TORRENTS_LEFT, type TorrentResolve } from './torrent/source.js';
import type { ResolveAttempt } from './types.js';

/**
 * Whether the daemon switches WARP on by itself (true) or only says it may help (false). Set by the measurement of
 * 2026-11-20 on kosan_baruu (docs/guide/streaming.md, "Cloudflare WARP for torrents").
 */
export const TORRENT_WARP_AUTO = true;

/** The attempt a torrent play on the office network adds: the hint, or what switching WARP on did. */
export const WARP_ATTEMPT = 'WARP';

/** How often a put-back a soak ask owes looks whether the screen is idle now. */
export const WARP_PUT_BACK_EVERY_MS = 5_000;

/**
 * Cloudflare WARP for a torrent play that found no peer at all. `auto` false: the play's answer only says that WARP may
 * help; true: WARP is switched on once and the torrents asked again (NOTESD_STREAM_WARP=off builds none of it).
 * `putBackEvery`: how a put-back a soak ask owes is polled (a test's seam); unset, an unref'd setInterval.
 */
export interface TorrentWarp {
  switch: WarpSwitch;
  auto: boolean;
  putBackEvery?: (fn: () => void, ms: number) => () => void;
}

/** A soak ask's view of the screen (ScreenWatch.busy): while busy, WARP is not switched for it. */
export interface SoakWarp {
  busy(): boolean;
}

/** torrentThroughWarp's options. `soak`: the ask is a soak play's (null or unset: an owner's play, as always). */
export interface WarpRoundOptions {
  now?: () => number;
  soak?: SoakWarp | null;
}

/**
 * A soak ask found no peer at all on the office network with WARP off while a stream is on screen or an owner's play
 * is being started: WARP carries the whole machine's traffic, so it is not switched, and the ask is held.
 */
export class WarpFrozen extends Error {
  override name = 'WarpFrozen';
}

/**
 * True when torrents were tried and not one swarm sent a file list: every torrent attempt that is not `skipped`
 * is the open's `no file list from the swarm`. A torrent that did answer (a dub, too little of the file in time,
 * no video in it) means peers are reached, and WARP is no help.
 */
export function noPeersAtAll(attempts: readonly ResolveAttempt[]): boolean {
  const tried = attempts.filter((a) => a.provider.startsWith(`${TORRENT_PROVIDER}: `) && a.outcome !== 'skipped');
  return tried.length > 0 && tried.every((a) => a.outcome === 'no_stream' && a.detail.startsWith(NO_FILE_LIST));
}

export interface WarpHoldsOptions {
  /** Runs `fn` every `ms` until the answer is called; default an unref'd setInterval. */
  every?: (fn: () => void, ms: number) => () => void;
  log?: (line: string) => void;
}

function everyUnref(fn: () => void, ms: number): () => void {
  const timer = setInterval(fn, ms);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * The torrent asks that hold WARP on, per service. WARP is switched on by the first and put back off only by the last
 * to let go, and only when this service switched it on and no ask played through it (then it stays on). A WARP the
 * owner turned on is never held here, so it is never switched off. A soak ask that is the last to let go while a
 * stream is on screen or a play is being started leaves WARP on and owes the put-back, made once that is over
 * (switching WARP would cut the stream on screen). A new hold takes over an owed put-back.
 */
export class WarpHolds {
  private holders = 0;
  /** The switch on that this service made, while some ask still holds it or a put-back is owed. */
  private on: Promise<WarpState | null> | null = null;
  private played = false;
  /** Every switch goes after the one before it. */
  private chain: Promise<unknown> = Promise.resolve();
  /** The put-back a soak ask owes: the screen it waits for, and how to stop polling it. */
  private owed: { busy: () => boolean; stop: () => void } | null = null;

  constructor(
    private readonly sw: WarpSwitch,
    private readonly o: WarpHoldsOptions = {},
  ) {}

  /** True while this service switched WARP on and an ask still holds it (or a put-back is owed): another ask may join it. */
  get ours(): boolean {
    return this.on !== null;
  }

  /** True while a soak ask's put-back waits for the screen. */
  get owing(): boolean {
    return this.owed !== null;
  }

  private set(on: boolean): Promise<WarpState | null> {
    const next = this.chain.then(() => this.sw.set(on).catch(() => null));
    this.chain = next;
    return next;
  }

  /** Holds WARP on, switching it on for the first holder. Answers the switch's state; a failed switch holds nothing. */
  async hold(): Promise<WarpState | null> {
    this.holders += 1;
    this.cancelOwed();
    this.on ??= this.set(true);
    const on = this.on;
    const state = await on;
    if (state === null || !state.ok || state.warp !== 'connected') {
      this.holders -= 1;
      if (this.holders === 0 && this.on === on) this.on = null;
    }
    return state;
  }

  /**
   * Lets go after the ask (`played`: it played through WARP, which then stays on). `held`: another ask still holds
   * it; `kept`: an ask played through it; else the switch's state after putting WARP back off.
   */
  async release(played: boolean): Promise<'held' | 'kept' | WarpState | null> {
    this.holders -= 1;
    if (played) this.played = true;
    if (this.holders > 0) return 'held';
    const keep = this.played;
    this.on = null;
    this.played = false;
    return keep ? 'kept' : this.set(false);
  }

  /**
   * `release` for a soak ask. Last to let go, nothing played through WARP, and `busy()` (a stream on screen, an
   * owner's play being started): WARP stays on and `deferred` is answered. `busy` is polled every
   * WARP_PUT_BACK_EVERY_MS, and WARP goes back off once it says false. Anything else is `release` as is.
   */
  async releaseSoak(played: boolean, busy: () => boolean): Promise<'held' | 'kept' | 'deferred' | WarpState | null> {
    if (this.holders === 1 && !played && !this.played && this.on !== null && busy()) {
      this.holders = 0;
      const every = this.o.every ?? everyUnref;
      this.owed = { busy, stop: every(() => void this.putBackOwed(), WARP_PUT_BACK_EVERY_MS) };
      return 'deferred';
    }
    return this.release(played);
  }

  /** Makes the owed put-back once the screen is idle. Null while none is owed or the screen is still busy. */
  async putBackOwed(): Promise<WarpState | null> {
    const owed = this.owed;
    if (owed === null || owed.busy()) return null;
    this.cancelOwed();
    this.on = null;
    this.played = false;
    const back = await this.set(false);
    this.o.log?.(
      back?.ok === true && back.warp === 'disconnected'
        ? '[notesd] direct stream: WARP: nothing is on screen any more, so the WARP a soak play let go of was put back off'
        : `[notesd] direct stream: WARP: the WARP a soak play let go of could not be put back off (${back?.error ?? 'the switch failed'}): /warp off`,
    );
    return back;
  }

  private cancelOwed(): void {
    this.owed?.stop();
    this.owed = null;
  }
}

const attempt = (outcome: ResolveAttempt['outcome'], detail: string, tookS: number | null = null): ResolveAttempt => ({ provider: WARP_ATTEMPT, outcome, took_s: tookS, detail });

/**
 * After a torrent ask that found no peer at all (`noPeersAtAll`), on the office network with WARP off: with `auto`,
 * WARP is switched on and `again` asks the torrents once more. WARP stays on when that played, and is put back off
 * when it did not and no other ask of this service still holds it (`holds`); without `auto`, the answer gains one
 * hint line and nothing is switched. Anywhere else (another network, WARP turned on by the owner, peers that did
 * answer) nothing is added. WARP on because another ask of this service holds it is joined: asked again under it.
 * Never for a cloud stream.
 *
 * `soak` (a soak play's ask): while `soak.busy()`, WARP that is off is never switched: throws WarpFrozen instead, at
 * the very point an owner's ask would switch it. A WARP this service holds is still joined (nothing is switched). A soak
 * ask lets go through `releaseSoak`, so a put-back while the screen is busy waits for it. Throws nothing else but what
 * `again` throws.
 */
export async function torrentThroughWarp(
  warp: TorrentWarp,
  holds: WarpHolds,
  first: Extract<TorrentResolve, { ok: false }>,
  again: () => Promise<TorrentResolve>,
  options: WarpRoundOptions = {},
): Promise<TorrentResolve> {
  const now = options.now ?? (() => Date.now());
  const soak = options.soak ?? null;
  if (!noPeersAtAll(first.attempts)) return first;
  let state;
  try {
    state = await warp.switch.status();
  } catch {
    return first;
  }
  if (state.ssid !== OFFICE_SSID) return first;
  // On, and not by this service: the owner's WARP, never touched.
  if (state.warp !== 'disconnected' && !holds.ours) return first;
  const network = `the office network (${state.ssid})`;
  // Here an owner's ask would switch WARP on (or join this service's). A soak ask while the screen is busy may only join.
  if (soak !== null && !holds.ours && soak.busy()) {
    throw new WarpFrozen(`no torrent peer answered on ${network} with Cloudflare WARP off, and WARP is not switched while a stream is on screen or a play is being started`);
  }
  if (!warp.auto) {
    return { ...first, attempts: [...first.attempts, attempt('skipped', `no torrent peer answered on ${network} with Cloudflare WARP off: turning WARP on (/warp on) may reach them`)] };
  }
  const release = (played: boolean): Promise<'held' | 'kept' | 'deferred' | WarpState | null> =>
    soak === null ? holds.release(played) : holds.releaseSoak(played, () => soak.busy());
  const started = now();
  const took = (): number => Math.round((now() - started) / 100) / 10;
  const on = await holds.hold();
  if (on === null || !on.ok || on.warp !== 'connected') {
    return { ...first, attempts: [...first.attempts, attempt('error', `no torrent peer answered on ${network}; Cloudflare WARP could not be turned on (${on?.error ?? 'the switch failed'})`, took())] };
  }
  let second: TorrentResolve;
  try {
    second = await again();
  } catch (err) {
    await release(false);
    throw err;
  }
  // What the first round said was left to try is moot: the second ask tried it.
  const before = first.attempts.filter((a) => a.provider !== TORRENTS_LEFT);
  const back = await release(second.ok);
  if (second.ok) {
    return { ...second, attempts: [...before, attempt('resolved', `no torrent peer answered on ${network}, so Cloudflare WARP was turned on and the torrents asked again. WARP stays on.`, took()), ...second.attempts] };
  }
  const putBack =
    back === 'held'
      ? 'WARP stays on while another torrent play asks through it'
      : back === 'kept'
        ? 'WARP stays on: another torrent play plays through it'
        : back === 'deferred'
          ? 'WARP stays on while a stream is on screen or a play is being started, and goes back off once nothing is'
          : back?.ok === true && back.warp === 'disconnected'
            ? 'WARP was put back off'
            : `WARP could not be put back off (${back?.error ?? 'the switch failed'}): /warp off`;
  return { ...second, attempts: [...before, attempt('no_stream', `no torrent peer answered on ${network}; through Cloudflare WARP the torrents found none either, so ${putBack}.`, took()), ...second.attempts] };
}
```
**Impact:**
- Without `soak`, every branch, every call and every text is today's. The existing `tests/unit/streaming.warp.test.ts` passes unchanged.
- `downloads/warp.ts` keeps calling `hold`/`release` with their old types.

### Step 3: `soak_held` and `SessionStore.end`
**File:** `src/directStream/types.ts:149` and after `DirectStreamError` (`:192`)

**Change:**
- Add `'soak_held'` to `DirectStreamErrorCode` (keep phase 3's `'soak_off'`).
- Add the reason type and the factory after the class.

**Code:**
```ts
export type DirectStreamErrorCode = 'no_source' | 'resolve_failed' | 'open_failed' | 'unknown_session' | 'no_episode' | 'no_subtitle' | 'torrent_off' | 'bad_info_hash' | 'soak_off' | 'soak_held';
```
```ts
/** Why a soak play is held (409 `soak_held`): WARP is frozen for it, or the stream on screen needs the line. */
export type SoakHeldReason = 'warp_frozen' | 'screen_pressure';

/** The one way a `soak_held` is made, so its `reason` is always one of SoakHeldReason. */
export function soakHeld(reason: SoakHeldReason, message: string, attempts: ResolveAttempt[] = []): DirectStreamError {
  return new DirectStreamError('soak_held', message, { reason, attempts });
}
```

**File:** `src/directStream/sessions.ts`, class `SessionStore`, right after `useCache(...)`

**Code:**
```ts
  /** Ends a live session now (a soak session that gave the line to the stream on screen): its end listeners run as for an expired one. Not held here: nothing. */
  end(session: StreamSession): void {
    if (this.sessions.get(session.id) !== session) return;
    this.drop(session);
  }
```
**Impact:**
- `directStreamErrorResponse`'s switch must gain the case (step 7), or typecheck fails. Build steps 3 and 7 together.
- `drop` runs the service's listeners: `letGoTorrent` and `playLog.ended(session, 'expired')`. The latter does nothing once `'yielded'` closed the row, because `PlayLog.close` forgets the tally.

### Step 4: The play log never hears a held ask; the service options
**File:** `src/directStream/service.ts`

4a. Imports (top of file):
- Change the `./torrentWarp.js` import to `import { TORRENT_WARP_AUTO, torrentThroughWarp, WARP_ATTEMPT, WarpFrozen, WarpHolds, type TorrentWarp } from './torrentWarp.js';`.
- Add `import type { ScreenGuard } from './screenWatch.js';`.
- Add `soakHeld` to the existing named import from `./types.js`.

4b. `PlayTrack` (`:274`), replace with:
```ts
/** What a play in flight tells of itself (the `starting` entry, a pending answer). */
interface PlayTrack {
  stage: string;
  attempts: ResolveAttempt[];
  /** Phase 3's line, kept: a soak play (`screen: 'soak'`); everything below `begin` reads `track?.soak === true`. */
  soak?: boolean;
  /**
   * A soak play the stream on screen took the line from while it was being started (yieldToScreen): it ends with this
   * error before its page opens, or right after, and writes no play-log row. Unset or null: it goes on.
   */
  held?: DirectStreamError | null;
}
```

4c. In `DirectStreamServiceOptions`, after `playLog?: PlayLogSink | null;` (and after phase 3's `soakScreen` / phase 4's `screenBusy`):
```ts
  /**
   * The screen guard (screenWatch.ts): a soak play is held while the stream on screen stalls or runs short of buffer,
   * WARP is never switched for a soak ask while a stream is on screen or a play is being started, and the soak sessions
   * playing give way when the stream on screen starts to stall. Null or unset: a soak play is as any torrent play.
   */
  screenWatch?: ScreenGuard | null;
```

4d. Add a module constant next to `PLAY_OUTCOMES_MAX`:
```ts
/** What a soak play held for the stream on screen answers. */
export const SCREEN_PRESSURE_HELD = 'The stream on screen stalled within the last 30 s or is short of buffer: the soak play is held; ask again later.';
```

4e. Class fields, after `private readonly warpHolds: WarpHolds | null;`:
```ts
  /** The soak plays being started (their PlayInFlight), so the yield can hold each from outside the play (yieldToScreen). */
  private readonly soakAsks = new Set<PlayTrack>();
  /** The soak sessions that gave the line to the stream on screen: never carried on (continueSession). */
  private readonly yielded = new Set<string>();
```

4f. In the constructor, replace `this.warpHolds = opts.warp == null ? null : new WarpHolds(opts.warp.switch);` with:
```ts
    this.warpHolds =
      opts.warp == null ? null : new WarpHolds(opts.warp.switch, { ...(opts.warp.putBackEvery === undefined ? {} : { every: opts.warp.putBackEvery }), log: (line) => this.log(line) });
```
Then add as the constructor's last statement:
```ts
    // The stream on screen starts to stall or runs short of buffer: the soak gives way.
    opts.screenWatch?.onPressure(() => this.yieldToScreen());
```

4g. In `DirectStreamWiring` (`:2575`), after `playLog?: PlayLogSink | null;`:
```ts
  /** The screen guard (screenWatch.ts); null or unset: none. */
  screenWatch?: ScreenGuard | null;
```
In `buildDirectStreamService`, after phase 4's `screenBusy: wiring.screenBusy,`:
```ts
    screenWatch: wiring.screenWatch ?? null,
```

### Step 5: The soak gate, `begin`, the held checks, WARP, the yield
**File:** `src/directStream/service.ts`

5a. `play` and `playWithin` (phase 3's versions): in each, add right after `this.checkSoak(options);`:
```ts
    this.holdForScreen(ref, options);
```
Then add this method right after phase 3's `checkSoak`:
```ts
  /** A soak play while the stream on screen stalled within the last 30 s or is short of buffer: held, nothing starts. */
  private holdForScreen(ref: StreamRef, options: PlayOptions): void {
    if (options.screen !== 'soak' || this.opts.screenWatch?.pressure() !== true) return;
    this.log(`[notesd] direct stream: soak play of ${refLabel(ref)} held: the stream on screen stalled or is short of buffer`);
    throw soakHeld('screen_pressure', SCREEN_PRESSURE_HELD);
  }
```

5b. Replace `begin` (phase 3's version, step 5f of `phase-3.md`) with the code below. Lines marked `// phase 5` are this phase's; every other line is phase 3's. If phase 3 landed with a different line where this one shows a phase-3 line, keep phase 3's.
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
    // A soak ask's row says whether the screen was busy at any time since it was asked (shared_line). // phase 5
    const logged = (): PlayAsk => (soak ? this.soakAsk(ask) : ask); // phase 5
    if (soak) this.soakAsks.add(entry); // phase 5
    this.nameIt(entry);
    entry.promise = this.playNow(ref, options, entry)
      .then((result) => this.unlessHeld(entry, result)) // phase 5
      .then(
        (result) => {
          this.opts.screenWatch?.busy(); // phase 5: a sample while an owner's play is still listed as starting
          this.soakAsks.delete(entry); // phase 5
          if (isSitePlay(result)) {
            // A streaming site's own player plays it: no page of this daemon will report, so the play is no longer starting.
            entry.opened = { sessionId: '', at: this.now().getTime() };
            entry.stage = `playing on ${result.site}`;
            if (this.inFlight.get(key) === entry) this.inFlight.delete(key);
            this.opts.playLog?.site(logged(), result.site);
          } else {
            entry.opened = { sessionId: result.session.session_id, at: this.now().getTime() };
            entry.stage = 'opened: waiting for the player page';
            const session = this.sessions.peek(result.session.session_id);
            if (session !== null) this.opts.playLog?.answered(logged(), session);
          }
          if (entry.waited) this.keepOutcome(key, result, null);
          return result;
        },
        (err: unknown) => {
          this.opts.screenWatch?.busy(); // phase 5: a sample before the play stops counting as starting
          this.soakAsks.delete(entry); // phase 5
          entry.failed = true;
          if (this.inFlight.get(key) === entry) this.inFlight.delete(key);
          this.logFailedPlay(entry, err);
          // A held soak ask says nothing of its title: no row (phase 5).
          if (!(err instanceof DirectStreamError && err.code === 'soak_held')) this.opts.playLog?.failed(logged(), err);
          if (entry.waited) this.keepOutcome(key, null, err);
          throw err;
        },
      );
    // A caller answered `pending` no longer waits: the failure was logged above.
    entry.promise.catch(() => undefined);
    this.inFlight.set(key, entry);
    this.opts.screenWatch?.busy(); // phase 5: a sample of the screen as the ask begins (an owner's ask is starting now)
    return entry;
  }
```

5c. Add these private methods right after `begin`:
```ts
  /** A soak ask as its row is written: `sharedLine` when a stream was on screen or a play was being started since it was asked. */
  private soakAsk(ask: PlayAsk): PlayAsk {
    const screen = this.opts.screenWatch ?? null;
    return screen === null ? ask : { ...ask, sharedLine: screen.busySince(ask.at) };
  }

  /** A soak play held while it was being started, whose page opened anyway: the session ends and the hold is thrown. */
  private unlessHeld(track: PlayTrack, result: PlayAnswer): PlayAnswer {
    const held = track.held ?? null;
    if (held === null) return result;
    if (!isSitePlay(result)) this.dropHeld(result.session.session_id);
    throw held;
  }

  /** Ends a held soak play's session (its torrent let go by the store's end listener) and refuses to carry it on. */
  private dropHeld(sessionId: string): void {
    this.rememberYielded(sessionId);
    const session = this.sessions.peek(sessionId);
    if (session !== null) this.sessions.end(session);
  }

  private rememberYielded(sessionId: string): void {
    this.yielded.add(sessionId);
    if (this.yielded.size > MAX_SESSIONS) this.yielded.delete(this.yielded.values().next().value as string);
  }

  /**
   * The stream on screen started to stall or ran short of buffer (ScreenWatch.onPressure). Every soak play being
   * started is held (it ends with `soak_held` / `screen_pressure` before its page opens). Every soak session holding a
   * torrent gives way: the torrent is let go, the session ends, and its row is ended `yielded`.
   */
  private yieldToScreen(): void {
    let held = 0;
    for (const track of this.soakAsks) {
      if (track.held != null) continue;
      track.held = soakHeld('screen_pressure', SCREEN_PRESSURE_HELD, [...track.attempts]);
      held += 1;
    }
    let gave = 0;
    for (const session of this.sessions.live()) {
      if (session.screen !== 'soak' || session.torrent === null || !session.torrent.held) continue;
      this.yieldSession(session);
      gave += 1;
    }
    if (held + gave > 0) this.log(`[notesd] direct stream: the stream on screen stalled or ran short of buffer: ${gave} soak play(s) gave way, ${held} held`);
  }

  private yieldSession(session: StreamSession): void {
    this.rememberYielded(session.id);
    // Its play is no longer being started, nor is a kept outcome of it an answer.
    for (const [key, e] of this.inFlight) if (e.opened?.sessionId === session.id) this.inFlight.delete(key);
    for (const [key, kept] of this.outcomes) if (kept.result !== null && !isSitePlay(kept.result) && kept.result.session.session_id === session.id) this.outcomes.delete(key);
    // `yielded` first: the store's end listener then finds the row closed and writes no `expired`.
    this.opts.playLog?.ended(session, 'yielded');
    this.sessions.end(session);
    this.log(`[notesd] direct stream: the soak play of ${refLabel(session.ref)} gave the line to the stream on screen: its torrent ${session.torrent?.name ?? ''} is let go and the session ended`);
  }
```

5d. `playDirect` (phase 3's version): between `track.attempts = session.attempts;` and the final `return this.openPage(session);`, insert:
```ts
    // The stream on screen took the line while this soak play was being started: its page never opens.
    if (track.held != null) {
      this.dropHeld(session.id);
      throw track.held;
    }
```

5e. `torrentSession`: change the line `const out = await this.throughWarp(ref, await ask(), ask);` to (`soak` is phase 4's local, `track?.soak === true`):
```ts
    const out = await this.throughWarp(ref, await ask(), ask, soak);
```
Then change the first statements of `if (!out.ok) {`:
```ts
    if (!out.ok) {
      // A soak play held while it was being started: its failure says nothing of the title (no channel failure, no row).
      if (track?.held != null) throw track.held;
      await this.failed(ref, 'torrent');
```
Keep the rest of the block as it is.

5f. `magnetSession`: change `const out = await this.throughWarp(ref, await ask(), ask);` to (`soak` is phase 4's local):
```ts
    const out = await this.throughWarp(ref, await ask(), ask, soak);
    if (!out.ok && track?.held != null) throw track.held;
```

5g. Replace `throughWarp` (`:1257-1271`):
```ts
  /**
   * A torrent ask that found no peer at all, on the office network with WARP off (torrentWarp.ts): a hint in the
   * answer, or with the automatic flip WARP on and one more ask, the failed swarms tried again. Anything else as is.
   * `soak`: a soak play's ask. While a stream is on screen or a play is being started, WARP is never switched for it:
   * it is held (`soak_held`, `warp_frozen`), which writes no row and no channel failure. Otherwise as any torrent play.
   */
  private async throughWarp(ref: StreamRef, out: TorrentResolve, again: () => Promise<TorrentResolve>, soak: boolean): Promise<TorrentResolve> {
    const warp = this.opts.warp ?? null;
    if (out.ok || warp === null || this.warpHolds === null) return out;
    const screen = this.opts.screenWatch ?? null;
    let next: TorrentResolve;
    try {
      next = await torrentThroughWarp(
        warp,
        this.warpHolds,
        out,
        () => {
          this.torrentSource()?.forgetNoPeers(ref);
          return again();
        },
        { soak: soak && screen !== null ? { busy: () => screen.busy() } : null },
      );
    } catch (err) {
      if (!(err instanceof WarpFrozen)) throw err;
      const frozen: ResolveAttempt = { provider: WARP_ATTEMPT, outcome: 'skipped', took_s: null, detail: err.message };
      this.log(`[notesd] direct stream: ${refLabel(ref)}: WARP: frozen for a soak play: ${err.message}`);
      throw soakHeld('warp_frozen', `The soak play is held: ${err.message}.`, [...out.attempts, frozen]);
    }
    const added = next.attempts.find((a) => a.provider === WARP_ATTEMPT);
    if (added !== undefined) this.log(`[notesd] direct stream: ${refLabel(ref)}: WARP: ${added.outcome}: ${added.detail}`);
    return next;
  }
```

5h. `continueSession`: right after `const was = from.was ?? null;`, insert:
```ts
    // A soak session that gave the line to the stream on screen is over: never carried on, and no new session is made.
    if (was !== null && this.yielded.has(was)) throw new DirectStreamError('unknown_session', 'That soak session gave the line to the stream on screen and ended; it is not carried on.');
```
**Impact:**
- A play without `screen: 'soak'` gets no gate, is never in `soakAsks`, passes `soak: false` to `throughWarp` (so today's `release`), and builds the same `ask`.
- The only addition to an owner's play is the `screenWatch.busy()` samples. Those read `starting()`, as `GET /api/movies/player` does.

### Step 6: Wiring
**File:** `src/directStream/start.ts`

6a. Import: `import { ScreenWatch } from './screenWatch.js';`.

6b. `DirectStreamWiring` (`:33`), after `streamLive: StreamLive | null;`:
```ts
  /** The screen guard (screenWatch.ts): what a soak play gives way to; null without the library. Fed by the position route. */
  screenWatch: ScreenWatch | null;
```

6c. Right after `let streamCache: StreamCache | null = null;`, so that `directStream` is declared before the closure that reads it:
```ts
  // The screen guard: a stream on screen (soak pages never feed streamLive) or an owner's play being started (starting()
  // leaves soak plays out). The position route feeds it every report of a page that is not a soak page.
  const screenWatch =
    streamLive === null
      ? null
      : new ScreenWatch({
          onScreen: () => streamLive.current()?.session_id ?? null,
          starting: () => (directStream?.starting(streamLive.current()?.session_id ?? null).length ?? 0) > 0,
        });
```

6d. In the `buildDirectStreamService` wiring literal, replace phase 4's `screenBusy: () => streamLive?.current() != null || (directStream?.starting(null).length ?? 0) > 0,` (with its comment) by:
```ts
    // A soak play's subtitle borrow keeps out of the streaming Chrome while the screen is busy (phase 4), and the soak
    // gives way to the stream on screen (phase 5): both read the one screen guard.
    screenBusy: () => screenWatch?.busy() ?? false,
    screenWatch,
```

6e. In the returned object, after `streamLive,`: add `screenWatch,`.

**File:** `src/deps.ts:142`. After `streamLive?: StreamLive | null;`, with `import type { ScreenWatch } from './directStream/screenWatch.js';`:
```ts
  /** The screen guard (src/directStream/screenWatch.ts): fed by the position route; null or absent without the library. */
  screenWatch?: ScreenWatch | null;
```

**File:** `src/daemon.ts:144`. After `streamLive: stream.streamLive,` add `screenWatch: stream.screenWatch,`.

### Step 7: The routes
**File:** `src/http/directStreamApi.ts`

7a. Imports:
- Add `import type { ScreenWatch } from '../directStream/screenWatch.js';`.
- Add `type PageStats` is already imported; `readPageStats` is local.

7b. In `directStreamErrorResponse`'s switch, after phase 3's `soak_off` case:
```ts
    case 'soak_held':
      return c.json({ error: 'soak_held', reason: err.reason, message: err.message, attempts: err.attempts }, 409);
```

7c. `directStreamRoutes`:
- Its deps type becomes `Pick<AppDeps, 'directStream'> & Partial<Pick<AppDeps, 'movies' | 'streamLive' | 'titleSubtitles' | 'titleCues' | 'torrents' | 'streamPreviews' | 'playLog' | 'screenWatch'>>`.
- The position mount (`:261`) becomes:
```ts
  r.route('/', streamPositionRoutes({ movies: deps.movies ?? null, directStream: deps.directStream, live: deps.streamLive ?? null, torrents: deps.torrents ?? null, previews: deps.streamPreviews ?? null, playLog: deps.playLog ?? null, screen: deps.screenWatch ?? null }));
```

7d. `positionBody` (`:290`), replace:
```ts
const positionBody = z.object({
  position_s: z.number().finite().min(0).max(MAX_STREAM_SECONDS),
  duration_s: z.number().finite().positive().max(MAX_STREAM_SECONDS).nullable().optional(),
  ended: z.boolean().optional(),
  paused: z.boolean().optional(),
  beat: z.boolean().optional(),
  closed: z.boolean().optional(),
  stats: z.unknown().optional(),
  /** Seconds buffered ahead of the position (the page's bufferAheadOf); null when the browser cannot say. */
  buffer_s: z.number().finite().min(0).max(MAX_STREAM_SECONDS).nullable().optional(),
});
```
Also add to its doc comment: "`buffer_s` the seconds buffered ahead (the screen guard reads it)."

7e. `StreamPositionDeps`, after `playLog?: PlayLogFeed | null;`:
```ts
  /**
   * The screen guard (src/directStream/screenWatch.ts): every report of a page that is not a soak page is noted (its
   * counters and buffer); a soak page's report marks its play `shared_line` while the screen was busy since its last one.
   */
  screen?: Pick<ScreenWatch, 'note' | 'busy' | 'busySince'> | null;
```

7f. `streamPositionRoutes`:
- Right after phase 3's `const soakChannelled = new WeakSet<object>();`, add:
```ts
  const now = options.now ?? (() => new Date());
  // When each soak session's report last asked the screen guard: shared_line covers the time between two reports.
  const soakChecked = new Map<string, Date>();
  const SOAK_CHECKED_MAX = 64;
  /** A soak session's report: its row is marked `shared_line` when the screen was busy since its last report. */
  const soakShared = (sessionId: string, over: boolean): void => {
    const screen = deps.screen ?? null;
    const playLog = deps.playLog ?? null;
    if (screen === null || playLog === null) return;
    const since = soakChecked.get(sessionId);
    const shared = since === undefined ? screen.busy() : screen.busySince(since);
    soakChecked.delete(sessionId);
    if (!over) soakChecked.set(sessionId, now());
    while (soakChecked.size > SOAK_CHECKED_MAX) soakChecked.delete(soakChecked.keys().next().value as string);
    if (shared) playLog.shared(sessionId);
  };
```
- Inside the handler, right after phase 3's `const soak = session.screen === 'soak';`:
```ts
    // The page's counters, read once for the play log and the screen guard.
    const pageStats = readPageStats(report.stats);
```
- In the play-log block, change `playLog.report(session.id, { stats: readPageStats(report.stats), ...` to `playLog.report(session.id, { stats: pageStats, ...`. The rest of the line is unchanged.
- First statement inside phase 3's `if (soak) {`:
```ts
      soakShared(session.id, over);
```
- Immediately after that `if (soak) { ... }` block closes, before `if (!over) deps.previews?.reported(session.id);`:
```ts
    // The screen guard hears the page on screen: a stall since its last report of the same load, or a thin buffer while
    // playing, holds new soak plays and makes the soak sessions playing give way (DirectStreamService.yieldToScreen).
    deps.screen?.note({
      sessionId: session.id,
      stats: pageStats === null ? null : { load: pageStats.load, stalls: pageStats.stalls, stalledMs: pageStats.stalledMs },
      bufferS: report.buffer_s ?? null,
      paused: report.paused === true,
      beat: report.beat === true,
      over,
    });
```
**Impact:** a report with no `buffer_s` (an old page) is noted with `bufferS: null`, so it is never "thin".

### Step 8: The player page sends `buffer_s`
**File:** `web/src/stream/session.ts:123`. In `PositionReport`, after `stats: PlayStatsReport;`:
```ts
  /** Seconds buffered ahead of the position (evidenceLog.ts bufferAheadOf); null when the browser cannot say. The daemon reads a thin buffer of the stream on screen as the line running short. */
  buffer_s: number | null;
```
**File:** `web/src/stream/positionReports.ts`
- Add `import { bufferAheadOf } from './evidenceLog';`.
- Replace `positionReport`:
```ts
/** The body of a position report, or null when the film has no position to report yet. */
export function positionReport(
  video: Pick<HTMLVideoElement, 'currentTime' | 'duration' | 'paused'>,
  extra: ReportExtra,
  stats: PositionReport['stats'],
  bufferS: number | null,
): PositionReport | null {
  const ended = extra.ended === true;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
  const position = ended && duration !== null ? duration : video.currentTime;
  if (!(position > 0)) return null;
  return {
    position_s: round1(position),
    duration_s: duration === null ? null : round1(duration),
    ended,
    paused: !ended && video.paused,
    ...(extra.beat === true ? { beat: true } : {}),
    ...(extra.closed === true ? { closed: true } : {}),
    stats,
    buffer_s: bufferS,
  };
}
```
- In `send()`, change the report line to:
```ts
    const report = positionReport(host.video, extra, host.stats().report(), bufferAheadOf(host.video));
```
**File:** `web/src/stream/controller.test.tsx:39-45`. Replace `withoutStats` (its posts are about when reports go, not their counters):
```ts
  // A position body without its `stats` and `buffer_s` (the counters and the buffer have their own tests); other bodies as sent.
  const withoutStats = (url: string, body: unknown): unknown => {
    if (!url.endsWith('/position') || body === null || typeof body !== 'object') return body;
    const rest = { ...(body as Record<string, unknown>) };
    delete rest.stats;
    delete rest.buffer_s;
    return rest;
  };
```
**File:** `web/src/stream/positionReports.test.tsx`
- Replace the body of the first `positionReport` test:
```ts
  it('reports the position to a tenth, the end as the duration, and nothing before the film has a position', () => {
    expect(positionReport({ currentTime: 61.26, duration: 5400, paused: true }, {}, stats, 12.5)).toEqual({ position_s: 61.3, duration_s: 5400, ended: false, paused: true, stats, buffer_s: 12.5 });
    expect(positionReport({ currentTime: 5399, duration: 5400, paused: true }, { ended: true }, stats, null)).toMatchObject({ position_s: 5400, ended: true, paused: false, buffer_s: null });
    expect(positionReport({ currentTime: 10, duration: Number.NaN, paused: false }, { beat: true, closed: true }, stats, 0)).toMatchObject({ duration_s: null, beat: true, closed: true });
    expect(positionReport({ currentTime: 0, duration: 5400, paused: false }, {}, stats, 3)).toBeNull();
  });
```
- Add inside `describe('PositionReports', ...)`:
```ts
  it('R5.1: sends the seconds buffered ahead with every report, null when the browser cannot say', () => {
    const t = setup();
    Object.defineProperty(t.v.video, 'buffered', { configurable: true, value: { length: 1, start: () => 0, end: () => 42.34 } });
    t.reports.send();
    Object.defineProperty(t.v.video, 'buffered', {
      configurable: true,
      get: () => {
        throw new Error('no ranges');
      },
    });
    t.reports.send();
    expect(t.bodies().map((b) => b.buffer_s)).toEqual([12.3, null]);
  });
```

### Step 9: Route docs
**File:** `scripts/docs/httpRoutes.ts`
- `'POST /api/stream/play'` (`:250`, as phase 3 left it): append before ` Same-origin only.'`:
  ` A soak play (`screen: "soak"`) is held, starting nothing, with 409 `soak_held` `{error, reason, message, attempts}`: `reason` `screen_pressure` while the stream on screen reported a stall in the last 30 s or under 10 s buffered while playing; `warp_frozen` when its torrents found no peer at all on the office network (SSID `Employee`) with Cloudflare WARP off while a stream is on screen or a play is being started (WARP carries the whole machine, so it is not switched then; with nothing on screen it is, as for any torrent play, and a WARP a soak play let go of while a stream is on screen goes back off once nothing is). A held play writes no `stream_play_log` row and no channel failure. A soak row is `shared_line` when a stream was on screen or a play was being started at any time since it was asked.`
- `'POST /api/stream/continue'` (`:252`): replace `400 `invalid_body`. Same-origin only.` with:
  `403 `unknown_session` for a soak session that gave the line to the stream on screen (it is not carried on). 400 `invalid_body`. Same-origin only.`
- `'POST /api/stream/sessions/:id/position'` (`:273`):
  - Add `buffer_s?` to the body list: `` `{position_s, duration_s?, ended?, paused?, beat?, closed?, buffer_s?}` ``. Keep phase 3's text otherwise.
  - Append before ` 400 `invalid_body``: ` `buffer_s` is the seconds buffered ahead of the position (null when the browser cannot say). When the stream on screen's `stats.stalls` or `stats.stalled_ms` rose since its last report of the same page load, or it says under 10 s buffered while playing, every soak session holding a torrent lets go of it and ends (`stream_play_log.ended` `yielded`), and new soak plays are held (see `POST /api/stream/play`). A soak session's report marks its row `shared_line` when a stream was on screen or a play was being started since its last report.`

Then run `npm run docs:gen`. Never hand-edit `docs/guide/reference/http-api.md`. Phases 2 and 3 already changed `scripts/docs/httpRoutes.ts` (the health route; the play, continue and position routes) and regenerated the reference: this phase edits their texts as they left them (phase 3's continue text ends with its soak-page sentence before `400 \`invalid_body\`. Same-origin only.`, the anchor below) and regenerates on top of them.

### Step 10: Tests
**File:** `tests/unit/directStream/screenWatch.test.ts` (new)
```ts
import { describe, expect, it } from 'vitest';
import { SCREEN_STALL_WINDOW_MS, ScreenWatch, type ScreenReport } from '../../../src/directStream/screenWatch.js';

function setup() {
  const s = { onScreen: null as string | null, starting: false, wall: Date.parse('2026-12-15T08:00:00.000Z'), mono: 5_000 };
  const watch = new ScreenWatch({ onScreen: () => s.onScreen, starting: () => s.starting, now: () => new Date(s.wall), clock: () => s.mono });
  const fired: number[] = [];
  watch.onPressure(() => void fired.push(s.mono));
  const report = (r: Partial<ScreenReport> & { stalls?: number; load?: string }): void =>
    watch.note({
      sessionId: r.sessionId ?? 'OWNER',
      stats: { load: r.load ?? 'loadAAAA1', stalls: r.stalls ?? 0, stalledMs: (r.stalls ?? 0) * 1000 },
      bufferS: r.bufferS === undefined ? 60 : r.bufferS,
      paused: r.paused ?? false,
      beat: r.beat ?? false,
      over: r.over ?? false,
    });
  return { s, watch, fired, report };
}

describe('the screen guard', () => {
  it('R4.1: is busy while a stream is on screen or an owner play is being started', () => {
    const t = setup();
    expect(t.watch.busy()).toBe(false);
    t.s.onScreen = 'OWNER';
    expect(t.watch.busy()).toBe(true);
    t.s.onScreen = null;
    t.s.starting = true;
    expect(t.watch.busy()).toBe(true);
  });

  it('R5.3: busySince remembers a busy screen seen after the ask began, not before', () => {
    const t = setup();
    const before = new Date(t.s.wall);
    t.s.onScreen = 'OWNER';
    t.report({});
    t.s.onScreen = null;
    t.s.wall += 10_000;
    const after = new Date(t.s.wall);
    expect(t.watch.busySince(before)).toBe(true);
    expect(t.watch.busySince(after)).toBe(false);
    t.s.starting = true;
    expect(t.watch.busySince(after)).toBe(true);
  });

  it('R5.1: a stall between two reports of the same page load is pressure for 30 s, once', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ stalls: 0 });
    expect(t.watch.pressure()).toBe(false);
    t.report({ stalls: 1 });
    expect(t.watch.pressure()).toBe(true);
    t.report({ stalls: 1 });
    expect(t.fired).toEqual([5_000]);
    t.s.mono += SCREEN_STALL_WINDOW_MS - 1;
    expect(t.watch.pressure()).toBe(true);
    t.s.mono += 2;
    expect(t.watch.pressure()).toBe(false);
    t.report({ stalls: 2 });
    expect(t.fired).toHaveLength(2);
  });

  it('R5.1: a new page load starts its counters again and is no stall', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ stalls: 3 });
    t.report({ stalls: 1, load: 'loadBBBB2' });
    expect(t.watch.pressure()).toBe(false);
  });

  it('R5.1: under 10 s buffered while playing is pressure; paused, a beat or no figure is not', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ bufferS: 4 });
    expect(t.watch.pressure()).toBe(true);
    t.report({ bufferS: 4, paused: true });
    expect(t.watch.pressure()).toBe(false);
    t.report({ bufferS: 4, beat: true, paused: true });
    expect(t.watch.pressure()).toBe(false);
    t.report({ bufferS: null });
    expect(t.watch.pressure()).toBe(false);
    t.report({ bufferS: 30 });
    expect(t.watch.pressure()).toBe(false);
  });

  it('R5.1: a page no longer on screen, or one that closed, presses nothing', () => {
    const t = setup();
    t.s.onScreen = 'OWNER';
    t.report({ bufferS: 2 });
    t.s.onScreen = 'OTHER';
    expect(t.watch.pressure()).toBe(false);
    t.s.onScreen = 'OWNER';
    t.report({ over: true });
    expect(t.watch.pressure()).toBe(false);
  });
});
```

**File:** `tests/unit/streaming.warp.test.ts`. Add at the end of the file, before `describe('the WARP switch over warp.mjs'`:
```ts
describe('WARP for a soak ask', () => {
  const every = () => {
    const ticks: Array<() => void> = [];
    return { ticks, every: (fn: () => void) => (ticks.push(fn), () => void ticks.splice(ticks.indexOf(fn), 1)) };
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('R4.1: while the screen is busy, a WARP that is off is never switched: WarpFrozen, nothing asked again', async () => {
    const sw = fakeWarp(office);
    const again = vi.fn();
    await expect(torrentThroughWarp({ switch: sw, auto: true }, new WarpHolds(sw), failed([noPeers('A')]), again, { soak: { busy: () => true } })).rejects.toBeInstanceOf(WarpFrozen);
    expect(sw.calls).toEqual(['status']);
    expect(again).not.toHaveBeenCalled();
  });

  it('R4.3: with nothing on screen a soak ask switches WARP and asks again, as an owner ask does', async () => {
    const sw = fakeWarp(office);
    const out = await torrentThroughWarp({ switch: sw, auto: true }, new WarpHolds(sw), failed([noPeers('A')]), async () => played, { soak: { busy: () => false } });
    expect(out.ok).toBe(true);
    expect(sw.calls).toEqual(['status', 'on']);
  });

  it('R4.2: a soak ask last to let go while the screen became busy leaves WARP on, and it goes off once the screen is idle', async () => {
    const sw = fakeWarp(office);
    const e = every();
    const holds = new WarpHolds(sw, { every: e.every });
    let busy = false;
    const out = await torrentThroughWarp({ switch: sw, auto: true }, holds, failed([noPeers('A')]), async () => {
      busy = true;
      return failed([noPeers('A')]);
    }, { soak: { busy: () => busy } });
    expect(out.attempts.find((a) => a.provider === WARP_ATTEMPT)?.detail).toContain('goes back off once nothing is');
    expect(sw.calls.filter((c) => c !== 'status')).toEqual(['on']);
    expect(holds.owing).toBe(true);
    expect(holds.ours).toBe(true);
    e.ticks.forEach((t) => t());
    await flush();
    expect(sw.calls.filter((c) => c !== 'status')).toEqual(['on']);
    busy = false;
    e.ticks.forEach((t) => t());
    await flush();
    expect(sw.calls.filter((c) => c !== 'status')).toEqual(['on', 'off']);
    expect(holds.owing).toBe(false);
    expect(e.ticks).toEqual([]);
  });

  it('R4.2: a hold while the put-back is owed takes it over: nothing switches until that one lets go', async () => {
    const sw = fakeWarp(office);
    const e = every();
    const holds = new WarpHolds(sw, { every: e.every });
    await holds.hold();
    expect(await holds.releaseSoak(false, () => true)).toBe('deferred');
    expect((await holds.hold())?.warp).toBe('connected');
    expect(holds.owing).toBe(false);
    expect(await holds.release(false)).toMatchObject({ warp: 'disconnected' });
    expect(sw.calls.filter((c) => c !== 'status')).toEqual(['on', 'off']);
  });

  it('R4.2: never touches a WARP the owner turned on, busy or not', async () => {
    const sw = fakeWarp({ ...office, warp: 'connected' });
    const again = vi.fn();
    const first = failed([noPeers('A')]);
    expect(await torrentThroughWarp({ switch: sw, auto: true }, new WarpHolds(sw), first, again, { soak: { busy: () => true } })).toBe(first);
    expect(sw.calls).toEqual(['status']);
  });
});
```
Change the file's import to `import { noPeersAtAll, torrentThroughWarp, WARP_ATTEMPT, WarpFrozen, WarpHolds, type TorrentWarp } from '../../src/directStream/torrentWarp.js';`.

**File:** `tests/unit/directStream/screenGuard.test.ts` (new)
```ts
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { PlayLog } from '../../../src/directStream/playLog/log.js';
import type { DirectStreamRepo } from '../../../src/directStream/repo.js';
import { ScreenWatch } from '../../../src/directStream/screenWatch.js';
import { DirectStreamService } from '../../../src/directStream/service.js';
import { SessionStore } from '../../../src/directStream/sessions.js';
import { parseRelease, type TorrentCandidate } from '../../../src/directStream/torrent/find/index.js';
import type { MediaProbe } from '../../../src/directStream/torrent/probe.js';
import { TorrentSource, type FindAnswer, type TorrentSwarm } from '../../../src/directStream/torrent/source.js';
import { TorrentError } from '../../../src/directStream/torrent/types.js';
import { WARP_ATTEMPT } from '../../../src/directStream/torrentWarp.js';
import { directStreamRoutes } from '../../../src/http/directStreamApi.js';
import type { WarpState, WarpSwitch } from '../../../src/streaming/warp.js';
import { MemoryPlayLog } from '../../helpers/memoryPlayLog.js';

const HEADERS = { origin: 'http://localhost', 'content-type': 'application/json' };
const SOAK = { kind: 'movie', tmdb_id: 467905, provider: 'torrent', screen: 'soak' };
const OWNER_TORRENT = { kind: 'movie', tmdb_id: 467905, provider: 'torrent' };
const OWNER = 'O'.repeat(32);
const h = (n: number): string => n.toString(16).padStart(40, '0');
const MP4_EN: MediaProbe = { container: 'mov,mp4,m4a,3gp,3g2,mj2', video: { codec: 'h264', height: 1080 }, audio: [{ codec: 'aac', lang: 'eng' }], subtitles: [], durationS: 62, direct: true };
const candidate = (infoHash: string, name: string): TorrentCandidate => ({
  infoHash, name, fileName: null, fileIdx: null, seeds: 30, sizeBytes: 700_000_000, index: 'torrentio', listedBy: ['torrentio'], site: null, trackers: [], scoped: false, release: parseRelease(name),
});

function officeWarp(): WarpSwitch & { on: () => boolean; calls: string[] } {
  let warp: WarpState['warp'] = 'disconnected';
  const calls: string[] = [];
  return {
    calls,
    on: () => warp === 'connected',
    status: async () => ({ ok: true, warp, ssid: 'Employee' }),
    set: async (on) => {
      calls.push(on ? 'on' : 'off');
      warp = on ? 'connected' : 'disconnected';
      return { ok: true, warp, ssid: 'Employee', changed: true };
    },
  };
}

interface ScreenState {
  onScreen: string | null;
  starting: boolean;
}
type OwnerReport = { stalls?: number; bufferS?: number | null; paused?: boolean };

interface Setup {
  /** True while no peer answers: every open fails as the engine's no_metadata does. */
  peerless?: () => boolean;
  warp?: WarpSwitch | null;
  /** Runs inside every swarm open, before it answers. */
  open?: (h: { screen: ScreenState; report: (r: OwnerReport) => void }) => Promise<void>;
}

function setup(o: Setup = {}) {
  const wall = { ms: Date.parse('2026-12-15T08:00:00.000Z') };
  const mono = { ms: 1_000_000 };
  const clock = (): Date => new Date(wall.ms);
  const screen: ScreenState = { onScreen: null, starting: false };
  const screenWatch = new ScreenWatch({ onScreen: () => screen.onScreen, starting: () => screen.starting, now: clock, clock: () => mono.ms });
  // The stream on screen reporting (what the position route notes): its counters and its buffer.
  const report = (r: OwnerReport): void =>
    screenWatch.note({ sessionId: OWNER, stats: { load: 'loadAAAA1', stalls: r.stalls ?? 0, stalledMs: (r.stalls ?? 0) * 1000 }, bufferS: r.bufferS === undefined ? 60 : r.bufferS, paused: r.paused ?? false, beat: false, over: false });
  const swarmCalls: string[] = [];
  const swarm: TorrentSwarm = {
    open: async (pick) => {
      swarmCalls.push(`open ${pick.infoHash}`);
      await o.open?.({ screen, report });
      if (o.peerless?.() === true) throw new TorrentError('no_metadata', 'No peer sent the file list within 20 s.');
      return { infoHash: pick.infoHash, files: [{ index: 0, path: 'Film.2026.1080p.mp4', name: 'Film.2026.1080p.mp4', length: 1_000_000 }] };
    },
    use: (infoHash) => void swarmCalls.push(`use ${infoHash}`),
    release: (infoHash) => void swarmCalls.push(`release ${infoHash}`),
    find: async () => null,
    filePath: () => null,
    localUrl: (infoHash, index) => `/api/stream/torrent/${infoHash}/f/${index}`,
    setDuration: () => undefined,
  };
  const answer: FindAnswer = { candidates: [candidate(h(1), 'Film.2026.1080p.WEB-DL.x264.AAC-A')], indexes: [{ index: 'torrentio', outcome: 'ok', detail: '', took_s: 0.1, listed: 1 }], excluded: [], lastResort: [] };
  const torrent = new TorrentSource({ swarm, find: async () => answer, probe: async () => MP4_EN, tiers: [], localBase: () => 'http://127.0.0.1:4321', log: () => undefined });
  const repo = new MemoryPlayLog();
  const playLog = new PlayLog({ repo, host: 'host-a', now: clock, log: () => undefined });
  const channelFailed = vi.fn(async () => undefined);
  const ticks: Array<() => void> = [];
  const runs: string[][] = [];
  const sw = o.warp ?? null;
  const svc = new DirectStreamService({
    repo: { providers: async () => [], healthFor: async () => [], recordAttempts: async () => undefined } as unknown as DirectStreamRepo,
    runner: async (args: string[]) => {
      runs.push(args);
      return args[0] === 'open' ? { ok: true } : { ok: false, error: 'no_source', detail: '', attempts: [] };
    },
    host: 'host-a',
    seedFile: 'unused.json',
    pageBase: () => 'http://localhost:4321',
    hooks: { originalLanguage: async () => 'en', imdbId: async () => 'tt0467905', channelFailed },
    torrent: () => torrent,
    warp:
      sw === null
        ? null
        : {
            switch: sw,
            auto: true,
            putBackEvery: (fn) => {
              ticks.push(fn);
              return () => void ticks.splice(ticks.indexOf(fn), 1);
            },
          },
    sessions: new SessionStore(clock),
    playLog,
    screenWatch,
    soakScreen: true,
    now: clock,
    log: () => undefined,
  });
  const app = new Hono();
  app.route('/', directStreamRoutes({ directStream: svc }));
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return {
    app, svc, repo, screen, report, swarmCalls, runs, channelFailed, ticks,
    advanceMono: (ms: number) => void (mono.ms += ms),
    settled: async () => {
      await flush();
      await playLog.settled();
    },
    putBack: async () => {
      for (const fn of [...ticks]) fn();
      await flush();
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function post(app: Hono, path: string, body: unknown): Promise<{ status: number; json: any }> {
  const res = await app.request(path, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

describe('WARP is frozen for a soak play while the screen is busy', () => {
  it('R4.1: a stream on screen: no switch, 409 soak_held warp_frozen, no row, no channel failure', async () => {
    const sw = officeWarp();
    const t = setup({ peerless: () => !sw.on(), warp: sw });
    t.screen.onScreen = OWNER;
    const { status, json } = await post(t.app, '/api/stream/play', SOAK);
    expect(status).toBe(409);
    expect(json).toMatchObject({ error: 'soak_held', reason: 'warp_frozen' });
    expect(json.attempts.at(-1)).toMatchObject({ provider: WARP_ATTEMPT, outcome: 'skipped' });
    expect(sw.calls).toEqual([]);
    await t.settled();
    expect(t.repo.rows).toEqual([]);
    expect(t.channelFailed).not.toHaveBeenCalled();
  });

  it("R4.1: an owner's play being started freezes it too", async () => {
    const sw = officeWarp();
    const t = setup({ peerless: () => !sw.on(), warp: sw });
    t.screen.starting = true;
    expect((await post(t.app, '/api/stream/play', SOAK)).json).toMatchObject({ error: 'soak_held', reason: 'warp_frozen' });
    expect(sw.calls).toEqual([]);
  });

  it("an owner's torrent play with a stream on screen still switches WARP exactly as before", async () => {
    const sw = officeWarp();
    const t = setup({ peerless: () => !sw.on(), warp: sw });
    t.screen.onScreen = OWNER;
    const { status } = await post(t.app, '/api/stream/play', OWNER_TORRENT);
    expect(status).toBe(200);
    expect(sw.calls).toEqual(['on']);
  });

  it('R4.3: with nothing on screen a soak play switches WARP on and asks again, as any torrent play does', async () => {
    const sw = officeWarp();
    const t = setup({ peerless: () => !sw.on(), warp: sw });
    const { status, json } = await post(t.app, '/api/stream/play', SOAK);
    expect(status).toBe(200);
    expect(sw.calls).toEqual(['on']);
    expect(json.attempts.map((a: { provider: string }) => a.provider)).toContain(WARP_ATTEMPT);
  });

  it('R4.2: a soak play that let go of WARP after a stream came on screen leaves it on, and it goes off once nothing is', async () => {
    const sw = officeWarp();
    const t = setup({
      peerless: () => true,
      warp: sw,
      open: async ({ screen }) => {
        if (sw.on()) screen.onScreen = OWNER;
      },
    });
    const { status, json } = await post(t.app, '/api/stream/play', SOAK);
    expect(status).toBe(502);
    expect(json.attempts.find((a: { provider: string }) => a.provider === WARP_ATTEMPT)?.detail).toContain('goes back off once nothing is');
    expect(sw.calls).toEqual(['on']);
    await t.putBack();
    expect(sw.calls).toEqual(['on']);
    t.screen.onScreen = null;
    await t.putBack();
    expect(sw.calls).toEqual(['on', 'off']);
    expect(t.ticks).toEqual([]);
  });
});

describe('the soak gives the line to the stream on screen', () => {
  it('R5.1: a stall of the stream on screen within the last 30 s holds a soak play before anything starts', async () => {
    const t = setup();
    t.screen.onScreen = OWNER;
    t.report({ stalls: 0 });
    t.report({ stalls: 1 });
    const held = await post(t.app, '/api/stream/play', SOAK);
    expect(held.status).toBe(409);
    expect(held.json).toMatchObject({ error: 'soak_held', reason: 'screen_pressure' });
    expect(t.swarmCalls).toEqual([]);
    expect(t.runs).toEqual([]);
    await t.settled();
    expect(t.repo.rows).toEqual([]);
    t.advanceMono(30_001);
    t.report({ stalls: 1 });
    expect((await post(t.app, '/api/stream/play', SOAK)).status).toBe(200);
  });

  it('R5.1: under 10 s buffered while the film plays holds a soak play; paused it does not', async () => {
    const t = setup();
    t.screen.onScreen = OWNER;
    t.report({ bufferS: 4 });
    expect((await post(t.app, '/api/stream/play', SOAK)).json).toMatchObject({ error: 'soak_held', reason: 'screen_pressure' });
    t.report({ bufferS: 4, paused: true });
    expect((await post(t.app, '/api/stream/play', SOAK)).status).toBe(200);
  });

  it('R5.2: a stall of the stream on screen ends a playing soak session: torrent let go, row ended yielded, never carried on', async () => {
    const t = setup();
    const played = await post(t.app, '/api/stream/play', SOAK);
    expect(played.status).toBe(200);
    const id: string = played.json.session.session_id;
    t.screen.onScreen = OWNER;
    t.report({ stalls: 0 });
    t.report({ stalls: 1 });
    expect(t.swarmCalls).toContain(`release ${h(1)}`);
    await t.settled();
    expect(t.repo.bySession(id)).toMatchObject({ soak: true, ended: 'yielded' });
    expect((await t.app.request(`/api/stream/sessions/${id}`)).status).toBe(403);
    const opens = t.swarmCalls.filter((c) => c.startsWith('open')).length;
    const again = await post(t.app, '/api/stream/continue', { kind: 'movie', tmdb_id: 467905, session_id: id, info_hash: h(1) });
    expect(again.status).toBe(403);
    expect(again.json).toMatchObject({ error: 'unknown_session' });
    expect(t.swarmCalls.filter((c) => c.startsWith('open')).length).toBe(opens);
  });

  it('R5.2: a soak play still being started when the stream on screen stalls is held: no page, no row, no channel failure', async () => {
    let go!: () => void;
    const gate = new Promise<void>((r) => {
      go = r;
    });
    const t = setup({ open: () => gate });
    const pending = post(t.app, '/api/stream/play', SOAK);
    await vi.waitFor(() => expect(t.swarmCalls.some((c) => c.startsWith('open'))).toBe(true));
    t.screen.onScreen = OWNER;
    t.report({ stalls: 0 });
    t.report({ stalls: 1 });
    go();
    const { status, json } = await pending;
    expect(status).toBe(409);
    expect(json).toMatchObject({ error: 'soak_held', reason: 'screen_pressure' });
    expect(t.runs.filter((a) => a[0] === 'open')).toEqual([]);
    await t.settled();
    expect(t.repo.rows).toEqual([]);
    expect(t.channelFailed).not.toHaveBeenCalled();
  });

  it('R5.3: a soak play asked while a stream was on screen at any time writes shared_line; asked alone it does not', async () => {
    const alone = setup();
    const a = await post(alone.app, '/api/stream/play', SOAK);
    await alone.settled();
    expect(alone.repo.bySession(a.json.session.session_id)).toMatchObject({ soak: true, sharedLine: false });
    const shared = setup({
      open: async ({ screen, report }) => {
        screen.onScreen = OWNER;
        report({});
        screen.onScreen = null;
      },
    });
    const b = await post(shared.app, '/api/stream/play', SOAK);
    await shared.settled();
    expect(shared.repo.bySession(b.json.session.session_id)).toMatchObject({ soak: true, sharedLine: true });
  });
});
```

**File:** `tests/unit/directStream/positionRoute.test.ts`
- Add the import `import { ScreenWatch } from '../../../src/directStream/screenWatch.js';`.
- Add these tests inside `describe('the position route', ...)`:
```ts
  it("R5.1: feeds the screen guard with the stream on screen's counters and buffer; R5.3: a soak report is marked shared while the screen is busy", async () => {
    const clock = { ms: Date.parse('2026-12-15T08:00:00.000Z') };
    const onScreen = { id: SESSION.id as string | null };
    const watch = new ScreenWatch({ onScreen: () => onScreen.id, starting: () => false, now: () => new Date(clock.ms), clock: () => 0 });
    const shared: string[] = [];
    const playLog = { report: () => undefined, replaced: () => undefined, shared: (id: string) => void shared.push(id) };
    const SOAK_SESSION = { ...SESSION, id: 'K'.repeat(32), screen: 'soak' as const };
    const movies = { host: 'host-a', tmdb: null, events: { changed: () => undefined }, repo: { titleById: async () => { throw new Error('down'); } } } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route('/', streamPositionRoutes({ movies, directStream: { session: (id: string) => (id === SOAK_SESSION.id ? SOAK_SESSION : SESSION) }, playLog: playLog as never, screen: watch }, { now: () => new Date(clock.ms), log: () => undefined }));
    const post = (id: string, body: unknown) => app.request(`/api/stream/sessions/${id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
    const stats = { load: 'loadAAAA1', first_frame_ms: 900, played_ms: 10000, stalls: 0, stalled_ms: 0, waits: 0, waited_ms: 0, errors: 0 };
    await post(SESSION.id, { position_s: 10, buffer_s: 40, stats });
    expect(watch.pressure()).toBe(false);
    clock.ms += 1000;
    // A soak page short of buffer and stalling never presses: only the page on screen does.
    await post(SOAK_SESSION.id, { position_s: 5, buffer_s: 2, stats: { ...stats, load: 'loadKKKK1', stalls: 9, stalled_ms: 9000 } });
    expect(watch.pressure()).toBe(false);
    expect(shared).toEqual([SOAK_SESSION.id]);
    clock.ms += 1000;
    await post(SESSION.id, { position_s: 15, buffer_s: 40, stats: { ...stats, stalls: 1, stalled_ms: 1800 } });
    expect(watch.pressure()).toBe(true);
    onScreen.id = null;
    clock.ms += 5000;
    await post(SOAK_SESSION.id, { position_s: 10, buffer_s: 2, stats: { ...stats, load: 'loadKKKK1', stalls: 9, stalled_ms: 9000 } });
    clock.ms += 5000;
    await post(SOAK_SESSION.id, { position_s: 15, buffer_s: 2, stats: { ...stats, load: 'loadKKKK1', stalls: 9, stalled_ms: 9000 } });
    expect(shared).toEqual([SOAK_SESSION.id, SOAK_SESSION.id]);
  });

  it('R5.1: a thin buffer counts only while the film plays, and a report without buffer_s is never thin', async () => {
    const watch = new ScreenWatch({ onScreen: () => SESSION.id, starting: () => false, clock: () => 0 });
    const movies = { host: 'host-a', tmdb: null, events: { changed: () => undefined }, repo: { titleById: async () => { throw new Error('down'); } } } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route('/', streamPositionRoutes({ movies, directStream: { session: () => SESSION }, screen: watch }, { log: () => undefined }));
    const post = (body: unknown) => app.request(`/api/stream/sessions/${SESSION.id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
    await post({ position_s: 10 });
    expect(watch.pressure()).toBe(false);
    await post({ position_s: 10, paused: true, buffer_s: 3 });
    expect(watch.pressure()).toBe(false);
    await post({ position_s: 11, buffer_s: 3 });
    expect(watch.pressure()).toBe(true);
    expect((await post({ position_s: 12, buffer_s: -1 })).status).toBe(400);
  });
```
In the first test, the second soak report is marked shared because the owner's report one step earlier was noted after the first soak check. The third soak report is not marked: the screen has been idle since the second. The assertion `[SOAK, SOAK]` therefore fails if `busySince` were replaced by "ever busy".

Note: the first test's expectation is exactly two marks. Check it after the implementation: soak check #1 is busy (on screen); #2 is `busySince(t1)`, which is true because the owner's report at t2 > t1; #3 is `busySince(t3)`, false.

**File:** `tests/unit/start/directStreamStart.test.ts`
- Add the import `import { ScreenWatch } from '../../../src/directStream/screenWatch.js';`.
- In `fakes()`, make sure the fake service has `starting: vi.fn(() => [])`. Phase 4 adds it; add it if absent.
- Add:
```ts
  it('one screen guard beside the stream on screen: busy while a stream is on screen, read by the service', async () => {
    const f = fakes();
    const s = await startDirectStreaming({ config: moviesOn(streamConfig()), db, movies, movieStreams: null, importPending: false, boundPort: () => null }, f.io);
    expect(s.screenWatch).toBeInstanceOf(ScreenWatch);
    expect(f.serviceWiring()?.screenWatch).toBe(s.screenWatch);
    expect(s.screenWatch?.busy()).toBe(false);
    expect(f.serviceWiring()?.screenBusy?.()).toBe(false);
    s.streamLive?.report({ sessionId: 'S1', titleId: 'M-0001', ref: { kind: 'movie', tmdbId: 550 }, provider: 'Alpha', positionS: 10, durationS: 600, paused: false });
    expect(s.screenWatch?.busy()).toBe(true);
    expect(f.serviceWiring()?.screenBusy?.()).toBe(true);
  });

  it('without the library: no screen guard', async () => {
    const f = fakes({ service: false });
    const s = await startDirectStreaming({ config: startConfig(), db, movies: null, movieStreams: null, importPending: false, boundPort: () => null }, f.io);
    expect(s.screenWatch).toBeNull();
  });
```

## Principles applied

- Laziness protocol: the deferred put-back is a separate `WarpHolds.releaseSoak`, not a wider `release`. `release` keeps its return type, so `downloads/warp.ts` stays untouched. Phase 4's `screenBusy` option is kept and only re-pointed at `screenWatch.busy`; no second "busy" API was added.
- Subtract before you add / no copying: the WARP freeze is one check inside `torrentThroughWarp`, at the exact point it would hold WARP. That reuses `noPeersAtAll`, the SSID check and the owner's-WARP check, instead of a second copy of those predicates in the service.
- Make illegal states unrepresentable: `soak_held` is only built through `soakHeld(reason: SoakHeldReason, …)`, so a 409 can never carry a reason outside `warp_frozen | screen_pressure`. A soak ask is recognised inside the play by the one flag the set threads (`track?.soak`, phase 3's, read by phase 4's local); `soakAsks` only lists the plays the yield must reach from outside.
- Boundary discipline: `buffer_s` is validated once in `positionBody`. The page counters are parsed once per report (`pageStats`) and reused for the play log and the guard.
- Test behavior, not implementation: the service tests drive `POST /api/stream/play` / `continue` / `GET session` and assert the rows (real `PlayLog` over `MemoryPlayLog`), the switch calls and the swarm calls. The guard is a real `ScreenWatch` with injected clocks; no private state is asserted.
- Prove it works: J7 drives a throwaway daemon with a real owner session and a real soak torrent play and reads `stream_play_log` back.

## Verification

**Build:** `npm run typecheck`

**Tests:** `npm test && npm run test:int`. Also `npm run docs:check` passes after `npm run docs:gen`.

**Proof:** the WARP criteria are proven through the injected switch, because every throwaway daemon pins `NOTESD_STREAM_WARP=off` and must never touch the machine's WARP. The line yield and the shared line are also proven on a throwaway daemon.
- Harness: `.claude/skills/verify-notesd`. WARP journeys use vitest with a fake `WarpSwitch` (the harness's own convention for WARP, `features/direct-streaming.md` "Cloudflare WARP for torrents"). The yield journey J7 runs `verify.sh up --torrent`.
- Feature-map entries: `features/direct-streaming.md` (the entry is written by phase 6; see Handoffs).
- Journeys:
  - **J1** · traces R4.1 — `npx vitest run tests/unit/directStream/screenGuard.test.ts tests/unit/streaming.warp.test.ts tests/unit/directStream/screenWatch.test.ts -t "R4.1"` → passes when 4 tests pass and none fail. The soak ask answers 409 `soak_held` / `warp_frozen`, `sw.calls` is `[]`, `repo.rows` is `[]` and `channelFailed` is never called.
  - **J2** · traces R4.2 — `npx vitest run tests/unit/streaming.warp.test.ts tests/unit/directStream/screenGuard.test.ts -t "R4.2"` → passes when 4 tests pass and none fail. The switch calls stay `['on']` while the screen is busy and become `['on','off']` after the first poll with nothing on screen; a WARP the owner turned on gets no `set` call.
  - **J3** · traces R4.3 — `npx vitest run tests/unit/streaming.warp.test.ts tests/unit/directStream/screenGuard.test.ts -t "R4.3"` → passes when 2 tests pass. The soak play answers 200 with a `WARP` attempt and `sw.calls` equals `['on']`.
  - **J4** · traces R5.1 — `npx vitest run tests/unit/directStream/screenWatch.test.ts tests/unit/directStream/screenGuard.test.ts tests/unit/directStream/positionRoute.test.ts web/src/stream/positionReports.test.tsx -t "R5.1"` → passes when every listed R5.1 test passes. A stall or thin buffer answers 409 `screen_pressure` with no swarm call, no runner call and no row; 30 001 ms later on the injected clock the same ask answers 200; the page posts `buffer_s` 12.3 then null.
  - **J5** · traces R5.2 — `npx vitest run tests/unit/directStream/screenGuard.test.ts -t "R5.2"` → passes when 2 tests pass. The swarm saw `release <hash>`; the session's row has `ended: 'yielded'`; `GET` the session gives 403; `continue` gives 403 `unknown_session` and opens no swarm. A play in flight answers 409 `screen_pressure` with no `open` runner call and no row.
  - **J6** · traces R5.3 — `npx vitest run tests/unit/directStream/screenGuard.test.ts tests/unit/directStream/screenWatch.test.ts tests/unit/directStream/positionRoute.test.ts -t "R5.3"` → passes when every listed R5.3 test passes. The row is `sharedLine: true` when the owner reported during the ask and `false` alone; the soak reports are marked shared exactly twice.
  - **J7** · traces R5.1, R5.2, R5.3 — the script "J7 script" below, run from the worktree → passes when:
    1. the GET of the soak session prints `< HTTP 403`;
    2. continue prints `< HTTP 403` with `unknown_session`;
    3. the second soak ask prints `< HTTP 409` with `"reason":"screen_pressure"`;
    4. the first `sql` prints one row `t | t | yielded`;
    5. the count query prints `1`.
- Neighbor check (owner plays and downloads still switch WARP as before): `npx vitest run tests/unit/directStream/torrentPlay.test.ts tests/unit/streaming.warp.test.ts tests/unit/directStream/downloads tests/unit/directStream/continueSession.test.ts tests/unit/directStream/playInFlight.test.ts tests/unit/directStream/positionRoute.test.ts web/src/stream/controller.test.tsx` → all pass, including the screenGuard test "an owner's torrent play with a stream on screen still switches WARP exactly as before".
- Cost: none (no LLM, no network; the J7 seeder is loopback).

J7 script (bash, from `/home/miftah/.worktrees/mcp-notes/soak-screen`):
```sh
V=.claude/skills/verify-notesd/scripts/verify.sh
eval "$(NOTESD_TORRENT_SUBTITLE_WAIT_MS=1500 $V up --torrent | grep -E '^(RUN|DIRECT)=')"
echo hls > "$DIRECT/mode"
STATS='"load":"loadAAAA1","played_ms":30000,"waits":0,"waited_ms":0,"errors":0'
# The owner's stream on screen (a cloud play through the fake resolver), reporting with no stall.
OWNER=$($V api "$RUN" POST /api/stream/play '{"kind":"movie","tmdb_id":550}' | tail -n 1 | jq -r .session.session_id)
$V api "$RUN" POST "/api/stream/sessions/$OWNER/position" "{\"position_s\":30,\"duration_s\":600,\"paused\":false,\"buffer_s\":40,\"stats\":{$STATS,\"stalls\":0,\"stalled_ms\":0}}"
# A soak torrent play from the loopback seeder while the owner's stream is on screen (R5.3: shared_line).
SOAK=$($V api "$RUN" POST /api/stream/play '{"kind":"movie","tmdb_id":467905,"provider":"torrent","screen":"soak"}' | tail -n 1 | jq -r .session.session_id)
echo "SOAK=$SOAK"
# The owner's player stalls (same page load, stalls 0 -> 1): the soak gives way (R5.2).
$V api "$RUN" POST "/api/stream/sessions/$OWNER/position" "{\"position_s\":35,\"duration_s\":600,\"paused\":false,\"buffer_s\":40,\"stats\":{$STATS,\"stalls\":1,\"stalled_ms\":1800}}"
sleep 1
$V api "$RUN" GET "/api/stream/sessions/$SOAK" | grep '^< HTTP'
$V api "$RUN" POST /api/stream/continue "{\"kind\":\"movie\",\"tmdb_id\":467905,\"session_id\":\"$SOAK\"}"
# Within 30 s of the stall a new soak ask is held and writes no row (R5.1).
$V api "$RUN" POST /api/stream/play '{"kind":"movie","tmdb_id":467905,"provider":"torrent","screen":"soak"}'
$V sql "$RUN" "select soak, shared_line, ended from stream_play_log where session = '$SOAK'"
$V sql "$RUN" "select count(*) from stream_play_log where soak"
$V note "$RUN" "phase 5: a stall of the stream on screen ended the soak session (yielded), refused its carry-on and held the next soak ask"
$V down "$RUN"
```
`SOAK` must be a session id, not `null`. If it is `null`, the soak play did not start: the run is inconclusive, not a pass. Read the play's evidence file.

**Exit criteria:**
- `npm run typecheck`, `npm test`, `npm run test:int` and `npm run docs:check` pass.
- J1–J7 pass.
- The neighbor check passes.

## Handoffs

- **Phase 6 (R6):**
  - `docs/guide/streaming.md` describes the screen guard: busy, pressure (30 s stall window, 10 s buffer), the 409 `soak_held` reasons, the `yielded` end, `shared_line`, and the WARP freeze with its deferred put-back.
  - `CLAUDE.md`'s WARP rule gains: "never switched for a soak ask while a stream is on screen or a play is being started; a put-back a soak ask owes waits until nothing is".
  - `features/direct-streaming.md` gets an entry naming J7 above (and the vitest journeys J1–J6) as the proof of the guard.
  - `soak.py` treats 409 `soak_held` (both reasons) as "wait and ask the same title again" (R6.1).
  - `verify.sh`'s `NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}` line under `--direct-stream` is phase 3's (reconciled), so J7's `up --torrent` run has the soak screen on whatever `.env.local` says.
- **Phase 3 (already in its plan):** `PositionSession.screen`, the route's `if (soak) {...}` branch, `StreamSession.screen`, `PlayInFlight.soak`. This phase only inserts lines into them.
- **Not done anywhere (out of scope, recorded):**
  - A soak torrent resolve that is already searching when pressure begins keeps running until it returns, because the torrent source offers no abort seam. It then ends `soak_held` and its torrent is let go. Accepted and recorded in the plan index's Decisions: it is bounded by the torrent resolve's own deadline (`TORRENT_DEADLINE_MS`, 90 s), and it does not contradict R5.2, which is about a soak *session* holding a torrent (none exists until the resolve returns, and then `track.held` ends it before its page opens); new soak asks are held meanwhile (R5.1).
  - A soak page that the daemon lost in a restart: closed by phase 3 (the page sends `screen: "soak"`, `continueSession` refuses it). This phase's `yielded` refusal covers a session it ended itself, before the alive check.

## Rollback

Revert this phase's commit. Then:
- `screenWatch.ts` is gone;
- `WarpHolds` / `torrentThroughWarp` return to their soak-less form;
- the play route no longer answers 409;
- the page's extra `buffer_s` key is dropped by `positionBody` (`z.object` strips unknown keys), so an old daemon with a new page still works.

No schema change, no environment variable. Run `npm run docs:gen` after the revert to restore the reference text.
