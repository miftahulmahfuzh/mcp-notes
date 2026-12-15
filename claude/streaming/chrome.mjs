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
