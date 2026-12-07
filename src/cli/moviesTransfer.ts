import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, type Config } from '../config.js';
import { closeDb, createDb, type Db } from '../db/client.js';
import { MoviesTransferError, pullMovies, pushMovies } from '../db/moviesTransfer.js';

const USAGE = [
  'usage: npm run movies:push [-- --url <postgres url>]',
  '       npm run movies:pull [-- --force] [-- --url <postgres url>]',
  '  push  stores this machine\'s Movies and Stream data in the hosted database (IMPORT_DATABASE_URL',
  '        of .env.local unless --url names another), in a schema of its own. It replaces the push before.',
  '  pull  merges the last push into this machine\'s database. It only adds: what this machine already',
  '        has stays. The daemon may keep running. A push already pulled is skipped unless --force.',
].join('\n');

/** Everything the command touches, injectable for tests. */
export interface MoviesTransferIo {
  loadConfig: () => Config;
  createDb: (url: string) => Db;
  closeDb: (db: Db) => Promise<void>;
  host: string;
  out: (line: string) => void;
  err: (line: string) => void;
}

export function defaultIo(): MoviesTransferIo {
  return {
    loadConfig: () => loadConfig(),
    createDb,
    closeDb,
    host: os.hostname(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

const total = (rows: Record<string, number>): number => Object.values(rows).reduce((a, n) => a + n, 0);

/** Returns the process exit code. */
export async function moviesTransfer(args: readonly string[], io: MoviesTransferIo): Promise<number> {
  const [command, ...rest] = args;
  let url: string | null = null;
  let force = false;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i]!;
    if (arg === '--force') force = true;
    else if (arg === '--url' && rest[i + 1] !== undefined) url = rest[(i += 1)]!;
    else {
      io.err(`movies:${command ?? ''}: unknown argument ${arg}`);
      io.err(USAGE);
      return 2;
    }
  }
  if (command === '--help' || command === '-h') {
    io.out(USAGE);
    return 0;
  }
  if (command !== 'push' && command !== 'pull') {
    io.err(USAGE);
    return 2;
  }
  const name = `movies:${command}`;

  let config: Config;
  try {
    config = io.loadConfig();
  } catch (err) {
    io.err(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  const hostedUrl = url ?? config.importDatabaseUrl ?? null;
  if (hostedUrl === null) {
    io.err(`${name}: no hosted database is known. Put IMPORT_DATABASE_URL in .env.local, or pass -- --url <postgres url>.`);
    return 1;
  }
  if (hostedUrl === config.databaseUrl) {
    io.err(`${name}: the hosted database is this machine's own database; nothing to do.`);
    return 1;
  }

  const local = io.createDb(config.databaseUrl);
  const hosted = io.createDb(hostedUrl);
  const where = new URL(hostedUrl).hostname;
  try {
    if (command === 'push') {
      io.out(`${name}: reading this machine's Movies and Stream data (${io.host}) and storing it on ${where}`);
      const push = await pushMovies(local, hosted, { host: io.host, log: (line) => io.out(`  ${line}`) });
      const rows = Object.values(push.tables).reduce((a, t) => a + t.rows, 0);
      const parts = Object.values(push.tables).reduce((a, t) => a + t.chunks, 0);
      io.out(`${name}: done, ${rows} rows of ${Object.keys(push.tables).length} tables in ${parts} parts. On the other machine: npm run movies:pull`);
      return 0;
    }
    io.out(`${name}: reading the last push from ${where}`);
    const result = await pullMovies(hosted, local, { host: io.host, force, log: (line) => io.out(`  ${line}`) });
    if (result.skipped) {
      io.out(`${name}: the push of ${result.push.at} from ${result.push.host} was already pulled here; nothing to do (-- --force merges it again)`);
      return 0;
    }
    for (const [table, n] of Object.entries(result.rows)) io.out(`  ${table}: ${n} rows written`);
    io.out(`${name}: done, the push of ${result.push.at} from ${result.push.host} is merged: ${total(result.rows)} rows written`);
    return 0;
  } catch (err) {
    io.err(`${name}: ${err instanceof MoviesTransferError ? err.message : err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    return 1;
  } finally {
    await io.closeDb(hosted).catch(() => {});
    await io.closeDb(local).catch(() => {});
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(path.resolve(entry)).href) {
  moviesTransfer(process.argv.slice(2), defaultIo()).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    },
  );
}
