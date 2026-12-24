import type { MedusaContainer } from "@medusajs/framework/types"
import reconcile from "./nedarim-reconcile"
import completeOrders, { completePending } from "./nedarim-complete-orders"
import { nedarimEnabled } from "./nedarim"

const quarter = 15 * 60_000

// Medusa scheduled workflows read workflow_execution before entering their handler.
// Use one lifecycle-managed clock so an empty tick is strictly memory-only.
export async function startPaymentClock(container: MedusaContainer) {
  if (!nedarimEnabled() || process.env.MEDUSA_WORKER_MODE === "server") return
  const logger = container.resolve("logger")
  let timer: NodeJS.Timeout
  let stopped = false
  async function tick(startup = false) {
    const now = new Date()
    if (!startup && now.getUTCMinutes() < 15) {
      // Run history first so recovered payments are completed on this same tick.
      try {
        await reconcile(container, now)
      } catch {
        logger.error("[nedarim] History lease unavailable; check provider and database")
      }
    }
    try {
      if (startup) await completePending(container)
      else await completeOrders(container)
    } catch {
      logger.error("[nedarim] Completion scan failed; retry scheduled")
    } finally {
      if (!stopped) {
        timer = setTimeout(() => void tick(), quarter - Date.now() % quarter)
        timer.unref()
      }
    }
  }

  await tick(true)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
