/**
 * jira-sessions: `/jira-sessions` opens a side pane listing every Claude Code session opened for a
 * Jira ticket (src/jira/*), running and closed alike, whether the mcp-notes Jira watch opened it or
 * you did. `/fix-jira-ticket <KEY or address>` is how you do: it asks the daemon to open the same
 * session the watch would, for a ticket the watch missed.
 *
 * The pane keeps nothing: the daemon's `GET /api/jira/sessions` is the list, already sorted (a
 * ticket goes to the top when its session opens, and again each time you type into that session),
 * so every session, in any project, shows the same thing. A row is three lines: where the session
 * is, the ticket's summary cut to one line, and its two actions side by side, `Jira` and `go`.
 * `go` switches tmux to a running session's pane; for a closed one it asks the daemon
 * (`POST /api/jira/sessions/<KEY>/go`) to resume the session in a new tmux window.
 */
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

export const PANE = 'jira-sessions'
export const TITLE = 'Jira sessions'
export const REFRESH_MS = 15_000
export const DEFAULT_WALL = 'http://localhost:7317'
export const SUMMARY_MAX = 90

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

type Listing = { watching: boolean; sessions: TicketSession[] }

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
      const body = JSON.parse(res.text) as Partial<Listing>
      listing = { watching: body.watching === true, sessions: Array.isArray(body.sessions) ? body.sessions : [] }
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

    const { sessions, watching } = listing
    if (sessions.length === 0) {
      return (
        <Box flexDirection="column">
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
        {sessions.map(s => {
          const running = s.state === 'running'
          const typed = s.last_prompt_at !== null && s.last_prompt_at === s.sort_at
          return (
            <Box flexDirection="column" marginTop={1}>
              <Text dimColor={!running}>
                <Text color={running ? (s.status === 'busy' ? 'yellow' : 'green') : undefined}>{running ? '●' : '○'}</Text>{' '}
                {isWebUrl(s.url) ? <Link href={s.url} label={s.key} /> : <Text bold>{s.key}</Text>}{' '}
                {s.node_id === null ? <Text dimColor>no node yet</Text> : <Link href={`${wall}/projects?node=${s.node_id}`} label={s.node_id} />}{' '}
                <Text dimColor>
                  {running ? (s.status ?? 'running') : 'closed'} · {typed ? 'you' : 'opened'} {ago(s.sort_at, now)}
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
