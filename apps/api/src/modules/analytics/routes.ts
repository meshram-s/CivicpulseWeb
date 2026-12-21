import { Router, Request, Response } from 'express';
import { Category, OPEN_TICKET_STATUSES, Role, SeverityLabel, TicketStatus } from '@civicpulse/types';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { buildTicketScopeWhere } from '../../middleware/scope';
import { computeSla } from '../../services/sla';
import { asyncHandler } from '../../utils/async-handler';
import { sendSuccess } from '../../utils/response';

const ANALYTICS_ROLES = [
  Role.ADMIN,
  Role.DEPT_HEAD,
  Role.WARD_OFFICER,
  Role.ENGINEER,
  Role.CONTRACTOR,
];

export const analyticsRouter = Router();

analyticsRouter.use(authenticate, rbac(ANALYTICS_ROLES));

analyticsRouter.get(
  '/overview',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: { AND: [scopeWhere, { masterTicketId: null }] },
      select: {
        id: true,
        status: true,
        category: true,
        severityLabel: true,
        createdAt: true,
        reviewedAt: true,
        reviewDueAt: true,
        resolveDueAt: true,
        slaPausedAt: true,
        slaPausedTotalMs: true,
        resolvedAt: true,
        closedAt: true,
        escalationLevel: true,
        isSuspectedLeak: true,
        isRepeatIssue: true,
      },
      take: 1000,
    });

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setUTCHours(0, 0, 0, 0);

    let openCount = 0;
    let resolvedToday = 0;
    let breachedOpen = 0;
    let atRiskOpen = 0;
    let escalatedCount = 0;
    let reviewHoursSum = 0;
    let reviewCount = 0;
    let resolveHoursSum = 0;
    let resolveCount = 0;
    let resolveWithinSla = 0;
    let repeatIssues = 0;

    const bySeverity: Record<string, number> = {
      CRITICAL: 0,
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
    };
    const byCategory: Record<string, number> = {
      ROADS_PWD: 0,
      SANITATION: 0,
      ELECTRICAL: 0,
      WATER_SUPPLY: 0,
    };

    for (const t of tickets) {
      bySeverity[t.severityLabel] = (bySeverity[t.severityLabel] ?? 0) + 1;
      byCategory[t.category] = (byCategory[t.category] ?? 0) + 1;

      if (t.escalationLevel > 0) escalatedCount++;
      if (t.isRepeatIssue) repeatIssues++;

      const sla = computeSla(t, now);
      if (OPEN_TICKET_STATUSES.includes(t.status as TicketStatus)) {
        openCount++;
        if (sla.slaState === 'BREACHED') breachedOpen++;
        if (sla.slaState === 'AT_RISK') atRiskOpen++;
      }

      if (t.reviewedAt) {
        reviewHoursSum += Math.max(0, (t.reviewedAt.getTime() - t.createdAt.getTime()) / 3_600_000);
        reviewCount++;
      }

      if (t.resolvedAt) {
        if (t.resolvedAt >= todayStart) resolvedToday++;
        const ms = t.resolvedAt.getTime() - t.createdAt.getTime() - (t.slaPausedTotalMs ?? 0);
        resolveHoursSum += Math.max(0, ms / 3_600_000);
        resolveCount++;
        if (!sla.isResolveOverdue) resolveWithinSla++;
      }
    }

    const total = tickets.length;
    const slaCompliancePct =
      resolveCount > 0 ? Math.round((resolveWithinSla / resolveCount) * 100) : 100;

    sendSuccess(res, {
      totalTickets: total,
      openTickets: openCount,
      resolvedToday,
      resolvedTotal: resolveCount,
      breachedOpen,
      atRiskOpen,
      escalatedCount,
      repeatIssues,
      slaCompliancePct,
      avgTimeToReviewHours: reviewCount > 0 ? Number((reviewHoursSum / reviewCount).toFixed(1)) : 0,
      avgTimeToResolveHours:
        resolveCount > 0 ? Number((resolveHoursSum / resolveCount).toFixed(1)) : 0,
      bySeverity: Object.values(SeverityLabel).map((label) => ({
        label,
        count: bySeverity[label] ?? 0,
      })),
      byCategory: Object.values(Category).map((category) => ({
        category,
        count: byCategory[category] ?? 0,
      })),
    });
  }),
);

analyticsRouter.get(
  '/sla',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: { AND: [scopeWhere, { masterTicketId: null }] },
      select: {
        id: true,
        ticketNo: true,
        category: true,
        severityLabel: true,
        status: true,
        createdAt: true,
        reviewedAt: true,
        reviewDueAt: true,
        resolveDueAt: true,
        slaPausedAt: true,
        slaPausedTotalMs: true,
        resolvedAt: true,
        closedAt: true,
        ward: { select: { name: true, code: true } },
        department: { select: { name: true, label: true } },
      },
      take: 1000,
    });

    const now = new Date();
    const bySeverity = Object.values(SeverityLabel).map((sev) => {
      const subset = tickets.filter((t) => t.severityLabel === sev);
      const resolved = subset.filter((t) => t.resolvedAt);
      const onTime = resolved.filter((t) => !computeSla(t, now).isResolveOverdue).length;
      const breachedOpen = subset.filter(
        (t) =>
          OPEN_TICKET_STATUSES.includes(t.status as TicketStatus) &&
          computeSla(t, now).slaState === 'BREACHED',
      ).length;
      return {
        severity: sev,
        total: subset.length,
        resolved: resolved.length,
        breachedOpen,
        compliancePct: resolved.length > 0 ? Math.round((onTime / resolved.length) * 100) : 100,
      };
    });

    sendSuccess(res, { bySeverity });
  }),
);

analyticsRouter.get(
  '/departments',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const departments = await prisma.department.findMany({
      include: {
        tickets: {
          where: { AND: [scopeWhere, { masterTicketId: null }] },
          select: {
            status: true,
            createdAt: true,
            reviewedAt: true,
            reviewDueAt: true,
            resolveDueAt: true,
            slaPausedAt: true,
            slaPausedTotalMs: true,
            resolvedAt: true,
            closedAt: true,
            escalationLevel: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    const now = new Date();
    const data = departments.map((d) => {
      const total = d.tickets.length;
      const open = d.tickets.filter((t) => OPEN_TICKET_STATUSES.includes(t.status as TicketStatus)).length;
      const resolved = d.tickets.filter((t) => t.resolvedAt);
      const onTime = resolved.filter((t) => !computeSla(t, now).isResolveOverdue).length;
      const breachedOpen = d.tickets.filter(
        (t) =>
          OPEN_TICKET_STATUSES.includes(t.status as TicketStatus) &&
          computeSla(t, now).slaState === 'BREACHED',
      ).length;
      const avgResolveHours =
        resolved.length > 0
          ? Number(
              (
                resolved.reduce(
                  (acc, t) =>
                    acc +
                    Math.max(
                      0,
                      (t.resolvedAt!.getTime() - t.createdAt.getTime() - (t.slaPausedTotalMs ?? 0)) /
                        3_600_000,
                    ),
                  0,
                ) / resolved.length
              ).toFixed(1),
            )
          : 0;
      return {
        id: d.id,
        name: d.name,
        label: d.label,
        total,
        open,
        resolved: resolved.length,
        breachedOpen,
        escalated: d.tickets.filter((t) => t.escalationLevel > 0).length,
        avgResolveHours,
        slaCompliancePct: resolved.length > 0 ? Math.round((onTime / resolved.length) * 100) : 100,
      };
    });

    sendSuccess(res, data);
  }),
);

analyticsRouter.get(
  '/wards',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const wards = await prisma.ward.findMany({
      include: {
        tickets: {
          where: { AND: [scopeWhere, { masterTicketId: null }] },
          select: {
            status: true,
            createdAt: true,
            reviewedAt: true,
            reviewDueAt: true,
            resolveDueAt: true,
            slaPausedAt: true,
            slaPausedTotalMs: true,
            resolvedAt: true,
            closedAt: true,
          },
        },
      },
      orderBy: { code: 'asc' },
    });

    const now = new Date();
    const data = wards.map((w) => {
      const resolved = w.tickets.filter((t) => t.resolvedAt);
      const onTime = resolved.filter((t) => !computeSla(t, now).isResolveOverdue).length;
      const open = w.tickets.filter((t) => OPEN_TICKET_STATUSES.includes(t.status as TicketStatus)).length;
      const breachedOpen = w.tickets.filter(
        (t) =>
          OPEN_TICKET_STATUSES.includes(t.status as TicketStatus) &&
          computeSla(t, now).slaState === 'BREACHED',
      ).length;
      return {
        id: w.id,
        code: w.code,
        name: w.name,
        total: w.tickets.length,
        open,
        resolved: resolved.length,
        breachedOpen,
        slaCompliancePct: resolved.length > 0 ? Math.round((onTime / resolved.length) * 100) : 100,
      };
    });

    sendSuccess(res, data);
  }),
);

analyticsRouter.get(
  '/contractors',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = req.auth!;
    const contractors = await prisma.contractor.findMany({
      where: auth.role === Role.CONTRACTOR && auth.contractorId ? { id: auth.contractorId } : {},
      include: {
        tickets: {
          where: { masterTicketId: null },
          select: {
            id: true,
            status: true,
            createdAt: true,
            reviewedAt: true,
            reviewDueAt: true,
            resolveDueAt: true,
            slaPausedAt: true,
            slaPausedTotalMs: true,
            resolvedAt: true,
            closedAt: true,
            isRepeatIssue: true,
          },
        },
      },
    });

    const now = new Date();
    const data = contractors.map((c) => {
      const total = c.tickets.length;
      const completed = c.tickets.filter((t) => t.resolvedAt);
      const onTime = completed.filter((t) => !computeSla(t, now).isResolveOverdue).length;
      const breached = c.tickets.filter((t) => computeSla(t, now).isResolveOverdue).length;
      const repeatCount = c.tickets.filter((t) => t.isRepeatIssue).length;
      const compliancePct =
        completed.length > 0 ? Math.round((onTime / completed.length) * 100) : 100;

      return {
        id: c.id,
        firmName: c.firmName,
        rating: c.rating,
        totalAssigned: total,
        completed: completed.length,
        active: c.tickets.filter((t) => OPEN_TICKET_STATUSES.includes(t.status as TicketStatus)).length,
        slaBreaches: Math.max(c.slaBreaches, breached),
        penaltyAmount: c.penaltyAmount || breached * 2500,
        repeatIssues: repeatCount,
        slaCompliancePct: compliancePct,
      };
    });

    sendSuccess(res, data);
  }),
);

analyticsRouter.get(
  '/trends',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const days = Math.min(90, Math.max(7, Number(req.query.days ?? 14)));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const tickets = await prisma.ticket.findMany({
      where: {
        AND: [scopeWhere, { masterTicketId: null, createdAt: { gte: since } }],
      },
      select: { createdAt: true, resolvedAt: true },
    });

    const buckets = new Map<string, { date: string; created: number; resolved: number }>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      buckets.set(key, { date: key, created: 0, resolved: 0 });
    }

    for (const t of tickets) {
      const ck = t.createdAt.toISOString().slice(0, 10);
      const cb = buckets.get(ck);
      if (cb) cb.created++;
      if (t.resolvedAt) {
        const rk = t.resolvedAt.toISOString().slice(0, 10);
        const rb = buckets.get(rk);
        if (rb) rb.resolved++;
      }
    }

    sendSuccess(res, Array.from(buckets.values()));
  }),
);

analyticsRouter.get(
  '/hotspots',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: { AND: [scopeWhere, { masterTicketId: null }] },
      select: {
        id: true,
        address: true,
        category: true,
        lat: true,
        lng: true,
        reportCount: true,
        severityScore: true,
        isRepeatIssue: true,
        ward: { select: { name: true, code: true } },
      },
      orderBy: [{ reportCount: 'desc' }, { severityScore: 'desc' }],
      take: 500,
    });

    // Bucket by rounded ~110m grid cell to identify hotspots
    const cells = new Map<
      string,
      {
        cellKey: string;
        address: string;
        wardName: string;
        category: string;
        lat: number;
        lng: number;
        ticketCount: number;
        totalReports: number;
        maxSeverity: number;
      }
    >();

    for (const t of tickets) {
      const key = `${t.lat.toFixed(3)},${t.lng.toFixed(3)}`;
      const existing = cells.get(key);
      if (existing) {
        existing.ticketCount++;
        existing.totalReports += t.reportCount;
        existing.maxSeverity = Math.max(existing.maxSeverity, t.severityScore);
      } else {
        cells.set(key, {
          cellKey: key,
          address: t.address,
          wardName: t.ward?.name ?? 'Unknown Ward',
          category: t.category,
          lat: t.lat,
          lng: t.lng,
          ticketCount: 1,
          totalReports: t.reportCount,
          maxSeverity: t.severityScore,
        });
      }
    }

    const hotspots = Array.from(cells.values())
      .sort((a, b) => b.totalReports - a.totalReports || b.ticketCount - a.ticketCount)
      .slice(0, 12);

    sendSuccess(res, hotspots);
  }),
);

analyticsRouter.get(
  '/repeat-issues',
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: { AND: [scopeWhere, { masterTicketId: null, isRepeatIssue: true }] },
      include: {
        ward: { select: { code: true, name: true } },
        assignedContractor: { select: { firmName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    sendSuccess(res, tickets);
  }),
);

analyticsRouter.get(
  '/export',
  rbac([Role.ADMIN, Role.DEPT_HEAD, Role.WARD_OFFICER]),
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: { AND: [scopeWhere, { masterTicketId: null }] },
      include: {
        ward: { select: { code: true, name: true } },
        department: { select: { label: true } },
        assignedContractor: { select: { firmName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'ticketNo',
      'category',
      'subType',
      'severityLabel',
      'severityScore',
      'status',
      'ward',
      'department',
      'reportCount',
      'source',
      'isSuspectedLeak',
      'address',
      'escalationLevel',
      'createdAt',
      'reviewDueAt',
      'resolveDueAt',
      'resolvedAt',
      'contractor',
    ].join(',');

    const lines = tickets.map((t) =>
      [
        t.ticketNo,
        t.category,
        t.subType,
        t.severityLabel,
        t.severityScore,
        t.status,
        t.ward?.name,
        t.department?.label,
        t.reportCount,
        t.source,
        t.isSuspectedLeak,
        t.address,
        t.escalationLevel,
        t.createdAt.toISOString(),
        t.reviewDueAt.toISOString(),
        t.resolveDueAt.toISOString(),
        t.resolvedAt?.toISOString() ?? '',
        t.assignedContractor?.firmName ?? '',
      ]
        .map(esc)
        .join(','),
    );

    const csv = [header, ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="civicpulse-tickets.csv"');
    res.status(200).send(csv);
  }),
);
