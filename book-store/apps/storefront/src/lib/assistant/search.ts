import { FILLER, QUESTION_WORDS, forms, tokenize } from "./words"

export type Searchable = {
  title: string
  topics?: string
  body: string
  path?: string
}

type Message = { role: "user" | "assistant"; content: string }

/** A rough stem, so that "סידורים" finds "סידור". Only used for finding text. */
function stems(word: string): string[] {
  return forms(word).flatMap((form) => {
    const short = form.length >= 5 ? form.replace(/(?:יות|ים|ות)$/, "") : form
    return short !== form && short.length >= 3 ? [form, short] : [form]
  })
}

const stemSet = (text = "") => new Set(tokenize(text).flatMap(stems))

/**
 * Ranks entries by the words of the conversation. Rare words count more than
 * common ones, titles more than body text, and the newest message the most.
 */
export function createSearch(groups: Searchable[][], messages: readonly Message[]) {
  const terms = new Map<string, number>()
  messages
    .filter(({ role }) => role === "user")
    .slice(-3)
    .reverse()
    .forEach(({ content }, age) => {
      for (const word of tokenize(content).slice(0, 60)) {
        if (word.length < 2 || FILLER.has(word) || QUESTION_WORDS.has(word)) continue
        terms.set(word, Math.max(terms.get(word) || 0, 1 / (age + 1)))
      }
    })
  // Books linked in the last answer are what "and the large one?" refers to.
  const last = messages.findLast(({ role }) => role === "assistant")?.content || ""
  const linked = new Set(Array.from(last.matchAll(/\]\((\/[^)\s]+)\)/g), (match) => match[1]))

  const entries = groups.flat()
  const indexed = new Map(
    entries.map((entry) => [
      entry,
      { title: stemSet(entry.title), topics: stemSet(entry.topics), body: stemSet(entry.body) },
    ])
  )
  const scores = new Map<Searchable, number>()
  for (const [word, weight] of terms) {
    const options = stems(word)
    const found = (set: Set<string>) => options.some((option) => set.has(option))
    const hits: [Searchable, number][] = []
    for (const [entry, { title, topics, body }] of indexed) {
      const place = found(title) ? 3 : found(topics) ? 2 : found(body) ? 1 : 0
      if (place) hits.push([entry, place])
    }
    const rarity = Math.log(1 + entries.length / (hits.length || 1))
    for (const [entry, place] of hits)
      scores.set(entry, (scores.get(entry) || 0) + place * weight * rarity)
  }

  return <T extends Searchable>(group: T[], limit: number): T[] => {
    const perPath = new Map<string, number>()
    return group
      .map((entry) => ({
        entry,
        score: (scores.get(entry) || 0) + (entry.path && linked.has(entry.path) ? 5 : 0),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .filter(({ entry }) => {
        // Two passages of one article leave room for others.
        const count = (perPath.get(entry.path || "") || 0) + 1
        if (entry.path) perPath.set(entry.path, count)
        return !entry.path || count <= 2
      })
      .slice(0, limit)
      .map(({ entry }) => entry)
  }
}
