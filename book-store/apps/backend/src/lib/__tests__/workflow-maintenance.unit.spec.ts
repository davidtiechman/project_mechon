import { dailyRetention } from "../../modules/workflow-maintenance/service"

jest.mock("@medusajs/framework", () => ({ container: {} }))

it("keeps the Medusa cleanup predicate and runs it once in the Jerusalem window", async () => {
  const cleanup = jest.fn().mockResolvedValue(undefined)
  const store = { clearExpiredExecutions: cleanup }
  const restore = dailyRetention(store)
  jest.useFakeTimers()
  try {
    for (const instant of [
      "2026-12-23T23:30Z", "2026-12-24T00:00Z", "2026-12-24T00:30Z",
    ]) {
      jest.setSystemTime(new Date(instant))
      await store.clearExpiredExecutions()
    }
    expect(cleanup).not.toHaveBeenCalled()
    jest.setSystemTime(new Date("2026-12-24T01:03Z"))
    await store.clearExpiredExecutions()
    jest.setSystemTime(new Date("2026-12-24T01:33Z"))
    await store.clearExpiredExecutions()
    expect(cleanup).toHaveBeenCalledTimes(1)
    jest.setSystemTime(new Date("2027-07-23T00:10Z"))
    await store.clearExpiredExecutions()
    expect(cleanup).toHaveBeenCalledTimes(2)
    restore()
    expect(store.clearExpiredExecutions).toBe(cleanup)
  } finally {
    jest.useRealTimers()
  }
})
