/**
 * Terminal display — console output via yocto-spinner and yoctocolors.
 *
 * This module owns the terminal and should be the only thing writing to
 * stdout/stderr (the file logger handles persistent logs).
 */

import {
  bytesToHuman,
  formatDuration,
  isLiveReason,
  type RecorderController,
  relativeTime,
} from "@zfadhli/tokrec"
import yoctoSpinner, { type Spinner } from "yocto-spinner"
import * as color from "yoctocolors"

// ─── Tag helpers ──────────────────────────────────────────
const tag = {
  ok: color.bold(color.green("[OK] ")),
  done: color.bold(color.green("[DONE] ")),
  live: color.bold(color.green("[LIVE] ")),
  info: color.bold(color.blue("[INFO] ")),
  off: color.bold(color.blue("[OFF] ")),
  lock: color.bold(color.yellow("[LOCK] ")),
  warn: color.bold(color.yellow("[WARN] ")),
  err: color.bold(color.red("[ERR] ")),
}

// yocto-spinner with handleSignals off: bin.ts owns SIGINT/SIGTERM teardown.
const stream = process.stdout
// Mirrors yocto-spinner's internal isInteractive(); spinner.text writes a full
// line when non-interactive, so per-tick updates must be skipped there.
const animated = Boolean(stream.isTTY && process.env.TERM !== "dumb" && !("CI" in process.env))

let activeSpinner: Spinner | null = null
let offlineLineShown = false
let recordingStartTime: number | null = null
let recordingTimer: ReturnType<typeof setInterval> | null = null

/** Stop the active spinner and the recording timer (if any) without printing. */
function clearSpinner(): void {
  if (recordingTimer) {
    clearInterval(recordingTimer)
    recordingTimer = null
  }
  if (activeSpinner?.isSpinning) {
    activeSpinner.stop()
  }
  activeSpinner = null
}

/** Stop the current spinner and print a one-liner with the given tag prefix. */
export function say(tagKey: string, text: string): void {
  clearSpinner()
  offlineLineShown = false
  process.stdout.write(`${tag[tagKey as keyof typeof tag]}${text}\n`)
}

export function warn(message: string): void {
  say("warn", color.yellow(message))
}

export function info(message: string): void {
  say("info", color.dim(message))
}

/** Start a spinner over the current line. */
function spin(text: string): void {
  clearSpinner()
  activeSpinner = yoctoSpinner({ text, stream, handleSignals: false })
  activeSpinner.start()
}

/** Spinner while checking if a user is live. */
export function checking(user: string): void {
  spin(color.cyan(`Checking @${user}...`))
}

/** Stop all active spinners and clean up the terminal. */
export function stopDisplay(): void {
  clearSpinner()
  offlineLineShown = false
}

/** The offline line; `lastCheck` rewrites the previous one in place. */
function offline(user: string, lastCheck?: string): void {
  const suffix = lastCheck
    ? ` ${color.dim(`[last online: ${color.bold(color.yellow(lastCheck))}]`)}`
    : ""
  const text = `${tag.off}${color.bold(color.yellow(`@${user}`))}${color.dim(" is offline")}${suffix}`
  clearSpinner()
  if (lastCheck && offlineLineShown) {
    // Move cursor up one line and overwrite the previous offline message
    process.stdout.write(`\x1b[1A\r${text}\x1b[K\n`)
  } else {
    process.stdout.write(`${text}\n`)
    offlineLineShown = true
  }
}

function startRecording(): void {
  clearSpinner()
  recordingStartTime = Date.now()
  spin(`${color.cyan("Recording...")} ${color.dim(`[${color.bold(color.yellow("0s"))}]`)}`)

  recordingTimer = setInterval(() => {
    if (!animated || !activeSpinner?.isSpinning || !recordingStartTime) return
    const elapsed = (Date.now() - recordingStartTime) / 1000
    activeSpinner.text = `${color.cyan("Recording...")} ${color.dim(`[${color.bold(color.yellow(formatDuration(elapsed)))}]`)}`
  }, 1000)
}

/**
 * Wire the recorder's four event channels to the terminal.
 *
 * Lives next to the presentation it drives: the mapping from recorder phase to
 * terminal line is presentation, so `bin.ts` should not carry it.
 */
export function attachDisplay(
  recorder: Pick<RecorderController, "on">,
  user: string,
  store?: string,
): void {
  let lastWasLive: boolean | null = null
  let firstOfflineTime = 0

  recorder.on("verdict", (verdict) => {
    if (verdict.reason === "restricted") {
      const refused = store ? ` \u2014 ${store} is not eligible` : ""
      say(
        "lock",
        `${color.bold(color.yellow(`@${user}`))}${color.dim(` is live but room/info refused this session (status_code 4003110)${refused}; try another account with -c <cookies.json>`)}`,
      )
    } else if (verdict.reason === "no-stream-url") {
      say(
        "live",
        `${color.bold(color.green(`@${user}`))} ${color.dim(`(room: ${color.bold(color.yellow(verdict.room?.id ?? "?"))}) \u2014 no stream URL found`)}`,
      )
    } else if (isLiveReason(verdict.reason)) {
      say(
        "live",
        `${color.bold(color.green(`@${user}`))} ${color.dim(`(room: ${color.bold(color.yellow(verdict.room?.id ?? "?"))})`)}`,
      )
    } else if (lastWasLive === null || lastWasLive === true) {
      offline(user)
      firstOfflineTime = Date.now()
    } else {
      offline(user, relativeTime(Date.now() - firstOfflineTime))
    }
    lastWasLive = isLiveReason(verdict.reason)
  })

  recorder.on("record", (event) => {
    switch (event.phase) {
      case "start":
        startRecording()
        break
      case "download": {
        const parsed = event.file.split("/").pop() ?? event.file
        say(
          "done",
          `${color.cyan(parsed)}${color.dim(" — ")}${color.bold(color.yellow(bytesToHuman(event.size)))}${color.dim(` in ${color.bold(color.yellow(formatDuration(event.duration)))}`)}`,
        )
        break
      }
      case "segment":
        if (event.status === "start") spin(color.cyan("Segmenting..."))
        else
          say(
            "ok",
            `${color.dim("Created ")}${color.bold(color.yellow(String(event.segments)))}${color.dim(` MP4 segment${event.segments !== 1 ? "s" : ""}`)}`,
          )
        break
      case "convert":
        if (event.status === "start") spin(color.cyan("Converting to MP4..."))
        else say("done", `${color.cyan(event.output.split("/").pop() ?? event.output)}`)
        break
      case "normalize":
        if (event.status === "start") spin(color.cyan("Normalizing audio..."))
        else if (event.status === "done") say("ok", color.green("Audio normalized"))
        else say("err", color.red(`Normalization failed: ${event.error}`))
        break
      case "end":
        break
    }
  })

  recorder.on("progress", (event) => {
    if (event.kind !== "normalize") return
    if (!animated || !activeSpinner?.isSpinning) return
    const label = event.phase === "analyzing" ? "Analyzing" : "Normalizing"
    activeSpinner.text = ` ${label}... ${color.bold(color.yellow(`${event.percent}%`))}`
  })

  recorder.on("failure", (err) => {
    say("err", color.red(`[${err.code}] ${err.message}`))
  })
}
