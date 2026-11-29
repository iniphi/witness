import { test, expect } from 'claude-code/testing'
import type { Barnacle, Friction } from '../types'
import {
  afterScrub,
  frictionFrom,
  frictionKey,
  mergeBarnacles,
  onTwoDays,
  parseRecur,
  realFriction,
  recurPrompt,
  regrown,
  stampScrub,
  weatherClass,
} from './barnacles'
import { notesSection } from './notes'
import { treatPrompt } from './treat'

// witness 1.19, lines 4 and 5: a barnacle's key is the tool plus an error class, and weather never
// grows or regrows one. Pure paths here; the engine-level halves are in barnacles19.test.tsx.

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const CHROME = 'mcp__claude-in-chrome__computer'
const DAY = 86_400_000
const D1 = Date.UTC(2026, 9, 20, 9)
const D2 = D1 + DAY
const base = { input: {} as unknown, resultText: '', isError: false, recent: [] as { tool: string; input: unknown; isError: boolean; at: number }[] }
const wrapped = (message: string): string => `{"error":{"name":"HttpException","message":"${message}"}}`
const E42703 = wrapped('Failed to run sql query: ERROR:  42703: column \\"x\\" does not exist\\nLINE 1: SELECT x')

// ---- line 4: keys are tool + class ---------------------------------------------------------------

test('frictionFrom keys each class of one tool apart: dialog cancel, refusal, SQLSTATE, other', () => {
  const key = (c: Partial<Parameters<typeof frictionFrom>[0]>) => frictionFrom({ ...base, tool: SQL, isError: true, ...c })[0]?.key
  expect(key({ isError: false, resultText: '{"status":"cancelled"}' })).toBe(frictionKey(SQL, 'dialog-cancel'))
  expect(key({ resultText: 'witness: held and cancelled - an UPDATE must name what it touched' })).toBe(frictionKey(SQL, 'dialog-cancel'))
  expect(key({ resultText: 'Permission to use execute_sql was denied' })).toBe(frictionKey(SQL, 'refused'))
  expect(key({ resultText: E42703 })).toBe(frictionKey(SQL, '42703'))
  expect(key({ resultText: wrapped('Failed to run sql query: ERROR:  23505: duplicate key') })).toBe(frictionKey(SQL, '23505'))
  expect(key({ resultText: 'object_not_found: no such page' })).toBe(frictionKey(SQL, 'not-found'))
  expect(key({ resultText: 'something odd happened' })).toBe(frictionKey(SQL, 'other'))
})

test('a non-MCP tool failing twice in a row keys on the text class, falling back to other', () => {
  const twice = (resultText: string) =>
    frictionFrom({ ...base, tool: 'Edit', isError: true, resultText, recent: [{ tool: 'Edit', input: {}, isError: true, at: 1 }] })[0]
  expect(twice('String to replace not found in file.')?.key).toBe(frictionKey('Edit', 'string-not-found'))
  expect(twice('exit 1')?.key).toBe(frictionKey('Edit', 'other'))
})

test('an estate guard refusal keeps kind guarded under the class guarded', () => {
  const out = frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: 'PreToolUse:Bash hook error: [python shell-guard.py]: Refusing `git add -A`.' })
  expect(out.map((x) => [x.kind, x.key])).toEqual([['guarded', frictionKey('Bash', 'guarded')]])
})

test('one tool with two classes, each on two days, grows two barnacles', () => {
  const dialog = frictionFrom({ ...base, tool: SQL, isError: false, resultText: '{"status":"cancelled"}', at: D1 })[0]!
  const column = frictionFrom({ ...base, tool: SQL, isError: true, resultText: E42703, at: D1 })[0]!
  expect(dialog.key).not.toBe(column.key)
  const log: Friction[] = [
    dialog,
    column,
    { ...dialog, at: D2 },
    { ...column, at: D2 },
    // a third class on a single day: it must not become a barnacle
    { kind: 'tool-failure', key: frictionKey(SQL, '23505'), at: D2, detail: 'failed: 23505' },
  ]
  const prompt = recurPrompt(log, [])
  expect(prompt).toContain(`key=${frictionKey(SQL, 'dialog-cancel')} `)
  expect(prompt).toContain(`key=${frictionKey(SQL, '42703')} `)
  const reply = JSON.stringify({
    barnacles: [
      { key: dialog.key, text: 'the write keeps being cancelled at the prompt.' },
      { key: column.key, text: 'execute_sql keeps naming a missing column.' },
      { key: frictionKey(SQL, '23505'), text: 'a duplicate.' },
    ],
  })
  const merged = mergeBarnacles([], parseRecur(reply))
  expect(merged.map((b) => b.key)).toEqual([dialog.key, column.key, frictionKey(SQL, '23505')])
  expect(onTwoDays(merged, log).map((b) => b.key)).toEqual([dialog.key, column.key])
  // known barnacles of both classes keep their spoken flag through a merge
  const known: Barnacle[] = [{ key: column.key, text: 'old', spoken: true }]
  expect(mergeBarnacles(known, parseRecur(reply)).map((b) => [b.key, b.spoken])).toEqual([
    [dialog.key, false],
    [column.key, true],
    [frictionKey(SQL, '23505'), false],
  ])
})

// ---- a barnacle stored before 1.19 (tool-only key) -----------------------------------------------

const legacy: Barnacle = { key: SQL, text: 'execute_sql keeps failing.', spoken: true }
const col = (at: number): Friction => ({ kind: 'tool-failure', key: frictionKey(SQL, '42703'), at, detail: 'failed: 42703: x' })
const cancel = (at: number): Friction => ({ kind: 'cancelled-write', key: frictionKey(SQL, 'dialog-cancel'), at, detail: 'write cancelled at the prompt' })
const bash = (at: number): Friction => ({ kind: 'tool-failure', key: frictionKey('Bash', 'other'), at, detail: 'failed twice in a row' })

test('a legacy barnacle is kept by onTwoDays across the classes of its tool, and by nothing else', () => {
  expect(onTwoDays([legacy], [col(D1), cancel(D2)]).map((b) => b.key)).toEqual([SQL])
  expect(onTwoDays([legacy], [col(D1), col(D1 + 1000), bash(D2)])).toEqual([])
  // a new-form barnacle counts only its own class
  const exact: Barnacle = { key: frictionKey(SQL, '42703'), text: 'x', spoken: false }
  expect(onTwoDays([exact], [col(D1), cancel(D2)])).toEqual([])
  expect(onTwoDays([exact], [col(D1), col(D2)]).length).toBe(1)
})

test('Treat finds a legacy barnacle its new-form friction records, and a new-form one only its class', () => {
  const log = [col(D1), cancel(D2), bash(D2)]
  const text = treatPrompt({ barnacle: legacy, friction: log, pairs: [], candidates: [] })
  expect(text).toContain('failed: 42703: x')
  expect(text).toContain('write cancelled at the prompt')
  expect(text).not.toContain('failed twice in a row')
  const own = treatPrompt({ barnacle: { key: frictionKey(SQL, '42703'), text: 'x', spoken: false }, friction: log, pairs: [], candidates: [] })
  expect(own).toContain('failed: 42703: x')
  expect(own).not.toContain('write cancelled at the prompt')
})

test('a wash of a legacy key stamps it under the legacy key, and new-form friction regrows it with its old words', () => {
  const washedAt = D1 + 5000
  const scrubbed = stampScrub({}, [legacy], washedAt)
  expect(Object.keys(scrubbed)).toEqual([SQL])
  const back = regrown(scrubbed, col(washedAt + 1))
  expect(back).toEqual({ key: SQL, text: legacy.text, spoken: false })
  expect(regrown(scrubbed, cancel(washedAt + 1))?.key).toBe(SQL)
  // not before the wash, not for another tool
  expect(regrown(scrubbed, col(washedAt))).toBeNull()
  expect(regrown(scrubbed, bash(washedAt + 1))).toBeNull()
  // an exact scrub of a new-form key is preferred to a legacy one
  const both = { ...scrubbed, [frictionKey(SQL, '42703')]: { at: washedAt, text: 'exact words' } }
  expect(regrown(both, col(washedAt + 1))?.text).toBe('exact words')
})

test('afterScrub forgets a legacy-scrubbed tool\'s pre-wash new-form records, every class, and keeps the rest', () => {
  const scrubbed = stampScrub({}, [legacy], D1 + 5000)
  const log = [col(D1), cancel(D1 + 4000), col(D1 + 6000), cancel(D2), bash(D1)]
  expect(afterScrub(log, scrubbed).map((f) => f.at)).toEqual([D1 + 6000, D2, D1])
})

// ---- line 5: weather -----------------------------------------------------------------------------

// Real-shaped errors. The Cloudflare one is the Supabase connector's, HTML in the message.
const WEATHER: ReadonlyArray<{ cls: string; tool: string; text: string }> = [
  {
    cls: 'transport',
    tool: SQL,
    text: wrapped(
      'Failed to run sql query: <!DOCTYPE html><html lang=\\"en-US\\"><head><title>api.supabase.com | 522: Connection timed out</title></head><body><h1>Connection timed out</h1><p>Error code 522</p><span>Cloudflare Ray ID: 8f3c2a1b9d4e7a10</span></body></html>',
    ),
  },
  { cls: 'timeout', tool: CHROME, text: 'Screenshot failed: CDP command Page.captureScreenshot timed out after 30000ms' },
  { cls: 'navigation', tool: CHROME, text: 'Execution context was destroyed, most likely because of a navigation. The page navigated away while the action was running.' },
  { cls: 'browser-closed', tool: 'mcp__claude-in-chrome__navigate', text: 'Target page, context or browser has been closed' },
  { cls: 'tab-outside-group', tool: CHROME, text: 'Tab 1842 is not in the MCP tab group. Call tabs_context_mcp to list the tabs you can use.' },
]

for (const w of WEATHER) {
  test(`weather ${w.cls}: recorded as weather, shown in the notes, dropped by realFriction, never regrows`, () => {
    expect(weatherClass(w.tool, w.text)).toBe(w.cls)
    const out = frictionFrom({ ...base, tool: w.tool, isError: true, resultText: w.text, at: D2 })
    expect(out.map((x) => [x.kind, x.key])).toEqual([['weather', frictionKey(w.tool, w.cls)]])
    expect(out[0]!.detail.startsWith('failed: ')).toBe(true)
    // kept in the store and shown in the notes
    expect(notesSection({ friction: out, spoken: [], since: 0 }).join('\n')).toContain('weather')
    // counted toward nothing
    expect(realFriction(out)).toEqual([])
    const log = [out[0]!, { ...out[0]!, at: D2 + DAY }]
    expect(onTwoDays([{ key: frictionKey(w.tool, w.cls), text: 't', spoken: false }], realFriction(log))).toEqual([])
    // and a washed barnacle on that tool (legacy or new-form) does not regrow from it
    const scrubbed = stampScrub({}, [{ key: w.tool, text: 'old', spoken: true }, { key: frictionKey(w.tool, w.cls), text: 'old', spoken: true }], D1)
    expect(regrown(scrubbed, out[0]!)).toBeNull()
  })
}

test('weatherClass: a transport error is not read as a CDP timeout, and the browser tool rule is for browser tools only', () => {
  expect(weatherClass(SQL, 'HTTP 504 gateway time-out')).toBe('transport')
  expect(weatherClass('Bash', 'curl: (7) Failed to connect: ECONNREFUSED 127.0.0.1:5432')).toBe('transport')
  expect(weatherClass('Bash', 'fetch failed')).toBe('transport')
  expect(weatherClass(CHROME, 'Operation timed out')).toBe('timeout')
  expect(weatherClass('Bash', 'Operation timed out')).toBeNull()
  expect(weatherClass(CHROME, 'Element not found: #go')).toBeNull()
})

test('weatherClass: an SQL error that carries its own SQLSTATE is the query\'s fault, not weather', () => {
  expect(weatherClass(SQL, wrapped('Failed to run sql query: ERROR:  42703: column \\"timeout\\" does not exist'))).toBeNull()
  expect(weatherClass(SQL, wrapped('Failed to run sql query: ERROR:  57014: canceling statement due to statement timeout'))).toBeNull()
})

test('a refusal stays a refusal even when its text reads like weather; a raised pass is still no friction', () => {
  const refused = frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: 'Permission to use Bash was denied (connection reset by peer)' })
  expect(refused.map((x) => x.kind)).toEqual(['cancelled-write'])
  const guarded = frictionFrom({ ...base, tool: SQL, isError: true, resultText: 'PreToolUse:x hook error: supabase column guard: fetch failed' })
  expect(guarded.map((x) => x.kind)).toEqual(['guarded'])
})

test('weather is recorded at once for a non-MCP tool (no second failure needed), and a real failure still counts', () => {
  const w = frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: 'curl: (35) ECONNRESET' })
  expect(w.map((x) => x.kind)).toEqual(['weather'])
  expect(frictionFrom({ ...base, tool: SQL, isError: true, resultText: E42703 }).map((x) => x.kind)).toEqual(['tool-failure'])
})
