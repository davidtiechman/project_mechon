"use client"

import { useEffect, useState } from "react"

export default function CopyableEmail({ email }: { email: string }) {
  const [status, setStatus] = useState<"" | "copied" | "failed">("")

  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(""), 2500)
    return () => clearTimeout(timer)
  }, [status])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email)
      setStatus("copied")
    } catch {
      setStatus("failed")
    }
  }

  return (
    <>
      <a href={`mailto:${email}`} className="font-semibold text-[#7b3f1f] underline underline-offset-4"><bdi>{email}</bdi></a>
      {" "}
      <button
        type="button"
        onClick={copy}
        aria-label={status ? undefined : `העתקת הכתובת ${email}`}
        className="inline-flex min-h-7 items-center rounded-md border border-[#cdb89f] bg-[#faf6f1] px-2 text-sm leading-6 text-[#60432f] hover:bg-[#f1e6da] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7b3f1f]"
      >
        {status === "copied" ? "הועתק" : status === "failed" ? "לא הועתק" : "העתקה"}
      </button>
    </>
  )
}
