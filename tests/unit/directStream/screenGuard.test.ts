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
    // The torrent is let go behind the caller (torrent/source/hands.ts), so the swarm hears it a tick later.
    await t.settled();
    expect(t.swarmCalls).toContain(`release ${h(1)}`);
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
