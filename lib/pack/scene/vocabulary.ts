/**
 * A recording view of the tag slots (overrides: tag -> "category:subcategory") for the scene cache: every read is noted
 * with its answer, so a later pool can tell whether the same reads still give the same answers with its own overrides.
 * `wholeVocabulary` (reads as a whole) and `derivedRead` (one value derived from many slots) cover what a per-key
 * note can't; outside a recording view both pass through.
 */

/** The slots one extraction read, and how to tell whether they still read the same. */
export class Reads {
  readonly raw: Record<string, string>
  readonly keys: string[] = []
  readonly values: Array<string | undefined> = []
  /** Read as a whole: only these very overrides give the same answers. */
  whole = false
  readonly derived: Array<{ value: unknown; recheck: (raw: Record<string, string>) => unknown; same: (a: unknown, b: unknown) => boolean }> = []

  constructor(raw: Record<string, string>) {
    this.raw = raw
  }

  holds(overrides: Record<string, string>): boolean {
    if (overrides === this.raw) return true
    if (this.whole) return false
    for (let i = 0; i < this.keys.length; i++) if (overrides[this.keys[i]] !== this.values[i]) return false
    for (const d of this.derived) if (!d.same(d.recheck(overrides), d.value)) return false
    return true
  }
}

const views = new WeakMap<object, Reads>()

export function recordingOverrides(raw: Record<string, string>, reads: Reads): Record<string, string> {
  const note = (key: string) => {
    reads.keys.push(key)
    reads.values.push(raw[key])
  }
  const view = new Proxy(raw, {
    get(target, key, receiver) {
      if (typeof key === 'string') note(key)
      return Reflect.get(target, key, receiver)
    },
    has(target, key) {
      if (typeof key === 'string') note(key)
      return Reflect.has(target, key)
    },
    ownKeys(target) {
      reads.whole = true
      return Reflect.ownKeys(target)
    },
    getOwnPropertyDescriptor(target, key) {
      reads.whole = true
      return Reflect.getOwnPropertyDescriptor(target, key)
    },
  })
  views.set(view, reads)
  return view
}

/** The plain overrides, for reading them as a whole; a recording view notes that its reads depend on all of them. */
export function wholeVocabulary(overrides: Record<string, string>): Record<string, string> {
  const reads = views.get(overrides)
  if (!reads) return overrides
  reads.whole = true
  return reads.raw
}

/** `compute` on the plain overrides; a recording view notes the value, to be recomputed with later overrides and compared with `same`. */
export function derivedRead<T>(overrides: Record<string, string>, compute: (raw: Record<string, string>) => T, same: (a: T, b: T) => boolean): T {
  const reads = views.get(overrides)
  const value = compute(reads ? reads.raw : overrides)
  if (reads) reads.derived.push({ value, recheck: compute, same: same as (a: unknown, b: unknown) => boolean })
  return value
}
