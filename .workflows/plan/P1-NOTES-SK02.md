> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/PLAN.md` phase 2. Source: `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/phase-2.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 2: Play log marks: soak, shared line, yielded

**Plan set:** `SOAK_SCREEN_PLAN.md`
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Satisfies:** R2, R5 — soak play-log rows say they were soak plays (R2), and rows measured on a shared line stay out of the health view (R5)
**Criteria:** R2.6, R5.4
**Depends on:** none
**Difficulty:** NORMAL
**Package:** `src/directStream/playLog`, `src/db`

---

## Goal

`stream_play_log` gains two marks, `soak` and `shared_line`, and a new way to end, `yielded`. `PlayLog` writes
`soak` from the ask on every row it inserts (answered, failed, site), keeps `shared_line` sticky on an open soak play
(from the ask, or from `PlayLog.shared(sessionId)`), and ends a play as `yielded`. The stream health view (route,
MCP tool, `/movies/health` page) leaves `shared_line` rows out of every figure, out of the latest plays and out of the
could-not-be-played list, and reports how many it left out as `shared_line`. Nothing calls the new API yet: phase 3
sets `ask.soak`, phase 5 sets `ask.sharedLine`, calls `shared()` and `ended(session, 'yielded')`.

## Interface Contract

**Deletes:** nothing.
**Renames:** nothing.
**Creates:**
- columns `stream_play_log.soak boolean not null default false`, `stream_play_log.shared_line boolean not null default false` (`src/db/schema.ts`, Drizzle `soak`, `sharedLine`); check `stream_play_log_shared_line_check` (`soak or not shared_line`: only a soak row can be on a shared line); migration `drizzle/0049_stream_play_log_soak.sql` (made by `npm run db:generate -- --name stream_play_log_soak`).
- `'yielded'` in `STREAM_PLAY_ENDS` (so `StreamPlayEnd`, and `stream_play_log_ended_check` allows it).
- `PlayAsk.soak?: boolean`, `PlayAsk.sharedLine?: boolean` (`src/directStream/playLog/types.ts`), read when the row is written by `answered`, `failed`, `site`. `sharedLine` without `soak` is written as `false` (the check above).
- `PlayLog.shared(sessionId: string): void` (`src/directStream/playLog/log.ts`): sticky; a soak play's row is written at once with `shared_line = true` and keeps it on every later write and at the end. A session that is not open, or not a soak play, gets nothing written. In both `PlayLogSink` and `PlayLogFeed`. (C2 says "written with the next write and at the end"; this writes at once as well, so a mark survives a daemon stop before the next write. Superset of C2, same signature.)
- `ReattachedRow.soak: boolean`, `ReattachedRow.sharedLine: boolean` (`repo.ts`): a play carried on after a restart keeps its marks.
- `HealthRow.shared_line: boolean`, `HealthAnswer.shared_line: number` (`health.ts`); web `StreamHealth.shared_line: number` (`web/src/moviesApi.ts`); `sharedText(n)` exported from `HealthPage.tsx`.
**Signature changes:** `PlayLogSink` = `Pick<PlayLog, 'answered' | 'carriedOn' | 'failed' | 'site' | 'switched' | 'ended' | 'shared'>`; `PlayLogFeed` = `Pick<PlayLog, 'report' | 'replaced' | 'shared'>`. `PlayLog.ended(session, reason)` keeps its signature; `'yielded'` is now a valid `reason`.
**Requires (from earlier phases):** none.
**Leaves alone (owned by others):** `src/directStream/service.ts` and the play / position routes of `src/http/directStreamApi.ts` (phases 3 and 5 set `ask.soak`, `ask.sharedLine`, call `shared()` and `ended(…, 'yielded')`); `docs/guide/streaming.md` (phase 6 describes the marks in "The play log"); `.claude/skills/verify-notesd/features/direct-streaming.md` (phase 6). `src/db/moviesTransfer.ts` needs no change (see Step 1's impact).

## Files

| File | Action | What changes |
|---|---|---|
| `src/db/schema.ts` | modify | `:1930`, `:1980`, `:2005`: `'yielded'` in `STREAM_PLAY_ENDS`; `soak`, `sharedLine` columns; ended check widened; new shared-line check |
| `drizzle/0049_stream_play_log_soak.sql` | create (generated) | `npm run db:generate -- --name stream_play_log_soak` |
| `drizzle/meta/0049_snapshot.json` | create (generated) | `npm run db:generate -- --name stream_play_log_soak` |
| `drizzle/meta/_journal.json` | create (generated) | `npm run db:generate -- --name stream_play_log_soak` |
| `src/directStream/playLog/types.ts` | modify | `:15`: `PlayAsk.soak`, `PlayAsk.sharedLine` |
| `src/directStream/playLog/log.ts` | modify | `:23`, `:28`, `:87`, `:144`, `:198`, `:245`, `:269`, `:334`: marks on the tally and the rows, `shared()`, Sink/Feed |
| `src/directStream/playLog/repo.ts` | modify | `:10`, `:51`, `:110`, `:161`, `:192`, `:249`, `:265`, `:310`: patch carries `sharedLine`; reattach answers the marks; health reads `shared_line` and the unhandled list leaves those rows out |
| `src/directStream/playLog/health.ts` | modify | `:23`, `:123`, `:227`: `HealthRow.shared_line`, `HealthAnswer.shared_line`, `buildHealth` leaves the rows out and counts them |
| `src/mcp/streamHealthTool.ts` | modify | `:8`: description names `shared_line` |
| `scripts/docs/httpRoutes.ts` | modify | `:360`: `GET /api/stream/health` answer names `shared_line` |
| `docs/guide/reference/http-api.md` | regenerate | `npm run docs:gen` |
| `docs/guide/reference/mcp-tools.md` | regenerate | `npm run docs:gen` |
| `web/src/moviesApi.ts` | modify | `:1250`, `:1263`: `StreamHealth.shared_line` |
| `web/src/components/movies/HealthPage.tsx` | modify | `:107`, `:324`: `yielded` worded; the period line says how many shared-line soak plays were not counted |
| `docs/guide/movies.md` | modify | `:797`: one bullet in "Stream health" |
| `.claude/skills/verify-notesd/features/movies.md` | modify | `:38`: the Stream health entry names `shared_line` |
| `tests/helpers/playLogRows.ts` | modify | `:6`: `row()` default `shared_line: false` |
| `tests/helpers/memoryPlayLog.ts` | modify | `:33`: memory `reattach` answers the marks |
| `tests/unit/directStream/playLog/log.test.ts` | modify | soak, shared line, yielded, carry-on tests |
| `tests/unit/directStream/playLogHealth.test.ts` | modify | shared-line rows left out and counted |
| `tests/unit/mcp.streamHealthTool.test.ts` | modify | route and tool answer `shared_line` |
| `web/src/components/movies/HealthPage.test.tsx` | modify | fixtures carry `shared_line`; the count shows; `yielded` worded |
| `tests/integration/directStream.playLog.int.test.ts` | modify | marks round-trip, check, PlayLog over the real repo, reattach answers marks |
| `tests/integration/streamPlayLog.health.int.test.ts` | modify | `shared_line` rows out of the SQL reads and the answer |
| `tests/integration/moviesTransfer.int.test.ts` | modify | `:103`, `:185`: the marks are carried by a pull |

## Implementation Steps

### Step 1: Schema: the marks, `yielded`, the checks
**File:** `src/db/schema.ts:1929-1931`, `:1979-1980`, `:2004-2008`
**Change:** add `'yielded'` to `STREAM_PLAY_ENDS`; add the two columns after `subtitleSource`; widen the ended check; add one check so a non-soak row can never be on a shared line. Extend the table's doc comment by one sentence.

Replace lines 1929-1931:
```ts
/** Why a session's row was closed. Null while it is open. `yielded`: a soak play let go of the line for the stream on screen. */
export const STREAM_PLAY_ENDS = ['finished', 'closed', 'replaced', 'expired', 'restart', 'yielded'] as const
export type StreamPlayEnd = (typeof STREAM_PLAY_ENDS)[number]
```

In the doc comment above `streamPlayLog` (line 1933-1940), add before ` * Neon never held it`:
```ts
 * `soak`: the ask was a soak play (the soak screen); `shared_line`: a soak play measured while a stream was on
 * screen, which the health view leaves out (only a soak row can be on a shared line).
```

After line 1980 (`subtitleSource: text('subtitle_source'),`) insert:
```ts
    soak: boolean('soak').notNull().default(false),
    sharedLine: boolean('shared_line').notNull().default(false),
```

Replace the ended check (lines 2004-2008) and add the new check right after it:
```ts
    check(
      'stream_play_log_ended_check',
      sql`(${t.ended} is null or ${t.ended} in ('finished', 'closed', 'replaced', 'expired', 'restart', 'yielded')) and (${t.ended} is null) = (${t.endedAt} is null) and (${t.ended} is null or ${t.session} is not null)`,
    ),
    check('stream_play_log_shared_line_check', sql`${t.soak} or not ${t.sharedLine}`),
```
(`boolean` is already imported at the top of the file.)

Then generate the migration:
```sh
cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run db:generate -- --name stream_play_log_soak
```
Check `drizzle/0049_stream_play_log_soak.sql` holds exactly: drop of `stream_play_log_ended_check`, two `ADD COLUMN ... boolean DEFAULT false NOT NULL`, the ended check re-added with `'yielded'`, and `ADD CONSTRAINT "stream_play_log_shared_line_check" CHECK ("stream_play_log"."soak" or not "stream_play_log"."shared_line")`. Never hand-edit the generated file; if it holds anything else, the schema edit is wrong.

**Impact:** existing rows get `false`/`false` (a constant default: no table rewrite). The daemon applies it at start.
`src/db/moviesTransfer.ts` needs no change: a push lists each table's columns from `information_schema` (`plainColumns`,
`:89`) and a pull copies only the columns both sides have (`:267-269`), so a push from a machine without the columns
merges with the defaults, and a pull into a database with fewer migrations is already refused (`:253`). Step 9's
transfer test proves the marks travel.

### Step 2: `PlayAsk` carries the marks
**File:** `src/directStream/playLog/types.ts:15-21`
**Code:**
```ts
/** One play ask whose title is known: when it began, which service entry made it, the title, how the source was named. */
export interface PlayAsk {
  at: Date;
  via: StreamPlayVia;
  ref: StreamRef;
  asked: StreamPlayAsked | null;
  /** A soak play (the soak screen): its row says `soak`. Read when the row is written. */
  soak?: boolean;
  /** A soak play measured while a stream was on screen or being started: its row says `shared_line`. Read when the row is written; ignored without `soak`. */
  sharedLine?: boolean;
}
```

### Step 3: `PlayLog` writes the marks, `shared()`, Sink and Feed
**File:** `src/directStream/playLog/log.ts`

3a. Lines 22-25, the two picks:
```ts
/** What DirectStreamService calls. */
export type PlayLogSink = Pick<PlayLog, 'answered' | 'carriedOn' | 'failed' | 'site' | 'switched' | 'ended' | 'shared'>;
/** What the position route calls. */
export type PlayLogFeed = Pick<PlayLog, 'report' | 'replaced' | 'shared'>;
```

3b. `SessionTally` (lines 27-45), whole interface:
```ts
/** One session's row as memory holds it between writes. */
interface SessionTally {
  readonly session: StreamSession;
  /** Set once the insert has run (every later write queues behind it). */
  rowId: number | null;
  outcome: 'no_picture' | 'played';
  readonly stats: StatsTally;
  /** The torrent the ask was answered with: its bitrate is filled in while the session still plays it. */
  infoHash: string | null;
  /** A play carried on after a restart: what its row had counted before; this session's counts add to it. Null: a new ask. */
  base: ReattachedRow | null;
  autoSwitches: number;
  ownerSwitches: number;
  ended: Exclude<StreamPlayEnd, 'restart'> | null;
  endedAt: Date | null;
  /** When the row was last written (ms); null before the first report. */
  lastWriteAt: number | null;
  chain: Promise<void>;
  /** A soak play (its ask's `soak`, or a carried-on row's). Only a soak play's row is written `shared_line`. */
  soak: boolean;
  /** Measured while a stream was on screen (the ask's `sharedLine`, or shared()). Sticky: never set back. */
  sharedLine: boolean;
}
```

3c. After `const msBetween …` / `expiryOf` (line 52), add the helper:
```ts
/** The marks an ask's row is inserted with: `shared_line` only on a soak play (stream_play_log_shared_line_check). */
const marksOf = (ask: PlayAsk): { soak: boolean; sharedLine: boolean } => {
  const soak = ask.soak === true;
  return { soak, sharedLine: soak && ask.sharedLine === true };
};
```

3d. `patchOf` (lines 87-110), whole function:
```ts
function patchOf(t: SessionTally): PlayLogPatch {
  const s = t.session;
  const totals = t.stats.totals();
  const kbps = s.torrent !== null && s.torrent.infoHash === t.infoHash ? kbpsOf(s.torrent.filmKbps) : null;
  return {
    outcome: t.outcome,
    providerLast: s.source.provider,
    ...(kbps === null ? {} : { filmKbps: kbps }),
    firstFrameMs: t.stats.firstFrameMs === null ? null : int4(t.stats.firstFrameMs),
    playedMs: int4(totals.playedMs),
    stalls: int4(totals.stalls),
    stalledMs: int4(totals.stalledMs),
    waits: int4(totals.waits),
    waitedMs: int4(totals.waitedMs),
    errors: int4(totals.errors),
    autoSwitches: t.autoSwitches,
    ownerSwitches: t.ownerSwitches,
    refreshes: s.refreshes,
    switchNote: s.sourceNote,
    subtitleSource: subtitleSourceOf(s),
    // Sticky: written whenever it is true, never written back to false.
    ...(t.soak && t.sharedLine ? { sharedLine: true } : {}),
    ended: t.ended,
    endedAt: t.endedAt,
  };
}
```

3e. `answered` (lines 143-190), whole method:
```ts
  /** The ask was answered with a player session: its row, `no_picture` until the page first reports. */
  answered(ask: PlayAsk, session: StreamSession): void {
    this.guard('an answered play', () => {
      if (this.tallies.has(session.id)) return;
      const now = this.now();
      const torrent = session.torrent;
      const marks = marksOf(ask);
      const t: SessionTally = {
        session,
        rowId: null,
        outcome: 'no_picture',
        stats: new StatsTally(),
        infoHash: torrent?.infoHash ?? null,
        base: null,
        autoSwitches: 0,
        ownerSwitches: 0,
        ended: null,
        endedAt: null,
        lastWriteAt: null,
        chain: Promise.resolve(),
        soak: marks.soak,
        sharedLine: marks.sharedLine,
      };
      this.tallies.set(session.id, t);
      this.armSweep();
      const row: PlayLogInsert = {
        host: this.host,
        askedAt: ask.at,
        via: ask.via,
        ...slotOf(ask.ref),
        asked: ask.asked,
        outcome: 'no_picture',
        resolveMs: msBetween(ask.at, now),
        session: session.id,
        channel: channelOf(session),
        providerFirst: session.source.provider,
        providerLast: session.source.provider,
        infoHash: torrent?.infoHash ?? null,
        torrentIndex: torrent?.index ?? null,
        seeds: torrent?.seeds ?? null,
        filmKbps: kbpsOf(torrent?.filmKbps),
        height: heightOf(session),
        refreshes: session.refreshes,
        switchNote: session.sourceNote,
        subtitleSource: subtitleSourceOf(session),
        soak: marks.soak,
        sharedLine: marks.sharedLine,
      };
      this.queue(t, 'an answered play', async () => {
        t.rowId = await this.repo.insert(row, now);
      });
    });
  }
```

3f. `carriedOn` (lines 192-242), whole method (the tally starts unmarked; the reopened row's marks are taken once the reattach answered):
```ts
  /**
   * A play the page carried on after a restart (DirectStreamService.continueSession), now on `session`. It is no new
   * ask: the row its play was closed on as `restart` by this run's start (`was`: the session id the page held) is
   * open again under the new session, and the new page load's counts add to what the row had. With no such row (an
   * older daemon played it, or the row is gone), nothing is written for it, now or later. The row keeps its `soak`
   * and `shared_line` marks.
   */
  carriedOn(ref: StreamRef, was: string | null, session: StreamSession): void {
    this.guard('a play carried on after a restart', () => {
      if (this.tallies.has(session.id)) return;
      const closedSince = this.restartClosedAt;
      if (closedSince === null) return;
      const now = this.now();
      const t: SessionTally = {
        session,
        rowId: null,
        outcome: 'no_picture',
        stats: new StatsTally(),
        infoHash: session.torrent?.infoHash ?? null,
        base: null,
        autoSwitches: 0,
        ownerSwitches: 0,
        ended: null,
        endedAt: null,
        lastWriteAt: null,
        chain: Promise.resolve(),
        soak: false,
        sharedLine: false,
      };
      this.tallies.set(session.id, t);
      this.armSweep();
      const follow = { providerLast: session.source.provider, switchNote: session.sourceNote, subtitleSource: subtitleSourceOf(session) };
      const forget = (): void => {
        if (this.tallies.get(session.id) !== t) return;
        this.tallies.delete(session.id);
        if (this.tallies.size === 0) this.disarmSweep();
      };
      this.queue(t, 'a play carried on after a restart', async () => {
        try {
          const row = await this.repo.reattach(this.host, { ...slotOf(ref), was, closedSince }, session.id, follow, now);
          if (row === null) {
            forget();
            return;
          }
          t.base = row;
          t.infoHash = row.infoHash;
          t.rowId = row.id;
          t.soak = row.soak;
          // shared() may have been called before the reattach answered: that mark stays.
          t.sharedLine = t.sharedLine || row.sharedLine;
        } catch (err) {
          forget();
          throw err;
        }
      });
    });
  }
```

3g. `failed` (lines 244-266), whole method:
```ts
  /** The ask ended without a player session: the failure's word, its redacted detail and the word of each channel asked. */
  failed(ask: PlayAsk, err: unknown): void {
    this.guard('a failed play', () => {
      const now = this.now();
      const channels = this.isStopping ? stoppedChannels(ask, channelFailures(ask.asked, err)) : channelFailures(ask.asked, err);
      const row: PlayLogInsert = {
        host: this.host,
        askedAt: ask.at,
        via: ask.via,
        ...slotOf(ask.ref),
        asked: ask.asked,
        outcome: 'failed',
        failure: this.isStopping ? 'error' : failureOf(err),
        failureDetail: this.isStopping ? STOPPED_DETAIL : failureDetailOf(err),
        cloudFailure: channels.cloud,
        torrentFailure: channels.torrent,
        resolveMs: msBetween(ask.at, now),
        ...marksOf(ask),
      };
      this.queue(null, 'a failed play', async () => {
        await this.repo.insert(row, now);
      });
    });
  }
```

3h. `site` (lines 268-288), whole method:
```ts
  /** A streaming site's own player took the ask: there is no session, and no page of this daemon reports. */
  site(ask: PlayAsk, site: string): void {
    this.guard('a site play', () => {
      const now = this.now();
      const row: PlayLogInsert = {
        host: this.host,
        askedAt: ask.at,
        via: ask.via,
        ...slotOf(ask.ref),
        asked: ask.asked,
        outcome: 'site',
        resolveMs: msBetween(ask.at, now),
        channel: 'site',
        providerFirst: site,
        providerLast: site,
        ...marksOf(ask),
      };
      this.queue(null, 'a site play', async () => {
        await this.repo.insert(row, now);
      });
    });
  }
```

3i. After `replaced` (line 342), add:
```ts
  /**
   * The soak play on `sessionId` was measured while a stream was on screen or being started: its row is marked
   * `shared_line`, for good (the health view leaves it out). Written at once, then with every later write and at the
   * end. A session with no open play, or a play that is no soak play, gets nothing written.
   */
  shared(sessionId: string): void {
    this.guard('a shared line', () => {
      const t = this.tallies.get(sessionId);
      if (t === undefined || t.sharedLine) return;
      t.sharedLine = true;
      if (t.soak) this.write(t, 'a shared line');
    });
  }
```
`ended(session, reason)` (line 345) and `close` need no change: `Exclude<StreamPlayEnd, 'restart'>` now includes `'yielded'`.

Update the class doc comment (lines 112-118) by adding one sentence at its end:
```ts
 * A soak play's row says `soak`; one measured while a stream was on screen also says `shared_line` (sticky).
```

**Impact:** without `soak` on the ask every row is written exactly as before (`soak: false`, `sharedLine: false` are the column defaults). `positionRoute.test.ts` and `directStreamStart.test.ts` pass their fakes `as never` / `as unknown as`, so the wider picks break no test.

### Step 4: `PlayLogRepo`: patch, reattach, health reads
**File:** `src/directStream/playLog/repo.ts`

4a. `PlayLogPatch` (lines 9-31), whole type:
```ts
/** What a session's later writes change: how it went, and how it ended. */
export type PlayLogPatch = Partial<
  Pick<
    NewStreamPlayLogRow,
    | 'outcome'
    | 'providerLast'
    | 'filmKbps'
    | 'firstFrameMs'
    | 'playedMs'
    | 'stalls'
    | 'stalledMs'
    | 'waits'
    | 'waitedMs'
    | 'errors'
    | 'autoSwitches'
    | 'ownerSwitches'
    | 'refreshes'
    | 'switchNote'
    | 'subtitleSource'
    | 'sharedLine'
    | 'ended'
    | 'endedAt'
  >
>;
```

4b. `ReattachedRow` (lines 50-66), whole interface:
```ts
/** The row a carry-on reopened: its id, and what it had counted before the restart (its counters keep summing). */
export interface ReattachedRow {
  id: number;
  outcome: 'no_picture' | 'played';
  infoHash: string | null;
  firstFrameMs: number | null;
  playedMs: number;
  stalls: number;
  stalledMs: number;
  waits: number;
  waitedMs: number;
  errors: number;
  autoSwitches: number;
  ownerSwitches: number;
  /** Already counting the carry-on as one more refresh. */
  refreshes: number;
  /** The row's marks: a soak play, measured on a shared line. */
  soak: boolean;
  sharedLine: boolean;
}
```

4c. `reattach` (lines 110-146), whole method:
```ts
  async reattach(host: string, to: ReattachTo, session: string, follow: ReattachFollow, now: Date): Promise<ReattachedRow | null> {
    const res = await this.db.execute<ReattachDbRow>(sql`
      update stream_play_log
         set session = ${session}, ended = null, ended_at = null, refreshes = refreshes + 1,
             provider_last = ${follow.providerLast}, switch_note = ${follow.switchNote}, subtitle_source = ${follow.subtitleSource},
             updated_at = ${now.toISOString()}::timestamptz
       where ended = 'restart' and host = ${host}
         and id = (
           select id from stream_play_log
            where host = ${host} and kind = ${to.kind} and tmdb_id = ${to.tmdbId}
              and season is not distinct from ${to.season}::int and episode is not distinct from ${to.episode}::int
              and ended = 'restart' and session is not null
              and ended_at >= ${to.closedSince.toISOString()}::timestamptz
              ${to.was === null ? sql`` : sql`and session = ${to.was}`}
            order by asked_at desc, id desc
            limit 1
              for update)
      returning id, outcome, info_hash, first_frame_ms, played_ms, stalls, stalled_ms, waits, waited_ms, errors,
                auto_switches, owner_switches, refreshes, soak, shared_line`);
    const r = res.rows[0];
    if (r === undefined) return null;
    return {
      id: Number(r.id),
      outcome: r.outcome === 'played' ? 'played' : 'no_picture',
      infoHash: r.info_hash,
      firstFrameMs: r.first_frame_ms,
      playedMs: Number(r.played_ms),
      stalls: Number(r.stalls),
      stalledMs: Number(r.stalled_ms),
      waits: Number(r.waits),
      waitedMs: Number(r.waited_ms),
      errors: Number(r.errors),
      autoSwitches: Number(r.auto_switches),
      ownerSwitches: Number(r.owner_switches),
      refreshes: Number(r.refreshes),
      soak: r.soak === true,
      sharedLine: r.shared_line === true,
    };
  }
```

4d. `healthRows` (lines 160-175), whole method (it reads `shared_line`; `buildHealth` leaves the rows out and counts them):
```ts
  /** This host's rows asked at or after `since`, newest first, each with its title's name and movie id (shared-line rows too: buildHealth counts them apart). */
  async healthRows(host: string, since: Date): Promise<HealthRow[]> {
    const res = await this.db.execute<HealthDbRow>(sql`
      select l.id, l.asked_at, l.kind, l.tmdb_id, l.season, l.episode, l.asked, l.outcome, l.failure,
             l.cloud_failure, l.torrent_failure, l.resolve_ms, l.channel, l.provider_first, l.torrent_index,
             l.height, l.first_frame_ms, l.played_ms, l.stalls, l.stalled_ms, l.waits, l.waited_ms, l.ended,
             l.shared_line, t.title as title_name, mi.id as movie_id
        from stream_play_log l
        left join movie_titles t on t.id = l.kind || '-' || l.tmdb_id::text
        left join movie_ids mi on mi.title_id = t.id
                              and mi.season is not distinct from l.season
                              and mi.episode is not distinct from l.episode
       where l.host = ${host} and l.asked_at >= ${since.toISOString()}::timestamptz
       order by l.asked_at desc, l.id desc`);
    return res.rows.map(toHealthRow);
  }
```

4e. `unhandled` (lines 184-245), whole method: each of the three CTEs leaves `shared_line` rows out, so such a row neither lists a title, counts in its asks, nor ends its listing.
```ts
  /**
   * Every film and episode on this host, over all time, whose failed asks came after its last play that reached the
   * screen (outcome played or site), newest failure first. `cloud_failure` / `torrent_failure` are the words of its
   * latest failed ask since that play that asked that channel, or `no_picture` when that channel's latest answer since
   * then was a player that never showed the film (null: not asked there since).
   * A failed ask whose every asked channel ended `error` (an outage, not the title) is left out: it neither lists
   * the title nor counts in its asks. A row measured on a shared line (`shared_line`) is left out of every part.
   */
  async unhandled(host: string, limit: number): Promise<UnhandledEntry[]> {
    const res = await this.db.execute<UnhandledDbRow>(sql`
      with ok as (
        select kind, tmdb_id, season, episode, max(asked_at) as at
          from stream_play_log
         where host = ${host} and outcome in ('played', 'site') and not shared_line
         group by kind, tmdb_id, season, episode
      ), failed as (
        select l.kind, l.tmdb_id, l.season, l.episode,
               (count(*) filter (where ok.at is null or l.asked_at > ok.at))::int as asks,
               max(l.asked_at) as last_asked_at,
               (array_agg(l.cloud_failure order by l.asked_at desc, l.id desc) filter (where l.cloud_failure is not null and (ok.at is null or l.asked_at > ok.at)))[1] as cloud_failure,
               (array_agg(l.torrent_failure order by l.asked_at desc, l.id desc) filter (where l.torrent_failure is not null and (ok.at is null or l.asked_at > ok.at)))[1] as torrent_failure,
               max(l.asked_at) filter (where l.cloud_failure is not null and (ok.at is null or l.asked_at > ok.at)) as cloud_at,
               max(l.asked_at) filter (where l.torrent_failure is not null and (ok.at is null or l.asked_at > ok.at)) as torrent_at
          from stream_play_log l
          left join ok on ok.kind = l.kind and ok.tmdb_id = l.tmdb_id
                      and ok.season is not distinct from l.season
                      and ok.episode is not distinct from l.episode
         where l.host = ${host} and l.outcome = 'failed' and not l.shared_line
           -- An ask whose every asked channel only errored (the network was down) says nothing about the title.
           and not (coalesce(l.cloud_failure, 'error') = 'error' and coalesce(l.torrent_failure, 'error') = 'error'
                    and (l.cloud_failure is not null or l.torrent_failure is not null))
         group by l.kind, l.tmdb_id, l.season, l.episode
        having count(*) filter (where ok.at is null or l.asked_at > ok.at) > 0
      ), blank as (
        -- A player that never showed the film since the last play: that channel's latest answer when it is newer than
        -- the channel's latest failed ask (it never lists a title on its own).
        select l.kind, l.tmdb_id, l.season, l.episode, l.channel, max(l.asked_at) as at
          from stream_play_log l
          left join ok on ok.kind = l.kind and ok.tmdb_id = l.tmdb_id
                      and ok.season is not distinct from l.season
                      and ok.episode is not distinct from l.episode
         where l.host = ${host} and l.outcome = 'no_picture' and l.channel in ('cloud', 'torrent') and not l.shared_line
           and (ok.at is null or l.asked_at > ok.at)
         group by l.kind, l.tmdb_id, l.season, l.episode, l.channel
      )
      select f.kind, f.tmdb_id, f.season, f.episode, f.asks, f.last_asked_at,
             case when bc.at is not null and (f.cloud_at is null or bc.at > f.cloud_at) then 'no_picture' else f.cloud_failure end as cloud_failure,
             case when bt.at is not null and (f.torrent_at is null or bt.at > f.torrent_at) then 'no_picture' else f.torrent_failure end as torrent_failure,
             t.title as title_name, mi.id as movie_id
        from failed f
        left join blank bc on bc.channel = 'cloud' and bc.kind = f.kind and bc.tmdb_id = f.tmdb_id
                          and bc.season is not distinct from f.season and bc.episode is not distinct from f.episode
        left join blank bt on bt.channel = 'torrent' and bt.kind = f.kind and bt.tmdb_id = f.tmdb_id
                          and bt.season is not distinct from f.season and bt.episode is not distinct from f.episode
        left join movie_titles t on t.id = f.kind || '-' || f.tmdb_id::text
        left join movie_ids mi on mi.title_id = t.id
                              and mi.season is not distinct from f.season
                              and mi.episode is not distinct from f.episode
       order by f.last_asked_at desc
       limit ${limit}`);
    return res.rows.map(toUnhandled);
  }
```

4f. `ReattachDbRow` (lines 249-263) and `HealthDbRow` (lines 265-291), whole types:
```ts
/** Type aliases, not interfaces: db.execute<T> needs T assignable to Record<string, unknown>. */
type ReattachDbRow = {
  id: number | string;
  outcome: string;
  info_hash: string | null;
  first_frame_ms: number | null;
  played_ms: number;
  stalls: number;
  stalled_ms: number;
  waits: number;
  waited_ms: number;
  errors: number;
  auto_switches: number;
  owner_switches: number;
  refreshes: number;
  soak: boolean;
  shared_line: boolean;
};

type HealthDbRow = {
  id: number | string;
  asked_at: Date | string;
  kind: 'movie' | 'tv';
  tmdb_id: number;
  season: number | null;
  episode: number | null;
  asked: string | null;
  outcome: PlayOutcome;
  failure: string | null;
  cloud_failure: string | null;
  torrent_failure: string | null;
  resolve_ms: number | null;
  channel: string | null;
  provider_first: string | null;
  torrent_index: string | null;
  height: number | null;
  first_frame_ms: number | null;
  played_ms: number;
  stalls: number;
  stalled_ms: number;
  waits: number;
  waited_ms: number;
  ended: string | null;
  shared_line: boolean;
  title_name: string | null;
  movie_id: string | null;
};
```

4g. `toHealthRow` (lines 310-338), whole function:
```ts
function toHealthRow(r: HealthDbRow): HealthRow {
  return {
    id: Number(r.id),
    asked_at: new Date(r.asked_at),
    kind: r.kind,
    tmdb_id: Number(r.tmdb_id),
    season: r.season,
    episode: r.episode,
    asked: r.asked,
    outcome: r.outcome,
    failure: r.failure,
    cloud_failure: r.cloud_failure,
    torrent_failure: r.torrent_failure,
    resolve_ms: r.resolve_ms,
    channel: r.channel,
    provider_first: r.provider_first,
    torrent_index: r.torrent_index,
    height: r.height,
    first_frame_ms: r.first_frame_ms,
    played_ms: Number(r.played_ms),
    stalls: Number(r.stalls),
    stalled_ms: Number(r.stalled_ms),
    waits: Number(r.waits),
    waited_ms: Number(r.waited_ms),
    ended: r.ended,
    shared_line: r.shared_line === true,
    title: r.title_name ?? `${r.kind}-${r.tmdb_id}`,
    movie_id: r.movie_id,
  };
}
```
`firstAskedAt` stays as it is: it says when logging began, shared-line rows included.

### Step 5: The health answer leaves shared-line rows out and counts them
**File:** `src/directStream/playLog/health.ts`

5a. In `HealthRow` (lines 22-50), after `ended: string | null;` add:
```ts
  /** A soak play measured while a stream was on screen: in no figure, list or recent play; counted in HealthAnswer.shared_line. */
  shared_line: boolean;
```

5b. `HealthAnswer` (lines 123-133), whole interface:
```ts
export interface HealthAnswer {
  host: string;
  days: number;
  since: string;
  first_logged_at: string | null;
  totals: Record<string, Figures>;
  by_source: SourceFigures[];
  failures: FailureCount[];
  recent: RecentPlay[];
  unhandled: UnhandledEntry[];
  /** The period's soak plays measured on a line shared with the stream on screen, left out of everything above. */
  shared_line: number;
}
```

5c. `buildHealth` (lines 226-295), whole function:
```ts
/**
 * The Health answer from the period's rows (newest first), the first row's time and the unhandled list. A row measured
 * on a shared line says nothing about its source: it is left out of every figure and of `recent`, and only counted.
 */
export function buildHealth(input: {
  host: string;
  days: number;
  since: Date;
  rows: readonly HealthRow[];
  firstLoggedAt: Date | null;
  unhandled: readonly UnhandledEntry[];
}): HealthAnswer {
  const rows = input.rows.filter((r) => !r.shared_line);
  const byChannel = new Map<string, HealthRow[]>();
  const bySource = new Map<string, { channel: string; source: string; rows: HealthRow[] }>();
  const failures = new Map<string, FailureCount>();
  for (const r of rows) {
    for (const c of channelsOf(r)) {
      const list = byChannel.get(c) ?? [];
      list.push(r);
      byChannel.set(c, list);
      if (r.outcome === 'failed') {
        const word = failureWord(r, c);
        const key = `${c}\u0000${word}`;
        const f = failures.get(key) ?? { channel: c, failure: word, count: 0 };
        f.count += 1;
        failures.set(key, f);
      }
    }
    const source = sourceOf(r);
    if (source !== null && r.channel !== null) {
      const key = `${r.channel}\u0000${source}`;
      const s = bySource.get(key) ?? { channel: r.channel, source, rows: [] };
      s.rows.push(r);
      bySource.set(key, s);
    }
  }
  const totals: Record<string, Figures> = {};
  totals.all = figures(rows);
  for (const c of ALWAYS) if (c !== 'all') totals[c] = figures(byChannel.get(c) ?? []);
  for (const c of [...byChannel.keys()].sort((a, b) => channelRank(a) - channelRank(b))) if (totals[c] === undefined) totals[c] = figures(byChannel.get(c)!);
  return {
    host: input.host,
    days: input.days,
    since: input.since.toISOString(),
    first_logged_at: input.firstLoggedAt === null ? null : input.firstLoggedAt.toISOString(),
    totals,
    by_source: [...bySource.values()]
      .map((s) => ({ channel: s.channel, source: s.source, ...figures(s.rows) }))
      .sort((a, b) => channelRank(a.channel) - channelRank(b.channel) || b.asks - a.asks || a.source.localeCompare(b.source)),
    failures: [...failures.values()].sort((a, b) => b.count - a.count || channelRank(a.channel) - channelRank(b.channel) || a.failure.localeCompare(b.failure)),
    recent: rows.slice(0, HEALTH_RECENT_LIMIT).map((r) => ({
      id: r.id,
      asked_at: r.asked_at.toISOString(),
      title: r.title,
      movie_id: r.movie_id,
      season: r.season,
      episode: r.episode,
      channel: r.channel,
      source: sourceOf(r),
      outcome: r.outcome,
      failure: r.failure,
      height: r.height,
      resolve_ms: r.resolve_ms,
      first_frame_ms: r.first_frame_ms,
      stalls: r.stalls,
      stalled_ms: r.stalled_ms,
      waits: r.waits,
      waited_ms: r.waited_ms,
      ended: r.ended,
    })),
    unhandled: [...input.unhandled],
    shared_line: input.rows.length - rows.length,
  };
}
```

### Step 6: Tool description and route doc, then regenerate the references
**File:** `src/mcp/streamHealthTool.ts:8-13`
**Change:** replace `DESCRIPTION` whole:
```ts
const DESCRIPTION =
  "How direct-stream plays went on this machine, from the play log: the wall's Stream health page (/movies/health) as data. " +
  'days (default 7, at most 90) is the period. totals has one entry per channel (all, cloud, torrent, and cache or site when they played) and by_source one per torrent index or cloud provider, each with asks, played (plays that reached the screen, however short: a short test play is a success, never a failure), success_rate (played / asks), failed, no_picture (a player opened and showed no frame), median_resolve_ms (ask to player), median_first_frame_ms, played_hours, stalls_per_hour, stalled_share (the share of the watching time, playing plus standing still, the film stood still) and hd_share (share of plays at 1080p or better). ' +
  'failures counts the failed asks per channel by outcome word (no_source, no_stream, bot_check, dubbed, ...). recent lists the latest plays: title, source, first frame, stalls and how each ended. ' +
  'unhandled lists, over all time, every film or episode whose asks failed and that has not played since, with what the cloud providers (cloud_failure) and the torrents (torrent_failure) last answered (no_picture: a player opened there and never showed the film; null: not asked there). ' +
  'shared_line is how many soak plays of the period were measured while a stream was on screen: they shared the line, say nothing about their torrent, and are in no figure, not in recent and not in unhandled. ' +
  'Call it for "how did torrents do this week?", "which torrent index starts fastest?", "what could not be played?". Reads only. Off on this server: direct_stream_off.';
```

**File:** `scripts/docs/httpRoutes.ts:360-361`
**Change:** replace the `'GET /api/stream/health'` value whole:
```ts
      'GET /api/stream/health':
        'Query `days` (1 to 90, default 7; 400 `invalid_query` otherwise). `{host, days, since, first_logged_at, totals, by_source, failures, recent, unhandled, shared_line}` for this host. `totals` has `all`, `cloud` and `torrent` always (zeros with nothing logged), and `cache`, `site` or `none` when a row has them; `by_source` one entry per channel and torrent index (`disk` for a torrent without one) or cloud provider. Each is `{asks, failed, no_picture, played, success_rate, median_resolve_ms, median_first_frame_ms, played_hours, stalls_per_hour, stalled_share, hd_share}`: `played` counts every play that reached the screen however short (and a streaming site\'s play), `success_rate` is played / asks, the medians and rates are null with nothing to measure, `hd_share` is the share of plays of known height at 1080p or better. A failed ask that reached no channel counts under each channel it asked and in no source. `failures` is `[{channel, failure, count}]`, most first. `recent` is the latest 30 asks `{id, asked_at, title, movie_id, season, episode, channel, source, outcome, failure, height, resolve_ms, first_frame_ms, stalls, stalled_ms, waits, waited_ms, ended}` (`ended` is `yielded` for a soak play that let go of the line). `unhandled`, over all time and newest first (at most 200), is every film or episode whose asks failed and that has not played since: `{title, movie_id, kind, tmdb_id, season, episode, asks, last_asked_at, cloud_failure, torrent_failure}`. `shared_line` is how many of the period\'s soak plays were measured while a stream was on screen: those rows are in no figure, not in `recent` and never list, count for or end a title in `unhandled`.',
```
Then:
```sh
cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run docs:gen
```
**Impact:** `docs/guide/reference/http-api.md` and `mcp-tools.md` change; never hand-edited. Phase 3 also edits `scripts/docs/httpRoutes.ts` (the play route, line ~250): a different entry, so the files merge; whoever lands second re-runs `docs:gen`.

### Step 7: Web: the type, the count on the page, `yielded` worded
**File:** `web/src/moviesApi.ts:1250-1276`
**Change:** `StreamHealth` and `fetchStreamHealth`, whole:
```ts
export interface StreamHealth {
  host: string;
  days: number;
  since: string;
  first_logged_at: string | null;
  totals: Record<string, HealthFigures>;
  by_source: HealthSource[];
  failures: HealthFailure[];
  recent: HealthPlay[];
  unhandled: HealthUnhandled[];
  /** Soak plays measured on a line shared with the stream on screen, left out of everything above. */
  shared_line: number;
}

/** How stream plays went on this machine in the last `days` days. Throws ApiError `direct_stream_off`. */
export async function fetchStreamHealth(days: number, signal?: AbortSignal): Promise<StreamHealth> {
  const v = await getJson<Partial<StreamHealth>>(`/api/stream/health?days=${days}`, signal);
  return {
    host: v.host ?? '',
    days: v.days ?? days,
    since: v.since ?? '',
    first_logged_at: v.first_logged_at ?? null,
    totals: v.totals ?? {},
    by_source: list(v.by_source),
    failures: list(v.failures),
    recent: list(v.recent),
    unhandled: list(v.unhandled),
    shared_line: typeof v.shared_line === 'number' ? v.shared_line : 0,
  };
}
```

**File:** `web/src/components/movies/HealthPage.tsx`

7a. In `endedText` (line 107-127), add a case before `default:`:
```tsx
    case 'yielded':
      return 'gave the line to the stream on screen';
```

7b. After `percent` (line 87), add:
```tsx
/** The period line's note on the soak plays left out: "2 soak plays on a shared line not counted". */
export function sharedText(n: number): string {
  return `${n} soak ${n === 1 ? 'play' : 'plays'} on a shared line not counted`;
}
```

7c. Replace lines 324-330 (from `const since` through the closing `</span>` of `hp-period`) with:
```tsx
  const since = health?.first_logged_at ?? null;
  const shared = health !== null && health.days === days ? health.shared_line : 0;
  return (
    <section className="hp mv-content" aria-label="Stream health">
      <div className="cp-head">
        <span className="cp-total" data-testid="hp-period">
          Last {days} days{since === null ? ' · nothing logged yet' : ` · logged since ${relativeDate(since, now, true)}`}
          {shared > 0 ? ` · ${sharedText(shared)}` : ''}
        </span>
```
**Impact:** with no shared-line row (every machine today) the page renders exactly as before, so `docs/guide/img/movies/health.png` (a real-library picture) stays true and is not retaken. The next `npm run docs:shots -- --live movies` the owner runs for other reasons picks it up.

### Step 8: Guide and feature map
**File:** `docs/guide/movies.md:797` (after the "Latest plays" bullet, before "With nothing logged")
**Code:**
```markdown
- **Soak plays on a shared line.** A soak play measured while a stream was on screen shared the line with
  it, so how it went says nothing about its torrent: it is in no figure, not in Latest plays and not in
  Could not be played, and the line at the top says how many were left out (`2 soak plays on a shared line
  not counted`). A soak play on a line of its own counts as any play.
```

**File:** `.claude/skills/verify-notesd/features/movies.md:38-49` (the Stream health entry)
**Change:** after `` `cloud_failure`/`torrent_failure`. `` insert:
```markdown
  `shared_line` counts the period's soak plays measured while a stream was on screen; those rows are in no figure,
  not in `recent` and not in `unhandled`, and the page's period line says `N soak plays on a shared line not counted`
  (soak-screen phase 2's Proof, J2).
```

### Step 9: Tests
**9a. `tests/helpers/playLogRows.ts:30`** — in `row()`, after `ended: null,` add `shared_line: false,`.

**9b. `tests/helpers/memoryPlayLog.ts:44-58`** — the object `reattach` returns gains two keys after `refreshes`:
```ts
      refreshes: row.refreshes ?? 0,
      soak: row.soak ?? false,
      sharedLine: row.sharedLine ?? false,
```

**9c. `tests/unit/directStream/playLog/log.test.ts`** — inside `describe('the play log', …)`, after the `site` test (line 69), add:
```ts
  it('a soak ask\'s row says so, answered or failed; any other ask\'s says not', async () => {
    const t = setup();
    const soakAsk: PlayAsk = { ...t.ask('torrent'), soak: true };
    const session = t.store.create(FILM, SOURCE, []);
    t.log.answered(soakAsk, session);
    t.log.failed({ ...t.ask('torrent'), soak: true }, new DirectStreamError('no_source', 'No torrent could stream it.', { attempts: [] }));
    t.log.failed(t.ask('torrent'), new DirectStreamError('no_source', 'No torrent could stream it.', { attempts: [] }));
    await t.log.settled();
    expect(t.repo.rows.map((r) => [r.outcome, r.soak, r.sharedLine])).toEqual([
      ['no_picture', true, false],
      ['failed', true, false],
      ['failed', false, false],
    ]);
  });

  it('a soak play on a shared line is marked for good, and can end as yielded', async () => {
    const t = setup();
    const first = t.store.create(FILM, SOURCE, []);
    t.log.answered({ ...t.ask('torrent'), soak: true, sharedLine: true }, first);
    const second = t.store.create(FILM, SOURCE, []);
    t.log.answered({ ...t.ask('torrent'), soak: true }, second);
    await t.log.settled();
    expect(t.repo.bySession(first.id)).toMatchObject({ soak: true, sharedLine: true });
    expect(t.repo.bySession(second.id)).toMatchObject({ soak: true, sharedLine: false });
    t.log.shared(second.id);
    await t.log.settled();
    expect(t.repo.bySession(second.id)).toMatchObject({ sharedLine: true });
    t.log.report(second.id, { stats: stats('loadAAAA', 5_000), over: null, quiet: false });
    t.log.ended(second, 'yielded');
    await t.log.settled();
    expect(t.repo.bySession(second.id)).toMatchObject({ soak: true, sharedLine: true, outcome: 'played', ended: 'yielded' });
  });

  it('a shared line is never written on a play that is no soak play, nor on a session with no open play', async () => {
    const t = setup();
    const session = t.play();
    t.log.failed({ ...t.ask(), sharedLine: true }, new Error('boom'));
    await t.log.settled();
    const writes = t.repo.writes;
    t.log.shared(session.id);
    t.log.shared('no-such-session');
    await t.log.settled();
    expect(t.repo.writes).toBe(writes);
    expect(t.repo.rows.map((r) => [r.soak, r.sharedLine])).toEqual([
      [false, false],
      [false, false],
    ]);
    expect(t.logged).toEqual([]);
  });
```
Inside `describe('a play carried on after a restart', …)` add (it builds its own restart; the `restarted()` helper's play is not a soak play):
```ts
    it('a carried-on soak play keeps its marks, and can still be marked shared', async () => {
      const t = setup();
      const before = t.store.create(FILM, SOURCE, []);
      t.log.answered({ ...t.ask('torrent'), soak: true }, before);
      await t.log.settled();
      t.advance(60_000);
      const log = new PlayLog({ repo: t.repo, host: 'host-a', now: t.clock, log: (line) => void t.logged.push(line) });
      expect(await log.closeLeftOpen()).toBe(1);
      const after = new SessionStore(t.clock).create(FILM, SOURCE, []);
      log.carriedOn(FILM, before.id, after);
      log.shared(after.id);
      await log.settled();
      expect(t.repo.bySession(after.id)).toMatchObject({ soak: true, sharedLine: true, ended: null });
    });
```
(`PlayAsk` and `DirectStreamError` are already imported at the top of the file.)

**9d. `tests/unit/directStream/playLogHealth.test.ts`** — inside `describe('the Health answer', …)` add:
```ts
  it('leaves soak plays measured on a shared line out of every figure and of the latest plays, and counts them', () => {
    const plain = build(SEED, UNHANDLED);
    const shared = [
      row({ id: 90, asked_at: ago(5), asked: 'torrent', channel: 'torrent', torrent_index: 'apibay', height: 480, first_frame_ms: 60_000, played_ms: 60_000, stalls: 9, stalled_ms: 50_000, ended: 'yielded', shared_line: true }),
      row({ id: 91, asked_at: ago(6), asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_source', shared_line: true }),
    ];
    const mixed = build([...shared, ...SEED], UNHANDLED);
    expect(plain.shared_line).toBe(0);
    expect(mixed.shared_line).toBe(2);
    expect({ ...mixed, shared_line: 0 }).toEqual(plain);
  });
```
(`row` is added to the import from `../../helpers/playLogRows.js` if the file does not already import it; it does, per line 3.)

**9e. `tests/unit/mcp.streamHealthTool.test.ts`** — inside the describe, add:
```ts
  it('route and tool both count the shared-line rows and leave them out', async () => {
    const reader = readerOf([{ ...SEED[1]!, id: 99, shared_line: true }, ...SEED]);
    const route = await body(await streamHealthRoutes(deps, { reader }).request('/api/stream/health'));
    const tool = json(await (await connect(reader)).call({}));
    expect(route.shared_line).toBe(1);
    expect(tool.shared_line).toBe(1);
    expect(route.totals.all.asks).toBe(SEED.length);
    const tools = await (await connect(reader)).list();
    expect(tools.find((t) => t.name === 'direct_stream_health')?.description).toContain('shared_line');
  });
```

**9f. `web/src/components/movies/HealthPage.test.tsx`** — in `seeded()` add `shared_line: 0,` after `unhandled: [...]`; in `empty` add `shared_line: 0`; import `sharedText` beside `endedText`. Add:
```tsx
  it('says how many soak plays on a shared line were not counted, and nothing when there were none', async () => {
    answer = (days) => ({ ...seeded(days), shared_line: 2 });
    render(<HealthPage onOpen={() => {}} />);
    await screen.findByTestId('hp-channel-Torrents');
    expect(screen.getByTestId('hp-period').textContent).toContain('2 soak plays on a shared line not counted');
    cleanup();
    answer = seeded;
    render(<HealthPage onOpen={() => {}} />);
    await screen.findByTestId('hp-channel-Torrents');
    expect(screen.getByTestId('hp-period').textContent).not.toContain('shared line');
    expect(sharedText(1)).toBe('1 soak play on a shared line not counted');
  });
```
and in `'words outcome words as what was missing'` (line 153) or beside the `replaced` assertion at line 168 add:
```tsx
    expect(endedText({ ...seeded(7).recent[1]!, ended: 'yielded' })).toBe('gave the line to the stream on screen');
```

**9g. `tests/integration/directStream.playLog.int.test.ts`** — imports: add
```ts
import { PlayLog } from '../../src/directStream/playLog/log.js';
import { SessionStore } from '../../src/directStream/sessions.js';
import type { ResolvedSource } from '../../src/directStream/types.js';
```
In the first `describe('PlayLogRepo', …)` add:
```ts
  it('keeps the soak and shared-line marks, ends a play as yielded, and never puts a play that is no soak play on a shared line', async () => {
    const repo = new PlayLogRepo(db);
    const id = await repo.insert({ ...base, asked: 'torrent', outcome: 'no_picture', session: SID, channel: 'torrent', soak: true }, AT);
    await repo.update('host-a', id, { outcome: 'played', sharedLine: true, ended: 'yielded', endedAt: AT }, AT);
    expect(await repo.bySession('host-a', SID)).toMatchObject({ soak: true, sharedLine: true, ended: 'yielded' });
    const plain = await repo.insert({ ...base, outcome: 'failed', failure: 'no_source' }, AT);
    expect((await db.select().from(streamPlayLog)).find((r) => r.id === plain)).toMatchObject({ soak: false, sharedLine: false });
    expect(await pgCode(repo.insert({ ...base, outcome: 'failed', failure: 'no_source', sharedLine: true }, AT))).toBe('23514');
  });
```
After that describe, add a new one (R2.6 on the real writer and the real database):
```ts
describe('PlayLog over the real table (soak asks)', () => {
  const SOURCE: ResolvedSource = {
    provider: 'Torrent', embed_url: 'https://embed.example/e/1', manifest_url: 'https://up.example/hls/master.m3u8', manifest_kind: 'hls',
    headers: { referer: null, origin: null, user_agent: null }, subtitles: [], best_height: 1080, en_subtitle: false, took_s: 1,
  };

  it('writes soak = true on the row of a soak ask answered with a session and of one that failed', async () => {
    const clock = (): Date => AT;
    const log = new PlayLog({ repo: new PlayLogRepo(db), host: 'host-a', now: clock, sweepEveryMs: 0 });
    const session = new SessionStore(clock).create({ kind: 'movie', tmdbId: 550 }, SOURCE, []);
    log.answered({ at: AT, via: 'play', ref: { kind: 'movie', tmdbId: 550 }, asked: 'torrent', soak: true }, session);
    log.failed({ at: AT, via: 'play', ref: { kind: 'movie', tmdbId: 551 }, asked: 'torrent', soak: true }, new Error('no torrent'));
    log.failed({ at: AT, via: 'play', ref: { kind: 'movie', tmdbId: 552 }, asked: 'torrent' }, new Error('no torrent'));
    await log.settled();
    const rows = (await db.select().from(streamPlayLog)).sort((a, b) => a.tmdbId - b.tmdbId);
    expect(rows.map((r) => [r.tmdbId, r.outcome, r.soak, r.sharedLine])).toEqual([
      [550, 'no_picture', true, false],
      [551, 'failed', true, false],
      [552, 'failed', false, false],
    ]);
  });
});
```
In `describe('PlayLogRepo.reattach …')`, change the `toEqual` of `back` (line 80) to include `soak: false, sharedLine: false`, and add:
```ts
  it('answers the reopened row\'s marks', async () => {
    const repo = new PlayLogRepo(db);
    await repo.insert({ ...base, asked: 'torrent', outcome: 'played', session: SID, channel: 'torrent', soak: true, sharedLine: true }, AT);
    expect(await repo.closeLeftOpen('host-a', LATER)).toBe(1);
    expect(await repo.reattach('host-a', { ...film, was: SID, closedSince: LATER }, NEW, follow, LATER)).toMatchObject({ soak: true, sharedLine: true });
  });
```

**9h. `tests/integration/streamPlayLog.health.int.test.ts`** — widen the seeding helper's value type (line 19) to `Record<string, string | number | boolean | null>`, and add:
```ts
  it('leaves rows measured on a shared line out of the figures, the latest plays and the could-not-be-played list, and counts them', async () => {
    // Film B played 60 min ago; a shared-line failure after that must not list it.
    await log({ ...base, host: HERE, asked_at: ago(20), tmdb_id: 990002, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_source', soak: true, shared_line: true });
    // A shared-line play of the listed series must not end its listing.
    await log({ ...base, host: HERE, asked_at: ago(15), kind: 'tv', tmdb_id: 990003, season: 1, episode: 2, asked: 'torrent', outcome: 'played', session: 's-shared', channel: 'torrent', torrent_index: 'apibay', played_ms: 30_000, stalls: 7, stalled_ms: 40_000, soak: true, shared_line: true, ended: 'yielded', ended_at: ago(14) });
    // A soak play on a line of its own counts as any play.
    await log({ ...base, host: HERE, asked_at: ago(10), tmdb_id: 990001, asked: 'torrent', outcome: 'played', session: 's-own', channel: 'torrent', torrent_index: 'apibay', height: 1080, first_frame_ms: 4000, played_ms: 60_000, soak: true, ended: 'closed', ended_at: ago(9) });
    const a = await readHealth(repo, HERE, 7, NOW);
    expect(a.shared_line).toBe(2);
    expect(a.totals.all).toMatchObject({ asks: 6, played: 4, failed: 2 });
    expect(a.recent).toHaveLength(6);
    expect(a.recent.some((p) => p.ended === 'yielded')).toBe(false);
    expect(a.unhandled.map((u) => [u.title, u.asks])).toEqual([['Health Series', 2]]);
  });
```

**9i. `tests/integration/moviesTransfer.int.test.ts:101-105`** — the played row is seeded as a soak row on a shared line:
```ts
  await run(
    db,
    `insert into stream_play_log (host, asked_at, via, kind, tmdb_id, outcome, session, channel, info_hash, soak, shared_line) values ('pc', '2026-03-01T00:00:00Z', 'play', 'movie', 1, 'played', 'sess-1', 'torrent', $1, true, true)`,
    [HASH_A],
  )
```
and the assertion at line 185 becomes:
```ts
    expect(await rows(gpd, `select host, outcome, soak, shared_line from stream_play_log order by asked_at`)).toEqual([
      { host: 'pc', outcome: 'played', soak: true, shared_line: true },
      { host: 'pc', outcome: 'failed', soak: false, shared_line: false },
    ])
```

## Principles applied

- Make illegal states unrepresentable: a shared line only means something for a soak play, so the schema gets `stream_play_log_shared_line_check` (`soak or not shared_line`) and `PlayLog` writes `shared_line` only on a soak tally (`marksOf`, `patchOf`, `shared()`), instead of every reader having to ask "but was it a soak?".
- Laziness protocol: `healthRows` keeps one query and returns `shared_line`; `buildHealth` filters and counts in one place, rather than a second count query. `moviesTransfer.ts` is left unchanged because its column-list merge already handles new columns; only its test is extended.
- Test behavior, not implementation: the health unit test asserts the answer with shared rows equals the answer without them (plus the count), and R2.6 is proven by `PlayLog` writing into the real table, not by asserting on a mocked repo.
- Prove it works: Proof runs the migration on a throwaway daemon's own database and drives the real route, MCP tool and page over seeded rows.

## Verification

**Build:** `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run typecheck`
**Tests:** `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm test && npm run test:int`
**Proof:** the real table written by the real `PlayLog`, and the throwaway daemon's health route, MCP tool and page over seeded rows.
- Harness: `.claude/skills/verify-notesd` (`V=.claude/skills/verify-notesd/scripts/verify.sh`, run from the worktree)
- Feature-map entries: `.claude/skills/verify-notesd/features/movies.md` (Stream health)
- Journeys:
  - **J1** · traces R2.6 — `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run test:int -- tests/integration/directStream.playLog.int.test.ts -t "soak"`, then `$V up --direct-stream` (note `RUN`) and `$V sql $RUN "select column_name, data_type, column_default, is_nullable from information_schema.columns where table_name = 'stream_play_log' and column_name in ('soak', 'shared_line') order by 1"` → passes when vitest reports the tests `writes soak = true on the row of a soak ask answered with a session and of one that failed` and `keeps the soak and shared-line marks, ends a play as yielded, …` passed (rows `[550,'no_picture',true,false]`, `[551,'failed',true,false]`, `[552,'failed',false,false]`), and the sql evidence lists `shared_line | boolean | false | NO` and `soak | boolean | false | NO` (migration 0049 applied by a daemon start).
  - **J2** · traces R5.4 — on a `$V up --web --direct-stream` run: `H=$($V api $RUN GET /api/stream/health | tail -n +3 | jq -r .host)`; seed three rows with `$V exec $RUN "insert into stream_play_log (host, asked_at, via, kind, tmdb_id, asked, outcome, session, channel, torrent_index, played_ms, soak, ended, ended_at) values ('$H', now() - interval '50 minutes', 'play', 'movie', 990101, 'torrent', 'played', 'j2-own', 'torrent', 'apibay', 60000, true, 'closed', now() - interval '49 minutes')"`, `$V exec $RUN "insert into stream_play_log (host, asked_at, via, kind, tmdb_id, asked, outcome, failure, torrent_failure, soak, shared_line) values ('$H', now() - interval '20 minutes', 'play', 'movie', 990101, 'torrent', 'failed', 'no_source', 'no_source', true, true)"`, `$V exec $RUN "insert into stream_play_log (host, asked_at, via, kind, tmdb_id, asked, outcome, session, channel, torrent_index, played_ms, stalls, stalled_ms, soak, shared_line, ended, ended_at) values ('$H', now() - interval '10 minutes', 'play', 'movie', 990102, 'torrent', 'played', 'j2-shared', 'torrent', 'apibay', 30000, 7, 40000, true, true, 'yielded', now() - interval '9 minutes')"`; then `$V api $RUN GET '/api/stream/health?days=7' | tail -n +3 | jq -c '{s: .shared_line, asks: .totals.all.asks, sph: .totals.all.stalls_per_hour, un: [.unhandled[].tmdb_id], ended: [.recent[].ended]}'`, `$V mcp $RUN direct_stream_health '{"days":7}' | grep -oE '"shared_line": ?[0-9]+'`, and `$V ui $RUN <scratchpad>/health-shared.mjs` with `export default async ({ page, base, shot, log }) => { await page.goto(base + '/movies/health'); await page.getByTestId('hp-period').getByText('2 soak plays on a shared line not counted', { exact: false }).waitFor(); await shot('health-shared-line'); log('period line counts the 2 shared-line soak plays'); }` → passes when the route prints `{"s":2,"asks":1,"sph":0,"un":[],"ended":["closed"]}` (the shared failure did not list 990101, the shared play's 7 stalls are in no figure, the yielded play is not in recent), the MCP output contains `"shared_line": 2` (or `"shared_line":2`), and the ui step finishes without throwing with the screenshot showing the period line.
- Neighbor check: the health view without soak rows and the movie transfer — `npx vitest run tests/unit/directStream/playLogHealth.test.ts tests/unit/mcp.streamHealthTool.test.ts tests/unit/directStream/playLogService.test.ts tests/unit/directStream/positionRoute.test.ts tests/unit/directStream/playLog/ web/src/components/movies/HealthPage.test.tsx tests/unit/docs/reference.test.ts` and `npm run test:int -- tests/integration/streamPlayLog.health.int.test.ts tests/integration/moviesTransfer.int.test.ts` → every pre-existing test passes unchanged in its assertions (only fixtures gained `shared_line: 0/false` and the reattach `toEqual` gained the two marks).
- Cost: none (no LLM turns, no network).
**Exit criteria:** migration 0049 applies on a fresh daemon; a soak `PlayAsk` writes `soak = true` on answered and failed rows; `shared()` and `sharedLine` write `shared_line = true` only on soak rows; `ended('yielded')` passes the check; the health route, tool and page leave `shared_line` rows out and report `shared_line`; `npm run typecheck`, `npm test`, `npm run test:int` and `npm run docs:check` pass.

## Handoffs

- Phase 3: set `soak: true` on the `PlayAsk` of a soak play in `DirectStreamService.begin` (and on any other ask a soak play makes). R2.6 end to end through `POST /api/stream/play` is traced there.
- Phase 5: set `ask.sharedLine = true` before the ask's row is written when a stream was on screen or being started since the ask began; call `playLog.shared(session.id)` for an open soak session when that becomes true later (both `PlayLogSink` and `PlayLogFeed` have it); call `playLog.ended(session, 'yielded')` on the yield. A `shared()` on a non-soak session is a no-op by design.
- Phase 6: describe `soak`, `shared_line` and `yielded` in `docs/guide/streaming.md` ("The play log"), and that the health view leaves shared-line rows out; the `movies.md` guide's Stream health bullet is done here.
- Not retaken: `docs/guide/img/movies/health.png` (real-library picture). The page is unchanged while no row is on a shared line, which is true on every machine until phase 5 lands; the owner's next `npm run docs:shots -- --live movies` will show the line when it applies.

## Rollback

Revert this phase's commit. The migration only adds two defaulted columns and two checks: reverting the code leaves
them harmless (inserts get the defaults; `yielded` is never written). To remove them by hand:
`alter table stream_play_log drop constraint stream_play_log_shared_line_check, drop column soak, drop column shared_line;`
then re-add `stream_play_log_ended_check` without `'yielded'` (only after no row is `yielded`), and drop
`0049_stream_play_log_soak` from `drizzle/` and `drizzle/meta/_journal.json` together.
