const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

/**
 * Limits cost and abuse inside one server process. Counters reset on restart and
 * are not shared between instances, so also set a spend limit in Claude Console.
 */
export function createUsageLimiter({
  perMinute,
  perDay,
  now = Date.now,
}: {
  perMinute: number
  perDay: number
  now?: () => number
}) {
  let minute = -1
  let day = -1
  let modelReplies = 0
  const visitors = new Map<string, number>()

  return {
    /** Counts every message, whoever answers it. */
    allowVisitor(visitor: string): boolean {
      const current = Math.floor(now() / MINUTE_MS)
      if (current !== minute) {
        minute = current
        visitors.clear()
      }
      const count = visitors.get(visitor) || 0
      if (count >= perMinute) return false
      visitors.set(visitor, count + 1)
      return true
    },
    /** Counts only paid replies from the model. */
    allowModel(): boolean {
      const current = Math.floor(now() / DAY_MS)
      if (current !== day) {
        day = current
        modelReplies = 0
      }
      if (modelReplies >= perDay) return false
      modelReplies += 1
      return true
    },
  }
}
