import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Category, Role, SeverityLabel } from '@civicpulse/types';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import { writeAuditLog } from '../../services/audit';
import { clearSettingCache } from '../../services/settings';
import { runSlaWatcherTick } from '../../jobs/slaWatcher';
import { asyncHandler } from '../../utils/async-handler';
import { Errors } from '../../utils/errors';
import { parsePagination, sendSuccess } from '../../utils/response';

const createUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(150),
  phone: z.string().min(8).max(20).optional(),
  password: z.string().min(8).max(128),
  role: z.nativeEnum(Role),
  departmentId: z.string().optional().nullable(),
  wardId: z.string().optional().nullable(),
  contractorId: z.string().optional().nullable(),
});

const updateUserSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  isActive: z.boolean().optional(),
  wardId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  contractorId: z.string().optional().nullable(),
});

const createWardSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(100),
});

const createContractorSchema = z.object({
  firmName: z.string().min(2).max(150),
  departmentIds: z.array(z.string()).default([]),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().max(25).optional(),
  address: z.string().max(250).optional(),
});

const slaPolicySchema = z.object({
  category: z.nativeEnum(Category),
  severityLabel: z.nativeEnum(SeverityLabel),
  reviewMinutes: z.number().int().min(5).max(10080),
  resolveMinutes: z.number().int().min(15).max(43200),
});

const settingSchema = z.object({
  value: z.unknown(),
});

export const adminRouter = Router();

// Lookup list for staff assignment dropdowns (Ward Officer, Engineer, Dept Head, Admin)
adminRouter.get(
  '/staff-directory',
  authenticate,
  rbac([Role.WARD_OFFICER, Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN, Role.CONTRACTOR]),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const crew = await prisma.user.findMany({
      where: {
        role: { in: [Role.FIELD_CREW, Role.ENGINEER] },
        isActive: true,
        ...(auth.role === Role.CONTRACTOR && auth.contractorId
          ? { contractorId: auth.contractorId }
          : {}),
      },
      select: {
        id: true,
        name: true,
        role: true,
        wardId: true,
        departmentId: true,
        contractorId: true,
      },
      orderBy: { name: 'asc' },
    });

    const contractors =
      auth.role === Role.CONTRACTOR
        ? []
        : await prisma.contractor.findMany({
            where: { isActive: true },
            select: { id: true, firmName: true, rating: true, departmentIds: true },
            orderBy: { firmName: 'asc' },
          });

    sendSuccess(res, { crew, contractors });
  }),
);

// Contractor owners can add their own FIELD_CREW sub-users (per M1 requirement)
adminRouter.post(
  '/contractor/crew',
  authenticate,
  rbac([Role.CONTRACTOR, Role.ADMIN]),
  validate({
    body: z.object({
      name: z.string().min(2).max(100),
      email: z.string().email().max(150),
      phone: z.string().min(8).max(20).optional(),
      password: z.string().min(8).max(128),
      contractorId: z.string().optional(),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const targetContractorId =
      auth.role === Role.CONTRACTOR ? auth.contractorId : req.body.contractorId;
    if (!targetContractorId) {
      throw Errors.badRequest('Contractor firm ID is required');
    }
    const existing = await prisma.user.findUnique({
      where: { email: req.body.email.toLowerCase() },
    });
    if (existing) throw Errors.conflict('Email already registered');

    const passwordHash = await bcrypt.hash(req.body.password, env.BCRYPT_ROUNDS);
    const created = await prisma.user.create({
      data: {
        name: req.body.name,
        email: req.body.email.toLowerCase(),
        phone: req.body.phone ?? null,
        passwordHash,
        role: Role.FIELD_CREW,
        contractorId: targetContractorId,
        supervisorId: auth.userId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        contractorId: true,
        isActive: true,
      },
    });
    await writeAuditLog({
      actorId: auth.userId,
      action: 'CONTRACTOR_CREW_CREATED',
      meta: { crewId: created.id, contractorId: targetContractorId },
    });
    sendSuccess(res, created, 201);
  }),
);

// Everything below is STRICTLY ADMIN-only
adminRouter.use(authenticate, rbac([Role.ADMIN]));

adminRouter.get(
  '/users',
  asyncHandler(async (req: Request, res: Response) => {
    const roleFilter = req.query.role as Role | undefined;
    const users = await prisma.user.findMany({
      where: roleFilter && Object.values(Role).includes(roleFilter) ? { role: roleFilter } : {},
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        trustScore: true,
        wardId: true,
        departmentId: true,
        contractorId: true,
        createdAt: true,
        ward: { select: { code: true, name: true } },
        department: { select: { name: true, label: true } },
        contractor: { select: { firmName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    sendSuccess(res, users);
  }),
);

adminRouter.post(
  '/users',
  validate({ body: createUserSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const email = req.body.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw Errors.conflict('A user with this email already exists');

    const passwordHash = await bcrypt.hash(req.body.password, env.BCRYPT_ROUNDS);
    const created = await prisma.user.create({
      data: {
        name: req.body.name.trim(),
        email,
        phone: req.body.phone?.trim() || null,
        passwordHash,
        role: req.body.role,
        departmentId: req.body.departmentId ?? null,
        wardId: req.body.wardId ?? null,
        contractorId: req.body.contractorId ?? null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        wardId: true,
        departmentId: true,
        contractorId: true,
        isActive: true,
        createdAt: true,
      },
    });

    await writeAuditLog({
      actorId: req.auth!.userId,
      action: 'ADMIN_USER_CREATED',
      meta: { createdUserId: created.id, role: created.role, email: created.email },
    });

    sendSuccess(res, created, 201);
  }),
);

adminRouter.patch(
  '/users/:id',
  validate({ body: updateUserSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const updated = await prisma.user.update({
      where: { id: String(req.params.id) },
      data: req.body,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        wardId: true,
        departmentId: true,
        contractorId: true,
      },
    });
    await writeAuditLog({
      actorId: req.auth!.userId,
      action: 'ADMIN_USER_UPDATED',
      meta: { targetUserId: updated.id, changes: req.body },
    });
    sendSuccess(res, updated);
  }),
);

adminRouter.get(
  '/departments',
  asyncHandler(async (_req: Request, res: Response) => {
    const depts = await prisma.department.findMany({ orderBy: { name: 'asc' } });
    sendSuccess(res, depts);
  }),
);

adminRouter.get(
  '/wards',
  asyncHandler(async (_req: Request, res: Response) => {
    const wards = await prisma.ward.findMany({
      include: { _count: { select: { tickets: true, users: true } } },
      orderBy: { code: 'asc' },
    });
    sendSuccess(res, wards);
  }),
);

adminRouter.post(
  '/wards',
  validate({ body: createWardSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const ward = await prisma.ward.create({ data: req.body });
    sendSuccess(res, ward, 201);
  }),
);

adminRouter.get(
  '/contractors',
  asyncHandler(async (_req: Request, res: Response) => {
    const contractors = await prisma.contractor.findMany({
      include: { _count: { select: { tickets: true, users: true } } },
      orderBy: { firmName: 'asc' },
    });
    sendSuccess(res, contractors);
  }),
);

adminRouter.post(
  '/contractors',
  validate({ body: createContractorSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const created = await prisma.contractor.create({ data: req.body });
    sendSuccess(res, created, 201);
  }),
);

adminRouter.get(
  '/sla-policies',
  asyncHandler(async (_req: Request, res: Response) => {
    const policies = await prisma.slaPolicy.findMany({
      orderBy: [{ category: 'asc' }, { severityLabel: 'asc' }],
    });
    sendSuccess(res, policies);
  }),
);

adminRouter.put(
  '/sla-policies',
  validate({ body: slaPolicySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const { category, severityLabel, reviewMinutes, resolveMinutes } = req.body;
    const saved = await prisma.slaPolicy.upsert({
      where: { category_severityLabel: { category, severityLabel } },
      update: { reviewMinutes, resolveMinutes },
      create: { category, severityLabel, reviewMinutes, resolveMinutes },
    });
    await writeAuditLog({
      actorId: req.auth!.userId,
      action: 'SLA_POLICY_UPDATED',
      meta: req.body,
    });
    sendSuccess(res, saved);
  }),
);

adminRouter.get(
  '/settings',
  asyncHandler(async (_req: Request, res: Response) => {
    const settings = await prisma.setting.findMany({ orderBy: { key: 'asc' } });
    sendSuccess(res, settings);
  }),
);

adminRouter.put(
  '/settings/:key',
  validate({ body: settingSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const key = String(req.params.key);
    const saved = await prisma.setting.upsert({
      where: { key },
      update: { value: req.body.value as object },
      create: { key, value: req.body.value as object },
    });
    clearSettingCache(key);
    await writeAuditLog({
      actorId: req.auth!.userId,
      action: 'SETTING_UPDATED',
      meta: { key, value: req.body.value },
    });
    sendSuccess(res, saved);
  }),
);

adminRouter.get(
  '/audit',
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const action = (req.query.action as string | undefined)?.trim();
    const where = action ? { action: { contains: action, mode: 'insensitive' as const } } : {};
    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: {
          actor: { select: { id: true, name: true, role: true, email: true } },
          ticket: { select: { id: true, ticketNo: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);
    sendSuccess(res, logs, 200, { page, limit, total, totalPages: Math.ceil(total / limit) });
  }),
);

// Demo helper (prompt.md "Demo readiness"): simulate SLA breach & run slaWatcher tick immediately
adminRouter.post(
  '/tickets/:id/simulate-breach',
  asyncHandler(async (req: Request, res: Response) => {
    const ticket = await prisma.ticket.findUnique({ where: { id: String(req.params.id) } });
    if (!ticket) throw Errors.notFound('Ticket not found');
    const past = new Date(Date.now() - 60 * 60 * 1000);
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        resolveDueAt: past,
        resolveWarnStage: 90,
      },
    });
    const tick = await runSlaWatcherTick();
    await writeAuditLog({
      ticketId: ticket.id,
      actorId: req.auth!.userId,
      action: 'DEMO_SLA_BREACH_SIMULATED',
      meta: tick,
    });
    sendSuccess(res, { simulated: true, watcherResult: tick });
  }),
);
