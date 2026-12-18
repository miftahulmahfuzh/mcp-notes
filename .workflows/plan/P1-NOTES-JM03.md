> Adopted from `/home/miftah/mcp-notes/.workflows/orchestration/jira-auto-merge/PLAN.md` phase 3. Source: `.workflows/plan/jira-auto-merge/phase-3.md`.
> Written and reconciled by /analyze — edit the source, not this copy.

# Phase 3: The pane: toggle, glyph, halt line

**Plan set:** `JIRA_AUTO_MERGE_PLAN.md`
**Analysis:** `.workflows/analyze/20261218-130401-K7QM_code_analyzer.md`
**Satisfies:** R2 — the `/jira-sessions` pane shows and flips auto-merge, marks tickets the queue handled, and shows a halted queue
**Criteria:** R2.1, R2.2, R2.3
**Depends on:** none (runs beside phase 1; plans against the index's "Shared contract" JSON, faked in the mod's tests)
**Difficulty:** NORMAL
**Package:** `claude/mods/jira-sessions`

---

## Goal

After this phase the pane reads `auto_merge`, `merge`, `report` and `last_prompt_by` from
`GET /api/jira/sessions`. Its header gets a second line with an `auto-merge: ON|OFF` Button that
posts the opposite value to `POST /api/jira/auto-merge` and redraws from the daemon's answer (code
in the mod, no model turn), followed by ` · merging <KEY>` / ` · N waiting`. A halted queue adds a
red `queue halted at <KEY>: <reason>` line with a `resume queue` Button
(`POST /api/jira/auto-merge/resume`). Each ticket's first line carries a glyph right after the state
dot, and its row keeps exactly three lines. A daemon that sends no `auto_merge` gets the pane as it
is today.

## Interface Contract

**Deletes:** nothing. The private type `Listing` (`hooks/register.tsx:98`) gains a field.
**Renames:** none.
**Creates (all in `claude/mods/jira-sessions/hooks/register.tsx`, exported):**
types `MergeState`, `Merge`, `Halt`, `AutoMerge`, `AutoMergeAnswer`, `Glyph`;
functions `autoMergeOf(raw: unknown): AutoMerge | null`, `autoMergeLabel(enabled: boolean): string`,
`queueText(am: AutoMerge): string`, `haltText(h: Halt): string`, `glyphOf(merge: Merge | null | undefined): Glyph | null`,
`typedBy(s: TicketSession): 'you' | 'auto' | 'opened'`, `answerOf(text: string): AutoMergeAnswer`,
`toggleText(wanted: boolean, httpStatus: number, answer: AutoMergeAnswer): string | null`,
`resumeText(httpStatus: number, answer: AutoMergeAnswer): string | null`.
Pane element keys: Button `auto-merge`, Button `auto-merge-resume`, row Box `row:<KEY>`.
**Signature changes:** `TicketSession` gains optional `report`, `merge`, `last_prompt_by` (all optional, so a
daemon that predates them still parses).
**Requires (from other phases), read exactly as the index's Shared contract says, faked in tests:**
- `GET /api/jira/sessions` top-level `auto_merge: { enabled: boolean, halted: {key, reason, at} | null, current: string | null, queued: string[] }` (phase 1).
- each session's `merge: null | { state: 'sent'|'merged'|'comment-only'|'failed', sent_at, done_at, detail }`, `report`, `last_prompt_by: 'owner'|'auto'|null` (phase 1).
- `POST /api/jira/auto-merge` with body `{"enabled": <bool>}` → 200 `{ "auto_merge": {…} }`; 403 `{error:'forbidden', message?}`; 400 `invalid_body` (phase 1).
- `POST /api/jira/auto-merge/resume`, no body → 200 `{ "auto_merge": {…} }` with `halted: null` (phase 1).
- Both POSTs accepted from the mod's `$.http.fetch`, which sends no `Origin` header, exactly as the existing `POST /api/jira/sessions/:key/go` is today (phase 1's loopback guard must treat a missing `Origin` as allowed).
**Leaves alone (owned by others):** everything outside `claude/mods/jira-sessions/` — `src/**`, `tests/unit/**`, `scripts/docs/**` (phases 1, 2); `CLAUDE.md`, `docs/guide/sessions.md`, `.claude/skills/verify-notesd/**` (phase 4). `hooks/hooks.json` and `tsconfig.json` in the mod are unchanged.

## Files

| File | Action | What changes |
|---|---|---|
| `claude/mods/jira-sessions/hooks/register.tsx` | modify (whole-file replacement below) | header comment `:1-13`; new types after `:36`; new helpers after `:125`; `Listing` `:98`; `refresh` `:133-151`; two press functions after `:186`; `ui.render` `:262-323` |
| `claude/mods/jira-sessions/tests/register.test.tsx` | modify | import line `:4`; `worldOf` `:24-50` takes a function for POST answers; six tests appended after `:227` |
| `claude/mods/jira-sessions/README.md` | modify | a paragraph after `:9`, one more guide link at `:11-13` |
| `claude/mods/jira-sessions/.claude-plugin/plugin.json` | modify | `version` `:3` → `0.4.0`, `description` `:4` |

## Implementation Steps

**Before Step 1:** the mod's `.claude-plugin/types/` (the engine's type stubs, which `tsconfig.json` includes) is
gitignored (`claude/mods/jira-sessions/.gitignore:2`), so the worktree has none. Read the API types from
`/home/miftah/mcp-notes/claude/mods/jira-sessions/.claude-plugin/types/`; if `claude plugin validate` or `claude plugin test`
needs them in place, copy that folder into the worktree's `claude/mods/jira-sessions/.claude-plugin/` (it stays ignored;
never commit it). Never edit the main checkout.

Invariant 0 (no older rule outranks this feature): the files this phase owns are rewritten where they say the owner
alone types into a ticket session. `register.tsx`'s header ("each time you type into that session") becomes "each time a
prompt is typed into that session, by you or by the daemon's auto-merge queue" (Step 1); the README and `plugin.json`
(Steps 5 and 6) name the queue. Nothing in the mod says a ticket session never merges, deploys or writes to Jira.

### Step 1: The pane reads, draws and switches auto-merge
**File:** `claude/mods/jira-sessions/hooks/register.tsx:1-324` (replace the whole file)
**Change:** Types for the new fields; pure helpers (`autoMergeOf` validates the daemon's object once, at
the boundary — everything after it trusts `AutoMerge`); `Listing.autoMerge` (null = a daemon without
the queue, which gates the switch, the halt line and every glyph); `refresh` parses `auto_merge`;
`switchAutoMerge` / `resumeQueue` post and, on a 200 carrying a valid `auto_merge`, put that answer into
`listing` and redraw — no re-read of the list, so what is drawn is the daemon's answer; the header's
second line and halt line; the glyph on line 1 after the dot; `typedBy` for `you` / `auto`; a key per
row Box. Everything not listed is unchanged from today's file.
**Code:**
```tsx
/**
 * jira-sessions: `/jira-sessions` opens a side pane listing every Claude Code session opened for a
 * Jira ticket (src/jira/*), running and closed alike, whether the mcp-notes Jira watch opened it or
 * you did. `/fix-jira-ticket <KEY or address>` is how you do: it asks the daemon to open the same
 * session the watch would, for a ticket the watch missed.
 *
 * The pane keeps nothing: the daemon's `GET /api/jira/sessions` is the list, already sorted (a
 * ticket goes to the top when its session opens, and again each time a prompt is typed into that
 * session, by you or by the daemon's auto-merge queue),
 * so every session, in any project, shows the same thing. A row is three lines: where the session
 * is, the ticket's summary cut to one line, and its two actions side by side, `Jira` and `go`.
 * `go` switches tmux to a running session's pane; for a closed one it asks the daemon
 * (`POST /api/jira/sessions/<KEY>/go`) to resume the session in a new tmux window.
 *
 * Auto-merge (the daemon's queue that types `p` into ready ticket sessions one at a time): when the
 * list carries `auto_merge`, the header's second line is an `auto-merge: ON|OFF` Button that posts
 * the opposite of what it shows to `POST /api/jira/auto-merge` and redraws from the daemon's answer,
 * here in the mod with no model turn, then ` · merging <KEY>` and ` · N waiting`. A halted queue adds
 * a red `queue halted at <KEY>: <reason>` line with a `resume queue` Button
 * (`POST /api/jira/auto-merge/resume`). A ticket the queue handled has a glyph on its first line,
 * right after the dot (⇡ merged, ✎ commented only, ✗ failed, … in flight), never a line of its own,
 * and a row the queue typed into last says `auto` where it would say `you`. A daemon older than the
 * queue sends no `auto_merge`: then there is no switch, no halt line and no glyph.
 */
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

export const PANE = 'jira-sessions'
export const TITLE = 'Jira sessions'
export const REFRESH_MS = 15_000
export const DEFAULT_WALL = 'http://localhost:7317'
export const SUMMARY_MAX = 90

export type MergeState = 'sent' | 'merged' | 'comment-only' | 'failed'

/** What the auto-merge queue did with a ticket. Null (or absent) when it never typed into it. */
export type Merge = { state: MergeState; sent_at: string; done_at: string | null; detail: string | null }

export type Halt = { key: string; reason: string; at: string }

/** `auto_merge` of `GET /api/jira/sessions`, and of both auto-merge POSTs' answers. */
export type AutoMerge = { enabled: boolean; halted: Halt | null; current: string | null; queued: string[] }

export type TicketSession = {
  key: string
  url: string
  summary: string
  node_id: string | null
  state: 'running' | 'closed'
  status: string | null
  pane: string | null
  spawned_at: string
  last_prompt_at: string | null
  sort_at: string
  /** `manual`: started with /fix-jira-ticket. Absent from a daemon older than that command. */
  source?: 'watch' | 'manual'
  note_id?: string | null
  /** The marker of the session's report. Absent from a daemon older than auto-merge. */
  report?: 'ready-fix' | 'ready-no-fix' | 'blocked' | null
  /** Absent from a daemon older than auto-merge. */
  merge?: Merge | null
  /** Who typed the last prompt: `auto` when it was the auto-merge queue. Absent from an older daemon. */
  last_prompt_by?: 'owner' | 'auto' | null
}

/** What `POST /api/jira/sessions` answers, whatever the status. */
export type StartAnswer = {
  status?: string
  error?: string
  message?: string
  key?: string
  window?: string
  session?: TicketSession | null
}

/** What `POST /api/jira/sessions/<KEY>/go` answers, whatever the status. */
export type GoAnswer = {
  action?: string
  window?: string
  error?: string
  message?: string
}

/** What either auto-merge POST answers, whatever the status; nothing in it is trusted until read. */
export type AutoMergeAnswer = { auto_merge?: unknown; error?: unknown; message?: unknown }

/** The mark a ticket's first line carries after the state dot. */
export type Glyph = { text: '⇡' | '✎' | '✗' | '…'; color: 'green' | 'red' | 'yellow' | undefined }

/** A session `go` can reach: running in a tmux pane, or closed with a node the daemon can resume. */
export function canGo(s: TicketSession): boolean {
  return (s.state === 'running' && isPaneId(s.pane)) || s.node_id !== null
}

/** What the go button says once the daemon answered. */
export function goText(key: string, httpStatus: number, answer: GoAnswer): string {
  const where = answer.window ? ` (${answer.window})` : ''
  if (httpStatus === 200 && (answer.action === 'resumed' || answer.action === 'attached')) return `Resumed ${key} in a new window${where}`
  if (httpStatus === 200) return `Switched to ${key}${where}`
  return `Could not go to ${key}: ${answer.message ?? `the notes daemon answered HTTP ${httpStatus}`}`
}

/** Only an http(s) address is ever made a link: a daemon with no Jira address configured sends a bare path. */
export function isWebUrl(url: string | undefined): url is string {
  return typeof url === 'string' && /^https?:\/\/[^\s/]+/.test(url)
}

/** Where a session is, in a few words: "node A0-3G, running (idle), opened 5m ago". */
export function whereOf(s: TicketSession, now: number): string {
  const node = s.node_id === null ? 'no node yet' : `node ${s.node_id}`
  const state = s.state === 'running' ? `running${s.status ? ` (${s.status})` : ''}` : 'closed'
  const by = s.source === 'manual' ? 'started by hand' : 'opened by the watch'
  return `${node}, ${state}, ${by} ${ago(s.spawned_at, now)} ago`.replace('now ago', 'just now')
}

/**
 * What /fix-jira-ticket says, from the daemon's answer alone. Every case names what happened to the
 * ticket in its first words, because the one that matters most is the one where nothing was started.
 */
export function startText(ticket: string, httpStatus: number, answer: StartAnswer, now: number): string {
  const key = answer.key ?? ticket
  if (httpStatus === 201 && answer.status === 'opened') {
    return `Started a session for ${key}${answer.window ? ` in tmux window ${answer.window}` : ''}. It works alone and stops with a report; /jira-sessions lists it.`
  }
  if (httpStatus === 409 || answer.error === 'already_started') {
    const where = answer.session ? ` (${whereOf(answer.session, now)})` : ''
    return `Nothing was started: ${key} already has a session${where}. /jira-sessions takes you to it.`
  }
  return `Nothing was started for ${ticket}: ${answer.message ?? `the notes daemon answered HTTP ${httpStatus}`}`
}

/** `autoMerge` null: the daemon predates the auto-merge queue, and the pane draws none of it. */
type Listing = { watching: boolean; sessions: TicketSession[]; autoMerge: AutoMerge | null }

/** The daemon's address from the option; the default when it is unset or not an http(s) address. */
export function wallOf(options: PluginOptions): string {
  const raw = String(options.wallUrl ?? '').trim().replace(/\/+$/, '')
  return /^https?:\/\/[^\s/]+/.test(raw) ? raw : DEFAULT_WALL
}

/** "now", "5m", "3h", "2d": how long ago, short enough for a narrow pane. */
export function ago(iso: string, now: number): string {
  const ms = now - Date.parse(iso)
  if (!Number.isFinite(ms) || ms < 60_000) return 'now'
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

/** One line of a ticket's summary: a leading run of [tags] dropped, whitespace folded, cut to fit. */
export function shorten(summary: string, max = SUMMARY_MAX): string {
  const text = summary.replace(/^(\s*\[[^\]]*\])+\s*/, '').replace(/\s+/g, ' ').trim() || summary.trim()
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/** A tmux pane id as the daemon reports it: nothing else is ever handed to tmux. */
export function isPaneId(pane: string | null): pane is string {
  return pane !== null && /^%\d+$/.test(pane)
}

/**
 * The daemon's `auto_merge`, read once where it enters the mod. Null when it is absent or has no
 * boolean `enabled` (a daemon older than the queue); a missing `current` or `queued` reads as none.
 */
export function autoMergeOf(raw: unknown): AutoMerge | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (typeof r.enabled !== 'boolean') return null
  const h = r.halted
  let halted: Halt | null = null
  if (typeof h === 'object' && h !== null) {
    const hr = h as Record<string, unknown>
    if (typeof hr.key === 'string' && hr.key !== '') {
      halted = { key: hr.key, reason: typeof hr.reason === 'string' ? hr.reason : '', at: typeof hr.at === 'string' ? hr.at : '' }
    }
  }
  const current = typeof r.current === 'string' && r.current !== '' ? r.current : null
  const queued = Array.isArray(r.queued) ? r.queued.filter((k): k is string => typeof k === 'string') : []
  return { enabled: r.enabled, halted, current, queued }
}

/** The switch's label: what the daemon says now, never what a press asked for. */
export function autoMergeLabel(enabled: boolean): string {
  return `auto-merge: ${enabled ? 'ON' : 'OFF'}`
}

/** What follows the switch: " · merging BUG-3 · 2 waiting", or nothing when the queue is idle. */
export function queueText(am: AutoMerge): string {
  const merging = am.current === null ? '' : ` · merging ${am.current}`
  const waiting = am.queued.length === 0 ? '' : ` · ${am.queued.length} waiting`
  return `${merging}${waiting}`
}

/** The halt line: the key, then the first non-empty line of the reason with its whitespace folded. */
export function haltText(h: Halt): string {
  const reason = h.reason
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .find(line => line !== '')
  return reason === undefined ? `queue halted at ${h.key}` : `queue halted at ${h.key}: ${reason}`
}

/** The glyph for what the queue did with a ticket; null when it never typed into it. */
export function glyphOf(merge: Merge | null | undefined): Glyph | null {
  switch (merge?.state) {
    case 'merged':
      return { text: '⇡', color: 'green' }
    case 'comment-only':
      return { text: '✎', color: undefined }
    case 'failed':
      return { text: '✗', color: 'red' }
    case 'sent':
      return { text: '…', color: 'yellow' }
    default:
      return null
  }
}

/** Who moved the row to where it is: the owner typing (`you`), the queue typing (`auto`), or the open. */
export function typedBy(s: TicketSession): 'you' | 'auto' | 'opened' {
  if (s.last_prompt_at === null || s.last_prompt_at !== s.sort_at) return 'opened'
  return s.last_prompt_by === 'auto' ? 'auto' : 'you'
}

/** An auto-merge POST's body as an object; `{}` when it is not JSON or not an object. */
export function answerOf(text: string): AutoMergeAnswer {
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null ? (parsed as AutoMergeAnswer) : {}
  } catch (err) {
    return {}
  }
}

function reasonOf(httpStatus: number, answer: AutoMergeAnswer): string {
  return typeof answer.message === 'string' && answer.message.trim() !== ''
    ? answer.message.trim()
    : `the notes daemon answered HTTP ${httpStatus}`
}

/** The toast after the switch was pressed: null when the daemon now says what was asked, else one sentence. */
export function toggleText(wanted: boolean, httpStatus: number, answer: AutoMergeAnswer): string | null {
  const now = httpStatus === 200 ? autoMergeOf(answer.auto_merge) : null
  if (now !== null && now.enabled === wanted) return null
  if (now !== null) return `Auto-merge is still ${now.enabled ? 'on' : 'off'}: the notes daemon did not switch it`
  return `Auto-merge was not switched ${wanted ? 'on' : 'off'}: ${reasonOf(httpStatus, answer)}`
}

/** The toast after `resume queue` was pressed: null when the halt is gone, else one sentence. */
export function resumeText(httpStatus: number, answer: AutoMergeAnswer): string | null {
  const now = httpStatus === 200 ? autoMergeOf(answer.auto_merge) : null
  if (now !== null && now.halted === null) return null
  if (now !== null && now.halted !== null) return `The queue is still halted at ${now.halted.key}`
  return `The queue was not resumed: ${reasonOf(httpStatus, answer)}`
}

// Module state: starts over on a reload, and the next draw asks the daemon again.
let listing: Listing | undefined
let failure: string | undefined
let isLoading = false
let isPolling = false

async function refresh($: EngineInterface, wall: string): Promise<void> {
  if (isLoading) return
  isLoading = true
  try {
    const res = await $.http.fetch(`${wall}/api/jira/sessions`)
    if (!res.ok) {
      failure = `the notes daemon answered HTTP ${res.status}`
    } else {
      const body = JSON.parse(res.text) as { watching?: unknown; sessions?: unknown; auto_merge?: unknown }
      listing = {
        watching: body.watching === true,
        sessions: Array.isArray(body.sessions) ? (body.sessions as TicketSession[]) : [],
        autoMerge: autoMergeOf(body.auto_merge),
      }
      failure = undefined
    }
  } catch (err) {
    failure = `the notes daemon did not answer at ${wall}`
  } finally {
    isLoading = false
  }
  $.ui.invalidate('ui.render')
}

function countsOf(sessions: readonly TicketSession[]): string {
  const running = sessions.filter(s => s.state === 'running').length
  return `${running} running, ${sessions.length - running} closed`
}

/** Switches this tmux client to a pane. Null when it did; otherwise why not, in a few words. */
async function switchTo($: EngineInterface, pane: string): Promise<string | null> {
  try {
    const ran = await $.process.run(['tmux', 'switch-client', '-t', pane], { timeoutMs: 5000 })
    return ran.exitCode === 0 ? null : (ran.stderr || 'tmux failed').trim().split('\n')[0] || 'tmux failed'
  } catch (err) {
    return 'tmux did not run'
  }
}

/** The go button: a running session's pane is switched to here; anything else is the daemon's to find or resume. */
async function go($: EngineInterface, wall: string, s: TicketSession): Promise<string> {
  // The pane the list named may have closed since the last refresh: then the daemon resumes the session.
  if (s.state === 'running' && isPaneId(s.pane) && (await switchTo($, s.pane)) === null) return `Switched to ${s.key}`
  let res: { ok: boolean; status: number; text: string }
  try {
    res = await $.http.fetch(`${wall}/api/jira/sessions/${encodeURIComponent(s.key)}/go`, { method: 'POST' })
  } catch (err) {
    return `Could not go to ${s.key}: the notes daemon did not answer at ${wall}`
  }
  let answer: GoAnswer = {}
  try {
    answer = JSON.parse(res.text) as GoAnswer
  } catch (err) {
    // Not JSON: goText falls back to the HTTP status.
  }
  void refresh($, wall)
  return goText(s.key, res.status, answer)
}

/**
 * Puts the daemon's answer to an auto-merge press into the listing and redraws. Anything but a 200
 * carrying a valid `auto_merge` changes nothing, so the pane keeps showing what it showed. The list
 * is not read again here: the header is drawn from this answer, and the next poll brings the rows.
 */
function adopt($: EngineInterface, httpStatus: number, answer: AutoMergeAnswer): void {
  const next = httpStatus === 200 ? autoMergeOf(answer.auto_merge) : null
  if (next === null || listing === undefined) return
  listing = { ...listing, autoMerge: next }
  $.ui.invalidate('ui.render')
}

/** The switch: posts the opposite of what it shows. Null when it switched; otherwise the toast. */
async function switchAutoMerge($: EngineInterface, wall: string, shown: boolean): Promise<string | null> {
  const wanted = !shown
  let res: { ok: boolean; status: number; text: string }
  try {
    res = await $.http.fetch(`${wall}/api/jira/auto-merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: wanted }),
    })
  } catch (err) {
    return `Auto-merge was not switched ${wanted ? 'on' : 'off'}: the notes daemon did not answer at ${wall}`
  }
  const answer = answerOf(res.text)
  adopt($, res.status, answer)
  return toggleText(wanted, res.status, answer)
}

/** `resume queue`: clears the halt. The failed ticket stays failed. Null when it cleared; otherwise the toast. */
async function resumeQueue($: EngineInterface, wall: string): Promise<string | null> {
  let res: { ok: boolean; status: number; text: string }
  try {
    res = await $.http.fetch(`${wall}/api/jira/auto-merge/resume`, { method: 'POST' })
  } catch (err) {
    return `The queue was not resumed: the notes daemon did not answer at ${wall}`
  }
  const answer = answerOf(res.text)
  adopt($, res.status, answer)
  return resumeText(res.status, answer)
}

export const register: Register = (on, options) => {
  const wall = wallOf(options)

  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: 'jira-sessions',
        description: 'Show the Claude Code sessions opened for Jira tickets, newest first',
        // Opens while a turn is running too.
        immediate: true,
      })
    } catch (err) {
      // Another plugin owns /jira-sessions in this session.
    }
    try {
      await $.command.register({
        name: 'fix-jira-ticket',
        description: 'Start the bug-fix session for a Jira ticket by hand, unless one was already opened for it',
        argumentHint: '<KEY or the ticket address>',
        // The daemon does the work; no model turn is needed, and it answers while a turn is running too.
        immediate: true,
      })
    } catch (err) {
      // Another plugin owns /fix-jira-ticket in this session.
    }
    return next(e)
  })

  on('command.run', { command: 'fix-jira-ticket' }, async ($, e) => {
    const ticket = e.args.trim()
    if (ticket === '') return { text: 'Usage: /fix-jira-ticket <KEY or the ticket address>, for example /fix-jira-ticket ABC-123. Nothing was started.' }
    let res: { ok: boolean; status: number; text: string }
    try {
      res = await $.http.fetch(`${wall}/api/jira/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket }),
      })
    } catch (err) {
      return { text: `Nothing was started for ${ticket}: the notes daemon did not answer at ${wall}.` }
    }
    let answer: StartAnswer = {}
    try {
      answer = JSON.parse(res.text) as StartAnswer
    } catch (err) {
      // Not JSON: startText falls back to the HTTP status.
    }
    // The pane, when it is open, shows the new session (or the one already there) without waiting for its timer.
    if (isPolling) void refresh($, wall)
    return { text: startText(ticket, res.status, answer, Date.now()) }
  })

  on('command.run', { command: 'jira-sessions' }, async $ => {
    await refresh($, wall)
    // Poll only once the pane has been asked for, so idle sessions ask nothing.
    if (!isPolling) {
      try {
        $.clock.every(REFRESH_MS, () => void refresh($, wall))
        isPolling = true
      } catch (err) {
        // No timer: the turn.complete refresh below still keeps it current.
      }
    }
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    if (failure) return { text: `Jira sessions: ${failure}` }
    const where = opened.isPlaced ? 'Pane opened' : 'Pane is waiting for a wider terminal'
    return { text: `${where}: ${countsOf(listing?.sessions ?? [])}.` }
  })

  on('turn.complete', async ($, e, next) => {
    if (isPolling) void refresh($, wall)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Link } = $.ui.resolve(e)
    if (listing === undefined && !failure) void refresh($, wall)

    if (failure) {
      return (
        <Box flexDirection="column">
          <Text color="red">Could not read the Jira sessions</Text>
          <Text dimColor>{failure}</Text>
        </Box>
      )
    }
    if (listing === undefined) return <Text dimColor>Loading...</Text>

    const { sessions, watching, autoMerge } = listing
    const queue = autoMerge === null ? '' : queueText(autoMerge)
    // A daemon older than the auto-merge queue sends no `auto_merge`: no switch, no halt line, no glyph.
    const switchLines =
      autoMerge === null ? null : (
        <Box flexDirection="column">
          <Box flexDirection="row">
            <Button
              key="auto-merge"
              plain
              onPress={async () => {
                const said = await switchAutoMerge($, wall, autoMerge.enabled)
                if (said !== null) $.ui.toast(said)
              }}
            >
              {autoMergeLabel(autoMerge.enabled)}
            </Button>
            {queue === '' ? null : <Text dimColor>{queue}</Text>}
          </Box>
          {autoMerge.halted === null ? null : (
            <Box flexDirection="row" gap={1}>
              <Box flexShrink={1}>
                <Text color="red" wrap="truncate-end">
                  {haltText(autoMerge.halted)}
                </Text>
              </Box>
              <Button
                key="auto-merge-resume"
                plain
                onPress={async () => {
                  const said = await resumeQueue($, wall)
                  if (said !== null) $.ui.toast(said)
                }}
              >
                resume queue
              </Button>
            </Box>
          )}
        </Box>
      )

    if (sessions.length === 0) {
      return (
        <Box flexDirection="column">
          {switchLines}
          <Text dimColor>No session has been opened for a ticket yet.</Text>
          <Text dimColor>{watching ? 'The watch is on: the next new ticket opens one.' : 'The Jira watch is off (NOTESD_JIRA_WATCH).'}</Text>
        </Box>
      )
    }

    const now = Date.now()
    return (
      <Box flexDirection="column">
        <Text bold>
          {countsOf(sessions)}
          {watching ? '' : <Text color="yellow"> (watch off)</Text>}
        </Text>
        {switchLines}
        {sessions.map(s => {
          const running = s.state === 'running'
          // On the first line only: a row stays three lines whatever the queue did with it.
          const glyph = autoMerge === null ? null : glyphOf(s.merge)
          return (
            <Box key={`row:${s.key}`} flexDirection="column" marginTop={1}>
              <Text dimColor={!running}>
                <Text color={running ? (s.status === 'busy' ? 'yellow' : 'green') : undefined}>{running ? '●' : '○'}</Text>
                {glyph === null ? null : <Text color={glyph.color}>{` ${glyph.text}`}</Text>}{' '}
                {isWebUrl(s.url) ? <Link href={s.url} label={s.key} /> : <Text bold>{s.key}</Text>}{' '}
                {s.node_id === null ? <Text dimColor>no node yet</Text> : <Link href={`${wall}/projects?node=${s.node_id}`} label={s.node_id} />}{' '}
                <Text dimColor>
                  {running ? (s.status ?? 'running') : 'closed'} · {typedBy(s)} {ago(s.sort_at, now)}
                  {s.source === 'manual' ? ' · by hand' : ''}
                </Text>
              </Text>
              <Text dimColor={!running} wrap="truncate-end">
                {shorten(s.summary)}
              </Text>
              <Box flexDirection="row" gap={2}>
                {isWebUrl(s.url) ? <Link href={s.url} label="Jira" /> : null}
                {canGo(s) ? (
                  <Button key={`go:${s.key}`} plain onPress={async () => $.ui.toast(await go($, wall, s))}>
                    go
                  </Button>
                ) : null}
              </Box>
            </Box>
          )
        })}
      </Box>
    )
  })
}
```
**Impact:** The list's existing behaviour is unchanged for a daemon without `auto_merge` (the
existing 11 pane tests keep passing unmodified). `typedBy` replaces the inline `typed ? 'you' : 'opened'`
at old `:295,303` with the same result whenever `last_prompt_by` is not `auto`. `report` is typed but
not drawn (the contract's Pane subsection draws nothing for it).

### Step 2: The test world answers each POST by URL and body
**File:** `claude/mods/jira-sessions/tests/register.test.tsx:24-50`
**Change:** `worldOf`'s `start` (what every POST gets) may also be a function of the URL and the
body, so one test can fake both auto-merge routes and echo the switch. Existing callers pass an
`Answer` and are unaffected.
**Code (replaces lines 24-50):**
```tsx
type World = { fetched: string[]; posted: { url: string; body: string }[]; runs: (readonly string[])[]; toasts: string[] }
type Answer = { ok: boolean; status: number; text: string }
/** What a POST gets: one answer for every POST, or one chosen from the address and the body. */
type PostReply = Answer | 'down' | ((url: string, body: string) => Answer | 'down')

/** `answer` is what a GET of the list gets; `start` what a POST (a /fix-jira-ticket, go, or an auto-merge press) gets. */
function worldOf(on: On, answer: Answer | 'down', start: PostReply = 'down', tmux = { exitCode: 0, stderr: '' }): World {
  const world: World = { fetched: [], posted: [], runs: [], toasts: [] }
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', (_, e) => {
    world.toasts.push(e.text)
    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    const isPost = (e.init?.method ?? 'GET').toUpperCase() === 'POST'
    const body = String(e.init?.body ?? '')
    if (isPost) world.posted.push({ url: e.url, body })
    else world.fetched.push(e.url)
    const chosen = isPost ? start : answer
    const reply = typeof chosen === 'function' ? chosen(e.url, body) : chosen
    if (reply === 'down') return { deny: 'connect ECONNREFUSED' }
    return { value: { ...reply, headers: {} } }
  })
  on('process.run', (_, e) => {
    world.runs.push(e.argv)
    return { value: { ...tmux, stdout: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return world
}
```
**Impact:** none on existing tests (same behaviour for an `Answer` or `'down'`).

### Step 3: Import the new helpers
**File:** `claude/mods/jira-sessions/tests/register.test.tsx:4`
**Code (replaces line 4):**
```tsx
import {
  ago,
  autoMergeLabel,
  autoMergeOf,
  canGo,
  glyphOf,
  goText,
  haltText,
  isPaneId,
  isWebUrl,
  queueText,
  resumeText,
  shorten,
  startText,
  toggleText,
  typedBy,
  wallOf,
  whereOf,
} from '../hooks/register'
```

### Step 4: Tests for the switch, the glyphs, the halt line and an old daemon
**File:** `claude/mods/jira-sessions/tests/register.test.tsx` (append after the last test, old `:227`)
**Change:** One helper test and five pane tests, each driving the mod through the fake engine with
the daemon faked by `worldOf` (no network). Test names are what the Proof journeys grep for; keep them
verbatim.
**Code:**
```tsx
// ---- auto-merge (the daemon's queue; the JSON is the plan set's shared contract) ----

const AM_OFF = { enabled: false, halted: null, current: null, queued: [] as string[] }
const AUTO_MERGE_URL = 'http://localhost:7317/api/jira/auto-merge'
const RESUME_URL = 'http://localhost:7317/api/jira/auto-merge/resume'
const ok = (body: unknown): Answer => ({ ok: true, status: 200, text: JSON.stringify(body) })
const listOf = (body: unknown): Answer => ok(body)

/** The daemon's switch: answers with what was asked, as `POST /api/jira/auto-merge` does. */
const echoSwitch = (url: string, body: string): Answer => {
  if (url !== AUTO_MERGE_URL) return { ok: false, status: 404, text: '{}' }
  const asked = (JSON.parse(body) as { enabled: boolean }).enabled
  return ok({ auto_merge: { ...AM_OFF, enabled: asked } })
}

/** The element children of a found element: the lines of a row Box. */
const linesOf = (found: { children: unknown[] } | undefined): unknown[] =>
  (found?.children ?? []).filter(c => typeof c === 'object' && c !== null)

test('the auto-merge helpers', () => {
  expect(autoMergeOf(undefined)).toBeNull()
  expect(autoMergeOf({ enabled: 'yes' })).toBeNull()
  expect(autoMergeOf({ enabled: true })).toEqual({ enabled: true, halted: null, current: null, queued: [] })
  expect(
    autoMergeOf({ enabled: true, halted: { key: 'BUG-3', reason: 'deploy failed', at: iso(1) }, current: 'BUG-4', queued: ['BUG-5', 7] }),
  ).toEqual({ enabled: true, halted: { key: 'BUG-3', reason: 'deploy failed', at: iso(1) }, current: 'BUG-4', queued: ['BUG-5'] })
  expect(autoMergeLabel(true)).toBe('auto-merge: ON')
  expect(autoMergeLabel(false)).toBe('auto-merge: OFF')
  expect(queueText(AM_OFF)).toBe('')
  expect(queueText({ ...AM_OFF, enabled: true, current: 'BUG-3', queued: ['BUG-4', 'BUG-5'] })).toBe(' · merging BUG-3 · 2 waiting')
  expect(queueText({ ...AM_OFF, enabled: true, queued: ['BUG-4'] })).toBe(' · 1 waiting')
  expect(haltText({ key: 'BUG-3', reason: '\n  deploy_staging   failed\nsecond line', at: '' })).toBe('queue halted at BUG-3: deploy_staging failed')
  expect(haltText({ key: 'BUG-3', reason: '  ', at: '' })).toBe('queue halted at BUG-3')
  expect(glyphOf({ state: 'merged', sent_at: iso(9), done_at: iso(1), detail: null })).toEqual({ text: '⇡', color: 'green' })
  expect(glyphOf({ state: 'comment-only', sent_at: iso(9), done_at: iso(1), detail: null })).toEqual({ text: '✎', color: undefined })
  expect(glyphOf({ state: 'failed', sent_at: iso(9), done_at: iso(1), detail: 'x' })).toEqual({ text: '✗', color: 'red' })
  expect(glyphOf({ state: 'sent', sent_at: iso(9), done_at: null, detail: null })).toEqual({ text: '…', color: 'yellow' })
  expect(glyphOf(null)).toBeNull()
  expect(glyphOf(undefined)).toBeNull()
  expect(typedBy(SESSIONS[0] as never)).toBe('you')
  expect(typedBy({ ...SESSIONS[0], last_prompt_by: 'auto' } as never)).toBe('auto')
  expect(typedBy({ ...SESSIONS[0], last_prompt_by: 'owner' } as never)).toBe('you')
  expect(typedBy({ ...SESSIONS[1], last_prompt_by: 'auto' } as never)).toBe('opened')
  expect(toggleText(true, 200, { auto_merge: { ...AM_OFF, enabled: true } })).toBeNull()
  expect(toggleText(true, 200, { auto_merge: AM_OFF })).toBe('Auto-merge is still off: the notes daemon did not switch it')
  expect(toggleText(true, 403, { error: 'forbidden', message: 'Only this machine may switch auto-merge.' })).toBe(
    'Auto-merge was not switched on: Only this machine may switch auto-merge.',
  )
  expect(toggleText(false, 404, {})).toBe('Auto-merge was not switched off: the notes daemon answered HTTP 404')
  expect(resumeText(200, { auto_merge: { ...AM_OFF, enabled: true } })).toBeNull()
  expect(resumeText(200, { auto_merge: { ...AM_OFF, halted: { key: 'BUG-3', reason: 'x', at: '' } } })).toBe('The queue is still halted at BUG-3')
  expect(resumeText(500, {})).toBe('The queue was not resumed: the notes daemon answered HTTP 500')
})

test('the auto-merge button posts the opposite of what it shows and redraws from the answer', async ($, on) => {
  const world = worldOf(on, listOf({ watching: true, sessions: SESSIONS, auto_merge: AM_OFF }), echoSwitch)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: OFF')

  await ui.press({ key: 'auto-merge' })
  expect(world.posted).toEqual([{ url: AUTO_MERGE_URL, body: JSON.stringify({ enabled: true }) }])
  // The list fake still says off: ON can only have come from the daemon's answer to the press.
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: ON')

  await ui.press({ key: 'auto-merge' })
  expect(world.posted[1]).toEqual({ url: AUTO_MERGE_URL, body: JSON.stringify({ enabled: false }) })
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: OFF')
  await ui.unmount()

  // The press ran in the mod: one read of the list (the command's), no tmux, nothing to say.
  expect(world.fetched).toEqual(['http://localhost:7317/api/jira/sessions'])
  expect(world.runs).toEqual([])
  expect(world.toasts).toEqual([])
})

test('a refused or unreachable switch keeps what it showed and says why', async ($, on) => {
  let presses = 0
  const refuseThenDown = (): Answer | 'down' =>
    presses++ === 0
      ? { ok: false, status: 403, text: JSON.stringify({ error: 'forbidden', message: 'Only this machine may switch auto-merge.' }) }
      : 'down'
  const world = worldOf(on, listOf({ watching: true, sessions: SESSIONS, auto_merge: AM_OFF }), refuseThenDown)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'auto-merge' })
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: OFF')
  await ui.press({ key: 'auto-merge' })
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: OFF')
  await ui.unmount()
  expect(world.posted.map(p => p.body)).toEqual([JSON.stringify({ enabled: true }), JSON.stringify({ enabled: true })])
  expect(world.toasts).toEqual([
    'Auto-merge was not switched on: Only this machine may switch auto-merge.',
    'Auto-merge was not switched on: the notes daemon did not answer at http://localhost:7317',
  ])
})

test('a ticket the queue handled gets a glyph on its first line and its row keeps three lines', async ($, on) => {
  const merged = { ...SESSIONS[0], merge: { state: 'merged', sent_at: iso(30), done_at: iso(6), detail: null }, last_prompt_by: 'auto' }
  const commented = { ...SESSIONS[1], node_id: 'B1-2C', merge: { state: 'comment-only', sent_at: iso(90), done_at: iso(60), detail: null }, last_prompt_by: null }
  const failed = { ...SESSIONS[0], key: 'BUG-3', url: 'https://jira.test/browse/BUG-3', pane: '%43', merge: { state: 'failed', sent_at: iso(20), done_at: iso(10), detail: 'deploy_staging failed' }, last_prompt_by: 'auto' }
  const inFlight = { ...SESSIONS[0], key: 'BUG-4', url: 'https://jira.test/browse/BUG-4', pane: '%44', status: 'busy', merge: { state: 'sent', sent_at: iso(2), done_at: null, detail: null }, last_prompt_by: 'auto' }
  const untouched = { ...SESSIONS[0], key: 'BUG-5', url: 'https://jira.test/browse/BUG-5', pane: '%45', merge: null, last_prompt_by: 'owner' }
  worldOf(
    on,
    listOf({
      watching: true,
      sessions: [merged, failed, inFlight, untouched, commented],
      auto_merge: { enabled: true, halted: null, current: 'BUG-4', queued: [] },
    }),
  )
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  const GLYPHS = ['⇡', '✎', '✗', '…']
  const expected: [string, string | null][] = [['BUG-2', '⇡'], ['BUG-1', '✎'], ['BUG-3', '✗'], ['BUG-4', '…'], ['BUG-5', null]]
  for (const [key, glyph] of expected) {
    const lines = linesOf(await ui.find({ key: `row:${key}` }))
    // Same three lines as a row the queue never touched: where it is, the summary, Jira and go.
    expect(lines).toHaveLength(3)
    const [first, second, third] = lines.map(l => JSON.stringify(l))
    for (const g of GLYPHS) {
      expect(first?.includes(g)).toBe(g === glyph)
      expect(second?.includes(g)).toBe(false)
      expect(third?.includes(g)).toBe(false)
    }
  }
  const colorOf = async (g: string) => (await ui.findAll({ type: 'Text', text: new RegExp(g) })).find(t => t.text.trim() === g)?.props.color
  expect(await colorOf('⇡')).toBe('green')
  expect(await colorOf('✗')).toBe('red')
  expect(await colorOf('…')).toBe('yellow')

  // Who typed last: the queue's prompt says auto, the owner's says you.
  expect(JSON.stringify(linesOf(await ui.find({ key: 'row:BUG-2' }))[0])).toMatch(/\bauto\b/)
  expect(JSON.stringify(linesOf(await ui.find({ key: 'row:BUG-2' }))[0])).not.toMatch(/\byou\b/)
  expect(JSON.stringify(linesOf(await ui.find({ key: 'row:BUG-5' }))[0])).toMatch(/\byou\b/)
  expect(await ui.find({ type: 'Text', text: / · merging BUG-4/ })).toBeDefined()
  await ui.unmount()
})

test('a halted queue says where it stopped and resume queue clears it', async ($, on) => {
  const halted = { key: 'BUG-3', reason: 'deploy_staging failed\nthe job log says: timeout', at: iso(1) }
  let presses = 0
  const resume = (url: string): Answer =>
    url !== RESUME_URL
      ? { ok: false, status: 404, text: '{}' }
      : presses++ === 0
        ? { ok: false, status: 403, text: JSON.stringify({ error: 'forbidden', message: 'Only this machine may resume the queue.' }) }
        : ok({ auto_merge: { enabled: true, halted: null, current: null, queued: ['BUG-4'] } })
  const world = worldOf(on, listOf({ watching: true, sessions: SESSIONS, auto_merge: { enabled: true, halted, current: null, queued: ['BUG-4'] } }), resume)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  const line = await ui.find({ type: 'Text', text: /queue halted at BUG-3/ })
  expect(line?.text).toBe('queue halted at BUG-3: deploy_staging failed')
  expect(line?.props.color).toBe('red')
  expect(line?.props.wrap).toBe('truncate-end')
  expect((await ui.find({ type: 'Button', key: 'auto-merge-resume' }))?.text).toBe('resume queue')
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: ON')
  expect(await ui.find({ type: 'Text', text: / · 1 waiting/ })).toBeDefined()

  // Refused: the halt stays and the toast says why.
  await ui.press({ key: 'auto-merge-resume' })
  expect(await ui.find({ type: 'Text', text: /queue halted at BUG-3/ })).toBeDefined()
  // Accepted: the daemon's answer has no halt, so neither has the header.
  await ui.press({ key: 'auto-merge-resume' })
  expect(await ui.find({ type: 'Text', text: /queue halted at/ })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'auto-merge-resume' })).toBeUndefined()
  await ui.unmount()

  expect(world.posted).toEqual([
    { url: RESUME_URL, body: '' },
    { url: RESUME_URL, body: '' },
  ])
  expect(world.toasts).toEqual(['The queue was not resumed: Only this machine may resume the queue.'])
})

test('a daemon that sends no auto_merge draws no switch and no glyph', async ($, on) => {
  // Even a merge on a row is not drawn: without `auto_merge` the daemon predates the queue.
  const sessions = [{ ...SESSIONS[0], merge: { state: 'merged', sent_at: iso(30), done_at: iso(6), detail: null } }, SESSIONS[1]]
  worldOf(on, listOf({ watching: true, sessions }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'auto-merge' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'auto-merge-resume' })).toBeUndefined()
  const drawn = JSON.stringify(await ui.drawn())
  for (const g of ['⇡', '✎', '✗', 'auto-merge', 'queue halted']) expect(drawn.includes(g)).toBe(false)
  // The rest of the pane is as before.
  expect((await ui.find({ type: 'Link', text: 'BUG-2' }))?.props.href).toBe('https://jira.test/browse/BUG-2')
  await ui.unmount()
})

test('an empty list still shows the auto-merge switch', async ($, on) => {
  const world = worldOf(on, listOf({ watching: false, sessions: [], auto_merge: AM_OFF }), echoSwitch)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /The Jira watch is off/ })).toBeDefined()
  await ui.press({ key: 'auto-merge' })
  expect((await ui.find({ type: 'Button', key: 'auto-merge' }))?.text).toBe('auto-merge: ON')
  await ui.unmount()
  expect(world.posted).toEqual([{ url: AUTO_MERGE_URL, body: JSON.stringify({ enabled: true }) }])
})
```
**Impact:** 6 new tests. The only `…` a row can draw outside the glyph is `shorten`'s, on line 2; none
of these summaries (`Totals are rounded`, `Old one`) is long enough to be cut, so the "second line has
no glyph" assertions stay meaningful. If the kit's `FoundElement` for a keyed Box did not carry the
key (it does for Buttons; `BoxProps.key` is documented), the implementer reports it rather than
dropping the row-shape assertions.

### Step 5: README
**File:** `claude/mods/jira-sessions/README.md:9` (insert after line 9) and `:11-13` (the link list)
**Change:** One paragraph on the switch, the halt line and the glyphs; one more guide link.
**Code (the whole file after the change):**
```markdown
# jira-sessions

`/jira-sessions` opens a side pane listing the Claude Code sessions opened for Jira tickets, by the
mcp-notes Jira watch or by hand: running or closed, newest first, each with a link to the ticket and
to the session's node on the wall, and a `go` button that switches tmux to a running session or
resumes a closed one in a new tmux window.

`/fix-jira-ticket <KEY or the ticket address>` starts a ticket's session by hand, the same one the
watch opens. If the ticket already has a session, nothing is started and the answer says which.

When the notes daemon has the auto-merge queue, the pane's header has a second line: an
`auto-merge: ON` / `auto-merge: OFF` button that switches it (the daemon stores it; no model turn),
then ` · merging <KEY>` and ` · N waiting` while the queue works. After a failed merge a red
`queue halted at <KEY>: <reason>` line follows with a `resume queue` button; the failed ticket stays
failed and is never typed into again. A ticket the queue handled has a mark on its first line, right
after the dot: `⇡` merged, `✎` commented only, `✗` failed, `…` in flight; a row the queue typed into
last says `auto` where it would say `you`. A daemon without the queue draws none of this.

How they behave is in the sessions guide:
[the pane](../../../docs/guide/sessions.md#the-jira-sessions-pane),
[starting by hand](../../../docs/guide/sessions.md#start-a-ticket-by-hand),
[auto-merge](../../../docs/guide/sessions.md#auto-merge).

```sh
claude plugin validate claude/mods/jira-sessions
claude plugin test claude/mods/jira-sessions
```

Option `wallUrl` (default `http://localhost:7317`) is the daemon's address.
```
**Impact:** the `#auto-merge` anchor exists only once phase 4 adds the guide's "Auto-merge" section
(see Handoffs). The mod README is not in the docs link check (`scripts/docs/reference.ts:276-278`
checks the root README, CLAUDE.md and `docs/guide/**`), so nothing fails before then.

### Step 6: Version and description
**File:** `claude/mods/jira-sessions/.claude-plugin/plugin.json:3-4`
**Code (the whole file after the change):**
```json
{
  "name": "jira-sessions",
  "version": "0.4.0",
  "description": "/jira-sessions opens a side pane listing the Claude Code sessions opened for Jira tickets: running or closed, newest first, with links to the ticket and the session's node, a header switch for the notes daemon's auto-merge queue, and a mark on each ticket the queue handled. /fix-jira-ticket starts a ticket's session by hand.",
  "author": {
    "name": "miftahulmahfuzh"
  },
  "userConfig": {
    "wallUrl": {
      "type": "string",
      "title": "Wall URL",
      "description": "Base URL of the mcp-notes daemon, without a trailing slash.",
      "default": "http://localhost:7317"
    }
  }
}
```
**Impact:** none beyond the manifest.

## Principles applied

Boundary discipline: `auto_merge` is validated once, in `autoMergeOf`, where the list and both POST answers enter the mod; the render, the label, the halt line and the toasts trust the typed `AutoMerge` and never re-check fields.
Make illegal states unrepresentable: "a daemon without the queue" is one value, `Listing.autoMerge === null`, which gates the switch, the halt line and every glyph together, instead of separate checks for a missing `enabled`, `halted` or `merge` that could disagree (an old daemon that somehow sends `merge` still draws no glyph, and a test pins that).
Laziness protocol: no optimistic local state and no second list read after a press; the header is redrawn from the daemon's answer alone (`adopt`), and the 15 s poll brings `current`/`queued`. No separate in-flight flag: a double press re-posts the same value, which the daemon's switch treats as idempotent.
Test behavior, not implementation: the pane tests assert what the person sees and what the daemon was sent (Button text, posted URL and body, toasts, a row's three lines), and the switch test keeps the list fake at OFF so ON can only come from the press's answer; no test inspects module state.

## Verification

**Build:** `cd /home/miftah/.worktrees/mcp-notes/jira-auto-merge && claude plugin validate claude/mods/jira-sessions` (prints `✔ Validation passed`; the marketplace-install warning it prints today is pre-existing and not a failure)
**Tests:** `cd /home/miftah/.worktrees/mcp-notes/jira-auto-merge && claude plugin test claude/mods/jira-sessions` → `18 pass`, `0 fail` (12 before this phase + 6 new)
**Proof:** The mod is the artifact; the engine's own test kit (`claude plugin test`) mounts the real `ui.render` on a terminal surface and presses its real Buttons, with the daemon faked by `worldOf` because phase 1's routes do not exist yet on this branch (they run in parallel). No network, no tmux, no real daemon.
- Harness: `.claude/skills/verify-notesd` exists but drives a throwaway daemon, which has no auto-merge routes until phase 1 lands; this phase's proof is `claude plugin test` (the mod's own runner) — the same proof the `jira-watch` feature entry already names for the pane. The live-daemon drive of the pane against phase 1's routes is phase 4's (`jira-watch` entry).
- Feature-map entries: `.claude/skills/verify-notesd/features/jira-watch.md` (pane bullet; edited by phase 4, see Handoffs)
- Journeys (all run from `/home/miftah/.worktrees/mcp-notes/jira-auto-merge`):
  - **J1** · traces R2.1 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) the auto-merge button posts the opposite of what it shows and redraws from the answer'` → passes when that line prints: the Button read `auto-merge: OFF`, the first press posted `{"enabled":true}` to `http://localhost:7317/api/jira/auto-merge` and the Button then read `auto-merge: ON` while the list fake still said off, the second press posted `{"enabled":false}` and it read `auto-merge: OFF`, with exactly one list read, no process run and no toast
  - **J2** · traces R2.1 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) a refused or unreachable switch keeps what it showed and says why'` → passes when that line prints: a 403 and an unreachable daemon each leave the Button at `auto-merge: OFF` and toast exactly one sentence each (`Auto-merge was not switched on: Only this machine may switch auto-merge.` / `Auto-merge was not switched on: the notes daemon did not answer at http://localhost:7317`)
  - **J3** · traces R2.1 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) an empty list still shows the auto-merge switch'` → passes when that line prints: with no sessions the switch is drawn and a press turns it `auto-merge: ON` from the daemon's answer
  - **J4** · traces R2.2 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) a ticket the queue handled gets a glyph on its first line and its row keeps three lines'` → passes when that line prints: rows `row:BUG-2` (merged) and `row:BUG-1` (comment-only) each have exactly 3 element children, `⇡` / `✎` appear only in the first, `✗` (red) and `…` (yellow) likewise for failed / sent, the untouched `row:BUG-5` has 3 lines and no glyph, BUG-2's first line says `auto` and not `you`, and the header shows ` · merging BUG-4`
  - **J5** · traces R2.2, R2.3 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) a daemon that sends no auto_merge draws no switch and no glyph'` → passes when that line prints: a list without `auto_merge` (even with a `merge` on a row) draws no `auto-merge` / `auto-merge-resume` Button and the drawn tree contains none of `⇡ ✎ ✗`, `auto-merge`, `queue halted`
  - **J6** · traces R2.3 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) a halted queue says where it stopped and resume queue clears it'` → passes when that line prints: the header shows the red, one-row `queue halted at BUG-3: deploy_staging failed` and a `resume queue` Button; a refused press posts to `http://localhost:7317/api/jira/auto-merge/resume` with an empty body, keeps the line and toasts `The queue was not resumed: Only this machine may resume the queue.`; an accepted press posts the same and the line and Button are gone
  - **J7** · traces R2.1, R2.2, R2.3 — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -F '(pass) the auto-merge helpers'` → passes when that line prints: label, queue text, halt text (first non-empty line only), each glyph and color, `typedBy`, and the toggle/resume toast sentences are exactly as the pane draws them
- Neighbor check: the existing pane and `/fix-jira-ticket` behaviour — `claude plugin test claude/mods/jira-sessions 2>&1 | grep -cE '^\(pass\) (/jira-sessions opens the pane|an empty list says whether|a daemon that does not answer|the start helpers|/fix-jira-ticket|a session started by hand|the go helpers|go on a closed session|go on a running session)'` → passes when it prints `11` (all eleven pre-existing tests still pass unmodified), and the full run ends `0 fail`
- Cost: none (no model turns; the kit runs locally)
**Exit criteria:** `claude plugin validate claude/mods/jira-sessions` passes and `claude plugin test claude/mods/jira-sessions` reports `18 pass` and `0 fail`, with J1 to J7 and the neighbor check printing as above; `git diff --stat` touches only the four files under `claude/mods/jira-sessions/`.

## Handoffs

- **Phase 1 (R1):** the pane reads exactly the Shared contract's `auto_merge` object on `GET /api/jira/sessions` and on both POST answers. Two things the mod relies on that the contract leaves implicit: (a) the POST answers carry the whole object including `current` and `queued` (if they omit them, the mod reads them as none until the next poll; nothing breaks); (b) the loopback guard must accept a request with no `Origin` header, since the mod's `$.http.fetch` sends none — the same as the existing `POST /api/jira/sessions/:key/go`. 403 bodies are read for a `message` string; without one the toast says `the notes daemon answered HTTP 403`.
- **Phase 1 (R1):** `last_prompt_by` is read as-is; the pane draws `auto` only when it is `auto` AND `last_prompt_at === sort_at` (the row moved because of that prompt), else `you` / `opened` as today.
- **Phase 4 (R5.2):** the mod README now links `docs/guide/sessions.md#auto-merge`; the new guide section must be headed exactly `Auto-merge` (so the anchor is `#auto-merge`). The pane section of the guide should describe: the `auto-merge: ON|OFF` button and the ` · merging <KEY>` / ` · N waiting` text; the red `queue halted at <KEY>: <reason>` line with `resume queue` (failed ticket stays failed); the glyphs `⇡` merged (green), `✎` comment only, `✗` failed (red), `…` in flight (yellow), on the first line after the dot; `auto` in place of `you`; an older daemon draws none of it.
- **Phase 4 (R5.2):** the feature map — `.claude/skills/verify-notesd/features/jira-watch.md`'s pane bullet gains the switch, the halt line and the glyphs, and its Proof line keeps `claude plugin test claude/mods/jira-sessions`. This phase makes a user-facing change but may not edit that file (outside `claude/mods/jira-sessions/`).
- Not done here, deliberately: `report` is typed but not drawn (the contract's Pane subsection draws nothing for it); the mod's `hooks/hooks.json` description is left as is.

## Rollback

Revert this phase's commit: the four files return to 0.3.0. The pane then ignores the new JSON fields (it never read them), so it keeps working against a daemon with or without phases 1 and 2. The owner can still flip the switch with `curl -X POST localhost:7317/api/jira/auto-merge -d '{"enabled":false}' -H 'content-type: application/json'` once phase 1 is in.
