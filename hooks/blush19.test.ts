import { test, expect } from 'claude-code/testing'
import { effectTablePattern } from './config'
import { ROUTINE_INSERTS, undoOf } from './irreversible'
import type { UndoInput } from './irreversible'

// witness 1.19.0, acceptance line 6: no blush for a push to a repo the metered register marks
// unmetered, none for an INSERT into workspace.router_inbox. Bradley, 2026-11-01, "Quiet routine acts".

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const sql = (query: string, over: Partial<UndoInput> = {}) => undoOf({ tool: SQL, input: { query }, push: null, pitr: false, ...over })
const sh = (command: string, push: string | null, tool = 'Bash') => undoOf({ tool, input: { command }, push, pitr: false })
const FX = effectTablePattern(['router_inbox', 'workspace.other_table'])

test('a plain push to an UNMETERED repo does not blush, in Bash or PowerShell', () => {
  expect(sh('git push', 'UNMETERED')).toBeNull()
  expect(sh('git push origin main', 'UNMETERED')).toBeNull()
  expect(sh('git push -u origin main', 'UNMETERED', 'PowerShell')).toBeNull()
})

test('a push to a METERED repo is still rung 2', () => {
  expect(sh('git push origin main', 'METERED')?.rung).toEqual(2)
})

test('a push whose repo the register cannot classify (UNKNOWN, NO REGISTER, no ticket) is still rung 2', () => {
  for (const word of ['UNKNOWN', 'NO REGISTER', null, '?']) expect(sh('git push', word)?.rung).toEqual(2)
})

test('a force push is rung 3 whatever the verdict, UNMETERED included', () => {
  for (const word of ['UNMETERED', 'METERED', 'UNKNOWN', 'NO REGISTER', null]) {
    for (const c of ['git push --force', 'git push -f origin main', 'git push origin +main']) expect(sh(c, word)?.rung).toEqual(3)
  }
})

test('a chained command takes the worst push: an unmetered plain push beside a force push is rung 3', () => {
  expect(sh('git push && git push --force', 'UNMETERED')?.rung).toEqual(3)
  expect(sh('git status && git push', 'UNMETERED')).toBeNull()
})

test('an INSERT into workspace.router_inbox never blushes, even when effectTables lists router_inbox', () => {
  expect(FX!.test('workspace.router_inbox')).toBe(true)
  for (const q of [
    "insert into workspace.router_inbox (a) values ('x')",
    "INSERT INTO WORKSPACE.ROUTER_INBOX (a) VALUES ('x')",
    'insert into "workspace"."router_inbox" (a) values (1)',
    'insert into router_inbox (a) values (1)',
    "insert into workspace . router_inbox (a) values ('x') returning id",
  ]) {
    expect(sql(q, { effectTables: FX })).toBeNull()
  }
  expect(ROUTINE_INSERTS.test('workspace.router_inbox')).toBe(true)
  expect(ROUTINE_INSERTS.test('workspace.router_inbox_log')).toBe(false)
})

test('an INSERT into another effectTables table is still rung 2', () => {
  const u = sql("insert into workspace.other_table (a) values ('x')", { effectTables: FX })
  expect(u?.rung).toEqual(2)
  expect(u?.what).toEqual('INSERT into workspace.other_table')
})

test('an INSERT into router_inbox beside an INSERT into another effect table still blushes for the other', () => {
  const u = sql("insert into workspace.router_inbox (a) values (1); insert into workspace.other_table (a) values (1)", { effectTables: FX })
  expect(u?.what).toEqual('INSERT into workspace.other_table')
})

test('an unpinned UPDATE or DELETE on workspace.router_inbox still blushes at rung 3', () => {
  expect(sql("update workspace.router_inbox set status = 'x' where status = 'open' returning id")?.rung).toEqual(3)
  expect(sql('update workspace.router_inbox set status = 1')?.rung).toEqual(3)
  expect(sql('delete from workspace.router_inbox')?.rung).toEqual(3)
  expect(sql("delete from workspace.router_inbox where status = 'x' returning id")?.rung).toEqual(3)
})

test('a pinned UPDATE on router_inbox without RETURNING keeps its rung, and with effectTables a pinned one stays rung 2', () => {
  expect(sql("update workspace.router_inbox set status = 'x' where id = 'a'")?.rung).toEqual(3)
  expect(sql("update workspace.router_inbox set status = 'x' where id = 'a' returning id", { effectTables: FX })?.rung).toEqual(2)
})

test('DROP and TRUNCATE on router_inbox keep their rungs', () => {
  expect(sql('drop table workspace.router_inbox')?.rung).toEqual(3)
  expect(sql('truncate workspace.router_inbox')?.rung).toEqual(3)
})
