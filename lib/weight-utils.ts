import { splitCommaSeparatedTags, joinTags } from '@/lib/utils/tag-utils'

export const applyWeights = (prompt: string, weights: Record<string, number>): string => {
    if (!prompt) return ""

    const processedTags = splitCommaSeparatedTags(prompt).map(tag => {
        const baseTag = parseTagString(tag).text
        // Keys in the weights map are lowercase (cleanPrompt normalizes them).
        const newWeight = weights[baseTag.toLowerCase()]
        if (newWeight === undefined) return tag
        // 1.0 is pass-through: the key stays listed in Manage without forcing (tag:1.0).
        if (newWeight === 1.0) return tag
        return `(${baseTag}:${newWeight})`
    })

    return joinTags(processedTags)
}

/** A tag read from prompt syntax: the tag itself and, when the text gave one, its weight. */
export interface WeightedTag {
    /** The tag without brackets, weight or escapes, as typed otherwise ("score_9", "Masterpiece"). */
    tag: string
    /** Undefined when the text carried no weight; 1 when it said so ("(smile:1)"). */
    weight?: number
}

/** True when the bracket at the start of `text` closes at its last character (escaped brackets don't count). */
function wrapsWhole(text: string): boolean {
    let depth = 0
    for (let i = 0; i < text.length; i++) {
        const c = text[i]
        if (c === '\\') { i++; continue }
        if (c === '(' || c === '[') depth++
        else if (c === ')' || c === ']') {
            depth--
            if (depth === 0) return i === text.length - 1
        }
    }
    return false
}

const EXPLICIT_WEIGHT = /^(.*\S)\s*:\s*(\d+(?:\.\d*)?|\.\d+)$/

/**
 * Reads the weight syntax of a prompt tag, as ComfyUI and A1111 read it:
 * "(smile:1.3)" is 1.3, "(smile)" is 1.1, "((smile))" is 1.21, "[smile]" is 1 / 1.1, and
 * "smile:1.3" without brackets is 1.3 (the natural-language converter strips it the same way).
 * Escaped brackets ("kashima \(kancolle\)") are part of the tag and come back unescaped.
 * A qualifier ("kashima (kancolle)") or an emoticon (":3", "(o)_(o)") is a tag, not a weight.
 */
export function readWeightedTag(raw: string): WeightedTag {
    let text = raw.trim()
    let weight = 1
    let weighted = false
    while (text.length >= 2 && ((text[0] === '(' && text.endsWith(')')) || (text[0] === '[' && text.endsWith(']'))) && wrapsWhole(text)) {
        const round = text[0] === '('
        let inner = text.slice(1, -1).trim()
        const explicit = round ? EXPLICIT_WEIGHT.exec(inner) : null
        if (explicit) {
            weight *= Number(explicit[2])
            inner = explicit[1].trim()
        } else {
            weight *= round ? 1.1 : 1 / 1.1
        }
        weighted = true
        text = inner
    }
    if (!weighted) {
        const bare = EXPLICIT_WEIGHT.exec(text)
        if (bare && /\p{L}/u.test(bare[1]) && !bare[1].endsWith(':')) {
            weight = Number(bare[2])
            text = bare[1].trim()
            weighted = true
        }
    }
    const tag = text.replace(/\\([()[\]\\])/g, '$1').trim()
    if (!weighted || !tag || !Number.isFinite(weight)) return { tag: tag || raw.trim() }
    return { tag, weight: Math.round(weight * 1000) / 1000 }
}

/** A tag with a weight written as the app writes weights: "(smile:1.3)"; weight 1 or none: the tag alone. */
export const writeWeight = (tag: string, weight: number | undefined): string =>
    weight === undefined || weight === 1 ? tag : `(${tag}:${weight})`

export const parseTagString = (rawTag: string): { text: string; weight: number } => {
    const trimmed = rawTag.trim()

    const weightMatch = trimmed.match(/^\((.*):([0-9.]+)\)$/)
    if (weightMatch) {
        return {
            text: weightMatch[1].trim(),
            weight: parseFloat(weightMatch[2])
        }
    }

    const simpleParenMatch = trimmed.match(/^\((.*)\)$/)
    if (simpleParenMatch && !trimmed.includes(':')) {
        return {
            text: simpleParenMatch[1].trim(),
            weight: 1.1
        }
    }

    return {
        text: trimmed,
        weight: 1.0
    }
}
