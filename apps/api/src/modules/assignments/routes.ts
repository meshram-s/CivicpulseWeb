import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { AssignmentStatus, Role, TicketStatus } from '@civicpulse/types';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import { writeAuditLog } from '../../services/audit';
import { emitTicketUpdated } from '../../sockets';
import { asyncHandler } from '../../utils/async-handler';
import { Errors } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';

const declineSchema = z.object({
  reason: z.string().min(3).max(300),
});

const contractorAssignCrewSchema = z.object({
  assigneeId: z.string().min(1),
});

export const assignmentsRouter = Router();

assignmentsRouter.get(
  '/mine',
  authenticate,
  rbac([Role.FIELD_CREW, Role.CONTRACTOR, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const where =
      auth.role === Role.CONTRACTOR
        ? { contractorId: auth.contractorId ?? '__none__' }
        : auth.role === Role.FIELD_CREW
          ? { assigneeId: auth.userId }
          : {};

    const assignments = await prisma.assignment.findMany({
      where,
      include: {
        ticket: {
          select: {
            id: true,
            ticketNo: true,
            title: true,
            category: true,
            severityLabel: true,
            status: true,
            address: true,
            lat: true,
            lng: true,
            reviewDueAt: true,
            resolveDueAt: true,
            createdAt: true,
            reviewedAt: true,
          },
        },
        assignee: { select: { id: true, name: true, role: true } },
        contractor: { select: { id: true, firmName: true, rating: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    sendSuccess(res, assignments);
  }),
);

assignmentsRouter.post(
  '/:id/accept',
  authenticate,
  rbac([Role.FIELD_CREW, Role.CONTRACTOR, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const assignment = await prisma.assignment.findUnique({
      where: { id: String(req.params.id) },
      include: { ticket: true },
    });
    if (!assignment) throw Errors.notFound('Assignment not found');

    const isOwner =
      auth.role === Role.ADMIN ||
      assignment.assigneeId === auth.userId ||
      (auth.role === Role.CONTRACTOR && assignment.contractorId === auth.contractorId);
    if (!isOwner) throw Errors.forbidden('Not permitted to accept this assignment');

    const updated = await prisma.assignment.update({
      where: { id: assignment.id },
      data: { status: AssignmentStatus.ACCEPTED, acceptedAt: new Date() },
    });

    await writeAuditLog({
      ticketId: assignment.ticketId,
      actorId: auth.userId,
      action: 'ASSIGNMENT_ACCEPTED',
      fromStatus: assignment.ticket.status as TicketStatus,
      toStatus: assignment.ticket.status as TicketStatus,
      meta: { assignmentId: assignment.id },
    });

    emitTicketUpdated({
      id: assignment.ticket.id,
      ticketNo: assignment.ticket.ticketNo,
      status: assignment.ticket.status,
      wardId: assignment.ticket.wardId,
      departmentId: assignment.ticket.departmentId,
    });

    sendSuccess(res, updated);
  }),
);

assignmentsRouter.post(
  '/:id/decline',
  authenticate,
  rbac([Role.FIELD_CREW, Role.CONTRACTOR, Role.ADMIN]),
  validate({ body: declineSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const assignment = await prisma.assignment.findUnique({
      where: { id: String(req.params.id) },
      include: { ticket: true },
    });
    if (!assignment) throw Errors.notFound('Assignment not found');

    const isOwner =
      auth.role === Role.ADMIN ||
      assignment.assigneeId === auth.userId ||
      (auth.role === Role.CONTRACTOR && assignment.contractorId === auth.contractorId);
    if (!isOwner) throw Errors.forbidden('Not permitted to decline this assignment');

    const updated = await prisma.assignment.update({
      where: { id: assignment.id },
      data: { status: AssignmentStatus.DECLINED, declineReason: req.body.reason },
    });

    await writeAuditLog({
      ticketId: assignment.ticketId,
      actorId: auth.userId,
      action: 'ASSIGNMENT_DECLINED',
      fromStatus: assignment.ticket.status as TicketStatus,
      toStatus: assignment.ticket.status as TicketStatus,
      meta: { assignmentId: assignment.id, reason: req.body.reason },
    });

    sendSuccess(res, updated);
  }),
);

// Contractor assigns one of their own crew sub-users to a work order
assignmentsRouter.post(
  '/:id/assign-crew',
  authenticate,
  rbac([Role.CONTRACTOR, Role.ADMIN]),
  validate({ body: contractorAssignCrewSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const assignment = await prisma.assignment.findUnique({
      where: { id: String(req.params.id) },
      include: { ticket: true },
    });
    if (!assignment) throw Errors.notFound('Assignment not found');

    if (auth.role === Role.CONTRACTOR && assignment.contractorId !== auth.contractorId) {
      throw Errors.forbidden('You can only delegate work orders assigned to your firm');
    }

    const crewMember = await prisma.user.findUnique({ where: { id: req.body.assigneeId } });
    if (!crewMember || crewMember.role !== Role.FIELD_CREW) {
      throw Errors.badRequest('Selected user must be an active FIELD_CREW member');
    }
    if (auth.role === Role.CONTRACTOR && crewMember.contractorId !== auth.contractorId) {
      throw Errors.forbidden('Selected crew member does not belong to your contractor firm');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticket.update({
        where: { id: assignment.ticketId },
        data: { assignedToUserId: crewMember.id },
      });
      return tx.assignment.update({
        where: { id: assignment.id },
        data: { assigneeId: crewMember.id, status: AssignmentStatus.ACCEPTED, acceptedAt: new Date() },
      });
    });

    await writeAuditLog({
      ticketId: assignment.ticketId,
      actorId: auth.userId,
      action: 'CONTRACTOR_DELEGATED_CREW',
      meta: { assigneeId: crewMember.id, assigneeName: crewMember.name },
    });

    sendSuccess(res, updated);
  }),
);
