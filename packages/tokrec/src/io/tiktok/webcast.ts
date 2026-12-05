import type { RoomRef, StreamRef } from "../../core/verdict"
import type { HttpClient } from "../http"
import { findStreamUrlRecursively } from "./parse"

const WEBCAST_BASE = "https://webcast.tiktok.com"

/**
 * Discriminated room/info result: refusals (notably status_code 4003110)
 * and transport failures surface as `{ ok: false }` instead of null.
 * `statusCode: 0` means the request threw before a status was read.
 */
export type RoomApiResult<T> =
  | { ok: true; value: T | null }
  | { ok: false; statusCode: number; body: string }

/** Authoritative room/info facts: the room plus its stream URL when present. */
export interface RoomFacts {
  readonly room: RoomRef
  readonly stream: StreamRef | null
}

/** What discovery sources consume. `createWebcastApi` is the only implementation. */
export interface WebcastReader {
  fetchFromRoomApi: <T>(
    roomId: string,
    extract: (data: Record<string, unknown>) => T | null,
  ) => Promise<RoomApiResult<T>>
  fetchCheckAlive: (roomId: string) => Promise<boolean>
  fetchStreamUrlFromApi: (roomId: string) => Promise<RoomApiResult<string>>
  /** room/info as domain facts; 4003110 comes back as `{ ok: false }`. */
  roomInfo: (roomId: string) => Promise<RoomApiResult<RoomFacts>>
  /** Resolve a 4003110 refusal: alive → restricted candidate, else offline. */
  refusedRoom: (roomId: string, title: string | null) => Promise<RoomRef>
}

export function createWebcastApi(
  http: HttpClient,
  debug: (msg: string) => void,
  signal?: AbortSignal,
): WebcastReader {
  /**
   * GET → JSON with the contract every Webcast call shares: gate refusals
   * (status_code 4003110) and transport failures come back as `{ ok: false }`
   * instead of collapsing into null. `statusCode: 0` = threw before a status.
   */
  async function fetchJson<T>(
    url: string,
    label: string,
    extract: (data: Record<string, unknown>) => T | null,
  ): Promise<RoomApiResult<T>> {
    try {
      const res = await http.get(url, signal)
      debug(`${label} status=${res.status}, ok=${res.ok}`)
      if (!res.ok) return { ok: false, statusCode: res.status, body: "" }

      const text = await res.text()
      debug(`${label} returned ${text.length} bytes`)
      if (text.length === 0) return { ok: true, value: null }

      const data = JSON.parse(text) as Record<string, unknown>
      // status_code 4003110 = age-protected/restricted room: report it
      if (data.status_code === 4003110) return { ok: false, statusCode: 4003110, body: text }

      return { ok: true, value: extract(data) }
    } catch {
      return { ok: false, statusCode: 0, body: "" }
    }
  }

  async function fetchFromRoomApi<T>(
    roomId: string,
    extract: (data: Record<string, unknown>) => T | null,
  ): Promise<RoomApiResult<T>> {
    return fetchJson(
      `${WEBCAST_BASE}/webcast/room/info/?aid=1988&room_id=${roomId}&type=live`,
      `fetchFromRoomApi: roomId=${roomId}`,
      extract,
    )
  }

  /**
   * Lightweight liveness probe: cheaper than the full room/info response.
   * Failures read as `false`.
   *
   * Endpoint: /webcast/room/check_alive/?aid=1988&region=CH&room_ids={id}&user_is_login=true
   * Response: { "data": [{ "alive": true/false, "room_id": "..." }] }
   */
  async function fetchCheckAlive(roomId: string): Promise<boolean> {
    const res = await fetchJson(
      `${WEBCAST_BASE}/webcast/room/check_alive/?aid=1988&region=CH&room_ids=${roomId}&user_is_login=true`,
      `fetchCheckAlive: roomId=${roomId}`,
      (data) => (data.data as Array<{ alive?: boolean }> | undefined)?.[0]?.alive === true,
    )
    const alive = res.ok && res.value === true
    debug(`fetchCheckAlive: roomId=${roomId} alive=${alive}`)
    return alive
  }

  /**
   * Resolve a 4003110 room-gate refusal via check_alive: the room is live
   * (restricted) when alive, offline otherwise. Single home for this mapping.
   */
  async function refusedRoom(roomId: string, title: string | null): Promise<RoomRef> {
    debug(`refusedRoom: room/info refused roomId=${roomId} (status_code 4003110)`)
    const live = await fetchCheckAlive(roomId)
    return { id: roomId, title, live }
  }

  /**
   * Fetch room/info as domain facts. Requires a known roomId. A 4003110
   * refusal stays `{ ok: false, statusCode: 4003110 }` for the caller to map
   * via `refusedRoom`.
   */
  async function roomInfo(roomId: string): Promise<RoomApiResult<RoomFacts>> {
    const res = await fetchFromRoomApi<Record<string, unknown>>(
      roomId,
      (data) => (data as { data?: Record<string, unknown> }).data ?? null,
    )
    if (!res.ok) return res
    const roomData = res.value
    if (!roomData) return { ok: true, value: null }

    const title = (roomData.title as string | undefined) ?? null
    const streamUrl = findStreamUrlRecursively(roomData)
    return {
      ok: true,
      value: {
        room: { id: roomId, title, live: (roomData.status ?? 4) === 2 },
        stream: streamUrl ? { url: streamUrl } : null,
      },
    }
  }

  /**
   * Fetch stream URL from the Webcast API.
   * Covers cases where SIGI_STATE doesn't include stream data.
   * Refusals (4003110) and transport failures are reported so callers
   * can distinguish restricted rooms from missing URLs.
   */
  async function fetchStreamUrlFromApi(roomId: string): Promise<RoomApiResult<string>> {
    return fetchFromRoomApi(roomId, (data) => findStreamUrlRecursively(data))
  }

  return {
    fetchFromRoomApi,
    fetchCheckAlive,
    fetchStreamUrlFromApi,
    roomInfo,
    refusedRoom,
  }
}
