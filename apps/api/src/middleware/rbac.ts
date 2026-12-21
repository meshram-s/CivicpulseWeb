import { NextFunction, Request, Response } from 'express';
import { Role } from '@civicpulse/types';
import { prisma } from '../lib/prisma';
import { Errors } from '../utils/errors';
import { logger } from '../utils/logger';

export function rbac(allowedRoles: Role[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const auth = req.auth;
    if (!auth) {
      return next(Errors.unauthorized());
    }

    if (!allowedRoles.includes(auth.role)) {
      logger.warn(
        {
          userId: auth.userId,
          role: auth.role,
          allowedRoles,
          path: req.originalUrl,
          method: req.method,
        },
        'RBAC access denied',
      );
      try {
        await prisma.auditLog.create({
          data: {
            actorId: auth.role === Role.AI_SERVICE ? null : auth.userId,
            action: 'ACCESS_DENIED',
            meta: {
              role: auth.role,
              allowedRoles,
              path: req.originalUrl,
              method: req.method,
            },
          },
        });
      } catch {
        // Never block 403 response if audit logging fails
      }
      return next(
        Errors.forbidden(`Role ${auth.role} is not permitted to access this resource`),
      );
    }

    next();
  };
}
