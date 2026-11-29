// Estate-wide repair-pair memory (1.15). Immune memory (immunity.ts) is per project, but the
// witness store is one file holding every project's `repairs:<project>` slot, so a pod can read
// them all. An epitope cured in TWO OR MORE PROJECTS is the herd-immunity case: one hook in
// managed settings would have stopped it in each. It is proposed once across the estate, as a
// hook, named with the projects it was seen in. Pure: no $, no clock, no argument mutated.

import type { Antigen, Candidate, RepairPair } from '../types'
import { cleanText } from './asks'
import { mintableTarget } from './coverage'
import { costText, pairLine } from './immunity'
import { shortTool } from './repair'

/** The store-key prefix of an estate candidate; the rest is the epitope (`code|target`). */
export const ESTATE_PREFIX = 'estate:'
const TITLE_MAX = 120
const WHY_MAX = 200
const EVIDENCE_MAX = 200
/** At most this many projects are named in a candidate's why; the rest are counted. */
const NAMED_MAX = 4

const cut = (text: string, max: number): string => {
  const t = cleanText(text)
  return t.length <= max ? t : `${t.slice(0, max - 3)}...`
}

/** A project as said: the last part of its key (`c:/users/x/code/alpha` -> `alpha`). */
export function projectName(key: string): string {
  const parts = key.split('/').filter((p) => p !== '')
  return parts[parts.length - 1] ?? key
}

/**
 * Slots folded by project: a stray subfolder slot (`<root>/<sub>`, from before 1.11.1 keyed a
 * project by its repository) belongs to the project above it, never a project of its own.
 */
export function byProject(slots: Readonly<Record<string, readonly RepairPair[]>>): Map<string, RepairPair[]> {
  const keys = Object.keys(slots).sort((a, b) => a.length - b.length)
  const out = new Map<string, RepairPair[]>()
  for (const k of keys) {
    const owner = [...out.keys()].find((o) => k.startsWith(`${o}/`)) ?? k
    out.set(owner, [...(out.get(owner) ?? []), ...(slots[k] ?? [])])
  }
  return out
}

export type EstateMemory = { key: string; projects: string[]; pairs: number; cost: number; reread: number; last: RepairPair }

/**
 * Epitopes cured in two or more projects, dearest first. Weather (a newest pair with no diff, none
 * autoimmune) is left alone, as in a project's own memory. Two projects are two sessions, so the
 * two-sessions rule holds without counting sessions again.
 */
export function estateMemory(slots: Readonly<Record<string, readonly RepairPair[]>>): EstateMemory[] {
  const groups = new Map<string, Array<{ project: string; pair: RepairPair }>>()
  for (const [project, pairs] of byProject(slots)) {
    for (const pair of pairs) groups.set(pair.key, [...(groups.get(pair.key) ?? []), { project, pair }])
  }
  const out: EstateMemory[] = []
  for (const [key, seen] of groups) {
    const projects = [...new Set(seen.map((s) => s.project))].sort()
    if (projects.length < 2) continue
    const ps = seen.map((s) => s.pair)
    const last = ps.reduce((a, b) => (b.at >= a.at ? b : a))
    if (last.diff.where === 'none' && !ps.some((p) => p.autoimmune)) continue
    const cost = ps.reduce((n, p) => n + p.cost, 0)
    const reread = ps.reduce((n, p) => n + (p.reread ?? 0), 0)
    out.push({ key, projects, pairs: ps.length, cost, reread, last })
  }
  return out.sort((a, b) => b.cost + b.reread - (a.cost + a.reread))
}

function hookTitle(m: EstateMemory): string {
  const a = m.last.antigen
  const autoimmune = m.last.autoimmune
  if (autoimmune) return `Managed-settings hook: retune the guard that refused ${shortTool(a.tool)} on ${a.target}`
  if (m.last.diff.where === 'route') {
    return `Managed-settings hook: send ${a.target} by ${shortTool(m.last.cureTool)}, not ${shortTool(m.last.failedTool)}`
  }
  return `Managed-settings hook: check ${a.target} before sending (${a.code} ${a.kind})`
}

/** The projects as said in a why: the first four by name, the rest counted. */
export function projectsText(projects: readonly string[]): string {
  const names = projects.map(projectName)
  const shown = names.slice(0, NAMED_MAX).join(', ')
  return names.length > NAMED_MAX ? `${shown} and ${names.length - NAMED_MAX} more` : shown
}

/**
 * A managed-settings hook for each epitope cured in two or more projects, unless any project's
 * slot already holds its key (`existing` is every project's candidates): it is proposed once
 * across the estate, in the project whose pod first saw the recurrence.
 */
export function estateCandidates(
  slots: Readonly<Record<string, readonly RepairPair[]>>,
  existing: readonly Candidate[],
  at: number,
  covered: (a: Antigen) => boolean = () => false,
): Candidate[] {
  const have = new Set(existing.map((c) => c.key))
  return estateMemory(slots)
    .filter((m) => !have.has(`${ESTATE_PREFIX}${m.key}`) && mintableTarget(m.last.antigen) && !covered(m.last.antigen))
    .map((m) => ({
      key: `${ESTATE_PREFIX}${m.key}`,
      kind: 'hook' as const,
      title: cut(hookTitle(m), TITLE_MAX),
      why: cut(
        `estate-wide: cured in ${m.projects.length} projects (${projectsText(m.projects)}), ${m.pairs} repair pairs, ${costText(m.cost, m.reread)} lost to the failed attempts`,
        WHY_MAX,
      ),
      evidence: cut(pairLine(m.last), EVIDENCE_MAX),
      at,
      filed: false,
    }))
}
