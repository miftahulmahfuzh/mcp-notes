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
