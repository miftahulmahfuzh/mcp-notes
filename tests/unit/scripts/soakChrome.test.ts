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
    // Measured on this machine: a Chrome that starts with a window takes the foreground (minimized or
    // not), /json/new opens a tab in front, and SetWindowPlacement pulls an off-screen window back
    // onto a monitor. So: no window at start, every soak tab a background window of its own, and
    // moved with SetWindowPos without activating.
    expect(CDP).toContain("'--no-startup-window'");
    expect(CDP).toContain('newWindow = $true; background = $true');
    expect(CDP.match(/\/json\/new\?/g)).toHaveLength(1);
    expect(CDP).toContain('if ($Soak) { return New-SoakTab $soakBounds }');
    // The streaming Chrome opens a tab in front only for -Show (a film about to play there); every other tab, an
    // index's search page (ext.to) while the owner watches full screen included, opens in the background.
    expect(CDP).toContain('if ($Show) { return Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:$Port/json/new?$Origin" -TimeoutSec 5 }');
    expect(CDP).toContain('return New-BackgroundTab');
    expect(CDP).toContain("params = @{ url = $Origin; background = $true }");
    // Every reopen of a stuck tab goes through New-SiteTab, never /json/new directly.
    expect(CDP.match(/New-SiteTab/g)?.length).toBeGreaterThanOrEqual(3);
    expect(CDP).toContain('SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER');
    expect(CDP).not.toMatch(/extern bool SetWindowPlacement/);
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
