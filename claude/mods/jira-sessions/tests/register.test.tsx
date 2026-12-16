import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { ago, canGo, goText, isPaneId, isWebUrl, shorten, startText, wallOf, whereOf } from '../hooks/register'

// Made-up tickets only.
const NOW = Date.now()
const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString()

const SESSIONS = [
  { key: 'BUG-2', url: 'https://jira.test/browse/BUG-2', summary: '[BE][acme] Totals are rounded', node_id: 'A0-3G', state: 'running', status: 'idle', pane: '%42', spawned_at: iso(200), last_prompt_at: iso(5), sort_at: iso(5) },
  { key: 'BUG-1', url: 'https://jira.test/browse/BUG-1', summary: 'Old one', node_id: null, state: 'closed', status: null, pane: null, spawned_at: iso(3000), last_prompt_at: null, sort_at: iso(3000) },
]

const PANE = {
  plugin: 'jira-sessions',
  component: 'Pane',
  requestId: 'jira-sessions',
  props: { title: 'Jira sessions', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const RUN = { command: 'jira-sessions', args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 160 } }

type World = { fetched: string[]; posted: { url: string; body: string }[]; runs: (readonly string[])[]; toasts: string[] }
type Answer = { ok: boolean; status: number; text: string }

/** `answer` is what a GET of the list gets; `start` what a POST (a /fix-jira-ticket) gets. */
function worldOf(on: On, answer: Answer | 'down', start: Answer | 'down' = 'down', tmux = { exitCode: 0, stderr: '' }): World {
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
    if (isPost) world.posted.push({ url: e.url, body: String(e.init?.body ?? '') })
    else world.fetched.push(e.url)
    const reply = isPost ? start : answer
    if (reply === 'down') return { deny: 'connect ECONNREFUSED' }
    return { value: { ...reply, headers: {} } }
  })
  on('process.run', (_, e) => {
    world.runs.push(e.argv)
    return { value: { ...tmux, stdout: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return world
}

test('the helpers', () => {
  expect(ago(iso(0), NOW)).toBe('now')
  expect(ago(iso(5), NOW)).toBe('5m')
  expect(ago(iso(180), NOW)).toBe('3h')
  expect(ago(iso(3000), NOW)).toBe('2d')
  expect(shorten('[BE][acme]  Totals   are rounded')).toBe('Totals are rounded')
  expect(shorten('[only-tags]')).toBe('[only-tags]')
  expect(shorten('x'.repeat(200), 10)).toBe(`${'x'.repeat(9)}…`)
  expect(isPaneId('%42')).toBe(true)
  expect(isPaneId('%42; rm -rf /')).toBe(false)
  expect(isPaneId(null)).toBe(false)
  expect(wallOf({ wallUrl: 'http://localhost:9000/' })).toBe('http://localhost:9000')
  expect(wallOf({ wallUrl: 'not a url' })).toBe('http://localhost:7317')
})

test('/jira-sessions opens the pane and lists the sessions as the daemon sorted them', async ($, on) => {
  const world = worldOf(on, { ok: true, status: 200, text: JSON.stringify({ watching: true, sessions: SESSIONS }) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const said = await $.command.run(RUN)
  expect(said.text).toBe('Pane opened: 1 running, 1 closed.')
  expect(world.fetched).toEqual(['http://localhost:7317/api/jira/sessions'])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /1 running, 1 closed/ }))?.text).toContain('1 running, 1 closed')
    // The ticket and the node are links; a session with no node yet says so.
    expect((await ui.find({ type: 'Link', text: 'BUG-2' }))?.props.href).toBe('https://jira.test/browse/BUG-2')
    expect((await ui.find({ type: 'Link', text: 'A0-3G' }))?.props.href).toBe('http://localhost:7317/projects?node=A0-3G')
    // Every row also has a link that says "Jira", to the same page as its key.
    expect((await ui.find({ type: 'Link', text: 'Jira' }))?.props.href).toBe('https://jira.test/browse/BUG-2')
    expect(await ui.find({ type: 'Text', text: /no node yet/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Totals are rounded/ })).toBeDefined()
    // Only the running one can be switched to, and tmux is handed its pane id alone.
    await ui.press({ key: 'go:BUG-2' })
    expect(await ui.find({ type: 'Button', key: 'go:BUG-1' })).toBeUndefined()
    await ui.unmount()
  }
  expect(world.runs).toEqual([['tmux', 'switch-client', '-t', '%42'], ['tmux', 'switch-client', '-t', '%42']])
  expect(world.toasts).toEqual(['Switched to BUG-2', 'Switched to BUG-2'])
})

test('an empty list says whether the watch is on', async ($, on) => {
  worldOf(on, { ok: true, status: 200, text: JSON.stringify({ watching: false, sessions: [] }) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /The Jira watch is off/ })).toBeDefined()
  await ui.unmount()
})

test('a daemon that does not answer is said, not thrown', async ($, on) => {
  worldOf(on, 'down')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect((await $.command.run(RUN)).text).toBe('Jira sessions: the notes daemon did not answer at http://localhost:7317')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Could not read the Jira sessions/ })).toBeDefined()
  await ui.unmount()
})

const FIX = { command: 'fix-jira-ticket', origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 160 } }
const LIST = { ok: true, status: 200, text: JSON.stringify({ watching: true, sessions: SESSIONS }) }

test('the start helpers', () => {
  expect(isWebUrl('https://jira.test/browse/BUG-2')).toBe(true)
  expect(isWebUrl('/browse/BUG-2')).toBe(false)
  expect(isWebUrl('javascript:alert(1)')).toBe(false)
  expect(isWebUrl(undefined)).toBe(false)
  expect(whereOf({ ...SESSIONS[0], source: 'manual' } as never, NOW)).toBe('node A0-3G, running (idle), started by hand 3h ago')
  expect(whereOf(SESSIONS[1] as never, NOW)).toBe('no node yet, closed, opened by the watch 2d ago')
  expect(startText('bug-9', 201, { status: 'opened', key: 'BUG-9', window: 'work:4' }, NOW)).toBe(
    'Started a session for BUG-9 in tmux window work:4. It works alone and stops with a report; /jira-sessions lists it.',
  )
  expect(startText('BUG-9', 404, { error: 'unknown_ticket', message: 'Jira has no such ticket that these credentials can see.' }, NOW)).toBe(
    'Nothing was started for BUG-9: Jira has no such ticket that these credentials can see.',
  )
  expect(startText('BUG-9', 500, {}, NOW)).toBe('Nothing was started for BUG-9: the notes daemon answered HTTP 500')
})

test('/fix-jira-ticket asks the daemon to start the ticket and says where it opened', async ($, on) => {
  const world = worldOf(on, LIST, { ok: true, status: 201, text: JSON.stringify({ status: 'opened', key: 'BUG-9', window: 'work:4', session: null }) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const said = await $.command.run({ ...FIX, args: '  https://jira.test/browse/BUG-9 ' })
  expect(said.text).toBe('Started a session for BUG-9 in tmux window work:4. It works alone and stops with a report; /jira-sessions lists it.')
  // The address goes to the daemon as typed; the daemon, not the mod, decides what ticket it names.
  expect(world.posted).toEqual([{ url: 'http://localhost:7317/api/jira/sessions', body: JSON.stringify({ ticket: 'https://jira.test/browse/BUG-9' }) }])
})

test('/fix-jira-ticket on a ticket that already has a session stops and says which session', async ($, on) => {
  const existing = { ...SESSIONS[0], source: 'watch' }
  const world = worldOf(on, LIST, {
    ok: false,
    status: 409,
    text: JSON.stringify({ error: 'already_started', message: 'BUG-2 already has a session. Nothing was started.', key: 'BUG-2', session: existing }),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const said = await $.command.run({ ...FIX, args: 'bug-2' })
  expect(said.text).toBe('Nothing was started: BUG-2 already has a session (node A0-3G, running (idle), opened by the watch 3h ago). /jira-sessions takes you to it.')
  expect(world.posted).toHaveLength(1)
  // It ends there: no process is run and nothing else is asked of the daemon.
  expect(world.runs).toEqual([])
  expect(world.fetched).toEqual([])
})

test('/fix-jira-ticket without a ticket, or without a daemon, starts nothing and says so', async ($, on) => {
  const world = worldOf(on, LIST, 'down')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect((await $.command.run({ ...FIX, args: '   ' })).text).toContain('Nothing was started.')
  expect(world.posted).toEqual([])
  expect((await $.command.run({ ...FIX, args: 'BUG-9' })).text).toBe('Nothing was started for BUG-9: the notes daemon did not answer at http://localhost:7317.')
})

test('a session started by hand is marked in the pane, and a list without a Jira address has no Jira link', async ($, on) => {
  const sessions = [{ ...SESSIONS[0], url: '/browse/BUG-2', source: 'manual' }]
  worldOf(on, { ok: true, status: 200, text: JSON.stringify({ watching: false, sessions }) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /by hand/ })).toBeDefined()
  expect(await ui.find({ type: 'Link', text: 'Jira' })).toBeUndefined()
  expect(await ui.find({ type: 'Link', text: 'BUG-2' })).toBeUndefined()
  await ui.unmount()
})

test('the go helpers', () => {
  expect(canGo(SESSIONS[0] as never)).toBe(true)
  // Closed and never reported itself: nothing to switch to and nothing to resume.
  expect(canGo(SESSIONS[1] as never)).toBe(false)
  expect(canGo({ ...SESSIONS[1], node_id: 'B1-2C' } as never)).toBe(true)
  expect(goText('BUG-1', 200, { action: 'resumed', window: 'work:4' })).toBe('Resumed BUG-1 in a new window (work:4)')
  expect(goText('BUG-1', 200, { action: 'focused', window: 'work:2' })).toBe('Switched to BUG-1 (work:2)')
  expect(goText('BUG-1', 409, { error: 'no_tmux', message: 'There is no tmux server to open the session in.' })).toBe(
    'Could not go to BUG-1: There is no tmux server to open the session in.',
  )
  expect(goText('BUG-1', 500, {})).toBe('Could not go to BUG-1: the notes daemon answered HTTP 500')
})

test('go on a closed session asks the daemon to resume it; the summary is cut to one line', async ($, on) => {
  const sessions = [{ ...SESSIONS[1], node_id: 'B1-2C', summary: `[BE] ${'A very long summary '.repeat(10)}` }]
  const world = worldOf(
    on,
    { ok: true, status: 200, text: JSON.stringify({ watching: true, sessions }) },
    { ok: true, status: 200, text: JSON.stringify({ key: 'BUG-1', action: 'resumed', window: 'work:4', cwd: '/repo' }) },
  )
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // The summary never takes a second line: it is cut at the pane's edge.
  expect((await ui.find({ type: 'Text', text: /A very long summary/ }))?.props.wrap).toBe('truncate-end')
  expect((await ui.find({ type: 'Button', key: 'go:BUG-1' }))?.text).toBe('go')
  await ui.press({ key: 'go:BUG-1' })
  await ui.unmount()
  expect(world.posted).toEqual([{ url: 'http://localhost:7317/api/jira/sessions/BUG-1/go', body: '' }])
  // A closed session has no pane: tmux is never run from here, the daemon opens the window.
  expect(world.runs).toEqual([])
  expect(world.toasts).toEqual(['Resumed BUG-1 in a new window (work:4)'])
})

test('go on a running session whose pane is gone falls back to the daemon', async ($, on) => {
  const world = worldOf(
    on,
    { ok: true, status: 200, text: JSON.stringify({ watching: true, sessions: [SESSIONS[0]] }) },
    { ok: false, status: 409, text: JSON.stringify({ error: 'no_tmux', key: 'BUG-2', message: 'There is no tmux server to open the session in. Start tmux and press go again.' }) },
    { exitCode: 1, stderr: "can't find pane: %42\n" },
  )
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run(RUN)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'go:BUG-2' })
  await ui.unmount()
  expect(world.posted.map(p => p.url)).toEqual(['http://localhost:7317/api/jira/sessions/BUG-2/go'])
  expect(world.toasts).toEqual(['Could not go to BUG-2: There is no tmux server to open the session in. Start tmux and press go again.'])
})
