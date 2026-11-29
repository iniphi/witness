import { test, expect } from 'claude-code/testing'
import type { Barnacle, Friction } from '../types'
import {
  FRICTION_CAP,
  failureGist,
  frictionFrom,
  markSpoken,
  mergeBarnacles,
  nextToSpeak,
  noteFriction,
  onTwoDays,
  parseRecur,
  recurPrompt,
  tidyDetail,
  unwrapError,
} from './barnacles'

const f = (key: string, at = 0): Friction => ({ kind: 'tool-failure', key, at, detail: 'd' })
const call = (tool: string, input: unknown = {}, isError = false, at = 0) => ({ tool, input, isError, at })
const base = { input: {} as unknown, resultText: '', isError: false, recent: [] as ReturnType<typeof call>[] }

test('noteFriction appends and keeps the newest 200', () => {
  let log: Friction[] = []
  for (let i = 0; i < FRICTION_CAP + 5; i++) log = noteFriction(log, f('k', i))
  expect(log.length).toEqual(FRICTION_CAP)
  expect(log[0]!.at).toEqual(5)
  expect(log[log.length - 1]!.at).toEqual(FRICTION_CAP + 4)
  const short = noteFriction([], f('k'))
  expect(short.length).toEqual(1)
})

test('frictionFrom flags a cancelled execute_sql write', () => {
  const out = frictionFrom({
    ...base,
    tool: 'mcp__claude_ai_Supabase__execute_sql',
    input: {},
    resultText: '{"status":"cancelled"}',
    at: 7,
  })
  expect(out.length).toEqual(1)
  expect(out[0]!.kind).toEqual('cancelled-write')
  expect(out[0]!.at).toEqual(7)
})

// A field report (pm): the print reported three cancelled writes when the session had
// none; every write ran once and returned its row. A row's data saying "cancelled" is not a cancel.
test('a successful execute_sql whose rows mention a cancel is not a cancelled write', () => {
  const sql = 'mcp__claude_ai_Supabase__execute_sql'
  const rows = '<untrusted-data-1>\n[{"id":"x","status":"cancelled","note":"write cancelled at the prompt"}]\n</untrusted-data-1>'
  expect(frictionFrom({ ...base, tool: sql, resultText: rows })).toEqual([])
  // The witness hold's own refusal is a cancel.
  const held = frictionFrom({ ...base, tool: sql, isError: true, resultText: 'witness: held and cancelled - an UPDATE or DELETE must name what it touched' })
  expect(held.map((x) => x.detail)).toEqual(['write cancelled at the prompt'])
})

test('frictionFrom flags a denied call', () => {
  const out = frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: 'Permission to use Bash was denied' })
  expect(out.map((x) => x.kind)).toEqual(['cancelled-write'])
  expect(frictionFrom({ ...base, tool: 'Bash', resultText: 'ok' })).toEqual([])
})

// Bradley, 2026-10-09: the shell guard's "Refusing a heredoc" went unrecorded. A guard's
// refusal is a refused write, kept with its reason, and never also a failing call.
test('frictionFrom records a shell-guard refusal as guarded (1.18.1), with the reason, once', () => {
  const text =
    'PreToolUse:Bash hook error: [python shell-guard.py]: Refusing a heredoc/here-string combined with a file write in the same command.'
  const out = frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: text, recent: [call('Bash', {}, true, 1)] })
  expect(out.map((x) => [x.kind, x.key])).toEqual([['guarded', 'Bash|guarded']])
  expect(out[0]!.detail).toContain('call refused: PreToolUse:Bash hook error')
  expect(out[0]!.detail).toContain('Refusing a heredoc')
})

test('frictionFrom flags the second consecutive failure of one tool', () => {
  const second = frictionFrom({
    ...base,
    tool: 'Bash',
    isError: true,
    resultText: 'exit 1',
    recent: [call('Bash', {}, true, 5), call('Read', {}, false, 6)],
  })
  expect(second.map((x) => [x.kind, x.key])).toEqual([['tool-failure', 'Bash|other']])
  const first = frictionFrom({
    ...base,
    tool: 'Bash',
    isError: true,
    resultText: 'exit 1',
    recent: [call('Bash', {}, false, 5), call('Bash', {}, true, 6), call('Bash', {}, false, 7)],
  })
  expect(first).toEqual([])
  expect(frictionFrom({ ...base, tool: 'Bash', isError: false, recent: [call('Bash', {}, true)] })).toEqual([])
})

// Bradley, 2026-10-09: "edits to a file within a repo that are part of the actual task at
// hand is not strictly a barnacle". The third edit of one file is the work, never friction.
test('frictionFrom never flags a repeated edit of one file', () => {
  const p = { file_path: 'C:\\Work\\A.ts' }
  const two = [call('Edit', p, false, 1), call('Write', { file_path: 'c:/work/a.ts' }, false, 2), call('Edit', { file_path: 'other' }, false, 3)]
  expect(frictionFrom({ ...base, tool: 'Edit', input: p, recent: two, at: 9 })).toEqual([])
  expect(frictionFrom({ ...base, tool: 'Edit', input: p, recent: [...two, call('Edit', p, false, 4)] })).toEqual([])
})

// "real friction comes from calls, misremembering": an MCP tool's error is friction at once.
test('frictionFrom flags an MCP tool error at once, with the error as its detail', () => {
  const out = frictionFrom({
    ...base,
    tool: 'mcp__claude_ai_Supabase__execute_sql',
    isError: true,
    resultText: 'ERROR:  column "to_agent" does not exist\nLINE 1: select to_agent from workspace.router_inbox',
    at: 11,
  })
  expect(out.map((x) => [x.kind, x.key, x.at])).toEqual([['tool-failure', 'mcp__claude_ai_Supabase__execute_sql|not-found', 11]])
  expect(out[0]!.detail).toEqual('failed: ERROR: column "to_agent" does not exist LINE 1: select to_agent from workspace.r')
  expect(frictionFrom({ ...base, tool: 'mcp__claude_ai_Notion__notion-fetch', isError: false, resultText: 'ok' })).toEqual([])
})

// A jewel calibration (2026-10-19): the Supabase connector wraps every
// SQL error as {"error":{"name":"HttpException","message":...}}, and 80 raw characters of that
// cut the SQLSTATE mid-code ("ERROR: 4270"); the minting pass then read the wrapper's name as a
// transport failure. The wrapper is stripped, the SQLSTATE leads, and the key alone names the tool.
const WRAPPED =
  '{"error":{"name":"HttpException","message":"Failed to run sql query: ERROR:  42703: column \\"no_such_col\\" does not exist\\nLINE 1: SELECT no_such_col FROM workspace.router_inbox LIMIT 1;\\n               ^\\n"}}'

test('frictionFrom strips the connector wrapper, leads with the SQLSTATE and leaves the tool to the key', () => {
  const out = frictionFrom({ ...base, tool: 'mcp__claude_ai_Supabase__execute_sql', isError: true, resultText: WRAPPED, at: 3 })
  expect(out.map((x) => [x.kind, x.key])).toEqual([['tool-failure', 'mcp__claude_ai_Supabase__execute_sql|42703']])
  expect(out[0]!.detail).toEqual('failed: 42703: Failed to run sql query: column "no_such_col" does not exist LINE 1: SELECT no_s')
  expect(out[0]!.detail.includes('HttpException')).toEqual(false)
})

// A jewel calibration (2026-10-21, ledger note 5): the estate's rollback-by-raise SQL tests end with
// RAISE '<NAME> PASS n/n', which reached the barnacles as a tool failure. A raised pass is no friction;
// a raised FAIL, an uneven PASS and any other P0001 still are.
const raised = (message: string): string =>
  `{"error":{"name":"HttpException","message":"Failed to run sql query: ERROR:  P0001: ${message}\\nCONTEXT: PL/pgSQL function inline_code_block line 120 at RAISE\\n"}}`

test('frictionFrom counts no friction for a raised PASS n/n, and still counts a raised FAIL or other P0001', () => {
  const sql = { ...base, tool: 'mcp__claude_ai_Supabase__execute_sql', isError: true, at: 5 }
  expect(frictionFrom({ ...sql, resultText: raised('REBASELINE_TEST PASS 12/12') })).toEqual([])
  for (const message of ['REBASELINE_TEST FAIL 3/5: a, b', 'REBASELINE_TEST PASS 11/12', 'page_registry contract: description must be a content summary']) {
    expect(frictionFrom({ ...sql, resultText: raised(message) }).map((x) => x.kind)).toEqual(['tool-failure'])
  }
})

test('unwrapError reads the message out of a whole or a cut wrapper, and leaves other text alone', () => {
  expect(unwrapError(WRAPPED).startsWith('Failed to run sql query: ERROR:  42703: column "no_such_col"')).toEqual(true)
  // A stored detail was cut at 80 characters, so its JSON never parses: the prefix still goes.
  expect(unwrapError('{"error":{"name":"HttpException","message":"Failed to run sql query: ERROR:  4270')).toEqual(
    'Failed to run sql query: ERROR:  4270',
  )
  expect(unwrapError('{"error":{"message":"plain"}}')).toEqual('plain')
  expect(unwrapError('exit 1')).toEqual('exit 1')
  expect(unwrapError('{"rows":[]}')).toEqual('{"rows":[]}')
  expect(unwrapError('{"error":"a string, not the wrapper"}')).toEqual('{"error":"a string, not the wrapper"}')
})

test('failureGist keeps an unwrapped error without a SQLSTATE as it was, and cuts at 80', () => {
  expect(failureGist('{"error":{"name":"HttpException","message":"Unauthorized"}}')).toEqual('Unauthorized')
  expect(failureGist('x'.repeat(200)).length).toEqual(80)
  expect(failureGist('psql: SQLSTATE 23505 duplicate key')).toEqual('23505: psql: SQLSTATE 23505 duplicate key')
})

test('the second failure in a row leaves the tool to the key too', () => {
  const out = frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: 'exit 1', recent: [call('Bash', {}, true, 5)] })
  expect(out[0]!.detail).toEqual('failed twice in a row')
})

test('tidyDetail drops a stored tool-name prefix and a cut wrapper from friction written before 1.17', () => {
  const key = 'mcp__claude_ai_Supabase__execute_sql'
  expect(tidyDetail(key, `${key} failed: {"error":{"name":"HttpException","message":"Failed to run sql query: ERROR:  4270`)).toEqual(
    'failed: Failed to run sql query: ERROR:  4270',
  )
  expect(tidyDetail('Bash', 'Bash failed twice in a row')).toEqual('failed twice in a row')
  expect(tidyDetail('Bash', 'call refused: PreToolUse:Bash hook error')).toEqual('call refused: PreToolUse:Bash hook error')
  expect(tidyDetail('k', 'failed: 42703: x')).toEqual('failed: 42703: x')
})

test('recurPrompt reads friction details tidied', () => {
  const old: Friction = { kind: 'tool-failure', key: 'Bash', at: Date.UTC(2026, 9, 1), detail: 'Bash failed twice in a row' }
  expect(recurPrompt([old], [])).toContain('key=Bash kind=tool-failure count=1 days=2026-10-01 detail=failed twice in a row')
})

test('recurPrompt carries the fixed text first and the keys last', () => {
  const log = [f('Bash', Date.UTC(2026, 9, 1)), f('Bash', Date.UTC(2026, 9, 2))]
  const p = recurPrompt(log, [{ key: 'old', text: 'was bad', spoken: true }])
  expect(p.indexOf('Reply with the JSON only.') < p.indexOf('key=Bash')).toEqual(true)
  expect(p.includes('days=2026-10-01,2026-10-02')).toEqual(true)
  expect(p.includes('- old: was bad')).toEqual(true)
  expect(p.includes('{"barnacles":')).toEqual(true)
})

test('parseRecur is tolerant, validates, dedupes and caps at 6', () => {
  expect(parseRecur('{"barnacles": [{"key": "Bash", "text": " Bash keeps failing. "}]}')).toEqual([
    { key: 'Bash', text: 'Bash keeps failing.', spoken: false },
  ])
  expect(parseRecur('```json\n{"barnacles": []}\n```')).toEqual([])
  expect(parseRecur('words {"barnacles": [{"key": "k", "text": "t"}]} words').length).toEqual(1)
  expect(parseRecur('junk')).toEqual([])
  expect(parseRecur('{"barnacles": [{"key": 1, "text": "t"}, {"key": "a"}, "x", null]}')).toEqual([])
  const dup = parseRecur('{"barnacles": [{"key": "k", "text": "a"}, {"key": "k", "text": "b"}]}')
  expect(dup.length).toEqual(1)
  const many = JSON.stringify({ barnacles: Array.from({ length: 9 }, (_, i) => ({ key: 'k' + i, text: 't' })) })
  expect(parseRecur(many).length).toEqual(6)
})

test('mergeBarnacles keeps spoken flags; nextToSpeak and markSpoken walk the list', () => {
  const known: Barnacle[] = [{ key: 'a', text: 'A', spoken: true }]
  const parsed: Barnacle[] = [
    { key: 'a', text: 'A2', spoken: false },
    { key: 'b', text: 'B', spoken: false },
  ]
  const merged = mergeBarnacles(known, parsed)
  expect(merged.map((b) => b.spoken)).toEqual([true, false])
  expect(nextToSpeak(merged)?.key).toEqual('b')
  const after = markSpoken(merged, 'b')
  expect(nextToSpeak(after)).toEqual(null)
  expect(merged[1]!.spoken).toEqual(false)
  expect(nextToSpeak([])).toEqual(null)
})

// 1.18: the in-treatment mark was lost at every start, so a barnacle handed to another session
// for its fix (the estate triage) could not be taken off there.
test('mergeBarnacles keeps a known barnacle\'s treatment; a new one has none', () => {
  const known: Barnacle[] = [{ key: 'a', text: 'A', spoken: true, treating: 42 }]
  const merged = mergeBarnacles(known, [
    { key: 'a', text: 'A2', spoken: false },
    { key: 'b', text: 'B', spoken: false },
  ])
  expect(merged).toEqual([
    { key: 'a', text: 'A2', spoken: true, treating: 42 },
    { key: 'b', text: 'B', spoken: false },
  ])
})

// 1.18: on 2026-10-22 three of the estate's 21 barnacles had friction on one day only.
test('onTwoDays keeps a barnacle only when its key has friction on two distinct days', () => {
  const d1 = Date.UTC(2026, 9, 9, 9)
  const d1later = Date.UTC(2026, 9, 9, 22)
  const d2 = Date.UTC(2026, 9, 14, 9)
  const log: Friction[] = [
    { kind: 'cancelled-write', key: 'PowerShell', at: d1, detail: 'call denied' },
    { kind: 'tool-failure', key: 'PowerShell', at: d1later, detail: 'failed twice in a row' },
    { kind: 'tool-failure', key: 'sql', at: d1, detail: 'failed: 42703' },
    { kind: 'tool-failure', key: 'sql', at: d2, detail: 'failed: 42703' },
  ]
  const shell: Barnacle[] = [
    { key: 'PowerShell', text: 'denied', spoken: false },
    { key: 'sql', text: 'wrong column', spoken: true, treating: 7 },
    { key: 'gone', text: 'no friction', spoken: false },
  ]
  const kept = onTwoDays(shell, log)
  expect(kept).toEqual([{ key: 'sql', text: 'wrong column', spoken: true, treating: 7 }])
  kept[0]!.text = 'changed'
  expect(shell[1]!.text).toEqual('wrong column')
})
