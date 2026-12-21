import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@civicpulse/types';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { safeEqual } from '../utils/crypto';
import { Errors } from '../utils/errors';

interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  name: string;
  wardId: string | null;
  departmentId: string | null;
  contractorId: string | null;
  type: 'access';
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(Errors.unauthorized('Missing or malformed Authorization header'));
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return next(Errors.unauthorized('Empty bearer token'));
    }

    // Machine-to-machine token for AI microservice
    if (safeEqual(token, env.AI_SERVICE_TOKEN)) {
      req.auth = {
        userId: 'ai-service-system',
        email: 'ai-service@civicpulse.internal',
        role: Role.AI_SERVICE,
        name: 'CivicPulse AI Detector',
        wardId: null,
        departmentId: null,
        contractorId: null,
      };
      return next();
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    } catch {
      return next(Errors.unauthorized('Invalid or expired access token'));
    }

    if (decoded.type !== 'access' || !decoded.sub) {
      return next(Errors.unauthorized('Invalid token type'));
    }

    // Ensure user is still active in DB
    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        wardId: true,
        departmentId: true,
        contractorId: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return next(Errors.unauthorized('Account is inactive or no longer exists'));
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      role: user.role as Role,
      name: user.name,
      wardId: user.wardId,
      departmentId: user.departmentId,
      contractorId: user.contractorId,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  return authenticate(req, _res, next);
}
