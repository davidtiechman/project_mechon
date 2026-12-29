"use client"

import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react"
import Image from "next/image"
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { useAssistantChat } from "../hooks/use-assistant-chat"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { splitReply } from "../lib/reply"
import CopyableEmail from "./copyable-email"
import { useDraggableLauncher } from "../hooks/use-draggable-launcher"

const LAUNCHER_SEEN_KEY = "aharon-launcher-seen"

function Avatar() {
  return (
    <span className="relative block h-[48px] w-[56px] shrink-0 sm:h-16 sm:w-20">
      <Image src="/images/aharon-hayadan-avatar-v7.webp" alt="" fill sizes="96px" className="object-contain" />
    </span>
  )
}

export default function AssistantChat() {
  const [open, setOpen] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const launcher = useRef<HTMLButtonElement>(null)
  const launcherContainer = useRef<HTMLDivElement>(null)
  const { position, shouldSuppressClick, ...dragHandlers } = useDraggableLauncher(launcherContainer)
  const [draft, setDraft] = useState("")
  const { messages, isTyping, error, send } = useAssistantChat()
  const id = useId()
  const transcript = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    try { if (localStorage.getItem(LAUNCHER_SEEN_KEY) === "true") setMinimized(true) } catch { /* Storage is optional. */ }
  }, [])

  const minimizeLauncher = () => {
    setMinimized(true)
    try { localStorage.setItem(LAUNCHER_SEEN_KEY, "true") } catch { /* Keep the current-page preference when storage is unavailable. */ }
  }

  useEffect(() => {
    if (open && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight
  }, [messages, isTyping, open])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!draft.trim() || isTyping) return
    void send(draft)
    setDraft("")
    input.current?.focus()
  }

  return (
    <>
      <div ref={launcherContainer} style={position ? { left: position.x, top: position.y, bottom: "auto", right: "auto" } : undefined} className={`assistant-launcher fixed left-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[60] w-[72px] max-w-[calc(100vw-2rem)] lg:left-4 lg:bottom-[calc(5.5rem+env(safe-area-inset-bottom))] ${minimized ? "lg:w-24" : "lg:w-[360px]"}`}>
      {!minimized && (
        <button
          type="button"
          aria-label="מזעור אהרן הידען והסתרת הודעת הפתיחה"
          onClick={() => {
            minimizeLauncher()
            launcher.current?.focus()
          }}
          className="absolute -top-8 right-0 z-10 hidden h-11 w-11 items-center justify-center border-0 bg-transparent p-0 text-4xl font-black leading-none text-[#2b120c] transition-colors hover:text-[#8f2f20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7b552e] lg:flex"
        >
          <span aria-hidden="true" className="-translate-y-px">×</span>
        </button>
      )}
      <button
        ref={launcher}
        type="button"
        {...dragHandlers}
        onClick={(event) => {
          if (shouldSuppressClick() && event.detail !== 0) return
          minimizeLauncher()
          setOpen(true)
        }}
        aria-label="פתיחת הצ׳אט עם אהרן הידען"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-dialog` : undefined}
        aria-describedby={`${id}-move-hint`}
        className="block w-full touch-none select-none cursor-grab active:cursor-grabbing border-0 bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b552e]"
      >
        <Image
          src="/images/aharon-hayadan-avatar-v7.webp"
          alt=""
          draggable={false}
          width={1245}
          height={1263}
          sizes="(min-width: 1024px) 96px, 72px"
          className={`block ${minimized ? "lg:block" : "lg:hidden"} h-auto w-full object-contain`}
        />
        <Image
          src="/images/aharon-hayadan-welcome-v7.webp"
          alt=""
          draggable={false}
          width={3428}
          height={3084}
          sizes="360px"
          className={`hidden ${minimized ? "lg:hidden" : "lg:block"} h-auto w-full object-contain`}
        />
      </button>
      <span id={`${id}-move-hint`} className="sr-only">ניתן לגרור את הכפתור למיקום אחר או להזיז אותו באמצעות מקשי החצים. רענון הדף מחזיר אותו למיקום המקורי.</span>
      </div>

      <Dialog open={open} onClose={setOpen} className="relative z-[75]" dir="rtl">
        <div className="fixed inset-0 bg-[#2d1c16]/20" aria-hidden="true" />
        <div className="fixed inset-0 flex items-end justify-start p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
          <DialogPanel
            id={`${id}-dialog`}
            className="flex h-[min(620px,calc(100dvh-1.5rem))] min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-[#dfd0c0] bg-[#faf6f1] text-right text-[#4b3c2c] shadow-2xl sm:mr-auto sm:ml-0 sm:w-[400px] sm:max-h-[calc(100dvh-2.5rem)]"
          >
            <header className="flex shrink-0 items-center gap-2 border-b border-[#dfd0c0] bg-[#f1e7da] px-3 py-2">
              <Avatar />
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-xl font-bold">אהרן הידען</DialogTitle>
                <p className="text-sm text-[#75634e]">כאן בשביל הספר הבא שלך</p>
              </div>
              <button data-autofocus type="button" onClick={() => setOpen(false)} aria-label="סגירת הצ׳אט" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl hover:bg-[#e5d5c2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7b552e]">
                <span aria-hidden="true">×</span>
              </button>
            </header>

            <div ref={transcript} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5">
              <p className="mb-5 text-center text-sm leading-6 text-[#75634e]">ברוכים הבאים! אפשר לשאול את אהרן על הספרים ועל החנות.<br />אהרן הוא עוזר אוטומטי מבוסס בינה מלאכותית ועלול לטעות. ההודעות עשויות להיות מעובדות אצל ספק חיצוני, לכן אין לכתוב פרטים אישיים או פרטי תשלום.</p>
              <div role="log" aria-label="השיחה עם אהרן הידען" aria-live="polite" aria-relevant="additions" className="space-y-4">
                {messages.map((message) => (
                  <div key={message.id} className={`flex ${message.role === "user" ? "justify-start" : "justify-end"}`}>
                    <div className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-base leading-7 [overflow-wrap:anywhere] ${message.role === "user" ? "rounded-tr-sm bg-[#60432f] text-white" : "rounded-tl-sm border border-[#e1d4c4] bg-white text-[#4b3c2c]"}`}>
                      <span className="sr-only">{message.role === "user" ? "אתם: " : "אהרן הידען: "}</span>
                      <span dir="auto">
                        {message.role === "user" ? message.content : splitReply(message.content).map((part, index) => part.href ? (
                          <LocalizedClientLink key={index} href={part.href} onClick={() => setOpen(false)} className="font-semibold text-[#7b3f1f] underline underline-offset-4">{part.text}</LocalizedClientLink>
                        ) : part.email ? <CopyableEmail key={index} email={part.text} /> : part.phone ? (
                          <a key={index} href={`tel:${part.text.replace(/\D/g, "")}`} className="whitespace-nowrap font-semibold text-[#7b3f1f] underline underline-offset-4"><bdi>{part.text}</bdi></a>
                        ) : part.text)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div role="status" aria-live="polite" className="mt-3 min-h-6 text-sm text-[#75634e]">
                {isTyping && <span className="flex items-center gap-2"><span aria-hidden="true" className="motion-safe:animate-pulse">•••</span>אהרן הידען מקליד…</span>}
              </div>
              {error && <p role="alert" className="mt-2 text-sm text-[#9b3025]">{error}</p>}
            </div>

            <form onSubmit={submit} className="shrink-0 border-t border-[#dfd0c0] bg-white p-4">
              <label htmlFor={`${id}-message`} className="sr-only">ההודעה שלכם לאהרן הידען</label>
              <div className="flex items-end gap-2">
                <textarea
                  ref={input}
                  id={`${id}-message`}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder="מה תרצו לשאול?"
                  rows={2}
                  maxLength={2000}
                  dir="rtl"
                  className="max-h-28 min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-[#c8b69f] bg-[#faf6f1] px-3 py-2 text-base leading-6 placeholder:text-[#75634e] focus:outline focus:outline-2 focus:outline-[#8a6f4d]"
                />
                <button type="submit" disabled={!draft.trim() || isTyping} className="min-h-12 shrink-0 rounded-xl bg-[#60432f] px-4 py-3 text-base font-semibold text-white hover:bg-[#4a2d21] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7b552e] disabled:cursor-not-allowed disabled:opacity-50">שליחה</button>
              </div>
            </form>
          </DialogPanel>
        </div>
      </Dialog>
    </>
  )
}
