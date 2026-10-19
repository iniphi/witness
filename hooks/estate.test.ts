import { test, expect } from 'claude-code/testing'
import type { RepairPair } from '../types'
import { byProject, estateCandidates, estateMemory, projectName, projectsText } from './estate'

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const KEY = '42703|workspace.todo_mirror.statuss'

const pair = (over: Partial<RepairPair> = {}): RepairPair => ({
  key: KEY,
  antigen: { tool: SQL, code: '42703', kind: 'undefined-column', target: 'workspace.todo_mirror.statuss', fragment: 'statuss', reason: 'ERROR: 42703' },
  failures: 1,
  failedTool: SQL,
  failed: 'UPDATE ... statuss',
  cureTool: SQL,
  cured: 'UPDATE ... status',
  diff: { where: 'content', removed: ['statuss'], added: ['status'] },
  cost: 100,
  firstAt: 1000,
  at: 2000,
  autoimmune: false,
  ...over,
})

test('projectName is the last part of a project key', () => {
  expect(projectName('c:/users/x/code/alpha_site')).toBe('alpha_site')
  expect(projectsText(['c:/a/one', 'c:/a/two', 'c:/a/three', 'c:/a/four', 'c:/a/five'])).toBe('one, two, three, four and 1 more')
})

test('a stray subfolder slot belongs to the project above it', () => {
  const m = byProject({ 'c:/r/proj/sub': [pair({ at: 1 })], 'c:/r/proj': [pair({ at: 2 })], 'c:/r/other': [] })
  expect([...m.keys()].sort()).toEqual(['c:/r/other', 'c:/r/proj'])
  expect(m.get('c:/r/proj')).toHaveLength(2)
})

test('estate memory needs the epitope in two projects; one project, however often, is not', () => {
  expect(estateMemory({ 'c:/r/a': [pair({ turn: 's1:t1' }), pair({ turn: 's2:t1' })] })).toEqual([])
  expect(estateMemory({ 'c:/r/a': [pair()], 'c:/r/a/sub': [pair()] })).toEqual([])
  const m = estateMemory({ 'c:/r/a': [pair()], 'c:/r/b': [pair({ cost: 50 })] })
  expect(m.map((g) => [g.key, g.projects, g.pairs, g.cost])).toEqual([[KEY, ['c:/r/a', 'c:/r/b'], 2, 150]])
})

test('weather is left alone across the estate, unless a pair was autoimmune', () => {
  const none = { where: 'none' as const, removed: [], added: [] }
  expect(estateMemory({ 'c:/r/a': [pair({ diff: none })], 'c:/r/b': [pair({ diff: none })] })).toEqual([])
  expect(estateMemory({ 'c:/r/a': [pair({ diff: none, autoimmune: true })], 'c:/r/b': [pair({ diff: none })] })).toHaveLength(1)
})

test('estateCandidates: one managed-settings hook naming the projects, proposed once across the estate', () => {
  const slots = { 'c:/r/alpha': [pair()], 'c:/r/beta': [pair()] }
  const [c, ...rest] = estateCandidates(slots, [], 7)
  expect(rest).toEqual([])
  expect(c?.key).toBe(`estate:${KEY}`)
  expect(c?.kind).toBe('hook')
  expect(c?.title).toBe('Managed-settings hook: check workspace.todo_mirror.statuss before sending (42703 undefined-column)')
  expect(c?.why).toContain('cured in 2 projects (alpha, beta), 2 repair pairs')
  expect(c?.filed).toBe(false)
  expect(estateCandidates(slots, [{ ...c!, settled: { how: 'dismissed', at: 8 } }], 9)).toEqual([])
})

test('a route cure is still proposed as a managed-settings hook', () => {
  const route = pair({ cureTool: 'Bash', diff: { where: 'route', removed: [], added: [] } })
  expect(estateCandidates({ 'c:/r/a': [route], 'c:/r/b': [route] }, [], 1)[0]?.title).toBe(
    'Managed-settings hook: send workspace.todo_mirror.statuss by Bash, not execute_sql',
  )
})
