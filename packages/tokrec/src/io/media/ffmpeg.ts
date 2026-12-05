/**
 * FFmpeg — the single home for process invocation.
 *
 * Two entry points: `pipeFfmpegSegment` streams stdout into a `WriteStream`
 * (live capture) and `createMediaConverter` builds the remux/segment capability
 * the job consumes. Locating the binary lives here too, so no caller
 * reimplements a PATH lookup.
 */

import { type ChildProcess, spawn } from "node:child_process"
import type { WriteStream } from "node:fs"
import { statSync, unlinkSync } from "node:fs"
import { execa } from "execa"
import { TikTokError } from "../../core/errors"
import type { Logger } from "../../core/log"

/** Kill FFmpeg if no output is received within this window after spawn. */
const FFMPEG_STARTUP_TIMEOUT = 30_000

/** Find the FFmpeg binary via `Bun.which()` or a PATH search. */
export function findFfmpegPath(): string | null {
  const bunWhich = (globalThis as { Bun?: { which?: (cmd: string) => string | null } }).Bun?.which
  if (typeof bunWhich === "function") {
    return (bunWhich("ffmpeg") as string) ?? null
  }
  const paths = process.env.PATH?.split(":") ?? []
  for (const dir of paths) {
    try {
      const full = `${dir}/ffmpeg`
      statSync(full)
      return full
    } catch {
      // not found in this directory
    }
  }
  return null
}

/**
 * Run FFmpeg to completion and return stdout — for output that is a file
 * rather than a pipe (the segment muxer's `-segment_list pipe:1`).
 */
async function runFfmpeg(args: string[], signal?: AbortSignal): Promise<string> {
  const ffmpegPath = findFfmpegPath()
  if (!ffmpegPath) {
    throw new TikTokError(
      "ffmpeg-not-found",
      "FFmpeg not found. Install it:\n" +
        "  Linux:  apt install ffmpeg / brew install ffmpeg / pacman -S ffmpeg\n" +
        "  macOS:  brew install ffmpeg\n" +
        "  Windows: choco install ffmpeg",
    )
  }
  try {
    const result = await execa(ffmpegPath, args, {
      cancelSignal: signal,
      stdio: ["ignore", "pipe", "pipe"],
    })
    return result.stdout ?? ""
  } catch (err: unknown) {
    if (signal?.aborted) {
      throw new TikTokError("aborted", "Aborted by user")
    }
    const message = err instanceof Error ? err.message : String(err)
    throw new TikTokError("ffmpeg-error", `FFmpeg failed: ${message}`)
  }
}

/** The media-processing capability `RecordingJob` depends on. */
export interface MediaConverter {
  /** Convert a TS file to MP4 (stream copy). Deletes the original on success. */
  convert: (input: string) => Promise<string>
  /** Split a file into `<name>_partN.mp4`; returns FFmpeg's CSV segment listing. */
  segment: (input: string, segmentSeconds: number, outputPattern: string) => Promise<string>
}

export function createMediaConverter(logger?: Logger, signal?: AbortSignal): MediaConverter {
  async function convert(input: string): Promise<string> {
    const output = input.replace(/\.(flv|ts)$/i, ".mp4")
    logger?.info(`Converting: ${input} → ${output}`)

    await runFfmpeg(["-i", input, "-c", "copy", "-y", output], signal)

    try {
      unlinkSync(input)
      logger?.info(`Deleted original: ${input}`)
    } catch {
      logger?.warn(`Could not delete original: ${input}`)
    }

    return output
  }

  async function segment(
    input: string,
    segmentSeconds: number,
    outputPattern: string,
  ): Promise<string> {
    return runFfmpeg(
      [
        "-i",
        input,
        "-c",
        "copy",
        "-f",
        "segment",
        "-segment_time",
        String(segmentSeconds),
        "-reset_timestamps",
        "1",
        "-segment_start_number",
        "1",
        "-segment_list",
        "pipe:1",
        "-segment_list_type",
        "csv",
        outputPattern,
      ],
      signal,
    )
  }

  return { convert, segment }
}

/**
 * Build FFmpeg HTTP option arguments for cookies and headers.
 * TikTok's CDN requires session cookies and a Referer to serve the stream.
 */
function buildHttpArgs(cookies?: Record<string, string>): string[] {
  const args: string[] = []

  // ponytail: user-agent header, CDNs tend to be picky
  args.push(
    "-user_agent",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:149.0) Gecko/20100101 Firefox/149.0",
  )
  args.push("-headers", "Referer: https://www.tiktok.com/\r\n")

  if (cookies && Object.keys(cookies).length > 0) {
    const cookieStr = Object.entries(cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("\r\n")
    args.push("-cookies", cookieStr)
  }

  return args
}

/** Standard FFmpeg reconnect + mpegts pipe arguments. */
const FFMPEG_BASE_ARGS = [
  "-reconnect",
  "1",
  "-reconnect_at_eof",
  "1",
  "-reconnect_streamed",
  "1",
  "-reconnect_delay_max",
  "5",
  "-c",
  "copy",
  "-f",
  "mpegts",
  "pipe:1",
]

/**
 * Spawn an FFmpeg process to download from `url` and pipe its stdout to
 * `writer` with backpressure handling.
 *
 * Uses child_process.spawn directly (not execa) because execa v9 defaults
 * to encoding stdout as UTF-8, which corrupts binary MPEG-TS data.
 */
export async function pipeFfmpegSegment(
  ffmpegPath: string,
  url: string,
  writer: WriteStream,
  signal: AbortSignal,
  maxDuration?: number,
  cookies?: Record<string, string>,
): Promise<void> {
  const durationArgs = maxDuration ? ["-t", String(maxDuration)] : []
  const httpArgs = buildHttpArgs(cookies)
  // ponytail: input options (-headers, -cookies, -user_agent) must come before -i
  const args = [...httpArgs, "-i", url, ...durationArgs, ...FFMPEG_BASE_ARGS]
  const proc: ChildProcess = spawn(ffmpegPath, args, {
    stdio: ["ignore", "pipe", "pipe"],
  })

  let stderr = ""
  let firstDataTimer: ReturnType<typeof setTimeout> | null = null

  const clearStartupTimer = () => {
    if (firstDataTimer) {
      clearTimeout(firstDataTimer)
      firstDataTimer = null
    }
  }

  // Forward abort signal to process
  const onAbort = () => {
    if (!proc.killed) proc.kill("SIGTERM")
  }
  signal.addEventListener("abort", onAbort, { once: true })

  proc.stderr?.on("data", (chunk: Buffer) => {
    clearStartupTimer()
    stderr += chunk.toString()
    if (stderr.length > 10000) stderr = stderr.slice(-5000)
  })

  proc.stdout?.on("data", (chunk: Buffer) => {
    clearStartupTimer()
    const canContinue = writer.write(chunk)
    if (!canContinue) {
      proc.stdout?.pause()
      writer.once("drain", () => proc.stdout?.resume())
    }
  })

  await new Promise<void>((resolve, reject) => {
    firstDataTimer = setTimeout(() => {
      if (!proc.killed) {
        proc.kill("SIGTERM")
        setTimeout(() => {
          if (!proc.killed) proc.kill("SIGKILL")
        }, 2000)
      }
      reject(
        new TikTokError(
          "ffmpeg-error",
          `FFmpeg startup timed out after ${FFMPEG_STARTUP_TIMEOUT / 1000}s\n${stderr.slice(-500)}`,
        ),
      )
    }, FFMPEG_STARTUP_TIMEOUT)

    proc.on("close", (code) => {
      clearStartupTimer()
      signal.removeEventListener("abort", onAbort)
      if (signal.aborted) {
        resolve()
        return
      }
      if (code === 0 || code === null) {
        resolve()
        return
      }
      reject(
        new TikTokError("ffmpeg-error", `FFmpeg exited with code ${code}\n${stderr.slice(-500)}`),
      )
    })

    proc.on("error", (err) => {
      clearStartupTimer()
      signal.removeEventListener("abort", onAbort)
      reject(err)
    })
  })
}
