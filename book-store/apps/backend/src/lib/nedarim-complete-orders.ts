import type { MedusaContainer } from "@medusajs/framework/types"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { activeNedarimSession, assertNedarimCart, loadNedarimCart } from "./nedarim-checkout"
import { nedarimEnabled } from "./nedarim"
import { pendingCompletion } from "./nedarim-activity"
import type NedarimPaymentsService from "../modules/nedarim-payments/service"

const batchSize = 50
let scanRequired = false
const running = new Map<string, Promise<void>>()

export default async function completeNedarimOrders(container: MedusaContainer) {
  if (!scanRequired && !pendingCompletion.size) return
  await completePending(container)
}

// Called directly on boot and from manual recovery, even with an empty queue.
export async function completePending(container: MedusaContainer, attemptId?: string) {
  if (!nedarimEnabled()) return
  const ledger: NedarimPaymentsService = container.resolve("nedarimPayments")
  const logger = container.resolve("logger")
  const snapshot = attemptId ? [attemptId] : [...pendingCompletion]
  if (!attemptId) scanRequired = true // leave armed on a failed read
  const attempts = await ledger.listNedarimAttempts(
    { ...(attemptId ? { id: attemptId } : {}), paid_at: { $ne: null }, processed_at: null, canceled_at: null },
    { take: batchSize, order: { updated_at: "ASC" } },
  )
  if (!attemptId) scanRequired = attempts.length === batchSize
  if (attempts.length < batchSize) {
    // Drop stale hints (e.g. canceled or completed elsewhere), never newer arrivals.
    const found = new Set(attempts.map(a => a.id))
    for (const id of snapshot) if (!found.has(id)) pendingCompletion.delete(id)
  }
  for (const attempt of attempts) pendingCompletion.add(attempt.id)
  for (const attempt of attempts) {
    const active = running.get(attempt.id)
    if (active) {
      await active
      continue
    }
    if (!pendingCompletion.has(attempt.id)) continue
    const work = finish(attempt)
    running.set(attempt.id, work)
    try {
      await work
    } finally {
      running.delete(attempt.id)
    }
  }

  async function finish(attempt: (typeof attempts)[number]) {
    try {
      if (!attempt.cart_id) throw new Error("Payment has no cart")
      const cart = await loadNedarimCart(container, attempt.cart_id)
      if (!cart.completed_at) {
        assertNedarimCart(attempt, cart, activeNedarimSession(cart))
        await completeCartWorkflow(container).run({ input: { id: attempt.cart_id } })
      }
      const completed = await loadNedarimCart(container, attempt.cart_id)
      if (!completed.completed_at) throw new Error("Cart completion needs retry")
      await ledger.updateNedarimAttempts({ id: attempt.id, processed_at: new Date() })
      pendingCompletion.delete(attempt.id)
    } catch {
      logger.error(`[nedarim] Paid attempt ${attempt.id} could not complete its order; retry pending, investigate if persistent`)
      // Persistent failures cannot monopolize the first batch and starve later paid orders.
      await ledger.deferCompletion(attempt.id)
    }
  }
}
