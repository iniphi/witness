// Content-checked claims (1.15). A write whose new text is known (an Edit's
// new_string, a Write's content, a sed -i replacement) carries a short mark: a line
// of the new text that the old text does not hold, and, where the old text is known,
// a line of it the new text does not hold. A later read develops the write only when
// its output shows the new mark; a read that shows the old mark and not the new one
// contradicts it. A grep that still finds the old text is no longer a read-back.
// Pure: no DOM, no Node, no $; never mutates.

import type { ContentMark, Touch } from '../types'
import { ALL_FILES, normPath } from './classify'

/** A mark shorter than this, once whitespace is collapsed, says too little to check: none is kept. */
export const MIN_MARK = 8
/** A mark is at most this long: the head of its line, so a long line still matches in a cut window. */
export const MARK_MAX = 80

/** Text as a read shows it: JSON-escaped quotes and newlines undone, whitespace collapsed, lower case. */
export function flat(text: string): string {
  return text
    .replace(/\\+"/g, '"')
    .replace(/\\+[nt]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** The longest line of `text` that `other` does not hold, flattened and cut to MARK_MAX; null below MIN_MARK. */
export function markOf(text: string, other = ''): string | null {
  const rest = flat(other)
  const lines = text
    .split(/\r?\n/)
    .map((l) => flat(l).slice(0, MARK_MAX))
    .filter((l) => l.length >= MIN_MARK && !rest.includes(l))
  if (lines.length === 0) return null
  return lines.reduce((a, b) => (b.length > a.length ? b : a))
}

function mark(next: string, prev = ''): ContentMark | undefined {
  const fresh = markOf(next, prev)
  if (fresh === null) return undefined
  const old = prev === '' ? null : markOf(prev, next)
  return old === null ? { fresh } : { fresh, old }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

// sed's s command: a delimiter, the pattern, the replacement, flags. Only a literal
// replacement is marked (a & or a backslash names text the mark cannot spell), and
// the pattern is an old mark only when it holds no regex metacharacter.
const SED_S = /^s(.)(.*?)(?<!\\)\1(.*?)(?<!\\)\1[a-z0-9]*$/i
const REGEX_META = /[.*[\]^$\\+?(){}|]/

/** The quoted words of one shell segment, quotes removed. */
function shellWords(seg: string): string[] {
  const out: string[] = []
  const re = /'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+)/g
  for (let m = re.exec(seg); m !== null; m = re.exec(seg)) out.push(m[1] ?? m[2] ?? m[3] ?? '')
  return out
}

/** A command cut at its separators (&&, ||, |, ;, newline) outside quotes. */
function segments(command: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote = ''
  for (let i = 0; i < command.length; i++) {
    const c = command[i] ?? ''
    if (quote !== '') {
      if (c === quote) quote = ''
      cur += c
    } else if (c === "'" || c === '"') {
      quote = c
      cur += c
    } else if (c === ';' || c === '\n' || c === '|' || (c === '&' && command[i + 1] === '&')) {
      out.push(cur)
      cur = ''
      if (command[i + 1] === c) i++
    } else cur += c
  }
  return [...out, cur]
}

type SedEdit = { files: string[]; mark: ContentMark }

/** Each `sed -i 's/a/b/' file...` in a command: its files and the mark of its replacement. */
export function sedEdits(command: string): SedEdit[] {
  const edits: SedEdit[] = []
  for (const seg of segments(command)) {
    const ws = shellWords(seg.trim())
    if ((ws[0] ?? '').replace(/^.*\//, '') !== 'sed') continue
    const args = ws.slice(1)
    if (!args.some((a) => /^-[a-z]*i/i.test(a) || a.startsWith('--in-place'))) continue
    let script: string | null = null
    let scripts = 0
    const files: string[] = []
    for (let i = 0; i < args.length; i++) {
      const a = args[i] ?? ''
      if (a === '-e' || a === '--expression') {
        scripts++
        script = args[++i] ?? ''
      } else if (a.startsWith('-')) continue
      else if (script === null) {
        scripts++
        script = a
      } else files.push(a)
    }
    // Several scripts: which one a read should show is not known, so none is marked.
    const s = scripts === 1 ? SED_S.exec(script ?? '') : null
    if (s === null || files.length === 0) continue
    const [, , pattern = '', replacement = ''] = s
    if (/[&\\]/.test(replacement)) continue
    const fresh = markOf(replacement)
    if (fresh === null) continue
    const old = REGEX_META.test(pattern) ? null : markOf(pattern, replacement)
    edits.push({ files, mark: old === null ? { fresh } : { fresh, old } })
  }
  return edits
}

/** Does the file write `target` name this sed file argument (the same path, or a path ending in it)? */
function names(target: string, file: string): boolean {
  const f = normPath(file)
  return f !== '' && (target === f || target.endsWith(`/${f}`))
}

/**
 * The marks of a call's writes, by index (undefined: no mark, so presence still
 * develops it). Only file writes are marked, and only from a tool whose new text
 * is in its input.
 */
export function writeMarks(tool: string, input: Readonly<Record<string, unknown>>, writes: readonly Touch[]): Array<ContentMark | undefined> {
  const forFile = (m: ContentMark | undefined) => writes.map((w) => (w.kind === 'file' ? m : undefined))
  switch (tool) {
    case 'Edit':
      return forFile(mark(str(input.new_string), str(input.old_string)))
    case 'Write':
      return forFile(mark(str(input.content)))
    case 'NotebookEdit':
      return forFile(mark(str(input.new_source)))
    case 'MultiEdit': {
      const edits = Array.isArray(input.edits) ? (input.edits as Array<Record<string, unknown>>) : []
      const last = edits[edits.length - 1]
      return forFile(last === undefined ? undefined : mark(str(last.new_string), str(last.old_string)))
    }
    case 'Bash': {
      const edits = sedEdits(str(input.command))
      if (edits.length === 0) return writes.map(() => undefined)
      return writes.map((w) => (w.kind === 'file' ? edits.find((e) => e.files.some((f) => names(w.target, f)))?.mark : undefined))
    }
    default:
      return writes.map(() => undefined)
  }
}

/** A test run reads every file but shows none of their text: it keeps presence. */
export const showsText = (read: Touch): boolean => read.target !== ALL_FILES

/**
 * What a covering read's output says of a marked write: `shown` (the new mark is in
 * it), `contradicted` (the old mark is, the new one is not), or `silent`. A write with
 * no mark, or a read that shows no text (a test run), is `shown`: presence, as before.
 */
export function verdict(read: Touch, output: string | undefined, m: ContentMark | undefined): 'shown' | 'contradicted' | 'silent' {
  if (m === undefined || !showsText(read)) return 'shown'
  const seen = flat(output ?? '')
  if (seen.includes(m.fresh)) return 'shown'
  return m.old !== undefined && seen.includes(m.old) ? 'contradicted' : 'silent'
}
