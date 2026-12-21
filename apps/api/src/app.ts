import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { corsOrigins, env } from './config/env';
import { prisma } from './lib/prisma';
import { logger } from './utils/logger';
import { sendSuccess } from './utils/response';
import { generalRateLimiter } from './middleware/rateLimit';
import { errorHandler, notFoundHandler } from './middleware/error';
import { authRouter } from './modules/auth/routes';
import { reportsRouter } from './modules/reports/routes';
import { ticketsRouter } from './modules/tickets/routes';
import { assignmentsRouter } from './modules/assignments/routes';
import { detectionsRouter } from './modules/detections/routes';
import { geoRouter } from './modules/geo/routes';
import { analyticsRouter } from './modules/analytics/routes';
import { adminRouter } from './modules/admin/routes';
import { notificationsRouter } from './modules/notifications/routes';
import { publicRouter } from './modules/public/routes';
import { openApiSpec } from './docs/openapi';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || corsOrigins.includes(origin) || env.NODE_ENV !== 'production') {
          return cb(null, true);
        }
        return cb(new Error('CORS origin blocked'));
      },
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  if (env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  app.use(generalRateLimiter);

  // Serve local uploads fallback safely (no directory listing)
  app.use(
    '/uploads',
    express.static(path.resolve(env.LOCAL_UPLOAD_DIR), {
      dotfiles: 'ignore',
      index: false,
      maxAge: '7d',
    }),
  );

  // OpenAPI / Swagger UI
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Health endpoint (M0)
  app.get('/api/v1/health', async (_req, res) => {
    let dbStatus = 'ok';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'unavailable';
    }
    sendSuccess(res, {
      status: dbStatus === 'ok' ? 'healthy' : 'degraded',
      service: 'civicpulse-api',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      db: dbStatus,
      storageDriver: env.STORAGE_DRIVER,
    });
  });

  // API v1 Routes
  app.use('/api/v1/public', publicRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/reports', reportsRouter);
  app.use('/api/v1/tickets', ticketsRouter);
  app.use('/api/v1/assignments', assignmentsRouter);
  app.use('/api/v1/detections', detectionsRouter);
  app.use('/api/v1/geo', geoRouter);
  app.use('/api/v1/analytics', analyticsRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/notifications', notificationsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
