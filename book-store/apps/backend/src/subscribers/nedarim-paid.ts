import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { completePending } from "../jobs/nedarim-complete-orders"

export default async function paid({ container, event }: SubscriberArgs<{ id: string }>) {
  await completePending(container, event.data.id)
}

export const config: SubscriberConfig = { event: "nedarim.paid" }
