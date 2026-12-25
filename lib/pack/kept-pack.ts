/** Helpers for a pack kept while the Pack Builder is closed or its base is changing. */
import { tCurrent } from "@/lib/i18n/use-i18n"

export function keptPackMessage(promptCount: number): string {
  if (promptCount <= 0) return tCurrent("pack.kept.none")
  return tCurrent(promptCount === 1 ? "pack.kept.one" : "pack.kept.many", { count: promptCount })
}

export type PackBaseKey =
  | { kind: 'card'; id: number }
  | { kind: 'character'; names: readonly string[] }
  | { kind: 'prompt'; text: string }

const looseName = (name: string) => name.trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ')
const looseText = (text: string) => text.trim().replace(/\s+/g, ' ')

/** True when `next` is the base the current pack already has, so picking it reopens the pack as is. Characters compare by name in order (the first is the base). */
export function isSamePackBase(current: PackBaseKey | null, next: PackBaseKey): boolean {
  if (!current || current.kind !== next.kind) return false
  if (current.kind === 'card' && next.kind === 'card') return current.id === next.id
  if (current.kind === 'character' && next.kind === 'character') {
    return current.names.length === next.names.length && current.names.every((name, i) => looseName(name) === looseName(next.names[i]))
  }
  if (current.kind === 'prompt' && next.kind === 'prompt') return looseText(current.text) !== '' && looseText(current.text) === looseText(next.text)
  return false
}
