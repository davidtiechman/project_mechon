import { container } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"

type RetentionStore = { clearExpiredExecutions(): Promise<void> }
type MemoryEngine = {
  workflowOrchestratorService_?: { inMemoryDistributedTransactionStorage_?: RetentionStore }
}

const israel = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23",
})

// Medusa 2.17.2 has no interval setting. Keep its expiry predicate and timer,
// but allow the database cleanup only once in the daily maintenance window.
export function dailyRetention(store: RetentionStore) {
  const original = store.clearExpiredExecutions
  let lastRun: number | undefined
  store.clearExpiredExecutions = async () => {
    const now = Date.now()
    if (israel.format(now) !== "03" || (lastRun !== undefined && now - lastRun < 3600000)) return
    lastRun = now
    try {
      await original.call(store)
    } catch (error) {
      lastRun = undefined
      throw error
    }
  }
  return () => { store.clearExpiredExecutions = original }
}

export default class WorkflowMaintenance {
  private restore?: () => void

  __hooks = {
    onApplicationStart: async () => {
      const engine = container.resolve<MemoryEngine>(Modules.WORKFLOW_ENGINE)
      const store = engine.workflowOrchestratorService_?.inMemoryDistributedTransactionStorage_
      if (typeof store?.clearExpiredExecutions !== "function") {
        container.resolve("logger").warn("[maintenance] Unknown workflow engine; default cleanup retained")
        return
      }
      this.restore = dailyRetention(store)
    },
    onApplicationShutdown: async () => { this.restore?.() },
  }
}
