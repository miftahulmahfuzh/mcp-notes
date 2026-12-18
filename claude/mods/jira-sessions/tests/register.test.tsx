import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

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
