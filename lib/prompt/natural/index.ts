/**
 * Booru tags -> natural-language prompts without a model call:
 *
 *   const scene = buildScene({ general, characters, copyrights, artists, rating }, overrides)
 *   renderFlux2(scene).text
 */
export { buildScene, normalizeTag, peopleCount, resolveNames, sceneTagCount, splitPromptTags, titleCase, type CharacterTraits, type NaturalPromptInput } from "./scene"
export { type PhraseDictionary } from "./prose"
export { renderAnima, renderFlux2, renderMoss } from "./renderers"
