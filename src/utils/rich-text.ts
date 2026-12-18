import sanitizeHtml from "sanitize-html";
import { storageKeySchema } from "../validations/upload.schema.js";

function imageKey(value: string | undefined) {
  if (!value) return null;
  const key = value.startsWith("/api/admin/uploads/file?")
    ? new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("key") : value;
  return key?.startsWith("products/images/") && storageKeySchema.safeParse(key).success ? key : null;
}

export function sanitizeRichText(value: string | null, options?: { allowImages: boolean }) {
  // Keep existing plain-text descriptions unchanged until they are edited.
  if (value === null || !/<\/?[a-z][^>]*>/i.test(value)) return value;
  return sanitizeHtml(value, {
    allowedTags: ["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "strong", "em", "s", "u", "mark", "a", "br", ...(options?.allowImages === false ? [] : ["img"])],
    allowedAttributes: {
      p: ["style"], h1: ["style"], h2: ["style"], h3: ["style"], h4: ["style"], h5: ["style"], h6: ["style"],
      ol: ["start"], a: ["href", "target", "rel"], img: ["src", "alt", "title", "data-storage-key"],
    },
    allowedStyles: { "*": { "text-align": [/^(left|center|right)$/] } },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false,
    transformTags: {
      b: "strong", i: "em", strike: "s",
      a: (_tag, attributes) => ({ tagName: "a", attribs: { href: attributes.href ?? "", target: "_blank", rel: "noopener noreferrer nofollow" } }),
      img: (_tag, attributes) => {
        const key = imageKey(attributes["data-storage-key"]) ?? imageKey(attributes.src);
        return { tagName: "img", attribs: key ? {
          src: `/api/admin/uploads/file?key=${encodeURIComponent(key)}`,
          "data-storage-key": key, alt: attributes.alt ?? "", ...(attributes.title ? { title: attributes.title } : {}),
        } : {} };
      },
    },
    exclusiveFilter: (frame) => frame.tag === "img" && !frame.attribs.src,
  });
}
