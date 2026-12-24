import completeOrders, { completePending } from "../nedarim-complete-orders"
import { startPaymentClock } from "../nedarim-scheduler"
import { pendingCompletion, noteAttemptCreated, shouldReconcile } from "../nedarim-activity"
import reconcile from "../nedarim-reconcile"
import paid from "../../subscribers/nedarim-paid"
import { loadNedarimCart } from "../nedarim-checkout"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"

jest.mock("@medusajs/medusa/core-flows", () => ({ completeCartWorkflow: jest.fn() }))
jest.mock("../nedarim-checkout", () => ({
  assertNedarimCart: jest.fn(), activeNedarimSession: jest.fn(), loadNedarimCart: jest.fn(),
}))

const env = process.env
const attempt = { id: "ndp_test", cart_id: "cart_test" }
const ledger = {
  listNedarimAttempts: jest.fn(), updateNedarimAttempts: jest.fn(),
  deferCompletion: jest.fn(), claimSync: jest.fn(),
}
const logger = { error: jest.fn() }
const container = { resolve: jest.fn() } as any
const run = jest.fn()

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date("2026-12-24T08:04:00Z"))
  process.env = { ...env, MEDUSA_WORKER_MODE: "shared", NEDARIM_ENABLED: "true",
    NEDARIM_MOSAD: "1234567", NEDARIM_API_VALID: "local", NEDARIM_API_PASSWORD: "dummy",
    NEDARIM_CALLBACK_BASE_URL: "https://example.invalid", NEDARIM_WEBHOOK_SECRET: "x".repeat(32) }
  jest.resetAllMocks()
  container.resolve.mockImplementation((key: string) => key === "logger" ? logger : ledger)
  pendingCompletion.clear()
  ledger.listNedarimAttempts.mockResolvedValue([])
  ;(completeCartWorkflow as unknown as jest.Mock).mockReturnValue({ run })
})
afterEach(() => {
  jest.useRealTimers()
  process.env = env
})

it("never resolves a service on empty ticks, even at the hour", async () => {
  await completeOrders(container)
  await reconcile(container)
  expect(container.resolve).not.toHaveBeenCalled()
})

it("does one startup scan and no further queries for an idle hour", async () => {
  const stop = await startPaymentClock(container)
  await jest.advanceTimersByTimeAsync(3600000)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(1)
  expect(ledger.claimSync).not.toHaveBeenCalled()
  stop?.()
  expect(jest.getTimerCount()).toBe(0)
})

it("retries a failed boot scan even with an empty set", async () => {
  ledger.listNedarimAttempts.mockRejectedValueOnce(new Error("database unavailable"))
  const stop = await startPaymentClock(container)
  await jest.advanceTimersByTimeAsync(30 * 60000)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(2)
  stop?.()
})

it("recovers durable payments on restart without recreating an existing order", async () => {
  ledger.listNedarimAttempts.mockResolvedValueOnce([attempt])
  ;(loadNedarimCart as jest.Mock).mockResolvedValue({ completed_at: new Date() })
  const stop = await startPaymentClock(container)
  expect(run).not.toHaveBeenCalled()
  expect(ledger.updateNedarimAttempts).toHaveBeenCalledWith({ id: attempt.id, processed_at: expect.any(Date) })
  await jest.advanceTimersByTimeAsync(15 * 60000)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(1)
  stop?.()
})

it("completes the callback immediately and returns to idle", async () => {
  pendingCompletion.add(attempt.id)
  ledger.listNedarimAttempts.mockResolvedValueOnce([attempt])
  ;(loadNedarimCart as jest.Mock).mockResolvedValueOnce({}).mockResolvedValueOnce({ completed_at: new Date() })
  await paid({ container, event: { data: { id: attempt.id } } } as any)
  expect(run).toHaveBeenCalledWith({ input: { id: attempt.cart_id } })
  expect(pendingCompletion.size).toBe(0)
  await completeOrders(container)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(1)
})

it("waits for the in-flight callback instead of starting a second order", async () => {
  ledger.listNedarimAttempts.mockResolvedValue([attempt])
  ;(loadNedarimCart as jest.Mock).mockResolvedValueOnce({}).mockResolvedValueOnce({ completed_at: new Date() })
  let release!: () => void
  run.mockReturnValue(new Promise<void>(resolve => { release = resolve }))
  pendingCompletion.add(attempt.id)
  const immediate = completePending(container, attempt.id)
  const backup = completeOrders(container)
  await jest.advanceTimersByTimeAsync(1)
  expect(run).toHaveBeenCalledTimes(1)
  expect(ledger.updateNedarimAttempts).not.toHaveBeenCalled()
  release()
  await Promise.all([immediate, backup])
  expect(ledger.updateNedarimAttempts).toHaveBeenCalledTimes(1)
})

it("retains failed work until processing is durable and stops polling after success", async () => {
  ledger.listNedarimAttempts.mockResolvedValue([attempt])
  ;(loadNedarimCart as jest.Mock).mockResolvedValueOnce({}).mockResolvedValueOnce({})
    .mockResolvedValueOnce({ completed_at: new Date() })
  run.mockRejectedValueOnce(new Error("transient"))
  await completePending(container, attempt.id)
  expect(ledger.deferCompletion).toHaveBeenCalledWith(attempt.id)
  expect(pendingCompletion.has(attempt.id)).toBe(true)
  await completeOrders(container)
  await completeOrders(container)
  expect(run).toHaveBeenCalledTimes(2)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(2)
  expect(pendingCompletion.size).toBe(0)
})

it("does not discard payments arriving during a scan", async () => {
  ledger.listNedarimAttempts.mockImplementationOnce(async () => {
    pendingCompletion.add("new")
    return []
  })
  pendingCompletion.add("canceled")
  await completeOrders(container)
  expect([...pendingCompletion]).toEqual(["new"])
})

it("continues a full batch on the next tick even when all fifty succeeded", async () => {
  ledger.listNedarimAttempts.mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ ...attempt, id: String(i) })))
  ;(loadNedarimCart as jest.Mock).mockResolvedValue({ completed_at: new Date() })
  await completePending(container)
  await completeOrders(container)
  await completeOrders(container)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(2)
  expect(ledger.updateNedarimAttempts).toHaveBeenCalledTimes(50)
})

it("checks history at 03:00 Jerusalem after a restart in winter and summer", async () => {
  for (const iso of ["2026-12-24T01:00Z", "2026-07-01T00:00Z"]) {
    const date = new Date(iso)
    await reconcile(container, date)
    await reconcile(container, new Date(date.getTime() + 3600000))
  }
  expect(ledger.claimSync).toHaveBeenCalledTimes(2)
})

it("runs hourly after creation and skips before the lease after 24 hours", async () => {
  noteAttemptCreated()
  expect(shouldReconcile(new Date())).toBe(true)
  const stop = await startPaymentClock(container)
  await jest.advanceTimersByTimeAsync(25 * 3600000)
  expect(ledger.claimSync).toHaveBeenCalledTimes(24)
  expect(ledger.listNedarimAttempts).toHaveBeenCalledTimes(1)
  stop?.()
})
