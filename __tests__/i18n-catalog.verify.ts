/**
 * UI copy catalogs stay in lockstep: every English key has a Chinese message,
 * no stray keys, the same `{placeholders}`, and every `t('key')` in the app
 * points at a key that exists.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/i18n-catalog.verify.ts
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { en } from '../lib/i18n/messages/en'
import { zhCN } from '../lib/i18n/messages/zh-CN'
import { formatMessage, isLocale, LOCALE_NAMES, LOCALES, translate, type MessageKey } from '../lib/i18n'

let passed = 0
const check = (fn: () => void) => { fn(); passed++ }

const enKeys = Object.keys(en) as MessageKey[]
const zhKeys = Object.keys(zhCN) as MessageKey[]

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

check(() => {
  assert.deepEqual([...zhKeys].sort(), [...enKeys].sort(), 'zh-CN must translate exactly the English keys')
})

check(() => {
  for (const key of enKeys) {
    assert.ok(en[key].trim().length > 0, `empty English message: ${key}`)
    assert.ok(zhCN[key].trim().length > 0, `empty Chinese message: ${key}`)
    assert.equal(placeholders(zhCN[key]), placeholders(en[key]), `placeholder mismatch: ${key}`)
  }
})

check(() => {
  assert.equal(translate('en', 'hero.tagline'), en['hero.tagline'])
  assert.equal(translate('zh-CN', 'hero.showSpecimen'), zhCN['hero.showSpecimen'])
  assert.equal(translate('zh-CN', 'query.sendingTo', { provider: 'Gelbooru' }), '发送到 Gelbooru：')
  assert.equal(formatMessage('{a} + {b}', { a: 1, b: 2 }), '1 + 2')
  assert.equal(formatMessage('{missing} stays', {}), '{missing} stays')
})

check(() => {
  assert.equal(isLocale('zh-CN'), true)
  assert.equal(isLocale('fr'), false)
  assert.equal(isLocale(null), false)
  for (const locale of LOCALES) {
    assert.ok(LOCALE_NAMES[locale]?.trim(), `missing display name for ${locale}`)
  }
})

// Every literal key passed to t() / translate() must exist in the English catalog.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [full] : []
  })
}

check(() => {
  const root = join(__dirname, '..')
  const files = ['app', 'components', 'hooks', 'lib'].flatMap((dir) => sourceFiles(join(root, dir)))
  const keySet = new Set<string>(enKeys)
  const missing: string[] = []
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/\b(?:t|translate)\s*\(\s*['"]([a-zA-Z][\w.]*)['"]/g)) {
      const key = match[1]
      if (!key.includes('.')) continue // not an i18n key (e.g. a local helper named t)
      if (!keySet.has(key)) missing.push(`${file}: ${key}`)
    }
  }
  assert.deepEqual(missing, [], `unknown message keys: ${missing.join('; ')}`)
})

console.log(`i18n-catalog: ${passed} checks passed (${enKeys.length} keys)`)
