import { timingSafeEqual } from "node:crypto"
import { revalidateTag } from "next/cache"

const allowed = new Set(["products", "categories", "site-content", "catalog", "collections", "locales", "regions"])

export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET
  if (!secret || secret.length < 32) return new Response(null, { status: 503 })
  const expected = new TextEncoder().encode("Bearer " + secret)
  const token = new TextEncoder().encode(request.headers.get("authorization") ?? "")
  if (token.length !== expected.length || !timingSafeEqual(token, expected)) {
    return new Response(null, { status: 401 })
  }

  const body = await request.json().catch(() => null)
  const tags: unknown = body?.tags
  if (!Array.isArray(tags) || !tags.length || tags.length > 20 ||
      !tags.every(tag => typeof tag === "string" &&
        (allowed.has(tag) || /^product-[^\s/]{1,240}$/u.test(tag)))) {
    return new Response(null, { status: 400 })
  }
  for (const tag of new Set(tags)) revalidateTag(tag)
  return Response.json({ refreshed: true })
}
