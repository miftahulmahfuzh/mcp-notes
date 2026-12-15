> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/PLAN.md` phase 1. Source: `.workflows/plan/soak-screen/phase-1.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 1: The soak Chrome

**Plan set:** `SOAK_SCREEN_PLAN.md`
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Satisfies:** R1 — a second Chrome notesd starts itself for soak plays (own profile, own port, muted, off-screen, not throttled), never the owner's Chrome and never the streaming Chrome's tab, with the throttling risk proved on this machine
**Criteria:** R1.1, R1.2
**Depends on:** none
**Difficulty:** HARD
**Package:** `claude/streaming`

---

## Goal

After this phase `node claude/streaming/direct/cli.mjs open <daemon url> --screen soak` navigates a tab
of a second Chrome (profile `notesd-soak-chrome`, DevTools port 9334) that cdp.ps1 starts muted, with
autoplay and without background throttling, its window kept beside every monitor and never shown,
focused or made full screen. Nothing in that path talks to port 9333. `cli.mjs soak-proof` plays a
local clip in that off-screen window and reports the media time played against the page's own wall
time, and it has been run for real on this machine at 95 % or more. No daemon code changes: the soak
open is reached by phase 3.

## Interface Contract

The reconciler reads this section to detect cross-phase conflicts. Be exact and exhaustive.

**Deletes:** the hard-coded `$ProfileName = 'notesd-stream-chrome'` assignment (`claude/streaming/cdp.ps1:29`); it becomes a parameter with the same default.
**Renames:** none
**Creates:**
- `cdp.ps1` parameters `-ProfileName` (`[ValidatePattern('^notesd-[a-z0-9-]+$')]`, default `notesd-stream-chrome`) and `-Soak` (switch). `-Port` already exists (`cdp.ps1:10`, default 9333) and is kept as is. New failure codes printed as `{cdp_error, detail}`: `soak_refused` (`-Soak` with the streaming profile or port 9333, or with `-Show` / a `-WindowState` other than `normal` / `-CloseOtherTabs` / `-CloseHosts`) and `no_window` (the soak Chrome's window could not be found or placed).
- `chrome.mjs`: `SOAK_PROFILE = 'notesd-soak-chrome'`, `SOAK_PORT = 9334`, `cdpArgs(script, origin, expression, options)` (the argument list `evaluateInChrome` hands powershell.exe; pure, exported for tests).
- `direct/cli.mjs`: flags `--screen <soak>` (on `open` only) and `--seconds <n>` (on `soak-proof` only); command `soak-proof`; `main` io seam `proof`.
- `claude/streaming/direct/soakProof.mjs`: `PROOF_PAGE`, `PROOF_VIDEO`, `DEFAULT_PROOF_SECONDS = 60`, `MIN_PROOF_SECONDS = 5`, `PASS_RATIO = 0.95`, `PROOF_START_TRIES`, `PROOF_START_WAIT_MS`, `STATUS_EXPRESSION`, `READ_EXPRESSION`, `STOP_EXPRESSION`, `byteRange`, `startProofServer`, `proofVerdict`, `runSoakProof`.
- `claude/streaming/direct/soak-proof.html` (the proof page, exposes `window.soakProof`), `claude/streaming/direct/soak-proof.mp4` (20 s 320x180 H.264+AAC clip, about 235 KB).
- `tests/unit/scripts/soakChrome.test.ts`.

**Signature changes:**
- `evaluateInChrome(origin, expression, { frameMatch, show, windowState, closeOtherTabs, closeHosts, timeoutS })` -> same plus `screen: 'main' | 'soak'` (default `'main'`). `'soak'` adds `-ProfileName notesd-soak-chrome -Port 9334 -Soak` and throws when combined with `show`, a non-`normal` `windowState`, `closeOtherTabs` or `closeHosts`. `'main'` produces exactly today's arguments.
- `openInChrome(url, { fullscreen })` -> `openInChrome(url, { fullscreen, screen = 'main' })`. With `screen: 'soak'` it evaluates once (one retry on a `ChromeError`) `location.assign(<whole href>)` with options `{ screen: 'soak' }` and nothing else, never calls `start()`, and answers `{ ok: true, url, screen: 'soak', fullscreen: false, started: null }` or `{ ok: false, url, error, detail }`.
- `parseArgs(['open', url, '--screen', 'soak'])` -> `{ command: 'open', url, fullscreen: false, screen: 'soak' }` (the `screen` key is present only when given, so today's `{ command, url, fullscreen }` is unchanged). `--screen` takes only `soak`; `--screen soak` with `--fullscreen` is a usage error (exit 2).
- `parseArgs(['soak-proof', '--seconds', n])` -> `{ command: 'soak-proof', seconds }` (default 60, minimum 5).
- `cli.mjs soak-proof` prints `{ ok: true, passed, seconds, played_ratio, played_s, wall_s, loops, stalls, dropped_frames, hidden: { visibility_state, focused, off_screen, minimized, window: { x, y, width, height } } }` or `{ ok: false, error, detail }`. Exit 0 only when `ok && passed`; `passed` is `played_ratio >= 0.95` **and** the window was off-screen, not minimized and `visible` to the page. C1 names exit 0 at `played_ratio >= 0.95`; the three window conditions are a tightening (a reading from a visible or minimized window proves nothing about the soak window, and the player page stops asking for torrent status while `document.visibilityState` is `hidden`, `web/src/stream/controller.test.tsx:1448`). C1's keys `ok`, `seconds`, `played_ratio`, `hidden` are all present.
- The soak flags C1 lists are all passed; `--disable-background-media-suspend` is added beside them (Chrome ignores a switch it does not know).

**Requires (from earlier phases):** none.
**Leaves alone (owned by others):** everything under `src/`, `web/`, `docs/guide/`, `CLAUDE.md`; `tests/fixtures/direct-stream/fake-cli.mjs` (phase 3); `.claude/skills/verify-notesd/*` (phase 6); `claude/streaming/torrent/tab.ps1`, `torrent/browser.mjs`, `play.mjs`, `sites/*`, `direct/sniff.ps1` (they keep driving the streaming Chrome with cdp.ps1's defaults and are not edited).

## Files

| File | Action | What changes |
|---|---|---|
| `claude/streaming/direct/soak-proof.mp4` | create | the proof clip, generated once with ffmpeg (Step 1) |
| `claude/streaming/direct/soak-proof.html` | create | the proof page: plays the clip, counts played media time against `performance.now()`, reports the window's placement |
| `claude/streaming/direct/soakProof.mjs` | create | loopback server for page and clip, the proof run, the verdict |
| `claude/streaming/cdp.ps1` | modify (whole file given) | `-ProfileName`, `-Soak`, the soak refusals (`:26-35` region), the soak start flags (`:52-72`), `Set-SoakWindow` (new, after `:47`), the escaped profile match in the `-Show` block (`:181-182`) |
| `claude/streaming/chrome.mjs` | modify (whole file given) | `SOAK_PROFILE`, `SOAK_PORT`, `cdpArgs`, `screen` option (`:25-60`) |
| `claude/streaming/direct/cli.mjs` | modify | header usage `:4-15`, imports `:20-30`, `USAGE` `:38-39`, `VALUE_FLAGS` `:62`, `parseArgs` `open` case `:145-148` + new `soak-proof` case, `openInChrome` `:271-321` + new `openInSoakChrome`, `main` `:364-423` |
| `tests/unit/scripts/soakChrome.test.ts` | create | the phase's unit tests (no Chrome, no network beyond a loopback server the test starts) |
| `.workflows/plan/soak-screen/phase-1-proof.json` | create (evidence) | the real J1/J2 run's record, `{at, what, open, before, after, proof}` (Step 8); phase 6's guide reads its numbers from it |

## Implementation Steps

### Step 1: The proof clip
**File:** `claude/streaming/direct/soak-proof.mp4` (new)
**Change:** Generate the clip once and commit it. It has a sound track on purpose: Chrome treats a video without audio differently in the background, and every film the soak plays has sound (the soak Chrome mutes it with `--mute-audio`, the element itself is not muted).
**Code:**
```sh
cd /home/miftah/.worktrees/mcp-notes/soak-screen
ffmpeg -v error -y -f lavfi -i "testsrc2=size=320x180:rate=24" -f lavfi -i "sine=frequency=440:sample_rate=44100" -t 20 \
  -c:v libx264 -preset veryslow -crf 40 -pix_fmt yuv420p -profile:v baseline -c:a aac -b:a 24k -ac 1 \
  -movflags +faststart claude/streaming/direct/soak-proof.mp4
ls -l claude/streaming/direct/soak-proof.mp4   # about 235 KB; the unit test caps it at 400 KB
ffprobe -v error -show_entries format=duration -of csv=p=0 claude/streaming/direct/soak-proof.mp4   # 20.000000
```
**Impact:** one binary file in the repo; nothing reads it until Step 3.

### Step 2: The proof page
**File:** `claude/streaming/direct/soak-proof.html` (new)
**Change:** A page with a `<title>` (cdp.ps1 only picks a tab that has one), a looping `<video>` of the clip, and `window.soakProof` with `status()`, `read()` and `stop()`. Played time is the sum of `currentTime` advances seen on `timeupdate` and at `read()`; a loop back to the start adds what was left of the clip plus the new position. A stretch nothing reported is never guessed upward, so any throttling shows as a lower ratio. Wall time is `performance.now()` from the first `playing` event to the `read()`. The window's placement is read from the page itself: `off_screen` when the window's rectangle does not meet the screen Chrome assigns it (the one it overlaps most, else the nearest), `minimized` when Windows parked it at -32000.
**Code:**
```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>notesd soak proof</title>
<style>html, body { margin: 0; height: 100%; background: #000; } video { width: 100%; height: 100%; }</style>
</head>
<body>
<video id="clip" src="soak-proof.mp4" loop playsinline preload="auto"></video>
<script>
(() => {
  // The media time the clip played against the page's own wall time, from the first 'playing'.
  // A loop back to the start adds what was left of the clip; a stretch nothing reported is never
  // guessed upward, so a throttled window shows as a lower ratio, never a higher one.
  const video = document.getElementById('clip');
  const state = { startedAt: null, lastT: null, playedS: 0, loops: 0, stalls: 0, error: null, stopped: false };
  const advance = () => {
    if (state.startedAt === null || state.stopped) return;
    const t = video.currentTime;
    if (state.lastT !== null) {
      if (t >= state.lastT) {
        state.playedS += t - state.lastT;
      } else {
        state.playedS += Math.max(0, video.duration - state.lastT) + t;
        state.loops += 1;
      }
    }
    state.lastT = t;
  };
  video.addEventListener('playing', () => {
    if (state.startedAt === null) {
      state.startedAt = performance.now();
      state.lastT = video.currentTime;
    }
  });
  video.addEventListener('timeupdate', advance);
  video.addEventListener('waiting', () => {
    if (state.startedAt !== null) state.stalls += 1;
  });
  video.addEventListener('error', () => {
    state.error = 'media_error';
  });
  // Where the window is, as the page sees it. Chrome gives a window the screen it overlaps most
  // (the nearest one when it overlaps none), so no overlap with it means no overlap with any.
  const placement = () => {
    const x = window.screenX;
    const y = window.screenY;
    const width = window.outerWidth;
    const height = window.outerHeight;
    const s = window.screen;
    const offScreen = x >= s.availLeft + s.availWidth || x + width <= s.availLeft || y >= s.availTop + s.availHeight || y + height <= s.availTop;
    return {
      visibility_state: document.visibilityState,
      focused: document.hasFocus(),
      off_screen: offScreen,
      minimized: x <= -32000 && y <= -32000,
      window: { x, y, width, height },
    };
  };
  window.soakProof = {
    status: () => ({ origin: location.origin, playing: state.startedAt !== null && !video.paused, error: state.error }),
    read: () => {
      advance();
      const wallS = state.startedAt === null ? 0 : (performance.now() - state.startedAt) / 1000;
      const quality = typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null;
      return {
        origin: location.origin,
        played_s: state.playedS,
        wall_s: wallS,
        loops: state.loops,
        stalls: state.stalls,
        dropped_frames: quality ? quality.droppedVideoFrames : null,
        error: state.error,
        hidden: placement(),
      };
    },
    stop: () => {
      state.stopped = true;
      video.pause();
      video.removeAttribute('src');
      video.load();
      return 'ok';
    },
  };
  video.play().catch((err) => {
    state.error = 'autoplay_refused: ' + err.name;
  });
})();
</script>
</body>
</html>
```
**Impact:** none until served (Step 3). The unit tests run this script in a `node:vm` context through its public `window.soakProof`.

### Step 3: The proof module
**File:** `claude/streaming/direct/soakProof.mjs` (new)
**Change:** A loopback server (127.0.0.1, ephemeral port) for the page at `/` and the clip at `/soak-proof.mp4` with byte ranges; `runSoakProof(seconds, seams)` that navigates the soak Chrome's tab to the page, waits until the clip plays, waits `seconds`, reads the page, stops the clip and closes the server; `proofVerdict` that turns the page's reading into the printed answer.

Windows Chrome reaches the server through WSL's localhost forwarding exactly as it reaches the daemon (`http://localhost:7317`, bound to 127.0.0.1 in `src/daemon.ts:97`). Checked while planning: a server bound to `127.0.0.1:<ephemeral>` in WSL answered 200 to `Invoke-WebRequest` from `powershell.exe` at both `http://127.0.0.1:<port>/` and `http://localhost:<port>/`. The proof uses the host `127.0.0.1` on purpose: cdp.ps1 picks a tab by host only (`Get-HostOf`, `cdp.ps1:96`), and the soak player pages phase 3 opens are on `localhost` (`src/directStream/start.ts:151`), so the proof gets a tab of its own and never navigates a soak player away. Later proofs reuse the proof's tab (same host), so tabs do not pile up.
**Code:**
```js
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
```
**Impact:** new module; `cli.mjs` imports it in Step 6. Verify this step alone: `node -e "import('/home/miftah/.worktrees/mcp-notes/soak-screen/claude/streaming/direct/soakProof.mjs').then(async (m) => { const s = await m.startProofServer(); const r = await fetch(s.origin + '/soak-proof.mp4', { headers: { range: 'bytes=0-9' } }); console.log(r.status, r.headers.get('content-range')); await s.close(); })"` prints `206 bytes 0-9/<size>`.

### Step 4: cdp.ps1 — the soak Chrome
**File:** `claude/streaming/cdp.ps1` (whole file; the regions changed are `:1-29` (header, param block, the removed profile assignment, the soak refusals), `:45-72` (soak placement helpers, the start flags), `:181-182` (escaped profile match). Every other line is today's, byte for byte, including the two duplicated reopen blocks at `:91-94` and `:117-129`, which this phase does not touch.)
**Change:**
- `-ProfileName` becomes a parameter with today's value as default, limited to `notesd-*` folder names so no caller can point it at the owner's everyday profile. `-Port` already is a parameter.
- `-Soak` is refused before anything talks to a Chrome when it names the streaming profile or port 9333, or comes with `-Show`, a `-WindowState` other than `normal`, `-CloseOtherTabs` or `-CloseHosts`.
- With `-Soak` Chrome starts minimized (as the streaming Chrome does, which takes no focus) with the soak flags and `--window-position` beside the virtual screen. On every `-Soak` call `Set-SoakWindow` finds the browser process of the profile and, when its window is minimized or touches any monitor, sets its placement to a normal window beside the virtual screen with `SW_SHOWNOACTIVATE` (shown in its restored place without taking the foreground). It never calls `Page.bringToFront`, `Browser.setWindowBounds`, `AppActivate` or `SendKeys`. CDP's `Browser.setWindowBounds` is not used for this because restoring a minimized Chrome window through it activates the window.
- The `-Show` block matches the profile as text (`[regex]::Escape`), so it stays right for any `-ProfileName`.
**Code:**
```powershell
# The Windows half of the streaming skills (/idlix, /lk21, ...). It evaluates one JavaScript
# expression in a tab of a real Chrome over the DevTools protocol and prints the protocol's reply
# as one line of JSON. Chrome runs with its own profile folder, apart from the user's everyday
# Chrome, and is started minimized when it is not already up. WSL cannot reach Windows loopback,
# which is why this half is PowerShell.
#
# Two Chromes are driven this way, each with its own profile folder and debugging port: the
# streaming Chrome (notesd-stream-chrome on 9333, the defaults), where the owner watches, and with
# -Soak the soak Chrome (notesd-soak-chrome on 9334), where soak plays run muted in a window kept
# beside the screen. The soak Chrome is never shown, focused or made full screen.
param(
  # The site: where a new tab opens, and which tabs count as the site's own.
  [Parameter(Mandatory = $true)][string]$Origin,
  [Parameter(Mandatory = $true)][string]$JsB64,
  # The Chrome's own profile folder under %LOCALAPPDATA%: always one notesd made, never the user's
  # everyday profile.
  [ValidatePattern('^notesd-[a-z0-9-]+$')][string]$ProfileName = 'notesd-stream-chrome',
  [int]$Port = 9333,
  [int]$TimeoutS = 45,
  # Evaluate inside the embedded frame whose address matches this pattern (a player on another
  # host) and not in the site's own page. The answer is { cdp_error: no_frame } when there is none.
  [string]$FrameMatch = '',
  # Take the window out of the taskbar and put the tab in front before evaluating.
  [switch]$Show,
  # With -Show: 'normal', or 'fullscreen' for the whole window, as F11 does.
  [string]$WindowState = 'normal',
  # Close every tab that is not on the site: the advertising tabs a click on a player opens.
  # They take the front, and a site's countdown stops while its own tab is behind one.
  [switch]$CloseOtherTabs,
  # Close every tab on these hosts (comma-separated): the streaming sites' tabs, whose film would
  # go on playing behind the daemon's own player page. Other tabs are left alone.
  [string]$CloseHosts = '',
  # The soak Chrome: started muted, with autoplay and without background throttling, its window kept
  # beside every screen and never brought forward. Needs a -ProfileName and a -Port of its own, and
  # is refused with -Show, -WindowState, -CloseOtherTabs or -CloseHosts.
  [switch]$Soak
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Fail([string]$code, [string]$detail) {
  Write-Output (@{ cdp_error = $code; detail = $detail } | ConvertTo-Json -Compress)
  exit 3
}

# Refused before anything talks to a Chrome: a soak call never reaches the streaming Chrome, and
# never shows a window.
if ($Soak) {
  if ($ProfileName -eq 'notesd-stream-chrome' -or $Port -eq 9333) {
    Fail 'soak_refused' 'the soak Chrome has a profile and a port of its own, never the streaming Chrome''s'
  }
  if ($Show -or $WindowState -ne 'normal' -or $CloseOtherTabs -or $CloseHosts) {
    Fail 'soak_refused' 'the soak Chrome is never shown, made full screen or cleared of tabs'
  }
}

function Test-Chrome {
  try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}

# Windows PowerShell hands the JSON array back as one object; the pipe unrolls it.
function Get-Targets {
  try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 3 | ForEach-Object { $_ } } catch { }
}

function Get-HostOf([string]$url) {
  try { return ([Uri]$url).Host } catch { return '' }
}

# The soak window's size, and where it lives: to the right of the whole virtual screen (every
# monitor), so no part of it is on any screen.
$SoakWidth = 1280
$SoakHeight = 720
function Get-SoakBounds {
  Add-Type -AssemblyName System.Windows.Forms
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  return @{ ScreenLeft = $vs.Left; ScreenTop = $vs.Top; ScreenRight = $vs.Right; ScreenBottom = $vs.Bottom; X = $vs.Right + 2000; Y = $vs.Top }
}

$SoakWindowCode = @'
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
[StructLayout(LayoutKind.Sequential)] public struct WINDOWPLACEMENT { public int length; public int flags; public int showCmd; public POINT ptMinPosition; public POINT ptMaxPosition; public RECT rcNormalPosition; }
[DllImport("user32.dll")] private static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT placement);
[DllImport("user32.dll")] private static extern bool SetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT placement);
[DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
[DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
private const int SW_SHOWNOACTIVATE = 4;
// "off" when the window is a normal window that touches no part of the screen rectangle; otherwise
// it is given that placement beside the screen and shown there without taking the foreground
// ("moved"). Anything else names what failed.
public static string Place(IntPtr hWnd, int screenLeft, int screenTop, int screenRight, int screenBottom, int left, int top, int width, int height) {
  RECT now;
  if (!IsIconic(hWnd) && GetWindowRect(hWnd, out now) && (now.Left >= screenRight || now.Right <= screenLeft || now.Top >= screenBottom || now.Bottom <= screenTop)) return "off";
  WINDOWPLACEMENT p = new WINDOWPLACEMENT();
  p.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
  if (!GetWindowPlacement(hWnd, ref p)) return "no_placement";
  p.flags = 0;
  p.showCmd = SW_SHOWNOACTIVATE;
  p.rcNormalPosition.Left = left;
  p.rcNormalPosition.Top = top;
  p.rcNormalPosition.Right = left + width;
  p.rcNormalPosition.Bottom = top + height;
  return SetWindowPlacement(hWnd, ref p) ? "moved" : "not_moved";
}
'@

# Puts the soak Chrome's window beside the screen, on every soak call: Windows may move a window
# back onto a screen when the monitors change. The browser process is the one of this profile
# without a --type argument; its window may take a moment to appear after a start.
function Set-SoakWindow($bounds) {
  Add-Type -Namespace NotesdSoak -Name Window -MemberDefinition $SoakWindowCode
  while ($true) {
    $browser = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" |
      Where-Object { $_.CommandLine -match [regex]::Escape($ProfileName) -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    $hwnd = [IntPtr]::Zero
    if ($browser) {
      try { $hwnd = (Get-Process -Id $browser.ProcessId -ErrorAction Stop).MainWindowHandle } catch { $hwnd = [IntPtr]::Zero }
    }
    if ($hwnd -ne [IntPtr]::Zero) { break }
    if ((Get-Date) -gt $deadline) { Fail 'no_window' "no window of the Chrome with the profile $ProfileName" }
    Start-Sleep -Milliseconds 500
  }
  $placed = [NotesdSoak.Window]::Place($hwnd, $bounds.ScreenLeft, $bounds.ScreenTop, $bounds.ScreenRight, $bounds.ScreenBottom, $bounds.X, $bounds.Y, $SoakWidth, $SoakHeight)
  if ($placed -ne 'off' -and $placed -ne 'moved') { Fail 'no_window' "the soak window could not be put beside the screen: $placed" }
}

$originHost = ([Uri]$Origin).Host
$deadline = (Get-Date).AddSeconds($TimeoutS)
$soakBounds = if ($Soak) { Get-SoakBounds } else { $null }

if (-not (Test-Chrome)) {
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
  if (-not $chrome) { Fail 'no_chrome' 'chrome.exe was not found' }
  # Chrome refuses a debugging port on the default profile, so this one has its own folder.
  $profileDir = Join-Path $env:LOCALAPPDATA $ProfileName
  $chromeArgs = @(
    "--remote-debugging-port=$Port", "--user-data-dir=`"$profileDir`"",
    '--no-first-run', '--no-default-browser-check', '--start-minimized'
  )
  if ($Soak) {
    # Silent, starting a film without a click, and running at full speed although nobody sees it:
    # timers, the renderer and media are never slowed for a window in the background. The window
    # opens beside the screen; Set-SoakWindow keeps it there.
    $chromeArgs += @(
      '--mute-audio', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows', '--disable-background-media-suspend',
      "--window-position=$($soakBounds.X),$($soakBounds.Y)", "--window-size=$SoakWidth,$SoakHeight"
    )
  }
  # Without this a window covered by another one counts as hidden, and a site's countdown
  # before a film stops until the window is uncovered.
  $chromeArgs += @('--disable-features=CalculateNativeWinOcclusion', $Origin)
  Start-Process -FilePath $chrome -WindowStyle Minimized -ArgumentList $chromeArgs
  while (-not (Test-Chrome)) {
    if ((Get-Date) -gt $deadline) { Fail 'chrome_not_reachable' "nothing answers on port $Port" }
    Start-Sleep -Milliseconds 500
  }
}

if ($Soak) { Set-SoakWindow $soakBounds }

if ($CloseOtherTabs) {
  Get-Targets | Where-Object { $_.type -eq 'page' -and $_.url -notmatch '^(chrome|about|devtools):' -and (Get-HostOf $_.url) -ne $originHost } | ForEach-Object {
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { }
  }
}

if ($CloseHosts) {
  $closing = @($CloseHosts.Split(',') | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ -and $_ -ne $originHost })
  Get-Targets | Where-Object { $_.type -eq 'page' -and ($closing -contains (Get-HostOf $_.url).ToLower()) } | ForEach-Object {
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { }
  }
}

# A tab on the site, loaded far enough to have a title; open one when there is none.
$tab = $null
$opened = $false
$openedId = ''
$reopened = $false
$started = Get-Date
$reopened = $false
$started = Get-Date
while (-not $tab) {
  $onSite = @(Get-Targets | Where-Object { $_.type -eq 'page' -and (Get-HostOf $_.url) -eq $originHost })
  $tab = $onSite | Where-Object { $_.title -and $_.title -ne $_.url -and $_.title -notmatch '^Just a moment' -and $_.title -ne $originHost } | Select-Object -First 1
  if ($tab) { break }
  if ($onSite.Count -eq 0 -and -not $opened) {
    $openedId = (Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:$Port/json/new?$Origin" -TimeoutSec 5).id
    $opened = $true
  }
  # The site moved: the tab opened on its address loaded on another host. The answer says where,
  # and the caller decides whether that host is the same site (idlix moves from z2 to z3 this way).
  if ($onSite.Count -eq 0 -and $openedId) {
    $mine = Get-Targets | Where-Object { $_.id -eq $openedId } | Select-Object -First 1
    if ($mine -and $mine.url -match '^https?://') {
      $landed = Get-HostOf $mine.url
      if ($landed -and $landed -ne $originHost -and $mine.title -and $mine.title -ne $mine.url -and $mine.title -notmatch '^Just a moment' -and $mine.title -ne $landed) {
        Fail 'moved' ("{0}://{1}" -f ([Uri]$mine.url).Scheme, ([Uri]$mine.url).Authority)
      }
    }
  }
  # A tab left on Chrome's own error page (the site did not answer when it was opened) never
  # loads by waiting: after a while it is closed and the site is opened once more. This is what
  # lets a second try get through once the network reaches the site again.
  if ($onSite.Count -gt 0 -and -not $reopened -and (Get-Date) -gt $started.AddSeconds(10)) {
    $onSite | ForEach-Object { try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { } }
    $openedId = (Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:$Port/json/new?$Origin" -TimeoutSec 5).id
    $reopened = $true
  }
  # A tab left on Chrome's own error page (the site did not answer when it was opened) never
  # loads by waiting: after a while it is closed and the site is opened once more. This is what
  # lets a retry get through once the network reaches the site again.
  if ($onSite.Count -gt 0 -and -not $reopened -and (Get-Date) -gt $started.AddSeconds(10)) {
    $onSite | ForEach-Object { try { Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/close/$($_.id)" -TimeoutSec 3 | Out-Null } catch { } }
    Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:$Port/json/new?$Origin" -TimeoutSec 5 | Out-Null
    $reopened = $true
  }
  if ((Get-Date) -gt $deadline) { Fail 'no_tab' "no loaded tab on $originHost" }
  Start-Sleep -Milliseconds 500
}

$js = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($JsB64))
$cts = New-Object System.Threading.CancellationTokenSource
$cts.CancelAfter([Math]::Max(5, [int]($deadline - (Get-Date)).TotalSeconds) * 1000)
$script:nextId = 0

function Open-Socket([string]$url) {
  $socket = New-Object System.Net.WebSockets.ClientWebSocket
  $socket.ConnectAsync([Uri]$url, $cts.Token).Wait()
  return $socket
}

# Sends one DevTools call and returns its reply as text; events (no id) are skipped.
function Invoke-Cdp($socket, [string]$method, $params) {
  $script:nextId++
  $id = $script:nextId
  $msg = @{ id = $id; method = $method; params = $params } | ConvertTo-Json -Depth 6 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($msg)
  $socket.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $bytes)), 'Text', $true, $cts.Token).Wait()
  $buf = New-Object byte[] 65536
  while ($true) {
    $ms = New-Object IO.MemoryStream
    do {
      $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $buf)
      $r = $socket.ReceiveAsync($seg, $cts.Token)
      $r.Wait()
      $ms.Write($buf, 0, $r.Result.Count)
    } while (-not $r.Result.EndOfMessage)
    $text = [Text.Encoding]::UTF8.GetString($ms.ToArray())
    if ($text.StartsWith("{`"id`":$id,")) { return $text }
  }
}

# userGesture: a click made by the expression counts as the user's, so a video may start with sound.
function Invoke-Expression-In($socket, [string]$expression) {
  return Invoke-Cdp $socket 'Runtime.evaluate' @{ expression = $expression; awaitPromise = $true; returnByValue = $true; userGesture = $true }
}

try {
  $page = Open-Socket $tab.webSocketDebuggerUrl
  if ($Show) {
    $window = (Invoke-Cdp $page 'Browser.getWindowForTarget' @{}) | ConvertFrom-Json
    Invoke-Cdp $page 'Browser.setWindowBounds' @{ windowId = $window.result.windowId; bounds = @{ windowState = 'normal' } } | Out-Null
    Invoke-Cdp $page 'Page.bringToFront' @{} | Out-Null
    # The page keeps behaving as focused when the user clicks into another window.
    Invoke-Cdp $page 'Emulation.setFocusEmulationEnabled' @{ enabled = $true } | Out-Null
    # A window behind another one may count as hidden, so it has to be the foreground window.
    # The browser process is the one without a --type argument; the profile is matched as text.
    $browser = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" |
      Where-Object { $_.CommandLine -match [regex]::Escape($ProfileName) -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    if ($browser) {
      $shell = New-Object -ComObject WScript.Shell
      # Windows lets a background program take the foreground only right after a key press; a
      # bare Alt is the usual one.
      $shell.SendKeys('%')
      $shell.AppActivate($browser.ProcessId) | Out-Null
      Start-Sleep -Milliseconds 300
    }
    # Full screen comes last, on the window that is already in front. Windows hides its taskbar
    # only while the foreground window covers the screen; going full screen first left Chrome's
    # "To exit full screen" bubble as the window AppActivate picked, and the taskbar stayed.
    if ($WindowState -ne 'normal') {
      Invoke-Cdp $page 'Browser.setWindowBounds' @{ windowId = $window.result.windowId; bounds = @{ windowState = $WindowState } } | Out-Null
    }
  }
  if ($FrameMatch) {
    $frame = Get-Targets | Where-Object { $_.type -eq 'iframe' -and $_.url -match $FrameMatch } | Select-Object -First 1
    if (-not $frame) { Fail 'no_frame' "no embedded frame matches $FrameMatch" }
    $text = Invoke-Expression-In (Open-Socket $frame.webSocketDebuggerUrl) $js
  } else {
    $text = Invoke-Expression-In $page $js
    # An expression that answers { click: { x, y } } asks for a real mouse click at that point of
    # the page. It reaches a player inside a frame from another host, which script cannot.
    $click = ($text | ConvertFrom-Json).result.result.value.click
    if ($click) {
      foreach ($type in 'mouseMoved', 'mousePressed', 'mouseReleased') {
        Invoke-Cdp $page 'Input.dispatchMouseEvent' @{ type = $type; x = [int]$click.x; y = [int]$click.y; button = 'left'; buttons = 1; clickCount = 1 } | Out-Null
      }
    }
  }
} catch {
  Fail 'cdp_failed' $_.Exception.GetBaseException().Message
}
Write-Output $text
```
**Impact:** a call without `-Soak`, `-ProfileName` or `-Port` takes exactly today's path (same Chrome arguments in the same order, same profile, same port; `Get-SoakBounds` and `Set-SoakWindow` are not reached). Check after the edit: `git diff -U0 origin/main -- claude/streaming/cdp.ps1` shows no change inside the tab loop, `Invoke-Cdp`, `Invoke-Expression-In` or the `$FrameMatch` branch.

### Step 5: chrome.mjs — the `screen` option
**File:** `claude/streaming/chrome.mjs` (whole file; changes are the header `:1-2`, the new constants and `cdpArgs` before `evaluateInChrome`, and `evaluateInChrome` `:25-60` building its arguments through `cdpArgs`)
**Change:** The argument list becomes the pure, exported `cdpArgs`, so a test can read exactly what cdp.ps1 would get. `screen: 'main'` (the default) adds nothing, so every existing caller (`play.mjs`, `torrent/browser.mjs`, `sites/*`, `direct/cli.mjs`) sends exactly today's arguments. `screen: 'soak'` adds `-ProfileName notesd-soak-chrome -Port 9334 -Soak`, and an option that would show the window or close tabs is refused before powershell.exe runs.
**Code:**
```js
// The WSL half of driving notesd's Chromes: starts cdp.ps1 through powershell.exe and reads its one
// line of JSON. Two Chromes, each with its own profile folder and debugging port: the streaming
// Chrome (cdp.ps1's defaults, where the owner watches) and the soak Chrome (screen: 'soak').
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
// The daemon runs under systemd without the Windows folders on its PATH, so name the usual place.
const POWERSHELL_PATH = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const POWERSHELL = existsSync(POWERSHELL_PATH) ? POWERSHELL_PATH : 'powershell.exe';
const CDP_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cdp.ps1');

/** The soak Chrome: a second Chrome notesd starts itself for soak plays, muted and off every screen. */
export const SOAK_PROFILE = 'notesd-soak-chrome';
export const SOAK_PORT = 9334;
const SCREENS = new Set(['main', 'soak']);

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** An error cdp.ps1 named, such as no_chrome or no_frame; `code` holds the name. */
export class ChromeError extends Error {
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

/**
 * powershell.exe's arguments for one cdp.ps1 call (`script` is cdp.ps1's Windows path). A streaming
 * call (screen 'main', the default) names no profile or port, so cdp.ps1's defaults, the streaming
 * Chrome, stand. A soak call names the soak Chrome and -Soak, and may not ask for anything that
 * shows a window or closes tabs. Throws on an unknown screen or a refused option.
 */
export function cdpArgs(script, origin, expression, { frameMatch = '', show = false, windowState = 'normal', closeOtherTabs = false, closeHosts = [], timeoutS = 45, screen = 'main' } = {}) {
  if (!SCREENS.has(screen)) throw new Error(`unknown screen: ${screen}`);
  if (screen === 'soak' && (show || windowState !== 'normal' || closeOtherTabs || closeHosts.length > 0)) {
    throw new Error('the soak Chrome is never shown, made full screen or cleared of tabs');
  }
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Origin', origin];
  args.push('-JsB64', Buffer.from(expression, 'utf8').toString('base64'), '-TimeoutS', String(timeoutS));
  if (frameMatch) args.push('-FrameMatch', frameMatch);
  if (show) args.push('-Show', '-WindowState', windowState);
  if (closeOtherTabs) args.push('-CloseOtherTabs');
  if (closeHosts.length > 0) args.push('-CloseHosts', closeHosts.join(','));
  if (screen === 'soak') args.push('-ProfileName', SOAK_PROFILE, '-Port', String(SOAK_PORT), '-Soak');
  return args;
}

/**
 * Runs one expression in the site's tab of a notesd Chrome and returns its value, or throws with a
 * short reason. The options are cdpArgs's:
 * - frameMatch: evaluate inside the embedded frame whose address matches (a player on another host).
 * - show: put the window in front first; windowState 'fullscreen' makes it fill the screen.
 * - closeOtherTabs: close the advertising tabs a player's clicks open.
 * - closeHosts: close the tabs on these hosts only (a streaming site's film, before the daemon's player opens).
 * - screen: 'main' (the streaming Chrome) or 'soak' (the soak Chrome, never shown).
 */
export async function evaluateInChrome(origin, expression, options = {}) {
  const timeoutS = options.timeoutS ?? 45;
  const { stdout: winScript } = await run('wslpath', ['-w', CDP_SCRIPT]);
  const args = cdpArgs(winScript.trim(), origin, expression, options);
  let stdout;
  try {
    // powershell.exe cannot start in a Linux-only folder.
    ({ stdout } = await run(POWERSHELL, args, { cwd: '/mnt/c', timeout: (timeoutS + 15) * 1000, maxBuffer: 8 * 1024 * 1024 }));
  } catch (err) {
    // cdp.ps1 exits 3 with its reason on stdout.
    stdout = err?.stdout;
    if (!stdout) throw new Error(`powershell: ${String(err?.message ?? err).split('\n')[0]}`);
  }
  const line = stdout.trim().split(/\r?\n/).pop() ?? '';
  let reply;
  try {
    reply = JSON.parse(line);
  } catch {
    throw new Error(`unreadable reply from Chrome: ${line.slice(0, 200)}`);
  }
  if (reply.cdp_error) throw new ChromeError(reply.cdp_error, reply.detail);
  const outer = reply.result ?? {};
  if (outer.exceptionDetails) throw new Error(`page error: ${outer.exceptionDetails.exception?.description ?? outer.exceptionDetails.text}`);
  return outer.result?.value;
}
```
**Impact:** `evaluateInChrome`'s callers pass no `screen` and get identical arguments (asserted in Step 7 against today's exact list).

### Step 6: cli.mjs — `open --screen soak` and `soak-proof`
**File:** `claude/streaming/direct/cli.mjs`

**6a. Header usage, `:4-15`** — replace the `open` usage line (`:7`) with these lines and keep the rest of the header as is:
```js
//   cli.mjs open <http://localhost:<port>/...> [--fullscreen | --screen soak]
//                                  --screen soak: in the soak Chrome (its own profile and port, muted, beside
//                                  the screen), never shown, focused or full screen, and never the streaming Chrome
//   cli.mjs soak-proof [--seconds <n>]
//                                  play a local clip in the soak Chrome's off-screen window for n s (default 60)
//                                  and report the media time played against the wall time; exit 0 at 95 % or more
```

**6b. Imports, after `:30`** — add:
```js
import { DEFAULT_PROOF_SECONDS, MIN_PROOF_SECONDS, runSoakProof } from './soakProof.mjs';
```

**6c. `USAGE`, `:38-39`** — replace with:
```js
export const USAGE =
  'resolve <movie|tv> <tmdbId> [season episode] [--only <name>] [--skip <name,name>] [--first <name>] [--providers <file>] [--health <file>] [--deadline-s <n>] [--audio-lang <code>] [--anime <AniList id>:<episode>] | providers [--providers <file>] [--health <file>] | open <http://localhost:<port>/...> [--fullscreen | --screen soak] | templates <site url> [--watch <film page>] [--episode <episode page>] [--no-chrome] [--from-tab] | gate <site url> [--deadline-s <n>] | soak-proof [--seconds <n>]';
```

**6d. `VALUE_FLAGS`, `:62`** — replace with:
```js
const VALUE_FLAGS = new Set(['--only', '--skip', '--first', '--providers', '--health', '--deadline-s', '--audio-lang', '--anime', '--watch', '--episode', '--screen', '--seconds']);
```

**6e. `parseArgs`'s `open` case, `:145-148`** — replace with the two cases below (the `soak-proof` case goes right after `open`, before `templates`). The `screen` key is added only when given, so `parseArgs(['open', url])` still answers exactly `{ command, url, fullscreen }`:
```js
    case 'open': {
      allow(['fullscreen', 'screen']);
      if (rest.length !== 1) throw new InputError('usage', 'open takes one address');
      if (flags.screen !== undefined && flags.screen !== 'soak') throw new InputError('usage', '--screen is soak');
      if (flags.screen === 'soak' && flags.fullscreen === true) throw new InputError('usage', 'the soak screen is never full screen');
      return { command, url: parseDaemonUrl(rest[0]), fullscreen: flags.fullscreen === true, ...(flags.screen === 'soak' ? { screen: 'soak' } : {}) };
    }
    case 'soak-proof': {
      allow(['seconds']);
      if (rest.length > 0) throw new InputError('usage', 'soak-proof takes no arguments');
      const seconds = flags.seconds === undefined ? DEFAULT_PROOF_SECONDS : wholeNumber(flags.seconds, MIN_PROOF_SECONDS);
      if (seconds === null) throw new InputError('usage', `--seconds is a whole number of seconds, ${MIN_PROOF_SECONDS} or more`);
      return { command, seconds };
    }
```

**6f. `openInChrome`, `:271-321`** — replace the doc comment and function with these two functions:
```js
/**
 * Opens a daemon page in the streaming Chrome, in front, full screen when asked. Never throws.
 * Other tabs are left alone: a resolve may have one open. Only a streaming site's tab is closed,
 * and only for a play that starts with sound: its film would go on playing behind this one. With `fullscreen` (and no `muted=1`),
 * it then calls the player's start() as a user gesture so the film plays with sound (D2); a page
 * that never exposes start() leaves `started: false` and the page's own muted start stands.
 *
 * Full screen is the page's own (start() asks for it), not the window's: the page can leave its
 * own full screen, so a double click, F or Esc works from the first play, while a window made
 * full screen as F11 does can only be left with F11. The window is made full screen only when the
 * page will not start (`muted=1`) or did not get the screen.
 * With `screen: 'soak'` the page opens in the soak Chrome instead (openInSoakChrome).
 * `evaluate` and `wait` are test seams (evaluateInChrome and sleep in use).
 */
export async function openInChrome(url, { fullscreen, screen = 'main' }, { evaluate = evaluateInChrome, wait = sleep } = {}) {
  if (screen === 'soak') return openInSoakChrome(url, { evaluate, wait });
  const target = new URL(url);
  const where = `${target.pathname}${target.search}${target.hash}`;
  const starts = wantsStart(url, fullscreen);
  const go = () => evaluate(target.origin, `location.assign(${JSON.stringify(where)}); 'ok'`, { show: true, windowState: fullscreen && !starts ? 'fullscreen' : 'normal', ...(starts ? { closeHosts: SITE_HOSTS } : {}) });
  try {
    // A Chrome that is just closing still answers its port and then drops the call. Once more
    // starts a fresh one (as claude/streaming/play.mjs does).
    await go().catch(async (err) => {
      if (!(err instanceof ChromeError)) throw err;
      await wait(2500);
      return go();
    });
  } catch (err) {
    return { ok: false, url, error: err instanceof ChromeError ? err.code : 'open_failed', detail: String(err?.message ?? err) };
  }
  let started = null;
  if (starts) {
    started = false;
    let ownFullscreen = false;
    for (let i = 0; i < START_TRIES && !started; i++) {
      await wait(START_WAIT_MS);
      try {
        // The tab is the one just navigated (cdp.ps1 picks the loaded tab on the daemon's host).
        const answer = await evaluate(target.origin, START_EXPRESSION, {});
        started = answer === 'started' || answer === 'windowed';
        ownFullscreen = answer === 'started';
      } catch {
        // The page is still loading (no title yet, so cdp.ps1 finds no tab): try again.
      }
    }
    if (!ownFullscreen) {
      // The page did not take the screen itself: the window does, as before.
      await evaluate(target.origin, "'ok'", { show: true, windowState: 'fullscreen' }).catch(() => {});
    }
  }
  return { ok: true, url, fullscreen, started };
}

/**
 * Opens a daemon page in the soak Chrome (SOAK_PROFILE on SOAK_PORT; cdp.ps1 -Soak starts it muted,
 * beside the screen). One evaluation with { screen: 'soak' } and nothing else: no window is shown,
 * focused or made full screen, no tab is closed, start() is never called (the page plays muted on
 * its own, Chrome's --mute-audio silences it), and nothing goes to the streaming Chrome. The whole
 * address is assigned, not only its path: cdp.ps1 picks a tab by host, and the soak Chrome's tab on
 * that host may be on another port. Never throws.
 */
async function openInSoakChrome(url, { evaluate, wait }) {
  const target = new URL(url);
  const go = () => evaluate(target.origin, `location.assign(${JSON.stringify(target.href)}); 'ok'`, { screen: 'soak' });
  try {
    // A Chrome that is just closing still answers its port and then drops the call: once more.
    await go().catch(async (err) => {
      if (!(err instanceof ChromeError)) throw err;
      await wait(2500);
      return go();
    });
  } catch (err) {
    return { ok: false, url, error: err instanceof ChromeError ? err.code : 'open_failed', detail: String(err?.message ?? err) };
  }
  return { ok: true, url, screen: 'soak', fullscreen: false, started: null };
}
```

**6g. `main`, `:364-423`** — replace with:
```js
/** Runs one command and prints one JSON object. Returns the exit code. Everything is injectable. */
export async function main(argv, io = {}) {
  const { sniff = sniffEmbed, ask = askInTab, gate = clearGate, open = openInChrome, proof = runSoakProof, readText = (file) => readFileSync(file, 'utf8'), print = printJson } = io;
  let args;
  let providers = [];
  let health = {};
  try {
    args = parseArgs(argv);
    if (args.command !== 'open' && args.command !== 'templates' && args.command !== 'gate' && args.command !== 'soak-proof') {
      providers = readProviders(readInput(readText, args.providersFile ?? SEED_PATH, 'bad_providers'));
      // Run by hand without --providers: the anime embeds come from their own seed.
      if (args.providersFile === null && args.command === 'resolve' && args.ref.anime !== null) {
        providers = [...providers, ...readProviders(readInput(readText, ANIME_SEED_PATH, 'bad_providers'))];
      }
      health = args.healthFile === null ? {} : readHealth(readInput(readText, args.healthFile, 'bad_health'));
    }
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
    print(err.code === 'usage' ? { ok: false, error: err.code, detail: err.message, usage: USAGE } : { ok: false, error: err.code, detail: err.message });
    return 2;
  }
  if (args.command === 'templates') {
    const { code, answer } = await templatesCommand(args.rest, { sniff, ask });
    print(answer);
    return code;
  }
  if (args.command === 'gate') {
    const deadline = Date.now() + (args.deadlineS ?? DEFAULT_DEADLINE_S) * 1000;
    try {
      const { cleared, title } = await gate(args.origin, deadline);
      print({ ok: true, origin: args.origin, cleared, title });
      return 0;
    } catch (err) {
      print({ ok: false, origin: args.origin, error: err instanceof ChromeError ? err.code : 'gate_failed', detail: String(err?.message ?? err) });
      return 1;
    }
  }
  if (args.command === 'soak-proof') {
    const result = await proof(args.seconds);
    print(result);
    return result.ok && result.passed ? 0 : 1;
  }
  if (args.command === 'providers') {
    print({ ok: true, providers: orderProviders(providers, health).map((p) => ({ ...p, health: Object.hasOwn(health, p.name) ? health[p.name] : null })) });
    return 0;
  }
  if (args.command === 'open') {
    // The soak screen is named only when asked, so a streaming open hands `open` exactly what it always did.
    const result = await open(args.url, args.screen === 'soak' ? { fullscreen: false, screen: 'soak' } : { fullscreen: args.fullscreen });
    print(result);
    return result.ok ? 0 : 1;
  }
  // Providers asked side by side (resolve.mjs) are told to stop through one file: it appears, their watches end.
  const stopDir = mkdtempSync(path.join(tmpdir(), 'notesd-sniff-'));
  const stopFile = path.join(stopDir, 'stop');
  try {
    const result = await resolveTitle(args.ref, {
      providers, health, sniff, sniffOptions: { stopFile }, stop: () => writeFileSync(stopFile, ''),
      only: args.only, skip: args.skip, first: args.first, deadlineS: args.deadlineS, audioLang: args.audioLang, probeAudio,
    });
    print(result);
    return result.ok ? 0 : 1;
  } finally {
    rmSync(stopDir, { recursive: true, force: true });
  }
}
```
**Impact:** `open` without `--screen` and every other command behave as before; the existing tests in `tests/unit/scripts/directResolve.test.ts` pass unedited (`:477`, `:487-497`, `:499-555`).

### Step 7: Unit tests
**File:** `tests/unit/scripts/soakChrome.test.ts` (new)
**Change:** Behavior through each unit's public surface: the arguments cdp.ps1 would get, what `openInChrome` sends through the injected `evaluate`, the command line and exit codes through `main`, the proof run through injected `evaluate`/`wait`/`serve`, the page's own script run in a `node:vm` context through `window.soakProof`, and the proof server through real requests on a loopback port the test opens. cdp.ps1 itself can only be read on Linux, so its refusals and flags are asserted on its text (as `directResolve.test.ts:614` does for sniff.ps1); its behavior on Windows is J1/J2. No test starts a Chrome or powershell.exe.
**Code:**
```ts
import { readFileSync, statSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs scripts without type declarations
import { cdpArgs, ChromeError, SOAK_PORT, SOAK_PROFILE } from '../../../claude/streaming/chrome.mjs';
// @ts-expect-error -- plain .mjs scripts without type declarations
import { main, openInChrome, parseArgs, START_EXPRESSION } from '../../../claude/streaming/direct/cli.mjs';
import {
  byteRange,
  PROOF_PAGE,
  PROOF_VIDEO,
  proofVerdict,
  READ_EXPRESSION,
  runSoakProof,
  startProofServer,
  STATUS_EXPRESSION,
  STOP_EXPRESSION,
  // @ts-expect-error -- plain .mjs scripts without type declarations
} from '../../../claude/streaming/direct/soakProof.mjs';

type Json = Record<string, any>;

const CDP = readFileSync(new URL('../../../claude/streaming/cdp.ps1', import.meta.url), 'utf8');
const ORIGIN = 'http://127.0.0.1:41234';
const HIDDEN = { visibility_state: 'visible', focused: false, off_screen: true, minimized: false, window: { x: 3920, y: 0, width: 1280, height: 720 } };
const reading = (over: Json = {}): Json => ({ origin: ORIGIN, played_s: 58.5, wall_s: 60, loops: 2, stalls: 0, dropped_frames: 0, error: null, hidden: HIDDEN, ...over });

const run = async (argv: string[], io: Json = {}): Promise<{ code: number; printed: Json[] }> => {
  const printed: Json[] = [];
  const code: number = await main(argv, { print: (value: Json) => printed.push(value), ...io });
  return { code, printed };
};

describe('the soak Chrome (R1.1)', () => {
  it('a soak evaluation names its own profile and port, and a streaming one is exactly as before', () => {
    const streaming: string[] = cdpArgs('C:\\x\\cdp.ps1', 'http://localhost:7317', "'ok'", { show: true, windowState: 'fullscreen' });
    expect(streaming).toEqual([
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\x\\cdp.ps1', '-Origin', 'http://localhost:7317',
      '-JsB64', Buffer.from("'ok'", 'utf8').toString('base64'), '-TimeoutS', '45', '-Show', '-WindowState', 'fullscreen',
    ]);
    const soak: string[] = cdpArgs('C:\\x\\cdp.ps1', 'http://localhost:7317', "'ok'", { screen: 'soak' });
    expect(SOAK_PROFILE).toBe('notesd-soak-chrome');
    expect(SOAK_PORT).toBe(9334);
    expect(soak.slice(-5)).toEqual(['-ProfileName', 'notesd-soak-chrome', '-Port', '9334', '-Soak']);
    expect(soak).not.toContain('9333');
    expect(soak).not.toContain('-Show');
    expect(soak).not.toContain('-CloseHosts');
    for (const bad of [{ show: true }, { windowState: 'fullscreen' }, { closeOtherTabs: true }, { closeHosts: ['x.example'] }]) {
      expect(() => cdpArgs('s', 'http://localhost:7317', "'ok'", { screen: 'soak', ...bad }), JSON.stringify(bad)).toThrow(/never shown/);
    }
    expect(() => cdpArgs('s', 'http://localhost:7317', "'ok'", { screen: 'side' })).toThrow(/unknown screen/);
  });

  it('cdp.ps1 starts the soak Chrome muted and unthrottled beside the screen, refuses to show it, and never aims at the streaming Chrome', () => {
    expect(CDP).toContain("[ValidatePattern('^notesd-[a-z0-9-]+$')][string]$ProfileName = 'notesd-stream-chrome'");
    expect(CDP).toContain('[int]$Port = 9333');
    expect(CDP).toContain('[switch]$Soak');
    // The profile is a parameter now, never set again below the param block.
    expect(CDP).not.toMatch(/^\$ProfileName = /m);
    for (const flag of [
      '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion',
    ]) {
      expect(CDP, flag).toContain(flag);
    }
    // The refusals come before anything talks to a Chrome.
    const refused = CDP.indexOf("Fail 'soak_refused'");
    expect(refused).toBeGreaterThan(-1);
    expect(refused).toBeLessThan(CDP.indexOf('if (-not (Test-Chrome))'));
    expect(CDP).toContain("$ProfileName -eq 'notesd-stream-chrome' -or $Port -eq 9333");
    expect(CDP).toContain("$Show -or $WindowState -ne 'normal' -or $CloseOtherTabs -or $CloseHosts");
    // Every DevTools address is on the port given, never a fixed one.
    expect(CDP).not.toMatch(/127\.0\.0\.1:\d/);
    // The browser process is found by the profile given, matched as text.
    expect(CDP).not.toMatch(/-match \$ProfileName/);
    expect(CDP).toContain('-match [regex]::Escape($ProfileName)');
    // The soak window is shown in its place beside the screen without taking the foreground.
    expect(CDP).toContain('SW_SHOWNOACTIVATE = 4');
    expect(CDP).toContain('if ($Soak) { Set-SoakWindow $soakBounds }');
  });

  it('open --screen soak navigates the soak Chrome only: one call, no window shown, no start(), the whole address', async () => {
    const asked: Array<[string, string, Json]> = [];
    const evaluate = async (origin: string, expression: string, options: Json): Promise<unknown> => {
      asked.push([origin, expression, options]);
      return 'ok';
    };
    const result = await openInChrome('http://localhost:7317/stream/abc', { fullscreen: false, screen: 'soak' }, { evaluate, wait: async () => {} });
    expect(result).toEqual({ ok: true, url: 'http://localhost:7317/stream/abc', screen: 'soak', fullscreen: false, started: null });
    expect(asked).toEqual([['http://localhost:7317', 'location.assign("http://localhost:7317/stream/abc"); \'ok\'', { screen: 'soak' }]]);
    expect(asked.map((a) => a[1])).not.toContain(START_EXPRESSION);
  });

  it('a soak open tries once more after a Chrome error, and says what failed', async () => {
    let calls = 0;
    const waits: number[] = [];
    const evaluate = async (): Promise<unknown> => {
      calls += 1;
      throw new ChromeError('chrome_not_reachable', 'nothing answers on port 9334');
    };
    const failed = await openInChrome('http://localhost:7317/stream/abc', { fullscreen: false, screen: 'soak' }, { evaluate, wait: async (ms: number) => { waits.push(ms); } });
    expect(calls).toBe(2);
    expect(waits).toEqual([2500]);
    expect(failed).toEqual({ ok: false, url: 'http://localhost:7317/stream/abc', error: 'chrome_not_reachable', detail: 'chrome_not_reachable: nothing answers on port 9334' });
  });

  it('the command line: open --screen soak and soak-proof, and what they refuse', async () => {
    expect(parseArgs(['open', 'http://localhost:7317/stream/abc', '--screen', 'soak'])).toEqual({ command: 'open', url: 'http://localhost:7317/stream/abc', fullscreen: false, screen: 'soak' });
    expect(parseArgs(['open', 'http://localhost:7317/stream/abc'])).toEqual({ command: 'open', url: 'http://localhost:7317/stream/abc', fullscreen: false });
    expect(parseArgs(['soak-proof'])).toEqual({ command: 'soak-proof', seconds: 60 });
    expect(parseArgs(['soak-proof', '--seconds', '90'])).toEqual({ command: 'soak-proof', seconds: 90 });
    for (const argv of [
      ['open', 'http://localhost:7317/x', '--screen', 'main'],
      ['open', 'http://localhost:7317/x', '--screen', 'soak', '--fullscreen'],
      ['open', 'https://example.com/', '--screen', 'soak'],
      ['soak-proof', '--seconds', '3'],
      ['soak-proof', '--seconds', 'x'],
      ['soak-proof', 'extra'],
      ['soak-proof', '--screen', 'soak'],
      ['resolve', 'movie', '550', '--screen', 'soak'],
    ]) {
      const { code, printed } = await run(argv);
      expect(code, argv.join(' ')).toBe(2);
      expect(printed[0]).toMatchObject({ ok: false, error: 'usage' });
    }
  });

  it('main hands the soak screen to open, and a soak-proof exits by its verdict', async () => {
    const opened: unknown[] = [];
    const open = async (url: string, options: Json): Promise<Json> => {
      opened.push([url, options]);
      return { ok: true, url, screen: 'soak', fullscreen: false, started: null };
    };
    const shown = await run(['open', 'http://localhost:7317/stream/abc', '--screen', 'soak'], { open });
    expect(shown.code).toBe(0);
    expect(opened).toEqual([['http://localhost:7317/stream/abc', { fullscreen: false, screen: 'soak' }]]);
    expect(shown.printed[0]).toEqual({ ok: true, url: 'http://localhost:7317/stream/abc', screen: 'soak', fullscreen: false, started: null });

    const seen: number[] = [];
    const proof = (passed: boolean) => async (seconds: number): Promise<Json> => {
      seen.push(seconds);
      return { ok: true, passed, seconds, played_ratio: passed ? 0.99 : 0.4, hidden: HIDDEN };
    };
    expect((await run(['soak-proof', '--seconds', '30'], { proof: proof(true) })).code).toBe(0);
    expect((await run(['soak-proof'], { proof: proof(false) })).code).toBe(1);
    expect((await run(['soak-proof'], { proof: async () => ({ ok: false, error: 'not_playing', detail: 'x' }) })).code).toBe(1);
    expect(seen).toEqual([30, 60]);
  });
});

class FakeVideo {
  currentTime = 0;
  duration = 20;
  paused = true;
  src = 'soak-proof.mp4';
  private readonly listeners = new Map<string, Array<() => void>>();
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  removeAttribute(): void {
    this.src = '';
  }
  load(): void {}
  getVideoPlaybackQuality(): Json {
    return { droppedVideoFrames: 2 };
  }
}

const SCRIPT = /<script>([\s\S]*?)<\/script>/.exec(readFileSync(PROOF_PAGE, 'utf8'))?.[1] ?? '';

/** The proof page's own script, run against a fake clip, clock and window. */
const proofPage = (place: Json = {}): { clock: { now: number }; video: FakeVideo; proof: Json } => {
  const clock = { now: 0 };
  const video = new FakeVideo();
  const win: Json = {
    document: { getElementById: () => video, visibilityState: 'visible', hasFocus: () => false },
    performance: { now: () => clock.now },
    location: { origin: ORIGIN },
    screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 },
    screenX: 3920, screenY: 0, outerWidth: 1280, outerHeight: 720,
    ...place,
  };
  win.window = win;
  createContext(win);
  runInContext(SCRIPT, win);
  return { clock, video, proof: win.soakProof as Json };
};

describe('the soak proof (R1.2)', () => {
  it('the page counts the media time played, a loop included, against its own wall time', () => {
    const { clock, video, proof } = proofPage();
    expect(proof.status()).toEqual({ origin: ORIGIN, playing: false, error: null });
    video.fire('playing');
    expect(proof.status()).toEqual({ origin: ORIGIN, playing: true, error: null });
    const at = (t: number, ms: number): void => {
      video.currentTime = t;
      clock.now = ms;
      video.fire('timeupdate');
    };
    at(10, 10_000);
    at(19.5, 19_500);
    at(0.5, 20_500);
    video.currentTime = 1;
    clock.now = 21_000;
    expect(proof.read()).toEqual({ origin: ORIGIN, played_s: 21, wall_s: 21, loops: 1, stalls: 0, dropped_frames: 2, error: null, hidden: HIDDEN });
    expect(proof.stop()).toBe('ok');
    expect(video.paused).toBe(true);
    expect(video.src).toBe('');
  });

  it('a clip that stops moving reads low, never guessed upward', () => {
    const { clock, video, proof } = proofPage();
    video.fire('playing');
    video.currentTime = 3;
    clock.now = 3000;
    video.fire('timeupdate');
    video.fire('waiting');
    clock.now = 60_000;
    const low = proof.read();
    expect(low).toMatchObject({ played_s: 3, wall_s: 60, stalls: 1 });
    expect(proofVerdict(60, ORIGIN, low)).toMatchObject({ ok: true, passed: false, played_ratio: 0.05 });
  });

  it('the page says where its window is: on a screen, beside it, or minimized', () => {
    expect(proofPage({ screenX: 100 }).proof.read().hidden).toMatchObject({ off_screen: false, minimized: false });
    expect(proofPage({ screenX: -32000, screenY: -32000 }).proof.read().hidden).toMatchObject({ off_screen: true, minimized: true });
    expect(proofPage().proof.read().hidden).toEqual(HIDDEN);
  });

  it('the verdict passes 95 % or more from a visible window beside the screen, and nothing else', () => {
    expect(proofVerdict(60, ORIGIN, reading())).toEqual({ ok: true, passed: true, seconds: 60, played_ratio: 0.975, played_s: 58.5, wall_s: 60, loops: 2, stalls: 0, dropped_frames: 0, hidden: HIDDEN });
    expect(proofVerdict(60, ORIGIN, reading({ played_s: 50 }))).toMatchObject({ ok: true, passed: false, played_ratio: 0.833 });
    expect(proofVerdict(60, ORIGIN, reading({ played_s: 61 }))).toMatchObject({ passed: true, played_ratio: 1 });
    expect(proofVerdict(60, ORIGIN, reading({ hidden: { ...HIDDEN, off_screen: false } }))).toMatchObject({ ok: true, passed: false });
    expect(proofVerdict(60, ORIGIN, reading({ hidden: { ...HIDDEN, minimized: true } }))).toMatchObject({ ok: true, passed: false });
    expect(proofVerdict(60, ORIGIN, reading({ hidden: { ...HIDDEN, visibility_state: 'hidden' } }))).toMatchObject({ ok: true, passed: false });
    expect(proofVerdict(60, ORIGIN, reading({ origin: 'http://localhost:7317' }))).toMatchObject({ ok: false, error: 'unreadable' });
    expect(proofVerdict(60, ORIGIN, null)).toMatchObject({ ok: false, error: 'unreadable' });
    expect(proofVerdict(60, ORIGIN, reading({ error: 'media_error' }))).toMatchObject({ ok: false, error: 'not_playing' });
  });

  it('the proof run drives only the soak Chrome: open the page, wait for the clip, wait the seconds, read, stop', async () => {
    let closed = false;
    const serve = async (): Promise<Json> => ({ origin: ORIGIN, close: async () => { closed = true; } });
    const asked: Array<[string, string, Json]> = [];
    const waits: number[] = [];
    let statusReads = 0;
    const evaluate = async (origin: string, expression: string, options: Json): Promise<unknown> => {
      asked.push([origin, expression, options]);
      if (expression === STATUS_EXPRESSION) {
        statusReads += 1;
        return { origin: ORIGIN, playing: statusReads >= 3, error: null };
      }
      if (expression === READ_EXPRESSION) return reading();
      return 'ok';
    };
    const result = await runSoakProof(60, { evaluate, wait: async (ms: number) => { waits.push(ms); }, serve });
    expect(result).toMatchObject({ ok: true, passed: true, seconds: 60, played_ratio: 0.975 });
    expect(asked.every(([origin, , options]) => origin === ORIGIN && JSON.stringify(options) === '{"screen":"soak"}')).toBe(true);
    expect(asked.map((a) => a[1])).toEqual([`location.assign("${ORIGIN}/"); 'ok'`, STATUS_EXPRESSION, STATUS_EXPRESSION, STATUS_EXPRESSION, READ_EXPRESSION, STOP_EXPRESSION]);
    expect(waits).toEqual([1000, 1000, 1000, 60_000]);
    expect(closed).toBe(true);
  });

  it('a clip that never plays, or an earlier proof page, is never measured', async () => {
    const serve = async (): Promise<Json> => ({ origin: ORIGIN, close: async () => {} });
    const wait = async (): Promise<void> => {};
    const stale = await runSoakProof(60, { evaluate: async (_o: string, e: string) => (e === STATUS_EXPRESSION ? { origin: 'http://127.0.0.1:1', playing: true, error: null } : 'ok'), wait, serve });
    expect(stale).toMatchObject({ ok: false, error: 'not_playing' });
    const refused = await runSoakProof(60, { evaluate: async (_o: string, e: string) => (e === STATUS_EXPRESSION ? { origin: ORIGIN, playing: false, error: 'autoplay_refused: NotAllowedError' } : 'ok'), wait, serve });
    expect(refused).toEqual({ ok: false, error: 'not_playing', detail: 'autoplay_refused: NotAllowedError' });
    const down = await runSoakProof(60, { evaluate: async () => { throw new ChromeError('no_window', 'no window of the Chrome with the profile notesd-soak-chrome'); }, wait, serve });
    expect(down).toMatchObject({ ok: false, error: 'no_window' });
  });

  it('serves the page and the clip, in byte ranges as Chrome asks for a video', async () => {
    const server: Json = await startProofServer();
    try {
      const page = await fetch(`${server.origin}/`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('window.soakProof');
      const bytes = readFileSync(PROOF_VIDEO);
      const part = await fetch(`${server.origin}/soak-proof.mp4`, { headers: { range: 'bytes=0-99' } });
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe(`bytes 0-99/${bytes.length}`);
      expect(Buffer.from(await part.arrayBuffer())).toEqual(bytes.subarray(0, 100));
      const whole = await fetch(`${server.origin}/soak-proof.mp4`);
      expect(whole.status).toBe(200);
      expect(Buffer.from(await whole.arrayBuffer()).length).toBe(bytes.length);
      const beyond = await fetch(`${server.origin}/soak-proof.mp4`, { headers: { range: `bytes=${bytes.length}-` } });
      expect(beyond.status).toBe(416);
      expect((await fetch(`${server.origin}/other`)).status).toBe(404);
    } finally {
      await server.close();
    }
    expect(byteRange(undefined, 1000)).toBeNull();
    expect(byteRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 });
    expect(byteRange('bytes=900-2000', 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange('bytes=0-1,5-6', 1000)).toBe('unsatisfiable');
  });

  it('the clip is a small MP4 with sound', () => {
    const bytes = readFileSync(PROOF_VIDEO);
    expect(statSync(PROOF_VIDEO).size).toBeLessThan(400_000);
    expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(bytes.includes(Buffer.from('mp4a', 'latin1'))).toBe(true);
  });
});
```
**Impact:** new test file only. Run: `npx vitest run tests/unit/scripts/soakChrome.test.ts tests/unit/scripts/directResolve.test.ts`. If `@ts-expect-error` on the multi-line import is reported as unused by `npm run typecheck`, put the import on one line with the directive above it (the form `directResolve.test.ts:4-13` uses).

### Step 8: The real proof run on this machine
**Change:** no source file. Run J1 and J2 of **Verification** on this machine (WSL driving Windows Chrome through powershell.exe), with the live daemon on 7317 up. Record the run in `.workflows/plan/soak-screen/phase-1-proof.json` (committed with the phase; phase 6's guide reads its numbers from there) and in the phase's report: the `open` answer, the soak browser process's command line, the window rectangle against the virtual screen, the foreground process before and after, and the whole `soak-proof` answer (`played_ratio`, `played_s`, `wall_s`, `loops`, `stalls`, `dropped_frames`, `hidden`). After J2, in the same shell:
```bash
jq -n --arg at "$(date -Iseconds)" --slurpfile open $E/open.json --slurpfile before $E/before.json --slurpfile after $E/after.json --slurpfile proof $E/proof.json \
  '{at: $at, what: "soak-proof: window throttling of the soak Chrome measured with a local clip (no torrent)", open: $open[0], before: $before[0], after: $after[0], proof: $proof[0]}' \
  > .workflows/plan/soak-screen/phase-1-proof.json
jq -e '.proof.passed' .workflows/plan/soak-screen/phase-1-proof.json
```
If `hidden.off_screen` is false or `visibility_state` is not `visible`, the placement in Step 4 did not hold: fix Step 4 (never by showing the window) and rerun; never lower `PASS_RATIO`.
**Impact:** starts the soak Chrome (profile `%LOCALAPPDATA%\notesd-soak-chrome`) on Windows and leaves it running off-screen, as a soak would.

## Principles applied

- Make illegal states unrepresentable: a soak call that would show a window cannot be built at any layer: `parseArgs` refuses `--screen soak --fullscreen` and any `--screen` other than `soak`; `cdpArgs` throws for `screen: 'soak'` with `show`/`windowState`/`closeOtherTabs`/`closeHosts`; cdp.ps1 refuses `-Soak` with the streaming profile, port 9333 or any window option before it talks to a Chrome; `-ProfileName` is limited to `notesd-*` so it can never name the owner's everyday profile.
- Laziness protocol: cdp.ps1's existing `-Port` parameter is reused instead of a new one; no `STREAM_PROFILE`/`STREAM_PORT` constants are added (nothing would read them); `open --screen soak` reuses `openInChrome`'s retry shape; the proof server is a 60-line `node:http` handler in the CLI's package, not a daemon route; `parseArgs` adds the `screen` key only when given so existing callers and tests are untouched.
- Encode lessons in structure: the unit test fails if any DevTools address in cdp.ps1 names a fixed port (`127.0.0.1:<digit>`), if the profile is matched as a pattern, or if the soak refusal moves after the Chrome start, the three ways a soak call could reach the streaming Chrome.
- Test behavior, not implementation: the proof page's accounting is tested by running the page's own script against a fake clip through `window.soakProof`, and the server by real HTTP requests, not by asserting internal calls.
- Prove it works: the phase ends on the real `soak-proof` run on this machine (J2) and the real `open --screen soak` with the foreground and the streaming Chrome's tabs read before and after (J1), not on the unit tests.
- Fix root causes (attack the premise): the throttling risk is not argued from Chrome flags; the proof measures played media time against wall time in the actual off-screen window, and refuses a reading taken from a visible or minimized window, which would prove nothing.

## Verification

**Build:** `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run typecheck`
**Tests:** `npx vitest run tests/unit/scripts/soakChrome.test.ts tests/unit/scripts/directResolve.test.ts && npm test`
**Proof:** the real CLI on this machine, driving Windows Chrome through powershell.exe. The soak Chrome is one notesd starts itself (profile `notesd-soak-chrome`); the steps stop only that Chrome and only read the streaming Chrome's tab list.
- Harness: `no harness` for this phase's claims. `.claude/skills/verify-notesd` runs the daemon against the fake CLI and never starts a Chrome, so it cannot show the soak Chrome. The real `cli.mjs` is run instead, with the live daemon on 7317 up (`curl -s http://127.0.0.1:7317/health` answers).
- Feature-map entries: none in this phase (`.claude/skills/verify-notesd/features/direct-streaming.md` is phase 6's; see Handoffs).
- Journeys:
  - **J1** · traces R1.1 — run the "J1 block" below in bash from the worktree → passes when `$E/open.code` is `0`; `$E/open.json` is `{"ok":true,"url":"http://localhost:7317/","screen":"soak","fullscreen":false,"started":null}` (key order aside); `$E/after.json`'s `soak_cmdline` contains `notesd-soak-chrome`, `--remote-debugging-port=9334`, `--mute-audio` and `--disable-backgrounding-occluded-windows`; `soak_iconic` is `false` and `soak_rect` does not meet `virtual_screen` (the `jq` line prints `true`); `$E/soak-tabs.json` holds a page whose `url` starts with `http://localhost:7317/`; `foreground_pid` is the same in `$E/before.json` and `$E/after.json` and differs from `soak_pid`; and `$E/stream-before.txt` equals `$E/stream-after.txt` (the streaming Chrome's tabs, ids and addresses, unchanged; both `[]` when it is not running).
  - **J2** · traces R1.2 — after J1, in the same shell: `node claude/streaming/direct/cli.mjs soak-proof --seconds 60 > $E/proof.json; echo $? > $E/proof.code; $PS -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w $E/probe.ps1)" > $E/after-proof.json; jq -e '.ok and .passed and .seconds == 60 and .played_ratio >= 0.95 and .hidden.off_screen and (.hidden.minimized | not) and .hidden.visibility_state == "visible"' $E/proof.json` → passes when `$E/proof.code` is `0`, the `jq -e` line prints `true`, and `foreground_pid` in `$E/after-proof.json` equals the one in `$E/before.json` (the 60 s measurement ran in the off-screen window while whatever the owner had in front stayed in front, covering nothing of it and taking nothing from it). Record `played_ratio`, `played_s`, `wall_s`, `loops`, `stalls`, `dropped_frames` and `hidden` in the phase report and in `.workflows/plan/soak-screen/phase-1-proof.json` (Step 8's `jq -n` line; its `jq -e '.proof.passed'` prints `true`).
- J1 block (also defines `$E`, `$PS` and `probe.ps1` that J2 uses):
```bash
cd /home/miftah/.worktrees/mcp-notes/soak-screen
E=$(mktemp -d /tmp/soak-proof.XXXXXX); echo "EVIDENCE=$E"
PS=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe
CURL=/mnt/c/Windows/System32/curl.exe
cat > $E/probe.ps1 <<'EOF'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace Probe -Name W -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
'@
$fg = [uint32]0
[void][Probe.W]::GetWindowThreadProcessId([Probe.W]::GetForegroundWindow(), [ref]$fg)
$out = @{ foreground_pid = [int]$fg; soak_pid = $null; soak_cmdline = $null; soak_iconic = $null; soak_rect = $null; virtual_screen = $null }
$soak = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match 'notesd-soak-chrome' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
if ($soak) {
  $h = (Get-Process -Id $soak.ProcessId).MainWindowHandle
  $r = New-Object Probe.W+RECT
  [void][Probe.W]::GetWindowRect($h, [ref]$r)
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $out.soak_pid = [int]$soak.ProcessId
  $out.soak_cmdline = $soak.CommandLine
  $out.soak_iconic = [Probe.W]::IsIconic($h)
  $out.soak_rect = @{ left = $r.Left; top = $r.Top; right = $r.Right; bottom = $r.Bottom }
  $out.virtual_screen = @{ left = $vs.Left; top = $vs.Top; right = $vs.Right; bottom = $vs.Bottom }
}
$out | ConvertTo-Json -Compress -Depth 4
EOF
cat > $E/stop-soak.ps1 <<'EOF'
# Stops only the Chrome of the soak profile (one notesd started), so the run below starts it fresh.
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match 'notesd-soak-chrome' } | Invoke-CimMethod -MethodName Terminate | Out-Null
EOF
streamtabs() { $CURL -s -m 3 http://127.0.0.1:9333/json/list 2>/dev/null | jq -c '[.[] | select(.type == "page") | {id, url}] | sort_by(.id)' 2>/dev/null || echo '[]'; }
$PS -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w $E/stop-soak.ps1)"
sleep 2
streamtabs > $E/stream-before.txt
$PS -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w $E/probe.ps1)" > $E/before.json
node claude/streaming/direct/cli.mjs open http://localhost:7317/ --screen soak > $E/open.json; echo $? > $E/open.code
$CURL -s -m 3 http://127.0.0.1:9334/json/list > $E/soak-tabs.json
streamtabs > $E/stream-after.txt
$PS -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w $E/probe.ps1)" > $E/after.json
cat $E/open.code $E/open.json $E/after.json
jq -r '.soak_iconic == false and (.soak_rect.left >= .virtual_screen.right or .soak_rect.right <= .virtual_screen.left or .soak_rect.top >= .virtual_screen.bottom or .soak_rect.bottom <= .virtual_screen.top)' $E/after.json
jq -r '[.[] | select(.type == "page") | .url] | any(startswith("http://localhost:7317/"))' $E/soak-tabs.json
diff $E/stream-before.txt $E/stream-after.txt && echo stream-tabs-unchanged
jq -r --slurpfile b $E/before.json '.foreground_pid == $b[0].foreground_pid and .foreground_pid != .soak_pid' $E/after.json
```
  (If the owner switches tabs in the streaming Chrome during the few seconds of J1, `stream-tabs-unchanged` can fail for that reason alone: rerun J1.)
- Neighbor check: the streaming Chrome's callers send exactly today's arguments. `npx vitest run tests/unit/scripts/directResolve.test.ts tests/unit/scripts/directFrames.test.ts tests/unit/scripts/torrentSites.test.ts tests/unit/scripts/streamingSites.test.ts` passes and `git diff --stat origin/main -- tests/unit/scripts/directResolve.test.ts claude/streaming/torrent claude/streaming/play.mjs claude/streaming/sites claude/streaming/direct/sniff.ps1` prints nothing; the first test of `soakChrome.test.ts` pins the `screen: 'main'` argument list to today's.
- Cost: nothing billed. J1 about 20 s (a Chrome start), J2 about 90 s.

**Exit criteria:** `npm run typecheck` and `npm test` pass; J1 shows `open --screen soak` navigating a tab of the soak Chrome (profile `notesd-soak-chrome`, port 9334) with its window beside the screen and not minimized, the foreground unchanged and the streaming Chrome's tabs unchanged; J2 exits 0 with `played_ratio >= 0.95` from a visible, off-screen, not minimized window, and its numbers are in the phase report and in `.workflows/plan/soak-screen/phase-1-proof.json`.

## Handoffs

- **Phase 3** (R1.3): the daemon's soak open is `runner(['open', pageUrl, '--screen', 'soak'])`, never with `--fullscreen` (the CLI refuses that pair with exit 2). The real CLI answers `{ ok: true, url, screen: 'soak', fullscreen: false, started: null }`; `parseOpenOutput` (`src/directStream/runner.ts:155`, a non-strict `z.object`) already reads it. The fake CLI (`tests/fixtures/direct-stream/fake-cli.mjs`) should answer the same shape. The soak player page is opened at `pageBase()` (`http://localhost:<port>`), so it shares the soak Chrome's one `localhost` tab, and one soak session at a time navigates it. The page plays muted on its own (Chrome's `--mute-audio`); `start()` is never called.
- **Phase 6** (R6.2, R6.3): describe in `docs/guide/streaming.md` the soak Chrome (`%LOCALAPPDATA%\notesd-soak-chrome`, port 9334, muted, beside the screen, never shown, `cli.mjs open --screen soak`), the `soak-proof` command and the numbers in `.workflows/plan/soak-screen/phase-1-proof.json`, reported as a throttling proof with a local clip; add the soak Chrome to CLAUDE.md's "Only what notesd started" rule; name `tests/unit/scripts/soakChrome.test.ts` and `cli.mjs soak-proof` in `.claude/skills/verify-notesd/features/direct-streaming.md`. The guide line `claude/skills/create-streaming-skill/SKILL.md` and the sites' SKILL.md files that name `notesd-stream-chrome` stay right (they are about the streaming Chrome).
- **The R1 risk's comparison of a soak-screen play with an on-screen play of the same torrent:** settled by the reconciler (plan index, Decisions): the risk is window throttling, which is independent of where the bytes come from, and criterion R1.2 (this phase's local-clip proof) is its proof. No same-torrent comparison is made by any phase; phase 6's guide says so.
- **Not done, no owner:** `cdp.ps1` repeats `$reopened = $false; $started = Get-Date` (`:91-94`) and the error-page reopen block (`:117-129`). A drive-by cleanup, left untouched so this phase's diff of cdp.ps1 is only the soak.
- `claude/streaming/direct/.workflows/package_readme.md` names `chrome.mjs`'s exports and the CLI commands; the completion handler's readme update should add `SOAK_PROFILE`, `SOAK_PORT`, `cdpArgs`, `open --screen soak` and `soak-proof`.

## Rollback

Revert the phase's commit: cdp.ps1, chrome.mjs and cli.mjs go back to today's text and the proof files and test go away; no caller outside this phase uses the new names until phase 3 lands (revert phase 3 first if it has). On Windows, stop the soak Chrome and remove its profile folder: `powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { \$_.CommandLine -match 'notesd-soak-chrome' } | Invoke-CimMethod -MethodName Terminate | Out-Null; Remove-Item -Recurse -Force \"\$env:LOCALAPPDATA\\notesd-soak-chrome\""`. The streaming Chrome and its profile are never touched.
