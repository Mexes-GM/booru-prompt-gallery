/**
 * UI copy catalogs stay in lockstep: every English key has a message in each
 * language, no stray keys, the same `{placeholders}`, and every `t('key')` in
 * the app points at a key that exists. Also which language a browser gets.
 *
 * Run with: npx ts-node --project __tests__/tsconfig.json __tests__/i18n-catalog.verify.ts
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { en } from '../lib/i18n/messages/en'
import { es } from '../lib/i18n/messages/es'
import { ja } from '../lib/i18n/messages/ja'
import { ru } from '../lib/i18n/messages/ru'
import { zhCN } from '../lib/i18n/messages/zh-CN'
import { addCatalog, detectLocale, formatMessage, isLocale, LOCALE_NAMES, LOCALES, translate, type MessageKey } from '../lib/i18n'

let passed = 0
const check = (fn: () => void) => { fn(); passed++ }

const enKeys = Object.keys(en) as MessageKey[]
const translations = { es, 'zh-CN': zhCN, ja, ru }

/** `{count|one|few|many}` is a word chosen by a number, not another placeholder. */
const PLURAL = /\{(\w+)\|([^{}]*)\}/g
const placeholders = (text: string) =>
  [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',')

for (const [language, catalog] of Object.entries(translations)) {
  check(() => {
    assert.deepEqual(Object.keys(catalog).sort(), [...enKeys].sort(), `${language} must translate exactly the English keys`)
    for (const key of enKeys) {
      assert.ok(en[key].trim().length > 0, `empty English message: ${key}`)
      assert.ok(catalog[key].trim().length > 0, `empty ${language} message: ${key}`)
      assert.equal(placeholders(catalog[key]), placeholders(en[key]), `${language} placeholder mismatch: ${key}`)
      for (const [plural, name, forms] of catalog[key].matchAll(PLURAL)) {
        assert.ok(en[key].includes(`{${name}}`), `${language} unknown number in ${plural}: ${key}`)
        assert.equal(forms.split('|').length, new Intl.PluralRules(language).resolvedOptions().pluralCategories.length - 1, `${language} plural forms: ${key}`)
      }
    }
  })
}

check(() => {
  assert.equal(translate('en', 'hero.tagline'), en['hero.tagline'])
  // Until a language is loaded its texts read in English.
  assert.equal(translate('zh-CN', 'hero.showSpecimen'), en['hero.showSpecimen'])
  addCatalog('zh-CN', zhCN)
  assert.equal(translate('zh-CN', 'hero.showSpecimen'), zhCN['hero.showSpecimen'])
  assert.equal(translate('zh-CN', 'query.sendingTo', { provider: 'Gelbooru' }), '发送到 Gelbooru：')
  assert.equal(formatMessage('{a} + {b}', { a: 1, b: 2 }), '1 + 2')
  assert.equal(formatMessage('{missing} stays', {}), '{missing} stays')
})

check(() => {
  const posts = (count: number | string) => formatMessage('{count} {count|пост|поста|постов}', { count }, 'ru')
  assert.deepEqual([1, 3, 5, 11, 21, 22, '100'].map(posts), ['1 пост', '3 поста', '5 постов', '11 постов', '21 пост', '22 поста', '100 постов'])
})

check(() => {
  assert.equal(detectLocale(['ja-JP', 'en-US']), 'ja')
  assert.equal(detectLocale(['de-DE', 'ru']), 'ru')
  assert.equal(detectLocale(['en-GB', 'es']), 'en')
  assert.equal(detectLocale(['zh-CN', 'zh']), 'zh-CN')
  assert.equal(detectLocale(['zh-TW', 'zh', 'en']), 'en')
  assert.equal(detectLocale([]), 'en')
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
    for (const match of source.matchAll(/\b(?:t|tCurrent|translate)\s*\(\s*['"]([a-zA-Z][\w.]*)['"]/g)) {
      const key = match[1]
      if (!key.includes('.')) continue // not an i18n key (e.g. a local helper named t)
      if (!keySet.has(key)) missing.push(`${file}: ${key}`)
    }
  }
  assert.deepEqual(missing, [], `unknown message keys: ${missing.join('; ')}`)
})

// A memoized component skips its parent's re-render on a language change, so one that reads
// texts must subscribe with useI18n() or it keeps the previous language.
check(() => {
  const root = join(__dirname, '..')
  const stale: string[] = []
  for (const file of ['app', 'components'].flatMap((dir) => sourceFiles(join(root, dir)))) {
    const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    for (const match of source.matchAll(/^(?:export )?const (\w+) = memo\([\s\S]*?^\}\)/gm)) {
      if (/\btCurrent\(|\b[A-Z_]+_TEXT\b/.test(match[0]) && !/\buseI18n\(\)/.test(match[0])) stale.push(`${file}: ${match[1]}`)
    }
  }
  assert.deepEqual(stale, [], `memoized components without useI18n(): ${stale.join('; ')}`)
})

console.log(`i18n-catalog: ${passed} checks passed (${enKeys.length} keys)`)
