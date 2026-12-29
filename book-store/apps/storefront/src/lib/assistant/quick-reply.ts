import type { HttpTypes } from "@medusajs/types"
import type { FaqItem } from "@lib/data/site-content"
import { toPlainText, variantFacts } from "./knowledge"

export type QuickReplySource = {
  products: HttpTypes.StoreProduct[]
  faq: FaqItem[]
  contact: { phone: string; email: string; fax: string }
}

type Message = { role: "user" | "assistant"; content: string }

/**
 * Answers simple, common questions from the site's own data without a model.
 *
 * The rule that keeps it safe: every word of the question must be understood.
 * One unknown word ("the phone number of the rabbi") returns null, and the
 * question goes to Claude. When in doubt, add nothing here and let Claude answer.
 */

const words = (text: string) => new Set(text.split(" "))

const GREETING = words("שלום היי הי הלו אהלן בוקר ערב צהריים טוב טובים שלומך נשמע")
const GREETING_KEYS = words("שלום היי הי הלו אהלן בוקר ערב צהריים שלומך נשמע")
const THANKS = words("תודה רבה המון מאוד תודות יישר כוח כח עזרת עזרה")
const THANKS_KEYS = words("תודה תודות יישר")
const FILLER = words(
  "אהרן הידען מה מהו מהי את אתה אתם שלכם שלך של לי אני אנחנו אפשר אשמח רוצה רציתי צריך לדעת לקבל לשאול תן תני בבקשה נא יש לכם האם זה הוא היא עם על גם ספר ספרים מכון חנות אתר"
)
const QUESTION_WORDS = words("כמה מתי איפה היכן איך כיצד למה מדוע מי איזה איזו")
const PRICE = words("עולה עולים מחיר מחירו עלות")
const STOCK = words("מלאי זמין זמינה קיים להשיג")

const PHONE = words("טלפון טלפוני טלפן להתקשר")
const EMAIL = words("מייל אימייל דואל")
const FAX = words("פקס")
const CONTACT = words("קשר ליצור יוצרים התקשרות פרטי נציג אנושי לדבר לפנות שירות לקוחות")
const CONTACT_KEYS = words("קשר התקשרות נציג לפנות")
const CONTACT_EXTRA = words("מספר כתובת")
const ORDER = words("הזמנה הזמנתי שלי מצב סטטוס לבדוק לעקוב מעקב")
const ORDER_KEYS = words("הזמנה הזמנתי")
const ORDER_STATUS = words("מצב סטטוס לעקוב מעקב איפה היכן")
const IDENTITY = words("בוט רובוט מחשב אדם אנושי אמיתי בינה מלאכותית")

function tokenize(text: string): string[] {
  return text
    .normalize("NFKC")
    .replace(/[\u0591-\u05c7]/g, "")
    .replace(/["'׳״`]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** The word itself, and without up to two attached letters such as ה, ב or של. */
function forms(word: string): string[] {
  const result = [word]
  for (let cut = 1; cut <= 2; cut++) {
    if (!/^[והבלמשכ]+$/.test(word.slice(0, cut)) || word.length - cut < 3) break
    result.push(word.slice(cut))
  }
  return result
}

/** One missing, extra, wrong or swapped letter. */
function isTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < Math.min(a.length, b.length) - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) end++
  const left = a.slice(start, a.length - end)
  const right = b.slice(start, b.length - end)
  return (
    (left.length <= 1 && right.length <= 1) ||
    (left.length === 2 && left[0] === right[1] && left[1] === right[0])
  )
}

function has(vocabulary: ReadonlySet<string>, word: string): boolean {
  const options = forms(word)
  if (options.some((form) => vocabulary.has(form))) return true
  // Short Hebrew words are too close to each other to guess.
  return options.some(
    (form) =>
      form.length >= 5 &&
      Array.from(vocabulary).some((known) => known.length >= 5 && isTypo(form, known))
  )
}

const sameWord = (a: string, b: string) =>
  forms(a).includes(b) || forms(b).includes(a)

function answerFromFaq(tokens: string[], faq: FaqItem[]): string | null {
  const isQuestionWord = (word: string) => QUESTION_WORDS.has(word)
  const content = tokens.filter((word) => !has(FILLER, word) && !isQuestionWord(word))
  if (!content.length) return null
  const asked = tokens.filter(isQuestionWord)
  const matches = faq.flatMap((item) => {
    const known = tokenize(toPlainText(item.question))
    const knownContent = known.filter((word) => !has(FILLER, word) && !isQuestionWord(word))
    if (!knownContent.length) return []
    if (!content.every((word) => knownContent.some((other) => sameWord(word, other)))) return []
    // "When" and "how much" about the same subject are different questions.
    if (!asked.every((word) => known.includes(word))) return []
    const covered = knownContent.filter((word) =>
      content.some((other) => sameWord(word, other))
    ).length / knownContent.length
    return covered === 1 || (covered >= 0.6 && content.length > 1) ? [{ item, covered }] : []
  }).sort((a, b) => b.covered - a.covered)
  if (!matches.length || matches[0].covered === matches[1]?.covered) return null
  const answer = toPlainText(matches[0].item.answer)
  return answer && !answer.includes("(לא צוין)") ? answer : null
}

function answerAboutBook(
  tokens: string[],
  products: HttpTypes.StoreProduct[],
  isFirstMessage: boolean
): string | null {
  const askedPrice = tokens.some((word) => has(PRICE, word))
  const askedStock = tokens.some((word) => has(STOCK, word))
  // Later in a chat a bare title may answer a question, so Claude reads it in context.
  if (!askedPrice && !askedStock && !isFirstMessage) return null
  const titles = products.map((product) => ({ product, title: tokenize(product.title) }))
  const rest = tokens.filter(
    (word) =>
      !has(PRICE, word) && !has(STOCK, word) && !(askedPrice && word === "כמה")
  )
  const matches = titles.filter(({ title }) => {
    const named = rest.filter((word) => title.some((other) => sameWord(word, other)))
    if (!rest.every((word) => named.includes(word) || has(FILLER, word))) return false
    const covered = title.filter((word) => rest.some((other) => sameWord(word, other))).length
    return covered === title.length || covered >= 2
  })
  if (matches.length !== 1) return null

  const { product } = matches[0]
  const variants = (product.variants || []).map(variantFacts)
  if (!variants.length || variants.length > 4 || variants.some(({ price }) => !price)) return null
  const link = `[${product.title}](/products/${product.handle})`
  const facts = ({ price, original, available }: (typeof variants)[number]) =>
    `${price}${original ? ` (במקום ${original})` : ""}, ${available ? "זמין להזמנה" : "אזל כרגע מהמלאי"}`
  if (variants.length === 1) return `המחיר של ${link}: ${facts(variants[0])}.`
  return `את ${link} אפשר למצוא בכמה מהדורות:\n${variants
    .map((variant) => `${variant.name || "מהדורה"}: ${facts(variant)}`)
    .join("\n")}`
}

function answerService(
  tokens: string[],
  contact: QuickReplySource["contact"]
): string | null {
  const only = (...sets: ReadonlySet<string>[]) =>
    tokens.every((word) => has(FILLER, word) || sets.some((set) => has(set, word)))
  const any = (set: ReadonlySet<string>) => tokens.some((word) => has(set, word))
  const how = words("איך כיצד")

  if (any(PHONE) || any(EMAIL) || any(FAX)) {
    if (!only(PHONE, EMAIL, FAX, CONTACT, CONTACT_EXTRA, how)) return null
    const details = [
      any(PHONE) ? `בטלפון ${contact.phone}` : "",
      any(EMAIL) ? `בדוא״ל ${contact.email}` : "",
      any(FAX) ? `בפקס ${contact.fax}` : "",
    ].filter(Boolean)
    return `אפשר לפנות אלינו ${details.join(", ")}.`
  }
  if (any(CONTACT_KEYS) && only(CONTACT, how))
    return `אפשר להתקשר אלינו לטלפון ${contact.phone}, לכתוב אל ${contact.email} או למלא את [טופס הפנייה](/pages/contact).`
  if (any(ORDER_KEYS) && any(ORDER_STATUS) && only(ORDER, ORDER_STATUS, how))
    return `אין לי גישה להזמנות, אבל בשירות הלקוחות ישמחו לבדוק: ${contact.phone}, או דרך [טופס הפנייה](/pages/contact).`
  if (any(IDENTITY) && only(IDENTITY))
    return "אני עוזר אוטומטי של המכון, לא אדם. אשמח לעזור בכל שאלה על הספרים ועל החנות."
  return null
}

const GREETINGS = [
  "שלום וברכה! במה אפשר לעזור?",
  "שלום! אשמח לעזור למצוא ספר או לענות על שאלה על החנות.",
]
const WELCOMES = [
  "בשמחה! אם תהיה עוד שאלה, אני כאן.",
  "בבקשה, שמחתי לעזור.",
]

export function getQuickReply(
  messages: readonly Message[],
  { products, faq, contact }: QuickReplySource
): string | null {
  const text = messages.at(-1)?.content || ""
  const all = tokenize(text)
  if (!all.length || all.length > 14) return null

  const earlier = messages.slice(0, -1)
  // Do not repeat the same sentence when a visitor greets or thanks twice.
  const vary = (options: string[]) =>
    options.find((option) => !earlier.some(({ content }) => content === option)) || options[0]
  const small = (vocabulary: ReadonlySet<string>, keys: ReadonlySet<string>) =>
    all.some((word) => keys.has(word)) &&
    all.every((word) => vocabulary.has(word) || FILLER.has(word))
  if (small(THANKS, THANKS_KEYS)) return vary(WELCOMES)
  if (small(GREETING, GREETING_KEYS)) return vary(GREETINGS)

  // "Hello, what is your phone number?": answer the question, and greet back once.
  const lead = all.findIndex((word) => !GREETING.has(word) && !THANKS.has(word))
  const tokens = all.slice(Math.max(lead, 0))
  const greeted = all.slice(0, lead).some((word) => GREETING_KEYS.has(word))
  const answer =
    answerFromFaq(tokens, faq) ||
    answerService(tokens, contact) ||
    answerAboutBook(tokens, products, !earlier.length)
  if (!answer) return null
  return greeted && !earlier.length ? `שלום וברכה! ${answer}` : answer
}
