// Minting coverage (1.19, Bradley 2026-11-01): which pair jewels are not worth minting. A jewel
// whose target is not a table, column, function, file or tool name is noise (`$f`, `push`, `Bash`);
// a jewel for an error that an installed estate guard already stops is a proposal to build what
// exists; and an estate-wide jewel belongs to the estate tooling owner, not the pod that first saw
// the recurrence. Pure: no $, no clock, no argument mutated.

import type { Antigen } from '../types'
import { isEstateGuardRefusal } from './barnacles'
import { shortTool } from './repair'

/** Claude Code's own tool names: a target that is one of these is the tool, not a thing it acted on. */
const BUILT_IN_TOOLS: ReadonlySet<string> = new Set(
  ['Bash', 'PowerShell', 'Monitor', 'AskUserQuestion', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'Agent', 'Task', 'WebFetch', 'WebSearch', 'TodoWrite', 'Skill'].map((t) => t.toLowerCase()),
)

const HEX_ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

const isSqlTool = (tool: string): boolean => tool.includes('execute_sql') || tool.includes('apply_migration')

/**
 * Is the antigen's target a thing worth a jewel? A table, column, function, file or tool name is;
 * the tool's own name (the fallback when a call names nothing), a shell variable, a verb the
 * classifier cut from a command (`push`, `commit`) and a bare Notion or session id are not.
 */
export function mintableTarget(a: Antigen): boolean {
  const t = a.target.trim()
  if (t === '') return false
  const lower = t.toLowerCase()
  if (lower === a.tool.toLowerCase() || lower === shortTool(a.tool).toLowerCase()) return false
  if (BUILT_IN_TOOLS.has(lower)) return false
  if (t.includes('$')) return false
  if (HEX_ID.test(t)) return false
  if (t.includes('/') || t.includes('\\')) return true
  if (t.includes(':')) return true
  if (t.includes('.')) return true
  return isSqlTool(a.tool)
}

/** The guard scripts witness can tell are installed. */
export const COLUMN_GUARD = 'supabase-sql-columns.py'
export const SHELL_GUARD = 'shell-guard.py'
export const CONTRACT_GUARD = 'agent-contract.py'
const GUARD_NAMES: readonly string[] = [COLUMN_GUARD, SHELL_GUARD, CONTRACT_GUARD]

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Which estate guards a set of settings files wire as PreToolUse hook commands. Each text is parsed
 * on its own; one that is not JSON, or not the settings shape, adds nothing.
 */
export function installedGuards(settingsTexts: readonly string[]): Set<string> {
  const found = new Set<string>()
  for (const text of settingsTexts) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      continue
    }
    const groups = isObj(parsed) && isObj(parsed.hooks) ? parsed.hooks.PreToolUse : undefined
    if (!Array.isArray(groups)) continue
    for (const group of groups) {
      const hooks = isObj(group) && Array.isArray(group.hooks) ? group.hooks : []
      for (const h of hooks) {
        const cmd = isObj(h) && typeof h.command === 'string' ? h.command : ''
        for (const name of GUARD_NAMES) if (cmd.includes(name)) found.add(name)
      }
    }
  }
  return found
}

/** The settings files witness may read: the managed one on each platform, then the user's. */
export function SETTINGS_PATHS(home: string | undefined): string[] {
  const managed = [
    'C:/Program Files/ClaudeCode/managed-settings.json',
    '/etc/claude-code/managed-settings.json',
    '/Library/Application Support/ClaudeCode/managed-settings.json',
  ]
  const h = home === undefined ? '' : home.replace(/[\\/]+$/, '')
  return h === '' ? managed : [...managed, `${h}/.claude/settings.json`]
}

/** The guard a refusal's text names, or null when it names none of the three. */
function guardNamedBy(reason: string): string | null {
  if (/supabase column guar|supabase-sql-columns\.py/i.test(reason)) return COLUMN_GUARD
  if (/Agent contract|agent-contract\.py/i.test(reason)) return CONTRACT_GUARD
  if (/Refusing\b|Metered check\b|shell-guard\.py/i.test(reason)) return SHELL_GUARD
  return null
}

/**
 * Is the epitope one an installed guard already stops? An execute_sql 42703 or 23502 is the column
 * guard's work; a refusal by an estate guard is that guard doing its job. A jewel proposing a hook
 * for either would restate the guard.
 */
export function coveredByGuard(a: Antigen, guards: ReadonlySet<string>): boolean {
  if (a.tool.includes('execute_sql') && (a.code === '42703' || a.code === '23502')) return guards.has(COLUMN_GUARD)
  if (a.code === 'refused' && isEstateGuardRefusal(a.reason)) {
    const named = guardNamedBy(a.reason)
    return named !== null && guards.has(named)
  }
  return false
}

/**
 * The estate tooling owner (1.19): a new estate-wide jewel is stored in its slot. The mod names no
 * project (its public defaults are neutral, and the export refuses an estate repo's name): the owner
 * is the project that holds the mod's own source, `<repo>/mods/<mod>`, which on the author's machine
 * is the estate's tooling repository, or the `estateOwner` setting when it is set. A mod run from a
 * plugin cache has no such repository, so its estate jewels stay where they were seen.
 */
export function homeRepoName(pluginRoot: string): string | null {
  const parts = pluginRoot.split(/[\\/]+/).filter((p) => p !== '')
  if (parts.length < 3 || parts[parts.length - 2]?.toLowerCase() !== 'mods') return null
  return parts[parts.length - 3] ?? null
}

/** The owner's folder name: the setting when given, else the repository holding the mod; null for none. */
export function estateOwnerName(configured: string, pluginRoot: string): string | null {
  const named = configured.trim()
  return named !== '' ? named : homeRepoName(pluginRoot)
}

const SLOT_PREFIXES: readonly string[] = ['candidates:', 'repairs:', 'barnacles:', 'friction:']

/** The project part of a store key, without its prefix and without a `:<session>` suffix; null for another kind of key. */
function projectOfKey(storeKey: string): string | null {
  const prefix = SLOT_PREFIXES.find((p) => storeKey.startsWith(p))
  if (prefix === undefined) return null
  const rest = storeKey.slice(prefix.length)
  // A project key may itself hold a colon (`c:/work/proj`); a session suffix is a colon after the last slash.
  const slash = rest.lastIndexOf('/')
  const colon = rest.indexOf(':', slash + 1)
  return colon === -1 ? rest : rest.slice(0, colon)
}

const lastSegment = (project: string): string => project.split(/[\\/]/).filter((p) => p !== '').pop() ?? project

/** The project in the store whose folder is named `owner` (any case), or null when no slot belongs to one or there is no owner. */
export function ownerProject(storeKeys: readonly string[], owner: string | null): string | null {
  if (owner === null || owner.trim() === '') return null
  const want = owner.trim().toLowerCase()
  for (const k of storeKeys) {
    const project = projectOfKey(k)
    if (project !== null && lastSegment(project).toLowerCase() === want) return project
  }
  return null
}
