import { Server as HttpServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import { Role } from '@civicpulse/types';
import { corsOrigins, env } from '../config/env';
import { logger } from '../utils/logger';

let io: SocketServer | null = null;

interface SocketTokenPayload {
  sub: string;
  role: Role;
  wardId?: string | null;
  departmentId?: string | null;
  type: 'access';
}

export function initSockets(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: {
      origin: corsOrigins,
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

    if (!token) {
      return next(new Error('Authentication required'));
    }
    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as SocketTokenPayload;
      if (payload.type !== 'access' || !payload.sub) {
        return next(new Error('Invalid socket token'));
      }
      socket.data.user = payload;
      next();
    } catch {
      next(new Error('Invalid or expired socket token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as SocketTokenPayload;
    socket.join(`user:${user.sub}`);
    if (user.wardId) socket.join(`ward:${user.wardId}`);
    if (user.departmentId) socket.join(`dept:${user.departmentId}`);
    if (user.role === Role.ADMIN) socket.join('admin');

    socket.on('ticket:subscribe', (ticketId: string) => {
      if (typeof ticketId === 'string' && ticketId.length > 0 && ticketId.length < 64) {
        socket.join(`ticket:${ticketId}`);
      }
    });

    socket.on('ticket:unsubscribe', (ticketId: string) => {
      if (typeof ticketId === 'string') {
        socket.leave(`ticket:${ticketId}`);
      }
    });

    logger.debug({ userId: user.sub, role: user.role }, 'Socket connected');
  });

  return io;
}

export function getIo(): SocketServer | null {
  return io;
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  io?.to(`user:${userId}`).emit(event, payload);
}

export function emitTicketCreated(payload: {
  id: string;
  ticketNo: string;
  wardId?: string | null;
  departmentId?: string | null;
  category: string;
  severityLabel: string;
}): void {
  if (!io) return;
  io.to('admin').emit('ticket.created', payload);
  if (payload.wardId) io.to(`ward:${payload.wardId}`).emit('ticket.created', payload);
  if (payload.departmentId) io.to(`dept:${payload.departmentId}`).emit('ticket.created', payload);
}

export function emitTicketUpdated(payload: {
  id: string;
  ticketNo: string;
  status: string;
  wardId?: string | null;
  departmentId?: string | null;
  [key: string]: unknown;
}): void {
  if (!io) return;
  io.to('admin').emit('ticket.updated', payload);
  io.to(`ticket:${payload.id}`).emit('ticket.updated', payload);
  if (payload.wardId) io.to(`ward:${payload.wardId}`).emit('ticket.updated', payload);
  if (payload.departmentId) io.to(`dept:${payload.departmentId}`).emit('ticket.updated', payload);
}

export function emitTicketEscalated(payload: {
  ticketId: string;
  ticketNo: string;
  wardId?: string | null;
  departmentId?: string | null;
  level: number;
  escalationId: string;
  reason: string;
}): void {
  if (!io) return;
  io.to('admin').emit('ticket.escalated', payload);
  io.to(`ticket:${payload.ticketId}`).emit('ticket.escalated', payload);
  if (payload.wardId) io.to(`ward:${payload.wardId}`).emit('ticket.escalated', payload);
  if (payload.departmentId) io.to(`dept:${payload.departmentId}`).emit('ticket.escalated', payload);
}

export function emitSlaWarning(payload: {
  ticketId: string;
  ticketNo: string;
  wardId?: string | null;
  departmentId?: string | null;
  stage: number;
  clock: 'REVIEW' | 'RESOLVE';
  elapsedPercent: number;
}): void {
  if (!io) return;
  io.to('admin').emit('sla.warning', payload);
  io.to(`ticket:${payload.ticketId}`).emit('sla.warning', payload);
  if (payload.wardId) io.to(`ward:${payload.wardId}`).emit('sla.warning', payload);
  if (payload.departmentId) io.to(`dept:${payload.departmentId}`).emit('sla.warning', payload);
}

export function emitDetectionNew(payload: unknown): void {
  io?.to('admin').emit('detection.new', payload);
}
