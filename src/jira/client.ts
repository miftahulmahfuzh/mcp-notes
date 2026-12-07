import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WatchIssue } from './watch.js';

/** One page of a search; the watch reads at most MAX_PAGES of them per pass. */
export const PAGE_SIZE = 100;
export const MAX_PAGES = 5;
export const JIRA_TIMEOUT_MS = 30_000;

/** The files of the two reader skills, in the order they are tried when JIRA_WATCH_CREDENTIALS_FILE is unset. */
export function defaultCredentialFiles(home: string = os.homedir()): string[] {
  return [path.join(home, '.config/issue-ticket-reader/credentials'), path.join(home, '.config/confluence-reader/credentials')];
}

/** Shell-style KEY=VALUE lines; `export`, quotes and comments are tolerated. */
export function parseCredentials(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m === null) continue;
    const value = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
    if (value !== '') out[m[1]!] = value;
  }
  return out;
}

/** The Authorization header for these credentials, or null when they hold no usable pair. Never logged. */
export function authHeader(creds: Readonly<Record<string, string>>): string | null {
  const pat = creds.JIRA_PAT ?? creds.CONFLUENCE_PAT;
  if (pat !== undefined) return `Bearer ${pat}`;
  const user = creds.JIRA_USER ?? creds.CONFLUENCE_USER;
  const pass = creds.JIRA_PASS ?? creds.JIRA_API_TOKEN ?? creds.CONFLUENCE_PASS ?? creds.CONFLUENCE_API_TOKEN;
  if (user !== undefined && pass !== undefined) return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  return null;
}

/** The first file that holds a usable pair. Throws (naming files, never contents) when none does. */
export async function loadAuth(files: readonly string[], read: (file: string) => Promise<string> = (f) => readFile(f, 'utf8')): Promise<string> {
  for (const file of files) {
    let text: string;
    try {
      text = await read(file);
    } catch {
      continue;
    }
    const header = authHeader(parseCredentials(text));
    if (header !== null) return header;
  }
  throw new Error(`no Jira credentials in ${files.join(' or ')}`);
}

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface JiraClientOptions {
  baseUrl: string;
  /** Read at every pass, so a rotated password needs no restart. */
  auth: () => Promise<string>;
  fetch?: FetchLike;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === 'string' ? v : str((v as { name?: unknown } | null)?.name))).filter((v) => v !== '');
}

/** One issue of a search answer, or null when it has no key or no readable creation time. */
export function toWatchIssue(raw: unknown): WatchIssue | null {
  const issue = raw as { key?: unknown; fields?: Record<string, unknown> } | null;
  const key = str(issue?.key);
  const fields = issue?.fields ?? {};
  const created = new Date(str(fields.created).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key) || Number.isNaN(created.getTime())) return null;
  return {
    key,
    summary: str(fields.summary),
    created,
    assignee: str((fields.assignee as { name?: unknown } | null)?.name) || null,
    labels: names(fields.labels),
    components: names(fields.components),
  };
}

/** Jira Server REST (api/2), read-only: who the credentials belong to, and a JQL search. */
export class JiraClient {
  private readonly fetch: FetchLike;

  constructor(private readonly opts: JiraClientOptions) {
    this.fetch = opts.fetch ?? ((url, init) => fetch(url, init));
  }

  private async get(pathAndQuery: string, missing: 'throw' | 'null' = 'throw'): Promise<unknown> {
    const res = await this.fetch(`${this.opts.baseUrl}${pathAndQuery}`, {
      headers: { Authorization: await this.opts.auth(), Accept: 'application/json' },
      signal: AbortSignal.timeout(JIRA_TIMEOUT_MS),
    });
    if (res.status === 404 && missing === 'null') return null;
    if (!res.ok) throw new Error(`Jira answered HTTP ${res.status}`);
    return res.json();
  }

  /**
   * One issue by key, or null when Jira has none the credentials can see (Jira answers 404 for both). For
   * `/fix-jira-ticket`: a typo must not open a session that would then find nothing to read.
   */
  async issue(key: string): Promise<WatchIssue | null> {
    const raw = await this.get(`/rest/api/2/issue/${encodeURIComponent(key)}?fields=summary,created,assignee,labels,components`, 'null');
    return raw === null ? null : toWatchIssue(raw);
  }

  /** The login name the credentials belong to (`assignee.name` of the owner's tickets). */
  async me(): Promise<string> {
    const name = str(((await this.get('/rest/api/2/myself')) as { name?: unknown } | null)?.name);
    if (name === '') throw new Error('Jira did not say who the credentials belong to');
    return name;
  }

  /** Every issue of `jql`, newest first, up to MAX_PAGES pages. */
  async search(jql: string): Promise<WatchIssue[]> {
    const out: WatchIssue[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({
        jql: `${jql} ORDER BY created DESC`,
        startAt: String(page * PAGE_SIZE),
        maxResults: String(PAGE_SIZE),
        fields: 'summary,created,assignee,labels,components',
      });
      const body = (await this.get(`/rest/api/2/search?${query.toString()}`)) as { issues?: unknown; total?: unknown } | null;
      const issues = Array.isArray(body?.issues) ? body.issues : [];
      for (const raw of issues) {
        const issue = toWatchIssue(raw);
        if (issue !== null) out.push(issue);
      }
      const total = typeof body?.total === 'number' ? body.total : 0;
      if (issues.length < PAGE_SIZE || (page + 1) * PAGE_SIZE >= total) break;
    }
    return out;
  }
}
