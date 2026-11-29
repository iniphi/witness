import { test, expect, mock } from 'claude-code/testing'

// witness 1.19, acceptance line 8 for the triage tools: washed and ruled cite the fourth answer of
// a long AskUserQuestion dialog by its question, and a wrong answer still does not check out.

const DAY = Date.UTC(2026, 10, 1, 12, 0)
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: true } as const
const BETA = 'c:/work/beta'
const CHROME = 'mcp__claude-in-chrome__browser_batch'
const QUESTIONS = [
  'Which database should the nightly mirror write to first?',
  'Should the walker keep or drop the duplicate pages it finds?',
  'How many sessions may run at once on the laptop during a build day?',
  'Wash the beta browser_batch barnacle and rule the beta jewel?',
]
const ANSWERS = ['Beta store', 'Keep every duplicate', 'Three at most', 'Wash it and dismiss the jewel']

const dialog = (): Record<string, unknown> => ({
  tool: 'AskUserQuestion',
  questions: QUESTIONS.map(q => ({
    question: q,
    header: 'Choice',
    multiSelect: false,
    options: ['Wash it and dismiss the jewel', 'Keep it and build the jewel', 'Beta store', 'Keep every duplicate', 'Three at most'].map(label => ({
      label,
      description: `An option described at length. ${'detail '.repeat(40)}`,
    })),
  })),
})

function world(on: any, treating: number): Map<string, unknown> {
  const store = new Map<string, unknown>([
    [`barnacles:${BETA}`, [{ key: CHROME, text: 'browser_batch keeps timing out.', spoken: true, treating }]],
    [`candidates:${BETA}`, [{ key: 'hook:b1', kind: 'hook', title: 'Wait for load before acting', why: 'w', evidence: 'e', at: 1, filed: false }]],
  ])
  mock.clock(on, { now: DAY })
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
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.write', () => ({ value: undefined }))
  on('fs.list', () => ({ value: [] }))
  on('model.complete', () => ({ value: { isAnswered: true, text: '{"asks": [], "builds": []}' } }))
  on('tool.call', { tool: 'AskUserQuestion' }, () => {
    const pairs = QUESTIONS.map((q, i) => `"${q}"="${ANSWERS[i]}"`).join(', ')
    const text = `${'preamble '.repeat(400)}User has answered your questions: ${pairs}. You can now continue. ${'tail '.repeat(700)}`
    return { result: [{ type: 'text', text }], text }
  })
  return store
}

const cite = (excerpt: string) => [{ source: 'call', command: QUESTIONS[3]!, excerpt }]

test('washed takes a barnacle off on the fourth answer of a long dialog, and not on a wrong one (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const store = world(on, DAY - 60_000)
  await $.session.start(START)
  const input = dialog()
  expect(JSON.stringify(input).length).toBeGreaterThan(2_000)
  await $.tool.call(input as any)
  const wrong: any = await $.tool.call({ tool: 'mcp__witness__washed', project: 'beta', key: CHROME, evidence: cite('Keep it and build the jewel') } as any)
  expect(String(wrong.result)).toContain('did not check out')
  expect((store.get(`barnacles:${BETA}`) as any[]).map(b => b.key)).toEqual([CHROME])
  const done: any = await $.tool.call({ tool: 'mcp__witness__washed', project: 'beta', key: CHROME, reason: 'weather', evidence: cite(ANSWERS[3]!) } as any)
  expect(String(done.result)).toContain(`Washed: the barnacle ${CHROME} in beta is off the shell`)
  expect(store.get(`barnacles:${BETA}`) as any[]).toEqual([])
})

test('ruled records a ruling on the fourth answer of a long dialog, and not on a wrong one (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const store = world(on, DAY - 60_000)
  await $.session.start(START)
  await $.tool.call(dialog() as any)
  const wrong: any = await $.tool.call({
    tool: 'mcp__witness__ruled',
    items: [{ project: 'beta', key: 'hook:b1', how: 'dismissed', evidence: cite('Keep it and build the jewel') }],
  } as any)
  expect(String(wrong.result)).toContain('the evidence did not check out')
  expect((store.get(`candidates:${BETA}`) as any[])[0].settled).toBeUndefined()
  const r: any = await $.tool.call({
    tool: 'mcp__witness__ruled',
    items: [{ project: 'beta', key: 'hook:b1', how: 'dismissed', evidence: cite(ANSWERS[3]!) }],
  } as any)
  expect(String(r.result)).toContain('beta: Ruled dismissed: Wait for load before acting')
  expect((store.get(`candidates:${BETA}`) as any[])[0].settled.how).toEqual('dismissed')
})
