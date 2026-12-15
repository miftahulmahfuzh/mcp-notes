import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readHealth } from '../../src/directStream/playLog/health.js';
import { PlayLogRepo } from '../../src/directStream/playLog/repo.js';
import { movieEpisodes } from '../../src/db/schema.js';
import { truncateAll } from './setup.js';
import { createApiHarness, type ApiHarness } from './helpers/api-harness.js';
import { seedTitle, truncateMovies } from './helpers/moviesPlaySeed.js';

const HERE = 'health-host-a';
const OTHER = 'health-host-b';
const NOW = new Date('2026-11-27T12:00:00Z');
const ago = (min: number): string => new Date(NOW.getTime() - min * 60_000).toISOString();

let h: ApiHarness;
let repo: PlayLogRepo;

/** One play log row through raw SQL: the test seeds by the contract's column names, never through phase 1's writer. */
async function log(r: Record<string, string | number | boolean | null>): Promise<void> {
  const cols = Object.keys(r);
  await h.deps.db.execute(sql`insert into stream_play_log (${sql.raw(cols.join(', '))}) values (${sql.join(cols.map((c) => sql`${r[c]}`), sql`, `)})`);
}

const base = { via: 'play', kind: 'movie' } as const;

beforeAll(async () => {
  h = await createApiHarness();
  repo = new PlayLogRepo(h.deps.db);
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.deps.db);
  await truncateMovies(h.deps.db);
  // truncateAll already empties stream_play_log (phase 1 put it at the head of its list).
  await seedTitle(h.deps.db, { id: 'movie-990001', kind: 'movie', tmdbId: 990001, title: 'Health Film A' });
  await seedTitle(h.deps.db, { id: 'movie-990002', kind: 'movie', tmdbId: 990002, title: 'Health Film B' });
  await seedTitle(h.deps.db, { id: 'tv-990003', kind: 'tv', tmdbId: 990003, title: 'Health Series' });
  await h.deps.db.insert(movieEpisodes).values({ titleId: 'tv-990003', season: 1, episode: 2, name: 'Two' });
  await log({ ...base, host: HERE, asked_at: ago(120), tmdb_id: 990001, asked: 'torrent', outcome: 'played', session: 's1', channel: 'torrent', torrent_index: 'apibay', height: 1080, resolve_ms: 8000, first_frame_ms: 3000, played_ms: 1_800_000, stalls: 2, stalled_ms: 6000, ended: 'finished', ended_at: ago(85) });
  await log({ ...base, host: HERE, asked_at: ago(60), tmdb_id: 990002, asked: 'torrent', outcome: 'played', session: 's2', channel: 'torrent', torrent_index: 'apibay', height: 720, resolve_ms: 12_000, first_frame_ms: 5000, played_ms: 60_000, ended: 'closed', ended_at: ago(58) });
  await log({ ...base, host: HERE, asked_at: ago(180), tmdb_id: 990001, outcome: 'played', session: 's3', channel: 'cloud', provider_first: 'VidFast', height: 1080, resolve_ms: 20_000, first_frame_ms: 2000, played_ms: 1_740_000, stalls: 1, stalled_ms: 2000, ended: 'closed', ended_at: ago(150) });
  // A row with `ended` carries `ended_at` (phase 1's stream_play_log_ended_check).
  await log({ ...base, host: HERE, asked_at: ago(30), kind: 'tv', tmdb_id: 990003, season: 1, episode: 2, outcome: 'failed', failure: 'no_source', cloud_failure: 'no_stream', torrent_failure: 'no_source', resolve_ms: 30_000 });
  await log({ ...base, host: HERE, asked_at: ago(300), tmdb_id: 990002, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_source', resolve_ms: 25_000 });
  // Twenty days ago: outside the 7-day period, inside "all time" for the unhandled list.
  await log({ ...base, host: HERE, asked_at: ago(20 * 1440), kind: 'tv', tmdb_id: 990003, season: 1, episode: 2, outcome: 'failed', failure: 'bot_check', cloud_failure: 'bot_check' });
  // Another host's rows are never read.
  await log({ ...base, host: OTHER, asked_at: ago(10), tmdb_id: 990001, outcome: 'failed', failure: 'no_source', torrent_failure: 'no_source' });
});

describe('PlayLogRepo health reads', () => {
  it('reads this host\'s period newest first, with names and movie ids', async () => {
    const rows = await repo.healthRows(HERE, new Date(ago(7 * 1440)));
    expect(rows.map((r) => [r.title, r.outcome])).toEqual([
      ['Health Series', 'failed'],
      ['Health Film B', 'played'],
      ['Health Film A', 'played'],
      ['Health Film A', 'played'],
      ['Health Film B', 'failed'],
    ]);
    expect(rows[0]!.movie_id).toMatch(/^M-[0-9A-Z]{4}$/);
    expect(rows[1]!.movie_id).toMatch(/^M-[0-9A-Z]{4}$/);
    expect(rows[0]!.asked_at).toBeInstanceOf(Date);
    expect(await repo.firstAskedAt(HERE)).toEqual(new Date(ago(20 * 1440)));
    expect(await repo.firstAskedAt('nobody')).toBeNull();
  });

  it('lists a film or episode that failed and has not played since, over all time, with what each channel last said', async () => {
    const un = await repo.unhandled(HERE, 200);
    expect(un).toHaveLength(1);
    expect(un[0]).toMatchObject({ title: 'Health Series', kind: 'tv', tmdb_id: 990003, season: 1, episode: 2, asks: 2, last_asked_at: ago(30), cloud_failure: 'no_stream', torrent_failure: 'no_source' });
    expect(un[0]!.movie_id).toMatch(/^M-[0-9A-Z]{4}$/);
    // Film B failed at 300 min and played at 60 min: handled. Once the series plays, it leaves the list.
    await log({ ...base, host: HERE, asked_at: ago(5), kind: 'tv', tmdb_id: 990003, season: 1, episode: 2, outcome: 'played', session: 's9', channel: 'torrent', torrent_index: 'apibay' });
    expect(await repo.unhandled(HERE, 200)).toEqual([]);
  });

  it('a channel\'s word is never one from before the title last played', async () => {
    // Film A played on the cloud at 180 min; a cloud failure before that, then a torrent-only failure after it.
    await log({ ...base, host: HERE, asked_at: ago(400), tmdb_id: 990001, asked: 'cloud', outcome: 'failed', failure: 'no_source', cloud_failure: 'no_stream' });
    await log({ ...base, host: HERE, asked_at: ago(20), tmdb_id: 990001, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_source' });
    const a = (await repo.unhandled(HERE, 200)).find((u) => u.tmdb_id === 990001);
    expect(a).toMatchObject({ asks: 1, cloud_failure: null, torrent_failure: 'no_source' });
  });

  it('a channel whose last answer was a player that never showed the film says no picture, not "not asked"', async () => {
    // Live rows 17-18 (Far Away S1E1): a torrent miss, then a cloud ask whose player never showed a frame.
    await log({ ...base, host: HERE, asked_at: ago(11), kind: 'tv', tmdb_id: 990006, season: 1, episode: 1, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_stream' });
    await log({ ...base, host: HERE, asked_at: ago(10), kind: 'tv', tmdb_id: 990006, season: 1, episode: 1, asked: 'cloud', outcome: 'no_picture', session: 's-blank', channel: 'cloud', provider_first: 'HyperLink' });
    // A torrent no-picture BEFORE a later torrent failure: the newer failure's word wins.
    await log({ ...base, host: HERE, asked_at: ago(9), kind: 'tv', tmdb_id: 990007, season: 1, episode: 1, asked: 'torrent', outcome: 'no_picture', session: 's-blank-2', channel: 'torrent', torrent_index: 'apibay' });
    await log({ ...base, host: HERE, asked_at: ago(8), kind: 'tv', tmdb_id: 990007, season: 1, episode: 1, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_stream' });
    const un = await repo.unhandled(HERE, 200);
    expect(un.find((u) => u.tmdb_id === 990006)).toMatchObject({ asks: 1, cloud_failure: 'no_picture', torrent_failure: 'no_stream' });
    expect(un.find((u) => u.tmdb_id === 990007)).toMatchObject({ asks: 1, cloud_failure: null, torrent_failure: 'no_stream' });
    // A no-picture ask alone, with no failed ask, lists nothing (990002 played at 60 min; a later blank is not a failure).
    await log({ ...base, host: HERE, asked_at: ago(7), tmdb_id: 990002, asked: 'cloud', outcome: 'no_picture', session: 's-blank-3', channel: 'cloud', provider_first: 'VidRock' });
    expect((await repo.unhandled(HERE, 200)).find((u) => u.tmdb_id === 990002)).toBeUndefined();
  });

  it('an ask every asked channel of which only errored (the network was down) is no evidence a title cannot be played', async () => {
    // Film A played at 120 min; an outage after that does not put it back on the list.
    await log({ ...base, host: HERE, asked_at: ago(15), tmdb_id: 990001, outcome: 'failed', failure: 'no_source', cloud_failure: 'error', torrent_failure: 'error' });
    // A title never played, asked once in an outage only: absent.
    await log({ ...base, host: HERE, asked_at: ago(14), kind: 'tv', tmdb_id: 990004, season: 1, episode: 1, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'error' });
    // An outage, then a real miss: present, with the real miss's word and one ask.
    await log({ ...base, host: HERE, asked_at: ago(13), kind: 'tv', tmdb_id: 990005, season: 1, episode: 1, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'error' });
    await log({ ...base, host: HERE, asked_at: ago(12), kind: 'tv', tmdb_id: 990005, season: 1, episode: 1, asked: 'torrent', outcome: 'failed', failure: 'no_source', torrent_failure: 'no_stream' });
    const un = await repo.unhandled(HERE, 200);
    expect(un.map((u) => u.tmdb_id).sort()).toEqual([990003, 990005]);
    expect(un.find((u) => u.tmdb_id === 990005)).toMatchObject({ asks: 1, torrent_failure: 'no_stream', cloud_failure: null });
    // Still a failed ask in the period's figures.
    const h = await readHealth(repo, HERE, 7, NOW);
    expect(h.failures).toContainEqual({ channel: 'torrent', failure: 'error', count: 3 });
  });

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

  it('answers the health of the period', async () => {
    const h7 = await readHealth(repo, HERE, 7, NOW);
    expect(h7.totals.all).toMatchObject({ asks: 5, failed: 2, played: 3, success_rate: 0.6 });
    expect(h7.totals.torrent).toMatchObject({ asks: 4, played: 2, success_rate: 0.5, median_first_frame_ms: 4000, hd_share: 0.5 });
    expect(h7.unhandled.map((u) => u.title)).toEqual(['Health Series']);
    const empty = await readHealth(repo, 'nobody', 7, NOW);
    expect(empty.totals.all).toMatchObject({ asks: 0, median_resolve_ms: null, median_first_frame_ms: null });
    expect(empty.unhandled).toEqual([]);
  });
});
