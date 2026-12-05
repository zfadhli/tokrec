/**
 * TikTok API — resolves room IDs, live status, and stream URLs.
 *
 * `createTikTokClient` is a thin orchestrator: per-tick cache, cache
 * invalidation, and `discover()` over sources returning `Candidate`s. The chain
 * turns failures into evidence instead of aborting. `getVerdict` is the only
 * public verdict surface.
 *
 * All public methods share a per-tick cache so the page is fetched at most once
 * per poll cycle. The optional `signal` aborts in-flight HTTP requests.
 */

import type { Logger } from "../../core/log"
import { isLiveReason, type Verdict, verdictOf } from "../../core/verdict"
import type { HttpClient } from "../http"
import { type DiscoverySource, discover, type ResolveContext } from "./discovery/chain"
import { createApiLiveSource, createProfileSource } from "./discovery/fallback"
import { createPageSource } from "./discovery/page"
import { createPageFetcher } from "./page"
import { createWebcastApi } from "./webcast"

export interface TikTokClient {
  /** Check if a room is currently live. */
  isRoomAlive(roomId: string): Promise<boolean>
  /** Get the best-quality FLV stream URL for a room. Returns null on failure. */
  getLiveUrl(roomId: string): Promise<string | null>
  /** Full per-tick verdict with reason, refs, evidence trail, and failure. */
  getVerdict(user: string): Promise<Verdict>
  /** Invalidate per-tick cache (call at start of each poll tick). */
  invalidateCache(): void
}

export function createTikTokClient(
  http: HttpClient,
  logger?: Logger,
  showDebug?: boolean,
  signal?: AbortSignal,
): TikTokClient {
  // Debug logging helper — writes to stderr only when --debug is passed.
  const debug = (msg: string) => {
    logger?.debug(msg)
    if (showDebug) process.stderr.write(`[API_DEBUG] ${msg}\n`)
  }
  let cached: Verdict | null = null
  let cachedUser = ""
  const webcast = createWebcastApi(http, debug, signal)
  const tryFetchPage = createPageFetcher(http, debug, signal)
  const sources: DiscoverySource[] = [
    createPageSource(),
    createApiLiveSource(),
    createProfileSource(),
  ]

  return {
    invalidateCache() {
      cached = null
      cachedUser = ""
    },

    async getVerdict(user: string): Promise<Verdict> {
      if (!cached || cachedUser !== user) {
        cached = await resolveVerdict(user)
        cachedUser = user
      }
      return cached
    },

    async isRoomAlive(roomId: string): Promise<boolean> {
      if (cached?.room && String(cached.room.id) === String(roomId)) {
        return isLiveReason(cached.reason)
      }
      // Use the lightweight check_alive endpoint instead of re-fetching
      // the full room/info response.
      return webcast.fetchCheckAlive(roomId)
    },

    async getLiveUrl(roomId: string): Promise<string | null> {
      if (cached?.room && String(cached.room.id) === String(roomId) && cached.stream) {
        return cached.stream.url
      }
      // Room ID, not a username: never route this through the user cache.
      const res = await webcast.fetchStreamUrlFromApi(roomId)
      return res.ok ? res.value : null
    },
  }

  // ─── Internal: discovery chain → one verdict ───

  async function resolveVerdict(user: string): Promise<Verdict> {
    const ctx: ResolveContext = { user, http, debug, fetchPage: tryFetchPage, webcast }
    const { candidate, evidence } = await discover(sources, ctx)
    switch (candidate.kind) {
      case "room":
        return verdictOf({ room: candidate.room, stream: candidate.stream, evidence })
      case "denied":
        return verdictOf({ room: candidate.room, denied: true, evidence })
      case "failed":
        return verdictOf({ failure: candidate.error, evidence })
      case "miss":
        return verdictOf({ evidence })
    }
  }
}
