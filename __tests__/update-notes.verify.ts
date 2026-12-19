/**
 * The Update Notes panel's releases (components/prompt-gallery/update-notes.ts): the list's shape,
 * and which releases someone sees: every one since the last they opened, so releases that ship
 * close together don't hide each other's notes.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/update-notes.verify.ts
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { compareVersions, earlierReleases, KEPT_RELEASES, RELEASES, releasesToShow, type Release } from "../components/prompt-gallery/update-notes"

let passed = 0
const check = (name: string, fn: () => void) => {
  try {
    fn()
    passed++
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")) as { version: string }

check("the newest release is package.json's version", () => {
  assert.equal(RELEASES[0]?.version, pkg.version)
})

check("releases newest first, each once, at most KEPT_RELEASES, none empty", () => {
  for (let i = 1; i < RELEASES.length; i++) assert.equal(compareVersions(RELEASES[i - 1].version, RELEASES[i].version), 1, `${RELEASES[i - 1].version} before ${RELEASES[i].version}`)
  assert.ok(RELEASES.length <= KEPT_RELEASES)
  for (const r of RELEASES) {
    assert.ok(r.notes.length > 0, `${r.version} has notes`)
    assert.equal(new Set(r.notes.map((n) => n.title)).size, r.notes.length, `${r.version}: titles are keys`)
  }
})

check("compareVersions reads numbers, not text", () => {
  assert.equal(compareVersions("10.9.1", "10.12.0"), -1)
  assert.equal(compareVersions("10.12.0", "10.9.1"), 1)
  assert.equal(compareVersions("10.12.0", "10.12.0"), 0)
  assert.equal(compareVersions("10.12", "10.12.0"), 0)
})

const R = (version: string): Release => ({ version, notes: [{ kind: "new", title: version, body: "" }] })
const LIST = [R("10.14.0"), R("10.13.0"), R("10.12.0"), R("10.9.1")]
const versions = (rs: Release[]) => rs.map((r) => r.version).join(" ")

check("every release since the one last seen", () => {
  assert.equal(versions(releasesToShow(LIST, "10.12.0")), "10.14.0 10.13.0")
  assert.equal(versions(releasesToShow(LIST, "10.9.1")), "10.14.0 10.13.0 10.12.0")
  assert.equal(versions(releasesToShow(LIST, "10.10.0")), "10.14.0 10.13.0 10.12.0", "a version that never had notes")
})

check("away longer than the list keeps: all of it", () => {
  assert.equal(versions(releasesToShow(LIST, "10.8.4")), "10.14.0 10.13.0 10.12.0 10.9.1")
})

check("nothing new, a first visit or an unreadable value: the latest release", () => {
  assert.equal(versions(releasesToShow(LIST, "10.14.0")), "10.14.0")
  assert.equal(versions(releasesToShow(LIST, null)), "10.14.0")
  assert.equal(versions(releasesToShow(LIST, "")), "10.14.0")
  assert.equal(versions(releasesToShow([], "10.0.0")), "")
})

check("earlier releases: every kept one not shown, newest first", () => {
  assert.equal(versions(earlierReleases(LIST, releasesToShow(LIST, "10.12.0"))), "10.12.0 10.9.1")
  assert.equal(versions(earlierReleases(LIST, releasesToShow(LIST, null))), "10.13.0 10.12.0 10.9.1")
  assert.equal(versions(earlierReleases(LIST, releasesToShow(LIST, "10.8.4"))), "")
})

check("the release with the scene model stays open under Earlier updates", () => {
  assert.ok(RELEASES.some((r) => r.version === "10.12.0" && r.highlight))
})

console.log(`update-notes: ${passed} checks passed`)
