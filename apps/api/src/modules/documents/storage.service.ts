import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';

const client = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT || undefined,
  forcePathStyle: Boolean(env.S3_ENDPOINT),
  credentials: env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
    ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
    : undefined,
});

function bucket() { if (!env.S3_BUCKET_NAME) throw new Error('Object storage is not configured.'); return env.S3_BUCKET_NAME; }

export async function createUploadUrl(key: string, contentType: string, size: number) {
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType, ContentLength: size }), { expiresIn: 900 });
}

export async function readObject(key: string) {
  const response = await client.send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (!response.Body) throw new Error('Uploaded object has no content.');
  return Buffer.from(await response.Body.transformToByteArray());
}

export async function headObject(key: string) {
  return client.send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
}
