/**
 * querySelectorAllDeep, the query through open shadow roots that the side panel injects into the
 * generator page (extension/sidepanel). Injected functions can't share helpers, so there are six
 * copies; each one is taken from the shipped source and run against a minimal DOM.
 *
 * Covers:
 *   1. Every copy returns the same elements in the same order as visiting the page element by
 *      element, over random trees with nested open shadow roots.
 *   2. The copies that take a root: hosts inside it, a root that is itself a host, detached roots.
 *   3. An invalid selector throws, also on an empty page.
 *   4. The auto-download observer's long-lived copy finds shadow roots added between two scans.
 *   5. A wait poll that closes a modal sees what the page adds in response, shadow roots included.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/extension-deep-query.verify.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import * as vm from "node:vm"

let passed = 0
const check = (name: string, fn: () => void) => {
  try { fn(); passed++ } catch (err) { console.error(`FAIL: ${name}`); throw err }
}

const readScript = (name: string) => readFileSync(join(__dirname, "..", "extension", "sidepanel", name), "utf8").replace(/\r\n/g, "\n")

// ── Minimal DOM: tag and class selectors; other valid selectors match nothing ──
class FakeNode {
  children: FakeNode[] = []
  shadowRoot: FakeNode | null = null
  textContent = ""
  onClick = () => {}

  constructor(public tag = "", public classes: string[] = []) {}

  append<T extends FakeNode>(child: T): T {
    this.children.push(child)
    return child
  }
  attachShadow() {
    return (this.shadowRoot = new FakeNode())
  }
  click() {
    this.onClick()
  }
  descendants(): FakeNode[] {
    return this.children.flatMap((child) => [child, ...child.descendants()])
  }
  querySelectorAll(selector: string) {
    if (selector.includes("!!")) throw new SyntaxError(`'${selector}' is not a valid selector`)
    const parts = selector.split(",").map((part) => /^([a-z][\w-]*)?(?:\.([\w-]+))?$/.exec(part.trim()))
    return this.descendants().filter((el) =>
      parts.some((m) => m && (!m[1] || m[1] === el.tag) && (!m[2] || el.classes.includes(m[2]))),
    )
  }
}

class FakeDocument extends FakeNode {
  body = this.append(new FakeNode("body"))

  createTreeWalker(root: FakeNode, whatToShow: number) {
    const nodes = whatToShow === 1 ? root.descendants() : [] // no text nodes here
    const walker = {
      currentNode: root,
      nextNode: () => {
        const next = nodes.shift()
        if (next) walker.currentNode = next
        return next ?? null
      },
    }
    return walker
  }
  dispatchEvent() {}
}

type DeepQuery = (selector: string, root?: FakeNode | null) => FakeNode[]

/** The reference: query every element, then its shadow root, then its children. */
const queryEachElement = (selector: string, root: FakeNode) => {
  const found = new Set<FakeNode>()
  const visit = (node: FakeNode) => {
    for (const match of node.querySelectorAll(selector)) found.add(match)
    if (node.shadowRoot) visit(node.shadowRoot)
    node.children.forEach(visit)
  }
  visit(root)
  return [...found]
}

// ── The shipped copies ──
const COPY = /^( *)const (?:listRoots = [\s\S]*?\n\1const )?querySelectorAllDeep = [\s\S]*?\n\1};/gm
const copies = ["07-targeting.js", "08-queue-wait.js", "09-inject.js", "10-slots.js", "12-autodl.js"].flatMap((file) =>
  (readScript(file).match(COPY) ?? []).map((source) => ({
    file,
    takesRoot: !source.includes("listRoots"),
    on: (document: FakeDocument): DeepQuery =>
      vm.runInNewContext(`(() => {${source}\nreturn querySelectorAllDeep })()`, { document, NodeFilter: { SHOW_ELEMENT: 1 } }),
  })),
)
const plain = <T>(list: T[]) => Array.from(list) // arrays from the vm context have another prototype
const same = (actual: FakeNode[], expected: FakeNode[]) =>
  assert.ok(actual.length === expected.length && actual.every((el, i) => el === expected[i]), `${actual.length} vs ${expected.length} elements`)

check("all six copies are found", () => {
  assert.deepEqual(copies.map((c) => c.file), ["07-targeting.js", "08-queue-wait.js", "09-inject.js", "09-inject.js", "10-slots.js", "12-autodl.js"])
  assert.deepEqual(copies.filter((c) => !c.takesRoot).map((c) => c.file), ["08-queue-wait.js", "10-slots.js"])
})

// ── 1 and 2) Random trees ──
let seed = 7
const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n

function randomPage() {
  const document = new FakeDocument()
  const detached = new FakeNode("div")
  const parents: FakeNode[] = [document.body, detached]
  for (let i = 0; i < 80; i++) {
    const el = parents[random(parents.length)].append(new FakeNode(["div", "span", "button", "h2"][random(4)], random(3) ? [] : ["x"]))
    parents.push(el)
    if (random(6) === 0) parents.push(el.attachShadow())
  }
  return { document, detached, elements: parents.slice(2) }
}

check("same elements in the same order as visiting every element", () => {
  let inShadow = 0
  for (let i = 0; i < 60; i++) {
    const { document, detached, elements } = randomPage()
    for (const { file, takesRoot, on } of copies) {
      const query = on(document)
      for (const selector of ["div", ".x", "h2, button.x"]) {
        const expected = queryEachElement(selector, document)
        inShadow += expected.length - document.querySelectorAll(selector).length
        same(query(selector), expected)
        if (!takesRoot) continue
        for (const root of [detached, ...elements.slice(0, 12)]) same(query(selector, root), queryEachElement(selector, root))
      }
      if (takesRoot) assert.equal(query("div", null).length, 0, `${file}: no root, no elements`)
    }
  }
  assert.ok(inShadow > 1000, "the trees put matches inside shadow roots")
})

// ── 3) Invalid selectors ──
check("an invalid selector throws", () => {
  for (const { on } of copies) assert.throws(() => on(new FakeDocument())("!!"), /not a valid selector/)
})

// ── 4) Nothing is remembered between two scans ──
check("the auto-download copy sees shadow roots added after its first query", () => {
  const document = new FakeDocument()
  const host = document.body.append(new FakeNode("div"))
  const query = copies.find((c) => c.file === "12-autodl.js")!.on(document)
  assert.equal(query(".x").length, 0)
  const nestedHost = host.attachShadow().append(new FakeNode("div"))
  const image = nestedHost.attachShadow().append(new FakeNode("img", ["x"]))
  assert.deepEqual(plain(query(".x")), [image])
  host.shadowRoot = null
  assert.equal(query(".x").length, 0, "a removed shadow root is gone too")
})

// ── 5) The page changes in the middle of a wait poll ──
check("a wait poll sees the notification that closing the modal opens", () => {
  const document = new FakeDocument()
  const closeButton = document.body.append(new FakeNode("button", ["user-upgrade-close"]))
  closeButton.onClick = () => {
    const toast = document.body.append(new FakeNode("div")).attachShadow().append(new FakeNode("div", ["el-message"]))
    toast.textContent = "Task creation failed"
  }
  let poll: (() => any) | undefined
  const ctx: any = {
    document,
    window: {},
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
    KeyboardEvent: class {},
    console: { log() {}, warn() {} },
    dlog() {},
    GENERATE_TIMEOUT_MS: 1000,
    POST_CLICK_MODAL_WATCH_MS: 1000,
    setTimeout: (fn: () => void) => fn(),
    chrome: { runtime: {}, scripting: { executeScript: (opts: any) => { poll = opts.func } } },
  }
  vm.createContext(ctx)
  vm.runInContext(readScript("08-queue-wait.js"), ctx, { filename: "08-queue-wait.js" })
  vm.runInContext("waitForGenerateButtonFree(1)", ctx)
  const result = poll!()
  assert.equal(result.hitLimit, true)
  assert.equal(result.taskFailed, true)
})

console.log(`${passed} checks passed`)
