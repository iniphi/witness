// Barnacles: friction that recurs across sessions. Pure functions over plain data.
import type { Barnacle, Friction } from '../types'
import { parseJsonObject } from './asks'
import { errorClass, isRaisedPass, sqlState } from './repair'

export const FRICTION_CAP = 200
export const MAX_BARNACLES = 6

export type RecentCall = { tool: string; input: unknown; isError: boolean; at: number }
export type FrictionInput = {
  tool: string
  input: unknown
  resultText: string
  isError: boolean
  recent: RecentCall[]
  /** Epoch ms of this call; defaults to the newest recent call's time, else 0. */
  at?: number
}

/**
 * 1.19 (Bradley, 2026-11-01: "keys become tool plus error class"): a friction and its barnacle are
 * keyed `<tool>|<class>`, so one tool with two classes (execute_sql 42703, execute_sql dialog-cancel)
 * grows two barnacles. A key stored before 1.19 is the tool alone; it stays valid and matches every
 * class of its tool (`keyMatches`), so a legacy barnacle still washes, treats and regrows.
 */
export const KEY_SEP = '|'

/** The 1.19 key of a friction on `tool` of error class `cls`. */
export const frictionKey = (tool: string, cls: string): string => `${tool}${KEY_SEP}${cls}`

/** A key stored before 1.19: the tool alone, no class. */
export const isLegacyKey = (key: string): boolean => !key.includes(KEY_SEP)

/** The tool a key names, in either form. */
export function keyTool(key: string): string {
  const i = key.indexOf(KEY_SEP)
  return i === -1 ? key : key.slice(0, i)
}

/** The error class a key names; null for a legacy tool-only key. */
export function keyClass(key: string): string | null {
  const i = key.indexOf(KEY_SEP)
  return i === -1 ? null : key.slice(i + KEY_SEP.length)
}

/**
 * Does friction keyed `frictionKey_` belong to the barnacle keyed `barnacleKey`? The same key, or a
 * legacy tool-only barnacle and friction on that tool in either form.
 */
export const keyMatches = (barnacleKey: string, frictionKey_: string): boolean =>
  barnacleKey === frictionKey_ || (isLegacyKey(barnacleKey) && keyTool(frictionKey_) === barnacleKey)

export function noteFriction(log: Friction[], f: Friction): Friction[] {
  return [...log, f].slice(-FRICTION_CAP)
}

/**
 * A PreToolUse refusal by one of the ESTATE'S OWN guards (Bradley, 2026-11-01, witness triage:
 * "a refusal by an estate guard is recorded as guarded, not as friction, so the barnacle doesn't
 * grow back whenever the guard does its job"; 34 refusals by the Supabase column guard were the
 * fix working, yet grew the execute_sql barnacle). Matched on the refusal text of the three
 * scripts in ~/.claude/tools: supabase-sql-columns.py ("supabase column guard: ..."),
 * shell-guard.py (reasons opening "Refusing ..." or "Metered check ...", and its
 * `[python ...shell-guard.py]` tag) and agent-contract.py ("Agent contract: ..."). The 80-character
 * gist of a stored detail cuts "guard:" to "guar", so the column-guard and contract stems are
 * matched without their colon. The auto-mode classifier, permission rules, the Supabase dialog's
 * cancel and the witness's own hold are NOT estate guards and stay cancelled writes.
 */
export const ESTATE_GUARD_REFUSAL =
  /hook error:\s*(?:\[[^\]]*\b(?:shell-guard|agent-contract|supabase-sql-columns)\.py\]:?\s*)?(?:supabase column guar|Agent contract|Refusing\b|Metered check\b)|\[[^\]]*\b(?:shell-guard|agent-contract|supabase-sql-columns)\.py\]/i

/** True when `text` (a result or a stored detail) is an estate guard's refusal. */
export const isEstateGuardRefusal = (text: string): boolean => ESTATE_GUARD_REFUSAL.test(text)

/**
 * Friction worth counting (Bradley, 2026-10-09): a cancelled or refused write, a failing call,
 * an MCP misuse. Editing a file under build is the work itself, never friction, so the
 * third-edit kind is retired and its legacy entries are dropped on load. An estate guard's
 * refusal is recorded (kept in the store, shown in the notes) but never counted (2026-11-01):
 * kind `guarded` is dropped here (and kind `weather`, 1.19: the world failing, not the call), and a legacy `cancelled-write` whose detail is such a refusal
 * is dropped with it.
 */
export function realFriction(log: Friction[]): Friction[] {
  return log.filter((f) => f.kind !== 're-edit' && f.kind !== 'guarded' && f.kind !== 'weather' && !(f.kind === 'cancelled-write' && isEstateGuardRefusal(f.detail)))
}

/** The Supabase dialog's own answer when a write is declined, and nothing else (no row data). */
export const CANCEL_STATUS = /^\s*\{\s*"status"\s*:\s*"cancelled"\s*\}\s*$/

/** An error that names a refusal by a guard, a permission rule or a hook; shared with the red warning (refusal.ts). */
export const GUARD_DENIED = /(denied|refus(?:ed|ing|al)|permission to use|blocked by|not permitted|hook error)/i

function cancelled(c: FrictionInput, at: number): Friction[] {
  // A cancel is a refusal (an error naming it, as the witness hold's is) or the dialog's bare
  // status; a successful result whose rows say "cancelled" is data (a field report).
  const sqlCancelled =
    /execute_sql/.test(c.tool) && (c.isError ? /cancel/i.test(c.resultText) : CANCEL_STATUS.test(c.resultText))
  // A guard's refusal is a refused write too (Bradley, 2026-10-09: the shell guard's
  // "Refusing a heredoc" went unrecorded), so a PreToolUse hook error counts.
  const denied =
    c.isError && /\b(denied|refus(?:ed|ing|al)|permission to use|blocked by|not permitted|hook error)\b/i.test(c.resultText)
  if (!sqlCancelled && !denied) return []
  const detail = sqlCancelled ? 'write cancelled at the prompt' : `call refused: ${failureGist(c.resultText)}`
  // An estate guard doing its job is recorded as guarded, not counted as friction (2026-11-01).
  const guarded = !sqlCancelled && isEstateGuardRefusal(c.resultText)
  // 1.19: the key is the tool plus the class of the refusal (frictionKey).
  const cls = sqlCancelled ? 'dialog-cancel' : guarded ? 'guarded' : 'refused'
  return [{ kind: guarded ? 'guarded' : 'cancelled-write', key: frictionKey(c.tool, cls), at, detail }]
}

/** The first line of an error, cut short, for a friction's detail. */
const gist = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 80)

/** The opening of an MCP connector's `{"error":{"name":..,"message":"` wrapper, whole or cut. */
const WRAPPER_HEAD = /^\s*\{\s*"error"\s*:\s*\{\s*(?:"name"\s*:\s*"[^"]*"\s*,\s*)?"message"\s*:\s*"/

/**
 * An MCP connector's error with its `{"error":{"name","message"}}` wrapper taken off (a jewel
 * calibration, 2026-10-19): the Supabase connector names every SQL error `HttpException`, and a minting pass
 * read that name as a transport failure. A text cut before its JSON closes (a stored detail)
 * loses the opening alone; anything else comes back as it was.
 */
export function unwrapError(text: string): string {
  const raw = String(text ?? '')
  if (!WRAPPER_HEAD.test(raw)) return raw
  try {
    const message = (JSON.parse(raw) as { error?: { message?: unknown } }).error?.message
    if (typeof message === 'string') return message
  } catch {
    // Cut short: fall through to the prefix.
  }
  return raw.replace(WRAPPER_HEAD, '').replace(/\\n/g, ' ').replace(/\\"/g, '"')
}

/**
 * The gist of a failure: the unwrapped error cut to 80 characters, with its SQLSTATE ahead of
 * it, where it can no longer be cut mid-code. The `ERROR:  <code>:` spelling it came in is
 * dropped from the body, so the 80 characters go to what failed.
 */
export function failureGist(text: string): string {
  const message = unwrapError(text)
  const code = sqlState(message)
  if (code === null) return gist(message)
  return `${code}: ${gist(message.replace(new RegExp(`\\bERROR:\\s+${code}:?\\s*`), ''))}`
}

/**
 * A friction detail as a pass should read it: friction stored before 1.17 opens with its tool
 * name, which the key already carries, and may hold a cut connector wrapper.
 */
export function tidyDetail(key: string, detail: string): string {
  const tool = keyTool(key)
  const own = detail.startsWith(`${tool} `) ? detail.slice(tool.length + 1) : detail
  const m = /^(failed: |call refused: )([\s\S]*)$/.exec(own)
  return m === null ? own : `${m[1]}${unwrapError(m[2] ?? '')}`
}

/** A browser tool: Claude in Chrome, Playwright, Puppeteer or any connector with chrome or browser in its server name. */
const BROWSER_TOOL = /^mcp__[^_]*(?:chrome|browser|playwright|puppeteer)[^_]*__/i

const WEATHER: ReadonlyArray<readonly [string, RegExp]> = [
  ['browser-closed', /browser (?:has been |was |is )?(?:closed|shut ?down)|target (?:page, context or browser )?(?:has been |was )?closed|disconnected from (?:the )?browser|extension (?:is |was )?(?:disconnected|not connected)/i],
  ['tab-outside-group', /not in the (?:mcp )?(?:tab )?group|outside (?:of )?the (?:mcp )?tab group|no tab with id/i],
  ['navigation', /navigated away|navigation occurred|frame (?:was|has been) detached|execution context was destroyed|page navigated/i],
  ['transport', /cloudflare|\b52[0-4]:\s|error code:?\s*52[0-4]\b|\b(?:HTTP\/?\d?(?:\.\d)?\s*|status:?\s*)(?:502|503|504|52[0-4])\b|\b(?:bad gateway|service unavailable|gateway time-?out)\b|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|connection (?:was )?(?:reset|refused|closed)|fetch failed|network error/i],
  ['timeout', /\bCDP\b[\s\S]*(?:timed out|timeout)|(?:timed out|timeout)[\s\S]*\bCDP\b|screenshot[\s\S]*(?:timed out|timeout)|(?:timed out|timeout)[\s\S]*screenshot|Runtime\.evaluate[\s\S]*(?:timed out|timeout)/i],
]

/**
 * Weather (1.19, Bradley 2026-11-01: "weather never grows one"): a failure of the world, not of the
 * call, so it can be neither learnt from nor fixed. A class name for it, or null. Checked in order:
 * a closed browser, a tab outside the group, a page that navigated away, a transport error
 * (Cloudflare, a 52x or gateway status, a dropped connection), then a CDP or screenshot timeout; any
 * timeout on a browser tool is a `timeout`. An SQL error carrying its own SQLSTATE is the query's
 * fault, not the weather's (class 08, connection exception, excepted).
 */
export function weatherClass(tool: string, text: string): string | null {
  const t = String(text ?? '')
  const state = sqlState(t)
  if (state !== null && !state.startsWith('08')) return null
  const hit = WEATHER.find(([, re]) => re.test(t))
  if (hit !== undefined) return hit[0]
  return BROWSER_TOOL.test(tool) && /timed out|timeout/i.test(t) ? 'timeout' : null
}

/**
 * A failing call. An MCP tool's error counts at once (a wrong column, a bad id, a misused
 * server: a misremembering, Bradley 2026-10-09); any other tool's counts on its second
 * failure in a row, since a shell command that fails once is often exploration. The detail
 * leaves the tool to the key (1.17). A rollback-by-raise test that passed (`<NAME> PASS n/n`,
 * SQLSTATE P0001) is no failure (2026-10-21 calibration, ledger note 5; the pair path since 1.17.2).
 */
function callFailure(c: FrictionInput, at: number): Friction[] {
  if (!c.isError) return []
  const state = sqlState(c.resultText)
  if (isRaisedPass(state ?? '', c.resultText)) return []
  // 1.19: the world failing (a timeout, a closed browser, a dropped connection) is recorded as weather, never counted.
  const weather = weatherClass(c.tool, c.resultText)
  if (weather !== null) return [{ kind: 'weather', key: frictionKey(c.tool, weather), at, detail: `failed: ${failureGist(c.resultText)}` }]
  if (c.tool.startsWith('mcp__')) {
    const cls = state ?? errorClass(unwrapError(c.resultText))
    return [{ kind: 'tool-failure', key: frictionKey(c.tool, cls), at, detail: `failed: ${failureGist(c.resultText)}` }]
  }
  const last = [...c.recent].reverse().find((r) => r.tool === c.tool)
  if (last === undefined || !last.isError) return []
  return [{ kind: 'tool-failure', key: frictionKey(c.tool, errorClass(unwrapError(c.resultText))), at, detail: 'failed twice in a row' }]
}

export function frictionFrom(c: FrictionInput): Friction[] {
  const newest = c.recent.length > 0 ? c.recent[c.recent.length - 1]?.at ?? 0 : 0
  const at = c.at ?? newest
  // A cancelled or refused write is a refusal, never also a failing call.
  const refused = cancelled(c, at)
  return refused.length > 0 ? refused : callFailure(c, at)
}

const day = (at: number): string => new Date(at).toISOString().slice(0, 10)

export function recurPrompt(log: Friction[], barnacles: Barnacle[]): string {
  const groups = new Map<string, { kind: string; days: Set<string>; count: number; detail: string }>()
  for (const f of log) {
    const g = groups.get(f.key) ?? { kind: f.kind, days: new Set<string>(), count: 0, detail: tidyDetail(f.key, f.detail) }
    g.days.add(day(f.at))
    g.count++
    groups.set(f.key, g)
  }
  const lines = [...groups.entries()].map(
    ([key, g]) => `- key=${key} kind=${g.kind} count=${g.count} days=${[...g.days].sort().join(',')} detail=${g.detail}`,
  )
  const known = barnacles.map((b) => `- ${b.key}: ${b.text}`)
  return [
    'You read a log of friction an AI coding assistant hit (cancelled or refused writes, failing calls, MCP tool errors).',
    'Keep only friction that recurs: the same key on 2 or more distinct days. Drop the rest, and drop any known barnacle whose key no longer recurs.',
    'For each kept key write one plain sentence saying what keeps going wrong. Reuse the key exactly.',
    `At most ${MAX_BARNACLES} entries. Output shape: {"barnacles": [{"key": "...", "text": "..."}]}`,
    'Use {"barnacles": []} when nothing recurs. Reply with the JSON only.',
    '',
    'Known barnacles:',
    known.length === 0 ? '(none)' : known.join('\n'),
    '',
    'Friction by key:',
    lines.length === 0 ? '(none)' : lines.join('\n'),
  ].join('\n')
}

export function parseRecur(reply: string): Barnacle[] {
  const raw = parseJsonObject(reply)?.barnacles
  if (!Array.isArray(raw)) return []
  const out: Barnacle[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue
    const { key, text } = item as Record<string, unknown>
    if (typeof key !== 'string' || typeof text !== 'string') continue
    if (key.trim() === '' || text.trim() === '' || out.some((b) => b.key === key.trim())) continue
    out.push({ key: key.trim(), text: text.trim(), spoken: false })
    if (out.length === MAX_BARNACLES) break
  }
  return out
}

/**
 * Parsed barnacles keep the spoken flag of a known one with the same key, and its treatment
 * (1.18): the mark was lost at every start when the pass rewrote the shell, so a barnacle handed
 * to another session for its fix could no longer be taken off there.
 */
export function mergeBarnacles(existing: Barnacle[], parsed: Barnacle[]): Barnacle[] {
  return parsed.map((p) => {
    const known = existing.find((e) => e.key === p.key)
    const merged = { ...p, spoken: known?.spoken ?? false }
    return known?.treating === undefined ? merged : { ...merged, treating: known.treating }
  })
}

/**
 * The barnacles whose key has friction on two or more distinct days of `log` (1.18): the pass is
 * told that rule, and on 2026-10-22 three of the estate's 21 barnacles broke it, so it is held here.
 */
export function onTwoDays(barnacles: readonly Barnacle[], log: readonly Friction[]): Barnacle[] {
  return barnacles.filter((b) => new Set(log.filter((f) => keyMatches(b.key, f.key)).map((f) => day(f.at))).size >= 2).map((b) => ({ ...b }))
}

/** A scrub on record: when the key came off the shell, and what its barnacle said, so it can regrow at once. */
export type ScrubRecord = { at: number; text: string }
/** The scrubs on record, by barnacle key. */
export type Scrubbed = Readonly<Record<string, ScrubRecord>>

/** A stored scrub record; a bare number (the first cut's shape) is a scrub with no words kept. */
export function asScrubbed(v: unknown): Scrubbed {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, ScrubRecord> = {}
  for (const [k, rec] of Object.entries(v as Record<string, unknown>)) {
    if (typeof rec === 'number') out[k] = { at: rec, text: '' }
    else if (rec !== null && typeof rec === 'object' && typeof (rec as ScrubRecord).at === 'number') {
      const text = (rec as ScrubRecord).text
      out[k] = { at: (rec as ScrubRecord).at, text: typeof text === 'string' ? text : '' }
    }
  }
  return out
}

/**
 * The friction the recurrence pass may read after a scrub (/barnacles, 1.1): a scrubbed key
 * forgets everything logged at or before its scrub. (New friction on that key regrows the
 * barnacle at once through `regrown`, which also lifts the scrub.)
 */
export function afterScrub(log: Friction[], scrubbed: Scrubbed): Friction[] {
  // A scrub under a legacy tool-only key forgets every class of that tool (1.19).
  const entries = Object.entries(scrubbed)
  return log.filter((f) => f.at > entries.reduce((at, [k, rec]) => (keyMatches(k, f.key) ? Math.max(at, rec.at) : at), Number.NEGATIVE_INFINITY))
}

/** The shell without the barnacle `key` (every barnacle when `key` is null); a new list. */
export function scrub(barnacles: Barnacle[], key: string | null): Barnacle[] {
  return key === null ? [] : barnacles.filter((b) => b.key !== key).map((b) => ({ ...b }))
}

/** The scrub record with each of `gone` stamped `at`, its words kept for the regrowth; a new object. */
export function stampScrub(scrubbed: Scrubbed, gone: readonly Barnacle[], at: number): Scrubbed {
  return gone.reduce<Record<string, ScrubRecord>>((acc, b) => ({ ...acc, [b.key]: { at, text: b.text } }), { ...scrubbed })
}

/**
 * The barnacle that regrows the moment friction `f` lands on a scrubbed key after its scrub
 * (Bradley, 2026-10-09: "if the friction occurs again it should be an instant barnacle"):
 * the old words, unspoken so it speaks again. Null when nothing regrows.
 */
export function regrown(scrubbed: Scrubbed, f: Friction): Barnacle | null {
  // Weather never regrows a barnacle (1.19).
  if (f.kind === 'weather') return null
  // The scrub under this exact key, else one under a legacy tool-only key of its tool (the barnacle regrows under that key).
  const key = f.key in scrubbed ? f.key : Object.keys(scrubbed).find((k) => keyMatches(k, f.key))
  const rec = key === undefined ? undefined : scrubbed[key]
  if (key === undefined || rec === undefined || f.at <= rec.at) return null
  return { key, text: rec.text !== '' ? rec.text : `${f.detail}, again after a scrub.`, spoken: false }
}

/** The scrub record without `key`: a regrown barnacle's whole history is in view again. */
export function unscrub(scrubbed: Scrubbed, key: string): Scrubbed {
  return Object.fromEntries(Object.entries(scrubbed).filter(([k]) => k !== key))
}

export function nextToSpeak(barnacles: Barnacle[]): Barnacle | null {
  return barnacles.find((b) => !b.spoken) ?? null
}

export function markSpoken(barnacles: Barnacle[], key: string): Barnacle[] {
  return barnacles.map((b) => (b.key === key ? { ...b, spoken: true } : { ...b }))
}
