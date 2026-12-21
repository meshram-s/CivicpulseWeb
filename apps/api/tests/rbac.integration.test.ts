import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { Role } from '@civicpulse/types';

// Mock Prisma for isolated HTTP/RBAC integration verification without requiring live PostgreSQL
vi.mock('../src/lib/prisma', () => {
  const mockUsers: Record<string, { id: string; email: string; name: string; role: Role; wardId: string | null; departmentId: string | null; contractorId: string | null; isActive: boolean }> = {};
  for (const role of Object.values(Role)) {
    mockUsers[`user-${role}`] = {
      id: `user-${role}`,
      email: `${role.toLowerCase()}@civicpulse.test`,
      name: `${role} User`,
      role,
      wardId: role === Role.WARD_OFFICER ? 'ward-12' : null,
      departmentId: role === Role.DEPT_HEAD || role === Role.ENGINEER ? 'dept-roads' : null,
      contractorId: role === Role.CONTRACTOR ? 'contractor-1' : null,
      isActive: true,
    };
  }
  return {
    prisma: {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      $on: vi.fn(),
      user: {
        findUnique: vi.fn(({ where }: { where: { id?: string } }) =>
          Promise.resolve(where.id ? mockUsers[where.id] ?? null : null),
        ),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
      },
      detection: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      ticket: {
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([]),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      ward: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    },
  };
});

import { createApp } from '../src/app';
import { env } from '../src/config/env';

function tokenFor(role: Role): string {
  return jwt.sign(
    {
      sub: `user-${role}`,
      email: `${role.toLowerCase()}@civicpulse.test`,
      role,
      name: `${role} User`,
      type: 'access',
    },
    env.JWT_SECRET,
    { expiresIn: '15m' },
  );
}

describe('API Health & RBAC Cross-Role Enforcement', () => {
  const app = createApp();

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
  });

  it('returns healthy status from public GET /api/v1/health', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.service).toBe('civicpulse-api');
  });

  it('returns 401 when protected route is called without token', async () => {
    const res = await request(app).get('/api/v1/tickets');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('blocks every non-ADMIN role from /api/v1/admin/users', async () => {
    const nonAdminRoles = [
      Role.CITIZEN,
      Role.WARD_OFFICER,
      Role.ENGINEER,
      Role.DEPT_HEAD,
      Role.FIELD_CREW,
      Role.CONTRACTOR,
      Role.AI_SERVICE,
    ];
    for (const role of nonAdminRoles) {
      const res = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${tokenFor(role)}`);
      expect(res.status, `Expected 403 for ${role}`).toBe(403);
    }
  });

  it('allows only AI_SERVICE token on POST /api/v1/detections', async () => {
    const staffRoles = [
      Role.CITIZEN,
      Role.WARD_OFFICER,
      Role.ENGINEER,
      Role.DEPT_HEAD,
      Role.FIELD_CREW,
      Role.CONTRACTOR,
      Role.ADMIN,
    ];
    for (const role of staffRoles) {
      const res = await request(app)
        .post('/api/v1/detections')
        .set('Authorization', `Bearer ${tokenFor(role)}`)
        .send({ detections: [] });
      expect(res.status, `Expected 403 for ${role}`).toBe(403);
    }
  });

  it('blocks CITIZEN, FIELD_CREW, CONTRACTOR from /api/v1/analytics/overview? (CITIZEN only)', async () => {
    const citizenRes = await request(app)
      .get('/api/v1/analytics/overview')
      .set('Authorization', `Bearer ${tokenFor(Role.CITIZEN)}`);
    expect(citizenRes.status).toBe(403);
  });

  it('blocks FIELD_CREW and CONTRACTOR from reviewing tickets', async () => {
    for (const role of [Role.CITIZEN, Role.FIELD_CREW, Role.CONTRACTOR]) {
      const res = await request(app)
        .patch('/api/v1/tickets/t-1/review')
        .set('Authorization', `Bearer ${tokenFor(role)}`)
        .send({ action: 'APPROVE' });
      expect(res.status).toBe(403);
    }
  });

  it('blocks non-CITIZEN roles from /api/v1/tickets/:id/verify', async () => {
    for (const role of [
      Role.WARD_OFFICER,
      Role.ENGINEER,
      Role.DEPT_HEAD,
      Role.FIELD_CREW,
      Role.CONTRACTOR,
      Role.ADMIN,
    ]) {
      const res = await request(app)
        .post('/api/v1/tickets/t-1/verify')
        .set('Authorization', `Bearer ${tokenFor(role)}`)
        .send({ outcome: 'CONFIRMED' });
      expect(res.status).toBe(403);
    }
  });

  it('serves public stats without auth', async () => {
    const res = await request(app).get('/api/v1/public/stats');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('totalTickets');
  });
});
