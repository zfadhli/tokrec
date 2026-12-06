#!/usr/bin/env bun
/**
 * Entry point — parses CLI args, creates the recorder, and handles signals.
 * The record flow's output wiring lives in `ui.attachDisplay`.
 */

import type { RecorderConfig } from "@zfadhli/tokrec"
import { createRecorder, splitCookies, TikTokError } from "@zfadhli/tokrec"
import * as color from "yoctocolors"
import { resolveCookies } from "./browser-cookies"
import { type CLIResult, parseArgs } from "./cli"
import { attachDisplay, info, say, stopDisplay, warn } from "./ui"

async function main(): Promise<void> {
  let result: CLIResult

  try {
    result = parseArgs()
  } catch (err) {
    if (err instanceof TikTokError && err.code === "config-error") {
      console.error(`${color.red("Error:")} ${err.message}`)
      process.exit(1)
    }
    throw err
  }

  // Record command — full recorder flow
  const config: RecorderConfig = result.config

  // Load cookies: `-c` wins, then ./cookies.json, then Firefox
  const resolved = resolveCookies(config.cookiesPath)
  config.cookies = resolved?.cookies
  // Named in the restricted verdict: the account that was refused is the one thing
  // the operator has to change, and which store it came from is not guessable.
  // Undefined when no store had a session, so the display can leave the clause out.
  const store = resolved?.source === "Firefox" ? "the Firefox session" : resolved?.path

  // Suppress internal logger's console output — ui.ts owns the terminal
  config.logConsole = false

  if (resolved) {
    const loaded = resolved.cookies
    // The recorder never sends these: a stale value makes a live room look private.
    const { stale } = splitCookies(loaded)
    if (stale.length > 0) {
      warn(
        `Ignoring ${stale.join(" and ")} — TikTok computes those per session, and a stale value makes a live room look private`,
      )
    }
    const names = Object.keys(loaded)
    const detail = names.length > 1 ? ` (${names.length - stale.length} sent)` : ""
    info(`${resolved.source} cookies loaded${detail}`)
  } else {
    warn("No TikTok cookies found — log in at tiktok.com in Firefox or create cookies.json")
  }

  const recorder = createRecorder(config)
  attachDisplay(recorder, config.user, store)

  // Signal handling
  let stopping = false
  const handleSignal = async () => {
    if (stopping) return // ignore duplicate signals (e.g. SIGINT + SIGTERM from one Ctrl-C)
    stopping = true
    // Remove signal handlers so they don't accumulate if main() is called again
    process.off("SIGINT", handleSignal)
    process.off("SIGTERM", handleSignal)
    process.off("SIGHUP", handleSignal)
    info("Shutting down gracefully...")
    await recorder.stop()
    stopDisplay()
    process.exit(0)
  }

  process.on("SIGINT", handleSignal)
  process.on("SIGTERM", handleSignal)
  process.on("SIGHUP", handleSignal)

  // Show initial status and start the recorder
  say(
    "info",
    `${color.dim("Polling started (every ")}${color.bold(color.yellow(String(config.interval ?? 3)))}${color.dim(" min)")}`,
  )
  try {
    await recorder.start()
  } catch (err) {
    if (err instanceof TikTokError) {
      say("err", color.red(`[${err.code}] ${err.message}`))
    } else {
      say("err", color.red(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`))
    }
    process.off("SIGINT", handleSignal)
    process.off("SIGTERM", handleSignal)
    process.off("SIGHUP", handleSignal)
    await recorder.stop()
    stopDisplay()
    process.exit(1)
  }
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : String(err))
  process.exit(1)
})
