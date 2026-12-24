// Process-local hints only. Durable payment state and idempotency stay in PostgreSQL.
export const pendingCompletion = new Set<string>()

let lastAttemptCreatedAt: number | undefined

export function noteAttemptCreated() {
  lastAttemptCreatedAt = Date.now()
}

const israelHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23",
})

export function shouldReconcile(now: Date) {
  return israelHour.format(now) === "03" ||
    (lastAttemptCreatedAt !== undefined && now.getTime() - lastAttemptCreatedAt <= 24 * 60 * 60_000)
}
