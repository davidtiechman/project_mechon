import type { SubscriberConfig } from "@medusajs/framework"
import { refreshStorefront } from "../lib/revalidate-storefront"

export default async function refreshCatalog() {
  // Deletions and handle changes can affect menus, related books and embedded cards.
  await refreshStorefront(["products", "categories", "collections", "site-content"])
}

export const config: SubscriberConfig = {
  event: [
    "product.created", "product.updated", "product.deleted",
    "product-category.created", "product-category.updated", "product-category.deleted",
    "product-variant.created", "product-variant.updated", "product-variant.deleted",
    "product-collection.created", "product-collection.updated", "product-collection.deleted",
    "product-tag.created", "product-tag.updated", "product-tag.deleted",
  ],
}
