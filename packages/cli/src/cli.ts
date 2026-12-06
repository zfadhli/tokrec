/** CLI argument parser — Node's stdlib `parseArgs` (node:util). Exports parseArgs(). */
import { type ParseArgsOptionsConfig, parseArgs as parseArgv } from "node:util"
import type { LogLevel, RecorderConfig } from "@zfadhli/tokrec"
import { sanitizeUser, TikTokError } from "@zfadhli/tokrec"
import * as color from "yoctocolors"
import pkg from "../package.json"

export type CLIResult = { command: "record"; config: RecorderConfig }

const MISSING_USER = "<user> is required (--user or -u). Use --help for usage."
const LEVELS = new Set(["debug", "info", "warn", "error"])
const LEVEL_MSG = `--log-level must be one of: ${[...LEVELS].join(", ")}`

function fail(message: string): never {
  throw new TikTokError("config-error", message)
}

/** Coerced number, `>= min`, optionally scaled (minutes → seconds), else `message`. */
function num(raw: string, min: number, message: string, scale = 1): number {
  const n = Number(raw)
  return Number.isFinite(n) && n >= min ? n * scale : fail(message)
}

const HELP = `Usage: tokrec -u <user> [options]

  -u, --user <name>                TikTok username (or pass as first argument)
  -o, --output <dir>               Output directory (default: .)
  -i, --interval <minutes>         Polling interval in minutes (default: 3)
  -d, --duration <minutes>         Max recording duration in minutes
  -p, --proxy <url>                HTTP proxy (e.g. http://127.0.0.1:8080)
  -l, --log-level <level>          Log level: debug | info | warn | error
  -c, --cookies <path>             Path to cookies.json
  -s, --segment-minutes <minutes>  Segment duration in minutes (default: disabled). Split recording into segments of this length.
  --normalize                      Normalize audio loudness (EBU R128)
  --normalize-loudness <num>       Target loudness in LUFS (default: -14)
  --normalize-codec <name>         Audio codec for normalized output (default: libopus)
  --normalize-bitrate <str>        Audio bitrate for normalized output (default: 96k)
  --rate <n>                       Max API requests per second (default: 5). Set 0 for unlimited.
  --debug                          Show API debug logging on stderr for troubleshooting

Example: tokrec -u @someuser -i 5 -o ./rec --normalize`

/** parseArgs descriptors, keyed by the long flag exactly as typed. */
const OPTIONS: ParseArgsOptionsConfig = {
  user: { type: "string", short: "u" },
  output: { type: "string", short: "o", default: "." },
  interval: { type: "string", short: "i", default: "3" },
  duration: { type: "string", short: "d" },
  proxy: { type: "string", short: "p" },
  "log-level": { type: "string", short: "l" },
  cookies: { type: "string", short: "c" },
  "segment-minutes": { type: "string", short: "s" },
  normalize: { type: "boolean" },
  "normalize-loudness": { type: "string" },
  "normalize-codec": { type: "string" },
  "normalize-bitrate": { type: "string" },
  rate: { type: "string" },
  debug: { type: "boolean" },
}

/** Typed setter: coerce the raw argv string, then write the named field. */
function set<K extends keyof RecorderConfig>(
  key: K,
  coerce: (raw: string) => RecorderConfig[K],
): (config: RecorderConfig, raw: string) => void {
  return (config, raw) => {
    config[key] = coerce(raw)
  }
}

/** flag → apply; flags absent from argv leave the field unset. */
const FIELDS: [flag: string, apply: (config: RecorderConfig, raw: string) => void][] = [
  ["output", set("outputDir", String)],
  ["interval", set("interval", (raw) => num(raw, 1, "--interval must be a number >= 1"))],
  [
    "duration",
    set("duration", (raw) => num(raw, 0, "--duration must be a number >= 0 (minutes)", 60)),
  ],
  ["proxy", set("proxy", String)],
  ["log-level", set("logLevel", (raw) => (LEVELS.has(raw) ? (raw as LogLevel) : fail(LEVEL_MSG)))],
  ["cookies", set("cookiesPath", String)],
  [
    "segment-minutes",
    set("segmentMinutes", (raw) => num(raw, 0, "--segment-minutes must be a number >= 0")),
  ],
  ["normalize", set("normalizeAudio", () => true)],
  [
    "normalize-loudness",
    set("normalizeLoudness", (raw) => num(raw, -Infinity, "--normalize-loudness must be a number")),
  ],
  ["normalize-codec", set("normalizeCodec", String)],
  ["normalize-bitrate", set("normalizeBitrate", String)],
  ["rate", set("ratePerSecond", (raw) => num(raw, 0, "--rate must be a number >= 0"))],
  ["debug", set("debug", () => true)],
]

function toConfig(values: Record<string, unknown>, positionals: string[]): RecorderConfig {
  const extras = values.user === undefined ? positionals.slice(1) : positionals
  if (extras.length > 0) fail(`Unused args: ${extras.map((arg) => `\`${arg}\``).join(", ")}`)
  const rawUser = values.user ?? positionals[0]
  if (!rawUser) fail(MISSING_USER)
  const config: RecorderConfig = { user: sanitizeUser(String(rawUser)) }
  for (const [flag, apply] of FIELDS) {
    const raw = values[flag]
    if (raw !== undefined) apply(config, String(raw))
  }
  return config
}

export function parseArgs(argv: string[] = process.argv): CLIResult {
  const rest = argv.slice(2)
  if (rest.includes("-h") || rest.includes("--help")) {
    console.log(HELP)
    process.exit(0)
  }
  if (rest.includes("-v") || rest.includes("--version")) {
    // Pre-existing quirk (AGENTS.md): the version prints, then the missing-user
    // error fires and the process exits 1. Kept as-is.
    console.log(`tokrec/${pkg.version}`)
    return fail(MISSING_USER)
  }

  const parsed = (() => {
    try {
      return parseArgv({ args: rest, options: OPTIONS, allowPositionals: true })
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err))
    }
  })()
  const config = toConfig(parsed.values, [...parsed.positionals])
  console.error(`${color.bold(color.cyan("tokrec"))} ${color.yellow(`v${pkg.version}`)}`)
  return { command: "record", config }
}
