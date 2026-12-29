import Anthropic from "@anthropic-ai/sdk"
import { selectContext } from "@lib/assistant/context"
import { buildKnowledge, cleanReply } from "@lib/assistant/knowledge"
import { ASSISTANT_INSTRUCTIONS, REFUSAL_REPLY } from "@lib/assistant/prompt"
import { getQuickReply } from "@lib/assistant/quick-reply"
import { createUsageLimiter } from "@lib/assistant/usage-limit"
import { accessibilityContact, contactDetails } from "@lib/contact-details"
import { listAllProducts } from "@lib/data/products"
import { listRegions } from "@lib/data/regions"
import { getActiveCatalog, listAllArticles, listContent, listFaq } from "@lib/data/site-content"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

export const maxDuration = 60

const MAX_BODY_BYTES = 80_000
// What the browser may send. Claude gets only what selectContext keeps.
const MAX_HISTORY = 12

const schema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(6_000),
      })
    )
    .min(1)
    .max(MAX_HISTORY),
})

const dailyLimit = Number(process.env.ASSISTANT_DAILY_LIMIT)
// Many visitors can share one address behind a filtered internet provider, so
// the per-address limit is generous and the daily limit bounds the cost.
const usage = createUsageLimiter({
  perMinute: 20,
  perDay: Number.isInteger(dailyLimit) && dailyLimit > 0 ? dailyLimit : 500,
})

const failure = (status: number, code: string, message: string) =>
  NextResponse.json({ code, message }, { status })

const visitorAddress = (request: NextRequest) =>
  request.headers.get("cf-connecting-ip") ||
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
  "unknown"

async function loadSource() {
  const [products, faq, pages, brands, articles, catalog, regions] = await Promise.all([
    listAllProducts({
      countryCode: process.env.NEXT_PUBLIC_DEFAULT_REGION || "il",
    }),
    listFaq(),
    listContent("pages"),
    listContent("brands"),
    listAllArticles(),
    getActiveCatalog(),
    listRegions().catch(() => []),
  ])
  const names = new Intl.DisplayNames(["he"], { type: "region" })
  const countries = regions.flatMap((region) => region.countries || [])
    .flatMap(({ iso_2 }) => (iso_2 ? [names.of(iso_2.toUpperCase()) || iso_2] : []))
  return { products, faq, pages, brands, articles, contact: contactDetails, accessibility: accessibilityContact, hasCatalog: Boolean(catalog), countries }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return failure(403, "forbidden", "הבקשה נדחתה")

  const rawBody = await request.text()
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES)
    return failure(413, "too_long", "השיחה ארוכה מדי. אפשר לרענן את הדף ולהתחיל שיחה חדשה.")
  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    body = null
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success || parsed.data.messages[0].role !== "user" || parsed.data.messages.at(-1)?.role !== "user")
    return failure(400, "invalid", "לא ניתן לקרוא את ההודעה")

  if (!usage.allowVisitor(visitorAddress(request)))
    return failure(429, "visitor_limit", "נשלחו הודעות רבות בזמן קצר. אפשר לנסות שוב בעוד דקה.")

  try {
    const source = await loadSource()
    // Simple questions are answered from the site's data; the rest go to Claude.
    const quickReply = getQuickReply(parsed.data.messages, source)
    if (quickReply) return NextResponse.json({ reply: quickReply })

    const apiKey = process.env.ANTHROPIC_API_KEY
    if (!apiKey) return failure(503, "not_configured", "השירות עדיין אינו פעיל")
    if (!usage.allowModel())
      return failure(429, "daily_limit", `אהרן ענה היום להרבה פניות ויחזור מחר. בינתיים אפשר להתקשר: ${contactDetails.phone}`)

    const messages = selectContext(parsed.data.messages)
    const knowledge = buildKnowledge(source, messages)
    const client = new Anthropic({ apiKey, timeout: 25_000, maxRetries: 1 })
    const response = await client.messages.create(
      {
        model: process.env.ASSISTANT_MODEL || "claude-haiku-5-5",
        // Includes the model's own thinking, not only the visible answer.
        max_tokens: 3_000,
        output_config: { effort: "low" },
        system: [
          { type: "text", text: ASSISTANT_INSTRUCTIONS },
          {
            type: "text",
            text: `<site_information>\n${knowledge.base}\n</site_information>`,
            cache_control: { type: "ephemeral" },
          },
          {
            type: "text",
            text: `<relevant_information>\n${knowledge.relevant || "לא נמצא פירוט נוסף."}\n</relevant_information>`,
          },
        ],
        messages,
      },
      { signal: request.signal }
    )

    if (response.stop_reason === "refusal")
      return NextResponse.json({ reply: REFUSAL_REPLY })
    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
    const reply = cleanReply(text, knowledge.paths, source)
    if (!reply) throw new Error(`Empty reply (${response.stop_reason})`)
    return NextResponse.json({
      reply: response.stop_reason === "max_tokens" ? `${reply}…` : reply,
    })
  } catch (error) {
    if (!request.signal.aborted) {
      // Never log the conversation itself: visitors may write personal details.
      console.error(
        "Assistant reply failed",
        error instanceof Anthropic.APIError
          ? { status: error.status, requestId: error.requestID, type: error.name }
          : error instanceof Error ? error.message : "unknown"
      )
    }
    return failure(502, "unavailable", `אהרן אינו זמין כרגע. אפשר לנסות שוב או להתקשר: ${contactDetails.phone}`)
  }
}
