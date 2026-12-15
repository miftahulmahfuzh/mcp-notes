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
    // The job writes its provider files before it calls the runner: polled, not timed.
    await vi.waitFor(() => expect(t.calls).toEqual(['resolve 101']));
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
    // The borrow's job writes its provider files before it calls the runner: polled, not timed.
    await vi.waitFor(() => expect(t.calls).toEqual(['resolve 202']));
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
