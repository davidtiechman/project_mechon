export const words = (text: string) => new Set(text.split(" "))

// Words that carry no subject of their own.
export const FILLER = words(
  "אהרן הידען מה מהו מהי את אתה אתם שלכם שלך של לי אני אנחנו אפשר אשמח רוצה רציתי צריך לדעת לקבל לשאול תן תני בבקשה נא יש לכם האם זה הוא היא עם על גם ספר ספרים מכון מעשה רוקח חנות אתר"
)
export const QUESTION_WORDS = words("כמה מתי איפה היכן איך כיצד למה מדוע מי איזה איזו אילו")

export function tokenize(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/[\u0591-\u05c7]/g, "")
    .replace(/["'׳״`]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** The word itself, and without up to two attached letters such as ה, ב or של. */
export function forms(word: string): string[] {
  const result = [word]
  for (let cut = 1; cut <= 2; cut++) {
    if (!/^[והבלמשכ]+$/.test(word.slice(0, cut)) || word.length - cut < 3) break
    result.push(word.slice(cut))
  }
  return result
}

/** Also matches a plural with its singular: סידורים and סידור. */
export function sameSubject(a: string, b: string): boolean {
  const singular = (word: string) =>
    word.length >= 5 ? word.replace(/(?:ים|ות)$/, "") : word
  return sameWord(a, b) ||
    forms(a).some((x) => forms(b).some((y) => x.length > 2 && singular(x) === singular(y)))
}

export const sameWord = (a: string, b: string) =>
  forms(a).includes(b) || forms(b).includes(a)
