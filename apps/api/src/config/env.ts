import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: process.env.ENV_FILE || '../../.env' });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .default('postgresql://civicpulse:civicpulse_dev@localhost:5432/civicpulse?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(16).default('dev-only-jwt-secret-change-in-production-12345'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('dev-only-refresh-secret-change-in-production-12345'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(10),
  ACCOUNT_LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  ACCOUNT_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
  MOCK_OTP: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  MOCK_EMAIL: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  MOCK_SMS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  STORAGE_DRIVER: z.enum(['minio', 'local']).default('minio'),
  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_PUBLIC_URL: z.string().default('http://localhost:9000'),
  S3_BUCKET: z.string().default('civicpulse-media'),
  S3_ACCESS_KEY: z.string().default('minioadmin'),
  S3_SECRET_KEY: z.string().default('minioadmin123'),
  S3_REGION: z.string().default('us-east-1'),
  LOCAL_UPLOAD_DIR: z.string().default('./uploads'),
  AI_SERVICE_URL: z.string().default('http://localhost:8000'),
  AI_SERVICE_TOKEN: z.string().min(12).default('dev-ai-service-token-change-me'),
  DEFAULT_DEDUPE_RADIUS_M: z.coerce.number().positive().default(50),
  DEFAULT_GEOFENCE_RADIUS_M: z.coerce.number().positive().default(50),
  DEFAULT_CITY_NAME: z.string().default('Mumbai Demo City'),
  DEFAULT_CITY_LAT: z.coerce.number().default(19.076),
  DEFAULT_CITY_LNG: z.coerce.number().default(72.8777),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment configuration: ${JSON.stringify(parsed.error.format())}`);
}

export const env = parsed.data;
export const corsOrigins = env.CORS_ORIGIN.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
