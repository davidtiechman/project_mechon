import type { HttpTypes } from "@medusajs/types"
import type { ContentItem, FaqItem } from "@lib/data/site-content"
import { getPricesForVariant } from "@lib/util/get-product-price"
import { getInstituteProject } from "@lib/data/institute-projects"
import { updatePublicContactRows } from "@lib/contact-details"
import { brandProductTags } from "@lib/util/brand-tags"
import { siteGuide, SITE_GUIDE_PATHS } from "./site-guide"
import { createSearch, type Searchable } from "./search"

export type KnowledgeSource = {
  products: HttpTypes.StoreProduct[]
  faq: FaqItem[]
  pages: ContentItem[]
  brands: ContentItem[]
  articles: ContentItem[]
  contact: { phone: string; email: string; fax: string }
  accessibility: { name: string; phone: string; email: string }
  hasCatalog: boolean
  countries: string[]
}

type PhoneSource = Pick<KnowledgeSource, "contact" | "accessibility" | "faq">

export type Knowledge = {
  /** The same for every question, so the provider can cache it. */
  base: string
  /** Full details of what this conversation is about. */
  relevant: string
  paths: Set<string>
}

type Message = { role: "user" | "assistant"; content: string }

// Prompts above 100K tokens cost five times more, and Hebrew uses many tokens
// per character, so both parts together stay well below that.
const MAX_BASE = 60_000
const MAX_RELEVANT = 18_000
const MAX_INTRO = 38_000
const SNIPPET_LIMITS = [220, 100, 0]
const PAGE_LIMIT = 10_000
const PASSAGE_LENGTH = 1_200
const POLICY_SLUGS = ["shipping", "cancellations", "terms", "privacy", "accessibility", "contact", "about"]
// Legacy page slugs are shown to visitors under these merged addresses.
const PAGE_PATHS: Record<string, string> = {
  shipping: "/pages/shipping-returns",
  cancellations: "/pages/shipping-returns",
  terms: "/pages/terms-of-purchase",
  privacy: "/pages/privacy-accessibility",
  accessibility: "/pages/privacy-accessibility",
}

const ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", quot: '"', "#39": "'", lt: "<", gt: ">",
}

export function toPlainText(html?: string | null, limit = Infinity): string {
  const text = (html || "")
    .replace(/<br\s*\/?>|<\/(?:p|h\d|li|ul|ol|blockquote)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(nbsp|amp|quot|#39|lt|gt);/g, (_, name: string) => ENTITIES[name])
    // Unfinished CMS text is written as [יש להשלים ...]; it is not information.
    .replace(/\[[^\]]*(?:יש ל|להשלים|לעדכן)[^\]]*\]/g, "(לא צוין)")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text
}

export function variantFacts(variant: HttpTypes.StoreProductVariant) {
  const price = getPricesForVariant(
    variant as Parameters<typeof getPricesForVariant>[0]
  )
  const options = (variant.options || []).map((option) => option.value)
  return {
    name: Array.from(new Set(options.length ? options : [variant.title]))
      .filter((value) => value && !/^default/i.test(value))
      .join(", "),
    price: price?.calculated_price,
    original:
      price && price.original_price_number > price.calculated_price_number
        ? price.original_price
        : undefined,
    available:
      !variant.manage_inventory ||
      !!variant.allow_backorder ||
      (variant.inventory_quantity ?? 0) > 0,
  }
}

function describeVariant(variant: HttpTypes.StoreProductVariant): string {
  const { name, price, original, available } = variantFacts(variant)
  return [
    name || "מהדורה יחידה",
    `מחיר: ${price || "לא צוין"}`,
    original ? `לפני הנחה: ${original}` : "",
    available ? "זמין להזמנה" : "אזל מהמלאי",
  ].filter(Boolean).join(" | ")
}

const categoryNames = (product: HttpTypes.StoreProduct) =>
  (product.categories || []).map(({ name }) => name).join(", ")

function describeProduct(product: HttpTypes.StoreProduct): string {
  const description = toPlainText(product.description, 2_500)
  const categories = categoryNames(product)
  return [
    `### ספר: ${product.title}`,
    `כתובת: /products/${product.handle}`,
    product.subtitle ? `כותרת משנה: ${product.subtitle}` : "",
    categories ? `קטגוריות: ${categories}` : "",
    description ? `תיאור: ${description}` : "",
    ...(product.variants || []).map((variant) => `- ${describeVariant(variant)}`),
  ].filter(Boolean).join("\n")
}

function listProduct(product: HttpTypes.StoreProduct, snippet: number): string {
  const variants = (product.variants || []).map(variantFacts)
  const prices = Array.from(new Set(variants.flatMap(({ name, price }) =>
    price ? [variants.length > 1 && name ? `${name} ${price}` : price] : []
  )))
  return [
    `- ${product.title}`,
    `/products/${product.handle}`,
    categoryNames(product),
    prices.slice(0, 4).join(" / ") || "מחיר לא צוין",
    variants.some(({ available }) => available) ? "" : "אזל מהמלאי",
    snippet ? toPlainText(product.description, snippet).replace(/\n/g, " ") : "",
  ].filter(Boolean).join(" | ")
}

const pagePath = (slug: string) => PAGE_PATHS[slug] || `/pages/${slug}`

/** Split long text into passages, so one relevant paragraph is enough. */
function passages(text: string): string[] {
  const result: string[] = []
  let current = ""
  for (const line of text.split("\n")) {
    for (let start = 0; start < line.length; start += PASSAGE_LENGTH) {
      const piece = line.slice(start, start + PASSAGE_LENGTH)
      if (current && current.length + piece.length > PASSAGE_LENGTH) {
        result.push(current)
        current = ""
      }
      current += `${current ? "\n" : ""}${piece}`
    }
  }
  if (current) result.push(current)
  return result
}

/** The same membership rule as the series pages (lib/data/brand-products.ts). */
function brandBooks(brand: ContentItem, products: HttpTypes.StoreProduct[]) {
  const tags = brandProductTags[(brand.title || brand.name || "").trim()]
  if (tags) return products.filter((product) => product.tags?.some(({ value }) => tags.includes(value)))
  if (brand.products?.length) {
    const linked = new Set(brand.products.map(({ id }) => id))
    return products.filter(({ id }) => linked.has(id))
  }
  const category = getInstituteProject(brand.slug || "")?.categoryHandle
  return category
    ? products.filter((product) => product.categories?.some(({ handle }) => handle === category))
    : []
}

function buildBase(source: KnowledgeSource, paths: Set<string>): string {
  const { contact, accessibility } = source
  const sections = [
    `## יצירת קשר\nטלפון: ${contact.phone}\nדוא״ל: ${contact.email}\nפקס: ${contact.fax}\nטופס פנייה: /pages/contact\nרכז הנגישות: ${accessibility.name}, טלפון ${accessibility.phone}, דוא״ל ${accessibility.email}`,
    siteGuide(source.hasCatalog, source.countries),
  ]
  for (const page of source.pages) {
    if (!page.slug || !POLICY_SLUGS.includes(page.slug)) continue
    const content = fixPhones(
      // The site shows these pages with the current contact details filled in.
      toPlainText(updatePublicContactRows(page.content || "", page.slug === "accessibility"), PAGE_LIMIT),
      source
    )
    if (!content) continue
    paths.add(pagePath(page.slug))
    sections.push(`## עמוד: ${page.title}\nכתובת: ${pagePath(page.slug)}\n${content}`)
  }
  const brands = source.brands.map((brand) => {
    if (brand.slug) paths.add(`/brands/${brand.slug}`)
    const about = toPlainText(brand.short_description || brand.excerpt || brand.content, 400)
    const books = brandBooks(brand, source.products)
    return [
      `- ${brand.title || brand.name}`,
      brand.slug ? `/brands/${brand.slug}` : "",
      about,
      books.length
        ? `ספרים: ${books.slice(0, 12).map(({ title }) => title).join(", ")}${books.length > 12 ? ` ועוד ${books.length - 12}` : ""}`
        : "עדיין אין בסדרה ספרים באתר",
    ].filter(Boolean).join(" | ")
  })
  if (brands.length) sections.push(`## סדרות ומדורים\n${brands.join("\n")}`)

  const intro = sections.join("\n\n").slice(0, MAX_INTRO)
  const room = MAX_BASE - intro.length
  let lines: string[] = []
  // Shorten descriptions before leaving any book out.
  for (const limit of SNIPPET_LIMITS) {
    lines = source.products.map((product) => listProduct(product, limit))
    if (lines.join("\n").length <= room) break
  }
  let used = 0
  const listed = lines.filter((line) => (used += line.length + 1) <= room)
  source.products.slice(0, listed.length)
    .forEach(({ handle }) => paths.add(`/products/${handle}`))
  const missing = lines.length - listed.length
  return [
    intro,
    `## רשימת כל הספרים והמוצרים בחנות\n${listed.join("\n") || "אין כרגע מוצרים זמינים."}`,
    missing ? `יש בחנות עוד ${missing} מוצרים שאינם ברשימה. לרשימה המלאה: /store` : "",
  ].filter(Boolean).join("\n\n")
}

type Entry = Searchable & { text: string; path?: string }

function buildRelevant(
  source: KnowledgeSource,
  messages: readonly Message[],
  paths: Set<string>
): string {
  const products: Entry[] = source.products.map((product) => ({
    title: product.title,
    topics: `${categoryNames(product)} ${product.subtitle || ""} ${(product.tags || []).map(({ value }) => value).join(" ")}`,
    body: toPlainText(product.description),
    text: describeProduct(product),
    path: `/products/${product.handle}`,
  }))
  const faq: Entry[] = source.faq.map((item) => {
    const question = toPlainText(item.question)
    const answer = toPlainText(item.answer, 2_000)
    return { title: question, body: answer, text: `### שאלה נפוצה: ${question}\nתשובה: ${answer}` }
  })
  const reading: Entry[] = [
    ...source.articles.map((item) => ({ item, kind: "מאמר", path: `/articles/${item.slug}` })),
    ...source.pages
      .filter(({ slug }) => slug && !POLICY_SLUGS.includes(slug))
      .map((item) => ({ item, kind: "עמוד", path: pagePath(item.slug!) })),
  ].flatMap(({ item, kind, path }) =>
    item.slug
      ? passages(toPlainText(item.content) || toPlainText(item.excerpt)).map((body) => ({
          title: item.title || "",
          topics: toPlainText(item.excerpt),
          body,
          path,
          text: `### קטע מתוך ${kind}: ${item.title}\nכתובת: ${path}\n${body}`,
        }))
      : []
  )

  const search = createSearch([products, faq, reading], messages)
  const found = [
    ...search(faq, 6),
    ...search(products, 6),
    ...search(reading, 5),
  ]
  let used = 0
  const kept = found.filter(({ text }) => {
    if (used + text.length > MAX_RELEVANT) return false
    used += text.length + 2
    return true
  })
  kept.forEach(({ path }) => path && paths.add(path))
  return kept.map(({ text }) => text).join("\n\n")
}

export function buildKnowledge(
  source: KnowledgeSource,
  messages: readonly Message[]
): Knowledge {
  const paths = new Set(SITE_GUIDE_PATHS)
  return {
    paths,
    base: buildBase(source, paths),
    relevant: buildRelevant(source, messages, paths),
  }
}

const PHONE_NUMBER = /(?<![\d-])(?:0\d{1,2}|1-?[78]00)[-\s]?\d{3}[-\s]?\d{3,4}(?![\d-])/g
const digits = (text: string) => text.replace(/\D/g, "")

/**
 * Replace every phone number except the institute's own. Old CMS text can hold
 * an outdated number, and a model can invent one; neither may reach a visitor.
 */
function fixPhones(text: string, source: PhoneSource): string {
  const { phone, fax } = source.contact
  const known = new Set([phone, fax, source.accessibility.phone].map(digits))
  // Numbers the shop wrote in its own FAQ are intended for visitors.
  for (const { answer } of source.faq)
    for (const number of toPlainText(answer).match(PHONE_NUMBER) || []) known.add(digits(number))
  return text.replace(PHONE_NUMBER, (number) => (known.has(digits(number)) ? number : phone))
}

const decoded = (path: string) => {
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

/**
 * Prepare a model reply for the chat, which shows text and [label](path) links.
 * Links to pages that do not exist become plain text.
 */
// A model sometimes writes a note to itself about "the user" before its answer.
const INNER_NOTE = /^(?:המשתמש(?:ת)?|המבקר(?:ת)?|הלקוח(?:ה)?|הפונה|the user|the visitor)\s+(?:מבקש|שואל|רוצה|כתב|כותב|שאל|ביקש|מתייחס|מנסה|אומר|is |asks|wants|asked)/i

function dropInnerNotes(text: string): string {
  const paragraphs = text.split(/\n\s*\n/)
  const answer = paragraphs.findIndex((paragraph) => !INNER_NOTE.test(paragraph.trim()))
  // A note without an answer must not be shown either.
  return answer < 0
    ? "לא הבנתי בדיוק את הבקשה. אפשר לכתוב אותה שוב במילים אחרות?"
    : paragraphs.slice(answer).join("\n\n")
}

export function cleanReply(
  reply: string,
  paths: ReadonlySet<string>,
  source: PhoneSource
): string {
  const text = reply
    .replace(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_link, label: string, path: string) =>
      paths.has(decoded(path)) ? `[${label}](${decoded(path)})` : label
    )
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .trim()
  return fixPhones(text && dropInnerNotes(text), source)
}
