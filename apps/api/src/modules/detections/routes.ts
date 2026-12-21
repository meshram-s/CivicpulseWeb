import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { DetectionSourceType, Role, TicketSource } from '@civicpulse/types';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { videoUpload, validateMagicBytes } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import { ingestTicketReport, setTicketPointGeometry } from '../../services/ticketPipeline';
import { emitDetectionNew } from '../../sockets';
import { asyncHandler } from '../../utils/async-handler';
import { Errors } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import { logger } from '../../utils/logger';

const detectionItemSchema = z.object({
  sourceType: z.nativeEnum(DetectionSourceType).default(DetectionSourceType.VIDEO),
  sourceId: z.string().min(1).max(100),
  className: z.string().min(1).max(60),
  confidence: z.number().min(0).max(1),
  bbox: z.array(z.number()).length(4),
  snapshotUrl: z.string().max(500).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().max(300).optional(),
  rainfall: z.boolean().optional(),
  detectedAt: z.string().datetime().optional(),
});

const batchDetectionSchema = z.object({
  detections: z.array(detectionItemSchema).min(1).max(50),
});

export const detectionsRouter = Router();

// AI_SERVICE only ingestion endpoint (rules.md §7, architecture.md §7)
detectionsRouter.post(
  '/',
  authenticate,
  rbac([Role.AI_SERVICE]),
  validate({ body: batchDetectionSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const results = [];
    for (const det of req.body.detections as Array<z.infer<typeof detectionItemSchema>>) {
      const detectedAt = det.detectedAt ? new Date(det.detectedAt) : new Date();
      const ingest = await ingestTicketReport({
        source: TicketSource.AI,
        title: `AI detected ${det.className.replace(/_/g, ' ')}`,
        description: `Automated ${det.sourceType} detection (${det.className}, confidence ${Math.round(det.confidence * 100)}%) from source ${det.sourceId}.`,
        imageClasses: [det.className],
        lat: det.lat,
        lng: det.lng,
        address: det.address || `GPS ${det.lat.toFixed(5)}, ${det.lng.toFixed(5)}`,
        aiConfidence: det.confidence,
        rainfallFlag: det.rainfall,
        subTypeHint: det.className.toUpperCase(),
        photos: det.snapshotUrl ? [{ url: det.snapshotUrl, sha256: '' }] : [],
      });

      const saved = await prisma.detection.create({
        data: {
          ticketId: ingest.ticketId,
          sourceType: det.sourceType,
          sourceId: det.sourceId,
          className: det.className,
          confidence: det.confidence,
          bbox: det.bbox,
          snapshotUrl: det.snapshotUrl ?? null,
          lat: det.lat,
          lng: det.lng,
          rainfall: Boolean(det.rainfall),
          detectedAt,
          processed: true,
        },
      });
      await setTicketPointGeometry('detections', saved.id, det.lat, det.lng);

      emitDetectionNew({
        detectionId: saved.id,
        ticketId: ingest.ticketId,
        ticketNo: ingest.ticketNo,
        className: det.className,
        confidence: det.confidence,
        isSuspectedLeak: ingest.isSuspectedLeak,
        severityLabel: ingest.severityLabel,
      });

      results.push({ detection: saved, ticket: ingest });
    }

    sendSuccess(res, results, 201);
  }),
);

detectionsRouter.get(
  '/',
  authenticate,
  rbac([Role.ADMIN, Role.DEPT_HEAD, Role.WARD_OFFICER]),
  asyncHandler(async (_req: Request, res: Response) => {
    const rows = await prisma.detection.findMany({
      include: {
        ticket: {
          select: {
            id: true,
            ticketNo: true,
            title: true,
            category: true,
            severityLabel: true,
            status: true,
            isSuspectedLeak: true,
          },
        },
      },
      orderBy: { detectedAt: 'desc' },
      take: 100,
    });
    sendSuccess(res, rows);
  }),
);

// Admin proxy endpoint for video upload -> FastAPI AI service
detectionsRouter.post(
  '/analyze-video',
  authenticate,
  rbac([Role.ADMIN]),
  videoUpload.single('video'),
  asyncHandler(async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) throw Errors.badRequest('Video file is required');
    const mime = validateMagicBytes(file.buffer, 'video');
    if (!mime) {
      throw Errors.badRequest('Uploaded file is not a valid MP4 or WebM video');
    }

    const lat = String(req.body.lat ?? env.DEFAULT_CITY_LAT);
    const lng = String(req.body.lng ?? env.DEFAULT_CITY_LNG);
    const confidence = String(req.body.confidence ?? '0.5');
    const fps = String(req.body.fps ?? '1.0');
    const rainfall = String(req.body.rainfall ?? 'false');

    try {
      const form = new FormData();
      const blob = new Blob([file.buffer], { type: mime });
      form.append('file', blob, file.originalname || 'dashcam.mp4');
      form.append('lat', lat);
      form.append('lng', lng);
      form.append('confidence', confidence);
      form.append('fps', fps);
      form.append('rainfall', rainfall);
      form.append('source_id', String(req.body.sourceId ?? `upload-${Date.now()}`));

      const aiRes = await fetch(`${env.AI_SERVICE_URL}/analyze/video`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.AI_SERVICE_TOKEN}` },
        body: form,
      });

      if (!aiRes.ok) {
        const text = await aiRes.text();
        throw Errors.unprocessable(`AI service returned ${aiRes.status}: ${text}`);
      }
      const data = await aiRes.json();
      sendSuccess(res, data, 202);
    } catch (err) {
      logger.error({ err }, 'AI service proxy error');
      if (err instanceof Error && 'statusCode' in err) throw err;
      throw Errors.unprocessable(
        'AI detection service is unreachable. Ensure the ai-service container is running.',
      );
    }
  }),
);

detectionsRouter.get(
  '/jobs/:jobId',
  authenticate,
  rbac([Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    try {
      const aiRes = await fetch(`${env.AI_SERVICE_URL}/jobs/${req.params.jobId}`, {
        headers: { Authorization: `Bearer ${env.AI_SERVICE_TOKEN}` },
      });
      if (!aiRes.ok) {
        throw Errors.notFound('AI job not found');
      }
      const data = await aiRes.json();
      sendSuccess(res, data);
    } catch (err) {
      if (err instanceof Error && 'statusCode' in err) throw err;
      throw Errors.unprocessable('AI detection service is unreachable.');
    }
  }),
);
