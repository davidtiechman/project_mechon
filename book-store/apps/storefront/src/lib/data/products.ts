"use server"

import { sdk } from "@lib/config"
import { OptionValueIds } from "@lib/util/product-option-filters"
import { sortProducts } from "@lib/util/sort-products"
import { HttpTypes } from "@medusajs/types"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import { getAuthHeaders } from "./cookies"
import { getRegion, retrieveRegion } from "./regions"
import {
  PRODUCTS_PER_PAGE,
  STORE_PRODUCT_FETCH_LIMIT,
} from "@lib/constants/store"

type ProductListQueryParams = (HttpTypes.FindParams &
  HttpTypes.StoreProductListParams) & {
  options?: string[]
  option_value_id?: string | string[]
}

export const listProducts = async ({
  pageParam = 1,
  queryParams,
  countryCode,
  regionId,
}: {
  pageParam?: number
  queryParams?: ProductListQueryParams
  countryCode?: string
  regionId?: string
}): Promise<{
  response: { products: HttpTypes.StoreProduct[]; count: number }
  nextPage: number | null
  queryParams?: ProductListQueryParams
}> => {
  if (!countryCode && !regionId) {
    throw new Error("Country code or region ID is required")
  }

  const limit = queryParams?.limit || PRODUCTS_PER_PAGE
  const _pageParam = Math.max(pageParam, 1)
  const offset = _pageParam === 1 ? 0 : (_pageParam - 1) * limit

  let region: HttpTypes.StoreRegion | undefined | null

  if (countryCode) {
    region = await getRegion(countryCode)
  } else {
    region = await retrieveRegion(regionId!)
  }

  if (!region) {
    return {
      response: { products: [], count: 0 },
      nextPage: null,
    }
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  // Product data changes frequently while content is managed in the local
  // Admin. Bypass Next's persistent data cache in development so deleted or
  // edited products are reflected immediately in the storefront.
  const isDevelopment = process.env.NODE_ENV === "development"
  const personal = "authorization" in headers || Boolean(queryParams && "cart_id" in queryParams)
  const cacheable = !isDevelopment && !personal
  const tags = ["products"]
  const handle = queryParams?.handle
  if (typeof handle === "string" && handle.length <= 240) tags.push("product-" + handle)
  const next = cacheable ? { tags, revalidate: 3600 } : undefined

  return sdk.client
    .fetch<{ products: HttpTypes.StoreProduct[]; count: number }>(
      `/store/products`,
      {
        method: "GET",
        query: {
          limit,
          offset,
          region_id: region?.id,
          fields:
            "*categories,*tags,*options,*options.values,*variants,*variants.calculated_price,*variants.prices,+variants.inventory_quantity,*variants.images,*variants.options,+metadata,",
          ...queryParams,
        },
        headers,
        next,
        cache: cacheable ? "force-cache" : "no-store",
      }
    )
    .then(({ products, count }) => {
      const nextPage = count > offset + limit ? pageParam + 1 : null

      return {
        response: {
          products,
          count,
        },
        nextPage: nextPage,
        queryParams,
      }
    })
}

export const listAllProducts = async ({
  countryCode,
  queryParams,
}: {
  countryCode: string
  queryParams?: ProductListQueryParams
}): Promise<HttpTypes.StoreProduct[]> => {
  const products: HttpTypes.StoreProduct[] = []
  let pageParam = 1

  do {
    const result = await listProducts({
      countryCode,
      pageParam,
      queryParams: { ...queryParams, limit: STORE_PRODUCT_FETCH_LIMIT },
    })

    products.push(...result.response.products)
    if (!result.nextPage) break
    pageParam = result.nextPage
  } while (true)

  return products
}

/**
 * This will fetch 100 products to the Next.js cache and sort them based on the sortBy parameter.
 * It will then return the paginated products based on the page and limit parameters.
 */
export const listProductsWithSort = async ({
  page = 0,
  queryParams,
  sortBy = "created_at",
  countryCode,
  optionValueIds,
}: {
  page?: number
  queryParams?: ProductListQueryParams
  sortBy?: SortOptions
  countryCode: string
  optionValueIds?: OptionValueIds
}): Promise<{
  response: { products: HttpTypes.StoreProduct[]; count: number }
  nextPage: number | null
  queryParams?: ProductListQueryParams
}> => {
  const limit = queryParams?.limit || PRODUCTS_PER_PAGE
  const optionFilters = Array.from(
    new Set((optionValueIds || []).filter(Boolean))
  )

  const {
    response: { products },
  } = await listProducts({
    pageParam: 0,
    queryParams: {
      ...queryParams,
      ...(optionFilters.length ? { option_value_id: optionFilters } : {}),
      limit: STORE_PRODUCT_FETCH_LIMIT,
    },
    countryCode,
  })

  const sortedProducts = sortProducts(products, sortBy)

  const pageParam = (page - 1) * limit

  const filteredCount = products.length

  const nextPage = filteredCount > pageParam + limit ? pageParam + limit : null

  const paginatedProducts = sortedProducts.slice(pageParam, pageParam + limit)

  return {
    response: {
      products: paginatedProducts,
      count: filteredCount,
    },
    nextPage,
    queryParams,
  }
}
