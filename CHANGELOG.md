# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.19.0] — 2026-12-06

`packages/cli/src` loses 484 lines (1097 → 613, −44%) and its `cac` dependency. `packages/tokrec` is unchanged and is republished only to keep the pair on one version.

### Removed

- **tmux mode.** `tokrec start`, `tokrec stop`, and `tokrec status` are gone, along with `src/tmux.ts`. One shell line replaces them: `tmux new -d -s tokrec-user 'tokrec -u user'`. The reason is that the subsystem was three commands and 93 lines of process supervision built on top of one tool, none of it covered by a test, while `record` is the surface people actually run. `tokrec -u <user>` is unchanged.

- **The `setup` command.** `tokrec setup` was a 45-line interactive prompt whose only lasting effect was writing `./cookies.json`. The record path already prints `[WARN] No TikTok cookies found — log in at tiktok.com in Firefox or create cookies.json` when no store has a session, and `packages/cli/README.md` now documents the three-line file to write by hand. `./cookies.json` and the Firefox store are resolved exactly as before, in the same order.

### Changed

- **The terminal display is a function, not an object.** `ui.ts` no longer exposes a 23-method `Display` interface and the `createDisplay()` factory that implemented it: `attachDisplay()` prints, and `say`/`warn`/`info`/`checking`/`stopDisplay` cover the record flow's own lines. Every emitted line is unchanged, including the `[LOCK]` wording and the in-place rewrite of the `[OFF]` line. `showVersion` and `recordingError` were dead and are gone. `ui.ts` 342 → 199 lines.

- **The Firefox `profiles.ini` parser is a lookup, not a state machine.** `parseFirefoxProfilesIni` now finds the `[Profile*]` block carrying `Default=1` and reads its `Path`/`IsRelative` values, instead of walking the file line by line. Same four behaviors, same null cases. `browser-cookies.ts` 207 → 177 lines. `readTikTokCookies` still reads through a snapshot of `cookies.sqlite` plus its `-wal` and `-shm`.

- **Arguments are parsed by Node's stdlib `parseArgs`, not `cac`.** `cli.ts` 213 → 133 lines and `cac` leaves the dependency list. `--help` is now a hand-written 18-line block that exits 0; it used to exit 1 after printing, because the missing-user throw fired behind it. Every flag, default and validation message is unchanged, and `RecorderConfig` is byte-identical for argv that parsed before.

### Fixed

- **`tokrec someuser` works.** Both READMEs have always said the username may be passed as the first argument, and `cac` rejected it with `Fatal: Unused args: \`someuser\``. The stdlib parser takes positionals, so the documented form now produces the same config as `-u someuser`.

## [0.18.4] — 2026-12-06

### Changed

- **The tick policy lives in `core/verdict.ts`.** `core/plan.ts` held only
  `TickFacts`, `TickPlan`, and `planTick`, and it imported its own domain types
  back from `verdict.ts`. `verdictOf` answers what a tick's facts mean and
  `planTick` answers what to do next, so they now sit in one module whose header
  states that split. `core/` goes from five modules to four and now has no
  imports at all, satisfying the purity rule by construction rather than by
  convention.

  No public change: `src/index.ts` never exported the tick types.

## [0.18.3] — 2026-12-06

### Fixed

- **The Firefox cookie store is read through a snapshot.** Opening
  `cookies.sqlite` read-only fails with `disk I/O error` while Firefox holds it,
  and the swallowed error surfaced as `No TikTok cookies found — log in at
  tiktok.com in Firefox` — an operator was told to log in again when the cookies
  were there. A running browser also keeps the table schema together with the
  newest rows in an un-checkpointed `-wal`, so the main file alone answers
  `no such table: moz_cookies`. `readTikTokCookies` now copies `cookies.sqlite`
  with its `-wal` and `-shm` into a temp directory and reads that. Measured on the
  live profile: direct open `disk I/O error`, snapshot 30 cookies.

- **`[LOCK]` reports the refusal instead of naming a reason.** `room/info`
  answers `4003110` for a room that has already finished, and for a client
  carrying no cookies at all — the same 75 bytes — so the status never
  established that a room was age- or login-gated. The line now says what was
  observed, `room/info refused this session (status_code 4003110)`, and leaves
  out the clause naming a store when no store had a session, where it used to
  read `no cookie store is not eligible`.

### Changed

- **README `[LOCK]` section and `packages/cli/README.md`** describe the refusal
  as measured: a generic `4003110` whose answer is per session, not proof of an
  age gate. The `tt-target-idc` tip no longer claims the stale value is what
  causes `4003110`.

## [0.18.2] — 2026-12-05

### Changed

- **README rewritten against the shipped behaviour**, with a hand-authored SVG
  hero (`assets/readme/hero.svg`, 1200×308) built from a real terminal run.
  The old page documented an API that no longer exists — 15 events named
  `recording:end` and `checking` (the recorder has four channels: `verdict`,
  `record`, `progress`, `failure`), 71 tests (145), `--normalize` on by default
  (it is off), `-o` defaulting to `./recordings` (it is `.`), a duplicated
  cookies section, and a tip recommending `tt-target-idc` in `cookies.json` —
  the value that makes `room/info` answer `4003110`. The CLI is documented as
  Bun-only, the library as ESM that also imports under Node.

### Fixed

- **`resolveConfig` validates**, so `validateConfig` finally has a caller: a
  library consumer passing `user: ""` or `interval: 0` gets the same refusal
  the CLI gives instead of a recorder polling an empty username.

## [0.18.1] — 2026-12-05

### Changed

- **`./cookies.json` is now read before Firefox, not after.** The file wins
  whenever it exists in the working directory; Firefox is the fallback, and
  `-c <path>` still outranks both. A `cookies.json` is a deliberate choice and
  the Firefox session is whatever happened to be logged in, which `0.18.0`
  showed can be a different TikTok account — one eligible for a room and one
  refused with `4003110`. `tokrec setup` reports the same order, and both
  READMEs now describe it. The "Ignoring …cookies.json" warning is gone: it
  only existed to flag the inverted default.

- **`LOCK` names the cookie store that was refused.** `the Firefox session is
  not eligible; try another account with -c <cookies.json>`, or the path of the
  `cookies.json` that lost, so the message says which file to replace instead
  of only "another account".



`-c <cookies.json>` now does something. Last release blamed an age-gate for a
refusal that was really the wrong TikTok account.

### Fixed

- **An explicit `-c <path>` was ignored whenever Firefox had a session.** The
  recorder resolved cookies as `firefox ?? loadCookiesFile(cookiesPath)`, so
  auto-detection always won the flag. Measured on room `7715741255904545557`
  while live, same instant, same URL, same user agent: the Firefox session
  answered `status_code 4003110`; the session in `./cookies.json` answered
  `status_code 0` with a 57 KB manifest carrying an `.flv`. Those two stores
  were different TikTok accounts, and `4003110` is the refusing account's
  answer, not a property of the room — `tokgo` recorded it with the same URL
  and the same cookie strips, because it reads `./cookies.json` and nothing
  else. `resolveCookies()` now applies the order `-c`, then Firefox, then
  `./cookies.json`, and a `./cookies.json` that lost to another source is named
  in a warning instead of silently skipped.

- **`LOCK` said "age-protected/restricted" and sent a whole investigation down
  a dead end.** It now reports that this session is refused (age- or
  login-gated) and points at `-c <cookies.json>`, which is the thing that
  actually changes the outcome.

### Corrected

- The `0.17.0` note that "age-gated rooms are unaffected: `@ituxlek` still
  answers `4003110` with every idc value" was measured with one account only.
  The idc strip is still correct and still needed; the `4003110` on that room
  was the Firefox session's refusal, not a room gate.



Stops sending a cookie TikTok computes per session, which turned a login-gated
room into a false "private room". One new export.

### Fixed

- **The recorder sent TikTok's own routing hints, and they can poison room
  lookups.** `tt-target-idc` and `tt-target-idc-sign` are computed by TikTok
  per session; a value copied out of Firefox or `cookies.json` is stale by
  definition. Sent by hand, `tt-target-idc=useast2a` makes `room/info` answer
  `4003110` — the same refusal an age-restricted room returns — so a merely
  login-gated room was reported as private. Both names are now dropped before
  the cookie jar is seeded, the recorder logs one line about it, and the CLI
  says so on the terminal and reports how many cookies it actually sent
  (`Firefox cookies loaded (22 sent)`). The interactive setup no longer asks
  for `tt-target-idc` at all.

  Measured against `tokgo` (`internal/tiktok/client.go`), which strips the same
  two names for the same reason. Age-gated rooms are unaffected: `@ituxlek`
  still answers `4003110` with every idc value and with none.

### Added

- **`splitCookies(cookies) → { seed, stale }`** is exported, so a caller that
  builds its own cookie object can report a hint it is not sending instead of
  hardcoding the two names. Public API is now 8 runtime values and 18 types.

## [0.16.0] — 2026-12-05

Library slimming plus three bugs found by running the recorder against a real
live stream. Public API is unchanged — `packages/tokrec/src/index.ts` exports
the same 18 types and 7 values.

### Changed

- **Four single-consumer modules folded into their consumers**, deleting a file
  and an interface per seam: `app/abort.ts` → `new AbortController()`,
  `app/events.ts` → one typed literal over `node:events`,
  `io/media/convert.ts` → `createMediaConverter` in `io/media/ffmpeg.ts`, and
  `io/media/normalize.ts` → peaknorm's `normalizeFile()` called from the job.
- **Deduplication found on the way.** `logger` built two identical strings per
  line; `http`'s rate limiter was a factory for one closure; both `<script id=…>`
  extractors now share one helper; `fetchCheckAlive` no longer reimplements the
  GET/parse/refusal dance; the four-step SIGI → room/info → legacy →
  universal-data cascade reads as a flat list of attempts;
  `ResolvedConfig` became a type alias instead of restating `RecorderConfig`
  field for field.

  Net: 2714 → 2468 lines, 25 → 21 modules.

### Fixed

- **Segmented recordings failed after the capture finished.** A live `-s 1` run
  exited with `ENOENT: no such file or directory, stat '…_part1.mp4'`. ffmpeg
  writes the parts to the absolute pattern it is handed but lists them as
  basenames, and the job resolved those against the CLI's working directory —
  after already deleting the source `.ts`. The listing is now resolved against
  the recording's directory, and the source is unlinked only once every part is
  on disk and readable.
- **Normalization ignored the stop-time grace cap.** The job now forwards its
  signal to peaknorm, so `POST_REMUX_GRACE_MS` bounds a loudnorm pass too.
  peaknorm resolves rather than rejects on abort, so an aborted normalize is no
  longer logged as completed.
- **The polling monitor leaked an abort listener per interval.** `sleep()`
  dropped its listener only when the signal fired, so a long recording
  accumulated one per poll and tripped `MaxListenersExceededWarning` on stderr.
  One exit path now clears the timer, removes the listener, and resolves.

## [0.15.2] — 2026-10-19

Documentation only. No source, build, or public API change; both packages are
bumped together so the READMEs below reach their npm pages.

### Added

- **README for each package.** `@zfadhli/tokrec` and `@zfadhli/tokrec-cli` were
  published without one, so both npm pages were blank. The library README
  documents `createRecorder`, all 16 config fields with their defaults, the four
  event channels, the controller, and the exported surface. The CLI README
  documents the five commands, all 14 flags, and the two cookie sources.
  Both describe the code as it is, not as the root README claimed: four event
  channels (not "15 events"), 136 tests (not "71+"), and the units split where
  the library takes seconds and `-d` takes minutes.

### Changed

- `.gitignore` covers `.agents/`, `.pi/` and `skills-lock.json` — local agent
  tooling, not package content.

## [0.15.1] — 2026-10-19

CLI packaging fix. `@zfadhli/tokrec` is unchanged from 0.15.0 and is not
republished.

### Fixed

- **`@zfadhli/tokrec-cli@0.15.0` could not be installed.** Its published
  manifest carried `"@zfadhli/tokrec": "workspace:^"` — the Bun workspace
  protocol, which npm does not implement, so every `npm install` of the package
  died with `EUNSUPPORTEDPROTOCOL: Unsupported URL Type "workspace:"`. The
  release now packs with `bun pm pack`, which rewrites the range to `^0.15.0`,
  and publishes that tarball with `npm publish <tarball>` so the manifest ships
  as packed. `0.15.0` of the CLI is deprecated.

### Changed — CI

- The publish workflow skips a package whose version is already on the registry,
  so a retry after a partial release finishes the run instead of failing on
  `EPUBLISHCONFLICT`.

## [0.15.0] — 2026-10-19

Version: `0.15.0`. Internal restructuring plus one fix that landed on `main`
after 0.14.0. **No public API change** — the exports of `@zfadhli/tokrec` are
identical to 0.14.0; everything below is `src/` layout, deleted internals, and
CLI wiring.

### Fixed

- **Ctrl+C remuxes the partial recording again.** 0.14.0's `AbortScope` threaded
  one signal through both the download and its post-processing, so `stop()`
  aborted the shared signal before `RecordingJob` was constructed and the `.ts`
  was never converted — `pendingRemuxes` had been deleted with it. Post-processing
  now has its own scope with a 10-minute grace: Ctrl+C still aborts the download
  immediately, and the partial recording is still remuxed to `.mp4` before the
  process exits.

### Changed — internal only

- **Seven bands → three.** `src/` is now `core/` (pure: verdict, plan, format
  helpers, error type, `Logger` contract), `io/` (http, tiktok, media) and
  `app/` (recorder, job, loop, abort, events, config, logger).
  `test/architecture.test.ts` enforces the 3×3 matrix, `PURE = [core]`, and a
  barrel that may only re-export from `core/` + `app/`.
- **`ports/` deleted.** `HttpClient`/`HttpBody` are declared once, in
  `io/http.ts`, which also absorbed the rate limiter; `WebcastReader`,
  `RoomApiResult`, and `RoomFacts` live beside the client that implements them.
- **One result shape.** `domain/media.ts` deleted — `DownloadResult` was
  `RecordedFile`, `ProgressInfo` is now the named `DownloadProgress`; the second
  `runFfmpeg` copy is gone and `io/media/ffmpeg.ts` owns every FFmpeg call
  (`Converter.segment()` included, so `RecordingJob` no longer builds argv).
- **`session/stream.ts` deleted** — a nine-argument pass-through to
  `downloadStream`; the HLS label and output-dir creation moved into the
  downloader.
- **`session/recorder-state.ts` deleted.** Its six-state transition table
  re-encoded `Phase` and logged-then-ignored illegal moves; status is a plain
  object. `session/recorder-events.ts` became a typed façade over `node:events`.
- **Discovery: seven files → three** (`chain.ts`, `page.ts`, `fallback.ts`).
- **TikTok client.** `session/probe.ts` → `io/tiktok/client.ts`,
  `createTikTokApi`/`TikTokApi` → `createTikTokClient`/`TikTokClient`, and the
  dead `getRoomId` is gone along with `TickFacts.stopRequested` and `planTick`'s
  `{kind: "stop", why: "user"}` arm — a user stop is a signal, not a verdict.
- **Config.** `normalizeConfig`'s conditional return type is the named
  `ResolvedConfig` returned by `resolveConfig()`.
- **CLI.** One `OPTIONS` table declares each recorder flag and its parsing; the
  record-flow display wiring moved from `bin.ts` into `ui.attachDisplay()`.

### Numbers

| | before | after |
|---|---|---|
| `packages/tokrec/src` | 33 modules / 2859 lines | 25 modules / ≈2700 lines |
| `packages/cli/src` | 5 modules / 959 lines | 5 modules / 1040 lines |
| test suite | 13 files / 135 tests | 13 files / 136 tests |

The CLI grew: the option table is one multi-line row per flag where the old
code had two compact shapes, and `ui.ts` now owns the display wiring.

## [0.14.0] — 2026-10-19

Version: `0.14.0`. The project is still pre-1.0, so the event, error, and
recorder-status changes below are semver-legal in a minor release.

### BREAKING

- **16 recorder events → 4** — `checking`, `tick`, `recording:*`, `download:*`,
  `segmenting:*`, `converting:*`, `converted`, `normalize:*`, and `error` are
  replaced by `verdict`, `record`, `progress`, and `failure`. `record` is a
  discriminated union on `phase`, `progress` on `kind`.
- **`Verdict` replaces `LiveInfo`** — the public event now carries
  `{ reason, room, stream, evidence, failure }`. `LiveInfo`, `toLiveInfo`, and
  `getLiveInfo` are deleted; use `getVerdict` or the `verdict` event.
- **`TikTokError.kind` → `.code`** — 11 values collapse to the 5 actually
  constructed: `config-error`, `ffmpeg-not-found`, `ffmpeg-error`, `aborted`,
  `unknown`. `AppErrorKind` is removed.
- **`RecorderStatus.state`** is now `Phase` and adds `"segmenting"`; the
transition table allows recording → polling directly after a job finishes.

### Added

- **`AbortScope`** — one signal per run, passed through HTTP, Webcast, page
  fetches, FFmpeg, and the poll sleep. `stop()` now aborts in-flight work
  instead of waiting out the 15 s request timeout or a pending download.
- **`RecordingJob`** — owns its own post-processing promises and exposes an
  idempotent `finish()`. The shared `pendingRemuxes` array and the eight-field
  `ProcessingDeps` surface are gone.
- **`policy/tick.ts`** — pure `planTick(verdict, facts)`; the session maps
  `poll | hold | record | stop` to effects.

### Changed

- **Segmenting reads FFmpeg's own CSV segment list**
  (`-segment_list pipe:1 -segment_list_type csv`) instead of scanning the
  output directory with `readdirSync` and a filename regex. File names and
  `utimes` timestamps are unchanged.
- **Post-recording processing moved from `session/post-processing.ts` into
  `session/job.ts`**.

## Previous unreleased work (included in 0.14.0)

### Changed

- **Package split** — `@zfadhli/tokrec` is now the library only (programmatic API), and the CLI (`tokrec` bin) moved to `@zfadhli/tokrec-cli`.
- **Removed `./cli` subpath export and deep imports** — breaking, pre-1.0. Import the CLI from `@zfadhli/tokrec-cli` instead.
- **CLI install and one-off commands now use `@zfadhli/tokrec-cli`** — e.g. `npm install -g @zfadhli/tokrec-cli` and `npx @zfadhli/tokrec-cli`.
- **Age-protected LIVES are now reported explicitly** — age-protected rooms show as restricted instead of being confused with offline or a missing stream URL.
- **CLI colors and spinner come from `yoctocolors` and `yocto-spinner`** — `@zfadhli/koko-cli` is dropped; args are parsed with `cac` directly. Flags and output text are unchanged. Non-TTY runs now print one plain line per state change instead of `\r`/ANSI rewrites, and skip per-tick text updates.

## [0.13.0] — 2026-07-06

### Changed

- **Audio normalization disabled by default** — `--normalize` is now opt-in.
  Previously normalization ran automatically after every conversion. To enable,
  pass `--normalize` explicitly.

## [0.12.2] — 2026-07-05

### Fixed

- **execa v9 breaking changes** — `signal` option renamed to `cancelSignal`; stdout
  encoding defaults to UTF-8 which corrupted binary MPEG-TS data. Switched
  `pipeFfmpegSegment` to `child_process.spawn` for raw binary output.
- **FFmpeg stream download 0 bytes** — TikTok's CDN requires session cookies and
  a `Referer` header to serve the stream. Added `-user_agent`, `-headers`, and
  `-cookies` FFmpeg input options (before `-i`) with the user's TikTok cookies.

### Changed

- **Graceful tmux stop** — `tokrec stop` now sends Ctrl-C and waits for pending
  conversions (up to 10 min) before force-killing the session.
- **Pending remux timeout** — increased from 60s to 10 min to accommodate long
  streams with audio normalization.
- **Default output directory** — changed from `./recordings` to `.` (current directory).

## [0.12.1] — 2026-07-05

### Changed

- **Removed positional username support** — `tokrec <user>` no longer works. Use `tokrec -u <user>` or `tokrec --user <user>` instead.
- **Removed cookies.json from git history** — real cookie values were exposed in a public repo. History rewritten via `git filter-repo`. Added `cookies.example.json` with placeholder values.
- **Removed .opencode folder from git** — added to `.gitignore`.

## [0.12.0] — 2026-07-05

### Added

- **tmux background recording** — new `start`, `stop`, `status` subcommands for
  running the recorder in tmux sessions that survive terminal close. Each user
  gets an independent session (`tokrec-{user}`), allowing multiple concurrent
  recordings. Use `tmux attach -t tokrec-{user}` to view live output.
- **execa dependency** — replaced all `node:child_process.spawn` usage with
  `execa` for cleaner promise-based process management, automatic stderr
  capture, and built-in abort signal handling.

### Changed

- **FFmpeg process spawning simplified** — `convert.ts` and `index.ts` each lost
  ~25 lines of manual Promise wrapping. `ffmpeg-utils.ts` streaming/backpressure
  logic preserved with execa swap.

## [0.11.5] — 2026-06-17

### Changed

- **Source code reorganized into `core/` + `lib/` structure** — `src/` now has
  three top-level entries: `index.ts` (library API, was `lib.ts`), `bin.ts`
  (CLI binary entry, was `index.ts`), `lib/` (standalone utilities: config,
  utils, logger, ui, cli, browser-cookies), and `core/` (business logic:
  monitor, api/, recorder/). Import paths updated throughout. No behavioral
  changes.

### Fixed

- **`bun run dev` now works after reorg** — the `dev` script was still pointing
  to `src/index.ts` (now the library entry), which has no `main()` function.
  Updated to point to `src/bin.ts`.

## [0.11.4] — 2026-06-17

### Fixed

- **Duplicate version banner removed** — koko-cli's `createCLI` and `display.showVersion`
  both printed a version line at startup. Now only koko-cli's styled banner is shown.

- **All Biome linter warnings resolved** — replaced 29 remaining `noExplicitAny`,
  `noNonNullAssertion`, and formatting issues across 7 source files.

### Changed

- **Terminal output uses colored bracket tags** — icons (`✔`, `ℹ`, `⚠`, `✘`) replaced with
  bold tags (`[OK]`, `[DONE]`, `[LIVE]`, `[INFO]`, `[OFF]`, `[WARN]`, `[ERR]`). New color
  palette: blue for info/offline, yellow bold for numbers/usernames/room IDs, cyan for
  filenames, bold green for success/LIVE. Spinners remain cyan.

## [0.11.3] — 2026-06-17

### Fixed

- **Pipe byte counter replaced with `statSync` for authoritative file size** —
  the in-memory counter in `pipeFfmpegSegment` (`totalBytes += chunk.length`)
  could diverge from actual disk writes under backpressure, where queued `data`
  events could fire synchronously after `resume()` before `pause()` took effect.
  Now `downloadStream` reads the real file size from disk via `statSync` after
  each segment and after `writer.end()` flushes — always accurate.

### Changed

- **Dependencies upgraded** — `@zfadhli/koko-cli` 0.1.0 → 0.2.1,
  `peaknorm` 0.5.1 → 0.7.0, `tsdown` 0.22.2 → 0.22.3.
- **Lefthook Git hooks added** — pre-commit runs typecheck + lint in parallel;
  pre-push runs test + build.
- **Configs restructured** — `biome.json` gains VCS integration and stricter lint
  rules; `tsconfig.json` adds `isolatedDeclarations`, `noImplicitOverride`, and
  `verbatimModuleSyntax`; `.gitignore` reorganized with dedicated sections.

## [0.11.2] — 2026-06-15

### Fixed

- **`--no-normalize` now actually disables normalization** — the action handler
  only checked truthiness (`if (opts.normalize)`), so passing `--no-normalize`
  was silently ignored and normalization stayed on (the default). Now the boolean
  value is propagated correctly.
- **Post-processing no longer trusts the pipe byte counter** — the early-return
  guard in `processRecording()` compared `result.size === 0` using the in-memory
  pipe counter, which could diverge from the actual bytes written to disk under
  backpressure or error-recovery paths. Now it reads the real file size from disk
  via `statSync`, so valid recordings are never skipped.

## [0.11.1] — 2026-06-15

### Changed

- **`--normalize` defaults now accurate in docs** — the README's CLI options table
  now correctly shows `on` (not `off`) for `--normalize`, and `libopus`/`96k` for
  the codec/bitrate defaults (matching the actual v0.10.0 behavior).

### Added

- **Version banner shown in README example** — the authentication output example
  now includes the `tokrec v0.X.Y` startup line.

## [0.11.0] — 2026-06-15

### Changed

- **CLI binary renamed from `tiktok-live-recorder` to `tokrec`** — the installed
  binary is now `tokrec` instead of `tiktok-live-recorder`. Update any scripts or
  aliases accordingly.

### Added

- **Version banner at startup** — the CLI now shows `tokrec v0.11.0` as the first
  line of output when running.

## [0.10.0] — 2026-06-14

### Changed

- **Normalize audio now uses peaknorm's defaults (libopus/96k)** — tokrec's
  hardcoded `aac`/`128k` defaults for `--normalize-codec` and
  `--normalize-bitrate` have been removed. When these flags are not
  explicitly provided, peaknorm's own defaults now apply: `libopus` audio
  codec at `96k` bitrate (previously `aac` at `128k`).

## [0.9.1] — 2026-06-14

### Changed

- **Consolidated download modules** — `download-stream.ts` and `download-hls.ts`
  (which were 90% identical) merged into a single `download.ts`. The only difference
  (log message prefix) is now a parameterized `label` argument.
- **Utilities centralized in `utils.ts`** — `findFfmpegPath` and `formatDuration`
  moved from `ffmpeg-utils.ts` to `utils.ts`, making the utility module the single
  source of truth for pure helper functions.
- **Removed `getFfmpegPath()` wrapper** — the orchestrator (`recorder/index.ts`) now
  calls `findFfmpegPath()` directly instead of wrapping it in a one-liner that only
  added an error message.
- **`ffmpeg-utils.ts` scoped to pipe-only** — after extracting general utilities, the
  module now only exports the core `pipeFfmpegSegment` primitive and its associated
  constants. Cleaner separation of concerns.
- **Removed no-op `updateProgress` from Display** — the `updateProgress()` method
  was already a no-op (the recording timer is driven by an independent `setInterval`).
  Removed from the `Display` interface and the event subscription in `index.ts`. The
  `download:progress` event is still available in the recorder's event system for
  API consumers.

## [0.9.0] — 2026-06-14

### Added

- **Recording elapsed timer** — during recording, the spinner now shows a
  live counter that ticks every second (`Recording... [1m 5s]`) instead of
  a static `Recording stream...` message. Elapsed time is now visible from
  the very first second instead of waiting for the first progress event.

### Changed

- **Audio normalization enabled by default** — `--normalize` is no longer
  needed; EBU R128 loudness normalization now runs automatically after
  every conversion. To disable, use `--no-normalize`.

### Fixed

- **Offline status delayed 3 minutes after stream end** — when a live stream
  ended, the recorder waited for the next poll tick (default 3 minutes) before
  reporting `@user is offline`. Now it immediately re-checks via the
  `check_alive` endpoint right after the recording finishes.
- **Misleading `[last check: ...]` label** — the offline repeat message now
  shows `[last online: ...]` instead of `[last check: ...]`, matching what
  the timestamp actually represents.

## [0.8.0] — 2026-06-14

### Added

- **Lightweight live check via `/webcast/room/check_alive/`** — new
  `fetchCheckAlive(roomId)` endpoint returns a tiny boolean response (~100 bytes)
  vs the multi-kilobyte `room/info` response. `isRoomAlive()` uses it as a
  cache-miss fallback. Down from kilobytes to ~100 bytes per check.
- **`--debug` CLI flag** — gates `[API_DEBUG]` log output to stderr for
  troubleshooting without spamming the console by default.
- **Token-bucket rate limiter** — limits API requests to `--rate` per second
  (default 5). Prevents WAF triggering on rapid polling or URL refresh loops.
- **Formal state machine** — validated `setState()` transitions enforce the
  lifecycle: `idle → polling → recording → converting → polling | stopped`.
  Prevents invalid state transitions with clear error messages.
- **`pendingRemuxes` background queue** — the `stop()` method now awaits
  in-flight conversion/segmenting promises with a 60-second timeout, ensuring
  they complete before the process exits.
- **Crash-safe MPEG-TS intermediate format** — switched download output from
  raw FLV to MPEG-TS. TS is fully repair-able and append-friendly. The file
  survives even if FFmpeg is killed mid-write.
- **Segmenting disabled by default** — `segmentMinutes` now defaults to 0
  (disabled). Simple TS→MP4 conversion is the default post-processing path.
- **Cookie source feedback** — startup now logs which cookie source was used
  (`ℹ Firefox cookies loaded` or `ℹ cookies.json loaded`).
- **Auto-exit after `-d` recording** — when a duration limit completes, the
  recorder now exits instead of going back to polling mode.
- **MP4 conversion result shown in terminal** — the `converted` event is now
  wired to the display, showing `✔ Converted: filename.mp4` on success.

### Fixed

- **Slardar WAF bypass** — the HTML page scrape on `www.tiktok.com` was blocked
  by the WAF. The detection now falls through to the `/api-live/user/room/`
  endpoint which is not behind the WAF, using a Firefox TLS fingerprint for
  the HTTP session.
- **`-d` duration limit ignored during long segments** — a single TikTok stream
  URL can stay alive for 90+ seconds. The duration check only ran between
  segments, so `-d 1` could overshoot by 30+ seconds. Fixed by passing
  `-t <remaining>` to FFmpeg for per-segment enforcement.
- **AbortSignal listener memory leak** — each `sleep()` call that used an
  `AbortSignal` added a new `abort` listener but never removed it. Fixed by
  cleaning up the listener in both the resolve and abort paths.
- **Race condition in FFmpeg abort** — `proc.kill()` could lose the race
  against `proc.on("close")`. Replaced with `spawn()` `signal` option which
  guarantees atomic cleanup.
- **Missing abort signal in some FFmpeg spawns** — not all FFmpeg invocations
  received the abort signal, leaving orphaned processes on Ctrl-C. Fixed by
  threading the signal to every spawn call.
- **FFmpeg startup hang** — a bad URL would cause FFmpeg to hang indefinitely.
  Added a 30-second startup timeout that escalates from SIGTERM to SIGKILL.
- **Process signal handlers accumulation** — `process.on("SIGINT", ...)` was
  called multiple times without `process.off()`, causing duplicate handlers.
  Fixed by removing handlers before re-registering.
- **Ctrl-C during recording left `.ts` unconverted** — `stop()` aborted the
  converter signal before awaiting the in-flight tick, so the conversion
  skipped. Reordered `stop()` to let conversion complete first.
- **Memory leak from HTTP client + stream references** — the download loop
  held references to HTTP responses that prevented GC. Fixed by draining and
  destroying stale sockets.

### Changed

- **Download output format: FLV → MPEG-TS** — FFMpeg now writes MPEG-TS
  (`-f mpegts`) instead of raw FLV. The `.ts` file is crash-safe: even if
  FFmpeg is killed mid-write, all data before the last complete TS packet is
  valid and playable.
- **Default segmenting disabled** — `segmentMinutes` defaults to 0. Existing
  users who rely on segmenting should pass `-s 20` (or their preferred value).
- **Architectural refactoring** — the monolithic `recorder.ts` was split into
  9 focused files under `src/recorder/`. Shared utilities were extracted to
  `ffmpeg-utils.ts`. No behavioral changes.
- **Dependency bumps** — various dependencies updated to latest versions.

## [0.7.1] — 2026-06-10

### Fixed

- **Ctrl-C graceful shutdown now converts partial downloads** — `reader.cancel()`
  was unreliable at resolving the pending read, causing a 60-second hang on
  Ctrl-C. Replaced with `AbortController` + `Promise.race` for instant abort
  (~5ms). The download catch block now flushes the in-memory buffer and closes
  the write stream so the partial FLV is valid for FFmpeg conversion.
- **Duplicate signals no longer force-exit mid-conversion** — Bun fires both
  SIGINT and SIGTERM for a single Ctrl-C. The second signal is now silently
  ignored instead of calling `process.exit(1)`, letting the graceful shutdown
  pipeline (abort → flush → convert → exit) finish.
- **Offline `[last check: ...]` timestamp now increases over time** — the
  elapsed time was incorrectly measured from the previous poll tick instead of
  from the first offline detection, so it always showed the polling interval
  (e.g. always `3m ago`) rather than growing (`3m ago` → `6m ago` → ...).

### Changed

- **CLI output alignment** — removed the 2-space indent from all icon lines so
  spinners and icons both start at column 0, fixing visual misalignment.

## [0.7.0] — 2026-06-10

### Added

- **Audio normalization via peaknorm** — new `--normalize` flag applies EBU R128
  two-pass loudness normalization using `peaknorm`. Configurable target loudness
  (`--normalize-loudness`), audio codec (`--normalize-codec`), and bitrate
  (`--normalize-bitrate`). Runs after conversion/segmenting on each MP4 file
  sequentially with a live progress spinner (Analyzing / Normalizing phases).

### Fixed

- **Offline timestamp not updating** — the `[last check: ...]` timestamp now
  correctly measures elapsed time from the first offline detection instead of
  from the previous poll tick, so it shows an increasing duration (e.g. `3m ago`
  → `6m ago` → `9m ago`) rather than always displaying the polling interval.

### Changed

- **Dependency upgrades** — TypeScript 5.9 → 6.0, Biome 1.9 → 2.4,
  peaknorm 0.2.2 → 0.2.4.

## [0.6.0] — 2026-06-10

### Changed

- **CLI output — repeated offline messages suppressed** — the `tick` handler
  now tracks the last known live state and only prints `@user is offline` on
  the first detection or when transitioning from live → offline. Subsequent
  offline ticks update the same line in-place with a `[last check: ...]`
  relative timestamp (e.g. `3m ago`) using ANSI escape sequences, eliminating
  the flood of repeated "is offline" lines during long offline periods.

## [0.5.0] — 2026-06-10

### Added

- **HLS (.m3u8) stream support** — TikTok returns both FLV and HLS stream URLs.
  The recorder now detects HLS playlists and downloads them via FFmpeg directly
  (which handles the M3U8 playlist + .ts segments natively). FLV remains the
  preferred format (lower latency); HLS is used as a fallback.
- **Fixture-based test suite** — 17 new tests covering the full live detection
  chain (Tier 1/2/3), Firefox cookie extraction, INI parsing, and SQLite cookie
  queries. Uses real captured TikTok HTML/API responses as fixtures.

### Changed

- **`fetchRoomInfoFromApi` (room/enter endpoint) removed** — The Webcast
  `/webcast/room/enter/` endpoint frequently returns 403 errors, even when
  the user is live. All lookups now go through the reliable `/webcast/room/info/`
  endpoint (`fetchRoomInfoFromRoomApi`), which works for both live (status=2)
  and offline (status=4) rooms.
- **`findStreamUrlRecursively` now prefers FLV over HLS** — When both formats
  exist in the response, FLV URLs are collected first and returned preferentially.

### Fixed

- **Stream URL extraction for room/info API** — The `extractStreamUrlFast`
  function now falls back to `main.hls` when `main.flv` is absent at a given
  quality level, covering edge cases where FLV URLs are missing.

## [0.4.2] — 2026-06-09

### Fixed

- **Support TikTok's new page structure** — TikTok migrated from `SIGI_STATE`
  to `__UNIVERSAL_DATA_FOR_REHYDRATION__` for embedding page data. The `/live`
  page no longer contains room info, causing all users to be reported as
  offline. Fixed by extracting the numeric user ID from the profile page's
  `webapp.user-detail` and using the Webcast API (`/room/info/`) for live
  status and stream URL.
- **Webcast API cookie propagation** — cookies are now seeded for
  `webcast.tiktok.com` and `m.tiktok.com` in addition to `www.tiktok.com`,
  fixing 403 errors from the Webcast API.

## [0.4.1] — 2026-06-09

### Fixed

- **Segment file timestamps now reflect recording time** — each MP4 segment's
  file modification time is set to the approximate time that segment was
  recorded, so segments appear in correct playback order when sorted by date
  in a file manager.
- **Segment numbering starts from `_part1`** — the `-segment_start_number 1`
  FFmpeg flag changes the output pattern so the first segment is named
  `username=20260609_171234_part1.mp4` instead of `_part0.mp4`.

## [0.4.0] — 2026-06-09

### Added

- **Auto-detect TikTok cookies from Firefox** — the tool now automatically
  reads `sessionid_ss` and `tt-target-idc` from Firefox's cookie store
  (`~/.mozilla/firefox/*/cookies.sqlite`) using bun:sqlite. Falls back to
  `cookies.json` if Firefox isn't available or no TikTok login session is
  found. No CLI flags, no config changes, no extra dependencies required.

## [0.3.1] — 2026-06-09

### Fixed

- **False-offline detection** — when TikTok asynchronously loads room info,
  `LiveRoom.liveRoomUserInfo` could be absent from SIGI_STATE, causing the tool
  to incorrectly report a live user as offline. Added a three-tier fallback:
  `UserModule.users[user].roomId` for the room ID, `LiveRoom.liveRoomStatus`
  for live status, and Webcast API (`room/enter/` and `room/info/`) as the final
  resort for stream URL extraction.
- **TypeScript `process` global not found** — `tsconfig.json` was missing the
  `"types": ["bun"]` field, so VS Code and standalone `tsc` could not resolve
  Bun-provided Node.js globals without installing `@types/node`.

## [0.3.0] — 2026-06-09

### Added

- **Positional username** — `tokrec vierstinrovve` now works in addition to
  `--user vierstinrovve` and `-u vierstinrovve`. The first bare argument is
  treated as the TikTok username.
- **Comprehensive README** — full documentation covering CLI options, library
  API, authentication setup, pipeline architecture, event system, FAQ, and
  troubleshooting.

### Changed

- **Version source of truth** — the CLI tool now reads its version dynamically
  from `package.json` via `pkg.version`, instead of a hardcoded string. One
  less thing to update on release.

## [0.2.1] — 2026-06-09

### Changed

- **Package renamed** — `tiktok-live-recorder-bun` → `@zfadhli/tokrec` for npm publishing
  under the `@zfadhli` scope. Binary name stays `tiktok-live-recorder`.
- **Publish via GitHub Actions** — the `publish.yml` workflow now runs `npm publish
  --provenance --access public` on `v*` tags, using the `NPM_TOKEN` secret. Provenance
  attestation is enabled for supply-chain transparency.

## [0.2.0] — 2026-06-09

### Added

- **Terminal Display Manager** (`src/ui.ts`) — replaces cluttered `[TIMESTAMP] [LEVEL]`
  console output with a beautiful spinner-driven terminal UI using koko-cli's
  `createSpinner`, `ICON_*`, and `color` utilities.
- **Live progress during recording** — spinner shows current bytes downloaded, elapsed
  time, and download speed (e.g. `150.2 MB • 1m 23s • 1.8 MB/s`), updated every second.
- **Automatic stream reconnection** — TikTok stream segments are short-lived (30-60s).
  When one ends, the downloader transparently fetches a fresh URL and continues writing
  to the same file. `--duration` limits work correctly across reconnections.
- **Reconnection safety limits** — max 100 reconnects per recording session prevents
  infinite loops if TikTok returns endless redirects.
- **New recorder events** — `checking`, `download:progress`, `download:end`,
  `segmenting:start`, `segmenting:end`, `converting:start` for fine-grained lifecycle
  tracking.
- **`logConsole` config option** — set `false` to suppress internal logger console output
  (used automatically by the CLI when the Display is active).

### Changed

- **CLI output** — replaced all `[INFO]`/`[WARN]`/`[ERROR]` log lines with clean
  one-liners using ✔/✘/⚠/ℹ icons and colored text. File logs remain fully detailed with
  timestamps and levels for debugging.
- **Logger `console` option** — `createLogger()` now accepts `console: boolean` (default
  `true`). When `false`, writes to file only, allowing the Display to own the terminal.
- **Stream downloader signature** — `download()` accepts an optional `getNextUrl`
  callback and `ProgressInfo` callback. Existing callers using 4 params continue to work.

### Fixed

- **Premature end of recording** — TikTok delivers live streams as short FLV segments
  (30-60s). Previously, the downloader stopped at the end of the first segment and
  waited 3+ minutes for the next poll. Now it reconnects transparently and keeps
  recording to the same file.
- **Spinner/label interleaving** — the internal logger was writing to stdout while the
  Display was also using the terminal, causing raw `[INFO]` lines between spinner
  frames. Now the Display is the sole owner of stdout/stderr in CLI mode.

## [0.1.1] — 2026-06-09

### Changed

- **Split into library + CLI dual entry point** — `createRecorder` and all types are
  now exported from the package entry (`'tiktok-live-recorder-bun'`), while the CLI
  is available at `'tiktok-live-recorder-bun/cli'`. The `tiktok-live-recorder` binary
  continues to work unchanged.

## [0.1.0] — 2026-06-09

### Added

- **SIGI_STATE HTML scraping** — extract room ID, live status, and stream URLs from the
  TikTok profile page's embedded JSON. No Webcast API dependency needed.
- **Recursive stream URL search** — brute-force FLV/HLS URL search across the entire
  SIGI_STATE JSON, surviving TikTok key name or nesting structure changes.
- **JSON string parsing in recursive search** — handles nested JSON-encoded fields (like
  `stream_data`) by recursively parsing and searching inside them.
- **All quality key fallback** — tries `origin`, `fhd`, `uhd`, `hd`, `sd`, `ld` quality
  keys instead of only `hd`/`ld`.
- **Webcast API fallback** — when SIGI_STATE lacks stream data (async-loaded room info),
  falls back to `/webcast/room/info/?aid=1988` with recursive search on the response.
- **Cookie-based auth seeding** — seeds TikTok session cookies into the HTTP session jar
  via `session.setCookie()` for authenticated requests.
- **Chrome TLS fingerprint impersonation** — uses `wreq-js` with `chrome_142` profile
  to bypass basic bot detection.
- **Automatic polling mode** — polls every N minutes (configurable, default 5), records
  when user goes live.
- **Custom recording duration** — `--duration` flag to stop recording after N seconds.
- **Custom output directory** — `--output` flag for recording destination.
- **FLV → MP4 auto-conversion** — spawns FFmpeg with stream copy (`-c copy`, no re-encode)
  after recording completes, deletes the original FLV.
- **HTTP proxy support** — `--proxy` flag for regional restriction bypass.
- **Rotating log files** — 5 MB rotating file logger (3 backups) + color console output.
- **Graceful shutdown** — Ctrl-C aborts download, flushes buffer, converts to MP4, and
  cleans up. Second Ctrl-C force-terminates.
- **35 automated tests** — covering CLI parsing, config validation, logger, recursive
  search edge cases (deep nesting, JSON strings, arrays, quality key variants).

### Fixed

- **WAF blocking bypass** — TikTok's Slardar WAF blocked unauthenticated requests.
  Fixed by seeding cookies into the session via `setCookie()` instead of sending a
  one-off `Cookie` header that wasn't persisted.
- **Deadlock on Ctrl-C during recording** — `monitor.stop()` waited for the in-flight
  tick but never awaited `currentTick` because the promise wasn't assigned. Fixed by
  properly tracking the tick promise and awaiting it in `stop()`.
- **Stream download not aborting on Ctrl-C** — `reader.read()` blocked indefinitely
  even after `abortFlag` was set. Fixed by calling `reader.cancel()` in `abort()`.
- **No timeout on HTTP requests** — `session.fetch()` hung forever on hanging
  connections. Fixed by adding `AbortSignal.timeout(15000)` to all requests.
- **Network errors crashing the tick loop** — `fetchLiveInfo` now returns `null` on
  timeout/error instead of throwing, so the tick handler cleanly logs "offline".
