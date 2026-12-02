import { randomUUID } from 'node:crypto';
import type { AppDeps } from '../deps.js';
import { defaultClaudeWindowDeps, openClaudeWindow, pickTmuxSession, promptArgs, type ClaudeWindowDeps } from '../sessions/resume.js';
import { JiraClient, defaultCredentialFiles, loadAuth } from './client.js';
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

export interface StartJiraWatchIo {
  log?: (line: string) => void;
  /** Tests pass a fake; default: the real Jira, tmux and database. */
  start?: (deps: WatchDeps, settings: Parameters<typeof startWatcher>[1], pollMs: number) => Watcher;
  window?: () => ClaudeWindowDeps;
}

/**
 * The Jira watch (src/jira/): off unless NOTESD_JIRA_WATCH=on. Returns the watcher to close, or null when off.
 */
export function startJiraWatch(deps: Pick<AppDeps, 'config' | 'db'>, io: StartJiraWatchIo = {}): Watcher | null {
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
  log(
    `[notesd] jira watch on: ${cfg.baseUrl} every ${Math.round(cfg.pollMs / 1000)} s, sessions in ${cfg.repoDir} on ${cfg.model}, up to ${cfg.dailyCap} a day`,
  );
  return (io.start ?? startWatcher)(watchDeps, { baseUrl: cfg.baseUrl, jql: cfg.jql, match: cfg.match, dailyCap: cfg.dailyCap }, cfg.pollMs);
}
