# witness

A Claude Code mod that separates what an agent says it did from what the session can show it did.

A coding agent says "done" both when it has done the thing and when it only believes it has, and in a long session the two read the same. A `sed` prints success and the replacement never lands; a subagent reports a migration applied; a turn ends with "all fixed". witness keeps a ledger of your asks and counts one as done only when the session holds evidence for it: a read-back of what was written, or your own words. Everything else stays visibly unproven.

It is a plugin of function hooks. It draws one line above the prompt (the band), with a small companion beside it, and writes a summary of what was and was not proven into the session log at the end.

witness raises the cost of an unproven "done"; it does not make one impossible. Its checks are mechanical text matches and two small model passes, and an agent set on passing them can. The section "What it does not prove" lists each gap found in the code.

## Terms

- **Ask**: one thing you asked for in a prompt, or a checkbox goal in the session's own log.
- **Watch**: one session's ledger of asks and claims, from its start (or the last `/wrap`) to its end.
- **Claim**: a turn in which the agent says something is done.
- **Pale**: claimed but not proven. A claim or an ask that is proven **develops**, like a photograph, and an ask that has developed is **witnessed**.
- **Mark**: one line of a write's new text, used as its fingerprint when the write is read back.
- **Print**: the end-of-session summary witness writes into the session log.

## How it verifies

Every ask is in one of three states: **open** (nobody has claimed it), **pale** (claimed but not proven) or **witnessed** (proven). An ask can also be **dropped**. These are the rules that move an ask between the states:

1. **Asks are recorded from your prompts.** A Haiku side pass reads each prompt and records the asks in it. Pasted blocks are cut out of the prompt before the pass sees it. Text you quote inside your own words is left in, and the pass is told to ignore it. Standing instructions ("explain as we go") are not asks. The checkbox goals in the session's own log are added too.
2. **A claim is detected by its words.** A turn counts as a claim when its answer uses a word from a fixed list (done, fixed, shipped, pushed, merged, updated, completed, passing and others), not negated and not inside code. A Haiku pass then decides which asks the claim covers.
3. **A write never certifies itself.** A claim over writes stays pale until a read of the same target comes after each write: a file read, a SELECT, a fetch. A read of a folder covers the writes under it, a test run covers every file, and a read later in the same shell call (`sed -i ...; grep ...`) counts.
4. **The read-back must show the new content** (since 1.15). Where the new text of a write is known (an Edit, a Write, a literal `sed -i` replacement), the mark is the longest line of the new text that the old text does not contain, 8 to 80 characters. A read-back develops the write only if its output shows that mark. A read that still shows the old text marks the claim **contradicted**, and it stays pale even when the asks matched to it have been confirmed some other way.
5. **Citations through the `confirm` tool are checked.** The agent reports a finished ask through a `confirm` tool and cites evidence. One kind is a tool call from this session, made after the ask and without an error, together with words that appear in that call's output and not in its input. The other is words you typed after the ask, found in one of your last 50 prompts. A subagent's report, or any agent's or workflow's result, is never accepted as evidence.
6. **An unproven "done" is chased once.** If a claim is left pale, the next prompt carries one line asking the agent to confirm it.
7. **The print.** At `/wrap`, and before the close command (`/close` by default), witness writes the print: asks witnessed, pale and open, contradicted claims, held writes, and friction. The main session then settles what is done and says what each open line waits on.

## What it does not prove

These limits matter as much as the rules above. Each is read from the code of 1.19.0.

- **Witnessed means evidenced, not correct.** A read-back shows that the target holds the new text. It does not show that the change is right, or that the ask was understood.
- **A citation is checked for presence, not relevance.** The confirm tool checks that the cited call exists, came after the ask, did not error, and that the quoted words are in its output and not in its input, as a plain text match (`hooks/evidence.ts`). It does not check that the call read anything the ask was about. A write's own success message ("File created successfully") or the output of `git status` can be cited.
- **A command can compute its own proof.** The not-in-input rule stops a command that echoes its own text. It does not stop one that builds its output, such as `echo ver$(echo ified)`, which prints "verified".
- **Your words are matched as text.** A citation of your words needs only a fragment of 6 or more characters found in one of your last 50 prompts after the ask. Nothing checks what the words meant.
- **The agent can drop asks through the session log.** Through the confirm tool, only your words can drop an ask. But a goal taken from the session log is dropped when its checkbox is marked `[-]` or the goal is deleted, and the close triage, which the agent writes into the log, can drop any ask it quotes (`hooks/asks.ts`).
- **A claim over no writes develops on any call.** A claim is only checked against the writes it covers. A turn that made no writes, but read something, and then says "all fixed" is recorded as developed (`hooks/witness.ts`).
- **A claim without the words is never seen.** A turn that ends "all set" or "ready for review" makes no claim, so nothing goes pale and nothing is chased. Which asks a claim covers is decided by a Haiku pass, and if it matches none, or only an easy one, the claim is judged on those alone.
- **Asks are read by a model.** If the extraction pass misses or misreads an ask, witness never knows it was there.
- **The content check is one line.** The mark stands for the whole write, so one changed line of a large edit stands for all of it, and a MultiEdit is marked by its last edit only. Only the first 1,500 and last 2,500 characters of a read's output are kept, so a mark in the middle of a long read is not seen and the write stays pale.
- **Not every write gets a content check.** If witness cannot take a mark from a write, it falls back to presence, and any later read of the same target develops it. That covers text too short to mark, a pure deletion, a `sed` with a backreference or several scripts, and every write outside a file (SQL, an API call).
- **A test run counts as a read-back of every file.** It shows no file text, so it develops a marked write on presence. Whether the tests cover the change is not checked.
- **The SQL hold covers one tool.** It judges the queries of the `execute_sql` MCP tool (and any named in `sqlTools`). The same statement sent through `psql` in a shell, or as a migration, is not held.
- **Some behaviour is tested but not yet seen live.** Each CHANGELOG entry ends with what is "owed a live look". For 1.19.0 that is: a plain push leaving the companion calm, a citation of the last answer of a four-question AskUserQuestion, the settings read on Windows, and two real sessions moving between the slow and fast sonar beat. For 1.15.0, a contradicted claim in the pane is still owed.

## Checking it yourself

```
claude plugin validate <path to witness>
claude plugin test <path to witness>
```

On 2026-11-29, with Claude Code 2.1.332, the suite ran 987 tests across 68 files: 983 pass and 4 fail. The four failures test how the band is drawn, not verification. Expect them, and treat any other failure as a regression:

- `hooks/register.test.ts`: "a note from beneath is recorded once in the print's Notes taken, under HEADS UP" and "a ticket band still standing beneath is dropped, and a note beneath it is voiced".
- `hooks/register13.test.tsx`: "wide: the band keys itself, the guest takes a 44-column column, the engine node stands outside it" and "narrow: the guest stands above and Naut wears the horns for that draw".

`claude plugin validate` passes with warnings. These are TypeScript type errors in the test files, where the test fixtures have fallen behind the plugin engine's types, and a missing plugin icon.

The verification rules are tested in these files:

- `hooks/evidence.test.ts`: the confirm tool. The not-in-input rule, a report never counting as evidence, calls made before the ask.
- `hooks/content.test.ts`: content marks. The old text still showing, a `sed -i` that never landed, the fallback to presence.
- `hooks/witness.test.ts`: the claim ledger.
- `hooks/asks.test.ts`: the asks ledger.
- `hooks/sql.test.ts`: the SQL hold.

No test covers a command that computes its own output, or a citation of a call unrelated to the ask. Both pass today, as described above.

## The rest of it

Around the ledger, witness does four more jobs. Each is described in full in `docs/REFERENCE.md`.

- **The SQL hold.** An `execute_sql` UPDATE or DELETE with no RETURNING clause is held for your answer: add RETURNING, let it through once, or cancel. A headless run or a subagent has nobody to ask, so there it is refused. witness never approves a call that another guard has stopped.
- **The safelight.** The companion (a nautilus, or a flask) turns red while a write is held, when a citation fails to check out, when a statement returns far more rows than it named, and when another session wrote the same file within five minutes of your own write. Before an irreversible call, part of its shell blushes to show who could undo it: you, someone only in part, or nobody.
- **Friction memory.** Friction that recurs across sessions shows as **barnacles** on the shell: a refused write, a call that keeps failing, an MCP tool's error. So does a failed call followed by the call that cured it (a repair pair). A pattern seen in at least two sessions, and covered by nothing already installed, is proposed as a hook or skill candidate, shown as a **jewel**. Nothing is built, washed or dismissed without your ruling.
- **The sonar.** When several sessions run on one machine (each is a **pod**), it reports files they both wrote and Notion pages one rewrote after another read them, and lets you hand work between sessions with `/hand`. It reports after the fact, up to about a minute late, and never locks or blocks.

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

witness reads your prompts, the session's tool calls and their results, the open session log and your Claude Code settings. It writes the print into the session log, its own store in Claude Code, a per-day token usage file under `~/.claude/state/witness-usage/` and, with the sonar on, heartbeat files under `~/.claude/state/witness-sonar/`. Its side passes run on Haiku, and each sees only what it is given: the prompt with pasted blocks cut out (text quoted inside your own words is sent), and short excerpts of answers and tool output. The full list is under Footprint in `docs/REFERENCE.md`.

## Cost

witness's own spend is its Haiku side passes. Over five days of ordinary use on the author's machine (2026-10-07 to 2026-10-11, on versions up to 1.11), the side passes were about 1.86 million of the sessions' 42.6 million tokens of new material, about 4.4%, with cache reads left out. At API list prices that is about $0.28 against about $864 for the sessions' own model turns. These figures are computed, not billed. Versions 1.12 to 1.19 changed the side passes, and the cost has not been measured on them. The usage files let you sum the same figures for your own machine.

## Development

The pure modules in `hooks/` each have a `*.test.ts` beside them. `hooks/register.tsx` is the hooks module, the only file that calls the engine.

## Contributing

Issues and pull requests are welcome. witness is developed in a separate source repository and published here at each release, so the maintainer applies an accepted pull request there, with credit in the CHANGELOG, rather than merging it here.

## Security

To report a vulnerability, see `SECURITY.md`. Please do not open a public issue for one.

## License

MIT. Copyright (c) 2026 Bradley Higginson. See `LICENSE`.
