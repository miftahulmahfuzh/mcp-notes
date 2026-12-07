import { ticketPrompt } from './prompt.js';
import { ticketGate, type OpenOutcome, type TicketGate, type WatchIssue, type WatchStore } from './watch.js';

/** A Jira issue key as Jira writes it. The same shape toWatchIssue accepts. */
const KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

/**
 * The ticket a person named: a bare key (`PBT-2861`, any case) or its address on the configured Jira
 * (`…/browse/PBT-2861`, `…?selectedIssue=PBT-2861`). Null when it is neither. An address on another host is refused:
 * the session would be sent to read a ticket this daemon has no credentials for.
 */
export function parseTicketRef(input: string, baseUrl: string): { key: string } | { error: 'invalid' | 'other_host' } {
  const text = input.trim();
  if (text === '') return { error: 'invalid' };
  if (!/^https?:\/\//i.test(text)) {
    const key = text.toUpperCase();
    return KEY.test(key) ? { key } : { error: 'invalid' };
  }
  let url: URL;
  let base: URL;
  try {
    url = new URL(text);
    base = new URL(baseUrl);
  } catch {
    return { error: 'invalid' };
  }
  if (url.host !== base.host) return { error: 'other_host' };
  const fromPath = /\/browse\/([^/?#]+)/.exec(url.pathname)?.[1];
  const candidate = (fromPath ?? url.searchParams.get('selectedIssue') ?? '').toUpperCase();
  return KEY.test(candidate) ? { key: candidate } : { error: 'invalid' };
}

export type ManualStartResult =
  /** A session was opened and recorded. */
  | { status: 'opened'; key: string; summary: string; window: string; sessionId: string }
  /** A session was opened for this ticket before, by the watch or by hand: nothing was started. */
  | { status: 'already_started'; key: string }
  | { status: 'invalid_ticket' | 'other_host' | 'unknown_ticket' | 'no_tmux' }
  | { status: 'failed'; message: string };

export interface ManualStartDeps {
  jira: { issue(key: string): Promise<WatchIssue | null> };
  store: Pick<WatchStore, 'hasSession' | 'recordSpawned'>;
  open(key: string, prompt: string): Promise<OpenOutcome>;
  now(): Date;
  log(line: string): void;
  gate?: TicketGate;
}

/**
 * `/fix-jira-ticket`: the owner starts a ticket's session by hand. It is the watch's session in every other way
 * (same window, checkout, model, six steps), and it is recorded in the same table, which is what makes the watch
 * skip the ticket afterwards and `/jira-sessions` list it.
 *
 * Neither the watch's `since`, its match, nor its daily cap applies: the owner asked for this ticket. What does
 * apply is one ticket, one session. The "already started" answer is given BEFORE Jira is asked and before anything
 * opens, and the check is made again inside the gate the watch uses, so two starts of one ticket, or a start racing
 * a pass, still open one session.
 */
export async function startTicketByHand(deps: ManualStartDeps, input: string, baseUrl: string): Promise<ManualStartResult> {
  const ref = parseTicketRef(input, baseUrl);
  if ('error' in ref) return { status: ref.error === 'other_host' ? 'other_host' : 'invalid_ticket' };
  const { key } = ref;

  if (await deps.store.hasSession(key)) return { status: 'already_started', key };

  const issue = await deps.jira.issue(key);
  if (issue === null) return { status: 'unknown_ticket' };

  return (deps.gate ?? ticketGate).run(async (): Promise<ManualStartResult> => {
    if (await deps.store.hasSession(key)) return { status: 'already_started', key };
    const opened = await deps.open(key, ticketPrompt(key, `${baseUrl}/browse/${key}`, 'manual'));
    if (!opened.ok) return opened.reason === 'no_tmux' ? { status: 'no_tmux' } : { status: 'failed', message: opened.message };
    await deps.store.recordSpawned(issue, { window: opened.window, sessionId: opened.sessionId }, deps.now(), 'manual');
    deps.log(`[notesd] jira: opened a session for ${key} in ${opened.window} (started by hand)`);
    return { status: 'opened', key, summary: issue.summary, window: opened.window, sessionId: opened.sessionId };
  });
}
