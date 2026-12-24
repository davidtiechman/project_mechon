// Process-local hints only. Durable payment state and idempotency stay in PostgreSQL.
export const pendingCompletion = new Set<string>()
