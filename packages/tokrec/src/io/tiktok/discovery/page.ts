import type { RoomRef } from "../../../core/verdict"
import type { SigiState } from "../parse"
import {
  extractSigiState,
  extractStreamUrlFast,
  extractUserFromUniversalData,
  findStreamUrlRecursively,
} from "../parse"
import type { Candidate, DiscoverySource, ResolveContext } from "./chain"
import { fromRoomInfo, miss, withStream } from "./chain"

/**
 * Page source: server-rendered SIGI_STATE first, then the async-loaded legacy
 * module, then `__UNIVERSAL_DATA_FOR_REHYDRATION__`. Throws propagate to the
 * chain, which records them and moves on — never a dead end.
 */
export function createPageSource(): DiscoverySource {
  return {
    id: "page",
    async find(ctx: ResolveContext): Promise<Candidate> {
      const page = await ctx.fetchPage(ctx.user, "/live")
      const html = page?.html ?? ""
      ctx.debug(
        page
          ? `fetchLiveInfo: /live returned ${html.length} bytes (${page.baseUrl})`
          : "fetchLiveInfo: all domains blocked for /live page",
      )

      // A `failed` sub-step is not terminal: later paths still get their chance.
      // It is returned only if nothing else hit.
      let failure: Extract<Candidate, { kind: "failed" }> | null = null
      const attempt = async (pending: Promise<Candidate>): Promise<Candidate | null> => {
        const candidate = await pending
        if (candidate.kind === "room" || candidate.kind === "denied") return candidate
        if (candidate.kind === "failed") failure ??= candidate
        return null
      }

      const sigi: SigiState | null = page ? extractSigiState(html) : null
      ctx.debug(`fetchLiveInfo: SIGI_STATE ${sigi ? "found" : "not found"}`)
      const liveRoom = sigi?.LiveRoom?.liveRoomUserInfo?.liveRoom
      const roomId = sigi?.LiveRoom?.liveRoomUserInfo?.user?.roomId
      const id = roomId ? String(roomId) : null

      // 1. Server-rendered liveRoom wins — no extra request needed.
      if (liveRoom && id) {
        const room: RoomRef = {
          id,
          title: liveRoom.title ?? null,
          live: liveRoom.status === 2, // 2 = live, 4 = offline
        }
        ctx.debug(`fetchLiveInfo: primary path — roomId=${room.id}, live=${room.live}`)
        if (!room.live) return { kind: "room", room, stream: null, source: "sigi" }
        const knownUrl = extractStreamUrlFast(liveRoom) ?? findStreamUrlRecursively(sigi)
        return withStream(ctx, room, "sigi", knownUrl)
      }

      // 2. roomId present but liveRoom async-loaded: the Webcast API is authoritative.
      if (id) {
        const found = await attempt(fromRoomInfo(ctx, id, "room-info"))
        if (found) return found
      }

      // 3. Legacy async-loaded SIGI_STATE.
      if (sigi) {
        const found = await attempt(sigiLegacy(sigi, ctx))
        if (found) return found
      }

      // 4. Universal data — SIGI_STATE's successor, from the already-fetched page.
      const universalRoomId = extractUserFromUniversalData(html).roomId
      ctx.debug(`fetchLiveInfo: universal data roomId=${universalRoomId ?? "null"}`)
      if (universalRoomId) {
        const found = await attempt(fromRoomInfo(ctx, universalRoomId, "room-info"))
        if (found) return found
      }

      return failure ?? miss("page: no room id")
    },
  }
}

/**
 * Secondary live-info extraction when SIGI_STATE's LiveRoom data is
 * async-loaded. Uses LiveRoom.liveRoomStatus for the live flag and
 * UserModule.users[user].roomId for the room ID. Stream URL comes from the
 * Webcast API (room/info/) as a final fallback.
 */
async function sigiLegacy(sigi: SigiState, ctx: ResolveContext): Promise<Candidate> {
  const isLive = sigi.LiveRoom?.liveRoomStatus === 2 // 2 = live

  // UserModule is usually populated even when LiveRoom is not.
  const owner = sigi.UserModule?.users?.[ctx.user]
  const raw = owner?.roomId
  const roomId = raw ? String(typeof raw === "object" ? (raw.id ?? "") : raw) : ""

  // No roomId available — treat as offline (room/enter was unreliable).
  if (!roomId) return miss("sigi-legacy: no roomId")

  const room: RoomRef = { id: roomId, title: null, live: isLive }
  if (!isLive) return { kind: "room", room, stream: null, source: "sigi" }
  return withStream(ctx, room, "sigi", null)
}
