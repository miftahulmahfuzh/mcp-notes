import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { ago, isPaneId, shorten, wallOf } from '../hooks/register'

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

type World = { fetched: string[]; runs: (readonly string[])[]; toasts: string[] }

function worldOf(on: On, answer: { ok: boolean; status: number; text: string } | 'down'): World {
  const world: World = { fetched: [], runs: [], toasts: [] }
  on('command.register', () => ({ value: { command: 'jira-sessions' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', (_, e) => {
    world.toasts.push(e.text)
    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    world.fetched.push(e.url)
    if (answer === 'down') return { deny: 'connect ECONNREFUSED' }
    return { value: { ...answer, headers: {} } }
  })
  on('process.run', (_, e) => {
    world.runs.push(e.argv)
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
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
