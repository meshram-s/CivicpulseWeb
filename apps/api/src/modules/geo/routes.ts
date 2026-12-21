import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { Category, OPEN_TICKET_STATUSES, Role } from '@civicpulse/types';
import { prisma } from '../../lib/prisma';
import { authenticate, optionalAuthenticate } from '../../middleware/auth';
import { rbac } from '../../middleware/rbac';
import { buildTicketScopeWhere } from '../../middleware/scope';
import { validate } from '../../middleware/validate';
import { defaultCategorizer } from '../../services/categorizer';
import { haversineDistanceMeters } from '../../utils/geo';
import { asyncHandler } from '../../utils/async-handler';
import { sendSuccess } from '../../utils/response';

const suggestSchema = z.object({
  description: z.string().min(2).max(400),
  title: z.string().max(120).optional(),
});

export const geoRouter = Router();

// Public/Citizen-aware nearby open tickets (for duplicate suggestion sheet)
geoRouter.get(
  '/nearby',
  optionalAuthenticate,
  asyncHandler(async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusM = Math.min(2000, Math.max(20, Number(req.query.radiusM ?? 150)));
    const category = req.query.category as Category | undefined;

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      sendSuccess(res, []);
      return;
    }

    const degPad = radiusM / 111000 + 0.005;
    const candidates = await prisma.ticket.findMany({
      where: {
        masterTicketId: null,
        status: { in: OPEN_TICKET_STATUSES },
        lat: { gte: lat - degPad, lte: lat + degPad },
        lng: { gte: lng - degPad, lte: lng + degPad },
        ...(category && Object.values(Category).includes(category) ? { category } : {}),
      },
      select: {
        id: true,
        ticketNo: true,
        title: true,
        category: true,
        status: true,
        severityLabel: true,
        reportCount: true,
        address: true,
        lat: true,
        lng: true,
        createdAt: true,
      },
      take: 50,
    });

    const nearby = candidates
      .map((t) => ({
        ...t,
        distanceM: Math.round(haversineDistanceMeters({ lat, lng }, { lat: t.lat, lng: t.lng })),
      }))
      .filter((t) => t.distanceM <= radiusM)
      .sort((a, b) => a.distanceM - b.distanceM);

    sendSuccess(res, nearby);
  }),
);

// Auto-suggest category while citizen types
geoRouter.post(
  '/suggest-category',
  optionalAuthenticate,
  validate({ body: suggestSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await defaultCategorizer.categorize({
      description: req.body.description,
      title: req.body.title,
    });
    sendSuccess(res, result);
  }),
);

geoRouter.get(
  '/heatmap',
  authenticate,
  rbac([Role.WARD_OFFICER, Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: {
        AND: [scopeWhere, { masterTicketId: null }],
      },
      select: { lat: true, lng: true, severityScore: true, category: true, status: true },
      take: 500,
    });

    // Returns [lat, lng, intensity] tuples formatted for leaflet.heat (geo.ts convention)
    const points = tickets.map((t) => ({
      lat: t.lat,
      lng: t.lng,
      intensity: Math.max(0.2, Math.min(1.0, t.severityScore / 100)),
      category: t.category,
      status: t.status,
    }));

    sendSuccess(res, points);
  }),
);

geoRouter.get(
  '/clusters',
  authenticate,
  rbac([Role.WARD_OFFICER, Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN]),
  asyncHandler(async (req: Request, res: Response) => {
    const scopeWhere = buildTicketScopeWhere(req.auth!);
    const tickets = await prisma.ticket.findMany({
      where: { AND: [scopeWhere, { masterTicketId: null }] },
      select: {
        id: true,
        ticketNo: true,
        title: true,
        category: true,
        status: true,
        severityLabel: true,
        severityScore: true,
        reportCount: true,
        lat: true,
        lng: true,
        address: true,
        isSuspectedLeak: true,
        resolveDueAt: true,
        reviewDueAt: true,
        reviewedAt: true,
      },
      take: 300,
    });
    sendSuccess(res, tickets);
  }),
);

geoRouter.get(
  '/wards',
  optionalAuthenticate,
  asyncHandler(async (_req: Request, res: Response) => {
    const wards = await prisma.ward.findMany({
      select: { id: true, code: true, name: true, wardOfficerId: true },
      orderBy: { code: 'asc' },
    });
    sendSuccess(res, wards);
  }),
);

geoRouter.get(
  '/sensitive-places',
  authenticate,
  rbac([Role.WARD_OFFICER, Role.ENGINEER, Role.DEPT_HEAD, Role.ADMIN]),
  asyncHandler(async (_req: Request, res: Response) => {
    const places = await prisma.sensitivePlace.findMany({
      select: { id: true, name: true, type: true, lat: true, lng: true },
      orderBy: { name: 'asc' },
    });
    sendSuccess(res, places);
  }),
);
