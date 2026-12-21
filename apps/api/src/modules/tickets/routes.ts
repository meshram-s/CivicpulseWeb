import { Router, Request, Response } from 'express';
import { z } from 'zod';
import {
  AssignmentStatus,
  Category,
  MediaKind,
  Role,
  SeverityLabel,
  TicketStatus,
  VerificationOutcome,
} from '@civicpulse/types';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { buildTicketScopeWhere, canAccessTicket } from '../../middleware/scope';
import { imageUpload, validateMagicBytes } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import { assertTransition } from '../../services/ticketStateMachine';
import { recalculateDueAt } from '../../services/sla';
import { getSlaPolicyFor, setTicketPointGeometry } from '../../services/ticketPipeline';
import { checkGeofence } from '../../services/geofence';
import { storageService } from '../../services/storage';
import { serializeTicket } from '../../services/ticketSerializer';
import { escalateTicket } from '../../services/escalation';
import { writeAuditLog } from '../../services/audit';
import { notifyUser } from '../../services/notifier';
import { emitTicketUpdated } from '../../sockets';
import { REOPEN_WINDOW_DAYS } from '../../config/sla.config';
import { asyncHandler } from '../../utils/async-handler';
import { Errors } from '../../utils/errors';
import { parsePagination, sendSuccess } from '../../utils/response';

const TICKET_LIST_INCLUDE = {
  ward: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, name: true, label: true } },
  reviewedBy: { select: { id: true, name: true, role: true } },
  assignedTo: { select: { id: true, name: true, role: true } },
  assignedContractor: { select: { id: true, firmName: true, rating: true } },
  media: { take: 4, orderBy: { createdAt: 'desc' as const } },
};

const TICKET_DETAIL_INCLUDE = {
  ...TICKET_LIST_INCLUDE,
  media: { orderBy: { createdAt: 'asc' as const } },
  reports: {
    include: {
      reporter: { select: { id: true, name: true, email: true, phone: true } },
    },
    orderBy: { createdAt: 'asc' as const },
  },
  assignments: {
    include: {
      assignee: { select: { id: true, name: true, role: true } },
      contractor: { select: { id: true, firmName: true, rating: true } },
      assignedBy: { select: { id: true, name: true, role: true } },
    },
    orderBy: { createdAt: 'desc' as const },
  },
  escalations: {
    include: {
      fromUser: { select: { id: true, name: true, role: true } },
      toUser: { select: { id: true, name: true, role: true } },
    },
    orderBy: { createdAt: 'desc' as const },
  },
  verifications: {
    include: {
      citizen: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' as const },
  },
  detections: { orderBy: { detectedAt: 'desc' as const }, take: 10 },
};

const reviewSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']).default('APPROVE'),
  reason: z.string().max(300).optional(),
});

const categorySchema = z.object({
  category: z.nativeEnum(Category),
  subType: z.string().max(60).optional(),
  reason: z.string().min(3).max(300).optional(),
});

const severitySchema = z.object({
  severityLabel: z.nativeEnum(SeverityLabel),
  severityScore: z.number().int().min(0).max(100).optional(),
  reason: z.string().min(3).max(300),
});

const statusSchema = z.object({
  status: z.nativeEnum(TicketStatus),
  reason: z.string().max(300).optional(),
});

const holdSchema = z.object({
  action: z.enum(['HOLD', 'RESUME']).default('HOLD'),
  reason: z.string().min(3).max(300).optional(),
});

const mergeSchema = z.object({
  masterTicketId: z.string().min(1),
  reason: z.string().max(300).optional(),
});

const escalateSchema = z.object({
  reason: z.string().min(3).max(300),
});

const assignSchema = z.object({
  assigneeId: z.string().optional(),
  contractorId: z.string().optional(),
  dueAt: z.string().datetime().optional(),
  note: z.string().max(300).optional(),
});

const estimateSchema = z.object({
  estimateCost: z.number().nonnegative(),
  estimateMaterials: z.string().min(2).max(500),
  estimateHours: z.number().positive(),
});

const approveRejectWorkSchema = z.object({
  comment: z.string().max(400).optional(),
});

const verifySchema = z.object({
  outcome: z.nativeEnum(VerificationOutcome),
  comment: z.string().max(400).optional(),
});

const mediaUploadSchema = z.object({
  kind: z.nativeEnum(MediaKind).default(MediaKind.BEFORE),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  overrideNote: z.string().max(300).optional(),
});

const ALL_VIEW_ROLES = [
  Role.CITIZEN,
  Role.WARD_OFFICER,
  Role.ENGINEER,
  Role.DEPT_HEAD,
  Role.FIELD_CREW,
  Role.CONTRACTOR,
  Role.ADMIN,
];

const TRIAGE_ROLES = [Role.WARD_OFFICER, Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN];
const WORK_ROLES = [Role.FIELD_CREW, Role.CONTRACTOR];

export const ticketsRouter = Router();

ticketsRouter.get(
  '/',
  authenticate,
  rbac(ALL_VIEW_ROLES),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const scopeWhere = buildTicketScopeWhere(auth);

    const status = req.query.status as TicketStatus | undefined;
    const category = req.query.category as Category | undefined;
    const severity = req.query.severity as SeverityLabel | undefined;
    const wardId = req.query.wardId as string | undefined;
    const departmentId = req.query.departmentId as string | undefined;
    const unreviewed = req.query.unreviewed === 'true';
    const escalated = req.query.escalated === 'true';
    const search = (req.query.q as string | undefined)?.trim();

    const where = {
      AND: [
        scopeWhere,
        { masterTicketId: null },
        status && Object.values(TicketStatus).includes(status) ? { status } : {},
        category && Object.values(Category).includes(category) ? { category } : {},
        severity && Object.values(SeverityLabel).includes(severity)
          ? { severityLabel: severity }
          : {},
        wardId && auth.role === Role.ADMIN ? { wardId } : {},
        departmentId && auth.role === Role.ADMIN ? { departmentId } : {},
        unreviewed ? { reviewedAt: null } : {},
        escalated ? { escalationLevel: { gt: 0 } } : {},
        search
          ? {
              OR: [
                { ticketNo: { contains: search, mode: 'insensitive' as const } },
                { title: { contains: search, mode: 'insensitive' as const } },
                { address: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {},
      ],
    };

    const sortParam = (req.query.sort as string) || 'triage';
    const orderBy =
      sortParam === 'newest'
        ? [{ createdAt: 'desc' as const }]
        : sortParam === 'due'
          ? [{ resolveDueAt: 'asc' as const }]
          : [{ severityScore: 'desc' as const }, { reviewDueAt: 'asc' as const }];

    const [total, tickets] = await Promise.all([
      prisma.ticket.count({ where }),
      prisma.ticket.findMany({
        where,
        include: TICKET_LIST_INCLUDE,
        orderBy,
        skip,
        take: limit,
      }),
    ]);

    sendSuccess(
      res,
      tickets.map((t) => serializeTicket(t, auth.role)),
      200,
      { page, limit, total, totalPages: Math.ceil(total / limit) },
    );
  }),
);

// Helper to load ticket and enforce row-level scope
async function loadScopedTicket(req: Request, ticketId: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: TICKET_DETAIL_INCLUDE,
  });
  if (!ticket) throw Errors.notFound('Ticket not found');
  if (!canAccessTicket(req.auth!, ticket)) {
    throw Errors.forbidden('You do not have access to this ticket');
  }
  return ticket;
}

ticketsRouter.get(
  '/:id',
  authenticate,
  rbac(ALL_VIEW_ROLES),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    sendSuccess(res, serializeTicket(ticket, req.auth!.role));
  }),
);

ticketsRouter.get(
  '/:id/timeline',
  authenticate,
  rbac(ALL_VIEW_ROLES),
  asyncHandler(async (req: Request, res: Response) => {
    await loadScopedTicket(req, String(req.params.id));
    const logs = await prisma.auditLog.findMany({
      where: { ticketId: String(req.params.id) },
      include: { actor: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: 'asc' },
    });
    sendSuccess(res, logs);
  }),
);

ticketsRouter.patch(
  '/:id/review',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: reviewSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const isReject = req.body.action === 'REJECT';
    if (isReject && !req.body.reason?.trim()) {
      throw Errors.badRequest('Rejection reason is required');
    }
    const targetStatus = isReject ? TicketStatus.REJECTED : TicketStatus.VERIFIED;
    assertTransition(ticket.status as TicketStatus, targetStatus);

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: targetStatus,
        reviewedAt: new Date(),
        reviewedById: req.auth!.userId,
        ...(isReject ? { rejectionReason: req.body.reason } : {}),
      },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: isReject ? 'TICKET_REJECTED' : 'TICKET_REVIEWED_VERIFIED',
      fromStatus: ticket.status as TicketStatus,
      toStatus: targetStatus,
      meta: { reason: req.body.reason },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.patch(
  '/:id/category',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: categorySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const department = await prisma.department.findUnique({ where: { name: req.body.category } });

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        category: req.body.category,
        subType: req.body.subType ?? ticket.subType,
        departmentId: department?.id ?? ticket.departmentId,
        needsManualCategory: false,
      },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'CATEGORY_UPDATED',
      meta: {
        fromCategory: ticket.category,
        toCategory: req.body.category,
        reason: req.body.reason,
      },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.patch(
  '/:id/severity',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: severitySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const scoreMap: Record<SeverityLabel, number> = {
      [SeverityLabel.CRITICAL]: 85,
      [SeverityLabel.HIGH]: 62,
      [SeverityLabel.MEDIUM]: 38,
      [SeverityLabel.LOW]: 15,
    };
    const newLabel = req.body.severityLabel as SeverityLabel;
    const newScore = req.body.severityScore ?? scoreMap[newLabel];

    const policy = await getSlaPolicyFor(ticket.category as Category, newLabel);
    const newResolveDueAt = recalculateDueAt(
      ticket.createdAt,
      ticket.resolveDueAt,
      policy.resolveMinutes,
      ticket.slaPausedTotalMs,
    );
    const newReviewDueAt = recalculateDueAt(
      ticket.createdAt,
      ticket.reviewDueAt,
      policy.reviewMinutes,
      ticket.slaPausedTotalMs,
    );

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        severityLabel: newLabel,
        severityScore: newScore,
        severityOverrideReason: req.body.reason,
        resolveDueAt: newResolveDueAt,
        reviewDueAt: newReviewDueAt,
      },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'SEVERITY_OVERRIDDEN',
      meta: {
        from: ticket.severityLabel,
        to: newLabel,
        score: newScore,
        reason: req.body.reason,
      },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.patch(
  '/:id/status',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: statusSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const toStatus = req.body.status as TicketStatus;
    assertTransition(ticket.status as TicketStatus, toStatus);

    if (toStatus === TicketStatus.ON_HOLD && !req.body.reason?.trim()) {
      throw Errors.badRequest('A reason is mandatory when putting a ticket ON_HOLD');
    }
    if (toStatus === TicketStatus.REJECTED && !req.body.reason?.trim()) {
      throw Errors.badRequest('A reason is mandatory when rejecting a ticket');
    }

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: toStatus,
        ...(toStatus === TicketStatus.ON_HOLD
          ? { slaPausedAt: new Date(), onHoldReason: req.body.reason }
          : {}),
        ...(ticket.status === TicketStatus.ON_HOLD && toStatus !== TicketStatus.ON_HOLD
          ? {
              slaPausedTotalMs:
                ticket.slaPausedTotalMs +
                (ticket.slaPausedAt ? Math.max(0, Date.now() - ticket.slaPausedAt.getTime()) : 0),
              slaPausedAt: null,
              onHoldReason: null,
            }
          : {}),
        ...(toStatus === TicketStatus.REJECTED ? { rejectionReason: req.body.reason } : {}),
        ...(toStatus === TicketStatus.CLOSED ? { closedAt: new Date() } : {}),
      },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'STATUS_CHANGED',
      fromStatus: ticket.status as TicketStatus,
      toStatus,
      meta: { reason: req.body.reason },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.post(
  '/:id/hold',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: holdSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const isHold = req.body.action === 'HOLD';

    if (isHold) {
      if (!req.body.reason?.trim()) {
        throw Errors.badRequest('Reason is mandatory to pause SLA with ON_HOLD');
      }
      assertTransition(ticket.status as TicketStatus, TicketStatus.ON_HOLD);
      const updated = await prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          status: TicketStatus.ON_HOLD,
          slaPausedAt: new Date(),
          onHoldReason: req.body.reason,
        },
        include: TICKET_DETAIL_INCLUDE,
      });
      await writeAuditLog({
        ticketId: ticket.id,
        actorId: req.auth!.userId,
        action: 'SLA_PAUSED_ON_HOLD',
        fromStatus: ticket.status as TicketStatus,
        toStatus: TicketStatus.ON_HOLD,
        meta: { reason: req.body.reason },
      });
      emitTicketUpdated({
        id: updated.id,
        ticketNo: updated.ticketNo,
        status: updated.status,
        wardId: updated.wardId,
        departmentId: updated.departmentId,
      });
      sendSuccess(res, serializeTicket(updated, req.auth!.role));
      return;
    }

    if (ticket.status !== TicketStatus.ON_HOLD) {
      throw Errors.conflict('Ticket is not currently ON_HOLD');
    }
    const pausedMs = ticket.slaPausedAt ? Math.max(0, Date.now() - ticket.slaPausedAt.getTime()) : 0;
    const resumeStatus = ticket.assignedToUserId ? TicketStatus.IN_PROGRESS : TicketStatus.VERIFIED;
    assertTransition(TicketStatus.ON_HOLD, resumeStatus);

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: resumeStatus,
        slaPausedTotalMs: ticket.slaPausedTotalMs + pausedMs,
        slaPausedAt: null,
        onHoldReason: null,
      },
      include: TICKET_DETAIL_INCLUDE,
    });
    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'SLA_RESUMED',
      fromStatus: TicketStatus.ON_HOLD,
      toStatus: resumeStatus,
      meta: { pausedMsAdded: pausedMs },
    });
    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });
    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.post(
  '/:id/merge',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: mergeSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    if (ticket.id === req.body.masterTicketId) {
      throw Errors.badRequest('Cannot merge a ticket into itself');
    }
    const master = await prisma.ticket.findUnique({ where: { id: req.body.masterTicketId } });
    if (!master) throw Errors.notFound('Master ticket not found');
    assertTransition(ticket.status as TicketStatus, TicketStatus.MERGED);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticket.update({
        where: { id: master.id },
        data: { reportCount: { increment: ticket.reportCount } },
      });
      await tx.report.updateMany({
        where: { ticketId: ticket.id },
        data: { ticketId: master.id },
      });
      return tx.ticket.update({
        where: { id: ticket.id },
        data: { status: TicketStatus.MERGED, masterTicketId: master.id },
        include: TICKET_DETAIL_INCLUDE,
      });
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'TICKET_MERGED',
      fromStatus: ticket.status as TicketStatus,
      toStatus: TicketStatus.MERGED,
      meta: { masterTicketId: master.id, masterTicketNo: master.ticketNo, reason: req.body.reason },
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.post(
  '/:id/escalate',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: escalateSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const result = await escalateTicket({
      ticketId: ticket.id,
      kind: 'MANUAL',
      reason: req.body.reason,
      actorId: req.auth!.userId,
    });
    sendSuccess(res, result);
  }),
);

ticketsRouter.post(
  '/:id/assign',
  authenticate,
  rbac(TRIAGE_ROLES),
  validate({ body: assignSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const { assigneeId, contractorId, dueAt, note } = req.body;
    if (!assigneeId && !contractorId) {
      throw Errors.badRequest('Either assigneeId (Field Crew/Engineer) or contractorId is required');
    }

    assertTransition(ticket.status as TicketStatus, TicketStatus.ASSIGNED);

    const parsedDue = dueAt ? new Date(dueAt) : ticket.resolveDueAt;
    const workOrderId = contractorId ? `WO-${ticket.ticketNo.replace('CP-', '')}` : ticket.workOrderId;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.assignment.create({
        data: {
          ticketId: ticket.id,
          assigneeId: assigneeId ?? null,
          contractorId: contractorId ?? null,
          assignedById: req.auth!.userId,
          note: note ?? null,
          dueAt: parsedDue,
          status: AssignmentStatus.PENDING,
        },
      });
      return tx.ticket.update({
        where: { id: ticket.id },
        data: {
          status: TicketStatus.ASSIGNED,
          reviewedAt: ticket.reviewedAt ?? new Date(),
          reviewedById: ticket.reviewedById ?? req.auth!.userId,
          assignedToUserId: assigneeId ?? null,
          assignedContractorId: contractorId ?? null,
          workOrderId,
        },
        include: TICKET_DETAIL_INCLUDE,
      });
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'TICKET_ASSIGNED',
      fromStatus: ticket.status as TicketStatus,
      toStatus: TicketStatus.ASSIGNED,
      meta: { assigneeId, contractorId, note, workOrderId },
    });

    if (assigneeId) {
      await notifyUser({
        userId: assigneeId,
        type: 'ASSIGNMENT_NEW',
        title: `New job assigned: ${ticket.ticketNo}`,
        message: `${ticket.title} at ${ticket.address}`,
        payload: { ticketId: ticket.id, ticketNo: ticket.ticketNo },
      });
    }
    if (contractorId) {
      const contractorUsers = await prisma.user.findMany({
        where: { contractorId, role: Role.CONTRACTOR, isActive: true },
        select: { id: true },
      });
      for (const cu of contractorUsers) {
        await notifyUser({
          userId: cu.id,
          type: 'WORK_ORDER_NEW',
          title: `Work order ${workOrderId}: ${ticket.ticketNo}`,
          message: `${ticket.title} assigned to your firm.`,
          payload: { ticketId: ticket.id, workOrderId },
        });
      }
    }

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.post(
  '/:id/start',
  authenticate,
  rbac([...WORK_ROLES, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    assertTransition(ticket.status as TicketStatus, TicketStatus.IN_PROGRESS);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.assignment.updateMany({
        where: { ticketId: ticket.id, status: { in: [AssignmentStatus.PENDING, AssignmentStatus.ACCEPTED] } },
        data: { status: AssignmentStatus.IN_PROGRESS, acceptedAt: new Date() },
      });
      return tx.ticket.update({
        where: { id: ticket.id },
        data: { status: TicketStatus.IN_PROGRESS },
        include: TICKET_DETAIL_INCLUDE,
      });
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'WORK_STARTED',
      fromStatus: ticket.status as TicketStatus,
      toStatus: TicketStatus.IN_PROGRESS,
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

// Geofenced BEFORE / AFTER photo upload (architecture.md §5.6, rules.md §5)
ticketsRouter.post(
  '/:id/media',
  authenticate,
  rbac([...WORK_ROLES, Role.DEPT_HEAD, Role.ADMIN]),
  imageUpload.single('photo'),
  validate({ body: mediaUploadSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const file = req.file;
    if (!file) throw Errors.badRequest('Photo file is required');

    const detectedMime = validateMagicBytes(file.buffer, 'image');
    if (!detectedMime) {
      throw Errors.badRequest('Uploaded file is not a valid JPEG, PNG, or WebP image');
    }

    const kind = req.body.kind as MediaKind;
    const isCrewEvidence = kind === MediaKind.BEFORE || kind === MediaKind.AFTER;
    let geofencePass: boolean | null = null;
    let distanceM: number | null = null;

    if (isCrewEvidence) {
      const geo = await checkGeofence(ticket.id, ticket.lat, ticket.lng, req.body.lat, req.body.lng);
      geofencePass = geo.passed;
      distanceM = geo.distanceM;
      const canOverride =
        (req.auth!.role === Role.DEPT_HEAD || req.auth!.role === Role.ADMIN) &&
        Boolean(req.body.overrideNote?.trim());

      if (!geo.passed && !canOverride) {
        throw Errors.unprocessable(
          `Upload rejected: you are ${geo.distanceM} m from the ticket site (maximum allowed is ${geo.maxRadiusM} m).`,
          { distanceM: geo.distanceM, maxRadiusM: geo.maxRadiusM },
        );
      }
    }

    const stored = await storageService.storeImage(file.buffer, `evidence-${kind.toLowerCase()}`);
    const media = await prisma.media.create({
      data: {
        ticketId: ticket.id,
        uploadedById: req.auth!.userId,
        kind,
        url: stored.url,
        sha256: stored.sha256,
        lat: req.body.lat,
        lng: req.body.lng,
        distanceM,
        geofencePass,
        overrideNote: req.body.overrideNote ?? null,
      },
    });
    await setTicketPointGeometry('media', media.id, req.body.lat, req.body.lng);

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: `MEDIA_UPLOADED_${kind}`,
      meta: { mediaId: media.id, distanceM, geofencePass, overrideNote: req.body.overrideNote },
    });

    sendSuccess(res, media, 201);
  }),
);

ticketsRouter.post(
  '/:id/resolve',
  authenticate,
  rbac([...WORK_ROLES, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    assertTransition(ticket.status as TicketStatus, TicketStatus.RESOLVED_PENDING_VERIFICATION);

    const beforeCount = ticket.media.filter((m) => m.kind === MediaKind.BEFORE).length;
    const afterCount = ticket.media.filter((m) => m.kind === MediaKind.AFTER).length;
    if (beforeCount < 1 || afterCount < 1) {
      throw Errors.unprocessable(
        'Both BEFORE and AFTER geofenced photos are required before marking resolved.',
        { beforeCount, afterCount },
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.assignment.updateMany({
        where: { ticketId: ticket.id, status: { not: AssignmentStatus.CANCELLED } },
        data: { status: AssignmentStatus.COMPLETED },
      });
      return tx.ticket.update({
        where: { id: ticket.id },
        data: {
          status: TicketStatus.RESOLVED_PENDING_VERIFICATION,
          resolvedAt: new Date(),
        },
        include: TICKET_DETAIL_INCLUDE,
      });
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'SUBMITTED_FOR_VERIFICATION',
      fromStatus: ticket.status as TicketStatus,
      toStatus: TicketStatus.RESOLVED_PENDING_VERIFICATION,
      meta: { beforeCount, afterCount },
    });

    // Notify citizen reporters
    const reporterIds = ticket.reports
      .map((r) => r.reporterId)
      .filter((id): id is string => Boolean(id));
    for (const rid of new Set(reporterIds)) {
      await notifyUser({
        userId: rid,
        type: 'TICKET_RESOLVED',
        title: `Resolved: ${ticket.ticketNo} — please verify`,
        message: 'Work has been completed with proof photos. Confirm or re-open within 7 days.',
        payload: { ticketId: ticket.id, ticketNo: ticket.ticketNo },
      });
    }

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

// Engineer estimate
ticketsRouter.post(
  '/:id/estimate',
  authenticate,
  rbac([Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN]),
  validate({ body: estimateSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        estimateCost: req.body.estimateCost,
        estimateMaterials: req.body.estimateMaterials,
        estimateHours: req.body.estimateHours,
      },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'ESTIMATE_SUBMITTED',
      meta: req.body,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.post(
  '/:id/approve-work',
  authenticate,
  rbac([Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN]),
  validate({ body: approveRejectWorkSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    assertTransition(ticket.status as TicketStatus, TicketStatus.CLOSED);

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: { status: TicketStatus.CLOSED, closedAt: new Date() },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'ENGINEER_APPROVED_WORK',
      fromStatus: ticket.status as TicketStatus,
      toStatus: TicketStatus.CLOSED,
      meta: { comment: req.body.comment },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

ticketsRouter.post(
  '/:id/reject-work',
  authenticate,
  rbac([Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN]),
  validate({ body: approveRejectWorkSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    assertTransition(ticket.status as TicketStatus, TicketStatus.IN_PROGRESS);

    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: { status: TicketStatus.IN_PROGRESS, resolvedAt: null },
      include: TICKET_DETAIL_INCLUDE,
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'ENGINEER_SENT_BACK_FOR_REWORK',
      fromStatus: ticket.status as TicketStatus,
      toStatus: TicketStatus.IN_PROGRESS,
      meta: { comment: req.body.comment },
    });

    if (ticket.assignedToUserId) {
      await notifyUser({
        userId: ticket.assignedToUserId,
        type: 'REWORK_REQUIRED',
        title: `Rework required: ${ticket.ticketNo}`,
        message: req.body.comment || 'Engineer requested rework on submitted proof.',
        payload: { ticketId: ticket.id },
      });
    }

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);

// Citizen verify / re-open (within 7 days)
ticketsRouter.post(
  '/:id/verify',
  authenticate,
  rbac([Role.CITIZEN]),
  validate({ body: verifySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await loadScopedTicket(req, String(req.params.id));
    const outcome = req.body.outcome as VerificationOutcome;
    const targetStatus =
      outcome === VerificationOutcome.CONFIRMED ? TicketStatus.CLOSED : TicketStatus.REOPENED;

    if (outcome === VerificationOutcome.REOPENED && ticket.resolvedAt) {
      const daysSince = (Date.now() - ticket.resolvedAt.getTime()) / (1000 * 60 * 60 * 24);
      if (daysSince > REOPEN_WINDOW_DAYS) {
        throw Errors.unprocessable(
          `Tickets can only be re-opened within ${REOPEN_WINDOW_DAYS} days of resolution.`,
        );
      }
    }

    assertTransition(ticket.status as TicketStatus, targetStatus);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.verification.create({
        data: {
          ticketId: ticket.id,
          citizenId: req.auth!.userId,
          outcome,
          comment: req.body.comment ?? null,
        },
      });
      return tx.ticket.update({
        where: { id: ticket.id },
        data: {
          status: targetStatus,
          ...(targetStatus === TicketStatus.CLOSED
            ? { closedAt: new Date() }
            : {
                resolvedAt: null,
                severityScore: Math.min(100, ticket.severityScore + 15),
                escalationLevel: Math.min(3, ticket.escalationLevel + 1),
              }),
        },
        include: TICKET_DETAIL_INCLUDE,
      });
    });

    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: outcome === VerificationOutcome.CONFIRMED ? 'CITIZEN_CONFIRMED_FIX' : 'CITIZEN_REOPENED',
      fromStatus: ticket.status as TicketStatus,
      toStatus: targetStatus,
      meta: { comment: req.body.comment },
    });

    emitTicketUpdated({
      id: updated.id,
      ticketNo: updated.ticketNo,
      status: updated.status,
      wardId: updated.wardId,
      departmentId: updated.departmentId,
    });

    sendSuccess(res, serializeTicket(updated, req.auth!.role));
  }),
);
