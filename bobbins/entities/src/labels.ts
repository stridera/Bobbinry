/** Words ending in s whose singular isn't the word without it. */
const UNRELIABLE = /^(.*(ss|us|is|oes|ves|ies|ses)|series|species|news)$/i

/** The singular of a type label's last word, or null when it can't be told. */
function singularWord(word: string): string | null {
  if (/^[^aeiou]{0,}[a-z]{2,}ies$/i.test(word) && !/^(series|species|movies|zombies)$/i.test(word)) {
    return word.slice(0, -3) + 'y'
  }
  if (/(sses|shes|ches|xes)$/i.test(word)) return word.slice(0, -2)
  if (/(races|houses|cases|bases|phases|verses|curses|horses|senses|rises)$/i.test(word)) return word.slice(0, -1)
  if (!/s$/i.test(word) || UNRELIABLE.test(word)) return null
  return word.slice(0, -1)
}

/**
 * The words on a "create one of these" control: "New character" for a type
 * labelled Characters, "New entry in Lore" when there's no singular to use.
 */
export function newEntryLabel(typeLabel: string): string {
  const words = typeLabel.trim().split(/\s+/)
  const singular = singularWord(words[words.length - 1] ?? '')
  if (!singular) return `New entry in ${typeLabel}`
  words[words.length - 1] = singular
  // Sentence case, keeping initialisms such as NPC.
  return `New ${words.map(w => (/[A-Z].*[A-Z]/.test(w) ? w : w.toLowerCase())).join(' ')}`
}
