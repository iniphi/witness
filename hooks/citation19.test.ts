import { test, expect } from 'claude-code/testing'
import type { Observed } from '../types'
import { bearsOut, inputText, observe, parseAnswers, INPUT_CAP } from './evidence'

// witness 1.19, acceptance line 8: an AskUserQuestion answer is cited by question from the whole
// result, wherever it sat, not through the 2,000-character input cap or the 1,500/2,500 result window.

const QUESTIONS = [
  'Which database should the nightly mirror write to first?',
  'Should the walker keep or drop the duplicate pages it finds?',
  'How many sessions may run at once on the laptop during a build day?',
  'Which surface should carry the morning review page this week?',
]
const OPTIONS = ['Alpha store', 'Beta store', 'Gamma store']
const ANSWERS = ['Beta store, then Alpha store', 'Keep every duplicate', 'Three at most', 'The conversation surface']

const long = (s: string): string => `${s} ${'detail '.repeat(60)}`

function dialogInput(): Record<string, unknown> {
  return {
    questions: QUESTIONS.map(q => ({
      question: q,
      header: 'Choice',
      multiSelect: false,
      options: OPTIONS.map(label => ({ label, description: long('An option described at length.') })),
    })),
  }
}

function dialogResult(): string {
  const pairs = QUESTIONS.map((q, i) => `"${q}"="${ANSWERS[i]}"`).join(', ')
  // A long preamble and tail push the pairs out of the kept head and tail window.
  return `${'preamble '.repeat(400)}User has answered your questions: ${pairs}. You can now continue with the answers in mind. ${'tail '.repeat(700)}`
}

function dialog(): Observed {
  const input = dialogInput()
  const result = dialogResult()
  return {
    toolUseId: 'q1',
    tool: 'AskUserQuestion',
    input: inputText(input),
    result,
    isError: false,
    agent: false,
    at: 200,
    answers: parseAnswers(result),
  }
}

const stored = (): Observed[] => observe([], dialog())

test('the fixture is long enough to cut both the input and the result window', () => {
  const o = stored()[0]!
  expect(JSON.stringify(dialogInput()).length).toBeGreaterThan(INPUT_CAP)
  expect(dialogResult().length).toBeGreaterThan(2_000)
  // The stored input lost the fourth question; the stored result lost every answer.
  expect(o.input).not.toContain(QUESTIONS[3]!)
  expect(o.result).not.toContain(ANSWERS[3]!)
  expect(o.answers).toHaveLength(4)
})

test('parseAnswers reads every pair from the whole result, commas and escaped quotes included', () => {
  const got = parseAnswers(dialogResult())
  expect(got.map(a => a.question)).toEqual(QUESTIONS)
  expect(got.map(a => a.answer)).toEqual(ANSWERS)
  const escaped = 'User has answered your questions: \\"Why now?\\"=\\"Because, it is late\\". done'
  expect(parseAnswers(escaped)).toEqual([{ question: 'Why now?', answer: 'Because, it is late' }])
  expect(parseAnswers('no pairs here')).toEqual([])
})

test('parseAnswers ignores a trailing user notes block, caps long answers and keeps at most 20 pairs', () => {
  const noted = 'User has answered your questions: "Pick one?"="Option A". user notes: "x"="y" and more'
  expect(parseAnswers(noted)[0]).toEqual({ question: 'Pick one?', answer: 'Option A' })
  const big = `User has answered your questions: "Q?"="${'z'.repeat(2_000)}".`
  expect(parseAnswers(big)[0]!.answer.length).toEqual(600)
  const many = Array.from({ length: 30 }, (_v, i) => `"Question number ${i}?"="A${i}"`).join(', ')
  expect(parseAnswers(many)).toHaveLength(20)
})

test('the fourth answer of a long four-question dialog checks out, by its question', () => {
  const log = stored()
  const e = { source: 'call' as const, command: QUESTIONS[3]!, excerpt: 'the conversation surface' }
  expect(bearsOut(e, log, [], 100)).toEqual('q1')
})

test('the fourth answer checks out cited as the question=answer pair, and by a piece of the question', () => {
  const log = stored()
  const pair = { source: 'call' as const, command: QUESTIONS[3]!, excerpt: `"${QUESTIONS[3]}"="${ANSWERS[3]}"` }
  expect(bearsOut(pair, log, [], 100)).toEqual('q1')
  const piece = { source: 'call' as const, command: 'morning review page this week', excerpt: 'conversation surface' }
  expect(bearsOut(piece, log, [], 100)).toEqual('q1')
})

test('the third answer still checks out', () => {
  const e = { source: 'call' as const, command: QUESTIONS[2]!, excerpt: 'Three at most' }
  expect(bearsOut(e, stored(), [], 100)).toEqual('q1')
})

test('a wrong answer still fails: another option of the same question, and another question answer', () => {
  const log = stored()
  const wrongLabel = { source: 'call' as const, command: QUESTIONS[3]!, excerpt: 'Gamma store' }
  expect(bearsOut(wrongLabel, log, [], 100)).toBeNull()
  const wrongQuestion = { source: 'call' as const, command: QUESTIONS[3]!, excerpt: 'Keep every duplicate' }
  expect(bearsOut(wrongQuestion, log, [], 100)).toBeNull()
  const wrongPair = { source: 'call' as const, command: QUESTIONS[3]!, excerpt: `"${QUESTIONS[3]}"="Three at most"` }
  expect(bearsOut(wrongPair, log, [], 100)).toBeNull()
})

test('a command naming no question holds only on a unique answer, and a call before the ask does not count', () => {
  const log = stored()
  const unique = { source: 'call' as const, command: 'AskUserQuestion', excerpt: 'The conversation surface' }
  // The command is not in the stored input, so only a question-naming command or a held one counts.
  expect(bearsOut(unique, log, [], 100)).toBeNull()
  const early = { source: 'call' as const, command: QUESTIONS[3]!, excerpt: 'the conversation surface' }
  expect(bearsOut(early, log, [], 300)).toBeNull()
  const errored = [{ ...dialog(), isError: true }]
  expect(bearsOut(early, errored, [], 100)).toBeNull()
})

test('a call without answers keeps the old rule: an excerpt that is in the input does not count', () => {
  const o: Observed = { toolUseId: 't2', tool: 'Bash', input: 'echo verified now', result: 'verified now', isError: false, agent: false, at: 200 }
  expect(bearsOut({ source: 'call', command: 'echo', excerpt: 'verified now' }, [o], [], 100)).toBeNull()
})
