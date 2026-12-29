import "server-only"
import { measurePerformance } from "@lib/observability/performance"
import { getMedusaBackendUrl } from "@lib/util/medusa-backend-url"

const backendUrl = getMedusaBackendUrl()
const publishableKey = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY

async function getContent<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${backendUrl}/store/site-content${path}`, {
      headers: publishableKey ? { "x-publishable-api-key": publishableKey } : undefined,
      next: { revalidate: 3600, tags: ["site-content"] },
    })
    if (!response.ok) return null
    return response.json()
  } catch {
    return null
  }
}

export type SeoFields = { seo_title?: string; seo_description?: string; canonical_url?: string; og_title?: string; og_description?: string; og_image?: string }
export type ContentBanner = { id: string; title?: string; subtitle?: string; desktop_image?: string; mobile_image?: string; image_alt?: string; button_text?: string; button_url?: string; open_new_tab?: boolean; placement: "homepage_top" | "homepage_middle" | "products" | "articles" | "global"; sort_order?: number }
export type ContentAdvertisement = { id: string; title?: string; body?: string; desktop_image?: string; mobile_image?: string; image_alt?: string; button_text?: string; button_url?: string; open_new_tab?: boolean; show_delay_seconds: number; auto_close_seconds: number; show_timer: boolean; display_frequency: "always" | "once_session" | "once_ever"; sort_order?: number }
export type ContentItem = { id: string; title?: string; name?: string; slug?: string; excerpt?: string; short_description?: string; content?: string; status?: string; featured_image?: string; hero_image?: string; image_alt?: string; author?: string; published_at?: string; seo?: SeoFields; products?: Array<{ id: string; handle: string; title: string; thumbnail?: string }> }
export type HomeSection = { id: string; type: string; active: boolean; title?: string; subtitle?: string; content?: string; data?: { button_text?: string; button_url?: string; desktop_image?: string } }
export type HomeContent = { sections: HomeSection[]; articles: ContentItem[]; brands: ContentItem[]; banners: ContentBanner[] }
export type FaqItem = { id: string; question: string; answer: string; group?: string | null }
export type ActiveCatalog = { file_url: string; file_name: string; updated_at: string }

export const getHomeContent = () => getContent<HomeContent>("/home")
export const getBanners = async (placement: ContentBanner["placement"]) => (await getContent<{ items: ContentBanner[] }>(`/banners?placement=${placement}&limit=20`))?.items || []
export const getAdvertisements = async () => (await getContent<{ items: ContentAdvertisement[] }>("/advertisements?limit=20"))?.items || []
export const listContent = async (entity: "pages" | "brands" | "articles") => (await getContent<{ items: ContentItem[] }>(`/${entity}?limit=100`))?.items || []
// The backend returns at most 100 items at a time.
async function listEvery<T>(entity: string): Promise<T[]> {
  const items: T[] = []
  for (let offset = 0; offset < 2_000; offset += 100) {
    const page = (await getContent<{ items: T[] }>(`/${entity}?limit=100&offset=${offset}`))?.items || []
    items.push(...page)
    if (page.length < 100) break
  }
  return items
}
export const listFaq = () => listEvery<FaqItem>("faq")
export const listAllArticles = () => listEvery<ContentItem>("articles")
export const getContentItem = async (entity: "pages" | "brands" | "articles", slug: string) => (await getContent<{ item: ContentItem }>(`/${entity}/${encodeURIComponent(slug)}`))?.item || null
export async function getActiveCatalog(): Promise<ActiveCatalog | null> {
  return measurePerformance("catalog.total", async () => {
    try {
      const response = await measurePerformance(
        "catalog.fetch_to_headers",
        () =>
          fetch(`${backendUrl}/store/site-content/catalog`, {
            headers: publishableKey
              ? { "x-publishable-api-key": publishableKey }
              : undefined,
            cache: "force-cache",
            next: { revalidate: 3600, tags: ["catalog"] },
          })
      )
      if (!response.ok) return null
      return (
        (await measurePerformance("catalog.read_json", () =>
          response.json()
        )) as { catalog: ActiveCatalog | null }
      ).catalog
    } catch {
      return null
    }
  })
}
