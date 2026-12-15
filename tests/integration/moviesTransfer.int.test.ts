import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { moviesTransfer } from '../../src/cli/moviesTransfer.js'
import type { Config } from '../../src/config.js'
import { closeDb, createDb, type Db } from '../../src/db/client.js'
import {
  MOVIES_TRANSFER_KEY,
  MoviesTransferError,
  TRANSFER_SCHEMA,
  TRANSFER_STAGE_SCHEMA,
  currentPush,
  pullMovies,
  pushMovies,
} from '../../src/db/moviesTransfer.js'
import { MIGRATIONS_DIR, closeTestDb, openTestDb, testDatabaseUrl, truncateAll } from './setup.js'

const OTHER_DB = 'mcp_notes_movies_transfer_test'
const HASH_A = 'a'.repeat(40)
const HASH_B = 'b'.repeat(40)

async function rows<T>(db: Db, text: string, params: unknown[] = []): Promise<T[]> {
  return (await db.$client.query(text, params)).rows as T[]
}
const run = (db: Db, text: string, params: unknown[] = []): Promise<unknown> => db.$client.query(text, params)
const count = async (db: Db, table: string, where = 'true'): Promise<number> =>
  Number((await rows<{ n: string }>(db, `select count(*) as n from ${table} where ${where}`))[0]!.n)

async function title(db: Db, id: string, extra = ''): Promise<void> {
  const [kind, tmdb] = id.split('-')
  await run(db, `insert into movie_titles (id, kind, tmdb_id, title, original_title) values ($1, $2, $3, $1, $1)`, [id, kind, Number(tmdb)])
  if (extra !== '') await run(db, `update movie_titles set ${extra} where id = $1`, [id])
}

async function file(db: Db, host: string, path: string, titleId: string | null, extra = ''): Promise<number> {
  const [row] = await rows<{ id: string }>(
    db,
    `insert into movie_files (title_id, host, path, name, status, reason, first_seen_at) values ($1, $2, $3, $3, $4, $5, '2026-01-01T00:00:00Z') returning id`,
    [titleId, host, path, titleId === null ? 'unmatched' : 'matched', titleId === null ? 'no_match' : null],
  )
  if (extra !== '') await run(db, `update movie_files set ${extra} where id = $1`, [Number(row!.id)])
  return Number(row!.id)
}

const streamPlay = (db: Db, host: string, titleId: string, session: string, at: string, ended: string | null): Promise<unknown> =>
  run(
    db,
    `insert into movie_plays (title_id, provider, stream_session, host, source, started_at, ended_at, position_s, updated_at)
     values ($1, 'torrent', $2, $3, 'stream', $4, $5, 60, $4::timestamptz + interval '10 minutes')`,
    [titleId, session, host, at, ended],
  )

const torrentChannel = (db: Db, host: string, titleId: string, hash: string): Promise<unknown> =>
  run(
    db,
    `with c as (insert into movie_title_channels (title_id, host, channel, info_hash, played_at) values ($1, $2, 'torrent', $3, '2026-12-01T00:00:00Z'))
     insert into movie_title_methods (title_id, host, method, info_hash, played_at) values ($1, $2, 'torrent', $3, '2026-12-01T00:00:00Z')`,
    [titleId, host, hash],
  )

/** What a machine that soaked torrents holds: two titles, a series with an episode, marks, a file, plays, how each played. */
async function seedPusher(db: Db): Promise<void> {
  await run(db, `insert into movie_companies (id, name) values (1, 'Studio')`)
  await run(db, `insert into movie_people (id, name) values (1, 'Someone')`)
  await title(db, 'movie-1', `watched_at = '2026-01-02T00:00:00Z', rating = 4, aliases = '{one}', interested_at = '2026-01-03T00:00:00Z', review_note_id = 'A-001'`)
  await title(db, 'tv-2', `not_interested_at = '2026-01-04T00:00:00Z'`)
  await run(db, `insert into movie_title_companies (title_id, company_id, ord) values ('movie-1', 1, 0)`)
  await run(db, `insert into movie_credits (title_id, person_id, role, ord) values ('movie-1', 1, 'director', 0)`)
  await run(db, `insert into movie_episodes (title_id, season, episode, name) values ('tv-2', 1, 1, 'Pilot')`)
  await run(db, `insert into movie_episode_marks (title_id, season, episode, watched_at) values ('tv-2', 1, 1, '2026-01-05T00:00:00Z')`)
  await run(db, `insert into movie_stories (title_id, season, episode, text, origin, written_at) values ('movie-1', 0, 0, 'A story.', 'web', now())`)
  const f = await file(db, 'pc', '/lib/a.mkv', 'movie-1')
  await run(db, `insert into movie_plays (file_id, host, source, started_at, ended_at, position_s) values ($1, 'pc', 'live', '2026-02-01T00:00:00Z', '2026-02-01T01:00:00Z', 60)`, [f])
  await streamPlay(db, 'pc', 'movie-1', 'sess-1', '2026-03-01T00:00:00Z', '2026-03-01T01:00:00Z')
  await streamPlay(db, 'pc', 'tv-2', 'sess-open', '2026-03-02T00:00:00Z', null)
  await torrentChannel(db, 'pc', 'movie-1', HASH_A)
  await torrentChannel(db, 'pc', 'tv-2', HASH_B)
  await run(
    db,
    `insert into movie_stream_sources (title_id, season, episode, host, provider, manifest_kind, best_height, verified_at) values ('movie-1', 0, 0, 'pc', 'VidFast', 'hls', 1080, now())`,
  )
  await run(
    db,
    `insert into stream_torrent_marks (info_hash, name, tag_languages, heard_language, heard_probability, heard_at) values
       ($1, 'A.2026.1080p', '["en"]', null, null, null), ($2, 'B.S01', null, 'ko', 0.9, '2026-12-01T00:00:00Z')`,
    [HASH_A, HASH_B],
  )
  await run(db, `insert into stream_providers (name, movie) values ('SeedOne', 'https://seed.example/{id}')`)
  await run(db, `insert into stream_providers (name, movie, origin_site) values ('Found', 'https://found.example/{id}', 'https://site.example')`)
  await run(db, `insert into stream_provider_health (name, host, last_outcome) values ('Found', 'pc', 'resolved')`)
  await run(
    db,
    `insert into stream_torrents (host, info_hash, kind, tmdb_id, name) values ('pc', $1, 'movie', 1, 'A.2026.1080p')`,
    [HASH_A],
  )
  await run(
    db,
    `insert into stream_play_log (host, asked_at, via, kind, tmdb_id, outcome, failure) values ('pc', '2026-03-03T00:00:00Z', 'play', 'movie', 1, 'failed', 'no_source')`,
  )
  await run(
    db,
    `insert into stream_play_log (host, asked_at, via, kind, tmdb_id, outcome, session, channel, info_hash, soak, shared_line) values ('pc', '2026-03-01T00:00:00Z', 'play', 'movie', 1, 'played', 'sess-1', 'torrent', $1, true, true)`,
    [HASH_A],
  )
}

describe('carrying the movie data to the other machine', () => {
  let pc: Db
  let gpd: Db
  let gpdUrl: string

  beforeAll(async () => {
    pc = openTestDb()
    if ((await rows(pc, 'select 1 from pg_database where datname = $1', [OTHER_DB])).length === 0) await run(pc, `create database ${OTHER_DB}`)
    const url = new URL(testDatabaseUrl())
    url.pathname = `/${OTHER_DB}`
    gpdUrl = url.toString()
    gpd = createDb(gpdUrl)
    await migrate(gpd, { migrationsFolder: MIGRATIONS_DIR })
  })

  afterAll(async () => {
    await run(pc, `drop schema if exists ${TRANSFER_SCHEMA} cascade`)
    await closeDb(gpd)
    await closeTestDb(pc)
  })

  beforeEach(async () => {
    await run(pc, `drop schema if exists ${TRANSFER_SCHEMA} cascade`)
    await run(gpd, `drop schema if exists ${TRANSFER_STAGE_SCHEMA} cascade`)
    for (const db of [pc, gpd]) {
      await truncateAll(db)
      await db.execute(sql`truncate table movie_stream_sources, stream_trending, movie_site_titles`)
      await db.execute(sql`alter sequence movie_id_seq restart`)
    }
  })

  it('brings everything to a machine that has nothing, and the way a title played becomes its own', async () => {
    await seedPusher(pc)
    const push = await pushMovies(pc, pc, { host: 'pc', page: 1, chunkBytes: 1 })
    expect(push.tables.movie_titles).toMatchObject({ rows: 2, chunks: 2 })
    expect(push.tables.stream_torrents).toBeUndefined()

    const result = await pullMovies(pc, gpd, { host: 'gpd', page: 1 })
    expect(result.skipped).toBe(false)

    // The catalogue, the owner's marks and the movie ids are the pushing machine's; its review note is not carried.
    expect(await rows(gpd, `select id, rating, aliases, interested_at is not null as i, not_interested_at is not null as ni, review_note_id from movie_titles order by id`)).toEqual([
      { id: 'movie-1', rating: 4, aliases: ['one'], i: true, ni: false, review_note_id: null },
      { id: 'tv-2', rating: null, aliases: [], i: false, ni: true, review_note_id: null },
    ])
    const ids = `select id, title_id, season, episode from movie_ids order by id`
    expect(await rows(gpd, ids)).toEqual(await rows(pc, ids))
    expect(await rows(gpd, ids)).toHaveLength(3)
    for (const table of ['movie_companies', 'movie_people', 'movie_title_companies', 'movie_credits', 'movie_episodes', 'movie_episode_marks', 'movie_stories']) {
      expect(await count(gpd, table), table).toBe(1)
    }
    // A new title here gets the next id of the pushing machine's sequence, never one it handed out.
    await title(gpd, 'movie-50')
    await title(pc, 'movie-51')
    expect((await rows(gpd, `select id from movie_ids where title_id = 'movie-50'`))[0]).toEqual((await rows(pc, `select id from movie_ids where title_id = 'movie-51'`))[0])

    // The file is the other machine's; both kinds of play arrive, and the stream that was on screen has ended.
    expect(await rows(gpd, `select host, path from movie_files`)).toEqual([{ host: 'pc', path: '/lib/a.mkv' }])
    expect(await rows(gpd, `select p.host, p.source, p.stream_session, p.ended_at is not null as ended, f.path
                            from movie_plays p left join movie_files f on f.id = p.file_id order by p.started_at`)).toEqual([
      { host: 'pc', source: 'live', stream_session: null, ended: true, path: '/lib/a.mkv' },
      { host: 'pc', source: 'stream', stream_session: 'sess-1', ended: true, path: null },
      { host: 'pc', source: 'stream', stream_session: 'sess-open', ended: true, path: null },
    ])

    // How each title played is this machine's now: the Stream side lists it and the same torrent is asked first.
    expect(await rows(gpd, `select title_id, host, channel, info_hash from movie_title_channels order by title_id`)).toEqual([
      { title_id: 'movie-1', host: 'gpd', channel: 'torrent', info_hash: HASH_A },
      { title_id: 'tv-2', host: 'gpd', channel: 'torrent', info_hash: HASH_B },
    ])
    expect(await rows(gpd, `select distinct host from movie_title_methods`)).toEqual([{ host: 'gpd' }])
    expect(await rows(gpd, `select host, provider from movie_stream_sources`)).toEqual([{ host: 'gpd', provider: 'VidFast' }])
    expect(await rows(gpd, `select info_hash, tag_languages, heard_language from stream_torrent_marks order by info_hash`)).toEqual([
      { info_hash: HASH_A, tag_languages: ['en'], heard_language: null },
      { info_hash: HASH_B, tag_languages: null, heard_language: 'ko' },
    ])
    // The play log stays the pushing machine's; only a provider a site gave is carried; nothing that points at bytes or health.
    expect(await rows(gpd, `select host, outcome, soak, shared_line from stream_play_log order by asked_at`)).toEqual([
      { host: 'pc', outcome: 'played', soak: true, shared_line: true },
      { host: 'pc', outcome: 'failed', soak: false, shared_line: false },
    ])
    expect(await rows(gpd, `select name from stream_providers`)).toEqual([{ name: 'Found' }])
    expect(await count(gpd, 'stream_provider_health')).toBe(0)
    expect(await count(gpd, 'stream_torrents')).toBe(0)

    expect(await rows(gpd, 'select 1 from information_schema.schemata where schema_name = $1', [TRANSFER_STAGE_SCHEMA])).toHaveLength(0)
    const [marker] = await rows<{ value: { push: string; from: string } }>(gpd, 'select value from app_settings where key = $1', [MOVIES_TRANSFER_KEY])
    expect(marker!.value).toMatchObject({ push: push.id, from: 'pc' })
  })

  it('only adds to a machine that has its own: its marks, files, plays and channels stay, a colliding movie id is issued again', async () => {
    await seedPusher(pc)
    // This machine met another title first, so its first movie id is the one the pushing side gave movie-1.
    await title(gpd, 'movie-9')
    await title(gpd, 'movie-1', `rating = 2, aliases = '{uno}', not_interested_at = '2026-06-01T00:00:00Z'`)
    await run(gpd, `insert into movie_people (id, name) values (7, 'Local')`)
    await run(gpd, `insert into movie_credits (title_id, person_id, role, ord) values ('movie-1', 7, 'cast', 0)`)
    await torrentChannel(gpd, 'gpd', 'movie-1', 'c'.repeat(40))
    await run(gpd, `insert into stream_torrent_marks (info_hash, name, tag_languages, blacklisted_at, blacklist_reason) values ($1, null, '["fr"]', now(), 'dub')`, [HASH_A])
    // The file the pushing machine has was copied here once already (the old shared database), and played here since.
    const known = await file(gpd, 'pc', '/lib/a.mkv', null)
    await run(gpd, `insert into movie_plays (file_id, host, source, started_at, ended_at, position_s) values ($1, 'pc', 'live', '2026-02-01T00:00:00Z', '2026-02-01T01:00:00Z', 60)`, [known])
    // A row of this machine's own file that the pushing side still holds, and this machine no longer has.
    const gone = await file(pc, 'gpd', '/gone.mkv', 'movie-1')
    await run(pc, `insert into movie_plays (file_id, host, source, started_at, position_s) values ($1, 'gpd', 'vlc_recents', '2026-02-02T00:00:00Z', 5)`, [gone])
    const [before] = await rows<{ id: string }>(gpd, `select id from movie_ids where title_id = 'movie-9'`)

    await pushMovies(pc, pc, { host: 'pc' })
    const first = await pullMovies(pc, gpd, { host: 'gpd' })

    expect(await rows(gpd, `select rating, aliases, watched_at is not null as w, interested_at is not null as i, not_interested_at is not null as ni from movie_titles where id = 'movie-1'`)).toEqual([
      { rating: 2, aliases: ['one', 'uno'], w: true, i: false, ni: true },
    ])
    expect(await rows(gpd, `select person_id from movie_credits where title_id = 'movie-1'`)).toEqual([{ person_id: 7 }])
    expect(await rows(gpd, `select title_id, info_hash from movie_title_channels order by title_id`)).toEqual([
      { title_id: 'movie-1', info_hash: 'c'.repeat(40) },
      { title_id: 'tv-2', info_hash: HASH_B },
    ])
    expect(await rows(gpd, `select name, tag_languages, blacklist_reason from stream_torrent_marks where info_hash = $1`, [HASH_A])).toEqual([
      { name: 'A.2026.1080p', tag_languages: ['fr'], blacklist_reason: 'dub' },
    ])
    // The file matched its row here (the pushing side's match with it) and its play is not counted twice.
    expect(await rows(gpd, `select id, host, path, title_id, status from movie_files`)).toEqual([
      { id: String(known), host: 'pc', path: '/lib/a.mkv', title_id: 'movie-1', status: 'matched' },
    ])
    expect(await count(gpd, 'movie_plays', `source = 'live'`)).toBe(1)
    expect(await count(gpd, 'movie_plays', `host = 'gpd'`)).toBe(0)
    // The pushed ids win; movie-9 held one of them and got another.
    const pushed = await rows<{ id: string; title_id: string }>(pc, `select id, title_id from movie_ids where title_id in ('movie-1', 'tv-2')`)
    for (const p of pushed) expect(await rows(gpd, `select title_id from movie_ids where id = $1`, [p.id])).toEqual([{ title_id: p.title_id }])
    const [after] = await rows<{ id: string }>(gpd, `select id from movie_ids where title_id = 'movie-9'`)
    expect(pushed.map((p) => p.id)).toContain(before!.id)
    expect(pushed.map((p) => p.id)).not.toContain(after!.id)

    // The same push again: skipped, and when forced it writes no row a second time.
    expect(await pullMovies(pc, gpd, { host: 'gpd' })).toMatchObject({ skipped: true })
    const counts = async (): Promise<number[]> =>
      Promise.all(['movie_titles', 'movie_files', 'movie_plays', 'movie_credits', 'movie_ids', 'movie_title_channels', 'stream_play_log', 'stream_torrent_marks'].map((t) => count(gpd, t)))
    const then = await counts()
    const again = await pullMovies(pc, gpd, { host: 'gpd', force: true })
    expect(again.skipped).toBe(false)
    expect(await counts()).toEqual(then)
    expect(again.rows).toMatchObject({ movie_files: 0, movie_plays: 0, movie_credits: 0, stream_play_log: 0, movie_title_channels: 0 })
    expect(first.rows.movie_plays).toBe(2)
  })

  it('keeps the push before until a new one is whole, and reads only the newest', async () => {
    await title(pc, 'movie-1')
    const one = await pushMovies(pc, pc, { host: 'pc' })
    await title(pc, 'movie-2')
    // A push that died half way: its parts are in the way of nothing and go at the next push.
    await run(pc, `insert into ${TRANSFER_SCHEMA}.chunks (push_id, table_name, seq, rows, data) values ('dead', 'movie_titles', 0, 1, '\\x00')`)
    expect((await currentPush(pc))!.id).toBe(one.id)
    const two = await pushMovies(pc, pc, { host: 'pc' })
    expect((await currentPush(pc))!.id).toBe(two.id)
    expect(await rows(pc, `select distinct push_id from ${TRANSFER_SCHEMA}.chunks`)).toEqual([{ push_id: two.id }])
    await pullMovies(pc, gpd, { host: 'gpd' })
    expect(await count(gpd, 'movie_titles')).toBe(2)
  })

  it('refuses, with nothing changed, when nothing was pushed or this database is behind the push', async () => {
    await expect(pullMovies(pc, gpd, { host: 'gpd' })).rejects.toThrow(/nothing has been pushed/)
    await title(pc, 'movie-1')
    await pushMovies(pc, pc, { host: 'pc' })
    await run(pc, `update ${TRANSFER_SCHEMA}.meta set value = jsonb_set(value, '{migrations}', '9999')`)
    await expect(pullMovies(pc, gpd, { host: 'gpd' })).rejects.toThrow(MoviesTransferError)
    expect(await count(gpd, 'movie_titles')).toBe(0)
  })

  it('runs as a command: push, pull, and a second pull that has nothing to do', async () => {
    await title(pc, 'movie-1')
    const out: string[] = []
    const io = (databaseUrl: string, host: string) => ({
      loadConfig: () => ({ databaseUrl, importDatabaseUrl: null }) as unknown as Config,
      createDb,
      closeDb,
      host,
      out: (line: string) => out.push(line),
      err: (line: string) => out.push(line),
    })
    expect(await moviesTransfer(['push'], io(testDatabaseUrl(), 'pc'))).toBe(1)
    expect(out.join('\n')).toMatch(/IMPORT_DATABASE_URL/)
    expect(await moviesTransfer(['push', '--url', testDatabaseUrl()], io(testDatabaseUrl(), 'pc'))).toBe(1)
    expect(await moviesTransfer(['shove'], io(testDatabaseUrl(), 'pc'))).toBe(2)
    // The hosted database here is the pulling machine's neighbour: the push goes to it by --url.
    const hosted = new URL(testDatabaseUrl())
    hosted.searchParams.set('application_name', 'hosted')
    expect(await moviesTransfer(['push', '--url', hosted.toString()], io(testDatabaseUrl(), 'pc'))).toBe(0)
    expect(await moviesTransfer(['pull', '--url', hosted.toString()], io(gpdUrl, 'gpd'))).toBe(0)
    expect(await count(gpd, 'movie_titles')).toBe(1)
    out.length = 0
    expect(await moviesTransfer(['pull', '--url', hosted.toString()], io(gpdUrl, 'gpd'))).toBe(0)
    expect(out.join('\n')).toMatch(/already pulled/)
  })
})
