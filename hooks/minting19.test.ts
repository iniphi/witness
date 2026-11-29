import { test, expect } from 'claude-code/testing'
import type { Antigen, RepairPair } from '../types'
import { SETTINGS_PATHS, coveredByGuard, estateOwnerName, homeRepoName, installedGuards, mintableTarget, ownerProject } from './coverage'
import { estateCandidates } from './estate'
import { pairCandidates } from './immunity'

// witness 1.19, the jewel minting pass: a target worth a jewel, a guard that already stops the
// error, and the estate owner's slot. Pure halves; the engine half is minting19.test.tsx.

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const NOTION = 'mcp__claude_ai_Notion__notion-fetch'

const antigen = (over: Partial<Antigen> = {}): Antigen => ({
  tool: SQL,
  code: '42P01',
  kind: 'undefined-table',
  target: 'workspace.router_inbox',
  fragment: '',
  reason: 'ERROR: 42P01: relation "router_inbox" does not exist',
  ...over,
})

const pair = (a: Antigen, over: Partial<RepairPair> = {}): RepairPair => ({
  key: `${a.code}|${a.target}`,
  antigen: a,
  failures: 1,
  failedTool: a.tool,
  failed: 'before',
  cureTool: a.tool,
  cured: 'after',
  diff: { where: 'content', removed: ['x'], added: ['y'] },
  cost: 100,
  firstAt: 1000,
  at: 2000,
  autoimmune: false,
  ...over,
})

/** Two pairs of one epitope in two sessions: what memory() needs to mint. */
const recurring = (a: Antigen): RepairPair[] => [pair(a, { turn: 's1:t1', at: 2000 }), pair(a, { turn: 's2:t1', at: 3000 })]

// ------------------------------------------------------------ line 1: a target worth a jewel

test('a shell variable target ($f) mints no pair jewel', () => {
  const a = antigen({ tool: 'Bash', code: 'other', kind: 'other', target: '$f' })
  expect(mintableTarget(a)).toBe(false)
  expect(pairCandidates(recurring(a), [], 5)).toEqual([])
})

test('a verb the classifier cut from a command (push) mints no pair jewel', () => {
  const a = antigen({ tool: 'Bash', code: 'refused', kind: 'refused', target: 'push' })
  expect(mintableTarget(a)).toBe(false)
  expect(pairCandidates(recurring(a), [], 5)).toEqual([])
})

test('a verb the classifier cut from a command (commit) mints no pair jewel', () => {
  const a = antigen({ tool: 'Bash', code: 'refused', kind: 'refused', target: 'commit' })
  expect(mintableTarget(a)).toBe(false)
  expect(pairCandidates(recurring(a), [], 5)).toEqual([])
})

test('the Bash tool as its own target mints no pair jewel', () => {
  const a = antigen({ tool: 'Bash', code: 'refused', kind: 'refused', target: 'Bash' })
  expect(mintableTarget(a)).toBe(false)
  expect(pairCandidates(recurring(a), [], 5)).toEqual([])
})

test('AskUserQuestion as its own target mints no pair jewel', () => {
  const a = antigen({ tool: 'AskUserQuestion', code: 'validation', kind: 'validation', target: 'AskUserQuestion' })
  expect(mintableTarget(a)).toBe(false)
  expect(pairCandidates(recurring(a), [], 5)).toEqual([])
})

test('a bare 32-hex id, with or without dashes, mints no pair jewel', () => {
  const hex = '0a1b2c3d4e5f40718293a4b5c6d7e8f9'
  const a = antigen({ tool: NOTION, code: 'not-found', kind: 'not-found', target: hex })
  expect(mintableTarget(a)).toBe(false)
  expect(mintableTarget(antigen({ tool: NOTION, target: '0a1b2c3d-4e5f-4071-8293-a4b5c6d7e8f9' }))).toBe(false)
  expect(pairCandidates(recurring(a), [], 5)).toEqual([])
})

test('a built-in tool name is never a target, in any case, whatever tool failed', () => {
  for (const name of ['Monitor', 'PowerShell', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'Agent', 'Task', 'WebFetch', 'WebSearch', 'TodoWrite', 'Skill', 'bash']) {
    expect(mintableTarget(antigen({ tool: SQL, target: name }))).toBe(false)
  }
})

test('a real table target still mints (execute_sql 42P01 on workspace.router_inbox)', () => {
  const a = antigen()
  expect(mintableTarget(a)).toBe(true)
  const out = pairCandidates(recurring(a), [], 5)
  expect(out).toHaveLength(1)
  expect(out[0]!.key).toBe('pair:42P01|workspace.router_inbox')
})

test('every kind of mintable target is mintable', () => {
  expect(mintableTarget(antigen({ tool: 'Edit', target: 'c:/work/proj/src/a.ts' }))).toBe(true)
  expect(mintableTarget(antigen({ tool: 'Edit', target: 'c:\\work\\proj\\a' }))).toBe(true)
  expect(mintableTarget(antigen({ tool: 'Read', target: 'notepad.ini' }))).toBe(true)
  expect(mintableTarget(antigen({ tool: SQL, target: 'workspace.todo_mirror.statuss' }))).toBe(true)
  expect(mintableTarget(antigen({ tool: NOTION, target: `${NOTION}:parent` }))).toBe(true)
  // A bare identifier is a table or function only for a SQL tool.
  expect(mintableTarget(antigen({ tool: SQL, target: 'todo_mirror' }))).toBe(true)
  expect(mintableTarget(antigen({ tool: 'mcp__claude_ai_Supabase__apply_migration', target: 'close_todo' }))).toBe(true)
  expect(mintableTarget(antigen({ tool: 'Bash', target: 'todo_mirror' }))).toBe(false)
  expect(mintableTarget(antigen({ target: '' }))).toBe(false)
})

test('estate: a non-mintable epitope cured in two projects mints nothing; a real one still does', () => {
  const bad = antigen({ tool: 'Bash', code: 'refused', kind: 'refused', target: 'push' })
  const good = antigen()
  expect(estateCandidates({ 'c:/r/a': [pair(bad)], 'c:/r/b': [pair(bad)] }, [], 5)).toEqual([])
  const out = estateCandidates({ 'c:/r/a': [pair(good)], 'c:/r/b': [pair(good)] }, [], 5)
  expect(out.map((c) => c.key)).toEqual(['estate:42P01|workspace.router_inbox'])
})

// ------------------------------------------------------------ line 2: an installed guard

const GUARD_SETTINGS = JSON.stringify({
  hooks: {
    PreToolUse: [
      { matcher: 'mcp__claude_ai_Supabase__execute_sql', hooks: [{ type: 'command', command: 'python ~/.claude/tools/supabase-sql-columns.py' }] },
      { matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: 'python "C:/u/.claude/tools/shell-guard.py"' }] },
    ],
  },
})
const OTHER_SETTINGS = JSON.stringify({
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'python ~/.claude/tools/other.py' }] }], PostToolUse: [{ hooks: [{ command: 'supabase-sql-columns.py' }] }] },
})

test('installedGuards reads PreToolUse hook commands only, and tolerates junk', () => {
  expect([...installedGuards([GUARD_SETTINGS])].sort()).toEqual(['shell-guard.py', 'supabase-sql-columns.py'])
  // A PostToolUse mention is not a PreToolUse guard.
  expect([...installedGuards([OTHER_SETTINGS])]).toEqual([])
  expect([...installedGuards(['not json', '[]', '{"hooks": 3}', '{"hooks":{"PreToolUse":[null,{"hooks":[1,{"command":7}]}]}}', GUARD_SETTINGS])].sort()).toEqual(['shell-guard.py', 'supabase-sql-columns.py'])
  expect([...installedGuards([])]).toEqual([])
  // Two files add up.
  const both = installedGuards([JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: 'python agent-contract.py' }] }] } }), GUARD_SETTINGS])
  expect(both.has('agent-contract.py')).toBe(true)
  expect(both.size).toBe(3)
})

test('SETTINGS_PATHS names the managed files on each platform and the user file under home', () => {
  const paths = SETTINGS_PATHS('D:\\Home\\b\\')
  expect(paths).toContain('C:/Program Files/ClaudeCode/managed-settings.json')
  expect(paths).toContain('/etc/claude-code/managed-settings.json')
  expect(paths).toContain('/Library/Application Support/ClaudeCode/managed-settings.json')
  expect(paths[paths.length - 1]).toBe('D:\\Home\\b/.claude/settings.json')
  expect(SETTINGS_PATHS(undefined)).toHaveLength(3)
})

const col42703 = antigen({ code: '42703', kind: 'undefined-column', target: 'workspace.todo_mirror.statuss' })
const nn23502 = antigen({ code: '23502', kind: 'not-null-violation', target: 'workspace.todo_mirror', reason: 'ERROR: 23502: null value in column "id"' })
const guarded = antigen({
  tool: 'Bash',
  code: 'refused',
  kind: 'refused',
  target: 'c:/work/proj/.env',
  reason: 'PreToolUse:Bash hook error: [python ~/.claude/tools/shell-guard.py]: Refusing to clobber .env',
})

test('guard installed: the 42703 pair, the 23502 pair and a guarded refusal pair mint nothing', () => {
  const guards = installedGuards([GUARD_SETTINGS])
  const covered = (a: Antigen): boolean => coveredByGuard(a, guards)
  expect(coveredByGuard(col42703, guards)).toBe(true)
  expect(coveredByGuard(nn23502, guards)).toBe(true)
  expect(coveredByGuard(guarded, guards)).toBe(true)
  for (const a of [col42703, nn23502, guarded]) expect(pairCandidates(recurring(a), [], 5, covered)).toEqual([])
  // The same through the estate pass.
  for (const a of [col42703, nn23502, guarded]) expect(estateCandidates({ 'c:/r/a': [pair(a)], 'c:/r/b': [pair(a)] }, [], 5, covered)).toEqual([])
})

test('guard absent (no settings, or settings that do not name it): the same pairs mint', () => {
  for (const guards of [installedGuards([]), installedGuards([OTHER_SETTINGS])]) {
    const covered = (a: Antigen): boolean => coveredByGuard(a, guards)
    for (const a of [col42703, nn23502, guarded]) {
      expect(coveredByGuard(a, guards)).toBe(false)
      expect(pairCandidates(recurring(a), [], 5, covered)).toHaveLength(1)
      expect(estateCandidates({ 'c:/r/a': [pair(a)], 'c:/r/b': [pair(a)] }, [], 5, covered)).toHaveLength(1)
    }
  }
  // The default predicate covers nothing.
  expect(pairCandidates(recurring(col42703), [], 5)).toHaveLength(1)
})

test('a guard covers only what it stops: wrong guard, other SQL codes and a non-estate refusal are not covered', () => {
  const columnOnly = installedGuards([GUARD_SETTINGS])
  // shell-guard text with only the column guard installed.
  expect(coveredByGuard(guarded, new Set(['supabase-sql-columns.py']))).toBe(false)
  // A 42P01 is not the column guard's error.
  expect(coveredByGuard(antigen(), columnOnly)).toBe(false)
  // 42703 on a non-SQL tool is not covered.
  expect(coveredByGuard(antigen({ tool: 'Bash', code: '42703' }), columnOnly)).toBe(false)
  // A refusal by a permission rule is not an estate guard's.
  expect(coveredByGuard(antigen({ tool: 'Bash', code: 'refused', reason: 'Permission to use Bash has been denied' }), columnOnly)).toBe(false)
  // Each refusal text maps to its own guard.
  const refusal = (reason: string): Antigen => antigen({ tool: 'Bash', code: 'refused', kind: 'refused', reason })
  expect(coveredByGuard(refusal('hook error: supabase column guard: no such column'), new Set(['supabase-sql-columns.py']))).toBe(true)
  expect(coveredByGuard(refusal('hook error: Agent contract: this command names a path'), new Set(['agent-contract.py']))).toBe(true)
  expect(coveredByGuard(refusal('hook error: Agent contract: this command names a path'), new Set(['shell-guard.py']))).toBe(false)
  expect(coveredByGuard(refusal('hook error: Metered check: this push builds'), new Set(['shell-guard.py']))).toBe(true)
})

// ------------------------------------------------------------ line 3: the estate owner's slot

test('ownerProject finds the named owner in any slot key, with or without a session suffix, in any case', () => {
  expect(ownerProject(['candidates:c:/work/Tooling', 'repairs:c:/work/proj'], 'tooling')).toBe('c:/work/Tooling')
  expect(ownerProject(['repairs:c:/work/tooling'], 'TOOLING')).toBe('c:/work/tooling')
  expect(ownerProject(['barnacles:c:/work/tooling'], 'tooling')).toBe('c:/work/tooling')
  expect(ownerProject(['friction:c:/work/tooling:sess-1'], 'tooling')).toBe('c:/work/tooling')
  expect(ownerProject(['friction:/home/user/tooling:abc'], 'tooling')).toBe('/home/user/tooling')
})

test('ownerProject is null with no owner, or when no project folder is the owner', () => {
  expect(ownerProject(['candidates:c:/work/tooling'], null)).toBeNull()
  expect(ownerProject(['candidates:c:/work/tooling'], '  ')).toBeNull()
  expect(ownerProject([], 'tooling')).toBeNull()
  expect(ownerProject(['candidates:c:/work/proj', 'repairs:c:/work/homelab', 'install:firstScanAt', 'carry:c:/work/tooling'], 'tooling')).toBeNull()
  // A folder that merely contains the name is not the owner.
  expect(ownerProject(['candidates:c:/work/tooling/sub', 'candidates:c:/work/mytooling'], 'tooling')).toBeNull()
})

test('the owner is the repository holding the mod, unless the estateOwner setting names one', () => {
  expect(homeRepoName('c:/code/tooling/mods/witness')).toBe('tooling')
  expect(homeRepoName('C:\\code\\Tooling\\mods\\witness\\')).toBe('Tooling')
  // A mod run from a plugin cache has no repository of its own: no owner, the jewel stays put.
  expect(homeRepoName('/home/u/.claude/plugins/cache/witness/1.19.0')).toBeNull()
  expect(homeRepoName('')).toBeNull()
  expect(estateOwnerName('', 'c:/code/tooling/mods/witness')).toBe('tooling')
  expect(estateOwnerName(' estate ', 'c:/code/tooling/mods/witness')).toBe('estate')
  expect(estateOwnerName('', '/home/u/.claude/plugins/cache/witness/1.19.0')).toBeNull()
})
