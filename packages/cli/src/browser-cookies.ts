/**
 * Browser cookie extraction — reads TikTok session cookies from cookies.json,
 * or from Firefox's cookie store via bun:sqlite (no external dependencies).
 */

import { Database } from "bun:sqlite"
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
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

/** Where the session cookies came from. */
export interface ResolvedCookies {
  cookies: Record<string, string>
  source: "Firefox" | "cookies.json"
  path: string
}

/**
 * Resolve the session cookies: an explicit `-c` path wins, then `./cookies.json`,
 * then Firefox. The file comes before the browser store because a `cookies.json`
 * is a deliberate choice — the Firefox session may be a different TikTok account,
 * and only one of them may be eligible for a given room. An explicit `-c` path
 * never falls through to auto-detection.
 */
export function resolveCookies(
  cookiesPath?: string,
  readFirefox: () => Record<string, string> | null = extractTikTokCookiesFromFirefox,
): ResolvedCookies | null {
  if (cookiesPath) {
    const fromFile = loadCookiesFile(cookiesPath)
    return fromFile ? { cookies: fromFile, source: "cookies.json", path: cookiesPath } : null
  }
  const cwdJson = join(process.cwd(), "cookies.json")
  const fileCookies = loadCookiesFile(cwdJson)
  if (fileCookies) return { cookies: fileCookies, source: "cookies.json", path: cwdJson }
  const firefoxCookies = readFirefox()
  return firefoxCookies
    ? { cookies: firefoxCookies, source: "Firefox", path: "Firefox profile" }
    : null
}

/**
 * Extract TikTok session cookies from Firefox's cookie store.
 *
 * Returns all TikTok cookies, including the Slardar WAF challenge cookie, and
 * null when Firefox isn't found or the store carries no `sessionid_ss`.
 */
export function extractTikTokCookiesFromFirefox(): Record<string, string> | null {
  const dbPath = findFirefoxCookieDb()
  if (!dbPath) return null
  return readTikTokCookies(dbPath)
}

/**
 * Read TikTok cookies out of a `cookies.sqlite`, through a snapshot copy rather
 * than the live file.
 *
 * Two measured reasons. Opening Firefox's database read-only fails with
 * `disk I/O error` while the browser holds it. And a running browser keeps the
 * schema together with the newest rows in an un-checkpointed `-wal`, so a copy
 * of the main file alone answers `no such table: moz_cookies` — the `-wal` and
 * `-shm` have to travel with it.
 */
export function readTikTokCookies(dbPath: string): Record<string, string> | null {
  let dir: string | null = null
  try {
    dir = mkdtempSync(join(tmpdir(), "tokrec-firefox-"))
    for (const suffix of ["", "-wal", "-shm"]) {
      const src = `${dbPath}${suffix}`
      if (existsSync(src)) copyFileSync(src, join(dir, `cookies.sqlite${suffix}`))
    }

    const db = new Database(join(dir, "cookies.sqlite"), { readonly: true })
    try {
      const rows = db
        .query(
          `SELECT name, value FROM moz_cookies
           WHERE host LIKE '%.tiktok.com' OR host LIKE '%.tiktokv.com'`,
        )
        .all() as Array<{ name: string; value: string }>

      // Require sessionid_ss — without it the session is useless
      if (!rows.some((r) => r.name === "sessionid_ss")) return null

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
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true })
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
