import { test, expect, mock } from 'claude-code/testing'
import { LAMP_MS } from './blush'

// witness 1.19, acceptance line 8 through the engine: the fourth answer of a long AskUserQuestion
// dialog confirms an ask through the real confirm tool, and a wrong answer still does not.

const DAY = Date.UTC(2026, 9, 14, 12, 0)
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: true } as const
const ASK = { id: 'a1', text: 'Choose the review surface', source: 'ask', state: 'open', claimId: null, at: 1 }
const QUESTIONS = [
  'Which database should the nightly mirror write to first?',
  'Should the walker keep or drop the duplicate pages it finds?',
  'How many sessions may run at once on the laptop during a build day?',
  'Which surface should carry the morning review page this week?',
]
const ANSWERS = ['Beta store', 'Keep every duplicate', 'Three at most', 'The conversation surface']

const dialogInput = (): Record<string, unknown> => ({
  tool: 'AskUserQuestion',
  questions: QUESTIONS.map(q => ({
    question: q,
    header: 'Choice',
    multiSelect: false,
    options: ['Alpha store', 'Beta store', 'Gamma store'].map(label => ({ label, description: `An option described at length. ${'detail '.repeat(60)}` })),
  })),
})

function world(on: any): any {
  const store = new Map<string, unknown>([['carry:c:/work/proj', [ASK]]])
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
  return clock
}

const confirm = ($: any, command: string, excerpt: string): Promise<any> =>
  $.tool.call({
    tool: 'mcp__witness__confirm',
    items: [{ ask: 'Choose the review surface', evidence: [{ source: 'call', command, excerpt }] }],
  } as any)

test('the fourth answer of a long dialog confirms an ask through the confirm tool', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on)
  await $.session.start(START)
  await clock.advance(LAMP_MS)
  await $.tool.call(dialogInput() as any)
  const r: any = await confirm($, QUESTIONS[3]!, 'the conversation surface')
  expect(String(r.result)).toContain('WITNESSED - Choose the review surface: witnessed')
})

test('a wrong answer cited against the fourth question does not confirm', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = world(on)
  await $.session.start(START)
  await clock.advance(LAMP_MS)
  await $.tool.call(dialogInput() as any)
  const otherLabel: any = await confirm($, QUESTIONS[3]!, 'Gamma store')
  expect(String(otherLabel.result)).toContain('NOT WITNESSED')
  const otherQuestion: any = await confirm($, QUESTIONS[3]!, 'Keep every duplicate')
  expect(String(otherQuestion.result)).toContain('NOT WITNESSED')
  const third: any = await confirm($, QUESTIONS[2]!, 'Three at most')
  expect(String(third.result)).toContain('WITNESSED - Choose the review surface: witnessed')
})
