<div align="center">

# tokrec

**Records TikTok LIVE streams to MP4 — polls the user, reconnects the stream, remuxes with FFmpeg.**

[![CI](https://img.shields.io/github/actions/workflow/status/zfadhli/tokrec/ci.yml?style=flat-square&label=CI)](https://github.com/zfadhli/tokrec/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@zfadhli/tokrec?style=flat-square)](https://www.npmjs.com/package/@zfadhli/tokrec)
[![Bun](https://img.shields.io/badge/Bun-%3E%3D1.2-14151a?style=flat-square&logo=bun)](https://bun.sh)
[![License](https://img.shields.io/npm/l/@zfadhli/tokrec?style=flat-square)](LICENSE)

</div>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="tokrec: polls a TikTok user, records the LIVE, remuxes to MP4. Left: name and metadata. Right: a real terminal run showing cookies loaded, LIVE detected, 59 seconds recorded, MP4 written.">
</p>

`tokrec` polls a TikTok user's live status, starts recording the moment they go live, and remuxes the result to MP4. Runs as a CLI (`@zfadhli/tokrec-cli`) or a TypeScript library (`@zfadhli/tokrec`).

> [!NOTE]
> Live streams only. This is not an all-in-one TikTok downloader — for uploaded videos, use another tool.

---

## Quick start

```bash
npm install -g @zfadhli/tokrec-cli   # the bin runs on Bun: https://bun.sh
tokrec -u username                   # Ctrl+C to stop
```

Real output, one session:

```text
tokrec v0.18.1
[INFO] cookies.json cookies loaded (2 sent)
[INFO] Polling started (every 3 min)
[LIVE] @username (room: 7715778587403520788)
⠋ Recording... [59s]
[DONE] username=20261205_193850.mp4 — 1.1 MB in 59s
```

One-off without installing, and a fixed length:

```bash
npx @zfadhli/tokrec-cli -u username -d 10      # record 10 minutes, then exit
```

---

## Features

- **Polling** — checks every N minutes (default 3) and records from the first tick that reports live.
- **Stream reconnection** — TikTok hands out short-lived segment URLs. When one dies, a fresh URL is fetched and the download continues into the same file.
- **Duration limit** — `-d` records for a fixed time and exits; enforced inside FFmpeg (`-t`) for a precise cutoff.
- **Segmented output** — `-s` splits the recording into independently playable MP4 parts after the fact.
- **Audio normalization** — opt-in EBU R128 loudness pass via [peaknorm](https://github.com/zfadhli/peaknorm).
- **Graceful shutdown** — `SIGINT`/`SIGTERM`/`SIGHUP` abort the download, flush, convert, then exit.
- **Cookie stores** — `./cookies.json`, an explicit `-c <path>`, or Firefox's cookie store as the last resort.
- **Live progress** — spinner with bytes, elapsed time, and speed; logs go to `tiktok-recorder.log`.
- **Typed events** — four channels (`verdict`, `record`, `progress`, `failure`) with discriminated payloads.
- **tmux mode** — `tokrec start -u name` survives terminal close; one session per user, so several run at once.
- **Proxy** — `-p http://127.0.0.1:8080` for regional access.
- **145 tests** — parsing and orchestration covered against captured TikTok HTML/JSON fixtures.

---

## Requirements

- **Bun ≥ 1.2** — the CLI's shebang is `#!/usr/bin/env bun`. The library itself is plain ESM and also imports cleanly under Node.
- **FFmpeg** on `$PATH` — remuxing, segmenting, and normalization all shell out to it.
  - Linux: `apt install ffmpeg` · macOS: `brew install ffmpeg` · Windows: `choco install ffmpeg`

Check both:

```bash
bun --version && ffmpeg -version | head -1
```

---

## CLI

| Option | Shorthand | Default | Meaning |
| --- | --- | --- | --- |
| `--user <name>` | `-u` | _required_ | TikTok username, with or without `@` |
| `--output <dir>` | `-o` | `.` | Where recordings and the log land |
| `--interval <minutes>` | `-i` | `3` | Poll cadence, minimum 1 |
| `--duration <minutes>` | `-d` | unlimited | Stop after this long and exit |
| `--segment-minutes <minutes>` | `-s` | disabled | Split the result into parts this long |
| `--cookies <path>` | `-c` | `./cookies.json` | Cookie file; outranks every other store |
| `--proxy <url>` | `-p` | none | HTTP proxy |
| `--log-level <level>` | `-l` | `info` | `debug`, `info`, `warn`, `error` |
| `--normalize` | — | off | EBU R128 loudness pass on the result |
| `--normalize-loudness <n>` | — | `-14` | Target LUFS |
| `--normalize-codec <name>` | — | library default | Audio codec for the normalized output |
| `--normalize-bitrate <rate>` | — | library default | Audio bitrate for the normalized output |
| `--rate <n>` | — | `5` | Max API requests per second, `0` = unlimited |
| `--debug` | — | off | API request logging on stderr |

`-d` and `-s` take **minutes**; the library's `duration` is seconds.

### Subcommands

| Command | Does |
| --- | --- |
| `tokrec start -u name` | Record inside a tmux session that survives terminal close |
| `tokrec stop [-u name]` | Stop one session, or all of them |
| `tokrec status` | List active sessions |
| `tokrec setup` | Report which cookie store is in use, or create `cookies.json` |

```bash
tokrec start -u user1      # two users, two sessions, in parallel
tokrec start -u user2
tokrec status
tmux attach -t tokrec-user1     # watch it; Ctrl+B, D to detach
tokrec stop -u user1
```

---

## Authentication

TikTok's Slardar WAF refuses unauthenticated requests, so a session cookie is required. Three stores are consulted in this order:

1. **`-c <path>`** — explicit, wins over everything, and does not fall through when the file is unusable.
2. **`./cookies.json`** — the working directory. A deliberate file beats a browser's incidental session.
3. **Firefox** — `sessionid_ss` from Firefox's `cookies.sqlite`, when you are logged in there.

```bash
tokrec setup                        # which store would win, right now
tokrec -u username                  # ./cookies.json, else Firefox
tokrec -u username -c ~/cookies.json
```

Minimal file:

```json
{ "sessionid_ss": "6c74daa215a8f34eeddf5162ca091668" }
```

> [!IMPORTANT]
> Do **not** put `tt-target-idc` or `tt-target-idc-sign` in the file. TikTok computes both per session, so a copied value is stale by definition. `tokrec` drops both names before seeding the jar and says so on the terminal.

### `[LOCK]` — the session was refused

`4003110` with `check_alive` still true means TikTok refused **this session**, not that the room is broken. The status is a generic refusal and proves nothing about the room: the same 75 bytes come back for a room that has already finished, and for a client carrying no cookies at all. What is measured is that the answer is per session — one account gets the room and its `.flv` while another, on the same machine in the same second, gets `4003110`. The fix is a different account:

```text
[LOCK] @user is live but room/info refused this session (status_code 4003110) — /path/cookies.json is not eligible; try another account with -c <cookies.json>
```

The store that lost is named, so you know which file to replace; the clause is left out when no store had a session. `tokgo` (same endpoints, Go) hits the identical wall.

---

## Output

```text
./
  username=20261205_193850.ts            # raw download, removed after conversion
  username=20261205_193850.mp4           # remuxed (`-c copy`, no re-encode)
  username=20261205_193850_part1.mp4     # with -s
  username=20261205_193850_part2.mp4
  tiktok-recorder.log                    # rotated when it grows
```

Pattern: `{user}={YYYYMMDD}_{HHMMSS}[_partN].mp4`. Usernames are sanitized for the filesystem.

---

## How it works

One poll tick resolves a `Verdict` from ordered sources, and the recorder acts on the reason.

| Source | Endpoint | Answers |
| --- | --- | --- |
| `page` / `sigi` | `www.tiktok.com/@user/live` | room + stream URL, when the page is not a WAF stub |
| `api-live` | `/api-live/user/room/` | room id and live status, no page needed |
| `profile` | profile page | last resort for the room id |
| `room-info` | `webcast.tiktok.com/webcast/room/info/` | authoritative room + stream manifest; `4003110` = refused |

Reasons: `live`, `offline`, `restricted`, `no-stream-url`, `no-room-id`, `error`. Each verdict carries its evidence trail (`source` + `outcome`), which is what `--debug` prints.

During a recording:

```text
poll tick → verdict
  live      → download via ffmpeg stdout pipe to .ts
              URL dies → check_alive → fresh stream URL → keep writing
  restricted/no-stream-url → hold and keep polling
  offline   → keep polling
  stop conditions: duration limit, user stop, or stream gone for good
post: .ts → mp4 (remux) → optional segments → optional normalize
```

---

## Library

```bash
npm install @zfadhli/tokrec
```

```ts
import { createRecorder } from "@zfadhli/tokrec"

const recorder = createRecorder({ user: "username", outputDir: "." })

recorder.on("verdict", (v) => {
  if (v.reason === "live") console.log(`LIVE ${v.room?.id}`)
  if (v.reason === "restricted") console.log(`refused, evidence: ${JSON.stringify(v.evidence)}`)
})
recorder.on("record", (e) => {
  if (e.phase === "end") console.log(`wrote ${e.file} (${e.size} bytes)`)
})
recorder.on("progress", (p) => {
  if (p.kind === "download") console.log(`${p.bytes} bytes at ${p.speed} B/s`)
})
recorder.on("failure", (err) => console.error(`${err.code}: ${err.message}`))

await recorder.start()
```

### Surface

```ts
createRecorder(config: RecorderConfig): RecorderController

interface RecorderController {
  start(): Promise<void>
  stop(): Promise<void>
  getStatus(): RecorderStatus          // state: idle | polling | recording | segmenting | converting | stopped
  on<E extends RecorderEvent>(event: E, handler: RecorderEventHandler[E]): void
  off<E extends RecorderEvent>(event: E, handler: RecorderEventHandler[E]): void
}
```

Four events, each discriminated so `switch` narrows:

| Event | Payload |
| --- | --- |
| `verdict` | `Verdict` — `reason`, `room`, `stream`, `evidence`, `failure` |
| `record` | `RecordEvent` — `phase: start \| download \| segment \| convert \| normalize \| end` |
| `progress` | `ProgressEvent` — `{ kind: "download", … } \| { kind: "normalize", percent, phase }` |
| `failure` | `TikTokError` — `code`, `message` |

Also exported: `splitCookies(cookies) → { seed, stale }` (drop the two server-computed names yourself), `isLiveReason(reason)`, `TikTokError`, `bytesToHuman`, `formatDuration`, `relativeTime`, `sanitizeUser`, plus 18 types. 8 runtime values in total.

`createRecorder` refuses a config with an empty `user` or a sub-1-minute interval — `resolveConfig` validates before applying defaults.

---

## FAQ

**Every user reads as offline.** No usable cookie store. Run `tokrec setup`; it reports which store won. Without one, the WAF page has no live JSON.

**The download stops after ~30 seconds.** That is TikTok's segment length, not a failure — a fresh URL is fetched and the same file keeps growing.

**A live room says `[LOCK]`.** The session was refused (`4003110`). Use an account that can watch the room; `-c` picks the store. See [Authentication](#authentication).

**Several users at once?** `tokrec start -u a` then `tokrec start -u b` — one tmux session each.

**Where are the logs?** `tiktok-recorder.log` in the working directory, rotated as it grows.

**Does it catch a stream that starts while I'm not running?** No. Polling is the mechanism; leave `tokrec start` running.

---

## Troubleshooting

**`ffmpeg` not found** — install it and confirm `which ffmpeg` resolves.

**WAF blocked** — the `sessionid_ss` session expired. Log in again in Firefox or refresh `cookies.json`.

**Process keeps polling after `-d`** — versions before 0.7.1 ignore the limit after a recording; upgrade.

---

## License

MIT
