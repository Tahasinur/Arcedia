import Image from 'next/image';

/** Hosts in next.config.ts. Everything else (our own small covers, pasted links) is sent as is. */
const RESIZED = /^https:\/\/(res\.cloudinary\.com|lh3\.googleusercontent\.com)\//;

/** A picture that fills its (positioned) parent. */
export function CoverImage({
  src,
  alt,
  sizes,
  priority,
}: {
  src: string;
  alt: string;
  sizes: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      unoptimized={!RESIZED.test(src)}
      className="object-cover"
    />
  );
}
