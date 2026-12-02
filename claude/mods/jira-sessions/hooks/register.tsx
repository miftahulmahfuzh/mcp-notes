/**
 * jira-sessions: `/jira-sessions` opens a side pane listing every Claude Code session the mcp-notes
 * Jira watch opened for a ticket (src/jira/*), running and closed alike.
 *
 * The pane keeps nothing: the daemon's `GET /api/jira/sessions` is the list, already sorted (a
 * ticket goes to the top when its session opens, and again each time you type into that session),
 * so every session, in any project, shows the same thing. Read-only towards the daemon. The one
 * thing the pane does on this machine is switch tmux to a running session's pane when asked.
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
    return next(e)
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
                <Link href={s.url} label={s.key} />{' '}
                {s.node_id === null ? <Text dimColor>no node yet</Text> : <Link href={`${wall}/projects?node=${s.node_id}`} label={s.node_id} />}{' '}
                <Text dimColor>
                  {running ? (s.status ?? 'running') : 'closed'} · {typed ? 'you' : 'opened'} {ago(s.sort_at, now)}
                </Text>
              </Text>
              <Text dimColor={!running}>{shorten(s.summary)}</Text>
              {running && isPaneId(s.pane) ? (
                <Button
                  key={`go:${s.key}`}
                  plain
                  onPress={async () => {
                    const pane = s.pane as string
                    try {
                      const ran = await $.process.run(['tmux', 'switch-client', '-t', pane], { timeoutMs: 5000 })
                      $.ui.toast(ran.exitCode === 0 ? `Switched to ${s.key}` : `Could not switch to ${s.key}: ${(ran.stderr || 'tmux failed').trim().split('\n')[0]}`)
                    } catch (err) {
                      $.ui.toast(`Could not switch to ${s.key}: tmux did not run`)
                    }
                  }}
                >
                  go to its window
                </Button>
              ) : null}
            </Box>
          )
        })}
      </Box>
    )
  })
}
