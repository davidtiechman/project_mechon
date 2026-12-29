const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

export type UsageDecision = "ok" | "visitor_limit" | "daily_limit"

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
  let total = 0
  const visitors = new Map<string, number>()

  return (visitor: string): UsageDecision => {
    const time = now()
    if (Math.floor(time / MINUTE_MS) !== minute) {
      minute = Math.floor(time / MINUTE_MS)
      visitors.clear()
    }
    if (Math.floor(time / DAY_MS) !== day) {
      day = Math.floor(time / DAY_MS)
      total = 0
    }
    if (total >= perDay) return "daily_limit"
    const count = visitors.get(visitor) || 0
    if (count >= perMinute) return "visitor_limit"
    visitors.set(visitor, count + 1)
    total += 1
    return "ok"
  }
}
