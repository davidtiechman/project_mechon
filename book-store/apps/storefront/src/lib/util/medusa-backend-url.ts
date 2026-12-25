export function getMedusaBackendUrl() {
  // `next build` runs where Railway's private network is not reachable, so the
  // internal backend address is only used once the server is actually running.
  const isBuild = process.env.NEXT_PHASE === "phase-production-build"
  const internalUrl =
    typeof window === "undefined" && !isBuild
      ? process.env.MEDUSA_BACKEND_URL
      : undefined

  return internalUrl || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
}
