/**
 * Verification tests for the extension's Prompt History list (app/extension/pocket-history-sheet.tsx):
 * a row's content, and with it its derived prompt, is built when the list opens only for the first
 * screenful and the last row. The other rows are empty items of a full row's height.
 *
 * Run with: npm test -- extension-history-rows
 */
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { HistoryList } from "../app/extension/pocket-history-sheet"
import type { HistoryItem } from "../lib/storage"

let passed = 0
let failed = 0

function assert(condition: boolean, label: string) {
  if (condition) {
    passed++
  } else {
    failed++
    console.error(`FAIL: ${label}`)
  }
}

const items = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `h${i}`,
    postId: i + 1,
    provider: "danbooru",
    timestamp: 1_700_000_000_000 - i,
    post: { id: i + 1, tag_string: `1girl solo tag_${i}`, rating: "g", _provider: "danbooru" },
  })) as unknown as HistoryItem[]

/** The list's rows as rendered on opening, before any effect or scroll. */
function openRows(count: number, windowHeight: number): string[] {
  Object.assign(globalThis, { window: { innerHeight: windowHeight } })
  const html = renderToStaticMarkup(
    createElement(HistoryList, {
      history: items(count),
      promptOptions: { excludeInput: "", addInput: "", includeCharacters: true, optimizeTags: false },
      globalWeights: {},
      isGlobalWeightsEnabled: false,
      hasTarget: true,
      onNoTarget: () => {},
      onUsedPrompt: () => {},
      removeHistoryItem: () => {},
      clearHistory: () => {},
    }),
  )
  return html.match(/<li.*?<\/li>/g) ?? []
}

const isBuilt = (row: string) => row.includes("<p")

// ── A long history: every row is an item, few are built ──
{
  const rows = openRows(500, 800)
  const built = rows.flatMap((row, i) => (isBuilt(row) ? [i] : []))
  assert(rows.length === 500, `all 500 rows are list items (got ${rows.length})`)
  assert(built.join() === "0,1,2,3,4,5,6,7,8,9,499", `first screenful and last row are built (got ${built.join()})`)
  assert(rows[0].includes("tag 0") && rows[499].includes("tag 499"), "built rows show their own prompt")
  assert(rows.every((row) => isBuilt(row) !== row.includes("h-[calc(")), "exactly the empty rows have a fixed height")
}

// ── A taller window builds more ──
{
  const built = openRows(500, 1600).filter(isBuilt).length
  assert(built === 21, `a 1600 px window builds 20 rows and the last (got ${built})`)
}

// ── A short history is built whole ──
assert(openRows(8, 800).every(isBuilt), "a history that fits the window has no empty rows")

console.log(`extension-history-rows: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
