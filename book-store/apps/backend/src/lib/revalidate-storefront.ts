export const allStoreTags = ["products", "categories", "collections", "site-content", "catalog", "locales", "regions"]

// The content is already committed. A failed refresh must not cause a duplicate save.
export async function refreshStorefront(tags: string[] = ["site-content"]): Promise<boolean> {
  const secret = process.env.REVALIDATE_SECRET
  const origin = process.env.REVALIDATE_STOREFRONT_URL
  if (!secret || secret.length < 32 || !origin) {
    console.warn("[storefront] Cache refresh is not configured")
    return false
  }
  try {
    const url = new URL("/api/revalidate", origin)
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      console.warn("[storefront] HTTPS required for cache refresh")
      return false
    }
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization: "Bearer " + secret, "content-type": "application/json" },
      body: JSON.stringify({ tags }),
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    })
    if (response.ok && (await response.json() as { refreshed?: boolean }).refreshed === true) return true
  } catch {
    // Do not log headers, URLs or upstream bodies.
  }
  console.warn("[storefront] Cache refresh failed; retry from the content dashboard")
  return false
}
