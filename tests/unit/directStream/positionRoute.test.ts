import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { ScreenWatch } from '../../../src/directStream/screenWatch.js';
import { streamPositionRoutes } from '../../../src/http/directStreamApi.js';
import type { StreamLive } from '../../../src/movies/streamLive.js';
import type { MovieStreamsSource } from '../../../src/movies/streams.js';

const HEADERS = { origin: 'http://localhost', 'content-type': 'application/json' };
const SESSION = { id: 'S'.repeat(32), ref: { kind: 'movie' as const, tmdbId: 550 }, source: { provider: 'Alpha' }, torrent: null };

describe('the position route', () => {
  it('a database that does not answer is a clean 503 the page reports past, with one log line', async () => {
    const logged: string[] = [];
    const movies = {
      host: 'host-a',
      tmdb: null,
      events: { changed: () => undefined },
      repo: {
        titleById: async () => {
          throw new Error('connect ECONNREFUSED 127.0.0.1:55437');
        },
      },
    } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route('/', streamPositionRoutes({ movies, directStream: { session: () => SESSION } }, { log: (line) => void logged.push(line) }));
    const res = await app.request(`/api/stream/sessions/${SESSION.id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ position_s: 600, duration_s: 7200 }) });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ error: 'store_failed', message: 'The position could not be stored now; the next report is tried again.' });
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
    expect(logged).toEqual([`[notesd] direct stream: the position of session SSSSSS was not stored: connect ECONNREFUSED 127.0.0.1:55437`]);
  });

  it('tells the service whether the film plays, so a move a check behind the play asked for waits for a playing report', async () => {
    const heard: Array<{ paused: boolean; over: boolean }> = [];
    const movies = { host: 'host-a', tmdb: null, events: { changed: () => undefined }, repo: { titleById: async () => { throw new Error('down'); } } } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route('/', streamPositionRoutes({ movies, directStream: { session: () => SESSION, reported: (_id, r) => void heard.push(r) } }, { log: () => undefined }));
    const post = (body: unknown) => app.request(`/api/stream/sessions/${SESSION.id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
    await post({ position_s: 600, paused: true, beat: true });
    await post({ position_s: 605 });
    await post({ position_s: 610, closed: true });
    expect(heard).toEqual([{ paused: true, over: false }, { paused: false, over: false }, { paused: false, over: true }]);
  });

  it('feeds the play log: the page counters read once, how the play ended, and a quiet beat for the stream on screen', async () => {
    const heard: Array<{ id: string; page: unknown }> = [];
    const replaced: string[] = [];
    const playLog = { report: (id: string, page: unknown) => void heard.push({ id, page }), replaced: (id: string) => void replaced.push(id) };
    const live = { has: () => true, current: () => ({ session_id: SESSION.id, title_id: 'movie-550', duration: 7200 }), report: () => undefined, end: () => undefined } as unknown as StreamLive;
    const movies = { host: 'host-a', tmdb: null, events: { changed: () => undefined }, repo: { titleById: async () => { throw new Error('down'); } } } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route('/', streamPositionRoutes({ movies, directStream: { session: () => SESSION }, live, playLog: playLog as never }, { log: () => undefined }));
    const post = (body: unknown) => app.request(`/api/stream/sessions/${SESSION.id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
    const stats = { load: 'loadAAAA1', first_frame_ms: 1200.4, played_ms: 10000, stalls: 1, stalled_ms: 2000, waits: 0, waited_ms: 0, errors: 0 };
    await post({ position_s: 10, stats });
    await post({ position_s: 10, stats: { ...stats, load: 'x' } });
    await post({ position_s: 10, paused: true, beat: true, stats });
    await post({ position_s: 20, ended: true });
    await post({ position_s: 20, closed: true });
    expect(heard.map((h) => h.page)).toEqual([
      { stats: { load: 'loadAAAA1', firstFrameMs: 1200, playedMs: 10000, stalls: 1, stalledMs: 2000, waits: 0, waitedMs: 0, errors: 0 }, over: null, quiet: false },
      { stats: null, over: null, quiet: false },
      { stats: { load: 'loadAAAA1', firstFrameMs: 1200, playedMs: 10000, stalls: 1, stalledMs: 2000, waits: 0, waitedMs: 0, errors: 0 }, over: null, quiet: true },
      { stats: null, over: 'finished', quiet: false },
      { stats: null, over: 'closed', quiet: false },
    ]);
    expect(replaced).toEqual([]);
  });

  it('a report from another session while one is on screen tells the log that one was replaced', async () => {
    const replaced: string[] = [];
    const playLog = { report: () => undefined, replaced: (id: string) => void replaced.push(id) };
    const OTHER = 'O'.repeat(32);
    const live = { has: () => false, current: () => ({ session_id: OTHER, title_id: 'movie-550', duration: 7200 }), report: () => undefined, end: () => undefined } as unknown as StreamLive;
    const movies = { host: 'host-a', tmdb: null, events: { changed: () => undefined }, repo: { titleById: async () => { throw new Error('down'); } } } as unknown as MovieStreamsSource;
    const app = new Hono();
    app.route('/', streamPositionRoutes({ movies, directStream: { session: () => SESSION }, live, playLog: playLog as never }, { log: () => undefined }));
    const res = await app.request(`/api/stream/sessions/${SESSION.id}/position`, { method: 'POST', headers: HEADERS, body: JSON.stringify({ position_s: 5 }) });
    expect(res.status).toBe(503);
    expect(replaced).toEqual([OTHER]);
  });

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
});
