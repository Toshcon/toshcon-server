import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../env.js";
import type { UploadKind } from "../validations/index.js";

export const s3 = new S3Client({
  region: env.AWS_REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
});

export async function uploadFile(body: Buffer, kind: UploadKind, extension: string, contentType: string, name: string) {
  const key = `products/${kind}/${randomUUID()}${extension}`;
  await s3.send(new PutObjectCommand({
    Bucket: env.AWS_BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType,
    ContentDisposition: `${kind === "documents" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)}`,
  }));
  return key;
}

export function getFileUrl(key: string) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.AWS_BUCKET, Key: key }), { expiresIn: 900 });
}
