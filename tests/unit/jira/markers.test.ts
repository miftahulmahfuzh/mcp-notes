import { describe, expect, it } from 'vitest';
import { mergeResultOf, sessionReportOf } from '../../../src/jira/markers.js';

describe('sessionReportOf', () => {
  it('reads each value from a whole line, first or anywhere, trimmed', () => {
    expect(sessionReportOf('JIRA-SESSION-RESULT: ready-fix\n\nThe fix is on fix/BUG-7.')).toBe('ready-fix');
    expect(sessionReportOf('Report\n\n  JIRA-SESSION-RESULT: ready-no-fix  \r\nmore')).toBe('ready-no-fix');
    expect(sessionReportOf('JIRA-SESSION-RESULT: blocked')).toBe('blocked');
  });

  it('the same line twice is still one value', () => {
    expect(sessionReportOf('JIRA-SESSION-RESULT: ready-fix\nbody\nJIRA-SESSION-RESULT: ready-fix')).toBe('ready-fix');
  });

  it('reads nothing from no reply, no line, two different lines, or an unknown value', () => {
    expect(sessionReportOf(null)).toBeNull();
    expect(sessionReportOf('All done, the fix is pushed.')).toBeNull();
    expect(sessionReportOf('JIRA-SESSION-RESULT: ready-fix\nJIRA-SESSION-RESULT: blocked')).toBeNull();
    expect(sessionReportOf('JIRA-SESSION-RESULT: ready-fix\nJIRA-SESSION-RESULT: done')).toBeNull();
    expect(sessionReportOf('JIRA-SESSION-RESULT: Ready-Fix')).toBeNull();
  });

  it('reads nothing from a marker that is not the whole line', () => {
    expect(sessionReportOf('I wrote JIRA-SESSION-RESULT: ready-fix above')).toBeNull();
    expect(sessionReportOf('`JIRA-SESSION-RESULT: ready-fix`')).toBeNull();
    expect(sessionReportOf('**JIRA-SESSION-RESULT: ready-fix**')).toBeNull();
    expect(sessionReportOf('JIRA-SESSION-RESULT: ready-fix.')).toBeNull();
  });

  it('does not read a merge result as a report', () => {
    expect(sessionReportOf('JIRA-MERGE-RESULT: merged')).toBeNull();
  });
});

describe('mergeResultOf', () => {
  it('reads each value', () => {
    expect(mergeResultOf('JIRA-MERGE-RESULT: merged\nOn main at abc123, staging verified.')).toBe('merged');
    expect(mergeResultOf('JIRA-MERGE-RESULT: comment-only')).toBe('comment-only');
    expect(mergeResultOf('JIRA-MERGE-RESULT: failed\nStep: deploy_staging. Reason: the job failed.')).toBe('failed');
  });

  it('reads nothing that is ambiguous or absent', () => {
    expect(mergeResultOf(null)).toBeNull();
    expect(mergeResultOf('JIRA-SESSION-RESULT: ready-fix')).toBeNull();
    expect(mergeResultOf('JIRA-MERGE-RESULT: merged\nJIRA-MERGE-RESULT: failed')).toBeNull();
    expect(mergeResultOf('JIRA-MERGE-RESULT: ok')).toBeNull();
  });
});
