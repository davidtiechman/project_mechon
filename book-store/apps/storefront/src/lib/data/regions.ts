"use server"

import { sdk } from "@lib/config"
import { HttpTypes } from "@medusajs/types"

export const listRegions = async () => {
  const isDevelopment = process.env.NODE_ENV === "development"
  const next = isDevelopment
    ? undefined
    : {
        tags: ["regions"], revalidate: 3600,
      }

  return await sdk.client
    .fetch<{ regions: HttpTypes.StoreRegion[] }>(`/store/regions`, {
      method: "GET",
      next,
      cache: isDevelopment ? "no-store" : "force-cache",
    })
    .then(({ regions }) => regions)
}

export const retrieveRegion = async (id: string) => {
  const isDevelopment = process.env.NODE_ENV === "development"
  const next = isDevelopment
    ? undefined
    : {
        tags: ["regions"], revalidate: 3600,
      }

  return await sdk.client
    .fetch<{ region: HttpTypes.StoreRegion }>(`/store/regions/${id}`, {
      method: "GET",
      next,
      cache: isDevelopment ? "no-store" : "force-cache",
    })
    .then(({ region }) => region)
}

export const getRegion = async (countryCode: string) => {
  const regionMap = new Map<string, HttpTypes.StoreRegion>()
  const regions = await listRegions()

  if (!regions) {
    return null
  }

  regions.forEach((region) => {
    region.countries?.forEach((c) => {
      regionMap.set(c?.iso_2 ?? "", region)
    })
  })

  const region = countryCode
    ? regionMap.get(countryCode)
    : regionMap.get("us")

  return region
}
