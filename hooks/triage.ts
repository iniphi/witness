// The estate triage (1.18.0, ruled by Bradley 2026-10-22, Overseer): one session assesses every
// project's barnacles and jewels and sends the outcomes back to the projects ("brand has 3
// barnacles but i don't have the time or inclination to run a barnacle session"). The witness
// store is one file holding every project's slots, so a pod can read them all. `/barnacles all`
// puts one prompt in the box: the barnacles grouped by root cause across projects (the same tool
// in eight projects is one problem, not eight), each with its friction days, and every jewel still
// waiting or taken and never ruled, by project. The button settles nothing; it puts the barnacles
// in treatment, the person's gesture, as Treat does for one. The session rules with the person and
// settles through tools that name a project: `treated` (a fix landed), `washed` (stale or weather)
// and `ruled` (a jewel built or dismissed), the last two only on the person's answer as evidence,
// checked the way confirm checks it. A fix that belongs to one project goes to it as one crosstalk
// row; its barnacles stay in treatment until that project's session lands the fix and calls
// `treated`. This reverses the 1.6 withdrawal of cross-project jewels ("this project only",
// 2026-10-11) by request, and keeps that ruling's reason: nothing reaches a jewel nobody looked at.
// Pure.

import type { Barnacle, Candidate, Friction } from '../types'
import type { Evidence } from './evidence'
import { keyMatches, tidyDetail } from './barnacles'
import { ESTATE_PREFIX } from './estate'
import { capField } from './jewels'
import { unsettled } from './notes'

export const TRIAGE_HEADER = 'Triage every witness barnacle and jewel across the estate:'
export const WASHED_TOOL = 'mcp__witness__washed'
export const RULED_TOOL = 'mcp__witness__ruled'
/** Friction records shown for each project under a root cause, newest last. */
export const TRIAGE_RECORDS = 3
const DETAIL_MAX = 140
const REASON_MAX = 200

/** One project's slots as the store holds them. `project` is the store key's project part. */
export type ProjectSlots = {
  project: string
  barnacles: readonly Barnacle[]
  candidates: readonly Candidate[]
  friction: readonly Friction[]
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()
const day = (at: number): string => (Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : '?')
const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** The project parts of the store's `barnacles:` and `candidates:` keys, sorted, each once. */
export function triageProjects(keys: readonly string[]): string[] {
  const out = new Set<string>()
  for (const k of keys) {
    const m = /^(barnacles|candidates):(.+)$/.exec(k)
    if (m !== null && m[2] !== undefined && m[2] !== '') out.add(m[2])
  }
  return [...out].sort()
}

/**
 * A project as the prompt names it: the last part of its key, or, under another listed project
 * (a worktree slot), the owner's name and the rest (`405_85labs/.claude/worktrees/phase-3a`).
 */
export function displayName(project: string, all: readonly string[]): string {
  const owner = all.filter(o => o !== project && project.startsWith(`${o}/`)).sort((a, b) => b.length - a.length)[0]
  const last = (p: string): string => p.split('/').filter(x => x !== '').pop() ?? p
  return owner === undefined ? last(project) : `${last(owner)}${project.slice(owner.length)}`
}

/**
 * The store project a tool call names: the key itself (any case, either slash), its display name,
 * or a last part that only one project has. Null when nothing or more than one matches.
 */
export function resolveProject(ref: string, all: readonly string[]): string | null {
  const r = norm(ref.trim())
  if (r === '') return null
  const exact = all.find(p => norm(p) === r)
  if (exact !== undefined) return exact
  const named = all.filter(p => displayName(p, all).toLowerCase() === r)
  if (named.length === 1) return named[0] ?? null
  const tail = all.filter(p => norm(p).endsWith(`/${r}`))
  return tail.length === 1 ? tail[0] ?? null : null
}

export type CauseRow = {
  project: string
  name: string
  text: string
  treating: boolean
  count: number
  days: string[]
  kinds: string[]
  recent: string[]
}
export type Cause = { key: string; rows: CauseRow[] }

/** The barnacles grouped by key across projects: most projects first, then most records. */
export function rootCauses(slots: readonly ProjectSlots[]): Cause[] {
  const all = slots.map(s => s.project)
  const groups = new Map<string, CauseRow[]>()
  for (const s of slots) {
    for (const b of s.barnacles) {
      const records = s.friction.filter(f => keyMatches(b.key, f.key)).sort((a, c) => a.at - c.at)
      const row: CauseRow = {
        project: s.project,
        name: displayName(s.project, all),
        text: oneLine(b.text),
        treating: b.treating !== undefined,
        count: records.length,
        days: [...new Set(records.map(f => day(f.at)))].sort(),
        kinds: [...new Set(records.map(f => f.kind))].sort(),
        recent: records.slice(-TRIAGE_RECORDS).map(f => `${day(f.at)} ${f.kind}: ${oneLine(tidyDetail(f.key, f.detail)).slice(0, DETAIL_MAX)}`),
      }
      groups.set(b.key, [...(groups.get(b.key) ?? []), row])
    }
  }
  const total = (rows: readonly CauseRow[]): number => rows.reduce((n, r) => n + r.count, 0)
  return [...groups.entries()]
    .map(([key, rows]) => ({ key, rows: [...rows].sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => b.rows.length - a.rows.length || total(b.rows) - total(a.rows) || a.key.localeCompare(b.key))
}

/** Taken and never ruled: calibrated, with the ruling still owed to the store. */
export const takenUnruled = (cs: readonly Candidate[]): Candidate[] => cs.filter(c => c.settled?.how === 'taken' && c.ruled === undefined)

export type JewelGroup = { project: string; name: string; waiting: Candidate[]; taken: Candidate[] }

/** Each project's own jewels (not the estate-wide ones), waiting and taken-unruled, oldest first. */
export function jewelGroups(slots: readonly ProjectSlots[]): JewelGroup[] {
  const all = slots.map(s => s.project)
  const own = (c: Candidate): boolean => !c.key.startsWith(ESTATE_PREFIX)
  const byAge = (a: Candidate, b: Candidate): number => a.at - b.at
  return slots
    .map(s => ({
      project: s.project,
      name: displayName(s.project, all),
      waiting: unsettled(s.candidates).filter(own).sort(byAge),
      taken: takenUnruled(s.candidates).filter(own).sort(byAge),
    }))
    .filter(g => g.waiting.length + g.taken.length > 0)
}

/** The estate-wide hooks still waiting, wherever stored, each once by key, with the project holding it. */
export function estateJewels(slots: readonly ProjectSlots[]): Array<{ project: string; name: string; jewel: Candidate }> {
  const all = slots.map(s => s.project)
  const seen = new Set<string>()
  const out: Array<{ project: string; name: string; jewel: Candidate }> = []
  for (const s of slots) {
    for (const c of [...unsettled(s.candidates), ...takenUnruled(s.candidates)]) {
      if (!c.key.startsWith(ESTATE_PREFIX) || seen.has(c.key)) continue
      seen.add(c.key)
      out.push({ project: s.project, name: displayName(s.project, all), jewel: c })
    }
  }
  return out.sort((a, b) => a.jewel.at - b.jewel.at)
}

const kindWord = (c: Candidate): string => (c.kind === 'hook' ? 'Hook' : 'Skill')

function causeBlock(c: Cause, n: number): string[] {
  const head = `${n}. \`${c.key}\` - in ${c.rows.length} project${c.rows.length === 1 ? '' : 's'}`
  const rows = c.rows.flatMap(r => [
    `   - ${r.name}${r.treating ? ' [in treatment]' : ''}: ${r.text}`,
    `     ${r.count} record${r.count === 1 ? '' : 's'} on ${r.days.length} day${r.days.length === 1 ? '' : 's'}` +
      (r.days.length > 0 ? `, ${r.days[0]} to ${r.days[r.days.length - 1]}` : '') +
      (r.kinds.length > 0 ? ` (${r.kinds.join(', ')})` : ''),
    ...r.recent.map(x => `       ${x}`),
  ])
  return [head, ...rows]
}

function jewelBlock(c: Candidate, withWhy: boolean): string[] {
  const head = `    - [${c.key}] ${kindWord(c)}: ${oneLine(c.title)}`
  if (!withWhy) return [head]
  return [head, `      Why: ${capField(oneLine(c.why))}`, `      Evidence: ${capField(oneLine(c.evidence))}`]
}

/** What the triage prompt counts, for the reply and the prompt's own first line. */
export function triageCounts(slots: readonly ProjectSlots[]): { barnacles: number; causes: number; projects: number; waiting: number; taken: number } {
  const causes = rootCauses(slots)
  const groups = jewelGroups(slots)
  const estate = estateJewels(slots)
  return {
    barnacles: causes.reduce((n, c) => n + c.rows.length, 0),
    causes: causes.length,
    projects: new Set([...causes.flatMap(c => c.rows.map(r => r.project)), ...groups.map(g => g.project), ...estate.map(e => e.project)]).size,
    waiting: groups.reduce((n, g) => n + g.waiting.length, 0) + estate.filter(e => e.jewel.settled === undefined).length,
    taken: groups.reduce((n, g) => n + g.taken.length, 0) + estate.filter(e => e.jewel.settled !== undefined).length,
  }
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** The counts in words: "3 barnacles as 2 root causes, 1 jewel waiting and 4 taken but never ruled, across 2 projects". */
export function triageSummary(n: ReturnType<typeof triageCounts>): string {
  return `${count(n.barnacles, 'barnacle')} as ${count(n.causes, 'root cause')}, ${count(n.waiting, 'jewel')} waiting and ${n.taken} taken but never ruled, across ${count(n.projects, 'project')}`
}

/**
 * The one prompt `/barnacles all` puts in the box: the evidence, then what to do with it. With the
 * estate present (`estate`), the hand-off is a crosstalk row and the ledgers are named where the
 * estate keeps them; without it the words are neutral, as /tackle's are.
 */
export function triagePrompt(slots: readonly ProjectSlots[], estate = false): string {
  const causes = rootCauses(slots)
  const groups = jewelGroups(slots)
  const hooks = estateJewels(slots)
  const waiting = groups.filter(g => g.waiting.length > 0)
  const taken = groups.filter(g => g.taken.length > 0)
  const ledgers = estate ? 'a calibration ledger, reports/jewel-calibration-*.md, may already hold the ruling' : 'a calibration ledger, if one was kept, may already hold the ruling'
  const handoff = estate ? 'ONE crosstalk row per project' : 'ONE hand-off per project, to a session working there'
  return [
    TRIAGE_HEADER,
    `${triageSummary(triageCounts(slots))}.`,
    '',
    'Barnacles, by root cause (the same key in several projects is one problem):',
    ...(causes.length === 0 ? ['- (none)'] : causes.flatMap((c, i) => causeBlock(c, i + 1))),
    '',
    'Jewels waiting, by project:',
    ...(waiting.length === 0 ? ['- (none)'] : waiting.flatMap(g => [`- ${g.name} (${g.waiting.length})`, ...g.waiting.flatMap(c => jewelBlock(c, true))])),
    '',
    'Estate-wide hooks waiting (each proposed once, held in the project named):',
    ...(hooks.length === 0 ? ['- (none)'] : hooks.flatMap(e => [`- ${e.name}${e.jewel.settled !== undefined ? ' (taken, not ruled)' : ''}`, ...jewelBlock(e.jewel, true)])),
    '',
    `Jewels taken and never ruled, by project (${ledgers}):`,
    ...(taken.length === 0 ? ['- (none)'] : taken.flatMap(g => [`- ${g.name} (${g.taken.length})`, ...g.taken.flatMap(c => jewelBlock(c, false))])),
    '',
    'What to do:',
    '1. For each root cause, read its records and class it: STALE (a fix landed after its last record; name the fix and its date), WEATHER (the tool or service failing, nothing here to fix), ESTATE (one fix in ~/.claude or managed settings answers it in every project), or PROJECT (a fix in one repository). Check each claim against live state, never memory.',
    '2. For each jewel, give your read and run an adversarial check, as calibrate all does. A ruling a calibration ledger already holds stands: cite it, do not ask again.',
    '3. Put the rulings to the person in batches. Nothing comes off a shell and no jewel is ruled without the person\'s answer.',
    `4. Settle on the ruling, naming the project each time: ${WASHED_TOOL} { project, key, evidence } for STALE or WEATHER; mcp__witness__treated { project, key, fix } once an ESTATE fix has landed, once per project it covers; ${RULED_TOOL} { items: [{ project, key, how, evidence }] } for a jewel built or dismissed. The evidence is the person's answer: an AskUserQuestion result or their typed words, cited as confirm cites it.`,
    `5. A PROJECT fix goes to its project as ${handoff}: its barnacle keys and jewel keys, the fix ruled for each, and this line: "when the fix lands, call mcp__witness__treated with the key; it is this project's own barnacle, so no project is needed". Its barnacles stay in treatment until then.`,
    '6. Write the triage ledger to reports/witness-triage-<date>.md: every item, its class, the ruling, and where it went.',
  ].join('\n')
}

/** The witness's own prompt, sent from the box: never mined for asks. */
export const isTriagePrompt = (text: string): boolean => text.trimStart().startsWith(TRIAGE_HEADER)

/** The shell with every barnacle put in treatment at `at`, unless one already is; a new list. */
export function treatAll(barnacles: readonly Barnacle[], at: number): Barnacle[] {
  return barnacles.map(b => (b.treating === undefined ? { ...b, treating: at } : { ...b }))
}

/** One evidence entry, defensively; null when malformed. */
function asEvidence(e: unknown): Evidence | null {
  const x = e as { source?: unknown; command?: unknown; excerpt?: unknown }
  if (typeof x?.excerpt !== 'string') return null
  if (x.source === 'user') return { source: 'user', excerpt: x.excerpt }
  if (x.source === 'call' && typeof x.command === 'string') return { source: 'call', command: x.command, excerpt: x.excerpt }
  return null
}

const evidenceList = (v: unknown): Evidence[] => (Array.isArray(v) ? v.map(asEvidence).filter((e): e is Evidence => e !== null) : [])
const projectArg = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)

export type WashAsk = { project: string | null; key: string; reason: string; evidence: Evidence[] }

/** The washed tool's input: a key, an optional project, a reason, and at least one citation. */
export function parseWashed(input: unknown): WashAsk | null {
  if (input === null || typeof input !== 'object') return null
  const x = input as Record<string, unknown>
  const key = typeof x.key === 'string' ? x.key.trim() : ''
  const evidence = evidenceList(x.evidence)
  if (key === '' || evidence.length === 0) return null
  const reason = typeof x.reason === 'string' ? oneLine(x.reason).slice(0, REASON_MAX) : ''
  return { project: projectArg(x.project), key, reason, evidence }
}

/** Whether a wash may take a barnacle off: one in treatment (a person's gesture began it), on evidence that checked out. */
export function washVerdict(barnacle: Barnacle | undefined, evidenceOk: boolean): { ok: true } | { ok: false; reason: string } {
  if (barnacle === undefined) return { ok: false, reason: 'No barnacle with that key is on that shell.' }
  if (barnacle.treating === undefined) {
    return { ok: false, reason: 'That barnacle is not in treatment: only the person starts one, with Treat or triage all in /barnacles.' }
  }
  if (!evidenceOk) return { ok: false, reason: "The evidence did not check out: cite the person's answer (an AskUserQuestion result or their words)." }
  return { ok: true }
}

/** What the scrub record keeps for a washed barnacle, said again if it regrows. */
export const washedText = (b: Barnacle, reason: string): string =>
  `${oneLine(b.text)} Washed in triage${reason !== '' ? ` (${reason})` : ''}, and it came back.`

export type RuleAsk = { project: string | null; key: string; how: 'built' | 'dismissed'; evidence: Evidence[] }

/** The ruled tool's input: items of { project, key, how, evidence }; malformed items are dropped. */
export function parseRuled(input: unknown): RuleAsk[] {
  const raw = (input as { items?: unknown })?.items
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): RuleAsk[] => {
    const x = item as Record<string, unknown>
    const key = typeof x?.key === 'string' ? x.key.trim() : ''
    const how = x?.how === 'built' || x?.how === 'dismissed' ? x.how : null
    const evidence = evidenceList(x?.evidence)
    if (key === '' || how === null || evidence.length === 0) return []
    return [{ project: projectArg(x.project), key, how, evidence }]
  })
}

/**
 * Rules one jewel by key, wherever it stands: a waiting one ruled dismissed is settled dismissed,
 * ruled built is settled taken and ruled built; a taken one gets its ruling on top (as /jewels built
 * does); a ruling is never changed and a retired jewel is refused. Never mutates `candidates`.
 */
export function ruleAnywhere(candidates: readonly Candidate[], key: string, how: 'built' | 'dismissed', at: number): { next: Candidate[]; line: string; changed: boolean } {
  const c = candidates.find(x => x.key === key)
  const copy = (): Candidate[] => candidates.map(x => ({ ...x }))
  if (c === undefined) return { next: copy(), line: `No jewel ${key} in that project.`, changed: false }
  const title = oneLine(c.title)
  const put = (v: Candidate): Candidate[] => candidates.map(x => (x.key === key ? v : { ...x }))
  if (c.settled === undefined) {
    const next = how === 'dismissed' ? { ...c, settled: { how: 'dismissed' as const, at } } : { ...c, settled: { how: 'taken' as const, at }, ruled: { how, at } }
    return { next: put(next), line: `Ruled ${how}: ${title}`, changed: true }
  }
  if (c.settled.how === 'taken') {
    if (c.ruled === undefined) return { next: put({ ...c, ruled: { how, at } }), line: `Ruled ${how}: ${title}`, changed: true }
    if (c.ruled.how === how) return { next: copy(), line: `Already ruled ${how}: ${title}`, changed: false }
    return { next: copy(), line: `Not changed: ${title} is already ruled ${c.ruled.how}.`, changed: false }
  }
  if (c.settled.how === 'dismissed' && how === 'dismissed') return { next: copy(), line: `Already dismissed: ${title}`, changed: false }
  return { next: copy(), line: `Refused: ${title} is ${c.settled.how}; it cannot be ruled ${how}.`, changed: false }
}

const EVIDENCE_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      source: { type: 'string', enum: ['call', 'user'] },
      command: { type: 'string', description: 'source call: a piece of the input of a tool call made in this session (an AskUserQuestion, or a read of a calibration ledger).' },
      excerpt: { type: 'string', description: "call: words in that call's OUTPUT that are not in its input (the answer as returned). user: words the person typed." },
    },
    required: ['source', 'excerpt'],
  },
} as const

const PROJECT_DESCRIPTION = "The project as the triage prompt names it (103_brand), or its full path; omit for this session's own project."

export const WASHED_DESCRIPTION =
  "Witness: wash a barnacle off a project's shell on the person's ruling, from a triage (/barnacles all) or a Treat. Only for a barnacle in treatment, and only with the person's answer as evidence (an AskUserQuestion result or their typed words), checked as confirm checks it. For a STALE barnacle (a fix already landed after its last record) or WEATHER (the tool or service failing). If the same friction recurs, it grows back and says the wash did not hold."

export const WASHED_SCHEMA = {
  type: 'object',
  properties: {
    project: { type: 'string', description: PROJECT_DESCRIPTION },
    key: { type: 'string', description: 'The barnacle key, exactly as the triage prompt gave it.' },
    reason: { type: 'string', description: 'One line: why it comes off (the fix that already landed, or why it is weather).' },
    evidence: EVIDENCE_SCHEMA,
  },
  required: ['key', 'evidence'],
} as const

export const RULED_DESCRIPTION =
  "Witness: record the person's ruling on jewels in any project: built or dismissed. A waiting jewel or a taken one; a ruling is never changed. Each item cites the person's answer (an AskUserQuestion result, their typed words, or a calibration ledger row read this session), checked as confirm checks it."

export const RULED_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          project: { type: 'string', description: PROJECT_DESCRIPTION },
          key: { type: 'string', description: 'The jewel key, exactly as the triage prompt gave it (in brackets).' },
          how: { type: 'string', enum: ['built', 'dismissed'] },
          evidence: EVIDENCE_SCHEMA,
        },
        required: ['key', 'how', 'evidence'],
      },
    },
  },
  required: ['items'],
} as const
