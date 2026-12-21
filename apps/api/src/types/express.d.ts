import { Request } from 'express';
import { Role } from '@civicpulse/types';

export interface AuthContext {
  userId: string;
  email: string;
  role: Role;
  name: string;
  wardId: string | null;
  departmentId: string | null;
  contractorId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      requestId?: string;
    }
  }
}

export function getAuth(req: Request): AuthContext | undefined {
  return req.auth;
}
