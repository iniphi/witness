// The red shell's two newer channels (1.13.0, ruled by Bradley 2026-10-12 from 501_blog's list):
// a failed confirm citation, and a true collision (two live pods wrote the same file within the
// last five minutes). Both copy the refusal's pattern: the whole creature red for 10 s from the
// burst's first event, then the amber rim and the bubble until the next prompt or 90 s; once per
// burst, the bubble counting the rest. They reuse the refusal's state shape and its pure helpers
// (fold, live, red); only what is said and what triggers them is new here. Pure: time is an argument.

import type { Beat, Overlap, PodWrite, Refusal } from '../types'
import { normPath } from './classify'
import type { Verdict } from './evidence'
import { shortTarget } from './immunity'
import { TRUE_COLLISION_MS, sharedPlace } from './sonar'

/** A live signal, in the refusal's shape: `layer` is its channel word, `reason` the bubble's text. */
export type Signal = Refusal

const REASON_MAX = 140
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s)

// ---- signal 1: a citation that did not check out ----

/**
 * The first reason an ask stayed undone because its citation did not verify, or null. An ask that
 * matched nothing, one given no evidence at all, a passed confirm and a drop resting on valid user
 * words light nothing: only evidence that was cited and did not check out.
 */
export function citationFailure(verdicts: readonly Verdict[]): string | null {
  const bad = verdicts.find((v) => !v.ok && v.askId !== null && v.reason !== 'no evidence cited')
  return bad === undefined ? null : cut(squash(bad.reason), REASON_MAX)
}

/** The citation signal, `count` of failures folded into it starting at one. */
export function citationSignal(reason: string, now: number, noticeId: string, ms: number): Signal {
  return { layer: 'citation', reason: cut(squash(reason), REASON_MAX), tool: 'confirm', at: now, until: now + ms, noticeId }
}

/** The bubble for a citation failure; a burst says how many: `CITATION FAILED x2`. */
export function citationNotice(s: Signal): { header: string; text: string } {
  return { header: (s.count ?? 1) > 1 ? `CITATION FAILED x${s.count}` : 'CITATION FAILED', text: s.reason.replace(/[.\s]+$/, '') }
}

// ---- signal 2: a true collision ----

/** One file two live pods both wrote inside TRUE_COLLISION_MS. */
export type Collision = { path: string; peer: string; peerName: string; mineAt: number; theirAt: number }

function newestIn(writes: readonly PodWrite[], floor: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const w of writes) {
    const k = normPath(w.path)
    if (w.at >= floor && w.at > (out.get(k) ?? Number.NEGATIVE_INFINITY)) out.set(k, w.at)
  }
  return out
}

/**
 * Files (never Notion pages or tables) that this pod wrote in the last TRUE_COLLISION_MS and so did
 * another live pod, in a place the two share. One per path and peer, newest first. A file only one
 * of them wrote lately, or one written between five and thirty minutes ago, is an ordinary overlap.
 */
export function trueCollisions(o: {
  mine: readonly PodWrite[]
  myRoot: string | null
  pods: readonly Beat[]
  home: string | null
  now: number
}): Collision[] {
  const floor = o.now - TRUE_COLLISION_MS
  const mine = newestIn(o.mine, floor)
  const found: Collision[] = []
  for (const pod of o.pods) {
    const theirs = newestIn(pod.writes, floor)
    for (const m of o.mine) {
      const key = normPath(m.path)
      const mineAt = mine.get(key)
      const theirAt = theirs.get(key)
      if (mineAt === undefined || theirAt === undefined || !sharedPlace(m.path, [o.myRoot, pod.root], o.home)) continue
      if (found.some((c) => normPath(c.path) === key && c.peer === pod.sessionId)) continue
      found.push({ path: m.path, peer: pod.sessionId, peerName: pod.name, mineAt, theirAt })
    }
  }
  return found.sort((a, b) => Math.max(b.mineAt, b.theirAt) - Math.max(a.mineAt, a.theirAt))
}

/** A collision as an Overlap, so `freshOverlaps` announces each (path, peer) once. */
export const collisionKey = (c: Collision): Overlap => ({ path: c.path, peer: c.peer, peerName: c.peerName, at: Math.max(c.mineAt, c.theirAt), kind: 'file' })

/** `2 min ago`; under a minute reads `under a minute ago`. */
export function minutesAgo(ms: number): string {
  const m = Math.floor((Number.isFinite(ms) ? Math.max(0, ms) : 0) / 60_000)
  return m < 1 ? 'under a minute ago' : `${m} min ago`
}

/** `Notepad.ini - 504_homelab 2 min ago`: the file, the peer and how long ago the peer wrote it. */
export function collisionText(c: Collision, now: number): string {
  return `${shortTarget(c.path)} - ${c.peerName} ${minutesAgo(now - c.theirAt)}`
}

/** The collision signal for the burst's first (newest) collision. */
export function collisionSignal(c: Collision, now: number, noticeId: string, ms: number): Signal {
  return { layer: 'collision', reason: cut(collisionText(c, now), REASON_MAX), tool: 'sonar', at: now, until: now + ms, noticeId }
}

/** The bubble for a collision; a burst says how many: `COLLISION x2`. */
export function collisionNotice(s: Signal): { header: string; text: string } {
  return { header: (s.count ?? 1) > 1 ? `COLLISION x${s.count}` : 'COLLISION', text: s.reason }
}
