/**
 * Browser cookie extraction — reads TikTok session cookies from Firefox's
 * cookie store using bun:sqlite (no external dependencies).
 *
 * Falls back to cookies.json if Firefox isn't available or if no TikTok
 * login session is found.
 */

import { Database } from "bun:sqlite"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * Load `{ sessionid_ss, ... }` from a cookies.json path (default
 * `./cookies.json`). Returns null when the file is missing, unparseable, or
 * carries no session cookie — the caller decides whether to warn or prompt.
 */
export function loadCookiesFile(cookiesPath?: string): Record<string, string> | null {
  const path = cookiesPath ?? join(process.cwd(), "cookies.json")
  if (!existsSync(path)) return null
  try {
    const data = JSON.parse(readFileSync(path, "utf-8")) as Record<string, string | undefined>
    if (data.sessionid_ss && data.sessionid_ss.length > 0) {
      return data as Record<string, string>
    }
    return null
  } catch {
    return null
  }
}

/** Where the session cookies came from, plus any store the resolution bypassed. */
export interface ResolvedCookies {
  cookies: Record<string, string>
  source: "Firefox" | "cookies.json"
  path: string
  /** A usable `./cookies.json` that lost to another source: a different account, possibly. */
  shadowed: string | null
}

/**
 * Resolve the session cookies: an explicit `-c` path wins, then Firefox, then
 * `./cookies.json`. Firefox-first is the documented default, but an explicit
 * path must never lose to auto-detection — the two stores can hold different
 * TikTok accounts, and only one of them may be eligible for a given room.
 */
export function resolveCookies(
  cookiesPath?: string,
  readFirefox: () => Record<string, string> | null = extractTikTokCookiesFromFirefox,
): ResolvedCookies | null {
  if (cookiesPath) {
    const fromFile = loadCookiesFile(cookiesPath)
    return fromFile
      ? { cookies: fromFile, source: "cookies.json", path: cookiesPath, shadowed: null }
      : null
  }
  const cwdJson = join(process.cwd(), "cookies.json")
  const firefoxCookies = readFirefox()
  if (firefoxCookies) {
    const fileCookies = loadCookiesFile(cwdJson)
    const shadowed =
      fileCookies && fileCookies.sessionid_ss !== firefoxCookies.sessionid_ss ? cwdJson : null
    return { cookies: firefoxCookies, source: "Firefox", path: "Firefox profile", shadowed }
  }
  const fileCookies = loadCookiesFile(cwdJson)
  return fileCookies
    ? { cookies: fileCookies, source: "cookies.json", path: cwdJson, shadowed: null }
    : null
}

/**
 * Extract TikTok session cookies from Firefox's cookie store.
 *
 * Queries ALL cookies for TikTok domains from Firefox, including the
 * Slardar WAF challenge cookie which is needed to bypass bot detection.
 *
 * Returns null if Firefox isn't found, cookies can't be read, or no
 * sessionid_ss cookie exists (without which the session is useless).
 */
export function extractTikTokCookiesFromFirefox(): Record<string, string> | null {
  const dbPath = findFirefoxCookieDb()
  if (!dbPath) return null

  try {
    const db = new Database(dbPath, { readonly: true })
    try {
      const rows = db
        .query(
          `SELECT name, value FROM moz_cookies
           WHERE host LIKE '%.tiktok.com' OR host LIKE '%.tiktokv.com'`,
        )
        .all() as Array<{ name: string; value: string }>

      // Require sessionid_ss — without it the session is useless
      const hasSession = rows.some((r) => r.name === "sessionid_ss")
      if (!hasSession) return null

      const cookies: Record<string, string> = {}
      for (const row of rows) {
        cookies[row.name] = row.value
      }
      return cookies
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

/**
 * Locate the Firefox cookies.sqlite by scanning profile directories.
 *
 * Strategy:
 *   1. Check ~/.mozilla/firefox/ for profiles.ini and parse the default profile.
 *   2. Fall back to scanning directory entries that look like Firefox profiles
 *      (contain a cookies.sqlite file).
 */
/** @public Exported for testing */
export function findFirefoxCookieDb(): string | null {
  const firefoxDir = join(homedir(), ".mozilla", "firefox")
  if (!existsSync(firefoxDir)) return null

  // Try profiles.ini first for a reliable default-profile path
  const iniPath = join(firefoxDir, "profiles.ini")
  if (existsSync(iniPath)) {
    try {
      const profilePath = parseFirefoxProfilesIni(iniPath, firefoxDir)
      if (profilePath) {
        const dbPath = join(profilePath, "cookies.sqlite")
        if (existsSync(dbPath)) return dbPath
      }
    } catch {
      // fall through to directory scan
    }
  }

  // Fallback: scan for any directory containing cookies.sqlite
  const entries = readdirSync(firefoxDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    const dbPath = join(firefoxDir, entry.name, "cookies.sqlite")
    if (existsSync(dbPath)) return dbPath
  }

  return null
}

/**
 * Parse Firefox's profiles.ini to find the default profile path.
 *
 * The INI format looks like:
 *   [Profile0]
 *   Name=default
 *   IsRelative=1
 *   Path=1pese0rl.default-release
 *   Default=1
 */
/** @public Exported for testing */
export function parseFirefoxProfilesIni(iniPath: string, firefoxDir: string): string | null {
  const text = readFileSync(iniPath, "utf-8")

  let defaultPath: string | null = null
  let isRelative = true
  let inProfile = false

  for (const line of text.split("\n")) {
    const trimmed = line.trim()

    // Section header
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      if (inProfile && defaultPath) break // found it
      inProfile = trimmed.toLowerCase().startsWith("[profile")
      if (inProfile) {
        defaultPath = null
        isRelative = true
      }
      continue
    }

    if (!inProfile) continue

    const lower = trimmed.toLowerCase()
    if (lower.startsWith("path=")) {
      defaultPath = trimmed.slice(5)
    } else if (lower.startsWith("isrelative=")) {
      isRelative = trimmed.slice(11).trim() !== "0"
    } else if (lower.startsWith("default=")) {
      if (trimmed.slice(8).trim() !== "1") {
        // Not the default profile — skip
        inProfile = false
        defaultPath = null
      }
    }
  }

  if (!defaultPath) return null
  return isRelative ? join(firefoxDir, defaultPath) : defaultPath
}
