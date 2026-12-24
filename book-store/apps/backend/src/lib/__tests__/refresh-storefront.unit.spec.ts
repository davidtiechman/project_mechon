import { refreshStorefront } from "../revalidate-storefront"
import refreshCatalog, { config } from "../../subscribers/refresh-storefront"

describe("storefront cache notifications", () => {
  const original = process.env
  beforeEach(() => {
    process.env = { ...original, REVALIDATE_SECRET: "x".repeat(32), REVALIDATE_STOREFRONT_URL: "https://shop.example" }
    jest.spyOn(console, "warn").mockImplementation(() => undefined)
  })
  afterEach(() => {
    process.env = original
    jest.restoreAllMocks()
  })

  it("invalidates all product views on category and product edits", async () => {
    const send = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ refreshed: true }))
    expect(config.event).toEqual(expect.arrayContaining(["product.updated", "product-category.deleted"]))
    await refreshCatalog()
    expect(send).toHaveBeenCalledWith(new URL("https://shop.example/api/revalidate"), expect.objectContaining({
      redirect: "error",
      method: "POST",
      headers: expect.objectContaining({ authorization: "Bearer " + "x".repeat(32) }),
      body: JSON.stringify({ tags: ["products", "categories", "collections", "site-content"] }),
    }))
  })

  it("never sends secrets over public HTTP or when unconfigured", async () => {
    const send = jest.spyOn(global, "fetch")
    process.env.REVALIDATE_STOREFRONT_URL = "http://shop.example"
    expect(await refreshStorefront()).toBe(false)
    delete process.env.REVALIDATE_SECRET
    expect(await refreshStorefront()).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it("reports refresh failures without failing the original save", async () => {
    jest.spyOn(global, "fetch").mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response("not a refresh"))
    expect(await refreshStorefront()).toBe(false)
    expect(await refreshStorefront()).toBe(false)
  })
})
