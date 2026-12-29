import type { HttpTypes } from "@medusajs/types"
import type { ContentItem, FaqItem } from "@lib/data/site-content"
import { getPricesForVariant } from "@lib/util/get-product-price"

export type KnowledgeSource = {
  products: HttpTypes.StoreProduct[]
  faq: FaqItem[]
  pages: ContentItem[]
  brands: ContentItem[]
  contact: { phone: string; email: string; fax: string }
}

export type Knowledge = { text: string; paths: Set<string> }

// Prompts above 100K tokens cost five times more, and Hebrew uses many tokens
// per character, so the whole text stays well below that.
const MAX_CHARACTERS = 90_000
const DESCRIPTION_LIMITS = [2_000, 600, 150, 0]
const PAGE_LIMIT = 8_000
const PAGE_SLUGS = ["shipping", "cancellations", "terms", "contact", "about"]
// Legacy page slugs are shown to visitors under these merged addresses.
const PAGE_PATHS: Record<string, string> = {
  shipping: "/pages/shipping-returns",
  cancellations: "/pages/shipping-returns",
  terms: "/pages/terms-of-purchase",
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

function describeProduct(product: HttpTypes.StoreProduct, limit: number): string {
  const description = limit ? toPlainText(product.description, limit) : ""
  return [
    `### ${product.title}`,
    `כתובת: /products/${product.handle}`,
    product.subtitle ? `כותרת משנה: ${product.subtitle}` : "",
    product.categories?.length
      ? `קטגוריות: ${product.categories.map(({ name }) => name).join(", ")}`
      : "",
    description ? `תיאור: ${description}` : "",
    ...(product.variants || []).map((variant) => `- ${describeVariant(variant)}`),
  ].filter(Boolean).join("\n")
}

export function buildKnowledge(source: KnowledgeSource): Knowledge {
  const paths = new Set(["/store", "/pages/contact"])
  const { contact } = source
  const sections = [
    `## יצירת קשר\nטלפון: ${contact.phone}\nדוא״ל: ${contact.email}\nפקס: ${contact.fax}\nטופס פנייה: /pages/contact`,
  ]

  const faq = source.faq
    .map((item) => `שאלה: ${toPlainText(item.question)}\nתשובה: ${toPlainText(item.answer, 2_000)}`)
  if (faq.length) sections.push(`## שאלות נפוצות\n${faq.join("\n\n")}`)

  for (const page of source.pages) {
    if (!page.slug || !PAGE_SLUGS.includes(page.slug)) continue
    const content = toPlainText(page.content, PAGE_LIMIT)
    if (!content) continue
    const path = PAGE_PATHS[page.slug] || `/pages/${page.slug}`
    paths.add(path)
    sections.push(`## עמוד: ${page.title}\nכתובת: ${path}\n${content}`)
  }

  const brands = source.brands
    .map((brand) => {
      const books = (brand.products || []).map(({ title }) => title).join(", ")
      const about = toPlainText(brand.short_description || brand.excerpt, 400)
      return `- ${brand.name || brand.title}${about ? `: ${about}` : ""}${books ? ` (ספרים: ${books})` : ""}`
    })
  if (brands.length) sections.push(`## סדרות ומדורים\n${brands.join("\n")}`)

  const intro = sections.join("\n\n").slice(0, MAX_CHARACTERS / 2)
  const room = MAX_CHARACTERS - intro.length
  let books: string[] = []
  // Shorten descriptions before leaving any book out.
  for (const limit of DESCRIPTION_LIMITS) {
    books = source.products.map((product) => describeProduct(product, limit))
    if (books.join("\n\n").length <= room) break
  }
  let used = 0
  const listed = books.filter((book) => (used += book.length + 2) <= room)
  source.products.slice(0, listed.length)
    .forEach(({ handle }) => paths.add(`/products/${handle}`))

  const missing = books.length - listed.length
  return {
    paths,
    text: [
      intro,
      `## ספרים ומוצרים בחנות\n${listed.join("\n\n") || "אין כרגע מוצרים זמינים."}`,
      missing ? `יש בחנות עוד ${missing} מוצרים שאינם מפורטים כאן. לרשימה המלאה: /store` : "",
    ].filter(Boolean).join("\n\n"),
  }
}

/** Keep links to pages that really exist; turn every other link into plain text. */
export function cleanReply(reply: string, paths: ReadonlySet<string>): string {
  return reply
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (link, label: string, path: string) =>
      paths.has(path) ? link : label
    )
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .trim()
}
