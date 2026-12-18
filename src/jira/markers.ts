/**
 * The two machine-readable lines a Jira ticket session writes, because src/jira/prompt.ts tells it to. Its first report
 * says whether it is ready for `p` (`JIRA-SESSION-RESULT:`); its answer to the auto-merge queue's `p` says how that
 * ended (`JIRA-MERGE-RESULT:`). A marker is a whole line of a stored reply: trimmed, case-sensitive, nothing else on
 * the line. Sessions are told to write it as the FIRST line of the final message, because a stored reply is cut to
 * MAX_REPLY_STORE_CHARS from its start; the parser accepts it on any line.
 *
 * Nothing can be read (null) when there is no marker line, when two lines name different values, or when a line starts
 * with the prefix but names no known value. The queue never acts on null. The prompts build their text from the
 * constants below, so the words a session is told to write and the words read back cannot drift apart.
 */

export const SESSION_RESULT_PREFIX = 'JIRA-SESSION-RESULT: ';
export const MERGE_RESULT_PREFIX = 'JIRA-MERGE-RESULT: ';

export const SESSION_REPORTS = ['ready-fix', 'ready-no-fix', 'blocked'] as const;
export const MERGE_RESULTS = ['merged', 'comment-only', 'failed'] as const;

/** `ready-fix`: a fix is committed, pushed and verified. `ready-no-fix`: nothing here needs changing. `blocked`: anything else. */
export type SessionReport = (typeof SESSION_REPORTS)[number];
/** `merged`: on main, deployed to staging, verified, ticket moved. `comment-only`: ticket commented, no fix. `failed`: anything else. */
export type MergeResult = (typeof MERGE_RESULTS)[number];

export function sessionResultLine(report: SessionReport): string {
  return `${SESSION_RESULT_PREFIX}${report}`;
}

export function mergeResultLine(result: MergeResult): string {
  return `${MERGE_RESULT_PREFIX}${result}`;
}

function markerOf<T extends string>(reply: string | null, prefix: string, values: readonly T[]): T | null {
  if (reply === null) return null;
  let found: T | null = null;
  for (const raw of reply.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(prefix)) continue;
    const named = line.slice(prefix.length);
    const value = values.find((v) => v === named);
    if (value === undefined) return null;
    if (found !== null && found !== value) return null;
    found = value;
  }
  return found;
}

/** The one report value among the reply's lines; null when there is none or two different ones. */
export function sessionReportOf(reply: string | null): SessionReport | null {
  return markerOf(reply, SESSION_RESULT_PREFIX, SESSION_REPORTS);
}

/** The one merge result among the reply's lines; null when there is none or two different ones. */
export function mergeResultOf(reply: string | null): MergeResult | null {
  return markerOf(reply, MERGE_RESULT_PREFIX, MERGE_RESULTS);
}
