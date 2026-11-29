// 1.19 freeze: the barnacle key is the tool plus an error class; a legacy tool-only key still matches.
import { test, expect } from 'claude-code/testing'
import { KEY_SEP, frictionKey, isLegacyKey, keyClass, keyMatches, keyTool } from './barnacles'

const SQL = 'mcp__claude_ai_Supabase__execute_sql'

test('frictionKey joins the tool and the class with the separator', () => {
  expect(frictionKey(SQL, '42703')).toBe(`${SQL}${KEY_SEP}42703`)
  expect(keyTool(frictionKey(SQL, 'dialog-cancel'))).toBe(SQL)
  expect(keyClass(frictionKey(SQL, 'dialog-cancel'))).toBe('dialog-cancel')
})

test('a tool-only key is legacy: its tool is itself and it has no class', () => {
  expect(isLegacyKey(SQL)).toBe(true)
  expect(isLegacyKey(frictionKey(SQL, '42703'))).toBe(false)
  expect(keyTool(SQL)).toBe(SQL)
  expect(keyClass(SQL)).toBe(null)
})

test('keyMatches: the same key matches, two classes of one tool do not', () => {
  expect(keyMatches(frictionKey(SQL, '42703'), frictionKey(SQL, '42703'))).toBe(true)
  expect(keyMatches(frictionKey(SQL, '42703'), frictionKey(SQL, 'dialog-cancel'))).toBe(false)
})

test('keyMatches: a legacy barnacle matches every class of its tool and nothing else', () => {
  expect(keyMatches(SQL, frictionKey(SQL, '42703'))).toBe(true)
  expect(keyMatches(SQL, frictionKey(SQL, 'transport'))).toBe(true)
  expect(keyMatches(SQL, SQL)).toBe(true)
  expect(keyMatches(SQL, frictionKey('Bash', 'refused'))).toBe(false)
  // A new-form barnacle never takes a legacy friction of another class for its own.
  expect(keyMatches(frictionKey(SQL, '42703'), SQL)).toBe(false)
})
