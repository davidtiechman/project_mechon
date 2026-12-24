import { getBaseURL } from "@lib/util/env"
import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  const base = getBaseURL().replace(/\/$/, "")

  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: ["AhrefsBot", "MJ12bot", "SERankingBacklinksBot"], disallow: "/" },
    ],
    sitemap: `${base}/sitemap.xml`,
  }
}
