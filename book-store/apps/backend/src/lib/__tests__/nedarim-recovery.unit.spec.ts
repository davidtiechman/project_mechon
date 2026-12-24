import reconcile from "../nedarim-reconcile"
import { noteAttemptCreated } from "../nedarim-activity"

it("recovers a missed webhook before advancing the hourly history cursor", async () => {
  const env = process.env
  const id = "ndp_" + "a".repeat(32)
  const ledger = {
    claimSync: jest.fn().mockResolvedValue("99"),
    listNedarimAttempts: jest.fn().mockResolvedValue([{ id, amount_minor: 12345, currency_code: "ils", installments: 1 }]),
    recordPayment: jest.fn(), updateNedarimSyncs: jest.fn(),
  }
  const provider = jest.spyOn(global, "fetch").mockResolvedValue(Response.json([{
    TransactionId: "1000", Comments: "Mechon " + id, Amount: "123.45",
    Currency: "1", Confirmation: "123456", Solek: "1", Tashloumim: "1",
  }]))
  process.env = { ...env, NEDARIM_ENABLED: "true", NEDARIM_MOSAD: "1234567",
    NEDARIM_API_VALID: "test", NEDARIM_WEBHOOK_SECRET: "a".repeat(32),
    NEDARIM_CALLBACK_BASE_URL: "https://backend.example", NEDARIM_API_PASSWORD: "test" }
  try {
    noteAttemptCreated()
    await reconcile({ resolve: (name: string) => name === "logger" ? console : ledger } as any)
    expect(ledger.recordPayment).toHaveBeenCalledWith(id, "1000", "Card", null)
    expect(ledger.updateNedarimSyncs).toHaveBeenCalledWith({ id: "1234567", last_id: "1000" })
    expect(ledger.recordPayment.mock.invocationCallOrder[0]).toBeLessThan(ledger.updateNedarimSyncs.mock.invocationCallOrder[0])
  } finally {
    process.env = env
    provider.mockRestore()
  }
})
