> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/PLAN.md` phase 6. Source: `/home/miftah/mcp-notes/.workflows/orchestration/soak-screen/phase-6.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 6: Driver, guide, rules and the verify map

**Plan set:** `SOAK_SCREEN_PLAN.md`
**Analysis:** `.workflows/analyze/20261215-141646-SK7Q_code_analyzer.md`
**Satisfies:** R6 — the soak driver asks for the soak screen, the guide and the rules say how it works, and verify-notesd proves it
**Criteria:** R6.1, R6.2, R6.3
**Depends on:** Phase 1, 3, 5 (and through them 2 and 4: every earlier phase has landed when this one runs)
**Difficulty:** NORMAL
**Package:** `docs/guide`, `.claude/skills/verify-notesd`, `~/mcp-notes-data/soak` (outside the repository)

---

## Goal

After this phase the owner's soak driver (`/home/miftah/mcp-notes-data/soak/soak.py`) asks every title with
`screen: "soak"`, waits out a 409 `soak_held` and asks the same title again without logging or counting it, and stops
with a clear status line on a daemon that cannot take a soak ask; a `--self-test` proves that against a fake daemon.
`docs/guide/streaming.md` describes the soak screen and names the files that hold each rule, `CLAUDE.md`'s Streaming
rules state the four rules that must never change, and verify-notesd has a journey (`scripts/direct-stream/soak.sh`)
that plays an owner's stream, then a soak ask, end to end on a throwaway daemon, named by the feature map.

## Interface Contract

**Deletes:** none. (`soak.py`'s module-level `KEY = next(...)`, which read `.env.local` at import, becomes the lazy
`tmdb_key()`; the script lives outside the repository.)
**Renames:** none
**Creates:**
- `soak.py` (outside the repo): `configure(base, d)`, `tmdb_key()`, `held_wait(reason, holds)`, `ask(kind, tid, title)`,
  `first_frame(sid)`, `play_title(kind, tid, title, orig, year, lang, retry, block)`, `class SoakStop(Exception)`,
  `self_test()`, constants `HELD_FIRST_S = {'screen_pressure': 30, 'warp_frozen': 120}`, `HELD_MAX_S = 600`, the hook
  `SLEEP`, `Block.held`; command line `python3 soak.py --self-test`; environment overrides `SOAK_DIR`, `SOAK_BASE`
  (read by the driver only, never by notesd). Backup `soak.py.bak-<YYYYMMDD>` beside it.
- `.claude/skills/verify-notesd/scripts/direct-stream/soak.sh` (stages `play`, `held`).
- `docs/guide/streaming.md` section `### The soak screen` (under `## Torrents`), one sub-bullet in "The rules in the
  code", one row in "Where the code is", one bullet in "Proving a change", one bullet in "The streaming Chrome", and
  one sentence each in "The play log" and "Stream health".
- Feature map section `## The soak screen (screen: "soak")` in `features/direct-streaming.md`, a Sub-features bullet,
  and the README row's mention.
**Signature changes:** `soak.py` `play(kind, tid)` sends `screen: "soak"` (same signature, new key in the body).
**Requires (from earlier phases):**
- Phase 1: `claude/streaming/chrome.mjs` exports `SOAK_PROFILE = 'notesd-soak-chrome'`, `SOAK_PORT = 9334`;
  `cdp.ps1` `-ProfileName`, `-Port`, `-Soak` and the soak flags of contract C1; `direct/cli.mjs open <url> --screen
  soak` and `soak-proof [--seconds n]`; its recorded proof run in `.workflows/plan/soak-screen/phase-1-proof.json`.
- Phase 2: `stream_play_log.soak`, `stream_play_log.shared_line`, `ended = 'yielded'`; `HealthAnswer.shared_line`.
- Phase 3: `playBody.screen` (`z.literal('soak')`, strict object: an older daemon answers 400 `invalid_body` with a
  message naming `screen`); 400 `invalid_body` for a soak ask that is not a torrent; 503 `{error: 'soak_off'}`;
  `NOTESD_SOAK_SCREEN` (values `on` / `off`, default on) with its row in `docs/guide/reference/configuration.md`, and
  `verify.sh`'s `NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}` line under `--direct-stream`; the soak page's address
  `/stream/<id>?screen=soak` (the play's `page_url`), and `continueSession` refusing a soak page's lost session (403
  `unknown_session`, so a soak play is never carried on after a restart);
  the soak open is `runner(['open', pageUrl, '--screen', 'soak'])` on `soakChain`; the fake CLI records every call's
  `args` in `calls.jsonl` (unchanged) and answers `open … --screen soak` with `screen: 'soak'`;
  `MovieStreams.recordSoakChannel`; `StreamSession.screen`.
- Phase 4: `serial(job, priority)`, a soak session's subtitle borrow `low` and skipped while `screenBusy()`.
- Phase 5: `src/directStream/screenWatch.ts` (`ScreenWatch`); `positionBody.buffer_s`; 409
  `{error: 'soak_held', reason: 'warp_frozen' | 'screen_pressure', message, attempts}`; pressure = a stall reported by
  the on-screen page within the last 30 s (its `stats.stalls` rising) or `buffer_s < 10` while playing; a playing soak
  session yielded (`ended = 'yielded'`); WARP freeze and deferred put-back in `torrentWarp.ts`; `shared_line` wiring.
**Leaves alone (owned by others):** everything under `src/`, `web/`, `claude/streaming/` (phases 1–5);
`tests/fixtures/direct-stream/fake-cli.mjs` (phase 3); `scripts/docs/httpRoutes.ts`,
`docs/guide/reference/{mcp-tools,http-api,configuration}.md` (phases 2, 3, 5 and `npm run docs:gen`; never hand-edited);
`docs/guide/movies.md` and its pictures (phase 2's Stream health page).

## Files

| File | Action | What changes |
|---|---|---|
| `/home/miftah/mcp-notes-data/soak/soak.py` (outside the repo) | modify in place (backup `soak.py.bak-<YYYYMMDD>` first) | `screen: "soak"` in the ask; `ask()` waits out `soak_held` and stops on `soak_off` / `invalid_body`; `play_title()` out of `main()`; overridable paths; `--self-test` |
| `docs/guide/streaming.md` | modify | `:365`: a bullet on the soak Chrome after "It never touches a Chrome it did not start"; `:1040-1045`: `yielded` among the ways a row is closed; `soak` / `shared_line`; `:2159`: the health view leaves `shared_line` rows out; `:2550`: `### The soak screen` before `### The player page on a torrent` (line 2551); `:3189`: a sub-bullet "The soak screen" after the WARP sub-bullet in "The rules in the code"; `:3240`: a "Where the code is" row after the `ahead.ts` row; `:3272`: a "Proving a change" bullet after the Direct streaming bullet |
| `CLAUDE.md` | modify | `:102,105,109,113`: Only what notesd started, Single writers, WARP, Tests |
| `.claude/skills/verify-notesd/scripts/direct-stream/soak.sh` | create | the soak journey (`play`, `held`) |
| `.claude/skills/verify-notesd/features/direct-streaming.md` | add | `:842`: `## The soak screen` before `## The play log`; a Sub-features bullet after line 106 |
| `.claude/skills/verify-notesd/features/README.md` | modify | `:24`: the Direct streaming row names the soak screen |

Line numbers are today's (base `4217d75`). Phases 1–5 do not edit any of these files, so they hold after them; the
guide's numbers shift as this phase's own inserts land, so insert bottom-up (Step 8 before Step 7, ...) or find each
anchor by its quoted text.

## Implementation Steps

### Step 0: Read what landed
**File:** none (reading only)
**Change:** Before writing any sentence, read the landed code each sentence describes and correct the plan's text to
match it where they differ (CLAUDE.md follows the code; the guide follows the code). The commands:

```sh
cd /home/miftah/.worktrees/mcp-notes/soak-screen
grep -n "SOAK_PROFILE\|SOAK_PORT" claude/streaming/chrome.mjs
grep -n "soak" claude/streaming/cdp.ps1 claude/streaming/direct/cli.mjs | head -40
grep -n "soak\|screen" src/http/directStreamApi.ts | head -60
grep -n "soakChain\|screen\b\|screen:\|soak_off\|soak_held\|screenBusy\|priority" src/directStream/service.ts | head -80
sed -n 1,200p src/directStream/screenWatch.ts
grep -n "soak\|deferred\|busy" src/directStream/torrentWarp.ts
grep -n "recordSoakChannel" -A30 src/movies/streams.ts
grep -n "SOAK" src/config.ts docs/guide/reference/configuration.md
grep -n "soak\|shared_line\|yielded" src/directStream/playLog/*.ts src/db/schema.ts | head -40
grep -n "screen" tests/fixtures/direct-stream/fake-cli.mjs
jq . .workflows/plan/soak-screen/phase-1-proof.json
```

Every value this plan states as phase 1–5 behaviour (the port 9334, the 30 s / 10 s thresholds, the 409 body, the
`on`/`off` values of `NOTESD_SOAK_SCREEN`, the symbol names) is checked here. If one differs, write the landed value
in every step below that names it (the guide, CLAUDE.md, the feature map, `soak.sh`'s comments and checks, and
`soak.py`'s `HELD_FIRST_S` comment).
**Impact:** none.

### Step 1: Back up and rewrite the soak driver
**File:** `/home/miftah/mcp-notes-data/soak/soak.py` (whole file, 366 lines today; `play()` at line 190, `main()` at line 290)
**Change:** First make sure the soak is not running and keep a dated copy beside the script:

```sh
pgrep -af 'soak.py' && { echo "the soak is running: stop here and tell the owner"; exit 1; }
cp -p /home/miftah/mcp-notes-data/soak/soak.py "/home/miftah/mcp-notes-data/soak/soak.py.bak-$(date +%Y%m%d)"
```

Then replace the whole file with the code below. What changes, against today's file:
- `screen: "soak"` in every ask (`play()`).
- `ask()` is the one place a daemon answer is sorted: a 409 `soak_held` waits (`held_wait`: 30 s for
  `screen_pressure`, the screen's 30 s stall window; 120 s for `warp_frozen`, which lasts as long as the owner's stream;
  doubled per hold in a row; at most 600 s per wait, no cap on the number of waits since the soak is unbounded and a
  hold says nothing about the title) with a status line per hold, and asks the same title again; a 503 `soak_off` or a
  400 `invalid_body` raises `SoakStop`, which `__main__` turns into a `stop:` status line and exit 2. It never falls
  back to an ask without `screen`.
- The per-title body of `main()` moves into `play_title()`, unchanged in what it writes, so the self-test can drive it.
  `main()` keeps the counters (`count`, `no_peer_streak`, `progressed`) and updates them from `play_title`'s outcome
  exactly as before: a held ask never reaches `play_title`'s logging, so it writes no row, takes no number and moves no
  counter.
- Paths and the daemon address are set by `configure(base, d)` (defaults: the real folder and `127.0.0.1:7317`,
  overridable with `SOAK_DIR`, `SOAK_BASE`); the TMDB key is read on first use (`tmdb_key()`), not at import.
- `first_frame(sid)` wraps `waitff.sh`; `SLEEP` is the held wait's sleep. Both are replaced by the self-test.
- The header comment and the block and state-update note texts say the soak screen is used, and a block counts its
  held asks.

**Code:**
```python
#!/usr/bin/env python3
# Unbounded torrent soak runner (owner rules in note X-DN1; erotic first since 2026-12-14).
# Plays one title at a time through POST /api/stream/play with provider "torrent" on the soak screen (screen "soak",
# since 2026-12-15): notesd plays it in a second Chrome it starts itself, off-screen and muted, so the owner's stream on
# screen is never replaced, the owner's play goes first and the play log marks the row soak (and shared_line when the
# owner was watching). The daemon holds an ask (409 soak_held) while the owner's player needs the line
# (screen_pressure) or WARP must not move under the owner's stream (warp_frozen): the driver waits and asks the same
# title again; a held ask is never a row in soak-tried.md and never counted. A daemon that has the soak screen off
# (503 soak_off) or predates it (400 invalid_body naming "screen") stops the driver; it never plays on screen.
# Logs to soak-tried.md, writes a block summary to the part note every 10 titles. The driver never switches WARP,
# passes a magnet or asks the cloud.
# `python3 soak.py --self-test` drives play() and the held retry against a fake daemon on a free loopback port
# (standard library only: no network, no daemon, no file of the real soak touched) and exits 0 when they hold.
import http.server, json, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request

D = ''
LOG = ''
QUEUE = ''
STATUS = ''
BASE = ''
HDR = {}


def configure(base, d):
    """Points the driver at a daemon and a soak folder: the real ones, or the self-test's fakes."""
    global BASE, D, LOG, QUEUE, STATUS, HDR
    BASE, D = base, d
    LOG = f'{D}/soak-tried.md'
    QUEUE = f'{D}/queue-erotic.txt'
    STATUS = f'{D}/soak-status.txt'
    HDR = {'Content-Type': 'application/json', 'Origin': BASE}


configure(os.environ.get('SOAK_BASE', 'http://127.0.0.1:7317'), os.environ.get('SOAK_DIR', '/home/miftah/mcp-notes-data/soak'))
PART = os.environ.get('SOAK_PART', 'I-RJA')
ENV_LOCAL = '/home/miftah/mcp-notes/.env.local'
_KEY = None
WARP_CLI = '/mnt/c/Program Files/Cloudflare/Cloudflare WARP/warp-cli.exe'
BAD_LANG = {'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'tr', 'tl', 'fil', 'ceb', 'vi'}
BAD_GENRE = {16, 99, 10764, 10767, 10766, 10763}
MINOR = re.compile(r'\b(teen|teens|teenage|teenager|underage|minor|minors|schoolgirl|schoolboy|high school|high-school|middle school|student[s]? at|13|14|15|16|17)\b|nineteen|still young|sex girl', re.I)
NEVER = {'dragonkeeper', 'alas roban', 'splice', 'agak laen'}
EROTIC_KW = '256466|207767|190370|155477|302868|298666|41260|155691'
# A held ask (409 soak_held) is asked again after HELD_FIRST_S[reason] seconds, doubled for every hold in a row of the
# same title, at most HELD_MAX_S per wait. screen_pressure: the daemon holds while the owner's player reported a stall
# in the last 30 s or a thin buffer. warp_frozen: it holds while a stream is on screen, so the wait is longer.
HELD_FIRST_S = {'screen_pressure': 30, 'warp_frozen': 120}
HELD_MAX_S = 600
SLEEP = time.sleep


class SoakStop(Exception):
    """The daemon cannot take a soak ask. The driver stops instead of playing on the owner's screen."""


def tmdb_key():
    global _KEY
    if _KEY is None:
        _KEY = next(l.split('=', 1)[1].strip().strip('"') for l in open(ENV_LOCAL) if l.startswith('TMDB_API_KEY='))
    return _KEY


def log(msg):
    with open(STATUS, 'a') as f:
        f.write(time.strftime('%H:%M:%S ') + msg + '\n')


def sh(cmd, timeout=60):
    try:
        return subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, cwd='/mnt/c').stdout
    except Exception:
        return ''


def http(method, path, body=None, timeout=30):
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(), method=method, headers=HDR)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.load(e)
        except Exception:
            return e.code, {}
    except Exception as e:
        return 0, {'error': str(e)}


def tmdb(path, **q):
    q['api_key'] = tmdb_key()
    with urllib.request.urlopen(f'https://api.themoviedb.org/3/{path}?' + urllib.parse.urlencode(q), timeout=20) as r:
        return json.load(r)


def psql(sql):
    return subprocess.run(['docker', 'exec', 'mcp-notes-pg', 'psql', '-U', 'postgres', '-d', 'mcp_notes', '-At', '-c', sql], capture_output=True, text=True).stdout.strip()


def tmdb_ok():
    ok = 0
    for i in range(75):
        try:
            urllib.request.urlopen(f'https://api.themoviedb.org/3/search/movie?query=q{i}', timeout=8)
        except urllib.error.HTTPError as e:
            ok = ok + 1 if e.code == 401 else 0
        except Exception:
            ok = 0
        if ok >= 4:
            return True
        time.sleep(8)
    return False


def ssid():
    m = re.search(r'^\s+SSID\s*:\s*(.*)$', sh('netsh.exe wlan show interfaces'), re.M)
    return m.group(1).strip() if m else None


def warp():
    out = sh(f'"{WARP_CLI}" status').splitlines()
    return out[0].replace('Status update: ', '').strip() if out else 'unknown'


def speed():
    try:
        out = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{speed_download}', '--max-time', '15', 'https://speed.cloudflare.com/__down?bytes=10000000'], capture_output=True, text=True, timeout=25).stdout
        return float(out or 0)
    except Exception:
        return 0.0


def hold_line():
    """5 good google checks, then two speed readings over 0.3 MB/s."""
    ok = 0
    while ok < 5:
        try:
            urllib.request.urlopen('https://www.google.com', timeout=8); ok += 1
        except Exception:
            ok = 0
        time.sleep(3)
    good = 0
    while good < 2:
        s = speed()
        if s > 300000:
            good += 1
        else:
            good = 0
            log(f'hold: line {s/1e6:.2f} MB/s')
            time.sleep(45)


def logged(kind, tid, title, orig):
    b = open(LOG, 'rb').read().decode('utf-8', 'replace').lower()
    return f'{kind}-{tid},' in b or f'{kind}-{tid})' in b or f' {title.lower()} (' in b or (orig and f' {orig.lower()} (' in b)


def next_n():
    n = 0
    for line in open(LOG, 'rb').read().decode('utf-8', 'replace').splitlines():
        m = re.match(r'^(\d{4}) ', line)
        if m:
            n = int(m.group(1))
    return n + 1


def append_log(line):
    with open(LOG, 'ab') as f:
        f.write((line + '\n').encode())


def append_note(nid, text):
    st, d = http('GET', f'/api/notes/{nid}')
    d = d.get('note', d)
    body = d['body'].rstrip('\n') + '\n\n' + text.strip() + '\n'
    http('PATCH', f'/api/notes/{nid}', {'body': body})


def details(tid, kind):
    d = tmdb(f'{kind}/{tid}')
    title = d.get('title') or d.get('name')
    orig = d.get('original_title') or d.get('original_name')
    year = (d.get('release_date') or d.get('first_air_date') or '????')[:4]
    return title, orig, year, d.get('original_language', '?'), d.get('overview', '')


def summarize(res, ok):
    atts = res.get('attempts') or res.get('play', {}).get('attempts') or []
    listed = sum(int(m.group(1)) for a in atts if a['provider'].startswith('Index: ') for m in [re.match(r'(\d+) listed', a.get('detail', ''))] if m)
    tors = [a for a in atts if a['provider'].startswith('Torrent: ')]
    raced = [a for a in tors if a['outcome'] != 'skipped']
    idx_err = [a for a in atts if a['provider'].startswith('Index: ') and a['outcome'] == 'error']
    warp_a = [a['detail'] for a in atts if a['provider'] == 'WARP']
    nofl = sum(1 for a in raced if 'no file list' in a.get('detail', ''))
    parts = [f'{listed} listed, {len(raced)} raced']
    for a in raced[:8]:
        name = a['provider'][9:][:60]
        det = a.get('detail', '')
        if a['outcome'] == 'resolved':
            continue
        if 'no file list' in det:
            continue
        m = re.search(r'\(([\d.]+ MB received[^)]*)\)', det)
        short = {'dubbed': 'dubbed ' + (re.search(r'its audio is (\w+)', det).group(1) if re.search(r'its audio is (\w+)', det) else ''),
                 'unplayable': 'unplayable'}.get(a['outcome'], '')
        if not short:
            if 'no header' in det:
                short = 'no header (V-WPT)'
            elif 'budget ran out' in det:
                short = 'budget out'
            elif 'stalled' in det:
                short = 'stalled'
            elif 'first segment' in det:
                short = 'remux no segment'
            else:
                short = a['outcome']
        parts.append(f'{name}: {short}' + (f' at {m.group(1)}' if m else ''))
    if nofl:
        parts.append(f'{nofl} no file list')
    left = [a['detail'] for a in atts if a['provider'] == 'Torrents: not tried yet']
    if left and 'more torrents' in left[0]:
        parts.append(re.sub(r'.*?(\d+) more torrents.*', r'\1 untried', left[0]))
    if warp_a:
        parts.append('WARP: ' + ('switched on, held' if 'stays on' in warp_a[0] else 'did_not_switch' if 'could not be turned on' in warp_a[0] else 'put back off (F-9ZZ text)' if 'put back off' in warp_a[0] else warp_a[0][:60]))
    if len(idx_err) >= 4:
        parts.append(f'NETWORK FLAP: {len(idx_err)} indexes errored; FALSE MISS, retry')
    no_peer = raced and all('no file list' in a.get('detail', '') or '0 peers' in a.get('detail', '') for a in raced)
    return '; '.join(parts), no_peer, len(idx_err) >= 4


def play(kind, tid):
    """One ask on the soak screen: a second Chrome notesd starts itself, never the owner's stream on screen."""
    body = {'kind': kind, 'tmdb_id': tid, 'provider': 'torrent', 'screen': 'soak'}
    if kind == 'tv':
        body.update(season=1, episode=1)
    return http('POST', '/api/stream/play', body, timeout=600)


def held_wait(reason, holds):
    """Seconds to wait before asking a held title again, after `holds` holds of it in a row."""
    return min(HELD_MAX_S, HELD_FIRST_S.get(reason, 60) * 2 ** holds)


def ask(kind, tid, title):
    """Asks for one title on the soak screen until the daemon does not hold it. Returns (status, answer, holds).
    A 409 soak_held is waited out here and asked again for the same title, so it never reaches the log or a counter.
    A daemon that cannot take a soak ask raises SoakStop: the driver never falls back to a play on screen."""
    holds = 0
    waited = 0
    while True:
        st, res = play(kind, tid)
        if st == 409 and res.get('error') == 'soak_held':
            reason = res.get('reason') or 'unknown'
            wait = held_wait(reason, holds)
            holds += 1
            log(f'held {kind}-{tid} {title}: {reason} (hold {holds}, waited {waited} s); asking the same title again in {wait} s')
            SLEEP(wait)
            waited += wait
            continue
        if st == 503 and res.get('error') == 'soak_off':
            raise SoakStop(f'the daemon has the soak screen off (503 soak_off: {str(res.get("message", ""))[:160]}); turn NOTESD_SOAK_SCREEN on and restart it')
        if st == 400 and res.get('error') == 'invalid_body':
            msg = str(res.get('message', ''))[:200]
            if 'screen' in msg:
                raise SoakStop(f'the daemon predates the soak screen (400 invalid_body: {msg}); rebuild and restart it (scripts/install.sh)')
            raise SoakStop(f'the daemon refused the soak ask (400 invalid_body: {msg})')
        return st, res, holds


def first_frame(sid):
    """waitff.sh: the session's play log row once its first frame is in (or it ended): id, ff ms, played, ended, failure."""
    return subprocess.run([f'{D}/waitff.sh', sid], capture_output=True, text=True).stdout.strip().split('|')


def play_title(kind, tid, title, orig, year, lang, retry, block):
    """One title through the daemon on the soak screen. Returns (outcome, n): 'played', 'site', 'missed' or
    'missed_no_peer', each written as row n of soak-tried.md and added to the block; or ('requeue', None): no row, the
    network or the daemon failed and the title is asked again later. Held asks are waited out inside ask()."""
    http('POST', '/api/movies/ensure', {'kind': kind, 'tmdb_id': tid})
    st, res, holds = ask(kind, tid, title)
    block.held += holds
    if st == 0 or (st >= 500 and res.get('error') not in ('no_source',)):
        log(f'play error {st} {str(res)[:200]} for {kind}-{tid}; requeued later')
        return 'requeue', None
    n = next_n()
    label = f'{title}' + (f' / {orig}' if orig and orig != title else '') + f' ({kind}-{tid}, {lang} {year})' + (' [RETRY]' if retry else '') + (' S01E01' if kind == 'tv' else '')
    net = f'SSID {ssid()}, WARP {warp()}'
    if st == 200 and res.get('session'):
        s = res['session']
        sid = s['session_id']
        r = first_frame(sid)
        t = s.get('torrent') or {}
        chosen = next((a for a in res.get('attempts', []) if a['outcome'] == 'resolved' and a['provider'].startswith('Torrent: ')), {})
        subs = ', '.join(f"{x.get('label') or '(no label)'}{'' if x.get('english') else ' [english false]'}" for x in s.get('subtitles', [])) or 'none yet'
        aud = s.get('audio') or {}
        summ, _, _ = summarize(res, True)
        line = (f"{n} {label} PLAYED row {r[0]} ff {r[1] if len(r) > 1 else '?'} ms ({t.get('name', '?')[:70]}, {t.get('index')}, {t.get('seeds')} seeds; "
                f"{chosen.get('detail', '')[:120]}; audio {aud.get('languages')} original {aud.get('original')}; subtitles: {subs}; {summ}; {net}; soak screen; soak.py)")
        append_log(line)
        block.add(n, title, True, f"row {r[0]}")
        outcome = 'played'
    elif res.get('started') and res.get('site'):
        append_log(f"{n} {label} SITE?? ({res.get('site')}: a torrent-only play answered a site; check) ")
        block.add(n, title, False, '')
        outcome = 'site'
    else:
        summ, no_peer, flap = summarize(res, False)
        low = ' LOW-CONFIDENCE: ' + net if (ssid() == 'Employee' or flap) else ''
        append_log(f"{n} {label} NO_SOURCE ({summ};{low} soak screen; soak.py)")
        block.add(n, title, False, '')
        if flap:
            hold_line()
        outcome = 'missed_no_peer' if no_peer else 'missed'
    log(f'{n} done: {title}')
    return outcome, n


class Block:
    def __init__(self):
        self.rows = []
        self.held = 0

    def add(self, n, title, played, note):
        self.rows.append((n, title, played, note))
        if len(self.rows) >= 10:
            self.flush()

    def flush(self):
        if not self.rows:
            return
        a, b = self.rows[0][0], self.rows[-1][0]
        p = [r for r in self.rows if r[2]]
        miss = [r for r in self.rows if not r[2]]
        txt = (f'Block {a}-{b} (soak.py runner from session F6-8K, on the soak screen, {time.strftime("%Y-%m-%d %H:%M")} WIB, SSID {ssid()}, WARP {warp()}): '
               f'{len(self.rows)} counted, {len(p)} played, {len(miss)} NO_SOURCE, {self.held} asks held by the daemon (soak_held, asked again, not counted). '
               f'Played: ' + ', '.join(f'{r[1]} ({r[3]})' for r in p) + '. NO_SOURCE: ' + ', '.join(r[1] for r in miss) +
               '. Details per title in soak-tried.md. Soak screen: a second, hidden Chrome; the stream on screen untouched. '
               'No magnets, no cloud, no WARP switching by the driver, no gates, no restart.')
        append_note(PART, txt)
        self.rows = []
        self.held = 0


def queue_items():
    for line in open(QUEUE):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        k, tid, *_ = line.split('|')
        yield k, int(tid), True


def drop_queue(tid):
    lines = [l for l in open(QUEUE) if f'|{tid}|' not in l]
    open(QUEUE, 'w').writelines(lines)


def discover_items():
    """Fresh candidates after the queue: erotic first (Spanish, then other languages, Vivamax), then Spanish romance and dramas."""
    lists = [('movie', dict(with_original_language='es', with_keywords=EROTIC_KW)),
             ('tv', dict(with_original_language='es', with_keywords=EROTIC_KW)),
             ('movie', dict(with_keywords=EROTIC_KW)),
             ('tv', dict(with_keywords=EROTIC_KW)),
             ('movie', dict(with_original_language='pt', with_keywords=EROTIC_KW)),
             ('movie', dict(with_original_language='it', with_keywords=EROTIC_KW)),
             ('movie', dict(with_original_language='fr', with_keywords=EROTIC_KW)),
             ('movie', dict(with_original_language='es', with_genres='10749')),
             ('movie', dict(with_original_language='es', with_genres='18')),
             ('tv', dict(with_original_language='es', with_genres='18'))]
    for kind, q in lists:
        datef = 'primary_release_date.gte' if kind == 'movie' else 'first_air_date.gte'
        for page in range(1, 11):
            try:
                d = tmdb(f'discover/{kind}', **{datef: '2010-01-01', 'sort_by': 'vote_count.desc', 'include_adult': 'false', 'page': page, **q})
            except Exception:
                time.sleep(30)
                continue
            for r in d.get('results', []):
                yield kind, r['id'], False
            if page >= d.get('total_pages', 1):
                break


def eligible(kind, tid, retry):
    title, orig, year, lang, ov = details(tid, kind)
    if not retry:
        reg = psql(f"select count(*) from movie_titles where tmdb_id={tid} and kind='{kind}'")
        if reg != '0' or logged(kind, tid, title, orig):
            return None
    if year < '2010' or lang in BAD_LANG or any(w in (title or '').lower() for w in NEVER):
        return None
    g = tmdb(f'{kind}/{tid}').get('genres', [])
    gids = {x['id'] for x in g}
    if gids & BAD_GENRE or (lang == 'ja' and 27 not in gids):
        return None
    if MINOR.search(title or '') or MINOR.search(orig or '') or MINOR.search(ov or ''):
        log(f'skip {kind}-{tid} {title}: may involve minors')
        return None
    return title, orig, year, lang


def main():
    block = Block()
    count = 0
    seen = set()
    no_peer_streak = 0
    while True:
        src = list(queue_items())
        items = src if src else discover_items()
        progressed = False
        for kind, tid, from_queue in items:
            if (kind, tid) in seen:
                continue
            seen.add((kind, tid))
            retry = from_queue and psql(f"select count(*) from movie_titles where tmdb_id={tid} and kind='{kind}'") != '0'
            try:
                e = eligible(kind, tid, retry)
            except Exception as ex:
                log(f'tmdb details failed for {kind}-{tid}: {ex}')
                seen.discard((kind, tid))
                time.sleep(30)
                continue
            if from_queue:
                drop_queue(tid)
            if not e:
                continue
            title, orig, year, lang = e
            if count % 10 == 0:
                s = speed()
                log(f'net: SSID {ssid()}, WARP {warp()}, {s/1e6:.2f} MB/s')
                if s < 300000:
                    hold_line()
            if no_peer_streak >= 2 and ssid() == 'Employee' and 'Connected' not in warp():
                log('hold: no peer twice, WARP off on Employee; waiting up to 30 min')
                t0 = time.time()
                while time.time() - t0 < 1800 and ssid() == 'Employee' and 'Connected' not in warp():
                    time.sleep(120)
                no_peer_streak = 0
            if not tmdb_ok():
                log('TMDB down for 10 min'); seen.discard((kind, tid)); continue
            outcome, n = play_title(kind, tid, title, orig, year, lang, retry, block)
            if outcome == 'requeue':
                seen.discard((kind, tid))
                time.sleep(60)
                continue
            if outcome in ('played', 'missed'):
                no_peer_streak = 0
                progressed = True
            elif outcome == 'missed_no_peer':
                no_peer_streak += 1
                progressed = True
            count += 1
            if count % 100 == 0:
                append_note('X-DN1', f'State update (soak.py runner from session F6-8K, {time.strftime("%Y-%m-%d %H:%M")} WIB): the soak is at title {n}; part note {PART}; erotic titles first (owner rule 2026-12-14), only titles not in the registry; on the soak screen (a second, hidden Chrome; held asks are asked again and not counted). Runner: /home/miftah/mcp-notes-data/soak/soak.py, status in soak-status.txt.')
            time.sleep(3)
        if not progressed:
            log('candidate lists used up; sleeping 1 h before asking TMDB again')
            seen.clear()
            time.sleep(3600)


def self_test():
    """play() and the held retry against a fake daemon on a free loopback port, in a temporary soak folder.
    Standard library only: no network, no daemon, no file of the real soak read or written. Returns the exit code."""
    global SLEEP, ssid, warp, first_frame
    real_base, real_dir = BASE, D
    answers = []
    asks = []

    class FakeDaemon(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def answer(self, code, body):
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            raw = self.rfile.read(int(self.headers.get('Content-Length') or 0))
            body = json.loads(raw or b'{}')
            if self.path == '/api/stream/play':
                asks.append({'body': body, 'origin': self.headers.get('Origin')})
                code, answer = answers.pop(0) if answers else (500, {'error': 'self_test_out_of_answers'})
                return self.answer(code, answer)
            return self.answer(200, {'ok': True})

        def do_GET(self):
            self.answer(404, {'error': 'not_found'})

        def do_PATCH(self):
            self.answer(200, {'ok': True})

    def held(reason):
        return {'error': 'soak_held', 'reason': reason, 'message': f'self-test: held ({reason})', 'attempts': []}

    played = {'ok': True, 'page_url': '/stream/selftestsession',
              'session': {'session_id': 'selftestsession', 'provider': 'Torrent',
                          'torrent': {'name': 'The.Dog.Stars.2026.1080p', 'index': 'torrentio', 'seeds': 5},
                          'subtitles': [{'label': 'English', 'english': True}], 'audio': {'languages': ['en'], 'original': True}},
              'attempts': [{'provider': 'Index: torrentio', 'outcome': 'resolved', 'detail': '1 listed'},
                           {'provider': 'Torrent: The.Dog.Stars.2026.1080p', 'outcome': 'resolved', 'detail': 'was chosen: it delivers'}]}
    failures = []

    def check(cond, what):
        print(('   ok  ' if cond else '   FAIL ') + what)
        if not cond:
            failures.append(what)

    def rows():
        return [l for l in open(LOG, encoding='utf-8') if re.match(r'^\d{4} ', l)]

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), FakeDaemon)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    tmp = tempfile.mkdtemp(prefix='soak-self-test-')
    try:
        configure(f'http://127.0.0.1:{server.server_address[1]}', tmp)
        check(os.path.realpath(D) != os.path.realpath(real_dir), f'the self-test folder {D} is not the real soak folder')
        with open(LOG, 'w', encoding='utf-8') as f:
            f.write('# self-test log\n3740 Seed Film (movie-1, en 2020) PLAYED row 1 ff 100 ms (soak.py)\n')
        open(STATUS, 'w').close()
        sleeps = []
        SLEEP = sleeps.append
        ssid = lambda: 'self-test'
        warp = lambda: 'Disconnected'
        first_frame = lambda sid: ['77', '150', '1000', '-', '-']

        print('== held, held, then played')
        answers[:] = [(409, held('screen_pressure')), (409, held('warp_frozen')), (200, played)]
        block = Block()
        outcome, n = play_title('movie', 990002, 'The Dog Stars', 'The Dog Stars', '2026', 'en', False, block)
        check(len(asks) == 3, f'the same title was asked three times (asked {len(asks)})')
        check(all(a['body'] == {'kind': 'movie', 'tmdb_id': 990002, 'provider': 'torrent', 'screen': 'soak'} for a in asks),
              'every ask is {kind, tmdb_id, provider torrent, screen soak}: ' + json.dumps([a['body'] for a in asks]))
        check(all(a['origin'] == BASE for a in asks), 'every ask carries the daemon\'s own Origin')
        check(sleeps == [held_wait('screen_pressure', 0), held_wait('warp_frozen', 1)] == [30, 240],
              f'it waited 30 s, then 240 s before asking again (waited {sleeps})')
        check(outcome == 'played' and n == 3741, f'the play is counted once, as row 3741 (outcome {outcome}, n {n})')
        got = rows()
        check(len(got) == 2 and got[-1].startswith('3741 The Dog Stars ') and 'PLAYED' in got[-1],
              f'soak-tried.md gained exactly one row, the play: {got[1:]}')
        check(block.held == 2 and len(block.rows) == 1, f'the block holds one title and two held asks (rows {len(block.rows)}, held {block.held})')
        status = open(STATUS, encoding='utf-8').read()
        check(status.count('held movie-990002 The Dog Stars:') == 2, 'soak-status.txt has one line per hold')

        print('== a miss is still counted, and a series asks S01E01 on the soak screen')
        answers[:] = [(502, {'error': 'no_source', 'message': 'self-test: nothing', 'attempts': []})]
        outcome, n = play_title('tv', 247718, 'MobLand', 'MobLand', '2025', 'en', False, block)
        check(asks[-1]['body'] == {'kind': 'tv', 'tmdb_id': 247718, 'provider': 'torrent', 'screen': 'soak', 'season': 1, 'episode': 1},
              'the series ask: ' + json.dumps(asks[-1]['body']))
        check(outcome == 'missed' and n == 3742 and len(rows()) == 3 and 'NO_SOURCE' in rows()[-1], f'the miss is row 3742 (outcome {outcome}, n {n})')

        print('== a daemon with the soak screen off stops the driver')
        before = len(rows())
        answers[:] = [(503, {'error': 'soak_off', 'message': 'self-test: NOTESD_SOAK_SCREEN=off'})]
        try:
            play_title('movie', 990003, 'Bad Apples', 'Bad Apples', '2026', 'en', False, block)
            check(False, '503 soak_off raised SoakStop')
        except SoakStop as e:
            check('soak_off' in str(e), f'503 soak_off raised SoakStop: {e}')
        check(len(rows()) == before, 'soak_off wrote no row')

        print('== a daemon older than the soak screen stops the driver')
        answers[:] = [(400, {'error': 'invalid_body', 'message': 'Unrecognized key: "screen"'})]
        try:
            play_title('movie', 990003, 'Bad Apples', 'Bad Apples', '2026', 'en', False, block)
            check(False, '400 invalid_body naming screen raised SoakStop')
        except SoakStop as e:
            check('predates the soak screen' in str(e), f'400 invalid_body naming screen raised SoakStop: {e}')
        check(len(rows()) == before, 'invalid_body wrote no row')
        check(not answers, 'every scripted answer was asked for')
    finally:
        server.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
        configure(real_base, real_dir)
    print('soak self-test: ' + ('PASS' if not failures else f'FAIL ({len(failures)})'))
    return 0 if not failures else 1


if __name__ == '__main__':
    if '--self-test' in sys.argv[1:]:
        sys.exit(self_test())
    try:
        main()
    except SoakStop as e:
        log(f'stop: {e}')
        print(f'soak.py: stop: {e}', file=sys.stderr)
        sys.exit(2)
```

Then run `python3 -m py_compile /home/miftah/mcp-notes-data/soak/soak.py` and
`python3 /home/miftah/mcp-notes-data/soak/soak.py --self-test` (J1). Do not start the soak: the owner starts it.
**Impact:** The driver no longer works against a daemon without the soak screen: it stops with a `stop:` line in
`soak-status.txt` instead of playing on screen. The backup (`soak.py.bak-<YYYYMMDD>`) is the old driver. Its rows
gain "soak screen;" before "soak.py)"; held asks show only in `soak-status.txt` and in the block note's held count.

### Step 2: `verify.sh` (no change here)
**File:** none. Phase 3 already added `"NOTESD_SOAK_SCREEN=${NOTESD_SOAK_SCREEN:-on}"` under `--direct-stream` in
`.claude/skills/verify-notesd/scripts/verify.sh` (reconciled: the phase that adds the variable pins it, since its own
journeys and phase 5's J7 run throwaway daemons before this phase lands). Check it is there
(`grep -n 'NOTESD_SOAK_SCREEN' .claude/skills/verify-notesd/scripts/verify.sh` prints one line) and add nothing.
**Impact:** none.

### Step 3: The soak journey
**File:** `.claude/skills/verify-notesd/scripts/direct-stream/soak.sh` (new; `chmod +x`)
**Change:** A journey in the layout of `torrent.sh` and `playlog.sh`: stages, `ok`/`fail` notes in the evidence log,
`api` through `verify.sh` (saved as evidence), read-only SQL against the run's database. The owner's page is played by
hand (position reports as `web/src/stream` sends them), one report at once and one every 5 s in the background, so the
owner's stream stays on screen (the live TTL is 20 s) while the soak's torrent play takes up to the run's 40 s subtitle
wait.
**Code:**
```bash
#!/usr/bin/env bash
# soak.sh RUN [play|held ...]: the soak screen (a torrent play asked with `screen: "soak"`, played in a second Chrome
# that never shows) on a `verify.sh up --direct-stream --torrent` run. The owner's stream is a cloud play of How to Make
# a Killing (TMDB movie 467905; the fake resolver, mode hls) whose page is played here by hand: its first position
# report, then one every 5 s behind the stages, as web/src/stream sends them (no stall, 60 s buffered).
#   play  a soak ask for The Dog Stars (movie 990002, the loopback seeder's film through the fake index) answers 200
#         with ok, page_url, session and attempts; the fake CLI got exactly one more call to open, and it is
#         `open <url>/stream/<soak session>?screen=soak --screen soak` (no --fullscreen); the soak page reports once; then
#         GET /api/movies/player still answers the owner's session as `stream` and names the soak session nowhere, no
#         movie_plays row names the soak session or the soak title, the title's channel is `torrent` with the
#         session's info hash, the soak's stream_play_log row has soak = true, and the owner's row is not ended
#         (never `replaced`).
#   held  the owner's page reports a stall and 3 s of buffer while playing: a soak ask for Bad Apples (movie 990003)
#         answers 409 {error: "soak_held", reason: "screen_pressure"} (the answer soak.py waits out and asks again),
#         opens nothing and writes no stream_play_log row for that title.
# No stage named: play held. Ends with `soak: PASS (<stages>)`; the first failed check stops it with
# `soak: FAIL at <stage>`. Nothing of the owner's is reached: the opens go to the fake CLI (calls.jsonl), the torrent
# to the loopback seeder, and WARP is pinned off. Never runs the owner's soak.py.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
V="$HERE/../verify.sh"
VERIFY_HOME="${VERIFY_HOME:-$HOME/.local/state/notesd-verify}"
RUN=${1:?usage: soak.sh RUN [play|held ...]}
shift
WANTED=("$@")
if [ ${#WANTED[@]} -eq 0 ]; then WANTED=(play held); fi
DIR="$VERIFY_HOME/$RUN"
DIRECT="$DIR/direct"
TOR="$DIR/torrent"
J="$DIR/soak-journey"
[ -s "$DIRECT/upstream.json" ] || { echo "soak: $RUN was not started with --direct-stream" >&2; exit 2; }
[ -s "$TOR/index.port" ] || { echo "soak: $RUN was not started with --torrent" >&2; exit 2; }
DB="$(cat "$DIR/db")"
URL="http://127.0.0.1:$(cat "$DIR/port")"
mkdir -p "$J"
OWNER_FILM=467905
SOAK_FILM=990002
HELD_FILM=990003
STAGE=start
CODE=""
BODY=""
OWNER=""
SOAK=""
BEAT_PID=""

stage() { STAGE=$1; echo "== $STAGE"; }
ok() { echo "   ok  $*"; "$V" note "$RUN" "soak journey $STAGE: $*"; }
pass() { echo "PASS $STAGE"; }
fail() {
  echo "soak: FAIL at $STAGE: $*" >&2
  "$V" note "$RUN" "soak journey FAIL at $STAGE: $*" || true
  exit 1
}
# api METHOD PATH [JSON]: through verify.sh (evidence saved, same-origin Origin sent); sets CODE and BODY.
api() {
  local out
  out="$("$V" api "$RUN" "$@" 2>/dev/null)"
  CODE="$(sed -n 's/^< HTTP \([0-9]*\).*/\1/p' <<<"$out" | head -1)"
  BODY="$(sed '1,/^< HTTP /d' <<<"$out")"
}
q() {
  printf 'begin read only;\n%s;\nrollback;\n' "$1" \
    | docker exec -i mcp-notes-pg-verify psql -X -q -tA -v ON_ERROR_STOP=1 -U postgres -d "$DB" \
    | sed '/^BEGIN$/d;/^ROLLBACK$/d'
}
# until_row SQL WANT: the query reads WANT within 10 s (the play log writes behind the answer), else FAIL.
until_row() {
  local got="" i
  for i in $(seq 1 20); do
    got="$(q "$1")"
    [ "$got" = "$2" ] && return 0
    sleep 0.5
  done
  fail "wanted [$2], read [$got] from: $1"
}
calls_of() { if [ -f "$DIRECT/calls.jsonl" ]; then jq -s --arg v "$1" '[.[] | select(.args[0] == $v)] | length' "$DIRECT/calls.jsonl"; else echo 0; fi; }
on_screen() { curl -sS "$URL/api/movies/player" | jq -r '.stream.session_id // empty'; }
# owner_report POSITION STALLS BUFFER_S: the owner's page reports while playing; prints the HTTP status.
owner_report() {
  curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "Origin: $URL" \
    -d "{\"position_s\":$1,\"duration_s\":6000,\"paused\":false,\"buffer_s\":$3,\"stats\":{\"load\":\"ownerAAA1\",\"first_frame_ms\":800,\"played_ms\":$(($1 * 1000)),\"stalls\":$2,\"stalled_ms\":$(($2 * 2000)),\"waits\":0,\"waited_ms\":0,\"errors\":0}}" \
    "$URL/api/stream/sessions/$OWNER/position"
}
stop_beats() {
  rm -f "$J/beating"
  if [ -n "$BEAT_PID" ]; then wait "$BEAT_PID" 2>/dev/null || true; fi
  BEAT_PID=""
}
trap stop_beats EXIT
# owner_on_screen: the owner's cloud play, its page's first report, then a report every 5 s in the background.
owner_on_screen() {
  [ -z "$OWNER" ] || return 0
  echo hls >"$DIRECT/mode"
  rm -f "$DIRECT/no_subtitle"
  api POST /api/stream/play "{\"kind\":\"movie\",\"tmdb_id\":$OWNER_FILM,\"provider\":\"cloud\"}"
  [ "$CODE" = 200 ] || fail "the owner's play answered $CODE: $BODY"
  OWNER="$(jq -r .session.session_id <<<"$BODY")"
  [ "$(owner_report 5 0 60)" = 200 ] || fail "the owner's first report was refused"
  for _ in $(seq 1 20); do [ "$(on_screen)" = "$OWNER" ] && break; sleep 0.5; done
  [ "$(on_screen)" = "$OWNER" ] || fail "the owner's play ${OWNER:0:6} is not the stream on screen"
  touch "$J/beating"
  (
    p=5
    while [ -f "$J/beating" ]; do
      sleep 5
      p=$((p + 5))
      if [ -f "$J/beating" ]; then owner_report "$p" 0 60 >/dev/null || true; fi
    done
  ) &
  BEAT_PID=$!
  ok "the owner's stream ${OWNER:0:6} (cloud, movie $OWNER_FILM) is on screen and reports every 5 s"
}

stage_play() {
  stage play
  owner_on_screen
  echo ok >"$TOR/index-mode"
  local opens args hash
  opens=$(calls_of open)
  api POST /api/stream/play "{\"kind\":\"movie\",\"tmdb_id\":$SOAK_FILM,\"provider\":\"torrent\",\"screen\":\"soak\"}"
  [ "$CODE" = 200 ] || fail "the soak ask answered $CODE: $BODY"
  [ "$(jq -r '[.ok, (.page_url | type), (.session.session_id | type), (.attempts | type)] | map(tostring) | join(",")' <<<"$BODY")" = "true,string,string,array" ] \
    || fail "the soak answer is not {ok, page_url, session, attempts}: $(jq -c 'del(.attempts)' <<<"$BODY")"
  [ "$(jq -r .session.provider <<<"$BODY")" = Torrent ] || fail "the soak session's provider is $(jq -r .session.provider <<<"$BODY")"
  SOAK="$(jq -r .session.session_id <<<"$BODY")"
  hash="$(jq -r .session.torrent.info_hash <<<"$BODY")"
  ok "the soak ask played movie $SOAK_FILM from the torrent $hash as session ${SOAK:0:6}"
  [ "$(calls_of open)" = $((opens + 1)) ] || fail "expected exactly one more open, the fake CLI got $(($(calls_of open) - opens))"
  args="$(jq -s -c '[.[] | select(.args[0] == "open")][-1].args' "$DIRECT/calls.jsonl")"
  jq -e --arg sid "$SOAK" '.[0] == "open" and (.[1] | endswith("/stream/" + $sid + "?screen=soak")) and .[2:] == ["--screen", "soak"]' <<<"$args" >/dev/null \
    || fail "the soak page was opened with $args"
  ok "the fake CLI got $args: the soak screen, no --fullscreen"
  [ "$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H "Origin: $URL" \
    -d '{"position_s":5,"duration_s":600,"paused":false,"stats":{"load":"soakAAAA1","first_frame_ms":900,"played_ms":5000,"stalls":0,"stalled_ms":0,"waits":0,"waited_ms":0,"errors":0}}' \
    "$URL/api/stream/sessions/$SOAK/position")" = 200 ] || fail "the soak page's report was refused"
  until_row "select c.channel || '|' || coalesce(c.info_hash, '-') from movie_title_channels c join movie_titles t on t.id = c.title_id where t.kind = 'movie' and t.tmdb_id = $SOAK_FILM" "torrent|$hash"
  ok "the soak title's channel is torrent, info hash $hash"
  sleep 1
  api GET /api/movies/player
  [ "$(jq -r '.stream.session_id // empty' <<<"$BODY")" = "$OWNER" ] || fail "the stream on screen is $(jq -c .stream <<<"$BODY"), not the owner's ${OWNER:0:6}"
  [ "$(jq --arg s "$SOAK" '[.. | strings | select(contains($s))] | length' <<<"$BODY")" = 0 ] || fail "the player state names the soak session: $BODY"
  ok "GET /api/movies/player still answers the owner's session as stream and names the soak session nowhere"
  [ "$(q "select count(*) from movie_plays where stream_session = '$SOAK'")" = 0 ] || fail "a movie_plays row names the soak session"
  [ "$(q "select count(*) from movie_plays p join movie_titles t on t.id = p.title_id where t.kind = 'movie' and t.tmdb_id = $SOAK_FILM")" = 0 ] \
    || fail "a movie_plays row was written for the soak title"
  ok "no movie_plays row for the soak session or its title"
  until_row "select soak::text from stream_play_log where session = '$SOAK'" true
  [ "$(q "select coalesce(ended, '-') from stream_play_log where session = '$OWNER'")" = "-" ] \
    || fail "the owner's play log row is ended $(q "select ended from stream_play_log where session = '$OWNER'")"
  ok "the soak's play log row has soak = true (shared_line $(q "select shared_line::text from stream_play_log where session = '$SOAK'")); the owner's row is still open"
  pass
}

stage_held() {
  stage held
  owner_on_screen
  stop_beats
  local opens
  opens=$(calls_of open)
  [ "$(owner_report 3000 1 3)" = 200 ] || fail "the owner's stall report was refused"
  api POST /api/stream/play "{\"kind\":\"movie\",\"tmdb_id\":$HELD_FILM,\"provider\":\"torrent\",\"screen\":\"soak\"}"
  [ "$CODE" = 409 ] || fail "the soak ask under a stalling stream answered $CODE: $BODY"
  [ "$(jq -r '(.error // "-") + "|" + (.reason // "-")' <<<"$BODY")" = "soak_held|screen_pressure" ] || fail "the held answer is $BODY"
  [ "$(calls_of open)" = "$opens" ] || fail "the held ask opened a page"
  sleep 2
  [ "$(q "select count(*) from stream_play_log where kind = 'movie' and tmdb_id = $HELD_FILM")" = 0 ] || fail "the held ask wrote a play log row"
  ok "under the owner's stall the soak ask is 409 soak_held screen_pressure: no open, no play log row"
  pass
}

for s in "${WANTED[@]}"; do
  case "$s" in
    play | held) "stage_$s" ;;
    *) fail "unknown stage $s" ;;
  esac
done
STAGE=all
stop_beats
echo "soak: PASS (${WANTED[*]})"
"$V" note "$RUN" "soak journey: PASS (${WANTED[*]})"
```
Run `bash -n` on it, and `shellcheck` if it is installed. Before relying on a check, read phase 5's
`positionBody` and `ScreenWatch` (Step 0): if pressure is read only from `buffer_s` or only from the stall count, the
`held` report still triggers it (it sends both).
**Impact:** new file only.

### Step 4: The feature map
**File:** `.claude/skills/verify-notesd/features/direct-streaming.md` — a Sub-features bullet after line 106 (the
"Seek previews (seek-preview-thumbnails)" bullet ending "...when the picture fails. See \"Seek previews\" below."), and
a section inserted before `## The play log (\`stream_play_log\`)` (line 842).
**Change:** Name what proves the soak screen: the journey, the driver's self-test, the unit and integration tests the
earlier phases added (found by name, so the line stays true when a file is added), and the live proof of the second
Chrome. Before saving, run the two `grep -rl soak` commands below and check each lists the test files phases 1–5
added (if a phase named its tests without the word, write those files' paths literally instead).
**Code (Sub-features bullet):**
```markdown
- The soak screen: a torrent play asked with `screen: "soak"` (the owner's soak driver) plays in a second, hidden
  Chrome and never touches the stream on screen, its state, the owner's queue or WARP under it. See "The soak screen"
  below.
```
**Code (section):**
```markdown
## The soak screen (`screen: "soak"`)
- A torrent play asked with `screen: "soak"` (`POST /api/stream/play`, HTTP only; the owner's soak driver) opens its
  player page in a second Chrome notesd starts itself (profile `notesd-soak-chrome`, port 9334, off-screen, muted),
  never the streaming Chrome: the runner gets `open <url> --screen soak`, never `--fullscreen`. Its reports never make
  it the stream on screen (`GET /api/movies/player` keeps the owner's stream, whose play log row is never `replaced`);
  it is never in `starting` or `busy`, writes no `movie_plays` row, play event or watch state, pauses no download and
  fetches no next episode; on its page's first report it records the title's `torrent` channel. Only a torrent
  (`provider: "torrent"` or a `magnet`), else 400 `invalid_body`; `NOTESD_SOAK_SCREEN=off`: 503 `soak_off`. One soak
  session at a time (a new one ends the last `replaced`). While the on-screen player reported a stall in the last 30 s,
  or under 10 s of buffer while playing, a soak ask is 409 `soak_held` `screen_pressure` and a playing soak session is
  ended `yielded`; on SSID `Employee` with a stream on screen, a soak ask that found no peer is 409 `soak_held`
  `warp_frozen` and WARP is not switched. Its play log row has `soak`, and `shared_line` when a stream was on screen
  during the ask; the health view leaves `shared_line` rows out. See `docs/guide/streaming.md` ("The soak screen").
- Logic: `npx vitest run $(grep -rl soak tests/unit --include='*.test.ts' | sort)`; the tables:
  `npm run test:int -- $(grep -rl soak tests/integration --include='*.int.test.ts' | sort)`.
- Throwaway daemon (`$V up --direct-stream --torrent`; about two minutes, nothing billed):
  `.claude/skills/verify-notesd/scripts/direct-stream/soak.sh RUN [play|held ...]`, ends with `soak: PASS (play held)`.
  `play`: the owner's cloud stream on screen (its page's reports sent by the script every 5 s), then a soak ask for The
  Dog Stars from the loopback seeder: 200 `{ok, page_url, session, attempts}`, one more open `open <url>/stream/<soak>?screen=soak
  --screen soak` in `calls.jsonl`, `GET /api/movies/player` still the owner's session, no `movie_plays` row for the soak
  session or title, the title's channel `torrent` with the session's info hash, the soak's `stream_play_log` row
  `soak = true`, the owner's row still open. `held`: the owner's page reports a stall and 3 s of buffer, and a soak ask
  is 409 `{error: "soak_held", reason: "screen_pressure"}` (what the driver waits out), with no open and no row.
  `verify.sh` keeps `NOTESD_SOAK_SCREEN` on under `--direct-stream` (a caller's value passes through), so a run never
  reads the owner's switch from `.env.local`; `NOTESD_SOAK_SCREEN=off $V up --direct-stream --torrent` answers 503
  `soak_off`.
- The second Chrome itself (`claude/streaming/direct/cli.mjs open --screen soak`, `soak-proof`) is proven by
  `npx vitest run tests/unit/scripts` through the `evaluate` seam (no Chrome), and live only on the owner's machine:
  `node claude/streaming/direct/cli.mjs soak-proof --seconds 60` starts the soak Chrome (never the streaming Chrome) and
  passes at `played_ratio >= 0.95`. A throwaway daemon never starts a Chrome.
- The soak driver (outside the repository, `~/mcp-notes-data/soak/soak.py`): `python3 ~/mcp-notes-data/soak/soak.py
  --self-test` ends with `soak self-test: PASS`: the ask carries `screen: "soak"`, a held title is asked again after
  the wait with no row and no count, `soak_off` and an older daemon's `invalid_body` stop it. It runs against a fake
  daemon on loopback in a temporary folder and reads or writes none of the soak's files. Never run the driver itself
  against a throwaway daemon: it reads TMDB and writes the owner's soak files and notes.
```
**Impact:** documentation only.

### Step 5: The feature map index row
**File:** `.claude/skills/verify-notesd/features/README.md:24`
**Change:** Add the soak screen to the Direct streaming row's feature list.
**Code:** (the whole row, replacing line 24)
```markdown
| Direct streaming: provider registry and health, play, sessions, the stream pass-through (`/api/stream/*`), the daily provider canary, torrent downloads and their file route (`--torrent`), downloads asked for (`/api/stream/downloads`), seek previews on the player's timeline, the play log (`stream_play_log`), the soak screen (`screen: "soak"`, a second hidden Chrome for the torrent soak) | [direct-streaming.md](direct-streaming.md) | API, fake resolver and fixture stream host (`up --direct-stream`), database, loopback torrent seeder (`up --torrent`) |
```
**Impact:** documentation only.

### Step 6: CLAUDE.md, the Streaming rules
**File:** `CLAUDE.md:102`, `:105`, `:109`, `:113` (the repository's own, at the worktree root)
**Change:** Rewrite four bullets in place, short, in the file's voice. Each sentence added is checked against the code
read in Step 0; where the code says otherwise, the code wins and the sentence is rewritten (owner rule: CLAUDE.md
follows the code).
**Code (line 102, whole bullet):**
```markdown
  - **Only what notesd started.** Chrome is driven through `cdp.ps1` with its own profile (`notesd-stream-chrome`), VLC through `vlc.exe`. A soak play (`screen: "soak"`) plays in a second Chrome notesd starts itself (profile `notesd-soak-chrome`, its own port, off-screen and muted); a soak open never drives the streaming Chrome. Never the owner's everyday Chrome, and never a Chrome or a VLC notesd did not start.
```
**Code (line 105, whole bullet):**
```markdown
  - **Single writers.** `MoviesRepo` writes every `movie_*` table (the channel a title last played through only once the play is known to run: the player page's first position report or a site's player running, never at resolve time); `TorrentsRepo` writes `stream_torrents` (the owner's kept mark too, `setKept`); `DownloadsRepo` writes `stream_downloads`; `TrendingRepo` writes `stream_trending`; `PlayLogRepo` writes `stream_play_log`, only through `PlayLog` (`src/directStream/playLog/`), whose every write is caught and never fails, delays or changes a play. The stream on screen is in memory, fed by the player page alone; a paused page's `beat` never writes the database. A soak session never feeds the stream on screen, is never `starting` or `busy`, and writes no `movie_plays` row, play event or watch state: only the title's `torrent` channel, through `MoviesRepo` (`MovieStreams.recordSoakChannel`); its play log row says `soak`.
```
**Code (line 109, whole bullet):**
```markdown
  - **WARP carries the whole machine's traffic.** It is switched only by the owner (the `warp` tool, `/warp`), by a streaming site's one retry, by a torrent play that found no peer at all on SSID `Employee` (`src/directStream/torrentWarp.ts`), and by a torrent download the owner asked for that found no peer at all on SSID `Employee` (`src/directStream/downloads/warp.ts`: it holds WARP while its torrent is in the swarm and lets go when done, paused, failed or cancelled, through the stream service's one `WarpHolds`); never for a cloud stream, and put back whenever switching did not help. A soak play never switches WARP while a stream is on screen or a play is being started (it answers 409 `soak_held`), and the put-back of a WARP switched for a soak ask waits until nothing is (`src/directStream/screenWatch.ts`). `claude/streaming/warp.mjs` is the one place `warp-cli` and `netsh` run.
```
**Code (line 113, whole bullet):**
```markdown
  - **Tests.** Every path, binary, fetch, clock, transcriber and engine is injected; no test touches the network, the real `~/.claude`, the streaming Chrome or the soak Chrome: the soak Chrome is reached only through the injected runner (`DirectStreamRunner`, the fake CLI) and `claude/streaming`'s `evaluate` seams. `verify.sh` pins `NOTESD_STREAM_CANARY`, `NOTESD_TRENDING`, `NOTESD_STREAM_WARP`, the torrent indexes and the tracker lists off or to fakes. A new torrent index goes into `TORRENT_INDEX_NAMES`, `TORRENT_INDEX_URL_KEYS` (with a configuration row) and both of `verify.sh`'s index lines; a new streaming site into `sites/index.mjs` and `STREAMING_SITES` together (tests compare them).
```
If phase 5's freeze and deferred put-back live in `torrentWarp.ts` rather than `screenWatch.ts`, name the file that
holds them (Step 0's `grep -n "soak\|deferred\|busy" src/directStream/torrentWarp.ts`).
**Impact:** none on the code; `linkProblems` reads CLAUDE.md for links and none is added.

### Step 7: The guide, `### The soak screen`
**File:** `docs/guide/streaming.md:2550` — insert before `### The player page on a torrent` (line 2551), i.e. after
the WARP section's last paragraph ("...the comparison, not the speed, is the result.").
**Change:** The section. First find phase 1's proof-run record:

```sh
cd /home/miftah/.worktrees/mcp-notes/soak-screen
jq . .workflows/plan/soak-screen/phase-1-proof.json
```

Phase 1 writes its run to `.workflows/plan/soak-screen/phase-1-proof.json` (`{at, what, open, before, after, proof}`: `proof` is
`soak-proof`'s whole printed JSON, `played_ratio`, `played_s`, `wall_s`, `loops`, `stalls`, `dropped_frames`,
`hidden`). Write those numbers into the **Measured** paragraph below in place of the bracketed fields (the only values
in this plan that come from a measurement, not the code). Phase 1 measures window throttling with a local clip; it does
not play a torrent, so no soak-screen and on-screen play of the same torrent was compared, and the paragraph says so
(plan index, Decisions: R1.2 is the proof of the request's throttling risk, which does not depend on where the bytes
come from). If the file is missing, run `node claude/streaming/direct/cli.mjs soak-proof --seconds 60` on this machine
(it starts the soak Chrome, off-screen and muted, never the streaming Chrome) and use its JSON. Never write a number
that was not measured.
**Code:**
```markdown
### The soak screen

A torrent soak asks this machine for one torrent play after another, for hours: it finds out which titles a torrent
plays here, puts them on the Stream side and fills the play log. Played on the screen, every soak title would replace
what you are watching. A play that carries `screen: "soak"` (`POST /api/stream/play`; no tool takes it, the soak
driver speaks HTTP) plays on the soak screen instead: the same player page, in a Chrome nobody sees.

**The second Chrome.** notesd starts a second Chrome itself, with its own profile
(`%LOCALAPPDATA%\notesd-soak-chrome`) and DevTools port 9334, through the same `cdp.ps1` (`-ProfileName`, `-Port`,
`-Soak`). Its window is off-screen and muted (`--mute-audio`), it may start a film without a click
(`--autoplay-policy=no-user-gesture-required`), and Chrome's background throttling is off
(`--disable-background-timer-throttling`, `--disable-renderer-backgrounding`,
`--disable-backgrounding-occluded-windows`, native occlusion off), so a window nobody sees still plays at full speed
and its first frame and stalls mean what they mean on screen. `claude/streaming/direct/cli.mjs open <url> --screen soak`
navigates its tab and nothing else: no window is shown, focused or made full screen, and the streaming Chrome gets no
command. It refuses `-Show`, a window state and the tab-closing options.

**Only a torrent.** A soak play names the torrent (`provider: "torrent"`) or a magnet; anything else is 400
`invalid_body`. Its page opens on a queue of its own, so it never waits behind the streaming Chrome's resolves and they
never wait behind it.

**What a soak play does not write.** Its page's reports never make it the stream on screen: `GET /api/movies/player`
keeps your stream, and your play's row in the play log is never ended `replaced`. A soak play being started is not in
`starting` and does not make the daemon `busy`, so a restart, the canary and the import never wait on the soak. It
writes no `movie_plays` row, no play event and no watch state, never pauses a download and never fetches the next
episode. It does record the title's `torrent` channel once its page first plays, so the title is listed on the Stream
side: that is what the soak is for. One soak session at a time: a new soak play lets go of the last one's torrent and
ends its row `replaced`. The soak page's address ends `?screen=soak`, and it says so when it asks to be carried on: a
soak session the daemon lost in a restart is never carried on (403 `unknown_session`), so it never comes back as a
play on screen; the driver asks for its next title. Nor does a soak page move to another episode (404 `no_episode`).

**You go first.** A soak session's subtitle borrow (a cloud provider's English subtitle, which needs a resolve in the
streaming Chrome) waits behind every resolve or open you asked for, and is skipped while a stream is on screen or one of
your plays is being started.

**WARP does not move under your stream.** On the office network (SSID `Employee`) a torrent ask whose every torrent sent
no file list switches WARP on (see [Cloudflare WARP for torrents](#cloudflare-warp-for-torrents)), and every switch
drops the machine's connections for a second or two. While a stream is on screen or a play is being started, a soak ask
does not switch it: it answers 409 `soak_held` with reason `warp_frozen`. With nothing on screen it switches as any
torrent play does, and a WARP switched on for a soak ask is put back off only once nothing is on screen or being
started.

**The soak yields the line.** The player page on screen sends how many seconds it has buffered (`buffer_s`) with each
position report. While it reported a stall in the last 30 s, or under 10 s buffered while playing, a soak ask answers
409 `soak_held` with reason `screen_pressure` and starts nothing, and a soak session already playing is ended at once:
its torrent let go, its row ended `yielded`, and the session cannot be carried on. A held ask writes no play log row and
no channel failure: it says nothing about the title.

**The play log.** A soak play's row has `soak` set. A soak ask during which a stream was on screen or a play was being
started, at any moment, also has `shared_line` set: the line was shared, so its time to the first frame and its stalls
say nothing about the torrent. The [stream health](#stream-health) view leaves `shared_line` rows out of its figures and
its could-not-be-played list and says how many it left out.

**The driver.** The owner's soak driver (`soak.py`, kept outside the repository with the soak's own files) sends
`screen: "soak"` with every ask. On 409 `soak_held` it waits, 30 s for `screen_pressure` and 120 s for `warp_frozen`,
doubled for every hold in a row and at most 10 minutes a wait, then asks for the same title again: a held ask is no row
in its log and does not move its count. A daemon that answers 503 `soak_off`, or 400 `invalid_body` naming `screen`
(one older than the soak screen), stops it with a line in its status file; it never falls back to a play on screen.
`python3 soak.py --self-test` proves this against a fake daemon.

**Measured** on [`at`]: the risk is that Chrome throttles a window nobody sees, so the soak player would stall and
make a good torrent look bad. `cli.mjs soak-proof --seconds [proof.seconds]` played a local clip (no torrent, no
network: only the window is under test) in the soak Chrome's off-screen window and played [proof.played_s] s of media
in [proof.wall_s] s of wall time, [proof.played_ratio × 100] % (it passes at 95 %), with [proof.stalls] stalls and
[proof.dropped_frames] dropped frames; the window was off-screen, not minimized, and `visible` to the page
([proof.hidden, in words]). This is a throttling proof, not a torrent comparison: a soak-screen play and an on-screen
play of the same torrent were not compared. The record is `.workflows/plan/soak-screen/phase-1-proof.json`.

**Off.** `NOTESD_SOAK_SCREEN=off` answers every soak play 503 `soak_off` and starts nothing; a play without `screen`
is the same either way.
```
**Impact:** documentation only. The two in-guide links are anchors (`#cloudflare-warp-for-torrents`,
`#stream-health`); `linkProblems` skips `#` targets, but both headings exist.

### Step 8: The guide, its other lines
**File:** `docs/guide/streaming.md` — five places.

(a) **Line 365**, "## The streaming Chrome": after `- It never touches a Chrome it did not start, and never closes one.`
add:
```markdown
- A soak play (`screen: "soak"`) never comes here: it plays in a second Chrome notesd starts itself, with the profile
  `notesd-soak-chrome` and port 9334, off-screen and muted (see [The soak screen](#the-soak-screen)).
```

(b) **Lines 1040-1045**, "### The play log": replace the paragraph that begins `A row is closed with how the play
ended:` with:
```markdown
A row is closed with how the play ended: `finished` (the film ended), `closed` (the page closed),
`replaced` (another play's page took the screen, or a newer soak play took the soak screen), `expired`
(the session ended in memory), `restart` (the daemon started and found it open), or `yielded` (a soak
play that gave the line to the stream on screen). A closed row whose page reports again is open
again. It also keeps the provider it ended on, the automatic and owner-asked source switches, the
refreshes, why the daemon last moved it, and where the English subtitle came from (the stream, the
cache, a subtitle from outside the stream, a torrent's subtitle tier, or none). A soak play's row
says `soak`, and `shared_line` when a stream was on screen during its ask (see
[The soak screen](#the-soak-screen)).
```

(c) **Line 2159**, "### Stream health": after `ask, but never puts a title on the list of those that could not be played.`
add a sentence on the next line:
```markdown
A soak play measured while a stream was on screen (`shared_line`) is left out of every figure and of that list, and
the answer counts how many were left out (`shared_line`): the line was shared, so it says nothing about the torrent.
```

(d) **Line 3189**, "## The rules in the code": after the sub-bullet that begins `  - Cloudflare WARP for torrents
(\`src/directStream/torrentWarp.ts\``, add:
```markdown
  - The soak screen (`screen: "soak"`, torrent plays only): a second Chrome, profile `notesd-soak-chrome` on its own port (`SOAK_PROFILE`, `SOAK_PORT` in `claude/streaming/chrome.mjs`; `cdp.ps1 -Soak` refuses `-Show`, a window state and the tab-closing options), opened only by `direct/cli.mjs open <url> --screen soak`, which never calls `start()` and never sends the streaming Chrome a command. `DirectStreamService` opens a soak page on `soakChain`, never `serial()`; keeps one soak session at a time; leaves soak out of `starting()`, `torrentsOnScreen()` and `watched()`; and answers 503 `soak_off` when `NOTESD_SOAK_SCREEN` is off. The position route (`src/http/directStreamApi.ts`) never feeds `StreamLive` from a soak session, never ends another play `replaced` for it and never calls `recordPosition`: it records the title's `torrent` channel once (`MovieStreams.recordSoakChannel`, through `MoviesRepo`). The owner's jobs run before a soak's in `serial()` (`priority` `low`), and a soak session's subtitle borrow is skipped while `screenBusy()`. `ScreenWatch` (`src/directStream/screenWatch.ts`) says when a stream is on screen or being started and when the on-screen page is under pressure (a stall within 30 s, under 10 s buffered while playing): a soak ask is then 409 `soak_held` (`screen_pressure`, or `warp_frozen` instead of a WARP switch), a playing soak session is let go and ended `yielded`, and `WarpHolds` puts a WARP switched for a soak ask back only once nothing is on screen. `PlayLog` writes `soak` and `shared_line` (`PlayLog.shared`), and the health view leaves `shared_line` rows out. A held ask writes no row and no channel failure. Tests reach the soak Chrome only through the injected runner and `evaluate` seams.
```

(e) **Line 3240**, "## Where the code is": after the row `| \`src/directStream/ahead.ts\` | The next episode, ...|` add:
```markdown
| `src/directStream/screenWatch.ts`, `claude/streaming/chrome.mjs` (`SOAK_PROFILE`, `SOAK_PORT`), `claude/streaming/direct/cli.mjs` (`open --screen soak`, `soak-proof`) | The soak screen: what is on screen or being started and the pressure on its line; the second Chrome and its proof run |
```

(f) **Line 3272**, "## Proving a change": after the bullet `- Direct streaming: the feature map entry is ...`
(ends `every other throwaway run has it off.`) add:
```markdown
- The soak screen: `scripts/direct-stream/soak.sh RUN` on `verify.sh up --direct-stream --torrent` (an owner's stream
  on screen, then a soak ask through the fake CLI: `open --screen soak`, the owner's stream kept, no play row, the
  `torrent` channel, `soak` in the play log; then a held ask); the second Chrome live by
  `node claude/streaming/direct/cli.mjs soak-proof --seconds 60`; the driver by `python3 soak.py --self-test`. See the
  feature map entry.
```
Every symbol and path named in (d) and (e) is checked by J2's lever (below) before this phase is called done.
**Impact:** documentation only. No tool, route or environment table is copied into the guide.

### Step 9: Docs check and tests
**File:** none
**Change:** Run, in the worktree: `npm run docs:check`, `npx vitest run tests/unit/docs/reference.test.ts`,
`npm run typecheck`, `npm test`. No picture is added or retaken: this phase changes no UI (the Stream health page's
`shared_line` figure is phase 2's, and its picture, if any, is that phase's), and the movies guide's real-library
pictures are never touched.
**Impact:** none.

## Principles applied

- Laziness protocol: the driver gains no config file, flags or classes beyond what the held retry and the self-test need (two env overrides, one exception, one function per concern); the journey reuses `torrent.sh`'s and `playlog.sh`'s helpers verbatim; `verify.sh` gets nothing here (phase 3's one line already keeps the target on), not a soak flag of its own.
- Boundary discipline: every daemon answer the driver can get is sorted in one place, `ask()`: held, stop, or a play answer. `main()` and the logging never see a held ask, so "not counted" holds by construction, not by a check in each counter.
- Make illegal states unrepresentable: `play_title` returns one outcome word (`played`, `site`, `missed`, `missed_no_peer`, `requeue`) instead of the old interleaved flags (`progressed`, `no_peer_streak`, `seen.discard`) set in four branches, so `main()` maps each outcome to its counters once.
- Build the lever: J2 extracts every path and symbol the guide's soak lines name and checks each exists in the landed code, so a renamed symbol fails the proof instead of leaving a stale doc; the driver ships its own `--self-test` instead of a "run it and watch" check.
- Test behavior, not implementation: the self-test asserts on what crosses the HTTP boundary (the fake daemon's recorded bodies and Origin) and on the log and status files, not on `ask()`'s internals; `soak.sh` asserts on HTTP answers, the fake CLI's recorded args and rows.

## Verification

**Build:** `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run typecheck && python3 -m py_compile /home/miftah/mcp-notes-data/soak/soak.py && bash -n .claude/skills/verify-notesd/scripts/direct-stream/soak.sh`
**Tests:** `npm test` (includes `tests/unit/docs/reference.test.ts`) and `npm run docs:check`
**Proof:** the driver's self-test against a fake daemon, the docs checks plus a check that every code name the new docs use exists, and the soak journey on a throwaway daemon.
- Harness: `.claude/skills/verify-notesd` (`scripts/verify.sh`, `scripts/direct-stream/soak.sh`). The driver lives outside the repo and is proven by its own `--self-test`, which touches no file of the real soak.
- Feature-map entries: `features/direct-streaming.md` ("The soak screen")
- Journeys:
  - **J1** · traces R6.1 — with the soak not running (`pgrep -af soak.py` prints nothing): `S=/home/miftah/mcp-notes-data/soak; B=$(mktemp); (cd $S && sha256sum soak-tried.md soak-status.txt queue-erotic.txt) >"$B"; python3 $S/soak.py --self-test; echo "exit $?"; (cd $S && sha256sum -c "$B"); ls $S/soak.py.bak-*; grep -c "'screen': 'soak'" $S/soak.py` → passes when the self-test prints every check as `ok` and ends `soak self-test: PASS` (three asks of movie 990002, each body `{kind, tmdb_id, provider: torrent, screen: soak}`; waits `[30, 240]`; one row, 3741; two `held` status lines; `soak_off` and `invalid_body` stop it), `exit 0`, all three real files `OK` (untouched), a backup file listed, and the grep prints at least 1
  - **J2** · traces R6.2 — `cd /home/miftah/.worktrees/mcp-notes/soak-screen && npm run docs:check && npx vitest run tests/unit/docs/reference.test.ts && grep -c '^### The soak screen$' docs/guide/streaming.md && for w in notesd-soak-chrome soak_held warp_frozen screen_pressure shared_line yielded NOTESD_SOAK_SCREEN; do grep -q "$w" docs/guide/streaming.md || echo "GUIDE MISSING $w"; done; for w in notesd-soak-chrome recordSoakChannel soak_held 'soak Chrome'; do grep -q "$w" CLAUDE.md || echo "CLAUDE.md MISSING $w"; done; sed -n '/^### The soak screen/,/^### The player page on a torrent/p;/^  - The soak screen (/p;/screenWatch.ts.*SOAK_PROFILE/p' docs/guide/streaming.md | grep -oE '`(src|claude|web)/[^` ]+`' | tr -d '`' | sort -u | while read -r p; do test -e "$p" || echo "PATH MISSING $p"; done; for s in SOAK_PROFILE SOAK_PORT soakChain recordSoakChannel ScreenWatch screenBusy soak-proof; do grep -rq -- "$s" src claude || echo "SYMBOL MISSING $s"; done` → passes when `docs:check` prints `docs: reference is current`, the vitest file passes, the heading count prints `1`, and no line starting `GUIDE MISSING`, `CLAUDE.md MISSING`, `PATH MISSING` or `SYMBOL MISSING` is printed
  - **J3** · traces R6.3 — `cd /home/miftah/.worktrees/mcp-notes/soak-screen && V=.claude/skills/verify-notesd/scripts/verify.sh && $V up --direct-stream --torrent` (note `RUN=`), then `.claude/skills/verify-notesd/scripts/direct-stream/soak.sh RUN play`, then `grep -n 'direct-stream/soak.sh' .claude/skills/verify-notesd/features/direct-streaming.md` → passes when the journey prints `soak: PASS (play)` (each `ok` line: the soak answer `{ok, page_url, session, attempts}` from the torrent; the fake CLI's args `["open","<url>/stream/<soak>?screen=soak","--screen","soak"]`; the player still the owner's session; no `movie_plays` row; channel `torrent|<info hash>`; `soak = true`; the owner's row open), the evidence folder `~/.local/state/notesd-verify/RUN/evidence/` holds the `api-POST/api/stream/play` transcripts and `LOG.md` with the `soak journey play:` lines, and the grep prints at least one line of the feature map
  - **J4** · traces R6.1 — on the same RUN after J3: `.claude/skills/verify-notesd/scripts/direct-stream/soak.sh RUN held`, then `$V down RUN` → passes when it prints `soak: PASS (held)`: the real daemon's held answer is 409 with `error` `soak_held` and `reason` `screen_pressure`, exactly the keys `soak.py`'s `ask()` waits on, with no open and no play log row
- Neighbor check: the owner's own plays still replace each other and a torrent play without `screen` is as before. On a fresh `$V up --direct-stream` run: `.claude/skills/verify-notesd/scripts/direct-stream/playlog.sh RUN2 replaced` → `PASS replaced`; on a fresh `$V up --direct-stream --torrent` run: `.claude/skills/verify-notesd/scripts/direct-stream/torrent.sh RUN3 fallback named` → `torrent: PASS (fallback named)` (the open there is still `open <url> --fullscreen`); then `$V down RUN2`, `$V down RUN3`.
- Cost: none billed (fake resolver, fake index, loopback seeder; no chat, no model).
**Exit criteria:** `soak self-test: PASS` with the real soak files unchanged and a dated backup beside `soak.py`;
`npm run docs:check` reports the reference current and J2 prints no MISSING line; `soak.sh RUN` ends
`soak: PASS (play held)` on a `--direct-stream --torrent` throwaway daemon; `npm test` passes.

## Assumptions

- Phases 1–5 landed with the contracts C1–C5 of the plan index. The specific behaviour this phase's text and checks
  rely on is listed under **Requires** above; Step 0 reads each from the code before a sentence is written.
- Phase 3's fake CLI keeps writing every call's `args` to `calls.jsonl` (it does today, before any other branch), so
  `soak.sh` reads `["open", <url>, "--screen", "soak"]` there.
- Phase 5's pressure fires on the owner's report that raises `stats.stalls` and/or carries `buffer_s: 3` with
  `paused: false`; `soak.sh held` sends both.
- Phase 1 recorded its proof run in `.workflows/plan/soak-screen/phase-1-proof.json`; if it is missing, Step 7 reruns `soak-proof` live.
- No other phase edits `docs/guide/streaming.md`, `CLAUDE.md` or the verify-notesd feature map. If phase 2 or 5
  already added a sentence on `soak` / `shared_line` / `yielded` to "The play log" or "Stream health", Step 8 (b)/(c)
  merges into it instead of adding a second one.

## Handoffs

- None of this phase's criteria are left untraced.
- `docs/guide/movies.md` ("Stream health" on the wall's page): answered by phase 2 (reconciled). Phase 2 shows the
  `shared_line` count on `HealthPage.tsx` and writes its bullet in `docs/guide/movies.md` "Stream health" and the
  Stream health entry of `features/movies.md`; with no shared-line row the page renders as before, so the real-library
  picture `health.png` stays true and is not retaken. This phase does not touch the movies guide or its pictures.
- A `screen` parameter on the MCP tool `direct_stream_play` stays out of scope (plan index); nothing here adds one.
- The soak driver's own WARP hold (`no_peer_streak` in `main()`, waiting while WARP is off on `Employee`) is left as it
  was: with the daemon's freeze (R4, phase 5) it may be redundant, but removing it changes the owner's soak rules and
  is the owner's call.
- Starting the soak again with the new driver is the owner's: this phase edits the driver and never runs `main()`.

## Rollback

Restore the driver: `cp -p /home/miftah/mcp-notes-data/soak/soak.py.bak-<YYYYMMDD> /home/miftah/mcp-notes-data/soak/soak.py`
(the old ask has no `screen` key and works against any daemon). Revert this phase's commit on `feature/soak-screen`
(the guide, CLAUDE.md, the feature map, `soak.sh`); nothing else depends on them. `verify.sh`'s line is phase 3's.
