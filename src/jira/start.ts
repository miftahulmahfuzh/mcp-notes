import { randomUUID } from 'node:crypto';
import type { AppDeps } from '../deps.js';
import { readLiveRegistry, type LiveSession } from '../sessions/registry.js';
import {
  defaultClaudeWindowDeps,
  messagePane,
  openClaudeWindow,
  pickTmuxSession,
  promptArgs,
  type ClaudeWindowDeps,
  type SessionResumer,
  type TmuxDeps,
} from '../sessions/resume.js';
import { AUTO_MERGE_TICK_MS, startAutoMerge, type AutoMergeDeps, type AutoMergeStore, type AutoMergeSupervisor } from './autoMerge.js';
import { JiraClient, defaultCredentialFiles, loadAuth } from './client.js';
import { startTicketByHand, type ManualStartResult } from './manual.js';
import { linkTicketNotes, singleFlight } from './notes.js';
import { JiraWatchRepo } from './repo.js';
import { startWatcher, type OpenOutcome, type WatchDeps, type Watcher } from './watch.js';

export interface OpenTicketOptions {
  repoDir: string;
  model: string;
  permissionMode: string;
}

/**
 * A new window named after the ticket, in the owner's most recently used tmux session, at the watched checkout. The
 * notes-session hook makes the session a node of that project on /projects like any other; `--name` gives it the key.
 */
export async function openTicketWindow(
  window: ClaudeWindowDeps,
  opts: OpenTicketOptions,
  key: string,
  prompt: string,
  newId: () => string = randomUUID,
): Promise<OpenOutcome> {
  // The session's id is chosen here and handed to claude, so the ticket's row names its session from the start.
  const sessionId = newId();
  try {
    const session = await pickTmuxSession(window);
    if (session === null) return { ok: false, reason: 'no_tmux' };
    const created = await openClaudeWindow(window, session, opts.repoDir, key, [
      '--model',
      opts.model,
      '--permission-mode',
      opts.permissionMode,
      '--name',
      key,
      '--session-id',
      sessionId,
      ...promptArgs(prompt),
    ]);
    return { ok: true, window: created.window, sessionId };
  } catch (err) {
    return { ok: false, reason: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}

/** The delays after a start by hand at which the new session's node is looked for, to link its ticket note. */
export const NOTE_RETRY_MS = [4_000, 15_000, 60_000] as const;

export interface TicketSessions {
  /** False when no Jira address or checkout is configured: nothing can be started or linked. */
  readonly configured: boolean;
  readonly baseUrl: string;
  /** `/fix-jira-ticket`: see startTicketByHand. */
  startByHand(ticket: string): Promise<ManualStartResult | { status: 'not_configured' }>;
  /** Links the ticket note of every session whose node exists by now. Never throws; returns the keys it linked. */
  linkNotes(): Promise<string[]>;
}

export interface TicketSessionsIo {
  log?: (line: string) => void;
  window?: () => ClaudeWindowDeps;
  jira?: { issue: JiraClient['issue'] };
  setTimeout?: (fn: () => void, ms: number) => unknown;
}

/**
 * What the HTTP routes and the watch share: starting a ticket by hand, and linking the tickets' notes. It works with
 * the watch OFF as long as `JIRA_WATCH_BASE_URL` and `JIRA_WATCH_REPO_DIR` are set: a start by hand is something the
 * owner asked for, not something the daemon does on its own.
 */
export function createTicketSessions(deps: Pick<AppDeps, 'config' | 'db' | 'service'>, io: TicketSessionsIo = {}): TicketSessions {
  const log = io.log ?? ((line: string) => console.log(line));
  const cfg = deps.config.jiraWatch;
  const baseUrl = cfg?.baseUrl ?? '';
  const configured = cfg !== undefined && baseUrl !== '' && cfg.repoDir !== '';
  const store = new JiraWatchRepo(deps.db);
  const linkNotes = singleFlight(() =>
    linkTicketNotes({ store, notes: deps.service, log }, baseUrl).catch((err: unknown) => {
      log(`[notesd] jira: could not link ticket notes: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }),
  );
  const later = io.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms).unref());
  return {
    configured,
    baseUrl,
    linkNotes,
    async startByHand(ticket) {
      if (!configured || cfg === undefined) return { status: 'not_configured' };
      const files = cfg.credentialsFile !== null ? [cfg.credentialsFile] : defaultCredentialFiles();
      const window = io.window ?? (() => defaultClaudeWindowDeps({ claudeBin: deps.config.chat.claudeBin }));
      const result = await startTicketByHand(
        {
          jira: io.jira ?? new JiraClient({ baseUrl, auth: () => loadAuth(files) }),
          store,
          open: (key, prompt) => openTicketWindow(window(), { repoDir: cfg.repoDir, model: cfg.model, permissionMode: cfg.permissionMode }, key, prompt),
          now: () => new Date(),
          log,
        },
        ticket,
        baseUrl,
      );
      // The node appears with the session's first hook call; look for it a few times, then leave it to the next read of the list.
      if (result.status === 'opened') for (const ms of NOTE_RETRY_MS) later(() => void linkNotes(), ms);
      return result;
    },
  };
}

export interface StartJiraWatchIo {
  log?: (line: string) => void;
  /** Tests pass a fake; default: the real Jira, tmux and database. */
  start?: (deps: WatchDeps, settings: Parameters<typeof startWatcher>[1], pollMs: number) => Watcher;
  window?: () => ClaudeWindowDeps;
}

/**
 * The Jira watch (src/jira/): off unless NOTESD_JIRA_WATCH=on. Returns the watcher to close, or null when off.
 */
export function startJiraWatch(deps: Pick<AppDeps, 'config' | 'db'> & Partial<Pick<AppDeps, 'service'>>, io: StartJiraWatchIo = {}): Watcher | null {
  const log = io.log ?? ((line: string) => console.log(line));
  const cfg = deps.config.jiraWatch;
  if (cfg === undefined || !cfg.enabled) return null;
  const files = cfg.credentialsFile !== null ? [cfg.credentialsFile] : defaultCredentialFiles();
  const window = io.window ?? (() => defaultClaudeWindowDeps({ claudeBin: deps.config.chat.claudeBin }));
  const watchDeps: WatchDeps = {
    jira: new JiraClient({ baseUrl: cfg.baseUrl, auth: () => loadAuth(files) }),
    store: new JiraWatchRepo(deps.db),
    open: (key, prompt) => openTicketWindow(window(), { repoDir: cfg.repoDir, model: cfg.model, permissionMode: cfg.permissionMode }, key, prompt),
    now: () => new Date(),
    log,
  };
  // Without the notes service (a test's deps) the passes run and no note is written.
  const service = deps.service;
  if (service !== undefined) {
    const tickets = createTicketSessions({ config: deps.config, db: deps.db, service }, { log });
    watchDeps.afterPass = async () => void (await tickets.linkNotes());
  }
  log(
    `[notesd] jira watch on: ${cfg.baseUrl} every ${Math.round(cfg.pollMs / 1000)} s, sessions in ${cfg.repoDir} on ${cfg.model}, up to ${cfg.dailyCap} a day`,
  );
  return (io.start ?? startWatcher)(watchDeps, { baseUrl: cfg.baseUrl, jql: cfg.jql, match: cfg.match, dailyCap: cfg.dailyCap }, cfg.pollMs);
}

export interface StartJiraAutoMergeIo {
  /** The daemon's one SessionResumer (shared with the HTTP routes): closed ticket sessions are resumed through it. */
  resumer: SessionResumer;
  log?: (line: string) => void;
  /** Tests pass a fake; default: Claude Code's live-session registry under CLAUDE_HOME. */
  live?: () => Promise<Map<string, LiveSession>>;
  /** Tests pass a fake; default: this machine's tmux (NOTESD_TMUX_BIN, NOTESD_TMUX_SOCKET). */
  window?: () => TmuxDeps;
  /** Tests pass a fake; default: JiraWatchRepo on the daemon's database. */
  store?: AutoMergeStore;
  /** Tests pass a fake loop or one with fake timers; default: startAutoMerge. */
  start?: (deps: AutoMergeDeps, intervalMs: number) => AutoMergeSupervisor;
}

/**
 * The Jira auto-merge supervisor (src/jira/autoMerge.ts). Started whenever `JIRA_WATCH_BASE_URL` and
 * `JIRA_WATCH_REPO_DIR` are set, with the watch on or off, because sessions started by hand with `/fix-jira-ticket`
 * exist with the watch off. It sends only while the switch stored in `jira_watch_state` is on (off by default, and
 * on every throwaway or test database). Returns the supervisor to close, or null when the Jira settings are absent.
 */
export function startJiraAutoMerge(deps: Pick<AppDeps, 'config' | 'db'>, io: StartJiraAutoMergeIo): AutoMergeSupervisor | null {
  const cfg = deps.config.jiraWatch;
  if (cfg === undefined || cfg.baseUrl === '' || cfg.repoDir === '') return null;
  const log = io.log ?? ((line: string) => console.log(line));
  let tmuxDeps: TmuxDeps | undefined;
  const window = io.window ?? (() => (tmuxDeps ??= defaultClaudeWindowDeps({ claudeBin: deps.config.chat.claudeBin })));
  const autoMergeDeps: AutoMergeDeps = {
    store: io.store ?? new JiraWatchRepo(deps.db),
    live: io.live ?? (() => readLiveRegistry({ claudeHome: deps.config.sessions.claudeHome })),
    // messagePane only: resumeNode would focus the pane first and move the owner's tmux client.
    typeIntoPane: (paneId, text) => messagePane(window(), paneId, text),
    resumer: io.resumer,
    permissionMode: cfg.permissionMode,
    now: () => new Date(),
    log,
  };
  log(
    `[notesd] jira auto-merge supervisor on: a tick every ${Math.round(AUTO_MERGE_TICK_MS / 1000)} s; it sends only while the switch in /jira-sessions is ON`,
  );
  return (io.start ?? startAutoMerge)(autoMergeDeps, AUTO_MERGE_TICK_MS);
}
