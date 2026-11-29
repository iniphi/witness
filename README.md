# witness

A Claude Code mod that separates what an agent says it did from what the session can show it did.

A coding agent says "done" both when it has done the thing and when it only believes it has, and in a long session the two read the same. A `sed` prints success and the replacement never lands; a subagent reports a migration applied; a turn ends with "all fixed". witness keeps a ledger of your asks and counts one as done only when the session holds evidence for it: a read-back of what was written, or your own words. Everything else stays visibly unproven.

It is a plugin of function hooks. It draws one line above the prompt, with a small companion beside it, and writes a summary of what was and was not proven into the session log at the end.

## How it verifies

Every ask is in one of three states: **open** (nobody has claimed it), **pale** (claimed but not proven) or **witnessed** (proven). The rules that move an ask between them:

1. **Asks are recorded from your prompts.** A Haiku side pass reads each prompt and records the asks in it. Text you quote or paste is cut out first, and standing instructions ("explain as we go") are not asks. The checkbox goals in the session's own log are added too.
2. **A write never certifies itself.** When the agent claims something is done, the claim stays pale until a *later* read of the same target lands: a file read, a SELECT, a fetch.
3. **The read-back must show the new content** (since 1.15). Where the new text of a write is known (an Edit, a Write, a literal `sed -i` replacement), witness takes a mark from it: the longest line of the new text that the old text does not contain, 8 to 80 characters. A read-back develops the claim only if its output shows that mark. A read that still shows the old text marks the claim **contradicted**, and it stays pale even when the asks matched to it have been confirmed some other way.
4. **Citations are checked, not trusted.** The agent reports a finished ask through a `confirm` tool and must cite evidence: a tool call from this session plus words that appear in that call's *output and not in its input*, so a command cannot manufacture its own proof. A citation also fails if the call came before the ask or errored. The other kind of evidence is your own words, typed after the ask. Only your words can mark an ask dropped.
5. **A subagent's report is a claim, never evidence.** It stays pale until the main session reads back what the report rests on.
6. **An unproven "done" is chased once.** If a turn calls something done without proof, the next prompt carries one line asking the agent to confirm it.
7. **The print.** At `/wrap`, and before the close command (`/close` by default), witness writes a print into the session log: asks witnessed, pale and open, contradicted claims, held writes, and friction. The main session then settles what is done and says what each open line waits on.

## What it does not prove

These limits matter as much as the rules above.

- **Witnessed means evidenced, not correct.** A read-back shows that the target holds the new text. It does not show that the change is right, or that the ask was understood.
- **Not every write gets a content check.** If witness cannot take a mark from a write, it falls back to presence, and any later read of the same target develops the claim. That covers text too short to mark, a pure deletion, a `sed` with a backreference or several scripts, and every write outside a file (SQL, an API call).
- **A test run counts as a read-back.** It shows no file text, so it develops a marked write on presence. Whether the tests cover the change is not checked.
- **Asks are read by a model.** If the extraction pass misses or misreads an ask, witness never knows it was there. A paraphrased citation is accepted only when exactly one live ask clearly matches.
- **Some behaviour is tested but not yet seen live.** Each CHANGELOG entry ends with what is "owed a live look". Several 1.15 to 1.19 behaviours (a contradicted claim in the pane, the slow sonar beat between two real sessions) pass their tests but have not been watched in a real session.

## Checking it yourself

```
claude plugin validate <path to witness>
claude plugin test <path to witness>
```

On 2026-11-29 the suite ran 987 tests across 68 files: 983 pass and 4 fail. The four failures are display tests of the band, not of verification: two in `hooks/register.test.ts` (a ticket band left beneath witness, and a note from beneath) and two in `hooks/register13.test.tsx` (the guest seam's layout).

The verification rules are tested in these files:

- `hooks/evidence.test.ts`: the confirm tool. The not-in-input rule, a report never counting as evidence, and calls made before the ask.
- `hooks/content.test.ts`: content marks. The old text still showing, a `sed -i` that never landed, the fallback to presence.
- `hooks/witness.test.ts`: the claim ledger.
- `hooks/asks.test.ts`: the asks ledger.
- `hooks/sql.test.ts`: the SQL hold.

## The rest of it

Around the ledger, witness does four more jobs. Each is described in full in `docs/REFERENCE.md`.

- **The SQL hold.** An `execute_sql` UPDATE or DELETE with no RETURNING clause is held for your answer: add RETURNING, let it through once, or cancel. A headless run or a subagent has nobody to ask, so there it is refused. witness never approves a call that another guard has stopped.
- **The safelight.** The companion (a nautilus, or a flask) turns red while a write is held, when a citation fails to check out, when a statement returns far more rows than it named, and when another session wrote the same file within five minutes of your own write. Before an irreversible call, part of its shell blushes to show who could undo it: you, someone only in part, or nobody.
- **Friction memory.** Friction that recurs across sessions shows as barnacles on the shell: a refused write, a call that keeps failing, an MCP tool's error. So does a failed call followed by the call that cured it (a repair pair). A pattern seen in at least two sessions, and covered by nothing already installed, is proposed as a hook or skill candidate (a jewel). Nothing is built, washed or dismissed without your ruling.
- **The sonar.** When several sessions run on one machine, it reports files they both wrote, Notion pages one rewrote after another read them, and lets you hand work between sessions with `/hand`. It reports after the fact, up to about a minute late, and never locks or blocks.

## Install

From a terminal:

```
claude plugin marketplace add https://github.com/iniphi/witness
claude plugin install witness@iniphi-witness
```

Or at the prompt of a terminal session:

```
/plugin install witness --marketplace iniphi/witness
```

Answer `y` to add the marketplace and choose a scope. Install it once: two copies loaded in one session would run every hook twice. Every setting is optional; the table is in `docs/REFERENCE.md`.

## Commands

- `/undone` lists every ask in this watch as witnessed, pale or open.
- `/wrap` ends the watch, writes the print into the session log and hands it to the main session to settle.
- `/tackle` puts a prompt for a run over the undone asks into the prompt box. It never sends on its own.
- `/witness` opens a pane in which the companion shows what it is watching.
- `/barnacles`, `/jewels`, `/reds`, `/pods`, `/hand` and `/wear` cover friction, candidates, the safelight log, the sonar and costumes. See `docs/REFERENCE.md`.

## What it reads, writes and sends

witness reads your prompts, the session's tool calls and their results, the open session log and your Claude Code settings. It writes the print into the session log, its own store in Claude Code, a per-day token usage file under `~/.claude/state/witness-usage/` and, with the sonar on, heartbeat files under `~/.claude/state/witness-sonar/`. Its side passes run on Haiku, and each sees only what it is given: the prompt with quoted and pasted text cut out, and short excerpts of answers and tool output. The full list is under Footprint in `docs/REFERENCE.md`.

## Cost

witness's own spend is its Haiku side passes. Over five days of ordinary use on the author's machine (2026-10-07 to 2026-10-11, on versions up to 1.11), the side passes were about 1.86 million of the sessions' 42.6 million tokens of new material, about 4.4%, with cache reads left out. At API list prices that is about $0.28 against about $864 for the sessions' own model turns. These figures are computed, not billed, and have not been measured again since. The usage files let you sum the same figures for your own machine.

## Development

The pure modules in `hooks/` each have a `*.test.ts` beside them. `hooks/register.tsx` is the hooks module, the only file that calls the engine.

## Contributing

Issues and pull requests are welcome. witness is developed in a separate source repository and published here at each release, so the maintainer applies an accepted pull request there, with credit in the CHANGELOG, rather than merging it here.

## Security

To report a vulnerability, see `SECURITY.md`. Please do not open a public issue for one.

## License

MIT. Copyright (c) 2026 Bradley Higginson. See `LICENSE`.
