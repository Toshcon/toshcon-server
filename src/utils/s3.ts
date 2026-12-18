import { randomUUID } from "node:crypto";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { FILE_URL_EXPIRY, UPLOAD_URL_EXPIRY } from "../constants/uploads.js";
import { env } from "../env.js";
import type { UploadKind } from "../validations/index.js";

export const s3 = new S3Client({
  region: env.AWS_REGION,
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
});

export async function createUploadUrl(kind: UploadKind, extension: string, contentType: string, name: string, size: number, gstOwner?: { organisationId: string; userId: string }) {
  if (kind === "gst" && !gstOwner) throw new Error("GST uploads require an owner");
  const key = kind === "gst" ? `organisations/${gstOwner!.organisationId}/gst/${gstOwner!.userId}/${randomUUID()}${extension}` : `products/${kind}/${randomUUID()}${extension}`;
  const disposition = `${kind === "images" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)}`;
  const expiresIn = UPLOAD_URL_EXPIRY;
  const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({
    Bucket: env.AWS_BUCKET,
    Key: key,
    ContentLength: size,
    ContentType: contentType,
    ContentDisposition: disposition,
    ...(kind === "gst" ? { IfNoneMatch: "*" } : {}),
  }), { expiresIn, signableHeaders: new Set(["content-type", "content-length", ...(kind === "gst" ? ["if-none-match"] : [])]) });
  return { key, uploadUrl, expiresIn, headers: { "Content-Type": contentType, "Content-Disposition": disposition, ...(kind === "gst" ? { "If-None-Match": "*" } : {}) } };
}

export function getFileMetadata(key: string) {
  return s3.send(new HeadObjectCommand({ Bucket: env.AWS_BUCKET, Key: key }));
}

export function getFileUrl(key: string, options?: { disposition: "inline" | "attachment" }) {
  return getSignedUrl(s3, new GetObjectCommand({
    Bucket: env.AWS_BUCKET,
    Key: key,
    ...(options ? { ResponseContentDisposition: options.disposition } : {}),
  }), { expiresIn: FILE_URL_EXPIRY });
}

export async function createResumeUploadUrl(key: string, name: string, size: number) {
  const disposition = `inline; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)}`;
  const headers = { "Content-Type": "application/pdf", "Content-Disposition": disposition, "If-None-Match": "*" };
  const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({
    Bucket: env.AWS_BUCKET, Key: key, ContentType: "application/pdf",
    ContentLength: size, ContentDisposition: disposition, IfNoneMatch: "*",
  }), { expiresIn: UPLOAD_URL_EXPIRY, signableHeaders: new Set(["content-type", "content-length", "if-none-match"]) });
  return { key, uploadUrl, headers, expiresIn: UPLOAD_URL_EXPIRY };
}

export async function hasPdfHeader(key: string) {
  const file = await s3.send(new GetObjectCommand({ Bucket: env.AWS_BUCKET, Key: key, Range: "bytes=0-4" }));
  return (await file.Body?.transformToString()) === "%PDF-";
}
