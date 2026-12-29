export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
}

export type ReplyProvider = (
  messages: readonly ChatMessage[],
  options: { signal: AbortSignal }
) => Promise<string>

/** An error whose text is written for the visitor. */
export type VisitorError = Error & { visitorMessage?: string }

// Shown until ANTHROPIC_API_KEY is set, for questions that need the model.
export const PLACEHOLDER_REPLY =
  "על השאלה הזאת עדיין אין לי תשובה. אפשר לכתוב לי שם של ספר ולשאול על המחיר, או לפנות אלינו דרך [טופס הפנייה](/pages/contact)."

// These match the limits of /api/assistant/chat.
const MAX_HISTORY = 12
const MAX_MESSAGE_LENGTH = 6_000
// Some answers need no model and return at once. A short pause keeps one steady
// rhythm in the chat and leaves time to see that the message was sent.
const MIN_REPLY_MS = 900

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted || ms <= 0) return resolve()
    const timer = setTimeout(resolve, ms)
    signal.addEventListener("abort", () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })

function recentMessages(messages: readonly ChatMessage[]) {
  const recent = messages.slice(-MAX_HISTORY)
  // The API requires a conversation to start with the visitor.
  return recent
    .slice(Math.max(recent.findIndex(({ role }) => role === "user"), 0))
    .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE_LENGTH) }))
}

export const getAssistantReply: ReplyProvider = async (messages, { signal }) => {
  const startedAt = Date.now()
  const response = await fetch("/api/assistant/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: recentMessages(messages) }),
    signal,
  })
  const result = await response.json().catch(() => null)
  await pause(MIN_REPLY_MS - (Date.now() - startedAt), signal)
  if (response.ok && typeof result?.reply === "string") return result.reply
  if (result?.code === "not_configured") return PLACEHOLDER_REPLY
  const error: VisitorError = new Error("Assistant request failed")
  if (typeof result?.message === "string") error.visitorMessage = result.message
  throw error
}

export type ReplyPart = { text: string; href?: string; email?: true }

const SITE_LINK_OR_EMAIL =
  /\[([^\]\n]+)\]\((\/(?!\/)[^)\s]*)\)|[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g

/** Split a reply into text, links to pages of this site, and email addresses. */
export function splitReply(content: string): ReplyPart[] {
  const parts: ReplyPart[] = []
  let end = 0
  for (const match of content.matchAll(SITE_LINK_OR_EMAIL)) {
    if (match.index > end) parts.push({ text: content.slice(end, match.index) })
    parts.push(match[2] ? { text: match[1], href: match[2] } : { text: match[0], email: true })
    end = match.index + match[0].length
  }
  if (end < content.length) parts.push({ text: content.slice(end) })
  return parts
}
