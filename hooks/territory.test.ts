import { test, expect } from 'claude-code/testing'
import type { Beat } from '../types'
import { bandPods, overlapText } from './podview'
import { MAX_READS, noteReads, staleReads } from './territory'

const PAGE = '1a2b3c4d5e6f40718293a4b5c6d7e8f9'
const OTHER = 'ffffffffffffffffffffffffffffffff'

const beat = (over: Partial<Beat> = {}): Beat => ({
  format: 'witness-sonar',
  version: 1,
  sessionId: 'peer-1',
  repo: 'c:/w/blog',
  root: 'c:/w/blog',
  name: 'blog',
  startedAt: 0,
  beatAt: 100,
  state: 'idle',
  goals: [],
  asks: '0/0',
  writes: [],
  ...over,
})

test('noteReads keeps each page at its latest read, newest first, Notion pages only, bounded', () => {
  let r = noteReads([], [{ kind: 'notion', target: PAGE }, { kind: 'file', target: '/a.ts' }, { kind: 'notion', target: 'notion:?' }], 10)
  expect(r).toEqual([{ path: PAGE, at: 10 }])
  r = noteReads(r, [{ kind: 'notion', target: OTHER }], 20)
  r = noteReads(r, [{ kind: 'notion', target: PAGE.toUpperCase() }], 30)
  expect(r).toEqual([{ path: PAGE, at: 30 }, { path: OTHER, at: 20 }])
  expect(noteReads(r, [], 40)).toEqual(r)
  let many: ReturnType<typeof noteReads> = []
  for (let i = 0; i < MAX_READS + 5; i++) many = noteReads(many, [{ kind: 'notion', target: i.toString(16).padStart(32, '0') }], i)
  expect(many).toHaveLength(MAX_READS)
})

test('a peer rewriting a page after this pod read it is stale-read; a write before the read is not', () => {
  const pods = [beat({ notion: [{ path: PAGE, at: 50 }] })]
  expect(staleReads({ reads: [{ path: PAGE, at: 40 }], notion: [], pods })).toEqual([
    { path: PAGE, at: 50, readAt: 40, peer: 'peer-1', peerName: 'blog', kind: 'stale-read' },
  ])
  expect(staleReads({ reads: [{ path: PAGE, at: 60 }], notion: [], pods })).toEqual([])
  expect(staleReads({ reads: [{ path: OTHER, at: 10 }], notion: [], pods })).toEqual([])
})

test('this pod rewriting a page a peer read is stale-theirs', () => {
  const pods = [beat({ notionRead: [{ path: PAGE, at: 5 }] })]
  expect(staleReads({ reads: [], notion: [{ path: PAGE, at: 9 }], pods })[0]?.kind).toBe('stale-theirs')
  expect(staleReads({ reads: [], notion: [{ path: PAGE, at: 3 }], pods })).toEqual([])
})

test('a stale read is said with when it was read, and never counted in !K', () => {
  const o = { path: PAGE, at: 50, readAt: 40, peer: 'peer-1', peerName: 'blog', kind: 'stale-read' as const }
  expect(overlapText(o, 40 + 12 * 60_000)).toBe(`blog rewrote Notion page ${PAGE} you read 12m ago: re-read it before working from it`)
  expect(overlapText({ ...o, kind: 'stale-theirs' })).toBe(`you rewrote Notion page ${PAGE} that blog read`)
  expect(bandPods([beat()], [o])).toBe('pods 1')
  expect(bandPods([beat()], [o, { path: '/a.ts', at: 1, peer: 'peer-1', peerName: 'blog' }])).toBe('pods 1 !1')
})
