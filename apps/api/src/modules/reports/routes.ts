import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { Category, Role, SeverityLabel, TicketSource, TicketStatus } from '@civicpulse/types';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { reportRateLimiter } from '../../middleware/rateLimit';
import { imageUpload, validateMagicBytes } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import { storageService } from '../../services/storage';
import { ingestTicketReport, getSlaPolicyFor } from '../../services/ticketPipeline';
import { computeSeverity, scoreToLabel } from '../../services/severity';
import { recalculateDueAt } from '../../services/sla';
import { serializeTicket } from '../../services/ticketSerializer';
import { writeAuditLog } from '../../services/audit';
import { getSetting } from '../../services/settings';
import { DEFAULT_SEVERITY_WEIGHTS, SeverityWeights } from '../../config/severity.config';
import { emitTicketUpdated } from '../../sockets';
import { asyncHandler } from '../../utils/async-handler';
import { Errors } from '../../utils/errors';
import { sendSuccess, parsePagination } from '../../utils/response';

const createReportSchema = z.object({
  title: z.string().max(120).optional(),
  description: z.string().min(5).max(300),
  category: z.nativeEnum(Category).optional(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  address: z.string().min(3).max(300),
  rainfallFlag: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
  allowMerge: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v !== false && v !== 'false'),
});

const supportSchema = z.object({
  comment: z.string().max(300).optional(),
});

export const reportsRouter = Router();

reportsRouter.post(
  '/',
  authenticate,
  rbac([Role.CITIZEN, Role.WARD_OFFICER, Role.ADMIN]),
  reportRateLimiter,
  imageUpload.array('photos', 5),
  validate({ body: createReportSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    const storedPhotos: Array<{ url: string; sha256: string }> = [];

    for (const file of files) {
      const detectedMime = validateMagicBytes(file.buffer, 'image');
      if (!detectedMime) {
        throw Errors.badRequest(`File "${file.originalname}" is not a valid JPEG, PNG, or WebP image`);
      }
      const stored = await storageService.storeImage(file.buffer, 'reports');
      storedPhotos.push({ url: stored.url, sha256: stored.sha256 });
    }

    const result = await ingestTicketReport({
      reporterId: req.auth!.userId,
      source: req.auth!.role === Role.CITIZEN ? TicketSource.CITIZEN : TicketSource.STAFF,
      title: req.body.title,
      description: req.body.description,
      selectedCategory: req.body.category,
      lat: req.body.lat,
      lng: req.body.lng,
      address: req.body.address,
      photos: storedPhotos,
      rainfallFlag: req.body.rainfallFlag,
      allowMerge: req.body.allowMerge,
    });

    const ticket = await prisma.ticket.findUnique({
      where: { id: result.ticketId },
      include: {
        ward: { select: { id: true, code: true, name: true } },
        department: { select: { id: true, name: true, label: true } },
        media: { take: 5, orderBy: { createdAt: 'desc' } },
      },
    });

    sendSuccess(
      res,
      {
        ...result,
        ticket: ticket ? serializeTicket(ticket, req.auth!.role) : null,
      },
      201,
    );
  }),
);

reportsRouter.get(
  '/mine',
  authenticate,
  rbac([Role.CITIZEN, Role.WARD_OFFICER, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const statusFilter = req.query.status as TicketStatus | undefined;

    const where = {
      reports: { some: { reporterId: req.auth!.userId } },
      ...(statusFilter && Object.values(TicketStatus).includes(statusFilter)
        ? { status: statusFilter }
        : {}),
    };

    const [total, tickets] = await Promise.all([
      prisma.ticket.count({ where }),
      prisma.ticket.findMany({
        where,
        include: {
          ward: { select: { id: true, code: true, name: true } },
          department: { select: { id: true, name: true, label: true } },
          reviewedBy: { select: { id: true, name: true, role: true } },
          media: { where: { kind: 'REPORT' }, take: 2, orderBy: { createdAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    sendSuccess(
      res,
      tickets.map((t) => serializeTicket(t, req.auth!.role)),
      200,
      { page, limit, total, totalPages: Math.ceil(total / limit) },
    );
  }),
);

// Citizen "support instead" / upvote an existing nearby ticket
reportsRouter.post(
  '/:ticketId/support',
  authenticate,
  rbac([Role.CITIZEN, Role.WARD_OFFICER, Role.ADMIN]),
  validate({ body: supportSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await prisma.ticket.findUnique({ where: { id: String(req.params.ticketId) } });
    if (!ticket) throw Errors.notFound('Ticket not found');

    const alreadySupported = await prisma.report.findFirst({
      where: { ticketId: ticket.id, reporterId: req.auth!.userId },
    });
    if (alreadySupported) {
      throw Errors.conflict('You have already reported or supported this issue');
    }

    const weights = await getSetting<SeverityWeights>('severityWeights', DEFAULT_SEVERITY_WEIGHTS);
    const newCount = ticket.reportCount + 1;
    const sev = computeSeverity({
      subType: ticket.subType,
      reportCount: newCount,
      nearestSensitiveDistM: ticket.nearestSensitiveDistM,
      aiConfidence: ticket.aiConfidence,
      ageHours: (Date.now() - ticket.createdAt.getTime()) / 3_600_000,
      isSuspectedLeak: ticket.isSuspectedLeak,
      rainfallFlag: ticket.rainfallFlag,
      weights,
    });
    const newLabel = scoreToLabel(sev.score, weights.thresholds) as SeverityLabel;
    const policy = await getSlaPolicyFor(ticket.category as Category, newLabel);
    const newResolveDueAt = recalculateDueAt(
      ticket.createdAt,
      ticket.resolveDueAt,
      policy.resolveMinutes,
      ticket.slaPausedTotalMs,
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.report.create({
        data: {
          ticketId: ticket.id,
          reporterId: req.auth!.userId,
          description: req.body.comment?.trim() || 'Supported existing civic issue report.',
          lat: ticket.lat,
          lng: ticket.lng,
          address: ticket.address,
          photos: [],
          isSupportUpvote: true,
        },
      });
      return tx.ticket.update({
        where: { id: ticket.id },
        data: {
          reportCount: newCount,
          severityScore: sev.score,
          severityLabel: newLabel,
          resolveDueAt: newResolveDueAt,
        },
      });
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'ISSUE_SUPPORTED',
      fromStatus: ticket.status as TicketStatus,
      toStatus: ticket.status as TicketStatus,
      meta: { reportCount: newCount, severityScore: sev.score, severityLabel: newLabel },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
      reportCount: updated.reportCount,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role), 201);
  }),
);
