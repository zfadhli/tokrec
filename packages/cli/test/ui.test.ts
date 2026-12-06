import { afterEach, describe, expect, spyOn, test } from "bun:test"
import type { RecorderController } from "@zfadhli/tokrec"
import { attachDisplay, checking } from "../src/ui"

const writes: string[] = []
let writeSpy: ReturnType<typeof spyOn> | null = null

function spyStdout(): void {
  writeSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    writes.push(String(chunk))
    return true
  }) as typeof process.stdout.write)
}

afterEach(() => {
  writes.length = 0
  writeSpy?.mockRestore()
  writeSpy = null
})

/** Minimal `on`-only recorder stand-in; `attachDisplay` subscribes, never calls. */
function stubRecorder(): {
  recorder: Pick<RecorderController, "on">
  emit: (event: string, payload: unknown) => void
} {
  const handlers = new Map<string, (payload: unknown) => void>()
  const recorder = {
    on: (event: string, handler: (payload: unknown) => void) => {
      handlers.set(event, handler)
    },
  }
  return {
    recorder: recorder as unknown as Pick<RecorderController, "on">,
    emit: (event, payload) => handlers.get(event)?.(payload),
  }
}

describe("restricted / no-stream display", () => {
  test("userRestricted names the store the refused session came from", () => {
    spyStdout()
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "x", "the Firefox session")
    emit("verdict", {
      reason: "restricted",
      room: null,
      stream: null,
      evidence: [],
      failure: null,
    })
    const out = writes.join("")
    expect(out).toContain("refused")
    expect(out).toContain("the Firefox session is not eligible")
    expect(out).toContain("-c <cookies.json>")
  })

  // `room/info` answers 4003110 for an offline room too, so the display must
  // not claim a reason the caller never established.
  test("userRestricted states the refusal, not an inferred age gate", () => {
    spyStdout()
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "x", "/path/cookies.json")
    emit("verdict", {
      reason: "restricted",
      room: null,
      stream: null,
      evidence: [],
      failure: null,
    })
    const out = writes.join("")
    expect(out).toContain("4003110")
    expect(out).not.toContain("age-")
    expect(out).not.toContain("login-gated")
  })

  test("userRestricted stays grammatical when no store is known", () => {
    spyStdout()
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "x")
    emit("verdict", {
      reason: "restricted",
      room: null,
      stream: null,
      evidence: [],
      failure: null,
    })
    const out = writes.join("")
    expect(out).toContain("refused")
    expect(out).toContain("-c <cookies.json>")
    expect(out).not.toContain("is not eligible")
    expect(out).not.toContain("undefined")
  })

  test("userLiveNoStream mentions no stream URL", () => {
    spyStdout()
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "x")
    emit("verdict", {
      reason: "no-stream-url",
      room: { id: "123", title: null, live: true },
      stream: null,
      evidence: [],
      failure: null,
    })
    expect(writes.join("")).toContain("no stream URL")
  })
})

describe("spinner in non-interactive mode", () => {
  test("emits plain lines, no cursor-hide or carriage-return rewrites", () => {
    spyStdout()
    checking("x")
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "x")
    emit("verdict", {
      reason: "live",
      room: { id: "123", title: null, live: true },
      stream: { url: "https://cdn/x.flv" },
      evidence: [],
      failure: null,
    })
    const out = writes.join("")
    expect(out).toContain("Checking @x")
    expect(out).not.toContain("\u001B[?25l")
    expect(out).not.toContain("\r")
  })
})

describe("attachDisplay", () => {
  test("a live verdict prints [LIVE] with the room id", () => {
    spyStdout()
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "someone")
    emit("verdict", {
      reason: "live",
      room: { id: "42", title: null, live: true },
      stream: { url: "https://cdn/x.flv" },
      evidence: [],
      failure: null,
    })
    const out = writes.join("")
    expect(out).toContain("[LIVE]")
    expect(out).toContain("42")
  })

  test("a finished download prints [DONE] with filename and size", () => {
    spyStdout()
    const { recorder, emit } = stubRecorder()
    attachDisplay(recorder, "someone")
    emit("record", {
      phase: "download",
      file: "/out/someone=20260101_000000.ts",
      duration: 12,
      size: 2048,
    })
    const out = writes.join("")
    expect(out).toContain("someone=20260101_000000.ts")
    expect(out).toContain("KB")
  })
})
