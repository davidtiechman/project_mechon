import { clx } from "@modules/common/components/ui"
import Image from "next/image"
import React from "react"

import PlaceholderImage from "@modules/common/icons/placeholder-image"
import { resolveMediaUrl } from "@lib/util/resolve-media-url"

type ThumbnailProps = {
  thumbnail?: string | null
  images?: { url?: string }[] | null
  size?: "small" | "medium" | "large" | "full" | "square"
  isFeatured?: boolean
  className?: string
  imageFit?: "contain" | "cover"
  alt?: string
  "data-testid"?: string
}

const Thumbnail: React.FC<ThumbnailProps> = ({
  thumbnail,
  images,
  size = "small",
  isFeatured,
  className,
  imageFit = "contain",
  alt = "",
  "data-testid": dataTestid,
}) => {
  const initialImage = resolveMediaUrl(thumbnail || images?.[0]?.url)

  return (
    <div
      className={clx(
        "relative w-full overflow-hidden bg-transparent",
        className,
        {
          "aspect-[11/14]": size !== "square",
          "aspect-[1/1]": size === "square",
          "w-[180px]": size === "small",
          "w-[290px]": size === "medium",
          "w-[440px]": size === "large",
          "w-full": size === "full",
        },
      )}
      data-testid={dataTestid}
    >
      <ImageOrPlaceholder
        image={initialImage}
        size={size}
        isFeatured={isFeatured}
        imageFit={imageFit}
        alt={alt}
      />
    </div>
  )
}

const ImageOrPlaceholder = ({
  image,
  size,
  isFeatured,
  imageFit,
  alt,
}: Pick<ThumbnailProps, "size" | "imageFit" | "alt" | "isFeatured"> & { image?: string }) => {
  return image ? (
    <Image
      src={image}
      alt={alt || ""}
      className={clx(
        "absolute inset-0 object-center transition-transform duration-300 ease-out motion-reduce:transform-none",
        imageFit === "cover"
          ? "object-cover group-hover:scale-105"
          : "object-contain",
      )}
      draggable={false}
      quality={85}
      sizes={
        size === "small" ? "180px" :
        size === "medium" ? "290px" :
        size === "large" ? "440px" :
        size === "square" ? "96px" :
        isFeatured
          ? "(min-width: 1440px) 444px, (min-width: 1024px) calc((100vw - 112px) / 3), (min-width: 512px) calc(50vw - 34px), calc(50vw - 26px)"
          : "(min-width: 1440px) 256px, (min-width: 1280px) calc(25vw - 104px), (min-width: 1024px) calc((100vw - 384px) / 3), (min-width: 512px) calc(50vw - 34px), calc(50vw - 26px)"
      }
      fill
    />
  ) : (
    <div className="w-full h-full absolute inset-0 flex items-center justify-center">
      <PlaceholderImage size={size === "small" ? 16 : 24} />
    </div>
  )
}

export default Thumbnail
