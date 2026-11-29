import { test, expect } from 'claude-code/testing'
import type { Barnacle, Friction } from '../types'
import { frictionFrom, isEstateGuardRefusal, onTwoDays, realFriction } from './barnacles'
import { notesSection } from './notes'

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const base = { input: {} as unknown, resultText: '', isError: false, recent: [] as { tool: string; input: unknown; isError: boolean; at: number }[] }
const COLUMN =
  'PreToolUse:mcp__claude_ai_Supabase__execute_sql hook error: supabase column guard: checked against the live workspace schema, re-read just now.\n- no column x on y'
const SHELL = 'PreToolUse:Bash hook error: [python ~/.claude/tools/shell-guard.py]: Refusing `git add -A`.'
const CONTRACT = 'PreToolUse:Bash hook error: Agent contract: general-purpose is read-only and may not call Write.'

// Bradley, 2026-11-01 (witness triage): an estate guard doing its job is recorded, not counted.
test('a column-guard refusal is recorded as guarded, detail kept', () => {
  const out = frictionFrom({ ...base, tool: SQL, isError: true, resultText: COLUMN, at: 3 })
  expect(out.map((x) => [x.kind, x.key])).toEqual([['guarded', `${SQL}|guarded`]])
  expect(out[0]!.detail.startsWith('call refused: PreToolUse:')).toBe(true)
})

test('a shell-guard refusal and an agent-contract denial are recorded as guarded', () => {
  expect(frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: SHELL }).map((x) => x.kind)).toEqual(['guarded'])
  expect(frictionFrom({ ...base, tool: 'Bash', isError: true, resultText: CONTRACT }).map((x) => x.kind)).toEqual(['guarded'])
})

test('a classifier denial, a permission rule, a dialog cancel and the witness hold stay cancelled writes', () => {
  const kinds = (c: Partial<Parameters<typeof frictionFrom>[0]> & { tool: string; resultText: string }) =>
    frictionFrom({ ...base, isError: true, ...c }).map((x) => x.kind)
  expect(kinds({ tool: 'Bash', resultText: 'Permission to use Bash was denied' })).toEqual(['cancelled-write'])
  expect(kinds({ tool: 'Bash', resultText: 'Denied by the auto mode classifier: this call would write outside the project' })).toEqual(['cancelled-write'])
  expect(kinds({ tool: SQL, resultText: 'PreToolUse:x hook error: [python supabase-sql-verdict.py]: Refusing a write that would only reach the dialog.' })).toEqual(['cancelled-write'])
  expect(frictionFrom({ ...base, tool: SQL, resultText: '{"status":"cancelled"}' }).map((x) => x.kind)).toEqual(['cancelled-write'])
  expect(kinds({ tool: SQL, resultText: 'witness: held and cancelled - an UPDATE or DELETE must name what it touched' })).toEqual(['cancelled-write'])
})

test('the matcher reads a stored detail cut at 80 characters', () => {
  expect(isEstateGuardRefusal('call refused: PreToolUse:mcp__claude_ai_Supabase__execute_sql hook error: supabase column guar')).toBe(true)
  expect(isEstateGuardRefusal('call refused: PreToolUse:Bash hook error: Agent contract')).toBe(true)
  expect(isEstateGuardRefusal('write cancelled at the prompt')).toBe(false)
  expect(isEstateGuardRefusal('call refused: Permission to use Bash was denied')).toBe(false)
})

test('realFriction drops guarded and legacy guard-refusal cancelled writes, keeps the rest', () => {
  const log: Friction[] = [
    { kind: 'guarded', key: SQL, at: 1, detail: 'call refused: x' },
    { kind: 'cancelled-write', key: SQL, at: 2, detail: 'call refused: PreToolUse:mcp__claude_ai_Supabase__execute_sql hook error: supabase column guar' },
    { kind: 'cancelled-write', key: 'Bash', at: 3, detail: 'call refused: Permission to use Bash was denied' },
    { kind: 'cancelled-write', key: SQL, at: 4, detail: 'write cancelled at the prompt' },
    { kind: 'tool-failure', key: SQL, at: 5, detail: 'failed: 42703' },
  ]
  expect(realFriction(log).map((x) => x.at)).toEqual([3, 4, 5])
  expect(log.length).toBe(5)
})

test('a barnacle does not form from guarded entries alone', () => {
  const d1 = Date.UTC(2026, 9, 21, 9)
  const d2 = Date.UTC(2026, 9, 25, 9)
  const log: Friction[] = [
    { kind: 'guarded', key: SQL, at: d1, detail: 'call refused: a' },
    { kind: 'guarded', key: SQL, at: d2, detail: 'call refused: b' },
  ]
  const shell: Barnacle[] = [{ key: SQL, text: 'wrong column', spoken: false }]
  expect(realFriction(log)).toEqual([])
  expect(onTwoDays(shell, realFriction(log))).toEqual([])
})

test('the notes still show a guarded entry', () => {
  const lines = notesSection({ friction: [{ kind: 'guarded', key: SQL, at: 5, detail: 'call refused: x' }], spoken: [], since: 0 })
  expect(lines.join('\n')).toContain('guard refused')
})
