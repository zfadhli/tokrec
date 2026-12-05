/**
 * HTTP — the transport layer in one file: the wreq-js session (TLS fingerprint
 * impersonation, cookie jar, proxy) and the token-bucket rate limiter that
 * keeps polling from tripping TikTok's WAF.
 *
 * This file owns the `HttpClient` contract: it is the seam every adapter and
 * `test/utils/mock-http.ts` implement. There is no second definition.
 */

import { createSession, type Session } from "wreq-js"
import type { RecorderConfig } from "../app/config"

// BodyInit is only available inside declare module "bun" in bun-types, not as a global
// under the ES2022 lib. We explicitly import it to keep core/ focused on ES2022.
export type HttpBody = import("bun").BodyInit

export interface HttpClient {
  get: (url: string, signal?: AbortSignal) => Promise<Response>
  post: (
    url: string,
    body?: HttpBody,
    headers?: Record<string, string>,
    signal?: AbortSignal,
  ) => Promise<Response>
  close: () => Promise<void>
}

const REQUEST_TIMEOUT_MS = 15_000

/** Standard browser headers to avoid TikTok WAF detection. */
const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:149.0) Gecko/20100101 Firefox/149.0",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5",
  "Accept-Encoding": "gzip, deflate, br",
  "Upgrade-Insecure-Requests": "1",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
}

/**
 * Routing hints TikTok computes per session: the datacentre hint and its
 * signature. Sent by hand a value from a config file is stale by definition,
 * and `tt-target-idc=useast2a` makes `room/info` answer 4003110 — the same
 * refusal an age-restricted room returns, so the failure reads as a private
 * room. Measured against tokgo (`internal/tiktok/client.go`), which strips
 * both names for the same reason.
 */
export const SERVER_COOKIES: readonly string[] = ["tt-target-idc", "tt-target-idc-sign"]

/**
 * Split configured cookies into the ones we may send and the ones TikTok owns.
 * `stale` is non-empty whenever the config carries a hint we are ignoring, so
 * the caller can say so instead of silently dropping it.
 */
export function splitCookies(cookies: Record<string, string>): {
  seed: [string, string][]
  stale: string[]
} {
  const seed: [string, string][] = []
  const stale: string[] = []
  for (const entry of Object.entries(cookies)) {
    if (SERVER_COOKIES.includes(entry[0])) stale.push(entry[0])
    else seed.push(entry)
  }
  return { seed, stale }
}

export async function createHttpClient(config: RecorderConfig): Promise<HttpClient> {
  const session: Session = await createSession({
    browser: "firefox_149",
    os: "windows",
    proxy: config.proxy,
  })

  // Seed cookies into the session jar so all subsequent requests are authenticated.
  // NOTE: Using a Cookie header does NOT populate wreq-js's cookie jar —
  // we must use session.setCookie() instead.
  // Seed for all TikTok domains since cookies may not propagate across
  // subdomains automatically in wreq-js's cookie jar.
  if (config.cookies && "sessionid_ss" in config.cookies) {
    const domains = ["https://www.tiktok.com", "https://webcast.tiktok.com", "https://m.tiktok.com"]
    const { seed } = splitCookies(config.cookies)
    for (const domain of domains) {
      for (const [name, value] of seed) session.setCookie(name, value, domain)
    }
  }

  // Token bucket: a minimum interval between requests. `0` or less is unlimited.
  const minIntervalMs = config.ratePerSecond ? 1000 / config.ratePerSecond : 0
  let lastTokenTime = 0

  /** Wait for the next rate-limit token, abort-aware so a stop does not wait one out. */
  async function waitForToken(signal: AbortSignal): Promise<void> {
    if (minIntervalMs <= 0 || signal.aborted) return
    const waitTime = Math.max(0, lastTokenTime + minIntervalMs - Date.now())
    if (waitTime > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, waitTime)
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer)
            resolve()
          },
          { once: true },
        )
      })
    }
    lastTokenTime = Date.now()
  }

  async function rateLimitedFetch(
    url: string,
    options?: { method?: string; body?: unknown; headers?: Record<string, string> },
    external?: AbortSignal,
  ): Promise<Response> {
    const controller = new AbortController()
    const onAbort = () => controller.abort(external?.reason)
    if (external?.aborted) controller.abort(external.reason)
    else external?.addEventListener("abort", onAbort, { once: true })
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      await waitForToken(controller.signal)
      const res = await session.fetch(url, {
        method: options?.method,
        body: options?.body as never,
        headers: {
          ...BROWSER_HEADERS,
          ...options?.headers,
        },
        signal: controller.signal,
      })
      // SAFETY: wreq-js returns its own Response-compatible object; the port only
      // needs the standard `status`, `ok`, and `text()` surface.
      return res as unknown as Response
    } finally {
      clearTimeout(timeout)
      external?.removeEventListener("abort", onAbort)
    }
  }

  return {
    get: async (url: string, signal?: AbortSignal) => rateLimitedFetch(url, undefined, signal),
    post: async (
      url: string,
      body?: HttpBody,
      headers?: Record<string, string>,
      signal?: AbortSignal,
    ) =>
      rateLimitedFetch(
        url,
        {
          method: "POST",
          body: body as never,
          headers: {
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            ...headers,
          },
        },
        signal,
      ),
    close: async () => {
      await session.close()
    },
  }
}
