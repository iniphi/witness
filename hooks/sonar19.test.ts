import { test, expect } from 'claude-code/testing'
import { BEAT_MS, LIVE_MS, SLOW_BEAT_MS, beatEvery, companions, livePods, makeBeat, parseBeat, beatFile } from './sonar'
import type { Beat } from '../types'

// witness 1.19, acceptance line 9: the slow heartbeat. Pure parts: the rate, who counts as company,
// and how long a slow beat stays live.

const NOW = Date.UTC(2026, 10, 1, 12, 0)

function beat(over: Partial<Beat> & { sessionId: string }): Beat {
  return {
    format: 'witness-sonar',
    version: 1,
    repo: 'c:/work/proj',
    root: 'c:/work/proj',
    name: 'proj',
    startedAt: NOW - 600_000,
    beatAt: NOW,
    state: 'idle',
    goals: [],
    asks: '0/0',
    writes: [],
    ...over,
  }
}

test('the slow rate is five minutes and the live rate stays thirty seconds', () => {
  expect(SLOW_BEAT_MS).toBe(300_000)
  expect(BEAT_MS).toBe(30_000)
})

test('beatEvery: BEAT_MS with any company, SLOW_BEAT_MS alone', () => {
  expect(beatEvery(0)).toBe(SLOW_BEAT_MS)
  expect(beatEvery(1)).toBe(BEAT_MS)
  expect(beatEvery(4)).toBe(BEAT_MS)
})

test('companions: same root counts; another repository, an older root spelling and the pod itself do not', () => {
  const mine = beat({ sessionId: 'me' })
  const same = beat({ sessionId: 'a', root: 'C:/Work/Proj/' })
  const other = beat({ sessionId: 'b', root: 'c:/work/other', repo: 'c:/work/other' })
  const none = beat({ sessionId: 'c', root: null, repo: 'c:/work/proj' })
  const got = companions([mine, same, other, none], 'me', 'c:/work/proj')
  expect(got.map((b) => b.sessionId)).toEqual(['a'])
})

test('companions: with no root of its own a pod is company only to a pod in the same folder with no root', () => {
  const sameFolder = beat({ sessionId: 'a', root: null, repo: 'c:/scratch/x' })
  const otherFolder = beat({ sessionId: 'b', root: null, repo: 'c:/scratch/y' })
  const rooted = beat({ sessionId: 'c', root: 'c:/scratch/x', repo: 'c:/scratch/x' })
  expect(companions([sameFolder, otherFolder, rooted], 'me', null, 'C:/Scratch/X').map((b) => b.sessionId)).toEqual(['a'])
  // nothing to compare against: nobody is company
  expect(companions([sameFolder, otherFolder], 'me', null)).toEqual([])
})

test('a slow beat is live for LIVE_MS plus the gap it leaves between writes; an older beat without everyMs is unchanged', () => {
  const slow = beat({ sessionId: 'slow', everyMs: SLOW_BEAT_MS, beatAt: NOW - (LIVE_MS + SLOW_BEAT_MS - BEAT_MS) })
  const slowGone = beat({ sessionId: 'slow2', everyMs: SLOW_BEAT_MS, beatAt: NOW - (LIVE_MS + SLOW_BEAT_MS - BEAT_MS) - 1 })
  const fast = beat({ sessionId: 'fast', everyMs: BEAT_MS, beatAt: NOW - LIVE_MS })
  const fastGone = beat({ sessionId: 'fast2', everyMs: BEAT_MS, beatAt: NOW - LIVE_MS - 1 })
  const old = beat({ sessionId: 'old', beatAt: NOW - LIVE_MS })
  const oldGone = beat({ sessionId: 'old2', beatAt: NOW - LIVE_MS - 1 })
  const ids = livePods([slow, slowGone, fast, fastGone, old, oldGone], { now: NOW, self: 'me' }).map((b) => b.sessionId).sort()
  expect(ids).toEqual(['fast', 'old', 'slow'])
})

test('everyMs round-trips through makeBeat and parseBeat; a forged one is dropped or clamped', () => {
  const made = makeBeat({ sessionId: 's1', cwd: 'C:/work/proj', root: 'C:/work/proj', startedAt: NOW, now: NOW, state: 'idle', goals: [], asks: '0/0', writes: [], everyMs: SLOW_BEAT_MS })
  expect(made.everyMs).toBe(SLOW_BEAT_MS)
  expect(parseBeat(beatFile(made))?.everyMs).toBe(SLOW_BEAT_MS)
  const without = makeBeat({ sessionId: 's1', cwd: 'C:/work/proj', root: null, startedAt: NOW, now: NOW, state: 'idle', goals: [], asks: '0/0', writes: [] })
  expect('everyMs' in without).toBe(false)
  expect(parseBeat(beatFile(without))?.everyMs).toBeUndefined()
  const huge = parseBeat(JSON.stringify({ ...made, everyMs: 99_999_999_999 }))
  expect(huge?.everyMs).toBe(SLOW_BEAT_MS)
  expect(parseBeat(JSON.stringify({ ...made, everyMs: 'fast' }))?.everyMs).toBeUndefined()
  expect(parseBeat(JSON.stringify({ ...made, everyMs: -5 }))?.everyMs).toBeUndefined()
})
