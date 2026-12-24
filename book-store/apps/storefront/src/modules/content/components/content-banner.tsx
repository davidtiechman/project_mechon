import { getImageProps } from "next/image"
import { ContentBanner as ContentBannerType } from "@lib/data/site-content"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

// Admins can also supply external URLs outside the optimizer allowlist.
function bannerImage(src: string) {
  if (/^\/(?!\/)|^https:\/\/[a-z0-9-]+\.supabase\.co\//i.test(src)) {
    return getImageProps({ src, alt: "", fill: true, sizes: "100vw", loading: "eager" }).props
  }
  return { src, srcSet: undefined, alt: "" }
}

export default function ContentBanner({ banner }: { banner: ContentBannerType }) {
  const mobile = banner.mobile_image && bannerImage(banner.mobile_image)
  const body = <>
    {banner.desktop_image && (
      <picture className="absolute inset-0">
        {mobile && <source media="(max-width: 767px)" sizes="100vw" srcSet={mobile.srcSet || mobile.src} />}
        <img {...bannerImage(banner.desktop_image)} alt="" decoding="async" className="h-full w-full object-cover object-center" />
        <span className="absolute inset-0 bg-[#2d1c16aa]" />
      </picture>
    )}
    <div className="relative content-container flex min-h-12 flex-col items-center justify-center gap-2 py-3 text-center small:flex-row small:gap-5">
      <div>
        {banner.title && <strong className="block text-xl">{banner.title}</strong>}
        {banner.subtitle && <span className="text-lg opacity-90">{banner.subtitle}</span>}
      </div>
      {banner.button_text && banner.button_url && <span className="rounded border border-current px-3 py-1 text-base font-medium">{banner.button_text}</span>}
    </div>
  </>

  const className = "relative block overflow-hidden bg-[#4a2d21] text-[#fff8ed]"
  if (!banner.button_url) return <section className={className} dir="rtl">{body}</section>
  if (/^https?:\/\//.test(banner.button_url)) return <a className={className} href={banner.button_url} target={banner.open_new_tab ? "_blank" : undefined} rel={banner.open_new_tab ? "noopener noreferrer" : undefined} dir="rtl">{body}</a>
  return <LocalizedClientLink className={className} href={banner.button_url}>{body}</LocalizedClientLink>
}
