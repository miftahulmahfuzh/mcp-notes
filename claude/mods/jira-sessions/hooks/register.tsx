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
