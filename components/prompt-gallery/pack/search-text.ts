/** What the pack searches, in plain words. Pure, so the wording is tested. */
import type { MessageKey } from "@/lib/i18n"
import { tCurrent } from "@/lib/i18n/use-i18n"
import type { SceneSearch, SourcePlan } from "@/lib/pack/source-plan"
import type { PackPeople } from "@/lib/pack/scene/scene-pool"
import { peopleWords, showTag } from "./slots"
import { countText, listOf } from "./pack-text"

const listWords = (tags: readonly string[]) => listOf(tags.map(showTag))

export function searchDescription(
  search: Pick<SceneSearch, "kind" | "poses"> & {
    tags?: readonly string[]
    people?: PackPeople
    concept?: SceneSearch["concept"]
    everyone?: true
    trait?: string
  },
  character: string | null,
  planPeople: PackPeople | null,
): string {
  const people = search.people ?? planPeople
  const doing =
    search.poses.length > 0
      ? tCurrent("pack.search.doing", { poses: listWords(search.poses) })
      : ""
  const withPeople = people
    ? tCurrent("pack.search.withPeople", { people: peopleWords(people) })
    : ""
  switch (search.kind) {
    case "own":
      if (doing) return `${character ?? tCurrent("pack.search.theCharacter")}${doing}`
      return search.tags?.includes("solo")
        ? tCurrent("pack.search.characterAlone", {
            name: character ?? tCurrent("pack.search.theCharacter"),
          })
        : tCurrent("pack.search.characterAloneOrOthers", {
            name: character ?? tCurrent("pack.search.theCharacter"),
          })
    case "group":
      return people
        ? tCurrent("pack.search.picturesWith", { people: peopleWords(people) })
        : tCurrent("pack.search.samePeople")
    case "gallery":
      return tCurrent("pack.search.gallery")
    case "kin":
      return `${tCurrent("pack.search.kin", { trait: showTag(search.trait ?? "") })}${doing}`
    case "theme":
    case "anchor":
      if (!doing && search.concept) {
        return `${donorDescription(search.concept.role, search.concept.tags)}${withPeople}`
      }
      if (!doing && search.everyone) {
        return search.tags?.includes("solo")
          ? tCurrent("pack.search.anyoneAloneForEvery")
          : tCurrent("pack.search.anyoneForEvery", { withPeople })
      }
      if (!doing && search.tags?.includes("solo")) return tCurrent("pack.search.anyoneAlone")
      return `${tCurrent("pack.search.anyone")}${doing}${withPeople}`
  }
}

const RATING_KEYS: Record<string, MessageKey> = {
  "rating:general": "pack.search.rating.safe",
  "rating:sensitive": "pack.search.rating.sensitive",
  "rating:questionable": "pack.search.rating.questionable",
  "rating:explicit": "pack.search.rating.explicit",
}

export function ratingsSentence(ratings: readonly string[]): string {
  const words = ratings.map((r) =>
    RATING_KEYS[r] ? tCurrent(RATING_KEYS[r]) : r.replace(/^rating:/, ""),
  )
  return tCurrent("pack.search.ratings", { ratings: listOf(words) })
}

export function searchRule(): string {
  return tCurrent("pack.search.rule")
}

export function noPostsSentence(kind: SceneSearch["kind"], site: string): string {
  return kind === "own"
    ? tCurrent("pack.search.noPostsOwn", { site })
    : tCurrent("pack.search.noPostsThese", { site })
}

export function leftOutSentence(
  leftOut: SourcePlan["leftOut"],
  site: string,
  limit: number,
): string | null {
  if (leftOut.length === 0) return null
  const tags = listWords(leftOut.map((l) => l.tag))
  return tCurrent("pack.search.leftOut", {
    tags,
    site,
    limit: countText(limit, "tag"),
  })
}

export const searchCount = (
  adds: number,
  posts: number,
  ended: boolean,
  earlier: number = 0,
): string => {
  const count =
    posts > adds
      ? tCurrent("pack.search.newOf", { adds, posts: countText(posts, "post") })
      : countText(adds, "post")
  return `${count}${
    earlier > 0 ? tCurrent("pack.search.earlier", { count: earlier }) : ""
  }${ended && posts > 0 ? tCurrent("pack.search.allThere") : ""}`
}

export function donorDescription(
  kind: "wearing" | "where",
  conditions: readonly string[],
): string {
  if (kind === "wearing") {
    return tCurrent("pack.search.donorWearing", { conditions: listWords(conditions) })
  }
  const first = showTag(conditions[0] ?? "")
  return tCurrent(
    /^[aeiou]/i.test(first) ? "pack.search.donorWhereAn" : "pack.search.donorWhereA",
    { conditions: listWords(conditions) },
  )
}

export function donorRole(kind: "wearing" | "where"): string {
  return tCurrent(
    kind === "wearing" ? "pack.search.donorWearingRole" : "pack.search.donorWhereRole",
  )
}

export const lookDescription = (character: string) =>
  tCurrent("pack.search.lookDescription", { character })

export const profileLookDescription = (characters: readonly string[]) =>
  characters.length === 1
    ? tCurrent("pack.search.profileLookOne", { character: characters[0] })
    : tCurrent("pack.search.profileLookMany", { characters: listOf(characters) })

export const searchTagsText = (search: Pick<SceneSearch, "tags">) => search.tags.join(" ")
