> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/PLAN.md` phase 4. Source: `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/phase-4.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 4: The owner's play goes first

**Plan set:** `SOAK_SCREEN_PLAN.md`
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Satisfies:** R3: the owner's play goes first. A play the owner asks for runs ahead of a soak's work in the streaming Chrome's queue.
**Criteria:** R3.2, R3.3
**Depends on:** Phase 3
**Difficulty:** NORMAL
**Package:** `src/directStream`

---

## Goal

The streaming Chrome's queue (`DirectStreamService.serial`) gets two priorities. A soak session's subtitle borrow (the only work a soak play still puts on that queue once phase 3 has moved its open to `soakChain`) waits at `low`. Every resolve and open the owner asks for runs before it, in the order it was asked. While a non-soak stream is on screen or an owner's play is being started, a soak session's borrow tier is not asked at all. It is recorded as a `skipped` attempt that says why. Non-soak plays, their subtitle chains and every existing `serial()` caller behave exactly as before.

## Interface Contract

**Deletes:** the private field `DirectStreamService.chain` (`src/directStream/service.ts:515`). The priority queue in Step 1 replaces it.
**Renames:** none
**Creates:**
- `type SerialPriority = 'normal' | 'low'` (module-private, `src/directStream/service.ts`)
- `DirectStreamService.screenBusy(): boolean` (public, `src/directStream/service.ts`)
- `DirectStreamServiceOptions.screenBusy?: () => boolean` and `DirectStreamWiring.screenBusy?: () => boolean` (`src/directStream/service.ts`)
- `SOAK_SCREEN_BUSY` (exported string, `src/directStream/torrent/subtitles/borrow.ts`)
- `BorrowTierDeps.screenBusy?: () => boolean` (`borrow.ts`), `SubtitleTierDeps.screenBusy?: () => boolean` (`chain.ts`)
- `SubtitleContext.soak: boolean` (required, `chain.ts`), `PlayFacts.soak: boolean` (required, `torrent/source/types.ts`), `TorrentResolveOptions.soak?: boolean` (`torrent/source/types.ts`)
- test file `tests/unit/directStream/ownerFirst.test.ts`

**Signature changes:**
- `private serial<T>(job)` -> `private serial<T>(job: () => Promise<T>, priority: SerialPriority = 'normal')`
- `runResolve(ref, { only?, deadlineS?, skip?, known? })` -> `runResolve(ref, { only?, deadlineS?, skip?, known?, low? })`
- `resolve(input, { resumeS?, deadlineS?, only?, vet?, waiting?, skip? })` -> the same plus `low?: boolean`
- `private resolveSource(ref, deadlineS?, skip = [], only?)` -> `private resolveSource(ref, deadlineS?, skip = [], only?, priority: SerialPriority = 'normal')`
- `subtitleText(input, { deadlineS?, outside? })` -> `subtitleText(input, { deadlineS?, outside?, low? })`
- `SubtitleLender = (ref, { deadlineS })` -> `(ref, { deadlineS: number; low?: boolean })`
- `TorrentSource.next(ref, torrent, audioLang)` -> `next(ref, torrent, audioLang, options: { soak?: boolean } = {})`; the same for `next()` in `torrent/source/resolve.ts`
- `TorrentSource.fromDisk(ref, { audioLang, resumeS? })` -> `fromDisk(ref, { audioLang, resumeS?, soak? })`; the same for `fromDisk()` in `torrent/source/disk.ts`
- `private diskSession(ref, resumeS)` -> `private diskSession(ref, resumeS, soak = false)` (`src/directStream/service.ts`); `playDirect`'s torrent line passes `options.screen === 'soak'`. No other private signature changes: `torrentSession` and `magnetSession` read `track?.soak` (phase 3's `PlayTrack.soak`).

**Requires (from earlier phases):**
- Phase 3 (C3): `DirectStreamService.play/playWithin(input, { …, screen?: 'soak' | null })`. `DirectStreamServiceOptions.soakScreen?: boolean`. `StreamSession.screen: 'main' | 'soak'`.
- Phase 3: the soak open goes through `runner(['open', pageUrl, '--screen', 'soak'])` on `soakChain`, never `serial()`.
- Phase 3: `PlayTrack.soak?: boolean`, set (as `PlayInFlight.soak`) by `begin` and handed down as `track` through `playNow` → `playDirect` → `torrentAgain` → `lastTorrentOrIndexes` → `torrentSession` / `magnetSession` (a pasted magnet: `playDirect` → `magnetSession`). So inside `torrentSession` and `magnetSession` a soak play is `track?.soak === true`. Phase 3 sets `session.screen = 'soak'` only after the session exists, and leaves `diskSession(ref, resumeS)` without a track: this phase adds its `soak` parameter.
- Phase 3: `playDirect`'s torrent line is `else if (namesTorrent(only)) session = (await this.diskSession(ref, resumeS)) ?? (await this.torrentAgain(ref, resumeS, track));` and a soak play is always a named torrent or a magnet (`checkSoak`).
- Phase 3: `starting()` leaves soak plays out. The position route never calls `streamLive.report` for a soak session, so `streamLive.current()` is never a soak session.

**Leaves alone (owned by others):**
- `claude/streaming/*` (Phase 1)
- `src/directStream/playLog/*` (Phase 2)
- `playBody`, the position route, `StreamSession.screen`, `soakChain`, `starting()`, `torrentsOnScreen()` (Phase 3)
- `src/directStream/screenWatch.ts`, WARP (`torrentWarp.ts`, `throughWarp`), the yield (Phase 5). Phase 5 replaces this phase's `screenBusy` wiring in `start.ts` with `screenWatch.busy`.
- `docs/guide/streaming.md`, `CLAUDE.md`, the verify-notesd feature map (Phase 6)

## Files

| File | Action | What changes |
|---|---|---|
| `src/directStream/service.ts` | modify | `serial` becomes a two-priority queue (`:515`, `:2565`); `low` carried from `subtitleText` (`:1951`) through `resolve` (`:645`), `resolveSource` (`:2309`) to `runResolve` (`:2075`); `screenBusy` option (`:311`), public method, wiring field (`:2575`) and builder (`:2637`); `soak` (read from phase 3's `track?.soak`) passed to the torrent source in `torrentSession` (`:1113`, `:1132`), `magnetSession` (`:1173`); `diskSession`'s new `soak` parameter (`:1192`, `:1197`) and `playDirect`'s call of it; `awayFromTorrent` (`:1715`), `nextTorrent` (`:1760`) from `session.screen` |
| `src/directStream/start.ts` | modify | `screenBusy` in the `buildDirectStreamService` wiring (`:147-164`) |
| `src/directStream/startTorrents.ts` | modify | `screenBusy` handed to `buildSubtitleTiers` beside `lend` (`:82`) |
| `src/directStream/torrent/subtitles/borrow.ts` | modify | `SubtitleLender`'s `low` (`:26`), `screenBusy` dep (`:28-39`), `SOAK_SCREEN_BUSY`, the skip and the `low` ask (`:49-66`) |
| `src/directStream/torrent/subtitles/chain.ts` | modify | `SubtitleContext.soak` (`:36-65`), `SubtitleTierDeps.screenBusy` (`:116`), passed to `borrowTier` (`:149`) |
| `src/directStream/torrent/source/types.ts` | modify | `TorrentResolveOptions.soak` (`:140-159`), `PlayFacts.soak` (`:237-243`) |
| `src/directStream/torrent/source/resolve.ts` | modify | `PlayFacts` with `soak` (`:62`); `next` takes `{ soak? }` (`:98-107`) |
| `src/directStream/torrent/source/pasted.ts` | modify | `PlayFacts` with `soak` (`:45`) |
| `src/directStream/torrent/source/kept.ts` | modify | `PlayFacts` with `soak: false` (`:113`) |
| `src/directStream/torrent/source/race.ts` | modify | subtitle context gets `soak: play.soak` (`:280`) |
| `src/directStream/torrent/source/disk.ts` | modify | `fromDisk` options `soak?` (`:24`), context `soak` (`:104`) |
| `src/directStream/torrent/source/torrentSource.ts` | modify | `next` (`:123-125`) and `fromDisk` (`:174-176`) carry the new options |
| `tests/unit/directStream/ownerFirst.test.ts` | create | R3.2 queue order and R3.3 soak borrow skip, through the real service and torrent source with an injected runner |
| `tests/unit/directStream/torrent/subtitles/borrow.test.ts` | modify | the tier's soak skip and `low` ask |
| `tests/unit/directStream/torrent/subtitles/context.ts` | modify | `REST_OF_CONTEXT` gets `soak: false` |
| `tests/unit/directStream/torrentSource.test.ts` | modify | the `runSubtitleChain` test context gets `soak: false` (`:809`) |
| `tests/unit/start/directStreamStart.test.ts` | modify | the fake service gets `starting`, plus one test of the `screenBusy` wiring |

## Implementation Steps

Line numbers are today's worktree. Phase 3 lands first and shifts `service.ts`, so find each place by the symbol named.

### Step 1: The streaming Chrome's queue gets two priorities
**File:** `src/directStream/service.ts:515` (field) and `:2565` (`serial`)
**Change:** Delete `private chain: Promise<void> = Promise.resolve();` at `:515` and put the two fields below in its place. Then replace `serial` (`:2565-2572`) with the queue below. Add the type alias near the other module-level types, after `PLAY_OUTCOMES_MAX` (`:299`).

Rules:
- A `low` job starts only when no `normal` job is waiting.
- `normal` jobs keep their order.
- A running job is never interrupted.
- A job that rejects (or throws synchronously) settles its own promise and the next job starts. This matches today's `.then(() => undefined, () => undefined)`.
- As today, a job never runs synchronously inside `serial()`: it starts in a microtask.

**Code:**
```ts
/** A job's place in the streaming Chrome's queue (serial): `low` waits while any `normal` job waits. */
type SerialPriority = 'normal' | 'low';
```
```ts
  /** The jobs waiting for the streaming Chrome, in the order they were asked (serial). */
  private readonly serialWaiting: { priority: SerialPriority; start: () => void }[] = [];
  /** True while a job of serial() runs: one at a time through the one streaming Chrome. */
  private serialRunning = false;
```
```ts
  /**
   * Runs `job` when the streaming Chrome is free: one job at a time, never interrupted. `normal` jobs (every resolve
   * and open the owner asks for) run in the order they were asked; a `low` job (a soak session's subtitle borrow)
   * starts only when no `normal` job waits. A job that fails holds nothing up.
   */
  private serial<T>(job: () => Promise<T>, priority: SerialPriority = 'normal'): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.serialWaiting.push({
        priority,
        start: () => {
          void Promise.resolve()
            .then(job)
            .then(resolve, reject)
            .finally(() => {
              this.serialRunning = false;
              this.nextSerial();
            });
        },
      });
      this.nextSerial();
    });
  }

  /** Starts the next waiting job when none runs: the first `normal` one, else the first `low` one. */
  private nextSerial(): void {
    if (this.serialRunning) return;
    const normal = this.serialWaiting.findIndex((j) => j.priority === 'normal');
    const [next] = this.serialWaiting.splice(normal >= 0 ? normal : 0, 1);
    if (next === undefined) return;
    this.serialRunning = true;
    next.start();
  }
```
**Impact:** Today's callers (`openPage` `:1371`, `runResolve` `:2078`) pass no priority, so they are `normal` and keep their FIFO order. Nothing else reads `chain`. Check with `grep -n "this.chain" src/directStream/service.ts`, which must print nothing. Phase 3's `soakChain` field (right after `chain`) and its `soakQueue` stay as they are: they are the soak Chrome's queue, not this one.

**Accepted limit (reconciled, recorded in the plan index's Decisions):** a `low` job whose caller gave up (the borrow
tier's `withTimeout` fired while it still waited) is not taken out of the queue; it runs later. It is not removed
because the lender has no abort seam down to `serial()` (it would take a signal through `subtitleText`, `resolve`,
`resolveSource` and `runResolve`), and a stale job cannot simply be failed at its start without going through
`resolveSource`'s `recordResolve` hook, which writes the title's cloud evidence. Its bound: it starts only when no
`normal` job waits (so it never delays an owner's job already queued), one `low` job runs at a time, and the resolve it
runs carries `--deadline-s` of at most `BORROW_DEADLINE_S` (45 s): an owner's job asked while it runs waits at most that
one resolve. Its answer is dropped (nobody awaits it), and the borrowed file it may shelve is the subtitle the soak
torrent would have used.

### Step 2: `low` from `subtitleText` down to `runResolve`'s queue call
**File:** `src/directStream/service.ts`: `subtitleText` (`:1951`), `resolve` (`:645`), `resolveSource` (`:2309`), `runResolve` (`:2075`)
**Change:** Thread a `low` flag through the four functions. Only `subtitleText`'s callers set it (the soak borrow, Step 4). `vet` resolves (plays) never take it.

`subtitleText`: replace the signature line and its first line (`:1951-1952`):
```ts
  async subtitleText(input: StreamRefInput, options: { deadlineS?: number; outside?: boolean; low?: boolean } = {}): Promise<{ provider: string; label: string; vtt: string; attempts: ResolveAttempt[] }> {
    // `low`: a soak session's borrow, which waits in the streaming Chrome's queue while any owner's resolve or open waits.
    const session = await this.resolve(input, { ...(options.deadlineS === undefined ? {} : { deadlineS: options.deadlineS }), ...(options.low === true ? { low: true } : {}) });
```
The rest of `subtitleText` is unchanged. In its doc comment, after the sentence ending "`deadlineS` becomes the resolver's `--deadline-s`.", add: "`low` puts the resolve behind every owner's job in the streaming Chrome's queue (a soak session's borrow)."

`resolve` (`:645-670`), the whole method:
```ts
  async resolve(input: StreamRefInput, options: { resumeS?: number | null; deadlineS?: number; only?: string; vet?: boolean; waiting?: boolean; skip?: readonly string[]; low?: boolean } = {}): Promise<StreamSession> {
    const ref = toStreamRef(input);
    const left = options.skip ?? [];
    // Something is about to be watched or kept: not of a title that is not out yet.
    if (options.vet === true) await this.refuseUnreleased(ref);
    // `vet`: something is about to be watched or kept (a play, a cache), so the stream is looked at (picture.ts,
    // audioLang.ts). Not for a provider the owner named, and not for a resolve that only reads a subtitle.
    // `waiting`: somebody waits for the player page, so the checks get CHECK_HEAD_MS and finish behind the play.
    // `low`: only a resolve that reads a subtitle for a soak play (subtitleText): it waits behind every owner's job.
    const vet = options.vet === true && options.only === undefined;
    const headMs = options.waiting === true ? (this.opts.checkHeadMs ?? CHECK_HEAD_MS) : null;
    const { out, late } = vet
      ? await this.vetted(ref, left, (skip, later) => (later ? this.resolveQuietly(ref, skip) : this.resolveSource(ref, options.deadlineS, skip)), headMs)
      : { out: await this.resolveSource(ref, options.deadlineS, left, options.only, options.low === true ? 'low' : 'normal'), late: null };
    const resumeS = await this.startAt(ref, options.resumeS ?? null);
    const session = this.sessions.create(ref, out.source, out.attempts, resumeS, await this.audioLang(ref));
    safeRecord(this.evidence, sessionRecord(session, 'created', null));
    // Checks that outlasted the head: what they said takes the place of `checks: running behind the play` in the session's attempts.
    if (late !== null) {
      const provider = out.source.provider;
      void late.then((done) => {
        session.attempts = session.attempts.map((a) => (a.detail.includes(CHECKS_PENDING) ? { ...a, detail: a.detail.replace(CHECKS_PENDING, done.said) } : a));
        if (done.bad) this.rejectedBehind(session, provider, done);
      });
    }
    return session;
  }
```
If phase 3 changed `resolve`, keep its changes. Phase 4 adds only the `low?: boolean` option, the `low` comment line and the fifth argument of `resolveSource`.

`resolveSource` (`:2308-2321`), the whole method:
```ts
  /** runResolve, then the recordResolve hook, then a typed failure. `priority`: its place in the streaming Chrome's queue (serial). */
  private async resolveSource(ref: StreamRef, deadlineS?: number, skip: readonly string[] = [], only?: string, priority: SerialPriority = 'normal'): Promise<ResolvedOutput> {
    const out = await this.runResolve(ref, { ...(deadlineS === undefined ? {} : { deadlineS }), skip, ...(only === undefined ? {} : { only }), ...(priority === 'low' ? { low: true } : {}) });
    await this.recordResolve(ref, out);
    if (out.ok) return out;
    if (out.error === 'no_source') {
      throw new DirectStreamError('no_source', `No provider could stream ${refLabel(ref)}.`, { attempts: out.attempts });
    }
    throw new DirectStreamError('resolve_failed', out.detail === '' ? `The resolve could not run: ${out.error}.` : out.detail, {
      reason: out.error,
      attempts: out.attempts,
    });
  }
```

`runResolve` (`:2075-2125`), the whole method. Two lines change: the options type gains `low?: boolean`, and the `serial` call gets the priority as its second argument.
```ts
  async runResolve(ref: StreamRef, options: { only?: string; deadlineS?: number; skip?: readonly string[]; known?: boolean; low?: boolean } = {}): Promise<ResolveOutput> {
    const audioLang = await this.audioLang(ref);
    const anime = await this.animeRef(ref);
    return this.serial(async () => {
      const providers = await this.repo.providers();
      const health = await this.repo.healthFor(this.host);
      const healthJson = healthMap(health);
      for (const [name, delivery] of await this.delivery()) {
        healthJson[name] = { ...(healthJson[name] ?? NO_HEALTH), delivery: delivery.verdict };
      }
      const skip = (options.skip ?? []).filter((name) => name !== '' && !name.includes(','));
      const dir = await mkdtemp(path.join(tmpdir(), 'notesd-direct-'));
      let out: ResolveOutput;
      try {
        const providersFile = path.join(dir, 'providers.json');
        const healthFile = path.join(dir, 'health.json');
        await writeFile(providersFile, JSON.stringify(providers.map(providerSeedJson)));
        await writeFile(healthFile, JSON.stringify(healthJson));
        const args = [
          'resolve',
          ref.kind,
          String(ref.tmdbId),
          ...(ref.kind === 'tv' ? [String(ref.season), String(ref.episode)] : []),
          ...(options.only !== undefined ? ['--only', options.only] : []),
          ...(skip.length > 0 ? ['--skip', skip.join(',')] : []),
          ...(typeof this.opts.firstProvider === 'string' && options.only === undefined ? ['--first', this.opts.firstProvider] : []),
          ...(options.deadlineS !== undefined ? ['--deadline-s', String(Math.max(1, Math.floor(options.deadlineS)))] : []),
          ...(audioLang !== null ? ['--audio-lang', audioLang] : []),
          ...(anime !== null ? ['--anime', `${anime.id}:${anime.episode}`] : []),
          '--providers',
          providersFile,
          '--health',
          healthFile,
        ];
        try {
          out = parseResolveOutput(await this.runner(args));
        } catch (err) {
          const reason = err instanceof DirectStreamError ? (err.reason ?? 'bad_output') : 'script_failed';
          out = { ok: false, source: null, error: reason, detail: messageOf(err), attempts: [] };
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      await this.recordHealth(ref, out, new Set(providers.map((p) => p.name)), options.known === true);
      this.log(
        out.ok
          ? `[notesd] direct stream: ${refLabel(ref)} resolved by ${out.source.provider} (${out.source.manifest_kind}${out.source.best_height === null ? '' : `, ${out.source.best_height}p`}) after ${out.attempts.length} tries`
          : `[notesd] direct stream: ${refLabel(ref)} did not resolve: ${out.error}${out.detail === '' ? '' : ` (${out.detail})`}`,
      );
      return out;
    }, options.low === true ? 'low' : 'normal');
  }
```
In its doc comment, add: "`low`: a soak session's subtitle borrow, which waits in the streaming Chrome's queue while any owner's job waits (serial)."
**Impact:** No existing caller passes `low`, so every resolve is `normal` as before.

### Step 3: `screenBusy`: the option, the public reading, the wiring field
**File:** `src/directStream/service.ts`: `DirectStreamServiceOptions` (`:311-371`), class body (next to `starting`, `:730`), `DirectStreamWiring` (`:2575-2603`), `buildDirectStreamService` (`:2615-2648`)
**Change:**

In `DirectStreamServiceOptions`, after `playLog?: PlayLogSink | null;` (`:370`):
```ts
  /**
   * True while a stream other than a soak play is on screen or an owner's play is being started: a soak session's
   * subtitle borrow is then not asked (torrent/subtitles/borrow.ts). Unset: never busy.
   */
  screenBusy?: () => boolean;
```

In the class, right after the `starting()` method:
```ts
  /** True while a stream other than a soak play is on screen or an owner's play is being started (`screenBusy`); false without it. */
  screenBusy(): boolean {
    return this.opts.screenBusy?.() === true;
  }
```

In `DirectStreamWiring`, after `playLog?: PlayLogSink | null;` (`:2602`):
```ts
  /** True while a stream other than a soak play is on screen or an owner's play is being started; unset: never. */
  screenBusy?: () => boolean;
```

In `buildDirectStreamService`'s `new DirectStreamService({ … })` literal, after `playLog: wiring.playLog ?? null,` (`:2638`):
```ts
    screenBusy: wiring.screenBusy,
```
**Impact:** Nothing reads it yet. Step 6 wires it and Step 4 reads it.

### Step 4: The borrow tier: skipped for a soak play while the screen is busy, otherwise asked `low`
**File:** `src/directStream/torrent/subtitles/borrow.ts:26-67`
**Change:** Replace everything from `export type SubtitleLender` to the end of the file with the code below. The two constants and `BorrowedSubtitle` above it stay.
**Code:**
```ts
/**
 * DirectStreamService.subtitleText as the tier calls it. `low`: a soak play's borrow, which waits in the streaming
 * Chrome's queue behind every owner's job. Throws `no_source`, `resolve_failed`, `no_subtitle`.
 */
export type SubtitleLender = (ref: StreamRef, options: { deadlineS: number; low?: boolean }) => Promise<BorrowedSubtitle>;

/** The `skipped` attempt's reason when a soak play's borrow is not asked. */
export const SOAK_SCREEN_BUSY = "a stream is on screen or the owner's play is being started: a soak play borrows no subtitle through the streaming Chrome";

export interface BorrowTierDeps {
  /** Read at play time: the service is built after the tiers. Null: no direct streaming. */
  lend: () => SubtitleLender | null;
  shelf: SubtitleShelf;
  deadlineS?: number;
  graceMs?: number;
  /**
   * Phase 8 sets it when the Whisper tier is on: then a title whose original language is English skips the borrow
   * (Whisper measured 5 minutes of audio in 2.5 s, and a borrowed file may be out of step with the torrent's cut).
   */
  whisperCovers?: boolean;
  /**
   * DirectStreamService.screenBusy, read when the tier is reached: while true, a soak play's borrow is skipped
   * (SOAK_SCREEN_BUSY). Unset: never busy. An owner's play is never skipped for it.
   */
  screenBusy?: () => boolean;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no subtitle within ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export function borrowTier(deps: BorrowTierDeps): SubtitleTier {
  return {
    name: 'borrow',
    blocks: true,
    skip: (ctx) => {
      if (deps.whisperCovers === true && ctx.audioLang === 'en') return 'Whisper transcribes English audio, and a borrowed subtitle may be out of step with the torrent';
      if (ctx.soak && deps.screenBusy?.() === true) return SOAK_SCREEN_BUSY;
      return null;
    },
    async find(ctx): Promise<CacheSubtitleView[]> {
      if (ctx.cloudTried) return [];
      const lend = deps.lend();
      if (lend === null) return [];
      // Within the chain's shared budget (ctx.deadline): the resolver's deadline and the read after it both fit in it.
      const leftMs = Math.max(0, ctx.deadline - Date.now());
      const deadlineS = Math.max(1, Math.min(deps.deadlineS ?? BORROW_DEADLINE_S, Math.floor(leftMs / 1000) - 5));
      // A soak play's borrow waits in the streaming Chrome's queue behind every owner's resolve and open.
      const got = await withTimeout(lend(ctx.ref, ctx.soak ? { deadlineS, low: true } : { deadlineS }), Math.min(deadlineS * 1000 + (deps.graceMs ?? BORROW_GRACE_MS), leftMs));
      // An HLS subtitle track arrives as its segments joined, each with its own WEBVTT header: one header is kept.
      const vtt = vttFromText(joinVtt(got.vtt.split(/\n+(?=WEBVTT)/)));
      if (vtt === null) throw new Error(`${got.provider}'s English subtitle holds no cue`);
      return [await deps.shelf.save(ctx.infoHash, 'borrow.vtt', vtt, { lang: 'en', label: `English (${got.provider})` })];
    },
  };
}
```
**Impact:** For a non-soak context the skip and the ask are the same as before: `{ deadlineS }`, with no `low` key.

### Step 5: `soak` in the subtitle context and the tier deps
**File:** `src/directStream/torrent/subtitles/chain.ts`
**Change:**
- In `SubtitleContext` (`:36-65`), after `cloudTried: boolean;` (`:58`):
```ts
  /** The play is a soak play (the soak screen): its borrow waits behind every owner's job and is skipped while the screen is busy. */
  soak: boolean;
```
- In `SubtitleTierDeps` (`:105-127`), after the `lend` field (`:116`):
```ts
  /** DirectStreamService.screenBusy, read when the borrow tier is reached; unset: never busy. */
  screenBusy?: () => boolean;
```
- In `buildSubtitleTiers`, replace the borrow line (`:149`):
```ts
    borrowTier({ lend: deps.lend, shelf, whisperCovers: deps.whisper != null, screenBusy: deps.screenBusy }),
```
**Impact:** `soak` is required, so every builder of a `SubtitleContext` sets it: `race.ts` and `disk.ts` (Step 7), and the test fixtures (Step 10). `npm run typecheck` finds any that were missed.

### Step 6: Wiring
**File:** `src/directStream/start.ts:147-164`
**Change:** In the `buildDirectStreamService` wiring literal, after `playLog,` (`:163`):
```ts
    // A soak play's subtitle borrow keeps out of the streaming Chrome while the owner watches a stream or starts a
    // play. Neither reader counts a soak play (phase 3). Phase 5 replaces this with ScreenWatch.busy.
    screenBusy: () => streamLive?.current() != null || (directStream?.starting(null).length ?? 0) > 0,
```

**File:** `src/directStream/startTorrents.ts:81-82`
**Change:** Keep the `lend` line as it is: it already hands the lender's options, now `{ deadlineS, low? }`, straight to `subtitleText`. Add after it:
```ts
          // The borrow of a soak play is skipped while a stream is on screen or the owner's play is being started.
          screenBusy: () => directStream?.screenBusy() ?? false,
```
**Impact:** Neither reader has side effects beyond `starting()`'s pruning of finished entries, which `playingNow` already relies on (`startExtras.ts:22`).

### Step 7: `soak` through the torrent source
**Files:** `src/directStream/torrent/source/{types,resolve,pasted,kept,race,disk,torrentSource}.ts`
**Change:**

`types.ts`. In `TorrentResolveOptions` (`:140-159`), after `cloudTried?: boolean;`:
```ts
  /** A soak play (the soak screen): its subtitle borrow waits behind every owner's job and is skipped while the screen is busy. Unset: the owner's play. */
  soak?: boolean;
```
Replace `PlayFacts` (`:237-243`) with:
```ts
/** What one play knows besides the candidate: the same for every torrent it tries. */
export interface PlayFacts {
  audioLang: string | null;
  /** Null: the title has none; the subtitle services are then asked by what else they take (Wyzie: the TMDB id). */
  imdbId: string | null;
  resumeS: number | null;
  cloudTried: boolean;
  /** A soak play: handed to the subtitle chain (SubtitleContext.soak). */
  soak: boolean;
}
```

`resolve.ts:62`:
```ts
  const play: PlayFacts = { audioLang: options.audioLang, imdbId: options.imdbId, resumeS: options.resumeS ?? null, cloudTried: options.cloudTried === true, soak: options.soak === true };
```
`resolve.ts:97-107`. Replace `next` with:
```ts
/** The shuffle button: the session's remaining candidates, in their order, without asking the indexes again. Torrents that failed this title lately are left out. `soak`: the session is a soak play. */
export async function next(ctx: SourceContext, ref: StreamRef, torrent: SessionTorrent, audioLang: string | null, options: { soak?: boolean } = {}): Promise<TorrentResolve> {
  const key = refKey(ref);
  const failed = ctx.failures.remembered(key);
  const marked = await ctx.ears.leftOutByMarks(audioLang);
  const candidates = torrent.candidates.filter((c) => !failed.has(c.infoHash.toLowerCase()) && !marked.has(c.infoHash.toLowerCase()));
  if (torrent.query === null || candidates.length === 0) return { ok: false, error: 'no_source', attempts: [] };
  const play: PlayFacts = { audioLang, imdbId: torrent.imdbId, resumeS: null, cloudTried: false, soak: options.soak === true };
  // A torrent the shuffle tried and could not play is left out of the title's next plays too.
  return tryCandidates(ctx, ref, torrent.query, candidates, play, ctx.now() + TORRENT_DEADLINE_MS, undefined, (c, lasting, why) => ctx.failures.remember(key, c.infoHash, lasting, why ?? null));
}
```

`pasted.ts:45`:
```ts
  const play: PlayFacts = { audioLang: options.audioLang, imdbId: options.imdbId, resumeS: options.resumeS ?? null, cloudTried: false, soak: options.soak === true };
```

`kept.ts:113` (a download the owner asked for, never a soak play):
```ts
  const play: PlayFacts = { audioLang: options.audioLang, imdbId: options.imdbId, resumeS: null, cloudTried: false, soak: false };
```

`race.ts:279-280`. In `finish`'s `subtitles.start(torrent, { … })` context literal, after `cloudTried: play.cloudTried,`:
```ts
        soak: play.soak,
```

`disk.ts:21-25`. The `fromDisk` signature:
```ts
export async function fromDisk(
  ctx: SourceContext,
  ref: StreamRef,
  options: { audioLang: string | null; resumeS?: number | null; soak?: boolean },
): Promise<{ torrent: SessionTorrent; source: ResolvedSource; attempts: ResolveAttempt[] } | null> {
```
`disk.ts:104`. In the context literal, after `cloudTried: false,`:
```ts
      soak: options.soak === true,
```

`torrentSource.ts:122-125`:
```ts
  /** resolve.ts: the shuffle button, the session's remaining candidates without asking the indexes again. `soak`: the session is a soak play. */
  async next(ref: StreamRef, torrent: SessionTorrent, audioLang: string | null, options: { soak?: boolean } = {}): Promise<TorrentResolve> {
    return next(this.ctx, ref, torrent, audioLang, options);
  }
```
`torrentSource.ts:174-176`:
```ts
  async fromDisk(ref: StreamRef, options: { audioLang: string | null; resumeS?: number | null; soak?: boolean }): Promise<{ torrent: SessionTorrent; source: ResolvedSource; attempts: ResolveAttempt[] } | null> {
    return fromDisk(this.ctx, ref, options);
  }
```
**Impact:** `torrentFor` (`service.ts:1738`) passes `cloudTried: true`, so the borrow asks nothing there and it needs no `soak`. Fakes of `TorrentSource` in tests keep working, because the new parameters are optional.

### Step 8: The service tells the torrent source a soak play is a soak play
**File:** `src/directStream/service.ts`: `playDirect` (phase 3's version), `torrentSession` (`:1101`), `magnetSession` (`:1164`), `diskSession` (`:1191`), `awayFromTorrent` (`:1715`), `nextTorrent` (`:1760`)
**Change:** the one threading of the set (reconciled): a soak play is known inside the play by its `track`. Phase 3's `begin` hands its `PlayInFlight` (with `soak: true` for a soak play) down as `track`, and `PlayTrack` has `soak?: boolean`. So `torrentSession` and `magnetSession` read `const soak = track?.soak === true;` and gain no parameter; `torrentAgain` and `lastTorrentOrIndexes` already pass `track` and are not edited. `diskSession` has no track: it gains a trailing `soak = false` parameter, and `playDirect` passes it. A live session (`awayFromTorrent`, `nextTorrent`) reads phase 3's `session.screen`. Owner calls (`sessionFor`, `cloudSession`'s fall-through `:1091`, `continueSession` `:1884-1887`, which phase 3 never lets a soak page reach) pass a track without `soak`, or no track, and keep today's options.

Phase 3 left these functions as they are today (it edits only `playDirect` among them); quote below is today's code plus this phase's lines.

In `playDirect` (phase 3's version, Step 5h of `phase-3.md`), replace its torrent line:
```ts
    else if (namesTorrent(only)) session = (await this.diskSession(ref, resumeS)) ?? (await this.torrentAgain(ref, resumeS, track));
```
with:
```ts
    // A soak play's replay from disk tells its subtitle chain so (its borrow waits behind the owner's jobs).
    else if (namesTorrent(only)) session = (await this.diskSession(ref, resumeS, options.screen === 'soak')) ?? (await this.torrentAgain(ref, resumeS, track));
```

In `torrentSession`, add after `const startS = await this.startAt(ref, resumeS);`:
```ts
    // A soak play (phase 3's PlayTrack.soak): its subtitle borrow waits behind the owner's jobs, and is skipped while the screen is busy.
    const soak = track?.soak === true;
```
In `magnetSession`, the same line after its `const startS = await this.startAt(ref, resumeS);`.

In `torrentSession`, the `search` closure's options (`:1113-1128`):
```ts
    const search = (): Promise<TorrentResolve> =>
      source.resolve(ref, {
        audioLang,
        imdbId,
        names,
        resumeS: startS,
        cloudTried: cloud !== null && cloud.code === 'no_source',
        // A soak play's subtitle borrow waits behind the owner's jobs, and is skipped while the screen is busy.
        ...(soak ? { soak: true } : {}),
        ...(track === null
          ? {}
          : {
              progress: (p) => {
                track.stage = p.stage;
                track.attempts = [...before, ...p.attempts];
              },
            }),
      });
```
In `torrentSession`'s `ask` closure, the `playMagnet` options (`:1132-1139`):
```ts
      const last = await source.playMagnet(ref, {
        magnet: thenTorrent,
        audioLang,
        imdbId,
        names,
        resumeS: startS,
        ...(soak ? { soak: true } : {}),
        ...(track === null ? {} : { progress: (p) => { track.stage = p.stage; track.attempts = [...before, ...found.attempts, ...p.attempts]; } }),
      });
```
In `magnetSession`, the `ask` closure (`:1172-1181`):
```ts
    const ask = (): Promise<TorrentResolve> =>
      source.playMagnet(ref, {
        magnet,
        pasted,
        audioLang,
        imdbId,
        names,
        resumeS: startS,
        ...(soak ? { soak: true } : {}),
        ...(track === null ? {} : { progress: (p) => { track.stage = p.stage; track.attempts = [...p.attempts]; } }),
      });
```
`diskSession` (`:1191-1197`): the signature and its `fromDisk` call:
```ts
  private async diskSession(ref: StreamRef, resumeS: number | null, soak = false): Promise<StreamSession | null> {
```
```ts
    const disk = await source.fromDisk(ref, { audioLang, resumeS: startS, ...(soak ? { soak: true } : {}) });
```
Its other callers (`sessionFor` `:1003`, `continueSession` `:1884`) pass no third argument.
In `awayFromTorrent` (`:1715`) and `nextTorrent` (`:1760`), which run on a live session (phase 3's `StreamSession.screen`):
```ts
      let out = await source.next(ref, torrent, session.audioLang, session.screen === 'soak' ? { soak: true } : {});
```
```ts
    const out = source === null ? null : await source.next(session.ref, torrent, session.audioLang, session.screen === 'soak' ? { soak: true } : {});
```
**Impact:** An owner's play passes exactly the options it passed before. The spread adds no key.

### Step 9: Tests for R3.2 and R3.3 through the real service
**File:** `tests/unit/directStream/ownerFirst.test.ts` (create)
**Change:** The real `DirectStreamService` and `TorrentSource` with an injected runner (gated per call), swarm, finder and probe. No Chrome, no network, no clock that decides anything. `vi.waitFor` only polls for a state.
**Code:**
```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectStreamRepo } from '../../../src/directStream/repo.js';
import { DirectStreamService, type PlayResult } from '../../../src/directStream/service.js';
import { parseRelease, type TorrentCandidate } from '../../../src/directStream/torrent/find/index.js';
import type { MediaProbe } from '../../../src/directStream/torrent/probe.js';
import { borrowTier, SOAK_SCREEN_BUSY, type SubtitleLender } from '../../../src/directStream/torrent/subtitles/borrow.js';
import { SubtitleShelf } from '../../../src/directStream/torrent/subtitles/disk.js';
import { TorrentSource, type FindAnswer, type TorrentSwarm } from '../../../src/directStream/torrent/source.js';

const A = { kind: 'movie' as const, tmdbId: 101 };
const B = { kind: 'movie' as const, tmdbId: 202 };
const C = { kind: 'movie' as const, tmdbId: 303 };
const h = (n: number): string => n.toString(16).padStart(40, '0');
const MP4: MediaProbe = { container: 'mov,mp4,m4a,3gp,3g2,mj2', video: { codec: 'h264', height: 1080 }, audio: [{ codec: 'aac', lang: 'spa' }], subtitles: [], durationS: 6802, direct: true };
const RESOLVED = {
  ok: true,
  source: { provider: 'Alpha', manifest_url: 'https://up.example/hls/master.m3u8', manifest_kind: 'hls', subtitles: [], best_height: 1080 },
  attempts: [{ provider: 'Alpha', outcome: 'resolved', took_s: 1, detail: '' }],
};
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOne.\n';

const candidate = (infoHash: string, name: string): TorrentCandidate => ({
  infoHash, name, fileName: null, fileIdx: null, seeds: 16, sizeBytes: 2_244_598_101, index: 'torrentio', listedBy: ['torrentio'], site: null, trackers: [], scoped: false, release: parseRelease(name),
});

function gate(): { open: () => void; wait: Promise<void> } {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

interface Setup {
  /** The n-th runner call (resolve or open) waits for holds[n]; a call with none answers at once. */
  holds?: Promise<void>[];
  /** The first read of the provider registry throws: that resolve fails inside the queue. */
  providersFail?: boolean;
  screenBusy?: () => boolean;
  /** The borrow tier's lender; unset: torrent plays have no subtitle tier. */
  lend?: SubtitleLender;
  /** Where the borrow keeps its file. */
  dir?: string;
}

/** `calls` records each runner call in the order the streaming Chrome's queue ran it: `resolve <tmdb id>`, `open`, `open soak`. */
function setup(o: Setup = {}) {
  const calls: string[] = [];
  let failProviders = o.providersFail === true;
  const swarm: TorrentSwarm = {
    open: async (pick) => ({ infoHash: pick.infoHash, files: [{ index: 0, path: 'Film.mp4', name: 'Film.mp4', length: 2_244_598_101 }] }),
    use: () => undefined,
    release: () => undefined,
    find: async () => null,
    filePath: () => null,
    localUrl: (infoHash, index) => `/api/stream/torrent/${infoHash}/f/${index}`,
    setDuration: () => undefined,
  };
  const answer: FindAnswer = {
    candidates: [candidate(h(1), 'Film 2022 1080p WEBRip')],
    indexes: [{ index: 'torrentio', outcome: 'ok', detail: '1 listed', took_s: 0.1, listed: 1 }],
    excluded: [],
    lastResort: [],
  };
  const box: { svc: DirectStreamService | null } = { svc: null };
  const lend = o.lend;
  // Wired as startTorrents.ts wires it: the lender and the screen read through the service at play time.
  const tiers = lend === undefined ? [] : [borrowTier({ lend: () => lend, shelf: new SubtitleShelf(o.dir ?? tmpdir()), screenBusy: () => box.svc?.screenBusy() ?? false })];
  // The play waits for the whole chain (it ends at once here), so its answer holds the `Subtitles: borrow` attempt.
  const torrent = new TorrentSource({ swarm, find: async () => answer, probe: async () => MP4, tiers, subtitleHeadMs: 5_000, localBase: () => 'http://127.0.0.1:4321', log: () => undefined });
  const svc = new DirectStreamService({
    repo: {
      providers: async () => {
        if (failProviders) {
          failProviders = false;
          throw new Error('the registry could not be read');
        }
        return [];
      },
      healthFor: async () => [],
      recordAttempts: async () => undefined,
    } as unknown as DirectStreamRepo,
    runner: async (args: string[]) => {
      const n = calls.length;
      calls.push(args[0] === 'resolve' ? `resolve ${args[2]}` : args.includes('soak') ? 'open soak' : 'open');
      await o.holds?.[n];
      return args[0] === 'open' ? { ok: true } : RESOLVED;
    },
    host: 'host-a',
    seedFile: 'unused.json',
    pageBase: () => 'http://localhost:4321',
    hooks: { originalLanguage: async () => 'es', imdbId: async () => 'tt11703710', titleLabel: async () => 'Film (2022)' },
    torrent: () => torrent,
    soakScreen: true,
    ...(o.screenBusy === undefined ? {} : { screenBusy: o.screenBusy }),
    log: () => undefined,
  });
  box.svc = svc;
  return { svc, calls };
}

describe("the streaming Chrome's queue: the owner's play goes before a soak borrow (R3.2)", () => {
  it("an owner's resolve asked after a soak borrow began waiting runs before it", async () => {
    const first = gate();
    const t = setup({ holds: [first.wait] });
    const a = t.svc.resolve(A);
    await tick();
    expect(t.calls).toEqual(['resolve 101']);
    const b = t.svc.subtitleText(B, { deadlineS: 30, low: true });
    await tick();
    const c = t.svc.resolve(C);
    await tick();
    first.open();
    await a;
    await c;
    await expect(b).rejects.toMatchObject({ code: 'no_subtitle' });
    expect(t.calls).toEqual(['resolve 101', 'resolve 303', 'resolve 202']);
  });

  it("an owner's player page opens before a soak borrow that was waiting", async () => {
    const first = gate();
    const t = setup({ holds: [first.wait] });
    const a = t.svc.resolve(A);
    await tick();
    const b = t.svc.subtitleText(B, { deadlineS: 30, low: true });
    await tick();
    const play = t.svc.play(C, { provider: 'torrent' });
    // The open is in the queue once the play says so (openPage calls serial() before its first await).
    await vi.waitFor(() => expect(t.svc.starting().map((s) => s.stage)).toContain('opening the player page'));
    first.open();
    await a;
    expect(((await play) as PlayResult).page_url).toMatch(/^http:\/\/localhost:4321\/stream\//);
    await expect(b).rejects.toMatchObject({ code: 'no_subtitle' });
    expect(t.calls).toEqual(['resolve 101', 'open', 'resolve 202']);
  });

  it("a soak borrow already running is never cut short: the owner's resolve runs once it is done", async () => {
    const first = gate();
    const t = setup({ holds: [first.wait] });
    const b = t.svc.subtitleText(B, { deadlineS: 30, low: true });
    await tick();
    const c = t.svc.resolve(C);
    await tick();
    expect(t.calls).toEqual(['resolve 202']);
    first.open();
    await expect(b).rejects.toMatchObject({ code: 'no_subtitle' });
    await c;
    expect(t.calls).toEqual(['resolve 202', 'resolve 303']);
  });

  it('without a soak, every job keeps its place in the queue, as before', async () => {
    const first = gate();
    const t = setup({ holds: [first.wait] });
    const a = t.svc.resolve(A);
    await tick();
    const b = t.svc.subtitleText(B, { deadlineS: 30 });
    await tick();
    const c = t.svc.resolve(C);
    await tick();
    first.open();
    await a;
    await expect(b).rejects.toMatchObject({ code: 'no_subtitle' });
    await c;
    expect(t.calls).toEqual(['resolve 101', 'resolve 202', 'resolve 303']);
  });

  it('a job that fails inside the queue holds nothing up', async () => {
    const t = setup({ providersFail: true });
    const a = t.svc.resolve(A);
    const c = t.svc.resolve(C);
    await expect(a).rejects.toThrow('the registry could not be read');
    await c;
    expect(t.calls).toEqual(['resolve 303']);
  });
});

describe('a soak play borrows no subtitle through the streaming Chrome while the screen is busy (R3.3)', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'notesd-owner-first-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const lender = (asked: object[]): SubtitleLender => async (_ref, options) => (asked.push(options), { provider: 'Alpha', label: 'English', vtt: VTT });

  it('a soak play skips its borrow tier while a stream is on screen or an owner\'s play is being started', async () => {
    const asked: object[] = [];
    const t = setup({ lend: lender(asked), dir, screenBusy: () => true });
    const played = (await t.svc.play(C, { provider: 'torrent', screen: 'soak' })) as PlayResult;
    expect(played.attempts).toContainEqual({ provider: 'Subtitles: borrow', outcome: 'skipped', took_s: 0, detail: SOAK_SCREEN_BUSY });
    expect(asked).toEqual([]);
    // The soak open is phase 3's, on its own queue; nothing went through the streaming Chrome.
    expect(t.calls).toEqual(['open soak']);
  });

  it('with nothing on screen, a soak play asks its borrow at low priority', async () => {
    const asked: object[] = [];
    const t = setup({ lend: lender(asked), dir, screenBusy: () => false });
    const played = (await t.svc.play(C, { provider: 'torrent', screen: 'soak' })) as PlayResult;
    expect(asked).toStrictEqual([{ deadlineS: expect.any(Number), low: true }]);
    expect(played.attempts.find((a) => a.provider === 'Subtitles: borrow')?.outcome).toBe('resolved');
  });

  it("an owner's torrent play borrows exactly as before, on screen or not", async () => {
    const asked: object[] = [];
    const t = setup({ lend: lender(asked), dir, screenBusy: () => true });
    const played = (await t.svc.play(C, { provider: 'torrent' })) as PlayResult;
    expect(asked).toStrictEqual([{ deadlineS: expect.any(Number) }]);
    expect(played.attempts.find((a) => a.provider === 'Subtitles: borrow')?.outcome).toBe('resolved');
  });
});
```
**Impact:** None on production code. If phase 3's soak open answer differs from `{ ok: true }` (for example, it needs `screen: 'soak'` in the runner's answer), change the runner's `open` answer here to what phase 3's `parseOpenOutput` accepts. The fake CLI answers `{ ok: true, …, screen: 'soak' }` for it (C3).

### Step 10: Tier-level and wiring tests; fixtures gain `soak`
**File:** `tests/unit/directStream/torrent/subtitles/context.ts:4-11`
**Change:** Add `soak: false,` after `resumeS: null,` in `REST_OF_CONTEXT`.

**File:** `tests/unit/directStream/torrentSource.test.ts:809`
**Change:** In the `runSubtitleChain` describe's `ctx`, add `soak: false,` after `cloudTried: false,`.

**File:** `tests/unit/directStream/torrent/subtitles/borrow.test.ts`
**Change:** Change the import on line 5 to `import { borrowTier, SOAK_SCREEN_BUSY } from '../../../../../src/directStream/torrent/subtitles/borrow.js';`. Then append:
```ts
describe('borrowTier on a soak play (R3.3)', () => {
  const soakCtx = (): SubtitleContext => ({ ...ctx(), soak: true });

  it('is skipped while the screen is busy and asked once it is not; an owner\'s play is never skipped for it', () => {
    let busy = true;
    const tier = borrowTier({ shelf: new SubtitleShelf(dir), lend: () => null, screenBusy: () => busy });
    expect(tier.skip?.(soakCtx())).toBe(SOAK_SCREEN_BUSY);
    expect(tier.skip?.(ctx())).toBeNull();
    busy = false;
    expect(tier.skip?.(soakCtx())).toBeNull();
    expect(borrowTier({ shelf: new SubtitleShelf(dir), lend: () => null }).skip?.(soakCtx())).toBeNull();
  });

  it('asks the lender low for a soak play, and exactly as before for an owner\'s', async () => {
    const asked: object[] = [];
    const tier = borrowTier({
      shelf: new SubtitleShelf(dir),
      lend: () => async (_ref, o) => (asked.push(o), { provider: 'VidLink', label: 'English', vtt: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOne.\n' }),
    });
    await tier.find(soakCtx());
    await tier.find(ctx());
    expect(asked).toStrictEqual([{ deadlineS: 45, low: true }, { deadlineS: 45 }]);
  });
});
```

**File:** `tests/unit/start/directStreamStart.test.ts`
**Change:**
1. Change the service import (line 7) to `import type { DirectStreamService, StartingPlay, SyncSeedResult } from '../../../src/directStream/service.js';`.
2. In `fakes()`, before `const service = {`, add `const startingNow: StartingPlay[] = [];`. Add `starting: vi.fn(() => startingNow),` to the fake service object, after `evidenceSource: vi.fn(() => null),`. Add `startingNow` to the object `fakes()` returns: `return { io, order, lines, errors, service, cache, torrents, playLog, startingNow, serviceWiring: () => serviceWiring };`.
3. Append inside `describe('startDirectStreaming', …)`:
```ts
  it("screenBusy (soak borrows keep out): true while a stream is on screen or an owner's play is being started", async () => {
    const f = fakes();
    const s = await startDirectStreaming({ config: moviesOn(streamConfig()), db, movies, movieStreams: null, importPending: false, boundPort: () => null }, f.io);
    const w = f.serviceWiring()!;
    expect(w.screenBusy!()).toBe(false);
    f.startingNow.push({ kind: 'tv', tmdb_id: 95479, season: 1, episode: 2, title: 'Jujutsu Kaisen', provider: 'torrent', since: '2026-12-15T07:00:00.000Z', stage: 'asking the torrents' });
    expect(w.screenBusy!()).toBe(true);
    expect(f.service.starting).toHaveBeenCalledWith(null);
    f.startingNow.length = 0;
    expect(w.screenBusy!()).toBe(false);
    s.streamLive!.report({ sessionId: 's1', titleId: 'M-73K6', ref: { kind: 'tv', tmdbId: 95479, season: 1, episode: 2 }, provider: 'torrent', positionS: 30, durationS: 1440, paused: false });
    expect(w.screenBusy!()).toBe(true);
  });
```
**Impact:** Fixture and helper changes only. Existing assertions are unchanged.

## Principles applied

- Subtract before you add: the old `chain` promise field is deleted, not kept beside the new queue. `serial` keeps one way of ordering jobs (Step 1).
- Laziness protocol: no second queue or separate soak service. One optional `priority` argument on the existing `serial`, and one `screenBusy` closure the borrow reads through the service. Phase 5 swaps only the closure's body (Steps 1, 3, 6).
- Make illegal states unrepresentable: `SubtitleContext.soak` and `PlayFacts.soak` are required booleans, not optional ones. Every place that builds a chain context must say whether the play is a soak, and the type checker finds any that does not (Steps 5, 7, 10). The external options (`TorrentResolveOptions.soak`, `SubtitleLender`'s `low`) stay optional, so an owner's call passes exactly what it passed before (invariant 2).
- Test behavior, not implementation: the queue is proven through the public `resolve`, `subtitleText` and `play`, by the order in which the injected runner is called. Nothing reaches into private `serial` (Step 9).
- Prove it works: an owner's torrent play's borrow is checked on the throwaway daemon (neighbor check), not only in unit tests.

## Verification

**Build:** `npm run typecheck`
**Tests:** `npm test`
**Proof:** The queue order and the borrow skip are in-process, and the fake CLI answers instantly. The journeys are therefore the real `DirectStreamService` + `TorrentSource` driven through their public API with an injected, gated runner (`DirectStreamRunner`, the same seam the daemon's fake CLI fills). The order the runner is called in is the order the streaming Chrome would run them.
- Harness: `.claude/skills/verify-notesd` (neighbor check only). The R3.2/R3.3 journeys run as vitest drives of the real service, because a throwaway daemon has no slow resolver to hold the queue open.
- Feature-map entries: `.claude/skills/verify-notesd/features/direct-streaming.md` ("Torrent subtitles", for the neighbor check). Phase 6 adds the soak entry.
- Journeys:
  - **J1** · traces R3.2 — `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npx vitest run tests/unit/directStream/ownerFirst.test.ts -t "R3.2"` → passes when vitest reports 5 passed tests in the describe "the streaming Chrome's queue: the owner's play goes before a soak borrow (R3.2)", 0 failed. Among them, the runner order `['resolve 101', 'resolve 303', 'resolve 202']` (an owner's resolve queued after the waiting soak borrow ran first) and `['resolve 101', 'open', 'resolve 202']` (an owner's open ran first). Before Steps 1–2 the first two tests fail, with `['resolve 101', 'resolve 202', 'resolve 303']` and `['resolve 101', 'resolve 202', 'open']`.
  - **J2** · traces R3.3 — `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npx vitest run tests/unit/directStream/ownerFirst.test.ts tests/unit/directStream/torrent/subtitles/borrow.test.ts tests/unit/start/directStreamStart.test.ts -t "R3.3|screenBusy"` → passes when vitest reports 6 passed tests, 0 failed:
    - A soak play with the screen busy answers an attempt `{provider: 'Subtitles: borrow', outcome: 'skipped', took_s: 0, detail: SOAK_SCREEN_BUSY}` and its lender is never called.
    - With nothing on screen, its lender is called with `{deadlineS, low: true}`.
    - An owner's play's lender is called with `{deadlineS}` alone.
    - The daemon's `screenBusy` wiring is true while `starting(null)` lists a play and while `streamLive` holds a report, and false otherwise.
- Neighbor check: an owner's torrent play still borrows a cloud subtitle through the queue. `cd /home/miftah/.worktrees/mcp-notes/soak-screen && V=.claude/skills/verify-notesd/scripts/verify.sh && $V up --web --direct-stream --torrent`. Note `RUN=`, then run `.claude/skills/verify-notesd/scripts/torrent/subtitles.sh <RUN> borrow`, then `$V down <RUN>`. Passes when the transcript ends with `subtitles: PASS (borrow)`: the subtitle is `borrow.vtt`, the attempts read `service no_stream`, `borrow resolved`, with exactly one resolve.
- Cost: none (no LLM turns, no network).

**Exit criteria:** `npm run typecheck` and `npm test` pass. J1 and J2 pass. The neighbor check prints `subtitles: PASS (borrow)`. `grep -n "this.chain" src/directStream/service.ts` prints nothing.

## Handoffs

- **Phase 5:** replace Step 6's `screenBusy` closure in `src/directStream/start.ts` with `screenWatch.busy` (C5). `DirectStreamService.screenBusy()` and the borrow's reading of it stay as they are.
- **Phase 6:** describe in `docs/guide/streaming.md` ("The soak screen" and "The rules in the code") that the streaming Chrome's queue runs every owner's resolve and open before a soak session's subtitle borrow, and that a soak play's borrow tier is skipped while a stream is on screen or an owner's play is being started. Also add the rule to `CLAUDE.md` and the feature map entry. This phase changes no route, tool or environment variable, so `docs:check` is unaffected.
- **Phase 3 (settled by the reconciler):** `continueSession` never carries a soak page on (phase 3 refuses `screen: "soak"` with `unknown_session`), so its `magnetSession` / `diskSession` calls stay owner calls with today's options.
- **Phase 5:** reads the same `track?.soak === true` in `torrentSession` / `magnetSession` for its WARP freeze; this phase's `const soak = track?.soak === true;` line in each is the one phase 5 reuses.

## Rollback

Revert this phase's commit on `feature/soak-screen`. No schema, route, configuration or data change. Without it, a soak borrow joins the streaming Chrome's queue in FIFO order and is never skipped, as on main.
