import { test, expect, mock } from 'claude-code/testing'

// witness 1.19, the jewel minting pass through the hooks module against a fake engine: the
// settings files read for installed guards, and the estate owner's slot. The pure halves are in
// minting19.test.ts. Plugin tests fake the engine, so a live look after /reload-plugins is owed.

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const DAY = Date.UTC(2026, 10, 1, 9, 0)
const MISFIRE = "UPDATE workspace.todo_mirror SET statuss='Done' WHERE id='x' RETURNING id"
const CURED = "UPDATE workspace.todo_mirror SET status='Done' WHERE id='x' RETURNING id"
const E42703 = 'ERROR: 42703: column "statuss" of relation "todo_mirror" does not exist'
const ROWS = '<untrusted-data-1>\n[{"id":"x"}]\n</untrusted-data-1>'
const EPITOPE = '42703|workspace.todo_mirror.statuss'
const SETTINGS = 'c:/home/u/.claude/settings.json'

const GUARD_SETTINGS = JSON.stringify({
  hooks: { PreToolUse: [{ matcher: 'mcp__claude_ai_Supabase__execute_sql', hooks: [{ type: 'command', command: 'python ~/.claude/tools/supabase-sql-columns.py' }] }] },
})
const NO_GUARD_SETTINGS = JSON.stringify({
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'python ~/.claude/tools/something-else.py' }] }] },
})

// Off Windows the engine reads C:/... as relative; see register12.test.ts.
const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase().replace(/^.*?\/(?=[a-z]:\/)/, '')

function world(on: any, files: Map<string, string>, store: Map<string, unknown>, folder = 'C:/work/proj'): any {
  const clock = mock.clock(on, { now: DAY })
  on('store.get', (_$: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_$: any, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_$: any, e: any) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  mock.env(on, { USERPROFILE: 'C:\\Home\\u' })
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'me-111111' }))
  on('session.usage', () => ({ value: { startedAt: DAY, context: { tokens: 52_000, window: 200_000 } } }))
  on('session.repo', () => ({ value: { root: folder, remote: null, internal: false, name: null } }))
  on('command.register', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('settings.read', () => ({ value: { prefersReducedMotion: true } }))
  on('ui.render', () => ({ type: 'engine', ref: 0 }))
  on('ui.open', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('fs.exists', (_$: any, e: any) => ({ value: files.has(norm(e.path)) }))
  on('fs.read', (_$: any, e: any) => {
    const text = files.get(norm(e.path))
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  on('fs.write', (_$: any, e: any) => (files.set(norm(e.path), String(e.text)), { value: undefined }))
  on('fs.list', () => ({ value: [] }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: '{"asks": [], "builds": []}' } }))
  on('tool.call', { tool: SQL }, (_$: any, e: any) =>
    /statuss/.test(e.query) ? { result: [{ type: 'text', text: E42703 }], text: E42703, isError: true } : { result: [{ type: 'text', text: ROWS }], text: ROWS },
  )
  return clock
}

const start = (folder = 'C:/work/proj') => ({ cwd: folder, surface: 'terminal', isInteractive: true }) as const

/** One misfire and its cure in this session. */
async function cureOnce($: any): Promise<void> {
  await $.tool.call({ tool: SQL, query: MISFIRE } as any)
  await $.tool.call({ tool: SQL, query: CURED } as any)
}

/** This project's pair as an earlier session left it (a second session is what memory needs). */
async function oldSessionPair($: any, clock: any, store: Map<string, unknown>, slot = 'repairs:c:/work/proj'): Promise<void> {
  await clock.advance(1)
  await cureOnce($)
  const mine = store.get(slot) as any[]
  expect(mine).toHaveLength(1)
  store.set(slot, [{ ...mine[0], turn: 'old-session:t1' }])
}

const jewels = (store: Map<string, unknown>, slot: string): any[] => ((store.get(slot) as any[]) ?? []).filter((c) => typeof c?.key === 'string')

test('guard installed in the user settings: a 42703 recurring in two sessions mints no pair jewel (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const files = new Map<string, string>([[SETTINGS, GUARD_SETTINGS]])
  const store = new Map<string, unknown>()
  const clock = world(on, files, store)
  await $.session.start(start())
  await oldSessionPair($, clock, store)
  await clock.advance(60_000)
  await cureOnce($)
  // The pair is kept (two now), and nothing is minted for it.
  expect((store.get('repairs:c:/work/proj') as any[]).length).toBe(2)
  expect(jewels(store, 'candidates:c:/work/proj').filter((c) => c.key === `pair:${EPITOPE}`)).toEqual([])
})

test('guard absent from the settings: the same 42703 recurring in two sessions mints its pair jewel (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const files = new Map<string, string>([[SETTINGS, NO_GUARD_SETTINGS]])
  const store = new Map<string, unknown>()
  const clock = world(on, files, store)
  await $.session.start(start())
  await oldSessionPair($, clock, store)
  await clock.advance(60_000)
  await cureOnce($)
  expect(jewels(store, 'candidates:c:/work/proj').filter((c) => c.key === `pair:${EPITOPE}`)).toHaveLength(1)
})

test('no settings file at all reads as no guard: the jewel is minted (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = world(on, new Map(), store)
  await $.session.start(start())
  await oldSessionPair($, clock, store)
  await clock.advance(60_000)
  await cureOnce($)
  expect(jewels(store, 'candidates:c:/work/proj').filter((c) => c.key === `pair:${EPITOPE}`)).toHaveLength(1)
})

test('a new estate jewel is stored in the estate owner slot, not the pod that saw the recurrence (1.19)', { timeoutMs: 30_000, options: { estateOwner: 'tooling' } }, async ($, on) => {
  const store = new Map<string, unknown>([['candidates:c:/work/tooling', []]])
  const clock = world(on, new Map(), store)
  await $.session.start(start())
  await clock.advance(1)
  await cureOnce($)
  const mine = store.get('repairs:c:/work/proj') as any[]
  store.set('repairs:c:/work/other', [{ ...mine[0], turn: 'other-session:t4' }])
  await clock.advance(60_000)
  await cureOnce($)
  const owner = jewels(store, 'candidates:c:/work/tooling').filter((c) => c.key.startsWith('estate:'))
  expect(owner.map((c) => c.key)).toEqual([`estate:${EPITOPE}`])
  expect(jewels(store, 'candidates:c:/work/proj').filter((c) => c.key.startsWith('estate:'))).toEqual([])
  // Proposed once: another cure mints nothing more, in either slot.
  await cureOnce($)
  expect(jewels(store, 'candidates:c:/work/tooling').filter((c) => c.key.startsWith('estate:'))).toHaveLength(1)
  expect(jewels(store, 'candidates:c:/work/proj').filter((c) => c.key.startsWith('estate:'))).toEqual([])
})

test('an estate jewel already stored in another pod stays there and blocks a re-mint (1.19)', { timeoutMs: 30_000, options: { estateOwner: 'tooling' } }, async ($, on) => {
  const old = { key: `estate:${EPITOPE}`, kind: 'hook', title: 'Managed-settings hook: old', why: 'estate-wide', evidence: 'e', at: 1, filed: false }
  const store = new Map<string, unknown>([
    ['candidates:c:/work/tooling', []],
    ['candidates:c:/work/homelab', [old]],
  ])
  const clock = world(on, new Map(), store)
  await $.session.start(start())
  await clock.advance(1)
  await cureOnce($)
  const mine = store.get('repairs:c:/work/proj') as any[]
  store.set('repairs:c:/work/other', [{ ...mine[0], turn: 'other-session:t4' }])
  await clock.advance(60_000)
  await cureOnce($)
  expect(jewels(store, 'candidates:c:/work/homelab')).toEqual([old])
  expect(jewels(store, 'candidates:c:/work/tooling')).toEqual([])
  expect(jewels(store, 'candidates:c:/work/proj').filter((c) => c.key.startsWith('estate:'))).toEqual([])
})

test('when this pod is the estate owner, the estate jewel stays in its own slot (1.19)', { timeoutMs: 30_000, options: { estateOwner: 'tooling' } }, async ($, on) => {
  const store = new Map<string, unknown>()
  const clock = world(on, new Map(), store, 'C:/work/Tooling')
  await $.session.start(start('C:/work/Tooling'))
  await clock.advance(1)
  await cureOnce($)
  const slot = [...store.keys()].find((k) => k.startsWith('repairs:') && /tooling$/i.test(k))!
  const mine = store.get(slot) as any[]
  store.set('repairs:c:/work/other', [{ ...mine[0], turn: 'other-session:t4' }])
  await clock.advance(60_000)
  await cureOnce($)
  const own = slot.replace('repairs:', 'candidates:')
  expect(jewels(store, own).filter((c) => c.key.startsWith('estate:'))).toHaveLength(1)
})
