import { test, expect } from 'claude-code/testing'
import { MARK_MAX, flat, markOf, sedEdits, verdict, writeMarks } from './content'

const FILE = { kind: 'file' as const, target: '/r/a.ts' }

test('markOf takes the longest line the other text does not hold, flattened and cut', () => {
  expect(markOf('a\n  const limit   = 25\nshort', 'const limit = 10')).toBe('const limit = 25')
  expect(markOf('const limit = 10\nnext line here', 'const limit = 10')).toBe('next line here')
  expect(markOf('tiny')).toBeNull()
  expect(markOf('x'.repeat(200))?.length).toBe(MARK_MAX)
})

test('flat undoes JSON-escaped quotes and newlines', () => {
  expect(flat('say \\"Hi\\"\\nThere')).toBe('say "hi" there')
})

test('an Edit is marked with its new text and its old; a pure deletion has no mark', () => {
  const w = [FILE]
  expect(writeMarks('Edit', { old_string: 'const limit = 10', new_string: 'const limit = 25' }, w)).toEqual([
    { fresh: 'const limit = 25', old: 'const limit = 10' },
  ])
  expect(writeMarks('Edit', { old_string: 'keep this line\ndrop this line', new_string: 'keep this line' }, w)).toEqual([undefined])
  expect(writeMarks('Write', { content: 'export const answer = 42' }, w)).toEqual([{ fresh: 'export const answer = 42' }])
  expect(writeMarks('Read', { file_path: '/r/a.ts' }, w)).toEqual([undefined])
})

test('sedEdits reads a literal s command and its files; a backreference or two scripts mark nothing', () => {
  expect(sedEdits("sed -i 's/API_KEY=live/API_KEY=redacted/' .envrc")).toEqual([
    { files: ['.envrc'], mark: { fresh: 'api_key=redacted', old: 'api_key=live' } },
  ])
  expect(sedEdits("sed -i 's|old.path|new/path/here|g' a.txt")[0]?.mark).toEqual({ fresh: 'new/path/here' })
  expect(sedEdits("sed -i 's/\\(x\\)/\\1yyyyyyyy/' a.txt")).toEqual([])
  expect(sedEdits("sed -i -e 's/aaaaaaaa/bbbbbbbb/' -e 's/cccccccc/dddddddd/' a.txt")).toEqual([])
  expect(sedEdits("sed 's/aaaaaaaa/bbbbbbbb/' a.txt")).toEqual([])
})

test('a sed mark goes only to the file writes its files name', () => {
  const writes = [{ kind: 'file' as const, target: '/r/.envrc' }, { kind: 'file' as const, target: '/r/out.txt' }]
  const marks = writeMarks('Bash', { command: "sed -i 's/API_KEY=live/API_KEY=redacted/' .envrc" }, writes)
  expect(marks[0]?.fresh).toBe('api_key=redacted')
  expect(marks[1]).toBeUndefined()
})

test('verdict: shown, contradicted or silent; a test run and an unmarked write are shown', () => {
  const m = { fresh: 'const limit = 25', old: 'const limit = 10' }
  expect(verdict(FILE, 'x\nconst  limit = 25', m)).toBe('shown')
  expect(verdict(FILE, 'const limit = 10', m)).toBe('contradicted')
  expect(verdict(FILE, '', m)).toBe('silent')
  expect(verdict({ kind: 'file', target: '*' }, '', m)).toBe('shown')
  expect(verdict(FILE, '', undefined)).toBe('shown')
})
