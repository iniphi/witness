import { test, expect, mock } from 'claude-code/testing'
import { BEAT_MS, SLOW_BEAT_MS } from './sonar'

// witness 1.19, acceptance line 9: the slow heartbeat, through the hooks module. Alone, the pod
// listens every 30 s but writes its beat every 5 minutes; with a companion in its repository it
// writes every tick; once the companion is gone it slows again. /pods and /hand keep working.
// Plugin tests fake the engine and its clock: two real sessions beating at the real rates is a
// live look owed after /reload-plugins.

const DAY = Date.UTC(2026, 10, 1, 12, 0)
const START = { cwd: 'C:/work/proj', surface: 'terminal', isInteractive: true } as const
const SONAR = 'c:/home/u/.claude/state/witness-sonar'
const TODAY = '2026-11-01'
const MINE = `${SONAR}/${TODAY}/me-111111.json`
const PEER = `${SONAR}/${TODAY}/peer-222222.json`
const MIN = 60_000

const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase().replace(/^.*?\/(?=[a-z]:\/)/, '')

type Counter = { writes: number[] }

function world(on: any, files: Map<string, string>, count: Counter, sent: string[]): any {
  const clock = mock.clock(on, { now: DAY })
  const store = new Map<string, unknown>()
  on('store.get', (_$: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_$: any, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_$: any, e: any) => (store.delete(e.key), { value: undefined }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  mock.env(on, { USERPROFILE: 'C:\\Home\\u' })
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'me-111111' }))
  on('session.usage', () => ({ value: { startedAt: DAY } }))
  on('session.repo', () => ({ value: { root: 'C:/work/proj', remote: null, internal: false, name: null } }))
  on('session.send', (_$: any, e: any) => {
    sent.push(String(e.text))
    return { isDelivered: false, reason: 'test: not delivered' }
  })
  on('command.register', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }))
  on('settings.read', () => ({ value: { prefersReducedMotion: true } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('ui.render', () => ({ type: 'engine', ref: 0 }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.open', () => ({ value: undefined }))
  on('fs.exists', (_$: any, e: any) => ({ value: files.has(norm(e.path)) }))
  on('fs.read', (_$: any, e: any) => {
    const text = files.get(norm(e.path))
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  on('fs.write', (_$: any, e: any) => {
    const path = norm(e.path)
    if (path === MINE) count.writes.push(JSON.parse(String(e.text)).beatAt)
    files.set(path, String(e.text))
    return { value: undefined }
  })
  on('fs.list', (_$: any, e: any) => {
    const dir = `${norm(e.path).replace(/\/+$/, '')}/`
    const names = [...files.keys()].filter(k => k.startsWith(dir)).map(k => k.slice(dir.length))
    return { value: [...new Set(names.map(n => n.split('/')[0]!))].map(name => ({ name, kind: names.includes(name) ? 'file' : 'dir', size: 1, mtimeMs: 0, isLink: false })) }
  })
  on('model.complete', () => ({ value: { isAnswered: true, text: '{"asks": [], "builds": []}' } }))
  return clock
}

function peerBeat(files: Map<string, string>, at: number, over: Record<string, unknown> = {}): void {
  files.set(
    PEER,
    JSON.stringify({
      format: 'witness-sonar',
      version: 1,
      sessionId: 'peer-222222',
      repo: 'c:/work/proj',
      root: 'c:/work/proj',
      name: '504_homelab',
      startedAt: at - 60_000,
      beatAt: at,
      state: 'idle',
      goals: [],
      asks: '0/1',
      writes: [],
      ...over,
    }),
  )
}

const since = (c: Counter, from: number): number => c.writes.filter(t => t >= from).length

test('alone, ten minutes of 30 s ticks write about three beats, not twenty', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  const count: Counter = { writes: [] }
  const clock = world(on, files, count, [])
  await $.session.start(START)
  await clock.advance(1)
  expect(count.writes.length).toBe(1)
  expect(JSON.parse(files.get(MINE)!).everyMs).toBe(SLOW_BEAT_MS)
  for (let i = 0; i < 20; i++) await clock.advance(BEAT_MS)
  expect(count.writes.length).toBeGreaterThanOrEqual(2)
  expect(count.writes.length).toBeLessThanOrEqual(4)
})

test('a companion seen by a sweep brings the next write at once, then a beat every tick', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  const count: Counter = { writes: [] }
  const clock = world(on, files, count, [])
  await $.session.start(START)
  await clock.advance(1)
  for (let i = 0; i < 4; i++) await clock.advance(BEAT_MS)
  const aloneWrites = count.writes.length
  expect(aloneWrites).toBe(1)
  let t = DAY + 1 + 4 * BEAT_MS
  peerBeat(files, t)
  await clock.advance(BEAT_MS)
  t += BEAT_MS
  expect(count.writes.length).toBe(aloneWrites + 1)
  expect(JSON.parse(files.get(MINE)!).everyMs).toBe(BEAT_MS)
  for (let i = 0; i < 4; i++) {
    peerBeat(files, t)
    await clock.advance(BEAT_MS)
    t += BEAT_MS
  }
  expect(count.writes.length).toBe(aloneWrites + 1 + 4)
})

test('a peer in another repository is not company: the pod stays slow', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  const count: Counter = { writes: [] }
  const clock = world(on, files, count, [])
  await $.session.start(START)
  await clock.advance(1)
  let t = DAY + 1
  for (let i = 0; i < 6; i++) {
    peerBeat(files, t, { root: 'c:/work/elsewhere', repo: 'c:/work/elsewhere' })
    await clock.advance(BEAT_MS)
    t += BEAT_MS
  }
  expect(count.writes.length).toBe(1)
})

test('once the companion has aged out the pod is slow again, and /pods and /hand work throughout', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  const count: Counter = { writes: [] }
  const sent: string[] = []
  const clock = world(on, files, count, sent)
  await $.session.start(START)
  await clock.advance(1)
  let t = DAY + 1
  // Alone and slow: a peer arrives (its beat is fresh), is seen, and the pod speeds up.
  peerBeat(files, t, { everyMs: BEAT_MS })
  await clock.advance(BEAT_MS)
  t += BEAT_MS
  const pods: any = await $.command.run({ command: 'pods', args: '' } as any)
  expect(String(pods.text)).toContain('1 other live pod')
  // The peer beats a few more times at 30 s.
  for (let i = 0; i < 3; i++) {
    peerBeat(files, t, { everyMs: BEAT_MS })
    await clock.advance(BEAT_MS)
    t += BEAT_MS
  }
  const fastEnd = count.writes.length
  // /hand to the peer still leaves a file (the fake send is refused) while the pod is fast ...
  const hand: any = await $.command.run({ command: 'hand', args: '504_homelab do the thing', origin: { kind: 'composer' } } as any)
  expect(String(hand.text)).toContain('left as a file')
  expect([...files.keys()].some(k => k.includes('/hands/peer-222222/'))).toBe(true)
  // ... then the peer stops beating. Its last beat is two minutes old at most before it ages out.
  const lastPeer = t - BEAT_MS
  const mark = count.writes.length
  while (t - lastPeer <= 3 * MIN) {
    await clock.advance(BEAT_MS)
    t += BEAT_MS
  }
  // Gone: the first tick that found none declared a slow beat; /pods reads no pod.
  expect(JSON.parse(files.get(MINE)!).everyMs).toBe(SLOW_BEAT_MS)
  const gone: any = await $.command.run({ command: 'pods', args: '' } as any)
  expect(String(gone.text)).toContain('0 other live pods')
  expect(count.writes.length).toBeGreaterThan(fastEnd)
  // From here on, ten more minutes of ticks write two or three beats, not twenty.
  const settled = count.writes.length
  const from = DAY + (t - DAY)
  for (let i = 0; i < 20; i++) await clock.advance(BEAT_MS)
  expect(since(count, from)).toBeGreaterThanOrEqual(1)
  expect(count.writes.length - settled).toBeLessThanOrEqual(3)
  expect(count.writes.length - mark).toBeGreaterThan(0)
  // /hand to a pod that has gone says so, and /pods still answers while slow.
  const late: any = await $.command.run({ command: 'hand', args: '504_homelab again', origin: { kind: 'composer' } } as any)
  expect(String(late.text)).toContain('No live pod')
})

test('a slow peer is still seen between its own beats', { timeoutMs: 30_000, options: { sonar: 'on' } }, async ($, on) => {
  const files = new Map<string, string>()
  const count: Counter = { writes: [] }
  const clock = world(on, files, count, [])
  await $.session.start(START)
  await clock.advance(1)
  // The peer wrote one slow beat three minutes ago: past LIVE_MS, inside its own interval.
  peerBeat(files, DAY + 1 - 3 * MIN, { everyMs: SLOW_BEAT_MS })
  await clock.advance(BEAT_MS)
  const view: any = await $.command.run({ command: 'pods', args: '' } as any)
  expect(String(view.text)).toContain('1 other live pod')
  expect(JSON.parse(files.get(MINE)!).everyMs).toBe(BEAT_MS)
})
