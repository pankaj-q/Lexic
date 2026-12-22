import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { assertPublicHttpsUrl } from "@lexic/core";

export type StorageProviderKind = "b2-s3" | "r2" | "local";

interface ResolvedS3Config {
  provider: "b2-s3" | "r2";
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

let cachedClient: S3Client | null = null;
let cachedKey = "";

function deriveRegionFromEndpoint(endpoint: string): string {
  // Backblaze B2: https://s3.eu-central-003.backblazeb2.com -> eu-central-003
  const b2Match = endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  if (b2Match?.[1]) return b2Match[1];
  // AWS S3: https://s3.eu-west-1.amazonaws.com -> eu-west-1
  const awsMatch = endpoint.match(/s3\.([a-z0-9-]+)\.amazonaws\.com/i);
  if (awsMatch?.[1]) return awsMatch[1];
  return "us-east-1";
}

function resolveS3Config(): ResolvedS3Config | null {
  // Priority 1: Generic S3-compatible storage (Backblaze B2, MinIO, AWS S3, etc.)
  const s3Endpoint = process.env.S3_ENDPOINT?.trim();
  const s3AccessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const s3SecretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  const s3Bucket = process.env.S3_BUCKET_NAME?.trim();

  if (s3Endpoint && s3AccessKeyId && s3SecretAccessKey && s3Bucket) {
    const validated = assertPublicHttpsUrl(s3Endpoint).toString().replace(/\/+$/, "");
    const region = process.env.S3_REGION?.trim() || deriveRegionFromEndpoint(validated);
    return {
      provider: "b2-s3",
      endpoint: validated,
      region,
      bucket: s3Bucket,
      accessKeyId: s3AccessKeyId,
      secretAccessKey: s3SecretAccessKey,
    };
  }

  // Priority 2: Legacy Cloudflare R2 env vars
  const r2AccountId = process.env.R2_ACCOUNT_ID?.trim();
  const r2AccessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const r2SecretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const r2Bucket = process.env.R2_BUCKET_NAME?.trim();

  if (r2AccountId && r2AccessKeyId && r2SecretAccessKey && r2Bucket) {
    return {
      provider: "r2",
      endpoint: `https://${r2AccountId}.r2.cloudflarestorage.com`,
      region: "auto",
      bucket: r2Bucket,
      accessKeyId: r2AccessKeyId,
      secretAccessKey: r2SecretAccessKey,
    };
  }

  return null;
}

export function getStorageProvider(): StorageProviderKind {
  try {
    return resolveS3Config()?.provider ?? "local";
  } catch {
    return "local";
  }
}

export function isR2Configured(): boolean {
  try {
    return resolveS3Config() !== null;
  } catch {
    return false;
  }
}

function getS3Client(): { client: S3Client; bucket: string } {
  const cfg = resolveS3Config();
  if (!cfg) {
    throw new Error("Cloud object storage (Backblaze B2 / S3 / R2) is not configured.");
  }
  const cacheKey = `${cfg.endpoint}|${cfg.region}|${cfg.bucket}|${cfg.accessKeyId}`;
  if (!cachedClient || cachedKey !== cacheKey) {
    cachedClient = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
      // Avoid automatic CRC32 checksum query params that break browser presigned PUTs on Backblaze B2
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    cachedKey = cacheKey;
  }
  return { client: cachedClient, bucket: cfg.bucket };
}

export function getR2Bucket(): string {
  return resolveS3Config()?.bucket ?? "";
}

export async function createPresignedUploadUrl(opts: {
  key: string;
  contentType: string;
  expiresSec?: number;
}): Promise<string> {
  const { client, bucket } = getS3Client();
  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: opts.key,
    ContentType: opts.contentType || "video/mp4",
  });
  return getSignedUrl(client, cmd, { expiresIn: opts.expiresSec ?? 900 });
}

export async function createPresignedDownloadUrl(
  key: string,
  expiresSec = 3600,
): Promise<string> {
  const { client, bucket } = getS3Client();
  const cmd = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(client, cmd, { expiresIn: expiresSec });
}

export async function downloadR2ToFile(key: string, outPath: string): Promise<string> {
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  const { client, bucket } = getS3Client();
  const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) {
    throw new Error(`Storage object body missing for key: ${key}`);
  }
  const readable =
    res.Body instanceof Readable
      ? res.Body
      : Readable.fromWeb(
          res.Body.transformToWebStream() as unknown as Parameters<
            typeof Readable.fromWeb
          >[0],
        );
  await pipeline(readable, fs.createWriteStream(outPath));
  return outPath;
}

export async function deleteR2Object(key: string): Promise<void> {
  const { client, bucket } = getS3Client();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
