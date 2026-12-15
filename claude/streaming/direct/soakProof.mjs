// The soak Chrome's throttling proof (`cli.mjs soak-proof`): serves a short looping clip from WSL
// loopback, plays it in the soak Chrome's off-screen window and compares the media time it played
// with the page's own wall time. Windows Chrome reaches the server at http://127.0.0.1:<port>
// through WSL's localhost forwarding, as it reaches the daemon at http://localhost:7317. The host
// differs from the daemon's on purpose: cdp.ps1 matches a tab by host, so the proof gets a tab of
// its own and never navigates a soak player's tab.
//
// The clip (soak-proof.mp4: 20 s, 320x180, H.264 with an AAC tone, so Chrome treats it as a film
// with sound) was made with:
//   ffmpeg -f lavfi -i testsrc2=size=320x180:rate=24 -f lavfi -i sine=frequency=440:sample_rate=44100 -t 20 \
//     -c:v libx264 -preset veryslow -crf 40 -pix_fmt yuv420p -profile:v baseline -c:a aac -b:a 24k -ac 1 \
//     -movflags +faststart claude/streaming/direct/soak-proof.mp4
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChromeError, evaluateInChrome, sleep } from '../chrome.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROOF_PAGE = path.join(HERE, 'soak-proof.html');
export const PROOF_VIDEO = path.join(HERE, 'soak-proof.mp4');
export const DEFAULT_PROOF_SECONDS = 60;
export const MIN_PROOF_SECONDS = 5;
/** The played time a soak window must reach, as a share of the wall time. */
export const PASS_RATIO = 0.95;
/** Reads of the page's status, PROOF_START_WAIT_MS apart, before the clip must be playing. */
export const PROOF_START_TRIES = 30;
export const PROOF_START_WAIT_MS = 1000;

export const STATUS_EXPRESSION = "(() => { const p = window.soakProof; return p ? p.status() : { origin: location.origin, playing: false, error: null }; })()";
export const READ_EXPRESSION = "(() => { const p = window.soakProof; return p ? p.read() : null; })()";
export const STOP_EXPRESSION = "(() => { const p = window.soakProof; return p ? p.stop() : 'ok'; })()";

/** The bytes a Range header asks for: null for the whole file, 'unsatisfiable' when it cannot be served. */
export function byteRange(header, size) {
  if (header === undefined) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (m === null || (m[1] === '' && m[2] === '')) return 'unsatisfiable';
  const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  return start <= end && start < size ? { start, end } : 'unsatisfiable';
}

/**
 * Serves the proof page at / and the clip at /soak-proof.mp4 (with byte ranges, as Chrome asks for
 * a video) on 127.0.0.1 at a free port. Resolves { origin, close }; close() also drops the
 * connections Chrome keeps open.
 */
export function startProofServer({ page = PROOF_PAGE, video = PROOF_VIDEO } = {}) {
  const html = readFileSync(page);
  const size = statSync(video).size;
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(html);
      return;
    }
    if (pathname !== '/soak-proof.mp4') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const range = byteRange(req.headers.range, size);
    if (range === 'unsatisfiable') {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      res.end();
      return;
    }
    const { start, end } = range ?? { start: 0, end: size - 1 };
    res.writeHead(range === null ? 200 : 206, {
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
      'content-length': String(end - start + 1),
      ...(range === null ? {} : { 'content-range': `bytes ${start}-${end}/${size}` }),
    });
    createReadStream(video, { start, end }).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        origin: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

/**
 * The printed answer for one reading of the page. `passed` needs the played share at PASS_RATIO or
 * more AND a window that was off every screen, not minimized and visible to the page: a reading
 * from a window on screen, or from a minimized (hidden) one, says nothing about the soak window.
 */
export function proofVerdict(seconds, origin, reading) {
  const number = (v) => typeof v === 'number' && Number.isFinite(v);
  if (
    reading === null || typeof reading !== 'object' || reading.origin !== origin ||
    !number(reading.played_s) || !number(reading.wall_s) || reading.wall_s <= 0 ||
    reading.hidden === null || typeof reading.hidden !== 'object'
  ) {
    return { ok: false, error: 'unreadable', detail: String(JSON.stringify(reading ?? null)).slice(0, 200) };
  }
  if (reading.error) return { ok: false, error: 'not_playing', detail: String(reading.error) };
  const round = (v) => Math.round(v * 1000) / 1000;
  const playedRatio = round(Math.min(1, reading.played_s / reading.wall_s));
  const hidden = reading.hidden;
  const passed = playedRatio >= PASS_RATIO && hidden.off_screen === true && hidden.minimized === false && hidden.visibility_state === 'visible';
  return {
    ok: true,
    passed,
    seconds,
    played_ratio: playedRatio,
    played_s: round(reading.played_s),
    wall_s: round(reading.wall_s),
    loops: reading.loops ?? 0,
    stalls: reading.stalls ?? 0,
    dropped_frames: reading.dropped_frames ?? null,
    hidden,
  };
}

/**
 * Plays the clip in the soak Chrome (every evaluation goes with { screen: 'soak' } and nothing
 * else: never shown, never the streaming Chrome) for `seconds`, then reads the page. Never throws.
 * `evaluate`, `wait` and `serve` are test seams (evaluateInChrome, sleep, startProofServer in use).
 */
export async function runSoakProof(seconds, { evaluate = evaluateInChrome, wait = sleep, serve = startProofServer } = {}) {
  let server;
  try {
    server = await serve();
  } catch (err) {
    return { ok: false, error: 'proof_server', detail: String(err?.message ?? err) };
  }
  const inSoak = (expression) => evaluate(server.origin, expression, { screen: 'soak' });
  try {
    const go = () => inSoak(`location.assign(${JSON.stringify(`${server.origin}/`)}); 'ok'`);
    // A Chrome that is just closing still answers its port and then drops the call; once more
    // starts a fresh one (as openInChrome does).
    await go().catch(async (err) => {
      if (!(err instanceof ChromeError)) throw err;
      await wait(2500);
      return go();
    });
    let status = null;
    for (let i = 0; i < PROOF_START_TRIES; i++) {
      await wait(PROOF_START_WAIT_MS);
      status = await inSoak(STATUS_EXPRESSION).catch(() => null);
      // A page of an earlier proof (another port) is never the one measured.
      if (status?.origin !== server.origin) continue;
      if (status.error) return { ok: false, error: 'not_playing', detail: String(status.error) };
      if (status.playing) break;
    }
    if (status?.origin !== server.origin || status.playing !== true) {
      return { ok: false, error: 'not_playing', detail: 'the clip did not start in the soak Chrome' };
    }
    await wait(seconds * 1000);
    return proofVerdict(seconds, server.origin, await inSoak(READ_EXPRESSION));
  } catch (err) {
    return { ok: false, error: err instanceof ChromeError ? err.code : 'proof_failed', detail: String(err?.message ?? err) };
  } finally {
    await inSoak(STOP_EXPRESSION).catch(() => {});
    await server.close();
  }
}
