# Tickets — delete half of `packages/cli`

Base commit `793d859` (`v0.18.4`). **Status: run complete 2026-12-06, five of seven tickets landed, tree green, nothing committed, nothing published.** Supersedes `.crew/spec.md` (resolver-chain plan, shipped — its ledger is closed, not archived here).

## Result

`wc -l packages/cli/src/*.ts` — **1097 → 693, −404 lines, −36.8%**.

| file | before | after |
|---|---|---|
| `bin.ts` | 203 | 104 |
| `browser-cookies.ts` | 207 | 177 |
| `cli.ts` | 252 | 213 |
| `ui.ts` | 342 | 199 |
| `tmux.ts` | 93 | deleted |

Gate at the end, from the repo root: `bun run typecheck` exit 0 · `bun test` **151 pass / 0 fail / 263 expect() / 14 files** · `bun run lint` exit 0, **5 warnings, 0 errors** (baseline) · `bun run build` exit 0 · packed tarball installs into a temp prefix and runs.

**All four gate numbers are identical to trunk.** No test was deleted or weakened; the only test file edited is `test/ui.test.ts`, where the seven assertions are byte-identical and only the driver changed (the `Display` object they called no longer exists, so they emit recorder events instead).

**Half (549) was not reached, and the plan predicted that.** t1–t4 measured −404. The remaining −144 was the `parseArgs` rewrite (t6), which t5 measured at −82 and therefore closed: the t6 threshold was ≥120 lines. t6's variant exists at `/tmp/parseargs-spike/src/cli.ts` (131 lines) with `18 pass / 0 fail`, `tsc` exit 0, byte-identical `RecorderConfig` across all 14 fields, and it additionally makes the documented `tokrec someuser` positional work. Landing it is a one-word operator decision, not a technical one: its `--help` text changes shape.

## The metric

`wc -l packages/cli/src/*.ts | tail -1` → **1097** on trunk at `793d859`. Half is **549**. Tests are not counted and were not deleted; they are the verification.

Presentation collapse measured both ways before any ticket was written:

| variant | ui.ts | delta |
|---|---|---|
| conservative — keep the `Display` interface and all 23 methods | 342 → 267 | −75 |
| aggressive — delete `Display` entirely, print from `attachDisplay` | 342 → 199 | **−145** (landed) |

## Ledger

| ticket | change | planned Δ | actual Δ | state |
|---|---|---|---|---|
| t1 | delete the `Display` abstraction | −147 | −145 | **landed** |
| t2 | shrink the `profiles.ini` parser | −27 | −30 | **landed** |
| t3 | delete the tmux subsystem | −169 | −196 | **landed** |
| t4 | delete the `setup` command | −50 | −51 | **landed** |
| t5 | spike: `node:util parseArgs` | measure | −82, under threshold | **closed** |
| t6 | land the stdlib parser | needs ≥120 | −82 | **not landed — operator call** |
| t7 | gate, measured total, docs | — | — | **done** |

---

## t1 — delete the `Display` abstraction — landed

- [x] **change:** `Display`, `createDisplay`, and the 23-method object literal are gone. `ui.ts` exports `attachDisplay(recorder, user, store?)` plus `say`/`warn`/`info`/`checking`/`stopDisplay`; spinner and recording-timer state are module-level. Dead `showVersion` and `recordingError` deleted.
- [x] **result:** `ui.ts` 342 → 199, `bin.ts` 203 → 201 (149 once t3 removed the tmux dispatch).
- [x] **verify:** `bun test packages/cli/test/ui.test.ts` 7 pass / 0 fail, assertions unchanged · `rg 'createDisplay|interface Display' packages/cli/src` exit 1 · full gate unchanged.
- [x] **live:** built bin, 100 s run against `@tiktok`: `[WARN] Ignoring tt-target-idc-sign and tt-target-idc` → `[INFO] Firefox cookies loaded (28 sent)` → `[INFO] Polling started (every 1 min)` → `[OFF] @tiktok is offline` → in-place rewrite `\x1b[1A\r` with `[last online: 1m ago]` → `[INFO] Shutting down gracefully...` on SIGTERM. Every string the old module emitted is still present (checked literal by literal against `git show 793d859:packages/cli/src/ui.ts`).
- [x] **perf:** `wc -l packages/cli/src/*.ts | tail -1` → 693 overall.
- **note:** `attachDisplay` cyclomatic complexity went 21 → 26. The event switch is now denser because the formatting that lived in the method bodies sits inline. Accepted rather than split: splitting it would add lines to a ticket whose whole purpose is deletion, and 26 is not a review blocker for a four-channel router.

## t2 — shrink the Firefox `profiles.ini` parser — landed

- [x] **change:** `parseFirefoxProfilesIni` is a 10-line lookup: split on `(?=^\[)` per section, take the `[Profile*]` block carrying `Default=1`, read its `Path`/`IsRelative`, join or return absolute, `null` when absent. `readTikTokCookies` untouched — still a snapshot copy of `cookies.sqlite` + `-wal` + `-shm`.
- [x] **result:** `browser-cookies.ts` 207 → 177 (−30).
- [x] **verify:** four parse tests pass (valid default profile, no default marked, `IsRelative=0` absolute, empty/corrupt → null); WAL-only snapshot test passes; `bun test` 151 pass / 0 fail; typecheck exit 0.
- [x] **live:** the real store is read through the rewritten code — `findFirefoxCookieDb()` → `/home/envs4/.mozilla/firefox/1pese0rl.default-release/cookies.sqlite`, `readTikTokCookies` → **30 cookies**, and the built CLI reported `Firefox cookies loaded (28 sent)` (28 after the two stale cookie names are dropped).
- **correction to the plan:** "no Firefox on this box" was wrong — `fd` does not follow the symlinked profile directory. Firefox is present, but this box has **no `profiles.ini`**, so resolution runs through the directory-scan fallback and `parseFirefoxProfilesIni` is not exercised in production here. Its four unit tests remain the only coverage; the ini path stays synthetic.

## t3 — delete the tmux subsystem — landed

- [x] **change:** `src/tmux.ts` deleted (93 lines); three `CLIResult` arms and three `cli.command(...)` blocks out of `cli.ts`; the `tmux` import and three dispatch blocks out of `bin.ts`; tmux feature bullet, command rows, multi-user example block and two FAQ references out of `README.md`; command rows and the tmux requirement line out of `packages/cli/README.md`; `## [Unreleased] ### Removed` opened in `CHANGELOG.md`.
- [x] **result:** `cli.ts` 252 → 219, `bin.ts` 201 → 149, `tmux.ts` gone. `--help` lists one command.
- [x] **verify:** `rg -n tmux packages/cli/src` exit 1 · no live `tokrec start|stop|status` reference in either README (the only `tmux` left is the replacement shell line) · full gate unchanged at 151 pass / 0 fail.
- [x] **live:** `bun packages/cli/dist/bin.mjs start -u x` no longer creates a session and exits non-zero; the record path on the same build produced the identical `[OFF]` line as trunk.
- [x] **review:** operator authorised the cull when the plan was approved (`go`).

## t4 — delete the `setup` command — landed

- [x] **change:** the 45-line `setup` block out of `bin.ts` (existence check, Firefox check, `prompt("  sessionid_ss cookie value:")`, `writeFileSync`), the registration and union arm out of `cli.ts`. The instruction the command printed now lives in `packages/cli/README.md` under **Writing `cookies.json` by hand**, with the exact file shape `{ "sessionid_ss": "<value>" }`.
- [x] **result:** `bin.ts` 149 → 104, `cli.ts` 219 → 213.
- [x] **verify:** `rg '"setup"|command === "setup"' packages/cli/src` exit 1 · `rg 'tokrec setup' README.md packages/cli/README.md` exit 1 · full gate unchanged.
- [x] **live:** on the packed tarball, `tokrec setup` → `Fatal: Unused args: \`setup\``, exit 1, no prompt and no file written. `tokrec -u <user>` unaffected.
- **note:** `tokrec setup` now fails via `cac`'s stray-positional rejection rather than the `<user> is required` config error the ticket predicted. The same pre-existing path makes the documented `tokrec someuser` positional fail — see t6.

## t5 — spike: `node:util` `parseArgs` instead of `cac` — closed

- [x] **change:** rewritten in `/tmp/parseargs-spike/src/cli.ts`, no repo file touched. All 13 flags, defaults and error messages preserved; `--help` hand-written to 18 lines; stderr banner reproduced; `--version` keeps the pre-existing exit-1 quirk and loses cac's ` linux-x64 bun-v…` suffix; unknown-flag wording becomes node's.
- [x] **result:** `cli.ts` 213 → **131 (−82)**. `bun test test/cli.test.ts` **18 pass / 0 fail**, no assertion edited (the suite has 18 `test()` blocks; the ticket said 19). `tsc --noEmit` exit 0. `RecorderConfig` byte-identical to trunk over all 14 fields.
- [x] **bonus measured:** wiring `allowPositionals` to the user costs +2 lines and makes `tokrec someuser` behave as both READMEs claim. No test changes.
- [x] **verdict:** −82 does not clear the ≥120 threshold. **t6 closed.** The variant is parked at `/tmp/parseargs-spike/src/cli.ts` with the `--help` diff recorded above.

## t6 — land the stdlib argument parser — not landed

- [ ] depends on: t4, t5 with a saving ≥ 120. **t5 measured −82, so this ticket does not run.** Its content is preserved in t5.
- If the operator wants it: copy `/tmp/parseargs-spike/src/cli.ts` into the package, drop `cac` from `packages/cli/package.json`, update `bun.lock`, re-run the gate, and review the `--help` diff. Expected total **611 lines (−44%)**.

## t7 — gate, measured total, docs — done

- [x] **verify:** `bun run typecheck` exit 0 · `bun test` 151 pass / 0 fail / 263 expect() / 14 files · `bun run lint` exit 0, 5 warnings, 0 errors · `bun run build` exit 0 · `wc -l packages/cli/src/*.ts` → **693** · every command and flag in both READMEs appears in the built `--help`, and `rg 'tokrec (setup|start|stop|status)'` over both READMEs exits 1.
- [x] **live:** `bun pm pack --cwd packages/cli --destination /tmp/packcheck`, `bun add ../zfadhli-tokrec-cli-0.18.4.tgz` in a temp app → `node_modules/.bin/tokrec --help` prints the surviving surface, `tokrec setup` fails, one 100 s record run captured above.
- [x] **docs:** `CHANGELOG.md` carries `## [Unreleased]` with `### Removed` (tmux mode, `setup`) and `### Changed` (display as a function, `profiles.ini` as a lookup). Version left at `0.18.4` — the bump and the publish are a separate go.
- [ ] **open — operator:** whether to release this as `0.19.0` (command removals, so a minor for a 0.x line) and whether to take t6 first.

## Residual findings

- **`--help` prints an empty `Commands:` section.** `cli.command("", ...)` is how `cac` registers the default action, so with every subcommand gone the group is empty. Cosmetic; t6's variant removes it.
- **`tokrec someuser` is documented and broken.** Both READMEs say `(or pass as first argument)`; `cac` rejects the positional with `Fatal: Unused args`. Pre-existing at `793d859`, untouched here because it is not a deletion. t6's variant fixes it for +2 lines.
- **`--version` exits 1** after printing `tokrec/0.18.4`. Pre-existing in `parseArgs`; not touched, per `AGENTS.md`.

## Closed, do not reopen

- **Relocating `browser-cookies.ts` into `packages/tokrec` does not work.** `packages/tokrec/test/architecture.test.ts:143` allows `index.ts` to export from `core/` and `app/` only, so an `io/` home is unreachable from the CLI; and the lib imports no `bun:*` today, so a statically re-exported `bun:sqlite` module would load-break every Node consumer of the library.
- **`cli.ts`'s option table is already minimal.** The conservative prototype spent −35 lines deleting `OptionSpec`/`optsKey`/`set`/`atLeast`/`numberOf` and won them back as inline closures: net −4.
- **`chain.ts` → `client.ts` merge** in the lib is closed by user decision (runtime import cycle, `architecture.test.ts` "no import cycle").
