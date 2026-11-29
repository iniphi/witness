import { test, expect, mock } from 'claude-code/testing'

// witness 1.19, lines 4 and 5, through the hooks module against a fake engine: a barnacle stored
// before 1.19 (a tool-only key) survives the recurrence pass, is scrubbed and regrows from new-form
// friction; weather never regrows a scrubbed barnacle. The live look after /reload-plugins is owed.

const SQL = 'mcp__claude_ai_Supabase__execute_sql'
const CHROME = 'mcp__claude-in-chrome__computer'
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: true } as const
const ONE_DAY = 86_400_000
const E42703 = 'ERROR:  42703: column "to_agent" does not exist'

function engine(on: any, store: Map<string, unknown>, model: string): any {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('model.complete', () => ({ value: { isAnswered: true, text: model } }))
  on('store.get', (_$: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_$: any, e: any) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('settings.read', () => ({ value: { prefersReducedMotion: true } }))
  on('ui.render', () => ({ type: 'engine', ref: 0 }))
  on('ui.open', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: false }))
  return clock
}

async function scrubFromPane($: any, key: string): Promise<void> {
  const pane = await $.ui.mount({
    plugin: 'witness',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'witness-barnacles',
    props: { title: 'Barnacles', isFocused: true, bodyColumns: 100, placement: 'dock', scroll: { bodyRows: 20 } },
  } as any)
  await $.ui.press({ plugin: 'witness', key: `scrub-${key}` } as any)
  await pane.unmount()
}

test('a legacy tool-only barnacle survives the pass on new-form friction, scrubs, and regrows with its words (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const words = 'execute_sql keeps naming a missing column.'
  const store = new Map<string, unknown>([
    ['barnacles:c:/work/proj', [{ key: SQL, text: words, spoken: true }]],
    [
      'friction:c:/work/proj',
      [
        { kind: 'tool-failure', key: `${SQL}|42703`, at: 10 - ONE_DAY, detail: 'failed: 42703: x' },
        { kind: 'cancelled-write', key: `${SQL}|dialog-cancel`, at: 10, detail: 'write cancelled at the prompt' },
      ],
    ],
  ])
  const clock = engine(on, store, JSON.stringify({ barnacles: [{ key: SQL, text: words }] }))
  on('tool.call', { tool: SQL }, () => ({ result: { rows: [] }, text: E42703, isError: true }))
  await $.session.start(START)
  await clock.advance(1)
  // Two classes on two days under the legacy key: the pass keeps it.
  expect(store.get('barnacles:c:/work/proj')).toEqual([{ key: SQL, text: words, spoken: true }])
  await scrubFromPane($, SQL)
  expect(store.get('barnacles:c:/work/proj')).toEqual([])
  expect(Object.keys(store.get('scrubbed:c:/work/proj') as object)).toEqual([SQL])
  // New friction of the new form regrows the legacy barnacle at once, its scrub lifted.
  await clock.advance(1_000)
  await $.tool.call({ tool: SQL, query: 'select to_agent from x' } as any)
  expect(store.get('barnacles:c:/work/proj')).toEqual([{ key: SQL, text: words, spoken: false }])
  expect(store.get('scrubbed:c:/work/proj')).toEqual({})
})

test('weather never regrows a scrubbed barnacle, in any of its five classes; a real failure still does (1.19)', { timeoutMs: 30_000 }, async ($, on) => {
  const words = 'The browser tool keeps failing.'
  const store = new Map<string, unknown>([
    ['barnacles:c:/work/proj', [{ key: CHROME, text: words, spoken: true }]],
    [
      'friction:c:/work/proj',
      [
        { kind: 'tool-failure', key: `${CHROME}|not-found`, at: 10 - ONE_DAY, detail: 'failed: not found' },
        { kind: 'tool-failure', key: `${CHROME}|not-found`, at: 10, detail: 'failed: not found' },
      ],
    ],
  ])
  const clock = engine(on, store, JSON.stringify({ barnacles: [{ key: CHROME, text: words }] }))
  let reply = ''
  on('tool.call', { tool: CHROME }, () => ({ result: { ok: false }, text: reply, isError: true }))
  await $.session.start(START)
  await clock.advance(1)
  await scrubFromPane($, CHROME)
  expect(store.get('barnacles:c:/work/proj')).toEqual([])
  const weather = [
    'Screenshot failed: CDP command Page.captureScreenshot timed out after 30000ms',
    'Execution context was destroyed, most likely because of a navigation. The page navigated away.',
    'Target page, context or browser has been closed',
    'Tab 1842 is not in the MCP tab group.',
    'Request failed: Cloudflare 522 Connection timed out',
  ]
  for (const text of weather) {
    reply = text
    await clock.advance(1_000)
    await $.tool.call({ tool: CHROME, action: 'screenshot' } as any)
    expect(store.get('barnacles:c:/work/proj')).toEqual([])
    expect(Object.keys(store.get('scrubbed:c:/work/proj') as object)).toEqual([CHROME])
  }
  // The control: the same tool failing for a reason of its own regrows it.
  reply = 'Element not found: #go'
  await clock.advance(1_000)
  await $.tool.call({ tool: CHROME, action: 'click' } as any)
  expect(store.get('barnacles:c:/work/proj')).toEqual([{ key: CHROME, text: words, spoken: false }])
})
