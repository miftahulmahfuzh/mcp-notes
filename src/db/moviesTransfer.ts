import { randomUUID } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

import type pg from 'pg'

import type { Db } from './client.js'

/**
 * Carrying the Movies and Stream data from one machine to the other through a hosted Postgres
 * (`npm run movies:push` here, `npm run movies:pull` there). Each machine has its own database, so
 * what one of them learned (the titles, which torrent played each, what a torrent's audio is) is
 * otherwise learned again on the other.
 *
 * - The push (`pushMovies`) reads the tables below from one snapshot of the local database and
 *   stores them as gzipped lines of JSON in the `movies_transfer` schema of the hosted database. It
 *   touches nothing else there, and a push replaces the one before only once it is whole.
 * - The pull (`pullMovies`) reads the last whole push into a stage schema of the local database and
 *   merges it in one transaction. It only ever adds: a row, a mark or a play this machine already
 *   has stays as it is, so a pull can be run again.
 *
 * Neither runs in the daemon: nothing at run time depends on the hosted database.
 */
export const TRANSFER_SCHEMA = 'movies_transfer'
export const TRANSFER_STAGE_SCHEMA = 'movies_transfer_stage'
/** `app_settings` key: the push this machine last pulled. */
export const MOVIES_TRANSFER_KEY = 'movies_transfer.pulled'
export const TRANSFER_PAGE = 2000
/** Uncompressed size at which a chunk is cut. */
export const TRANSFER_CHUNK_BYTES = 4 * 1024 * 1024
const CURRENT = 'current'

/**
 * What is carried. Left out on purpose: `stream_caches`, `stream_torrents` and `stream_downloads`
 * (their bytes stay on the pushing machine), `stream_provider_health` and `stream_trending` (each
 * machine measures its own).
 */
export const MOVIES_TRANSFER_TABLES = [
  'movie_companies',
  'movie_people',
  'movie_titles',
  'movie_title_companies',
  'movie_credits',
  'movie_episodes',
  'movie_episode_marks',
  'movie_dialogues',
  'movie_stories',
  'movie_genre_guides',
  'movie_ids',
  'movie_files',
  'movie_plays',
  'movie_stream_sources',
  'movie_title_channels',
  'movie_title_methods',
  'movie_site_titles',
  'stream_providers',
  'stream_torrent_marks',
  'stream_play_log',
] as const

/** Rows that say how a title played on the pushing machine: the pulling machine takes them as its own where it has none. */
const ADOPTED_TABLES = ['movie_stream_sources', 'movie_title_channels', 'movie_title_methods'] as const

export interface TransferTable {
  rows: number
  chunks: number
  columns: string[]
}

export interface TransferPush {
  id: string
  /** The machine that pushed: its per-host rows are the ones the pulling machine adopts. */
  host: string
  at: string
  /** How many migrations the pushing database had applied. */
  migrations: number
  /** `movie_id_seq`'s last value; -1: never used. */
  movieIdSeq: number
  tables: Record<string, TransferTable>
}

type Queryable = Pick<pg.PoolClient, 'query'>

const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`
const lit = (value: string): string => `'${value.replace(/'/g, "''")}'`
const list = (cols: readonly string[], prefix = ''): string => cols.map((c) => `${prefix}${ident(c)}`).join(', ')
const remote = (table: string): string => `${ident(TRANSFER_SCHEMA)}.${ident(table)}`
const stage = (table: string): string => `${ident(TRANSFER_STAGE_SCHEMA)}.${ident(table)}`

async function plainColumns(q: Queryable, table: string): Promise<string[]> {
  const res = await q.query(
    `select column_name from information_schema.columns
     where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' order by ordinal_position`,
    [table],
  )
  return res.rows.map((r: { column_name: string }) => r.column_name)
}

async function migrationCount(q: Queryable): Promise<number> {
  const res = await q.query('select count(*)::int as n from drizzle.__drizzle_migrations')
  return (res.rows[0] as { n: number }).n
}

/** The last whole push the hosted database holds, or null. */
export async function currentPush(hosted: Db): Promise<TransferPush | null> {
  const there = await hosted.$client.query(`select 1 from information_schema.tables where table_schema = $1 and table_name = 'meta'`, [TRANSFER_SCHEMA])
  if ((there.rowCount ?? 0) === 0) return null
  const res = await hosted.$client.query(`select value from ${remote('meta')} where key = $1`, [CURRENT])
  return ((res.rows[0] as { value: TransferPush } | undefined)?.value ?? null) as TransferPush | null
}

export interface PushOptions {
  /** os.hostname() of this machine. */
  host: string
  now?: () => Date
  page?: number
  chunkBytes?: number
  log?: (line: string) => void
}

/**
 * Stores the movie tables of `local` in `hosted`. The push before stays readable until this one is
 * whole; a push that fails leaves it in place and removes what it had uploaded.
 */
export async function pushMovies(local: Db, hosted: Db, options: PushOptions): Promise<TransferPush> {
  const page = options.page ?? TRANSFER_PAGE
  const chunkBytes = options.chunkBytes ?? TRANSFER_CHUNK_BYTES
  const log = options.log ?? (() => {})
  const h = hosted.$client
  await h.query(`create schema if not exists ${ident(TRANSFER_SCHEMA)}`)
  await h.query(`create table if not exists ${remote('meta')} (key text primary key, value jsonb not null)`)
  await h.query(
    `create table if not exists ${remote('chunks')} (push_id text not null, table_name text not null, seq integer not null, rows integer not null, data bytea not null, primary key (push_id, table_name, seq))`,
  )
  // What a push that never finished left behind.
  const before = await currentPush(hosted)
  await h.query(`delete from ${remote('chunks')} where push_id <> $1`, [before?.id ?? ''])

  const push: TransferPush = {
    id: randomUUID(),
    host: options.host,
    at: (options.now?.() ?? new Date()).toISOString(),
    migrations: 0,
    movieIdSeq: -1,
    tables: {},
  }
  const client = await local.$client.connect()
  try {
    // One snapshot: every table is read as it stood at the same moment, whatever the daemon writes meanwhile.
    await client.query('begin transaction isolation level repeatable read read only')
    push.migrations = await migrationCount(client)
    for (const table of MOVIES_TRANSFER_TABLES) {
      const columns = await plainColumns(client, table)
      const entry: TransferTable = { rows: 0, chunks: 0, columns }
      let lines: string[] = []
      let bytes = 0
      const flush = async (): Promise<void> => {
        if (lines.length === 0) return
        await h.query(`insert into ${remote('chunks')} (push_id, table_name, seq, rows, data) values ($1, $2, $3, $4, $5)`, [
          push.id,
          table,
          entry.chunks,
          lines.length,
          gzipSync(Buffer.from(lines.join('\n'), 'utf8')),
        ])
        entry.chunks += 1
        entry.rows += lines.length
        lines = []
        bytes = 0
      }
      let after = '(0,0)'
      for (;;) {
        const res = await client.query(
          `select t.ctid::text as c, (select to_jsonb(r) from (select ${list(columns, 't.')}) r)::text as j
           from ${ident(table)} t where t.ctid > $1::tid order by t.ctid limit ${page}`,
          [after],
        )
        const got = res.rows as { c: string; j: string }[]
        for (const row of got) {
          lines.push(row.j)
          bytes += row.j.length
          if (bytes >= chunkBytes) await flush()
        }
        if (got.length < page) break
        after = got[got.length - 1]!.c
      }
      await flush()
      push.tables[table] = entry
      log(`${table}: ${entry.rows} rows`)
    }
    const seq = (await client.query('select last_value::text as v, is_called from movie_id_seq')).rows[0] as { v: string; is_called: boolean }
    push.movieIdSeq = seq.is_called ? Number(seq.v) : -1
    await client.query('commit')
  } catch (err) {
    await client.query('rollback').catch(() => {})
    await h.query(`delete from ${remote('chunks')} where push_id = $1`, [push.id]).catch(() => {})
    throw err
  } finally {
    client.release()
  }

  const hc = await h.connect()
  try {
    await hc.query('begin')
    await hc.query(`insert into ${remote('meta')} (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [
      CURRENT,
      JSON.stringify(push),
    ])
    await hc.query(`delete from ${remote('chunks')} where push_id <> $1`, [push.id])
    await hc.query('commit')
  } catch (err) {
    await hc.query('rollback').catch(() => {})
    throw err
  } finally {
    hc.release()
  }
  return push
}

export interface PullOptions {
  /** os.hostname() of this machine. */
  host: string
  /** Merge a push this machine already pulled once more. */
  force?: boolean
  now?: () => Date
  /** Rows per insert into the stage. */
  page?: number
  log?: (line: string) => void
}

export interface PullResult {
  push: TransferPush
  /** True: this machine had already pulled this push, and nothing was read or written. */
  skipped: boolean
  /** Rows written per table. */
  rows: Record<string, number>
}

/** Thrown when the pull cannot start; nothing was changed. */
export class MoviesTransferError extends Error {}

/**
 * Reads the last whole push of `hosted` into the stage schema of `local` and merges it. Throws,
 * with the real tables unchanged, when nothing was pushed, when this database is behind the pushing
 * one's migrations, when a table arrives short, or when a statement of the merge fails.
 */
export async function pullMovies(hosted: Db, local: Db, options: PullOptions): Promise<PullResult> {
  const log = options.log ?? (() => {})
  const page = options.page ?? 1000
  const l = local.$client
  const push = await currentPush(hosted)
  if (push === null) throw new MoviesTransferError('nothing has been pushed yet: run `npm run movies:push` on the other machine first')
  const mine = await migrationCount(l)
  if (mine < push.migrations) {
    throw new MoviesTransferError(
      `this database has ${mine} migrations and the push was made at ${push.migrations}: git pull, run scripts/install.sh, then pull again`,
    )
  }
  const pulled = (await l.query('select value from app_settings where key = $1', [MOVIES_TRANSFER_KEY])).rows[0] as { value: { push?: string } } | undefined
  if (pulled?.value.push === push.id && options.force !== true) return { push, skipped: true, rows: {} }

  await l.query(`drop schema if exists ${ident(TRANSFER_STAGE_SCHEMA)} cascade`)
  await l.query(`create schema ${ident(TRANSFER_STAGE_SCHEMA)}`)
  const columns = new Map<string, string[]>()
  for (const table of MOVIES_TRANSFER_TABLES) {
    const entry = push.tables[table]
    if (entry === undefined) continue
    const here = new Set(await plainColumns(l, table))
    // A column a later migration added here is not in the push: it keeps its default.
    const cols = entry.columns.filter((c) => here.has(c))
    if (cols.length === 0) continue
    await l.query(`create unlogged table ${stage(table)} (like ${ident(table)} including defaults)`)
    let rows = 0
    for (let seq = 0; seq < entry.chunks; seq += 1) {
      const res = await hosted.$client.query(`select data from ${remote('chunks')} where push_id = $1 and table_name = $2 and seq = $3`, [push.id, table, seq])
      const data = (res.rows[0] as { data: Buffer } | undefined)?.data
      if (data === undefined) throw new MoviesTransferError(`the push changed while it was read (${table}, part ${seq}): pull again`)
      const lines = gunzipSync(data).toString('utf8').split('\n')
      for (let i = 0; i < lines.length; i += page) {
        await l.query(
          `insert into ${stage(table)} (${list(cols)}) select ${list(cols)} from jsonb_populate_recordset(null::${stage(table)}, $1::jsonb)`,
          [`[${lines.slice(i, i + page).join(',')}]`],
        )
      }
      rows += lines.length
    }
    if (rows !== entry.rows) throw new MoviesTransferError(`${table} arrived with ${rows} of ${entry.rows} rows: pull again`)
    columns.set(table, cols)
    log(`${table}: ${rows} rows read`)
  }

  const rows = await mergeMoviesStage(local, push, columns, options)
  await l.query(`drop schema if exists ${ident(TRANSFER_STAGE_SCHEMA)} cascade`)
  return { push, skipped: false, rows }
}

interface FillOptions {
  /** Columns left out, so the local default (a sequence) fills them. */
  omit?: readonly string[]
  /** SQL for a column, in place of `s.<column>`. */
  map?: Record<string, string>
  /** Extra `from` items after the staged table `s`. */
  join?: string
  where?: string
  order?: string
  /** Default `on conflict do nothing`. */
  tail?: string
}

/** One transaction of local SQL: the staged rows go into the real tables, and the pull is recorded. */
async function mergeMoviesStage(local: Db, push: TransferPush, columns: Map<string, string[]>, options: PullOptions): Promise<Record<string, number>> {
  const has = (table: string): boolean => columns.has(table)
  const colsOf = (table: string): string[] => columns.get(table) ?? []
  const here = lit(options.host)
  const written: Record<string, number> = {}
  const client = await local.$client.connect()
  const fill = async (table: string, o: FillOptions = {}): Promise<number> => {
    if (!has(table)) return 0
    const cols = colsOf(table).filter((c) => !(o.omit ?? []).includes(c))
    const select = cols.map((c) => o.map?.[c] ?? `s.${ident(c)}`).join(', ')
    const res = await client.query(
      `insert into ${ident(table)} (${list(cols)}) select ${select} from ${stage(table)} s ${o.join ?? ''}
       ${o.where ? `where ${o.where}` : ''} ${o.order ? `order by ${o.order}` : ''} ${o.tail ?? 'on conflict do nothing'}`,
    )
    written[table] = res.rowCount ?? 0
    return written[table]
  }
  try {
    await client.query('begin')
    // The daemon may be running: its movie writes wait for the few seconds this takes.
    await client.query('lock table movie_titles, movie_episodes, movie_credits, movie_files, movie_plays, movie_ids in share row exclusive mode')
    // No trigger hands out a new movie id for a copied row, and no foreign key is checked row by row.
    await client.query(`set local session_replication_role = replica`)

    // The catalogue. A title this machine has keeps its own TMDB columns, credits and companies.
    await fill('movie_companies')
    await fill('movie_people')
    await client.query('create temp table _credit_titles on commit drop as select distinct title_id from movie_credits')
    await client.query('create temp table _company_titles on commit drop as select distinct title_id from movie_title_companies')
    if (has('movie_titles')) {
      const cols = colsOf('movie_titles')
      const t = 'movie_titles'
      const keep = [
        // The owner's marks only ever arrive: one set here stays.
        ...['watched_at', 'rating', 'audio_language'].filter((c) => cols.includes(c)).map((c) => `${ident(c)} = coalesce(${t}.${ident(c)}, excluded.${ident(c)})`),
        // "Interested" and "not interested" never stand together: the pushed pair is taken only where neither is set here.
        ...(cols.includes('interested_at') && cols.includes('not_interested_at')
          ? ['interested_at', 'not_interested_at'].map(
              (c) => `${c} = case when ${t}.interested_at is null and ${t}.not_interested_at is null then excluded.${c} else ${t}.${c} end`,
            )
          : []),
        ...(cols.includes('aliases') ? [`aliases = array(select distinct a from unnest(${t}.aliases || excluded.aliases) a order by a)`] : []),
      ]
      // A review is a note of the pushing machine, which is not carried: its id would name nothing, or another note, here.
      await fill('movie_titles', {
        map: { review_note_id: 'null' },
        tail: keep.length > 0 ? `on conflict (id) do update set ${keep.join(', ')}` : 'on conflict do nothing',
      })
    }
    await fill('movie_title_companies', { where: 's.title_id not in (select title_id from _company_titles)' })
    await fill('movie_credits', { omit: ['id'], where: 's.title_id not in (select title_id from _credit_titles)', order: 's.id' })
    await fill('movie_episodes')
    await fill('movie_episode_marks')
    await fill('movie_dialogues')
    await fill('movie_stories')
    await fill('movie_genre_guides')

    // Files and plays. A file is the same one by its live path, or by its path and the moment it was first seen.
    if (has('movie_files')) {
      await client.query(
        `create temp table _file_match on commit drop as
         select distinct on (s.id) s.id as old_id, s.host, f.id as local_id
         from ${stage('movie_files')} s
         left join movie_files f on f.host = s.host and f.path = s.path
           and ((s.deleted_at is null and f.deleted_at is null) or f.first_seen_at = s.first_seen_at)
         order by s.id, (f.deleted_at is null) desc nulls last, f.id`,
      )
      // This machine knows its own files: a row of its own that it no longer has is not brought back.
      await client.query(
        `create temp table _file_map on commit drop as
         select old_id, coalesce(local_id, nextval(pg_get_serial_sequence('movie_files', 'id'))) as new_id, local_id is not null as existed
         from _file_match where local_id is not null or host <> ${here}`,
      )
      await fill('movie_files', { map: { id: 'm.new_id' }, join: 'join _file_map m on m.old_id = s.id', where: 'not m.existed', tail: '' })
      await client.query(
        `update movie_files f set done_at = coalesce(f.done_at, s.done_at), watched_at = coalesce(f.watched_at, s.watched_at)
         from ${stage('movie_files')} s join _file_map m on m.old_id = s.id where m.existed and f.id = m.new_id`,
      )
      // The owner's manual match on the pushing side beats a file this machine could not match by itself.
      await client.query(
        `update movie_files f set title_id = s.title_id, status = s.status, reason = s.reason, season = s.season,
                episode = s.episode, absolute_episode = s.absolute_episode
         from ${stage('movie_files')} s join _file_map m on m.old_id = s.id
         where m.existed and f.id = m.new_id and f.status <> 'matched' and s.status = 'matched'`,
      )
    }
    if (has('movie_plays') && has('movie_files')) {
      await fill('movie_plays', {
        omit: ['id'],
        // A stream that was still on screen when the push was made has ended as far as this machine can tell.
        map: { file_id: 'm.new_id', ended_at: `case when s.source = 'stream' then coalesce(s.ended_at, s.updated_at) else s.ended_at end` },
        join: 'left join _file_map m on m.old_id = s.file_id',
        where: `(s.file_id is null or m.new_id is not null) and not exists (
          select 1 from movie_plays p where p.host = s.host and p.source = s.source and p.started_at = s.started_at
            and p.file_id is not distinct from m.new_id and p.stream_session is not distinct from s.stream_session)`,
        order: 's.id',
        tail: '',
      })
    }

    // Movie ids: the pushed ones win, and a local id that collides is issued again.
    if (has('movie_ids')) {
      const same = `s.title_id = l.title_id and s.season is not distinct from l.season and s.episode is not distinct from l.episode`
      await client.query(
        `create temp table _displaced on commit drop as
         select l.title_id, l.season, l.episode from movie_ids l
         where exists (select 1 from ${stage('movie_ids')} s where s.id = l.id) and not exists (select 1 from ${stage('movie_ids')} s where ${same})`,
      )
      await client.query(`delete from movie_ids l using ${stage('movie_ids')} s where s.id = l.id or (${same})`)
      await fill('movie_ids', { tail: '' })
      if (push.movieIdSeq >= 0) {
        await client.query(`select setval('movie_id_seq', greatest($1::bigint, (select case when is_called then last_value else 0 end from movie_id_seq)), true)`, [
          push.movieIdSeq,
        ])
      }
      await client.query('insert into movie_ids (title_id, season, episode) select title_id, season, episode from _displaced')
    }

    // Streaming. How a title played on the pushing machine becomes how it plays here, where this machine has no row of its own.
    for (const table of ADOPTED_TABLES) await fill(table, { map: { host: here }, where: `s.host = ${lit(push.host)}` })
    await fill('movie_site_titles', { omit: ['id'], map: { host: here }, where: `s.host = ${lit(push.host)}`, order: 's.id' })
    // The seed's providers come from the code at every start; only the ones /update-cloud-source added are carried.
    await fill('stream_providers', { where: 's.origin_site is not null' })
    if (has('stream_torrent_marks')) {
      const t = 'stream_torrent_marks'
      await fill(t, {
        tail: `on conflict (info_hash) do update set
          name = coalesce(${t}.name, excluded.name),
          tag_languages = coalesce(${t}.tag_languages, excluded.tag_languages),
          heard_language = coalesce(${t}.heard_language, excluded.heard_language),
          heard_probability = case when ${t}.heard_language is null then excluded.heard_probability else ${t}.heard_probability end,
          heard_at = case when ${t}.heard_language is null then excluded.heard_at else ${t}.heard_at end,
          blacklisted_at = coalesce(${t}.blacklisted_at, excluded.blacklisted_at),
          blacklist_reason = case when ${t}.blacklisted_at is null then excluded.blacklist_reason else ${t}.blacklist_reason end`,
      })
    }
    // The play log stays the pushing machine's: its rows keep their host.
    await fill('stream_play_log', {
      omit: ['id'],
      where: `not exists (select 1 from stream_play_log p where p.host = s.host and p.asked_at = s.asked_at and p.kind = s.kind and p.tmdb_id = s.tmdb_id)
        and (s.session is null or not exists (select 1 from stream_play_log p where p.session = s.session))`,
      order: 's.id',
      tail: '',
    })

    await client.query(
      `insert into app_settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [MOVIES_TRANSFER_KEY, JSON.stringify({ push: push.id, from: push.host, pushed_at: push.at, at: (options.now?.() ?? new Date()).toISOString(), rows: written })],
    )
    await client.query('commit')
  } catch (err) {
    await client.query('rollback').catch(() => {})
    throw err
  } finally {
    client.release()
  }
  return written
}
