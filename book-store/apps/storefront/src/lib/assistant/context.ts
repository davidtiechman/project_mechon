import { FILLER, QUESTION_WORDS, forms, tokenize, words } from "./words"

type Message = { role: "user" | "assistant"; content: string }

// Words that point back to something said before.
const REFERENCE = words(
  "זה זו זאת אלה אלו הזה הזו הזאת האלה האלו ההוא ההיא הוא היא הם הן אותו אותה אותם אותן שלו שלה שלהם שלהן עליו עליה עליהם בו בה בהם ממנו ממנה מהם לו להם ביניהם כזה כזאת כאלה השני השנייה השניה הראשון הראשונה האחרון האחרונה שניהם שתיהן יותר פחות עוד נוסף נוספים אחר אחרת אחרים אמרת כתבת הזכרת שאלתי אמרתי קודם קודמת קודמים לעיל הנל שוב שאלה שאלות תשובה תשובות הודעה ענית היית התכוונתי הכוונה ואם אז כן לא בסדר אוקיי"
)
// "מה זה קינות" names its own subject; the "זה" in it points nowhere.
const DEFINITION = /^\s*(?:מה|מי)\s+(?:זה|זו|זאת|הוא|היא)\s+(?=\S)/
// "Write it", "explain", "shorten": the request works on something said before.
const REQUEST = words("תכין תכיני הכן תכתוב תכתבי כתוב תנסח תנסחי נסח תסביר תסבירי הסבר תסכם תסכמי סכם תפרט תפרטי פרט תרחיב תרחיבי הרחב תקצר תקצרי קצר תתרגם תתרגמי תרגם תתקן תתקני תקן תמשיך המשך")
const TURNS = 2
const MAX_OLD_REPLY = 700

/** A question that names its subject can be answered without the chat before it. */
function standsAlone(question: string): boolean {
  const tokens = tokenize(question.replace(DEFINITION, ""))
  if (tokens.some((word) => forms(word).some((form) => REFERENCE.has(form)) || REQUEST.has(word))) return false
  // "ומה עם הגדול", "וכמה עולה": a continuation.
  const first = tokens[0] || ""
  if (first.startsWith("ו") && (QUESTION_WORDS.has(first.slice(1)) || ["מה", "האם", "יש"].includes(first.slice(1)))) return false
  const subject = tokens.filter((word) => !FILLER.has(word) && !QUESTION_WORDS.has(word))
  return subject.length >= (DEFINITION.test(question) ? 1 : 2)
}

/**
 * The part of the chat the model needs for the last question: nothing before a
 * question that stands alone, otherwise the last two exchanges. When unsure the
 * exchanges are sent, because a wrong answer costs more than a few tokens.
 */
export function selectContext(messages: readonly Message[]): Message[] {
  const last = messages[messages.length - 1]
  const earlier = messages.slice(0, -1)
  const previous = earlier[earlier.length - 1]
  // The visitor may be answering a question the assistant asked.
  const wasAsked = previous?.role === "assistant" && previous.content.includes("?")
  if (!earlier.length || (!wasAsked && standsAlone(last.content))) return [last]

  const asked = earlier.flatMap(({ role }, index) => (role === "user" ? [index] : []))
  return [
    ...earlier.slice(asked[Math.max(0, asked.length - TURNS)]).map((message) =>
      message.role === "assistant" && message.content.length > MAX_OLD_REPLY
        ? { ...message, content: `${message.content.slice(0, MAX_OLD_REPLY)}…` }
        : message
    ),
    last,
  ]
}
