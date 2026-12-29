import type { HttpTypes } from "@medusajs/types"
import type { FaqItem } from "@lib/data/site-content"
import { toPlainText, variantFacts } from "./knowledge"
import { FILLER, QUESTION_WORDS, forms, sameSubject, sameWord, tokenize, words } from "./words"

export type QuickReplySource = {
  products: HttpTypes.StoreProduct[]
  faq: FaqItem[]
  contact: { phone: string; email: string; fax: string }
  accessibility: { name: string; phone: string; email: string }
}

type Message = { role: "user" | "assistant"; content: string }

/**
 * Answers simple, common questions from the site's own data without a model.
 *
 * The rule that keeps it safe: every word of the question must be understood.
 * One unknown word ("the phone number of the rabbi") returns null, and the
 * question goes to Claude. When in doubt, add nothing here and let Claude answer.
 */

const GREETING = words("קורה שלום היי הי הלו אהלן בוקר ערב צהריים טוב טובים שלומך נשמע")
const GREETING_KEYS = words("קורה שלום היי הי הלו אהלן בוקר ערב צהריים שלומך נשמע")
const THANKS = words("תודה רבה המון מאוד תודות יישר כוח כח עזרת עזרה")
const THANKS_KEYS = words("תודה תודות יישר")
const PRICE = words("עולה עולים מחיר מחירו עלות")
const STOCK = words("מלאי זמין זמינה קיים להשיג")

const PHONE = words("טלפון טלפוני טלפן להתקשר")
const NUMBER = words("מספר")
const EMAIL = words("מייל אימייל דואל")
const FAX = words("פקס")
const CONTACT = words("קשר ליצור יוצרים התקשרות פרטי נציג אנושי לדבר לפנות שירות לקוחות")
const CONTACT_KEYS = words("קשר התקשרות נציג לפנות")
const CONTACT_EXTRA = words("מספר כתובת")
const BOOKS = words("ספר ספרים")
const ORDER = words("הזמנה הזמנתי שלי מצב סטטוס לבדוק לעקוב מעקב")
const ORDER_KEYS = words("הזמנה הזמנתי")
const ORDER_STATUS = words("מצב סטטוס לעקוב מעקב איפה היכן")
const HOW = words("איך כיצד")
const BUYING = words("מזמינים להזמין קונים לקנות לרכוש רוכשים")
const ACCESSIBILITY = words("נגישות רכז רכזת אחראי אחראית מי שם")
const ACCESSIBILITY_KEYS = words("רכז רכזת אחראי אחראית")
const ACCOUNT = words("חשבון אזור אישי להירשם הרשמה להתחבר התחברות")
const MUST = words("חייב חייבים חייבת חובה צריך צריכים")
const PURPOSE = words("כדי לבצע הזמנה בשביל לפתוח ללא בלי")
const IDENTITY = words("בוט רובוט מחשב אדם אנושי אמיתי בינה מלאכותית")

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

const MAX_LISTED = 5

function answerAboutBook(
  tokens: string[],
  products: HttpTypes.StoreProduct[],
  isFirstMessage: boolean
): string | null {
  const askedPrice = tokens.some((word) => has(PRICE, word))
  const asked = askedPrice || tokens.some((word) => has(STOCK, word) || word === "יש")
  // Later in a chat a bare title may answer a question, so Claude reads it in context.
  if (!asked && !isFirstMessage) return null
  const rest = tokens.filter(
    (word) =>
      !has(PRICE, word) && !has(STOCK, word) && !(askedPrice && word === "כמה")
  )
  const matches = products.flatMap((product) => {
    const title = tokenize(product.title)
    const named = rest.filter((word) => title.some((other) => sameSubject(word, other)))
    // Words such as "ספר" can be in a title, but alone they do not name a book.
    if (!named.some((word) => !has(FILLER, word))) return []
    if (!rest.every((word) => named.includes(word) || has(FILLER, word))) return []
    const covered = title.filter((word) => rest.some((other) => sameSubject(word, other))).length
    return [{ product, full: covered === title.length }]
  })
  // A complete title wins over longer titles that contain it.
  const full = matches.filter((match) => match.full)
  const chosen = (full.length ? full : matches).map(({ product }) => product)
  if (!chosen.length || chosen.length > MAX_LISTED) return null

  const books = chosen.map((product) => ({
    link: `[${product.title}](/products/${product.handle})`,
    variants: (product.variants || []).map(variantFacts),
  }))
  if (books.some(({ variants }) =>
    !variants.length || variants.length > 4 || variants.some(({ price }) => !price)
  )) return null
  const facts = ({ price, original, available }: ReturnType<typeof variantFacts>) =>
    `${price}${original ? ` (במקום ${original})` : ""}, ${available ? "זמין להזמנה" : "אזל כרגע מהמלאי"}`

  if (books.length > 1)
    return `יש לנו כמה אפשרויות:\n${books
      .map(({ link, variants }) =>
        `${link}: ${variants
          .map((variant) => `${variants.length > 1 && variant.name ? `${variant.name} ` : ""}${facts(variant)}`)
          .join("; ")}`
      )
      .join("\n")}`
  const [{ link, variants }] = books
  if (variants.length === 1) return `המחיר של ${link}: ${facts(variants[0])}.`
  return `את ${link} אפשר למצוא בכמה מהדורות:\n${variants
    .map((variant) => `${variant.name || "מהדורה"}: ${facts(variant)}`)
    .join("\n")}`
}

function answerService(
  tokens: string[],
  contact: QuickReplySource["contact"],
  accessibility: QuickReplySource["accessibility"]
): string | null {
  const only = (...sets: ReadonlySet<string>[]) =>
    tokens.every((word) => has(FILLER, word) || sets.some((set) => has(set, word)))
  const any = (set: ReadonlySet<string>) => tokens.some((word) => has(set, word))

  if (any(words("נגישות")) && any(ACCESSIBILITY_KEYS) && only(ACCESSIBILITY, PHONE, EMAIL, NUMBER))
    return `רכז הנגישות הוא ${accessibility.name}. אפשר לפנות בטלפון ${accessibility.phone} או בדוא״ל ${accessibility.email}.`
  if (any(ACCOUNT) && (any(MUST) || any(words("ללא בלי"))) && (any(BUYING) || any(words("הזמנה"))) &&
    only(ACCOUNT, MUST, BUYING, PURPOSE))
    return "אין צורך בחשבון כדי להזמין. אפשר להזמין כאורח, ובסיום ההזמנה אפשר לשמור את הפרטים לפעם הבאה. מי שרוצה יכול לפתוח חשבון ב[אזור האישי](/account)."
  if (any(PHONE) || any(EMAIL) || any(FAX)) {
    if (!only(PHONE, EMAIL, FAX, CONTACT, CONTACT_EXTRA, HOW)) return null
    const details = [
      any(PHONE) ? `בטלפון ${contact.phone}` : "",
      any(EMAIL) ? `בדוא״ל ${contact.email}` : "",
      any(FAX) ? `בפקס ${contact.fax}` : "",
    ].filter(Boolean)
    return `אפשר לפנות אלינו ${details.join(" או ")}.`
  }
  // "What is your number?" without another subject means the phone.
  if (any(NUMBER) && only(NUMBER))
    return `אפשר לפנות אלינו בטלפון ${contact.phone}.`
  if (any(CONTACT_KEYS) && only(CONTACT, HOW))
    return `אפשר להתקשר אלינו לטלפון ${contact.phone}, לכתוב אל ${contact.email} או למלא את [טופס הפנייה](/pages/contact).`
  if (any(ORDER_KEYS) && any(ORDER_STATUS) && only(ORDER, ORDER_STATUS, HOW))
    return `אין לי גישה להזמנות, אבל בשירות הלקוחות ישמחו לבדוק: ${contact.phone}, או דרך [טופס הפנייה](/pages/contact).`
  if (any(HOW) && any(BUYING) && only(HOW, BUYING))
    return `בוחרים ספר ב[חנות](/store), מוסיפים אותו לסל וממשיכים לקופה. אם משהו לא ברור, אפשר להתקשר: ${contact.phone}.`
  if (tokens.some((word) => ["איזה", "אילו"].includes(word)) && tokens.some((word) => has(BOOKS, word)) && only(words("איזה אילו")))
    return "את כל הספרים והמחירים אפשר לראות ב[חנות](/store). אפשר גם לכתוב לי שם של ספר, ואומר מה המחיר ואם הוא במלאי."
  if (tokens.includes("מי") && tokens.some((word) => word === "אתה" || word === "אהרן") && only(words("מי")))
    return "אני אהרן הידען, העוזר האוטומטי של מכון מעשה רוקח. אפשר לשאול אותי על הספרים ועל החנות."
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
  { products, faq, contact, accessibility }: QuickReplySource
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
    answerService(tokens, contact, accessibility) ||
    answerAboutBook(tokens, products, !earlier.length)
  if (!answer) return null
  return greeted && !earlier.length ? `שלום וברכה! ${answer}` : answer
}
