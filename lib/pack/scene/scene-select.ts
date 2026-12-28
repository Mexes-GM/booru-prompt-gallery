/**
 * Scene selection for coverage, not frequency: round-robin over situations (largest first), and inside
 * one the scene farthest from those chosen. Scenes at least as typical as the situation's median go
 * first, since "farthest" alone picks oddities whose rare tags are hard to back up.
 */
import type { ScenePool } from './scene-pool'
import { setJaccard, type Scene } from './scene'

interface SelectOptions {
  rng: () => number
  /** Ids of the situations the user switched off. */
  disabledSituations?: readonly string[]
}

/** Tags that tell two scenes apart for selection: what they do and how they are framed. */
const fingerprint = (scene: Scene): string[] => [...scene.units.skeleton, ...scene.units.camera]

/** A scene not chosen yet, with its distance to the nearest chosen one (1 at most). */
interface Waiting {
  scene: Scene
  print: ReadonlySet<string>
  nearest: number
}

const waitingOf = (scene: Scene): Waiting => ({ scene, print: new Set(fingerprint(scene)), nearest: 1 })

const typicalityOf = (scene: Scene): number => scene.typicality ?? 1

/** Scenes of a situation split in those at least as typical as its median and the others. */
function splitByTypicality(scenes: Scene[]): { typical: Scene[]; rest: Scene[] } {
  const values = scenes.map(typicalityOf).sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  const median = values.length % 2 === 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2
  return {
    typical: scenes.filter((scene) => typicalityOf(scene) >= median),
    rest: scenes.filter((scene) => typicalityOf(scene) < median),
  }
}

export function selectScenes(pool: ScenePool, count: number, options: SelectOptions): Scene[] {
  const { rng } = options
  const disabled = new Set(options.disabledSituations ?? [])
  const byId = new Map(pool.scenes.map((scene) => [scene.postId, scene]))
  const queues = pool.situations
    .filter((situation) => !disabled.has(situation.id))
    .map((situation) => splitByTypicality(situation.sceneIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))))
    .map((queue) => ({ typical: queue.typical.map(waitingOf), rest: queue.rest.map(waitingOf) }))
    .filter((queue) => queue.typical.length + queue.rest.length > 0)

  const chosen: Scene[] = []
  while (chosen.length < count && queues.some((queue) => queue.typical.length + queue.rest.length > 0)) {
    for (const queue of queues) {
      if (chosen.length >= count) break
      const source = queue.typical.length > 0 ? queue.typical : queue.rest
      if (source.length === 0) continue
      const [picked] = source.splice(chosen.length === 0 ? Math.floor(rng() * source.length) : farthestIndex(source, rng), 1)
      chosen.push(picked.scene)
      // Each pick only adds its own distance to the scenes still waiting.
      for (const { typical, rest } of queues) {
        for (const group of [typical, rest]) for (const other of group) other.nearest = Math.min(other.nearest, 1 - setJaccard(other.print, picked.print))
      }
    }
  }
  return chosen
}

/** Index of the scene whose nearest chosen scene is the farthest (random among ties). */
function farthestIndex(candidates: readonly Waiting[], rng: () => number): number {
  let bestDistance = -1
  let best: number[] = []
  candidates.forEach(({ nearest }, i) => {
    if (nearest > bestDistance + 1e-9) {
      bestDistance = nearest
      best = [i]
    } else if (Math.abs(nearest - bestDistance) <= 1e-9) {
      best.push(i)
    }
  })
  return best[Math.floor(rng() * best.length)]
}
