import { describe, expect, test } from "bun:test"
import { SERVER_COOKIES, splitCookies } from "../src/io/http"

describe("cookie seeding", () => {
  test("strips the routing hints TikTok computes per session", () => {
    const { seed, stale } = splitCookies({
      sessionid_ss: "abc",
      ttwid: "wid",
      "tt-target-idc": "useast2a",
      "tt-target-idc-sign": "sig",
    })
    expect(stale).toEqual([...SERVER_COOKIES])
    expect(seed.map(([name]) => name)).toEqual(["sessionid_ss", "ttwid"])
  })

  test("keeps values verbatim and reports nothing stale for a clean config", () => {
    const { seed, stale } = splitCookies({ sessionid_ss: "abc", msToken: "tok" })
    expect(seed).toEqual([
      ["sessionid_ss", "abc"],
      ["msToken", "tok"],
    ])
    expect(stale).toEqual([])
  })

  test("reaches the public barrel, so the CLI needs no copy of the names", async () => {
    const lib = await import("../src")
    expect(lib.splitCookies).toBe(splitCookies)
  })
})
