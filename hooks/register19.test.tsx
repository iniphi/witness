import { test, expect, mock } from 'claude-code/testing'
import { SAFELIGHT } from './view'
import { LAMP_MS } from './blush'
import { REFUSAL_MS, REFUSAL_RED_MS } from './refusal'
import { asRedSlot } from './redlog'

// witness 1.13.0 through the hooks module: a failed confirm citation and a true collision, each the
// refusal's red-then-amber, once per burst, cleared by the next prompt. Plugin tests fake the
// engine, so the colours, the bubble and the 10 s / 90 s timing in the real engine are a live
// look owed after /reload-plugins.

const DAY = Date.UTC(2026, 9, 14, 12, 0)
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: true } as const
const PROPS = { plugin: 'witness', surface: 'terminal', component: 'AbovePrompt', props: { bodyColumns: 115, isWorking: false, hasSurvey: false, maxRows: 30 } } as any
const SONAR = 'c:/home/u/.claude/state/witness-sonar'
const TODAY = '2026-10-14'
const FILE = 'c:/work/proj/Notepad.ini'
const MIN = 60_000
const ASK = { id: 'a1', text: 'Run the witness suite', source: 'ask', state: 'open', claimId: null, at: 1 }
const OUT = ' 175 pass\n 0 fail\nRan 175 tests across 13 files.'

// Off Windows the engine reads C:/... as relative and hands the fs hooks <mod folder>/c:/...; the
// drive letter after a slash marks that, and dropping what stands before it changes nothing on Windows.
const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase().replace(/^.*?\/(?=[a-z]:\/)/, '')

function world(on: any, files: Map<string, string>, store: Map<string, unknown>): any {
  const clock = mock.clock(on, { now: DAY })
  on('store.get', (_$: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_$: any, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_$: any, e: any) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  mock.env(on, { USERPROFILE: 'C:\\Home\\u' })
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'me-111111' }))
  on('session.usage', () => ({ value: { startedAt: DAY } }))
  on('session.repo', () => ({ value: { root: 'C:/work/proj', remote: null, internal: false, name: null } }))
  on('command.register', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('settings.read', () => ({ value: { prefersReducedMotion: true } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text }))
  on('ui.render', { component: 'AbovePrompt' }, () => ({ type: 'engine', ref: 0 }))
  on('ui.toast', () => ({ value: undefined }))
  on('fs.exists', (_$: any, e: any) => ({ value: files.has(norm(e.path)) }))
  on('fs.read', (_$: any, e: any) => {
    const text = files.get(norm(e.path))
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  on('fs.write', (_$: any, e: any) => (files.set(norm(e.path), String(e.text)), { value: undefined }))
  on('fs.list', (_$: any, e: any) => {
    const dir = `${norm(e.path).replace(/\/+$/, '')}/`
    const names = [...files.keys()].filter(k => k.startsWith(dir)).map(k => k.slice(dir.length))
    return { value: [...new Set(names.map(n => n.split('/')[0]!))].map(name => ({ name, kind: names.includes(name) ? 'file' : 'dir', size: 1, mtimeMs: 0, isLink: false })) }
  })
  on('model.complete', () => ({ value: { isAnswered: true, text: '{"asks": [], "builds": []}' } }))
  on('tool.call', { tool: 'Bash' }, () => ({ result: { stdout: OUT }, text: OUT }))
  on('tool.call', { tool: 'Write' }, () => ({ result: { ok: true }, text: 'Write ok' }))
  return clock
}

function peer(files: Map<string, string>, writes: Array<{ path: string; at: number }>): void {
  const beat = {
    format: 'witness-sonar',
    version: 1,
    sessionId: 'peer-222222',
    repo: 'c:/work/proj',
    root: 'c:/work/proj',
    name: '504_homelab',
    startedAt: DAY - 60_000,
    beatAt: DAY,
    state: 'idle',
    goals: [],
    asks: '0/1',
    writes,
  }
  files.set(`${SONAR}/${TODAY}/peer-222222.json`, JSON.stringify(beat))
}

const inks = async (band: any, color: string): Promise<number> =>
  (await band.findAll({ type: 'Text' })).filter((t: any) => t.props.color === color).length
// The amber rim on the creature, leaving out the band's `!K` overlap count, which wears the same ink.
const rim = async (band: any): Promise<number> =>
  (await band.findAll({ type: 'Text' })).filter((t: any) => t.props.color === 'warning' && !/pods \d+ !\d+/.test(t.text)).length
const said = async (band: any, text: RegExp): Promise<number> => (await band.findAll({ type: 'Text', text })).length
const mounted = async ($: any): Promise<any> => $.ui.mount(PROPS)
const confirm = ($: any, excerpt: string): Promise<any> =>
  $.tool.call({
    tool: 'mcp__witness__confirm',
    items: [{ ask: 'Run the witness suite', evidence: [{ source: 'call', command: 'plugin test mods/witness', excerpt }] }],
  } as any)
const carried = (): Map<string, unknown> => new Map<string, unknown>([['carry:c:/work/proj', [ASK]]])

test('a failed citation is whole red for 10 s, then the rim stays amber with CITATION FAILED until the next prompt', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on, new Map(), carried())
  await $.session.start(START)
  await clock.advance(LAMP_MS)
  await $.tool.call({ tool: 'Bash', command: 'claude plugin test mods/witness' } as any)
  const r: any = await confirm($, 'ninety nine pass nothing failed here')
  expect(String(r.result)).toContain('NOT WITNESSED')
  let band = await mounted($)
  expect(await inks(band, SAFELIGHT)).toBeGreaterThan(0)
  expect(await said(band, /CITATION FAILED/)).toBeGreaterThan(0)
  await band.unmount()
  await clock.advance(REFUSAL_RED_MS)
  band = await mounted($)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  expect(await inks(band, 'warning')).toBeGreaterThan(0)
  expect(await said(band, /CITATION FAILED/)).toBeGreaterThan(0)
  await band.unmount()
  await $.prompt.submit({ text: 'carry on', origin: { kind: 'composer' } } as any)
  band = await mounted($)
  expect(await said(band, /CITATION FAILED/)).toEqual(0)
  expect(await inks(band, 'warning')).toEqual(0)
  await band.unmount()
})

test('a second failed citation in the burst does not flash again; the bubble counts it', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on, new Map(), carried())
  await $.session.start(START)
  await clock.advance(LAMP_MS)
  await $.tool.call({ tool: 'Bash', command: 'claude plugin test mods/witness' } as any)
  await confirm($, 'ninety nine pass nothing failed here')
  await clock.advance(REFUSAL_RED_MS + 1)
  await confirm($, 'still not in any output at all')
  const band = await mounted($)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  expect(await said(band, /CITATION FAILED x2/)).toBeGreaterThan(0)
  await band.unmount()
})

test('a citation that checks out lights nothing', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on, new Map(), carried())
  await $.session.start(START)
  await clock.advance(LAMP_MS)
  await $.tool.call({ tool: 'Bash', command: 'claude plugin test mods/witness' } as any)
  const r: any = await confirm($, '175 pass 0 fail')
  expect(String(r.result)).toContain('WITNESSED - Run the witness suite: witnessed')
  const band = await mounted($)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  expect(await said(band, /CITATION FAILED/)).toEqual(0)
  await band.unmount()
})

test('a true collision is whole red for 10 s, then amber with COLLISION until the next prompt, said once', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  peer(files, [{ path: FILE, at: DAY - 2 * MIN }])
  const clock = world(on, files, store)
  await $.session.start(START)
  await clock.advance(1)
  await $.tool.call({ tool: 'Write', file_path: 'C:\\work\\proj\\Notepad.ini', content: 'x' } as any)
  await clock.advance(30_000)
  let band = await mounted($)
  expect(await inks(band, SAFELIGHT)).toBeGreaterThan(0)
  expect(await said(band, /COLLISION/)).toBeGreaterThan(0)
  // The ledger keeps every file target as normPath has it, lower case, so the bubble does too.
  expect(await said(band, /proj\/notepad\.ini - 504_homelab 2 min ago/)).toBeGreaterThan(0)
  await band.unmount()
  await clock.advance(REFUSAL_RED_MS)
  band = await mounted($)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  expect(await rim(band)).toBeGreaterThan(0)
  expect(await said(band, /COLLISION/)).toBeGreaterThan(0)
  await band.unmount()
  // Announced once: more sweeps while it stays true add no second event.
  await clock.advance(60_000)
  const slots = [...store.entries()].filter(([k]) => k.startsWith('reds:')).map(([, v]) => asRedSlot(v))
  const events = slots.flatMap(s => s?.events ?? []).filter(e => e.channel === 'collision')
  expect(events).toHaveLength(1)
  expect(events[0]!.level).toEqual('red')
  await $.prompt.submit({ text: 'carry on', origin: { kind: 'composer' } } as any)
  band = await mounted($)
  expect(await said(band, /COLLISION/)).toEqual(0)
  expect(await rim(band)).toEqual(0)
  await band.unmount()
  expect(REFUSAL_MS).toEqual(90_000)
})

test('an older overlap (peer wrote it 10 min ago) stays the ordinary overlap: no red, no COLLISION', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  peer(files, [{ path: FILE, at: DAY - 10 * MIN }])
  const clock = world(on, files, new Map())
  await $.session.start(START)
  await clock.advance(1)
  await $.tool.call({ tool: 'Write', file_path: 'C:\\work\\proj\\Notepad.ini', content: 'x' } as any)
  await clock.advance(30_000)
  const band = await mounted($)
  expect(await said(band, /pods 1 !1/)).toBeGreaterThan(0)
  expect(await inks(band, SAFELIGHT)).toEqual(0)
  expect(await said(band, /COLLISION/)).toEqual(0)
  await band.unmount()
})
