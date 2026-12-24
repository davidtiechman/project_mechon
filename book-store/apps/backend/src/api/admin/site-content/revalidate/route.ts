import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { allStoreTags, refreshStorefront } from "../../../../lib/revalidate-storefront"

export async function POST(_req: MedusaRequest, res: MedusaResponse) {
  if (!await refreshStorefront(allStoreTags)) {
    return res.status(503).json({ message: "הרענון נכשל. בדקו את הגדרות החיבור לאתר ונסו שוב." })
  }
  return res.json({ refreshed: true })
}
