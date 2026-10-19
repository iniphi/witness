import { test, expect } from 'claude-code/testing'
import type { Beat } from '../types'
import type { Verdict } from './evidence'
import { TRUE_COLLISION_MS, OVERLAP_MS } from './sonar'
import {
  citationFailure,
  citationNotice,
  citationSignal,
  collisionKey,
  collisionNotice,
  collisionSignal,
  collisionText,
  minutesAgo,
  trueCollisions,
} from './signals'
import { foldRefusal } from './refusal'
import { FIX, asRedSlot, redsSection, redsSummary } from './redlog'

const MIN = 60_000
const T0 = Date.UTC(2026, 9, 14, 12, 0)

const beat = (o: Partial<Beat> = {}): Beat => ({
  format: 'witness-sonar',
  version: 1,
  sessionId: 'peer-2222',
  repo: 'c:/p/alpha',
  root: 'c:/p/alpha',
  name: '504_homelab',
  startedAt: T0 - 60 * MIN,
  beatAt: T0,
  state: 'working',
  goals: [],
  asks: '0/0',
  writes: [],
  ...o,
})
const w = (path: string, at: number) => ({ path, at })
const FILE = 'c:/p/alpha/Notepad.ini'
const ctx = (mine: Array<{ path: string; at: number }>, pods: Beat[]) => ({ mine, myRoot: 'c:/p/alpha', pods, home: null, now: T0 })

const v = (o: Partial<Verdict>): Verdict => ({ ask: 'a', askId: 'k1', ok: false, reason: 'evidence 1 did not check out: x', refs: [], ...o })

test('TRUE_COLLISION_MS is five minutes, inside the thirty-minute overlap window', () => {
  expect(TRUE_COLLISION_MS).toEqual(5 * MIN)
  expect(TRUE_COLLISION_MS).toBeLessThan(OVERLAP_MS)
})

test('a file both pods wrote 4:59 ago is a true collision; 5:01 ago is not', () => {
  const near = trueCollisions(ctx([w(FILE, T0 - (5 * MIN - 1000))], [beat({ writes: [w(FILE, T0 - (5 * MIN - 1000))] })]))
  expect(near).toHaveLength(1)
  expect(near[0]!.peerName).toEqual('504_homelab')
  const far = trueCollisions(ctx([w(FILE, T0 - (5 * MIN + 1000))], [beat({ writes: [w(FILE, T0 - (5 * MIN + 1000))] })]))
  expect(far).toEqual([])
})

test('both writes must be inside five minutes: one old write makes it an ordinary overlap only', () => {
  const theirsOld = trueCollisions(ctx([w(FILE, T0 - MIN)], [beat({ writes: [w(FILE, T0 - 10 * MIN)] })]))
  const mineOld = trueCollisions(ctx([w(FILE, T0 - 10 * MIN)], [beat({ writes: [w(FILE, T0 - MIN)] })]))
  expect(theirsOld).toEqual([])
  expect(mineOld).toEqual([])
})

test('only files collide: a Notion page or a table both pods wrote never does', () => {
  const page = 'a'.repeat(32)
  const none = trueCollisions(ctx([], [beat({ notion: [w(page, T0)], tables: [w('workspace.t', T0)], writes: [] })]))
  expect(none).toEqual([])
})

test('a file outside any shared place is not a collision, and one is kept per path and peer', () => {
  expect(trueCollisions(ctx([w('c:/elsewhere/x.txt', T0)], [beat({ writes: [w('c:/elsewhere/x.txt', T0)] })]))).toEqual([])
  const two = trueCollisions(ctx([w(FILE, T0 - 2 * MIN), w(FILE, T0)], [beat({ writes: [w(FILE, T0 - MIN)] })]))
  expect(two).toHaveLength(1)
})

test('the collision reads: short path, peer, minutes ago since the peer wrote', () => {
  const c = trueCollisions(ctx([w(FILE, T0)], [beat({ writes: [w(FILE, T0 - 2 * MIN)] })]))[0]!
  expect(collisionText(c, T0)).toEqual('alpha/Notepad.ini - 504_homelab 2 min ago')
})

test('minutesAgo floors and never reads negative', () => {
  expect(minutesAgo(30_000)).toEqual('under a minute ago')
  expect(minutesAgo(2 * MIN + 59_000)).toEqual('2 min ago')
  expect(minutesAgo(-5)).toEqual('under a minute ago')
})

test('a collision folds once per burst and the bubble counts it', () => {
  const c = trueCollisions(ctx([w(FILE, T0)], [beat({ writes: [w(FILE, T0)] })]))[0]!
  const first = collisionSignal(c, T0, 'c1', 90_000)
  expect(collisionNotice(first).header).toEqual('COLLISION')
  const second = foldRefusal(first, collisionSignal(c, T0 + 5000, 'c2', 90_000), T0 + 5000)
  expect(second.at).toEqual(T0)
  expect(collisionNotice(second).header).toEqual('COLLISION x2')
  expect(collisionKey(c).kind).toEqual('file')
})

test('citationFailure: a cited ask that did not verify is a failure; all-verified and a valid drop are not', () => {
  expect(citationFailure([v({})])).toEqual('evidence 1 did not check out: x')
  expect(citationFailure([v({ ok: true, reason: 'witnessed', refs: ['t1'] })])).toBeNull()
  expect(citationFailure([v({ ok: true, reason: 'called off by Bradley', refs: ['user@1'] })])).toBeNull()
  expect(citationFailure([])).toBeNull()
})

test('citationFailure leaves out an unmatched ask and an item with no evidence at all; names the first failure', () => {
  expect(citationFailure([v({ askId: null, reason: 'no single live ask matches that' })])).toBeNull()
  expect(citationFailure([v({ reason: 'no evidence cited' })])).toBeNull()
  expect(citationFailure([v({ ok: true, reason: 'witnessed' }), v({ reason: 'first bad' }), v({ reason: 'second bad' })])).toEqual('first bad')
  expect(citationFailure([v({ reason: 'a drop needs Bradley\'s own words calling the ask off (source user)' })])).toContain('a drop needs')
})

test('the citation bubble says CITATION FAILED and counts a burst', () => {
  const a = citationSignal('evidence 1 did not check out: no call had that', T0, 'c1', 90_000)
  expect(citationNotice(a)).toEqual({ header: 'CITATION FAILED', text: 'evidence 1 did not check out: no call had that' })
  const b = foldRefusal(a, citationSignal('again', T0 + 1000, 'c2', 90_000), T0 + 1000)
  expect(citationNotice(b).header).toEqual('CITATION FAILED x2')
})

test('the red log knows both channels and their fix text', () => {
  const ev = (channel: string) => ({ id: `${channel}1`, at: T0, channel, level: 'red', why: 'w', fix: 'f' })
  const slot = asRedSlot({ v: 1, sessionId: 's1', savedAt: T0, events: [ev('citation'), ev('collision'), ev('nonsense')] })
  expect(slot?.events.map((e) => e.channel)).toEqual(['citation', 'collision'])
  expect(redsSummary(slot!.events)).toContain('citation 1 (1 red), collision 1 (1 red)')
  expect(redsSection(slot!.events).join('\n')).toContain('collision:')
  expect(FIX.citation).toContain('cite words from that output, not from its input')
  expect(FIX.collision).toContain('git commit -- <paths>')
})
