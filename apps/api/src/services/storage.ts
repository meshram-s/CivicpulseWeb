import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { generateRandomToken, sha256Hex } from '../utils/crypto';
import { logger } from '../utils/logger';

export interface StoredFile {
  url: string;
  key: string;
  sha256: string;
  contentType: string;
  sizeBytes: number;
}

export interface IStorageService {
  storeImage(buffer: Buffer, folder?: string): Promise<StoredFile>;
}

class StorageService implements IStorageService {
  private s3: S3Client | null = null;

  constructor() {
    if (env.STORAGE_DRIVER === 'minio') {
      this.s3 = new S3Client({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        forcePathStyle: true,
        credentials: {
          accessKeyId: env.S3_ACCESS_KEY,
          secretAccessKey: env.S3_SECRET_KEY,
        },
      });
    }
  }

  async storeImage(buffer: Buffer, folder = 'tickets'): Promise<StoredFile> {
    // Compress & strip EXIF metadata for public display safety (rules.md §4.6, architecture.md §9)
    const compressed = await sharp(buffer)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();

    const sha256 = sha256Hex(compressed);
    const filename = `${Date.now()}-${generateRandomToken(8)}.webp`;
    const key = `${folder}/${filename}`;

    if (this.s3 && env.STORAGE_DRIVER === 'minio') {
      try {
        await this.s3.send(
          new PutObjectCommand({
            Bucket: env.S3_BUCKET,
            Key: key,
            Body: compressed,
            ContentType: 'image/webp',
          }),
        );
        return {
          url: `${env.S3_PUBLIC_URL.replace(/\/$/, '')}/${env.S3_BUCKET}/${key}`,
          key,
          sha256,
          contentType: 'image/webp',
          sizeBytes: compressed.length,
        };
      } catch (err) {
        logger.warn({ err }, 'MinIO upload failed, falling back to local /uploads storage');
      }
    }

    const uploadRoot = path.resolve(env.LOCAL_UPLOAD_DIR, folder);
    await fs.mkdir(uploadRoot, { recursive: true });
    const fullPath = path.join(uploadRoot, filename);
    await fs.writeFile(fullPath, compressed);

    return {
      url: `/uploads/${key}`,
      key,
      sha256,
      contentType: 'image/webp',
      sizeBytes: compressed.length,
    };
  }
}

export const storageService: IStorageService = new StorageService();
