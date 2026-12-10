import sanitizeHtml from "sanitize-html";
import { getProduct, getProductBySlug, getProductDocuments, getProductImages, listProducts } from "../products/product.service.js";
import { sanitizeProductDescription } from "../../../../utils/product-description.js";
import { HttpError } from "../../../../utils/http-error.js";
import { getFileUrl } from "../../../../utils/s3.js";

function catalogProduct(product: Awaited<ReturnType<typeof getProduct>>) {
  const description = sanitizeProductDescription(product.description);
  return {
    ...product,
    description: description?.replaceAll("/api/admin/uploads/file?", `/api/catalog/products/${product.id}/file?`) ?? null,
    descriptionText: sanitizeHtml(product.description ?? "", { allowedTags: [], allowedAttributes: {} })
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
  };
}

export async function listCatalogProducts() {
  return (await listProducts()).map(catalogProduct);
}

export async function getCatalogProduct(slug: string) {
  const product = await getProductBySlug(slug);
  const [images, documents] = await Promise.all([getProductImages(product.id), getProductDocuments(product.id)]);
  return { ...catalogProduct(product), images, documents };
}

export async function getCatalogFileUrl(id: string, key: string) {
  const product = await getProduct(id);
  const description = sanitizeProductDescription(product.description) ?? "";
  const descriptionKeys = [...description.matchAll(/data-storage-key="([^"]+)"/g)].map((match) => match[1]);
  let attached = product.bannerImage === key || descriptionKeys.includes(key);
  if (!attached) {
    const files = key.startsWith("products/images/") ? await getProductImages(id) : await getProductDocuments(id);
    attached = files.some((file) => file.key === key);
  }
  if (!attached) throw new HttpError(404, "Product file not found.");
  try { return await getFileUrl(key); }
  catch { throw new HttpError(502, "Could not open the product file. Please try again."); }
}
