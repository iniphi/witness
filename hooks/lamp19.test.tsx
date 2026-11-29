import { test, expect, mock } from 'claude-code/testing'
import { SAFELIGHT } from './view'
import { LAMP_MS } from './blush'
import { asRedSlot } from './redlog'

// witness 1.19.0, acceptance lines 6 and 7 through the hooks module: no lamp test at session start
// (Bradley, 2026-11-01), the lampTest option kept to turn it on; no blush for a push to an unmetered repo.
// Plugin tests fake the engine, so the real colours are a live look owed after /reload-plugins.

const DAY = Date.UTC(2026, 10, 1, 9, 0)
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: true } as const
const PROPS = { plugin: 'witness', surface: 'terminal', component: 'AbovePrompt', props: { bodyColumns: 115, isWorking: false, hasSurvey: false, maxRows: 30 } } as any
const ESTATE = 'estate-status.py'

function world(on: any, store: Map<string, unknown>, metered: string | null = null): any {
  const clock = mock.clock(on, { now: DAY })
  on('store.get', (_$: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_$: any, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_$: any, e: any) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  mock.env(on, { USERPROFILE: 'C:\\Home\\u' })
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'me-111111' }))
  on('session.usage', () => ({ value: { startedAt: DAY } }))
  on('command.register', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('settings.read', () => ({ value: { prefersReducedMotion: true } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: [], text: 'ok' }))
  if (metered !== null) {
    on('fs.exists', () => ({ value: true }))
    on('process.run', (_$: any, e: any) => {
      const ok = (e.argv as string[]).some((a) => a.endsWith(ESTATE))
      const stdout = ok ? JSON.stringify({ board_id: 'overseer', inbox_open: 0, code_todos_open: 0, metered }) : ''
      return { value: { exitCode: ok ? 0 : 1, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
  }
  return clock
}

const inks = async (band: any, color: string): Promise<number> =>
  (await band.findAll({ type: 'Text' })).filter((t: any) => t.props.color === color).length
const said = async (band: any, text: RegExp): Promise<number> => (await band.findAll({ type: 'Text', text })).length
const lampEvents = (store: Map<string, unknown>): number => {
  const key = [...store.keys()].find((k) => k.startsWith('reds:'))
  if (key === undefined) return 0
  return (asRedSlot(store.get(key))?.events ?? []).filter((e) => e.channel === 'lamp').length
}

test('a session start with the default config shows no red creature and writes no lamp event', { timeoutMs: 30_000 }, async ($, on) => {
  const store = new Map<string, unknown>()
  world(on, store)
  await $.session.start(START)
  const band = await $.ui.mount(PROPS)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  expect(await said(band, /SAFELIGHT|HAEMORRHAGE|REFUSED/)).toEqual(0)
  await band.unmount()
  expect(lampEvents(store)).toEqual(0)
})

test('with lampTest true the lamp test still runs: red for LAMP_MS, a lamp event in the red log, then clear', { timeoutMs: 30_000, options: { lampTest: true } }, async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = world(on, store)
  await $.session.start(START)
  let band = await $.ui.mount(PROPS)
  expect(await inks(band, SAFELIGHT)).toBeGreaterThan(0)
  await band.unmount()
  await clock.advance(LAMP_MS)
  band = await $.ui.mount(PROPS)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  await band.unmount()
  expect(lampEvents(store)).toEqual(1)
})

test('a git push to an UNMETERED repo shows no blush cells and no SAFELIGHT bubble', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on, new Map(), 'UNMETERED')
  await $.session.start(START)
  await clock.advance(1)
  const pager = async (): Promise<string[]> => {
    const b = await $.ui.mount(PROPS)
    const t = (await b.findAll({ type: 'Text', text: /^\d+\/\d+$/ })).map((x: any) => x.text)
    await b.unmount()
    return t
  }
  const before = await pager()
  await $.tool.call({ tool: 'Bash', command: 'git push origin main' } as any)
  const band = await $.ui.mount(PROPS)
  expect(await inks(band, 'error')).toEqual(0)
  expect(await inks(band, 'warning')).toEqual(0)
  expect(await said(band, /SAFELIGHT/)).toEqual(0)
  await band.unmount()
  expect(await pager()).toEqual(before)
})

test('a git push to a METERED repo still blushes through the engine', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on, new Map(), null)
  await $.session.start(START)
  await clock.advance(1)
  await $.tool.call({ tool: 'Bash', command: 'git push origin main' } as any)
  const band = await $.ui.mount(PROPS)
  expect(await said(band, /SAFELIGHT/)).toBeGreaterThan(0)
  await band.unmount()
})

test('a force push with an UNMETERED ticket blushes the top (rung 3) through the engine', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on, new Map(), 'UNMETERED')
  await $.session.start(START)
  await clock.advance(1)
  await $.tool.call({ tool: 'Bash', command: 'git push --force origin main' } as any)
  const band = await $.ui.mount(PROPS)
  // The bubble pages (the blush queues behind the watch notice), so the creature's blush cells are the proof.
  expect(await inks(band, 'error')).toBeGreaterThan(0)
  await band.unmount()
})
