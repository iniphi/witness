import { test, expect } from 'claude-code/testing'
import type { Barnacle, Candidate, Friction } from '../types'
import {
  RULED_TOOL,
  TRIAGE_HEADER,
  TRIAGE_RECORDS,
  WASHED_TOOL,
  displayName,
  estateJewels,
  isTriagePrompt,
  jewelGroups,
  parseRuled,
  parseWashed,
  resolveProject,
  rootCauses,
  ruleAnywhere,
  takenUnruled,
  treatAll,
  triageCounts,
  triageProjects,
  triagePrompt,
  washVerdict,
  washedText,
} from './triage'
import type { ProjectSlots } from './triage'

// The estate triage (1.18, ruled by Bradley 2026-10-22): one session reads every project's
// barnacles and jewels, rules with the person, and settles each in its own project.

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const CHROME = 'mcp__claude-in-chrome__browser_batch'
const D1 = Date.UTC(2026, 9, 11, 10)
const D2 = Date.UTC(2026, 9, 14, 10)
const D3 = Date.UTC(2026, 9, 21, 10)
const ALPHA = 'c:/code/alpha'
const BETA = 'c:/code/beta'
const WT = 'c:/code/beta/.claude/worktrees/lane-1'

const fr = (key: string, at: number, detail = 'failed: 42703: column "x" does not exist', kind: Friction['kind'] = 'tool-failure'): Friction => ({
  kind,
  key,
  at,
  detail,
})
const barn = (key: string, text = `${key} keeps failing`, treating?: number): Barnacle =>
  treating === undefined ? { key, text, spoken: true } : { key, text, spoken: true, treating }
const jewel = (key: string, o: Partial<Candidate> = {}): Candidate => ({
  key,
  kind: 'hook',
  title: `Title of ${key}`,
  why: 'why it matters',
  evidence: 'evidence [s1] [s2]',
  at: D1,
  filed: false,
  ...o,
})

function estate(): ProjectSlots[] {
  return [
    {
      project: ALPHA,
      barnacles: [barn(SQL, 'execute_sql keeps naming a missing column')],
      candidates: [jewel('hook:a1'), jewel('hook:a2', { settled: { how: 'taken', at: D2 } }), jewel('hook:a3', { settled: { how: 'dismissed', at: D2 } })],
      friction: [fr(SQL, D1), fr(SQL, D2), fr(SQL, D3, 'write cancelled at the prompt', 'cancelled-write')],
    },
    {
      project: BETA,
      barnacles: [barn(SQL, 'execute_sql writes keep being cancelled'), barn(CHROME, 'browser_batch keeps timing out')],
      candidates: [
        jewel('skill:b1', { kind: 'skill' }),
        jewel('estate:42703|workspace.router_inbox.holder', { at: D2 }),
        jewel('hook:b2', { settled: { how: 'taken', at: D2 }, ruled: { how: 'built', at: D3 } }),
      ],
      friction: [fr(SQL, D1, 'write cancelled at the prompt', 'cancelled-write'), fr(SQL, D2), fr(CHROME, D1, 'failed: timeout'), fr(CHROME, D2, 'failed: timeout')],
    },
    { project: WT, barnacles: [], candidates: [jewel('estate:42703|workspace.router_inbox.holder', { at: D3 })], friction: [] },
  ]
}

test('triageProjects reads the project part of barnacle and candidate keys, drive colon and all', () => {
  const keys = [`barnacles:${ALPHA}`, `candidates:${BETA}`, `friction:${ALPHA}:sess-1`, `repairs:${BETA}`, `barnacles:${BETA}`, 'install:firstScanAt']
  expect(triageProjects(keys)).toEqual([ALPHA, BETA])
})

test('displayName is the last part, or owner/rest for a slot under another project', () => {
  const all = [ALPHA, BETA, WT]
  expect(displayName(ALPHA, all)).toEqual('alpha')
  expect(displayName(WT, all)).toEqual('beta/.claude/worktrees/lane-1')
})

test('resolveProject takes the key in any case or slash, the display name, or a unique last part; never guesses', () => {
  const all = [ALPHA, BETA, WT, 'c:/other/alpha']
  expect(resolveProject('C:\\Code\\Beta', all)).toEqual(BETA)
  expect(resolveProject('beta', all)).toEqual(BETA)
  expect(resolveProject('beta/.claude/worktrees/lane-1', all)).toEqual(WT)
  expect(resolveProject('lane-1', all)).toEqual(WT)
  expect(resolveProject('alpha', all)).toBeNull()
  expect(resolveProject('gamma', all)).toBeNull()
  expect(resolveProject('  ', all)).toBeNull()
})

test('rootCauses groups one key across projects, most projects first, with days, kinds and recent records', () => {
  const causes = rootCauses(estate())
  expect(causes.map(c => c.key)).toEqual([SQL, CHROME])
  const sql = causes[0]!
  expect(sql.rows.map(r => r.name)).toEqual(['alpha', 'beta'])
  const alpha = sql.rows[0]!
  expect(alpha.count).toEqual(3)
  expect(alpha.days).toEqual(['2026-10-11', '2026-10-14', '2026-10-21'])
  expect(alpha.kinds).toEqual(['cancelled-write', 'tool-failure'])
  expect(alpha.recent.length).toEqual(TRIAGE_RECORDS)
  expect(alpha.recent[2]).toContain('2026-10-21 cancelled-write: write cancelled at the prompt')
  expect(alpha.treating).toEqual(false)
})

test('a stored detail that repeats its tool loses the repeat in the records', () => {
  const slots: ProjectSlots[] = [{ project: ALPHA, barnacles: [barn(SQL)], candidates: [], friction: [fr(SQL, D1, `${SQL} failed twice in a row`)] }]
  expect(rootCauses(slots)[0]!.rows[0]!.recent[0]).toEqual('2026-10-11 tool-failure: failed twice in a row')
})

test('jewelGroups lists each project\'s own waiting and taken-unruled jewels, never estate, settled or ruled ones', () => {
  const groups = jewelGroups(estate())
  expect(groups.map(g => g.name)).toEqual(['alpha', 'beta'])
  expect(groups[0]!.waiting.map(c => c.key)).toEqual(['hook:a1'])
  expect(groups[0]!.taken.map(c => c.key)).toEqual(['hook:a2'])
  expect(groups[1]!.waiting.map(c => c.key)).toEqual(['skill:b1'])
  expect(groups[1]!.taken).toEqual([])
  expect(takenUnruled(estate()[1]!.candidates)).toEqual([])
})

test('estateJewels lists an estate hook once by key, where it was first stored', () => {
  const e = estateJewels(estate())
  expect(e.length).toEqual(1)
  expect(e[0]!.name).toEqual('beta')
})

test('triageCounts counts barnacles, causes, jewels and the projects with anything to triage', () => {
  expect(triageCounts(estate())).toEqual({ barnacles: 3, causes: 2, projects: 2, waiting: 3, taken: 1 })
})

test('the triage prompt carries every section, every key, the projects by name and the tools to settle', () => {
  const p = triagePrompt(estate())
  expect(isTriagePrompt(p)).toEqual(true)
  expect(p.startsWith(TRIAGE_HEADER)).toEqual(true)
  expect(p).toContain(`1. \`${SQL}\` - in 2 projects`)
  expect(p).toContain('- alpha: execute_sql keeps naming a missing column')
  expect(p).toContain('3 records on 3 days, 2026-10-11 to 2026-10-21 (cancelled-write, tool-failure)')
  expect(p).toContain('[hook:a1] Hook: Title of hook:a1')
  expect(p).toContain('[skill:b1] Skill: Title of skill:b1')
  expect(p).toContain('[estate:42703|workspace.router_inbox.holder]')
  expect(p).toContain('- alpha (1)\n    - [hook:a2]')
  expect(p).toContain(WASHED_TOOL)
  expect(p).toContain(RULED_TOOL)
  expect(p).toContain('mcp__witness__treated { project, key, fix }')
  // Neutral by default; the estate's words only with the estate present (as /tackle's).
  expect(p).toContain('ONE hand-off per project, to a session working there')
  expect(p).not.toContain('crosstalk')
  const own = triagePrompt(estate(), true)
  expect(own).toContain('ONE crosstalk row per project')
  expect(own).toContain('reports/jewel-calibration-*.md')
  expect(p).not.toContain('hook:a3')
  expect(p).not.toContain('hook:b2')
  expect(isTriagePrompt(`  ${TRIAGE_HEADER}\nx`)).toEqual(true)
  expect(isTriagePrompt('please triage the estate')).toEqual(false)
})

test('an empty estate still makes a whole prompt, each section saying none', () => {
  const p = triagePrompt([])
  expect(p).toContain('0 barnacles as 0 root causes')
  expect(p.split('- (none)').length - 1).toEqual(4)
})

test('treatAll puts every barnacle in treatment once and keeps an earlier mark; never mutates', () => {
  const before = [barn('a'), barn('b', 'b text', 5)]
  const after = treatAll(before, 99)
  expect(after.map(b => b.treating)).toEqual([99, 5])
  expect(before[0]!.treating).toBeUndefined()
})

test('parseWashed takes a key, project, reason and citations; malformed input is null', () => {
  const ev = [{ source: 'user', excerpt: 'wash the snf one' }]
  expect(parseWashed({ key: ` ${SQL} `, project: ' beta ', reason: '  fixed\n10-11 ', evidence: ev })).toEqual({
    project: 'beta',
    key: SQL,
    reason: 'fixed 10-11',
    evidence: [{ source: 'user', excerpt: 'wash the snf one' }],
  })
  expect(parseWashed({ key: SQL, evidence: [{ source: 'call', command: 'AskUser', excerpt: '"=Wash"' }] })?.project).toBeNull()
  expect(parseWashed({ key: SQL, evidence: [] })).toBeNull()
  expect(parseWashed({ key: '', evidence: ev })).toBeNull()
  expect(parseWashed({ key: SQL, evidence: [{ source: 'call', excerpt: 'no command' }] })).toBeNull()
  expect(parseWashed(null)).toBeNull()
})

test('washVerdict: only a barnacle in treatment, only on evidence that held', () => {
  expect(washVerdict(undefined, true)).toEqual({ ok: false, reason: 'No barnacle with that key is on that shell.' })
  expect(washVerdict(barn('a'), true).ok).toEqual(false)
  expect(washVerdict(barn('a', 'x', 5), false).ok).toEqual(false)
  expect(washVerdict(barn('a', 'x', 5), true)).toEqual({ ok: true })
  expect(washedText(barn('a', 'it fails'), 'stale: guard 10-21')).toEqual('it fails Washed in triage (stale: guard 10-21), and it came back.')
  expect(washedText(barn('a', 'it fails'), '')).toEqual('it fails Washed in triage, and it came back.')
})

test('parseRuled keeps well-formed items and drops the rest', () => {
  const ev = [{ source: 'user', excerpt: 'dismiss all three' }]
  const items = parseRuled({
    items: [
      { project: 'alpha', key: 'hook:a1', how: 'dismissed', evidence: ev },
      { key: 'hook:a2', how: 'built', evidence: ev },
      { key: 'hook:a3', how: 'maybe', evidence: ev },
      { key: 'hook:a4', how: 'built', evidence: [] },
    ],
  })
  expect(items.map(i => [i.project, i.key, i.how])).toEqual([
    ['alpha', 'hook:a1', 'dismissed'],
    [null, 'hook:a2', 'built'],
  ])
  expect(parseRuled({})).toEqual([])
})

test('ruleAnywhere: waiting to dismissed or built, taken gets its ruling, a ruling never changes, retired refused', () => {
  const cs = [
    jewel('w'),
    jewel('t', { settled: { how: 'taken', at: 1 } }),
    jewel('r', { settled: { how: 'taken', at: 1 }, ruled: { how: 'dismissed', at: 2 } }),
    jewel('d', { settled: { how: 'dismissed', at: 1 } }),
    jewel('x', { settled: { how: 'retired', at: 1 } }),
  ]
  const dismissed = ruleAnywhere(cs, 'w', 'dismissed', 9)
  expect(dismissed.changed).toEqual(true)
  expect(dismissed.next[0]!.settled).toEqual({ how: 'dismissed', at: 9 })
  expect(dismissed.next[0]!.ruled).toBeUndefined()
  const built = ruleAnywhere(cs, 'w', 'built', 9)
  expect(built.next[0]!.settled).toEqual({ how: 'taken', at: 9 })
  expect(built.next[0]!.ruled).toEqual({ how: 'built', at: 9 })
  expect(ruleAnywhere(cs, 't', 'built', 9).next[1]!.ruled).toEqual({ how: 'built', at: 9 })
  expect(ruleAnywhere(cs, 'r', 'dismissed', 9).line).toContain('Already ruled dismissed')
  expect(ruleAnywhere(cs, 'r', 'built', 9)).toMatchObject({ changed: false, line: 'Not changed: Title of r is already ruled dismissed.' })
  expect(ruleAnywhere(cs, 'd', 'dismissed', 9).line).toContain('Already dismissed')
  expect(ruleAnywhere(cs, 'd', 'built', 9).line).toContain('Refused')
  expect(ruleAnywhere(cs, 'x', 'dismissed', 9).line).toContain('Refused')
  expect(ruleAnywhere(cs, 'nope', 'built', 9)).toMatchObject({ changed: false, line: 'No jewel nope in that project.' })
  expect(cs[0]!.settled).toBeUndefined()
})
