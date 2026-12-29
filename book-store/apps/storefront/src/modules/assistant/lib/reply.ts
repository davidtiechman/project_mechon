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

// Shown until ANTHROPIC_API_KEY is set on the storefront server.
export const PLACEHOLDER_REPLY =
  "שלום! אני אהרן הידען. השירות עדיין בהקמה ובעז״ה אהיה זמין כאן בקרוב כדי לעזור לכם למצוא ספרים ולקבל מידע על החנות."

// These match the limits of /api/assistant/chat.
const MAX_HISTORY = 12
const MAX_MESSAGE_LENGTH = 6_000

function recentMessages(messages: readonly ChatMessage[]) {
  const recent = messages.slice(-MAX_HISTORY)
  // The API requires a conversation to start with the visitor.
  return recent
    .slice(Math.max(recent.findIndex(({ role }) => role === "user"), 0))
    .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE_LENGTH) }))
}

export const getAssistantReply: ReplyProvider = async (messages, { signal }) => {
  const response = await fetch("/api/assistant/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: recentMessages(messages) }),
    signal,
  })
  const result = await response.json().catch(() => null)
  if (response.ok && typeof result?.reply === "string") return result.reply
  if (result?.code === "not_configured") return PLACEHOLDER_REPLY
  const error: VisitorError = new Error("Assistant request failed")
  if (typeof result?.message === "string") error.visitorMessage = result.message
  throw error
}

export type ReplyPart = { text: string; href?: string }

/** Split a reply into text and links to pages of this site. */
export function splitReply(content: string): ReplyPart[] {
  const parts: ReplyPart[] = []
  let end = 0
  for (const match of content.matchAll(/\[([^\]\n]+)\]\((\/(?!\/)[^)\s]*)\)/g)) {
    if (match.index > end) parts.push({ text: content.slice(end, match.index) })
    parts.push({ text: match[1], href: match[2] })
    end = match.index + match[0].length
  }
  if (end < content.length) parts.push({ text: content.slice(end) })
  return parts
}
