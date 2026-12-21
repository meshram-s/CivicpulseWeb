import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { asyncHandler } from '../../utils/async-handler';
import { Errors } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/',
  authenticate,
  asyncHandler(async (req: Request, res: Response) => {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const unreadCount = await prisma.notification.count({
      where: { userId: req.auth!.userId, readAt: null },
    });
    sendSuccess(res, { items: notifications, unreadCount });
  }),
);

notificationsRouter.patch(
  '/:id/read',
  authenticate,
  asyncHandler(async (req: Request, res: Response) => {
    const existing = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
    if (!existing || existing.userId !== req.auth!.userId) {
      throw Errors.notFound('Notification not found');
    }
    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    });
    sendSuccess(res, updated);
  }),
);

notificationsRouter.post(
  '/read-all',
  authenticate,
  asyncHandler(async (req: Request, res: Response) => {
    await prisma.notification.updateMany({
      where: { userId: req.auth!.userId, readAt: null },
      data: { readAt: new Date() },
    });
    sendSuccess(res, { readAll: true });
  }),
);
