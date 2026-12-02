import { ticketPrompt } from './prompt.js';

/** A spawn that keeps failing is left alone after this many tries. */
export const MAX_SPAWN_ATTEMPTS = 3;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface WatchIssue {
  key: string;
  summary: string;
  created: Date;
  /** Jira login name, null when unassigned. */
  assignee: string | null;
  labels: string[];
  components: string[];
}

export interface WatchStore {
  since(now: Date): Promise<Date>;
  known(): Promise<Map<string, { status: 'spawned' | 'failed'; attempts: number }>>;
  spawnedSince(from: Date): Promise<number>;
  recordSpawned(issue: WatchIssue, opened: { window: string; sessionId: string }, at: Date): Promise<void>;
  recordFailed(issue: WatchIssue, message: string, at: Date): Promise<void>;
}

/** `no_tmux`: no tmux server to open a window in. The ticket is left unrecorded and tried again at the next pass. */
export type OpenOutcome = { ok: true; window: string; sessionId: string } | { ok: false; reason: 'no_tmux' } | { ok: false; reason: 'failed'; message: string };

export interface WatchDeps {
  jira: { me(): Promise<string>; search(jql: string): Promise<WatchIssue[]> };
  store: WatchStore;
  /** Opens the ticket's Claude Code window with this first prompt. */
  open(key: string, prompt: string): Promise<OpenOutcome>;
  now(): Date;
  log(line: string): void;
}

export interface WatchSettings {
  baseUrl: string;
  jql: string;
  match: string | null;
  dailyCap: number;
}

/** A candidate counts when it is the owner's, or the pattern matches its summary, one of its labels or components. */
export function matches(issue: WatchIssue, me: string, pattern: RegExp | null): boolean {
  if (issue.assignee !== null && issue.assignee === me) return true;
  if (pattern === null) return false;
  return [issue.summary, ...issue.labels, ...issue.components].some((text) => pattern.test(text));
}

export interface PassResult {
  candidates: number;
  opened: string[];
  failed: string[];
  /** Tickets that wait for a later pass: no tmux, or today's cap is used up. */
  waiting: string[];
}

/**
 * One pass. A ticket opens a session when Jira created it after this machine first watched (so the backlog of the
 * first start never opens anything), it matches, and no session was opened for it before. Oldest first, at most
 * `dailyCap` in any 24 hours; the rest wait. Throws only when Jira or the store cannot be read.
 */
export async function runPass(deps: WatchDeps, settings: WatchSettings): Promise<PassResult> {
  const now = deps.now();
  const since = await deps.store.since(now);
  const me = await deps.jira.me();
  const pattern = settings.match === null ? null : new RegExp(settings.match, 'i');
  const known = await deps.store.known();
  const fresh = (await deps.jira.search(settings.jql))
    .filter((issue) => issue.created.getTime() > since.getTime() && matches(issue, me, pattern))
    .filter((issue) => {
      const row = known.get(issue.key);
      return row === undefined || (row.status === 'failed' && row.attempts < MAX_SPAWN_ATTEMPTS);
    })
    .sort((a, b) => a.created.getTime() - b.created.getTime());

  const result: PassResult = { candidates: fresh.length, opened: [], failed: [], waiting: [] };
  if (fresh.length === 0) return result;

  let room = settings.dailyCap - (await deps.store.spawnedSince(new Date(now.getTime() - DAY_MS)));
  for (const issue of fresh) {
    if (room <= 0) {
      result.waiting.push(issue.key);
      continue;
    }
    const outcome = await deps.open(issue.key, ticketPrompt(issue.key, `${settings.baseUrl}/browse/${issue.key}`));
    if (outcome.ok) {
      await deps.store.recordSpawned(issue, { window: outcome.window, sessionId: outcome.sessionId }, deps.now());
      result.opened.push(issue.key);
      room -= 1;
      deps.log(`[notesd] jira watch: opened a session for ${issue.key} in ${outcome.window}`);
    } else if (outcome.reason === 'no_tmux') {
      result.waiting.push(issue.key);
    } else {
      await deps.store.recordFailed(issue, outcome.message, deps.now());
      result.failed.push(issue.key);
      deps.log(`[notesd] jira watch: could not open a session for ${issue.key}: ${outcome.message}`);
    }
  }
  return result;
}

export interface Watcher {
  /** Stops the timer and waits for a pass in flight. */
  close(): Promise<void>;
}

export interface WatcherTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/**
 * Runs a pass now and then every `pollMs`, never two at once. A pass that throws is logged once per distinct
 * message (Jira down for a night is one line, not hundreds) and the next pass tries again; so is a wait.
 */
export function startWatcher(deps: WatchDeps, settings: WatchSettings, pollMs: number, timers: WatcherTimers = globalThis): Watcher {
  let running: Promise<void> | null = null;
  let lastNote = '';
  const note = (line: string): void => {
    if (line === lastNote) return;
    lastNote = line;
    if (line !== '') deps.log(line);
  };
  const tick = (): void => {
    if (running !== null) return;
    running = runPass(deps, settings)
      .then((r) => note(r.waiting.length > 0 ? `[notesd] jira watch: ${r.waiting.join(', ')} waiting (no tmux server, or today's cap is used up)` : ''))
      .catch((err: unknown) => note(`[notesd] jira watch: pass failed: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        running = null;
      });
  };
  tick();
  const handle = timers.setInterval(tick, pollMs);
  return {
    async close() {
      timers.clearInterval(handle);
      if (running !== null) await running;
    },
  };
}
