/**
 * Verdict — the per-tick liveness result, its machine-readable reason, and the
 * policy that turns both into an action.
 *
 * Pure domain: no I/O, no clock, no promises, no imports outside `core/`. `reason`
 * is derived by `verdictOf`, never passed by callers; discovery reports facts, one
 * total function decides what they mean. `planTick` maps that verdict plus loop
 * facts to a `TickPlan`, which `app/recorder.ts` executes.
 */

/**
 * Machine-readable reason for a LIVE status verdict.
 * "live" = stream URL resolved; "offline" = room not live;
 * "restricted" = live but age-protected/gated (stream refused);
 * "no-stream-url" = live but no URL and no gate evidence;
 * "no-room-id" = no discovery path produced a room ID;
 * "error" = network/parse failure across paths.
 */
export type LiveReason =
  | "live"
  | "offline"
  | "restricted"
  | "no-stream-url"
  | "no-room-id"
  | "error"

export interface RoomRef {
  readonly id: string
  readonly title: string | null
  readonly live: boolean
}

export interface StreamRef {
  readonly url: string
}

/** Where a fact came from. Legacy `LiveInfo.source` values stay valid. */
export type SourceId = "page" | "sigi" | "room-info" | "api-live" | "profile" | "none"

export type EvidenceOutcome = "hit" | "miss" | "denied" | "error"

export interface Evidence {
  readonly source: SourceId
  readonly outcome: EvidenceOutcome
}

export interface Verdict {
  readonly reason: LiveReason
  readonly room: RoomRef | null
  readonly stream: StreamRef | null
  readonly evidence: readonly Evidence[]
  readonly failure: Error | null
}

/** Whether a reason means the room itself is live (holding or recording). */
export function isLiveReason(reason: LiveReason): boolean {
  return reason === "live" || reason === "restricted" || reason === "no-stream-url"
}

/**
 * The single constructor for `Verdict`. Six branches cover every reason;
 * precedence is failure → no room → offline → denied → live → no URL.
 */
export function verdictOf(x: {
  room?: RoomRef | null
  stream?: StreamRef | null
  denied?: boolean
  failure?: Error | null
  evidence?: readonly Evidence[]
}): Verdict {
  const room = x.room ?? null
  const stream = x.stream ?? null
  const base = { room, stream, evidence: x.evidence ?? [], failure: x.failure ?? null }

  if (x.failure) return { ...base, reason: "error" }
  if (!room) return { ...base, reason: "no-room-id" }
  if (!room.live) return { ...base, reason: "offline" }
  if (x.denied) return { ...base, reason: "restricted" }
  if (stream) return { ...base, reason: "live" }
  return { ...base, reason: "no-stream-url" }
}

/** Loop state the tick policy reads. Never mutated here. */
export interface TickFacts {
  readonly recording: boolean
  readonly recordedSec: number
  readonly oneShot: boolean
  readonly consecutiveErrors: number
}

/**
 * The action one tick takes; `app/recorder.ts` executes it.
 *
 * No user-stop arm: `stop()` aborts the scope, which ends the poll loop before
 * the next tick. A user stop is a signal, never a verdict.
 */
export type TickPlan =
  | { kind: "poll"; note: string }
  | { kind: "hold"; reason: "restricted" | "no-stream-url"; room: RoomRef }
  | { kind: "record"; room: RoomRef; stream: StreamRef }
  | { kind: "stop"; why: "one-shot" | "gave-up" }

/** Map a verdict plus loop facts to the next action. Total over `LiveReason`. */
export function planTick(v: Verdict, f: TickFacts): TickPlan {
  switch (v.reason) {
    case "live":
      if (f.recording) return { kind: "poll", note: "already recording" }
      if (!v.room || !v.stream) return { kind: "poll", note: "live without refs" }
      return { kind: "record", room: v.room, stream: v.stream }

    case "no-stream-url":
    case "restricted":
      if (!v.room) return { kind: "poll", note: "missing room" }
      return { kind: "hold", reason: v.reason, room: v.room }

    case "offline":
      return f.oneShot && f.recordedSec > 0
        ? { kind: "stop", why: "one-shot" }
        : { kind: "poll", note: "offline" }

    case "no-room-id":
      return f.consecutiveErrors >= 10
        ? { kind: "stop", why: "gave-up" }
        : { kind: "poll", note: "no room" }

    case "error":
      return { kind: "poll", note: v.failure?.message ?? "error" }
  }
}
