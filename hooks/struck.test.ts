import { test, expect, mock } from 'claude-code/testing'

import type { Candidate } from '../types'
import { dismissedTitles } from './charter'
import { settledCounts } from './jewels'
import { appendCandidates, struckKeys } from './notes'

// witness 1.14.0: a struck line in the candidates file is a dismissal (a handoff from pm; ledger
// note 1 of reports/jewel-calibration-102_pm-2026-10-11.md: seven jewels struck at a close never
// reached the store and came back to be graded again).

const cand = (title: string, over: Partial<Candidate> = {}): Candidate => ({
  key: `hook:${title.toLowerCase()}`,
  kind: 'hook',
  title,
  why: 'it recurs',
  evidence: 'three holds',
  at: 10,
  filed: true,
  ...over,
})

const strike = (line: string, reason = 'Struck 2026-10-09 (S110): not worth a hook.'): string =>
  `- ~~${line.slice(2)}~~ ${reason}`

test('struckKeys reads a struck line as its jewel, by kind and exact title', () => {
  const a = cand('Guard bare UPDATE')
  const b = cand('Close routine', { key: 'skill:close routine', kind: 'skill', why: '', evidence: '' })
  const c = cand('Left alone')
  const filed = appendCandidates('', [{ ...a, filed: false }, { ...b, filed: false }, { ...c, filed: false }], { date: '2026-10-09', source: 's.md' })
  const lines = filed.split('\n')
  const text = lines.map(l => (l.startsWith('- [hook] Guard') || l.startsWith('- [skill] Close') ? strike(l) : l)).join('\n')
  expect(struckKeys([a, b, c], text)).toEqual([a.key, b.key])
  // Unstruck, nothing is read.
  expect(struckKeys([a, b, c], filed)).toEqual([])
})

test('struckKeys takes the whole line struck, the title alone struck, and CRLF', () => {
  const a = cand('Guard bare UPDATE')
  expect(struckKeys([a], '~~- [hook] Guard bare UPDATE - it recurs (evidence: three holds)~~')).toEqual([a.key])
  expect(struckKeys([a], '- ~~[hook] Guard bare UPDATE~~ - it recurs (evidence: three holds)\r\n')).toEqual([a.key])
})

test('struckKeys matches nothing on another kind, a title that only begins the same, or an edited title', () => {
  const a = cand('Guard bare UPDATE')
  expect(struckKeys([a], '- ~~[skill] Guard bare UPDATE - it recurs~~')).toEqual([])
  expect(struckKeys([a], '- ~~[hook] Guard bare UPDATE statements - it recurs~~')).toEqual([])
  expect(struckKeys([a], '- ~~[hook] Guard a bare UPDATE - it recurs~~')).toEqual([])
  // A line that is not struck, or struck only in its reason, is not a dismissal.
  expect(struckKeys([a], '- [hook] Guard bare UPDATE - it recurs ~~old~~')).toEqual([])
})

test('struckKeys leaves a settled jewel alone: taken, dismissed or retired', () => {
  const line = '- ~~[hook] Guard bare UPDATE - it recurs~~'
  for (const how of ['taken', 'dismissed', 'retired'] as const) {
    expect(struckKeys([cand('Guard bare UPDATE', { settled: { how, at: 5 } })], line)).toEqual([])
  }
})

// ---- through the hooks module: a session start settles what is struck

const DAY = Date.UTC(2026, 9, 18, 9, 0)
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: false } as const
const KEY = 'candidates:c:/work/proj'
const FILE = 'c:/work/proj/reports/witness-candidates.md'

// Off Windows the engine reads C:/... as relative and hands the fs hooks <mod folder>/c:/...; the
// drive letter after a slash marks that, and dropping what stands before it changes nothing on Windows.
const norm = (p: unknown): string => String(p).replace(/\\/g, '/').toLowerCase().replace(/^.*?\/(?=[a-z]:\/)/, '')

function world(on: any, store: Map<string, unknown>, files: Map<string, string>, sets: string[] = []): void {
  mock.clock(on, { now: DAY })
  on('store.get', (_$: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_$: any, e: any) => (sets.push(e.key), store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_$: any, e: any) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: DAY } }))
  on('command.register', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('settings.read', () => ({ value: { prefersReducedMotion: true } }))
  on('ui.open', () => ({ value: { isPlaced: false } }))
  on('fs.exists', (_$: any, e: any) => {
    const p = norm(e.path)
    return { value: files.has(p) || [...files.keys()].some(k => k.startsWith(`${p}/`)) }
  })
  on('fs.read', (_$: any, e: any) => {
    const text = files.get(norm(e.path))
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
}

test('a session start settles each struck jewel dismissed: the counts, the list and the dismissed shapes follow', { timeoutMs: 30_000 }, async ($, on) => {
  const guard = cand('Guard bare UPDATE')
  const close = cand('Close routine', { key: 'skill:close routine', kind: 'skill' })
  const open = cand('Still open')
  const taken = cand('Taken one', { settled: { how: 'taken', at: 5 } })
  const store = new Map<string, unknown>([[KEY, [guard, close, open, taken]]])
  const filed = appendCandidates('', [guard, close, open, taken].map(c => ({ ...c, filed: false })), { date: '2026-10-09', source: 's.md' })
  const struck = filed
    .split('\n')
    .map(l => (l.startsWith('- [hook] Guard') || l.startsWith('- [skill] Close') || l.startsWith('- [hook] Taken') ? strike(l) : l))
    .join('\n')
  world(on, store, new Map([[FILE, struck]]))
  await $.session.start(START)
  const after = store.get(KEY) as Candidate[]
  const how = Object.fromEntries(after.map(c => [c.key, c.settled?.how ?? 'open']))
  // A taken jewel is ruled through /jewels built|dismissed; its strike changes nothing.
  expect(how).toEqual({ [guard.key]: 'dismissed', [close.key]: 'dismissed', [open.key]: 'open', [taken.key]: 'taken' })
  expect(after.find(c => c.key === guard.key)!.settled!.at).toEqual(DAY)
  expect(settledCounts(after)).toEqual({ built: 0, taken: 1, dismissed: 2 })
  expect(dismissedTitles([after])).toEqual(['Guard bare UPDATE', 'Close routine'])
  const r: any = await $.command.run({ command: 'jewels', args: '' } as any)
  expect(String(r.text)).toContain('1 jewel proposed')
  expect(String(r.text)).toContain('Settled: built 0, taken 1, dismissed 2.')
  // A second start finds the struck jewels settled and changes nothing.
  const before = JSON.stringify(after)
  await $.session.start(START)
  expect(JSON.stringify(store.get(KEY))).toEqual(before)
})

test('with no candidates file, or nothing struck, a start writes nothing to the slot', { timeoutMs: 30_000 }, async ($, on) => {
  const list = [cand('Guard bare UPDATE')]
  const store = new Map<string, unknown>([[KEY, list]])
  const sets: string[] = []
  world(on, store, new Map([['c:/work/proj/reports/other.md', 'x']]), sets)
  await $.session.start(START)
  expect(sets.filter(k => k === KEY)).toEqual([])
  expect(store.get(KEY)).toEqual(list)
})
