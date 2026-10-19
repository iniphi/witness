// Pure helpers for register.tsx. The engine follows `$` only into functions of the
// hooks module's own file, so everything that calls `$` lives there; what can be
// decided from plain data lives here, where tests reach it.

import type { Ask, Ledger, LogBinding, LogTouchKind } from '../types'
import { PRINT_END, cleanText, counts } from './asks'
import {
  DEFAULT_CLOSE_COMMANDS,
  DEFAULT_PERSON,
  DEFAULT_SESSIONS_DIR,
  ESTATE_TACKLE_SKILL,
  isCloseCommand as isConfiguredClose,
  personRef,
  under,
} from './config'
import { CONFIRM_TOOL } from './evidence'
import { normPath, paleCount } from './witness'

export const HELPER_TIMEOUT_MS = 45_000
export const SIDE_PASS = { model: 'haiku', effort: 'low', timeoutMs: 20_000 } as const
export const PRINT_HEADING = '## Witness print'

let seq = 0

/** Ids unique within the session: time, a counter, and a little noise. */
export function newIds(now: number, n: number, prefix: string): string[] {
  return Array.from({ length: n }, () => {
    seq += 1
    const noise = Math.random().toString(36).slice(2, 6)
    return `${prefix}${now.toString(36)}${seq.toString(36)}${noise}`
  })
}

/** The store key for a project: its folder, lower-case, forward slashes. */
export function projectKey(cwd: string): string {
  return cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export const ROOT_WALK_MAX = 40

/**
 * The repository root of a folder (1.11.1, "Repo root, retire stray"): the nearest folder at or above
 * `cwd` holding a `.git` entry (a folder, or a file as in a git worktree), forward slashes, case kept;
 * null when none is found within ROOT_WALK_MAX levels. `exists` is injected so this stays pure; a check
 * that throws counts as absent. A drive root comes back as `C:` and the filesystem root as ''.
 */
export async function rootOf(cwd: string, exists: (path: string) => Promise<boolean>): Promise<string | null> {
  let dir = cwd.replace(/\\/g, '/').replace(/\/+$/, '')
  for (let i = 0; i < ROOT_WALK_MAX; i += 1) {
    if (await exists(`${dir}/.git`).catch(() => false)) return dir
    const cut = dir.lastIndexOf('/')
    if (cut < 0) return null
    dir = dir.slice(0, cut)
  }
  return null
}

export function storeKeys(key: string): {
  carry: string
  friction: string
  barnacles: string
  candidates: string
  scrubbed: string
  repairs: string
} {
  return {
    carry: `carry:${key}`,
    friction: `friction:${key}`,
    barnacles: `barnacles:${key}`,
    candidates: `candidates:${key}`,
    // When each barnacle key was last scrubbed off the shell (/barnacles, 1.1): epoch ms by key.
    scrubbed: `scrubbed:${key}`,
    // The project's repair pairs (1.2): a failed call and the call that cured it, newest last.
    repairs: `repairs:${key}`,
  }
}

/** The session-log folder: config `sessionsDir` under the session's folder (default .claude/sessions). */
export function sessionsDir(cwd: string, dir: string = DEFAULT_SESSIONS_DIR): string {
  return under(cwd, dir)
}

/** Text that may reach the session log or a prompt: one line, whitespace collapsed. */
export function askText(text: string): string {
  return cleanText(text)
}

// ---- the session log this watch follows (1.1) ----
//
// Until 1.1 the log was found by listing the sessions folder: every log touched since the
// session started, newest name first, the first one not closed. Two sessions in one repo
// then converged on the newest open log (seen 2026-10-09: a side session took the main
// session's Goals as its own asks and wrote its print into the main session's log). Now
// the watch binds to a log only by the main loop's own file calls.

/** One session-log touch: the log's path as the fs takes it, and what touched it. */
export type LogTouch = { path: string; by: LogTouchKind }

const LOG_TOOLS: ReadonlyMap<string, LogTouchKind> = new Map([
  ['Write', 'write'],
  ['Edit', 'edit'],
  ['Read', 'read'],
])
const LOG_RANK: Readonly<Record<LogTouchKind, number>> = { read: 1, edit: 2, write: 3 }

/**
 * A file call's path as the fs takes it: forward slashes, `.` and `..` resolved, relative
 * under the session's folder, and on Windows Git Bash's `/c/x` as `C:/x`.
 */
export function logPath(raw: string, cwd: string): string {
  const slashed = raw.trim().replace(/\\/g, '/')
  const windows = /^[A-Za-z]:/.test(cwd.trim())
  const drive = windows ? slashed.replace(/^\/([A-Za-z])(?=\/|$)/, (_m: string, d: string) => `${d.toUpperCase()}:`) : slashed
  return under(cwd, drive)
}

/** Two paths name one file: case, slashes and Git Bash's `/c/` aside (normPath). */
export function sameFile(a: string, b: string): boolean {
  return normPath(a) === normPath(b)
}

/**
 * The session log a main-loop file call touched: a `.md` file directly under the sessions
 * folder, by a Write (it created the log), an Edit or a Read (it opened one). Any other
 * tool, a nested folder, another folder or another kind of file is null. The caller passes
 * only the main loop's own calls that did not fail: a subagent's call binds nothing.
 */
export function logTouch(
  tool: string,
  input: Readonly<Record<string, unknown>>,
  cwd: string,
  dir: string = DEFAULT_SESSIONS_DIR,
): LogTouch | null {
  const by = LOG_TOOLS.get(tool)
  const raw = input.file_path
  if (by === undefined || typeof raw !== 'string' || raw.trim() === '') return null
  const path = logPath(raw, cwd)
  const cut = path.lastIndexOf('/')
  if (cut <= 0 || !/.\.md$/i.test(path.slice(cut + 1))) return null
  return sameFile(path.slice(0, cut), sessionsDir(cwd, dir)) ? { path, by } : null
}

/**
 * The binding after one log touch. Unbound, the touch binds. The same log keeps the
 * stronger touch. Another log displaces the binding only with a stronger touch (a Write
 * outranks an Edit, which outranks a Read), or with a Write once the bound log is closed
 * (a /task after a /close); so a Read of another log never displaces a Write. Returns
 * `current` itself when nothing changes.
 */
export function bindLog(current: LogBinding | null, touch: LogTouch, at: number, boundOpen = true): LogBinding | null {
  if (current === null) return { path: touch.path, by: touch.by, at }
  const stronger = LOG_RANK[touch.by] > LOG_RANK[current.by]
  if (sameFile(current.path, touch.path)) return stronger ? { ...current, by: touch.by, at } : current
  if (stronger || (touch.by === 'write' && !boundOpen)) return { path: touch.path, by: touch.by, at }
  return current
}

/** Whether bindLog's answer turns on the bound log being open: a Write of another log over a Write. */
export function needsOpenCheck(current: LogBinding | null, touch: LogTouch): boolean {
  return current !== null && current.by === 'write' && touch.by === 'write' && !sameFile(current.path, touch.path)
}

export function isOpenLog(text: string): boolean {
  return !text.includes('## Session Closed')
}

/** New asks from the side pass's texts; `source` 'build' for its multi-session list (0.6.0). */
export function freshAsks(
  texts: readonly string[],
  ids: readonly string[],
  at: number,
  source: 'ask' | 'build' = 'ask',
): Ask[] {
  return texts.map((text, i) => ({
    id: ids[i] ?? `a${at}-${i}`,
    text: cleanText(text),
    source,
    state: 'open',
    claimId: null,
    at,
  }))
}

/**
 * The asks a "done" answer may claim: open ones, and ticked goals still without a claim.
 * Never a build: a turn does not finish a multi-session build, and /close makes it a to-do.
 */
export function claimable(asks: readonly Ask[]): Ask[] {
  return asks.filter(
    a => a.source !== 'build' && (a.state === 'open' || (a.state === 'claimed' && a.claimId === null)),
  )
}

/**
 * Replaces the log's witness print, or appends one. The print ends with PRINT_END,
 * and only the text up to that marker is replaced, so notes written after a first
 * /wrap survive a second. A print without the marker (none should exist) is
 * replaced only up to the next heading.
 */
export function withPrint(text: string, section: string): string {
  const at = text.indexOf(PRINT_HEADING)
  if (at === -1) return `${text.replace(/\s*$/, '')}\n\n${section.trim()}\n`
  const marker = text.indexOf(PRINT_END, at)
  if (marker !== -1) {
    const tail = text.slice(marker + PRINT_END.length)
    return `${text.slice(0, at)}${section.trim()}${tail}`
  }
  const after = text.indexOf('\n## ', at + PRINT_HEADING.length)
  const tail = after === -1 ? '' : text.slice(after)
  return `${text.slice(0, at)}${section.trim()}\n${tail}`
}

/** The undone: open, or claimed but never witnessed. A build is not undone work for this session. */
export function undone(asks: readonly Ask[]): Ask[] {
  // Nor is an ask the close triage made a to-do (0.8.0): it lives on the board now.
  return asks.filter(
    a => a.source !== 'build' && a.settled === undefined && (a.state === 'open' || a.state === 'claimed'),
  )
}

/**
 * `/close` (Bradley, S162: "why on wrap and not on close as well?"): the close skill
 * reads the session log, so the companion writes its print there first, as /wrap does.
 */
export function isCloseCommand(text: string, commands: readonly string[] = DEFAULT_CLOSE_COMMANDS): boolean {
  return isConfiguredClose(text, commands)
}

/** The title every /tackle prompt opens with; its text is the companion's own list, never new asks. */
export const TACKLE_TITLE = 'Tackle the undone asks the witness holds for this session:'
/** The estate's first line: the title run as an /agile board (1.0: only where the estate is present). */
export const TACKLE_HEADER = `${ESTATE_TACKLE_SKILL} ${TACKLE_TITLE}`

/** The first line: the title, after the skill that runs it when one is named. */
export function tackleHeader(skill: string | null): string {
  return skill === null || skill === '' ? TACKLE_TITLE : `${skill} ${TACKLE_TITLE}`
}

/**
 * Whether a prompt is a /tackle run the companion wrote. Mining it re-recorded the
 * asks it lists as new ones (seen live S162: the three finished goals came back as
 * "Verify or finish ..." duplicates), so the side pass skips it.
 */
export function isTacklePrompt(text: string): boolean {
  return text.trim().replace(/^\/\S+\s+/, '').startsWith(TACKLE_TITLE)
}

/**
 * /tackle (Bradley, S162): the undone asks as an /agile run for this session to
 * direct. It goes into the prompt box for Bradley to read and send, never straight
 * to the model, and done still means witnessed. Null when nothing is undone.
 */
/**
 * The run opens with a sweep (Bradley, S163): much of what the witness holds is already
 * done and its evidence is often already in the context window, so dismissing on evidence
 * comes before slicing, and an agent is only for what survives it.
 */
export const SWEEP_FIRST =
  'First, before any agent: sweep. For every item, gather evidence from what is already in the context window and from the live stores, and dismiss straight off, with mcp__witness__confirm, every item that is already done; only what survives the sweep is sliced, and only it may get an agent.'

export function tacklePrompt(asks: readonly Ask[], skill: string | null = ESTATE_TACKLE_SKILL): string | null {
  const todo = undone(asks)
  if (todo.length === 0) return null
  const items = todo.map((a, i) => {
    const pale = a.state === 'claimed' ? ' (claimed done, never verified: verify it or finish it)' : ''
    return `${i + 1}. ${cleanText(a.text)}${pale}`
  })
  return [
    tackleHeader(skill),
    SWEEP_FIRST,
    ...items,
    'Done means witnessed: close each item with a read-back of what it changed (a test run, a fetch, a re-read). Leave anything only I can witness, such as a layout, for my look, and anything that needs my own hands (a login, a payment, a recording) for me: list it as mine, never give it to an agent.',
  ].join('\n')
}

const PASTED = /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g
const TACKLE_END = 'Done means witnessed'

/**
 * What the Ammonite's `send` writes (ammonite 0.5: its SEND_PREFIX, then the case as a bold title
 * and `- ` points). A literal, not an import: one plugin never imports from another's folder.
 */
const AMMONITE_SENT = 'The Ammonite objects: "'
const CASE_TITLE = /^\s*\*\*.+\*\*\s*$/
const CASE_POINT = /^\s*- /

/**
 * A sent Ammonite heckle and the case under it cut (1.3.7, ruled by Bradley 2026-10-11: "quoted, no
 * ask"). They are the Ammonite's words, and the case's last point says what to do, which must never
 * become his ask. The objection runs to the last quote on its line, and the case is the bold title
 * line and the `- ` lines straight after it. His own words before, after the quote, or after the
 * case are kept. A paste with the prefix edited away is ordinary text.
 */
export function withoutAmmonite(text: string): string {
  const at = text.indexOf(AMMONITE_SENT)
  if (at === -1) return text
  const lines = text.slice(at + AMMONITE_SENT.length).split('\n')
  const first = lines[0] ?? ''
  const close = first.lastIndexOf('"')
  const after = close === -1 ? '' : first.slice(close + 1)
  let i = 1
  if (CASE_TITLE.test(lines[i] ?? '')) {
    i++
    while (i < lines.length && CASE_POINT.test(lines[i] ?? '')) i++
  }
  const tail = [after, ...lines.slice(i)].join('\n')
  return withoutAmmonite(`${text.slice(0, at)} [the Ammonite's objection] ${tail}`)
}

/**
 * A prompt with what Bradley quoted cut out: a pasted block, and a /tackle prompt quoted
 * inside his own words (seen live, S166: pasting 405_85labs' /tackle to talk about it minted
 * five of 85labs' asks as his). A /tackle prompt sent whole is skipped before this.
 */
export function withoutQuoted(text: string): string {
  const unpasted = withoutAmmonite(text.replace(PASTED, ' [pasted text] '))
  const title = unpasted.indexOf(TACKLE_TITLE)
  if (title === -1) return unpasted
  const skill = /\/\S+\s+$/.exec(unpasted.slice(0, title))
  const at = skill === null ? title : title - skill[0].length
  const end = unpasted.indexOf(TACKLE_END, at)
  const lineEnd = end === -1 ? -1 : unpasted.indexOf('\n', end)
  const tail = end === -1 || lineEnd === -1 ? '' : unpasted.slice(lineEnd)
  return `${unpasted.slice(0, at)} [a quoted /tackle prompt] ${tail}`
}

/**
 * The print, when no session log is open at /close, on the /close prompt itself as a note
 * the close skill reads (a field report: 604_wasgenring's light protocol keeps none, so
 * Step 4b had nothing to triage). A session opened without /start has no log until /close
 * writes one (2026-10-18, three sessions), so the note never says the project keeps none.
 */
export function closePrintNote(print: string, estate = true): string {
  const settle = estate ? 'triage it in /close Step 4b' : 'settle it'
  return [
    `witness: no session log was open when /close was typed, so the watch print could not be written into one. It follows here: ${settle} as if it stood in the log, and give the verdicts in the close summary.`,
    '',
    print.trim(),
  ].join('\n')
}

/** The first line of the prompt /wrap submits; its text is the companion's own print, never new asks. */
export const WRAP_READ_HEADER = 'witness /wrap: the watch is printed. Read it and settle what it lists.'

export function isWrapReadPrompt(text: string): boolean {
  return text.trim().startsWith(WRAP_READ_HEADER)
}

/**
 * What /wrap hands the main session (Bradley, 2026-10-08: "it would also be nice for the
 * main session to automatically read the printed work"): the print itself, and what to do
 * with each line. Submitted as a turn of its own; settling only, no new work.
 */
export function wrapReadPrompt(
  print: string,
  logPath: string | null,
  person: string = DEFAULT_PERSON,
  closeName = '/close',
): string {
  const who = personRef(person)
  const where =
    logPath === null
      ? 'It was not written to a session log (none is open for this session); the undone were kept for the next watch.'
      : `It is written into ${logPath}.`
  return [
    WRAP_READ_HEADER,
    where,
    `For every line not marked [x]: if it is done, read it back now and confirm it with ${CONFIRM_TOOL}; if ${who} called it off, drop it with ${CONFIRM_TOOL} and outcome "dropped", citing those words; otherwise leave it open and say in one line what it waits on. Builds stay for ${closeName} to make to-dos.`,
    'Start no new work. Then report in a few lines: what was confirmed, what was dropped, what stays open.',
    '',
    print.trim(),
  ].join('\n')
}

export function tally(asks: readonly Ask[], ledger: Ledger): string {
  const c = counts([...asks])
  const claims = ledger.claims.length
  const carried = c.carried > 0 ? `, ${c.carried} carried undone` : ''
  const builds = c.builds > 0 ? `, ${c.builds} build${c.builds === 1 ? '' : 's'} for the to-do list` : ''
  return `asks ${c.done}/${c.total} witnessed, ${c.pale} pale${carried}${builds}; claims ${claims - paleCount(ledger)}/${claims} witnessed`
}
