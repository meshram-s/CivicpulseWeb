import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  AuthUserDTO,
  PORTAL_ROLE_MAP,
  Portal,
  Role,
} from '@civicpulse/types';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { generateOtpCode, generateRandomToken, sha256Hex } from '../../utils/crypto';
import { Errors } from '../../utils/errors';
import { writeAuditLog } from '../../services/audit';
import { otpProvider } from '../../services/notifier';

const USER_DTO_INCLUDE = {
  department: { select: { id: true, name: true, label: true } },
  ward: { select: { id: true, name: true, code: true } },
  contractor: { select: { id: true, firmName: true, rating: true } },
} as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toAuthUserDTO(user: any): AuthUserDTO {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    role: user.role as Role,
    departmentId: user.departmentId ?? null,
    wardId: user.wardId ?? null,
    contractorId: user.contractorId ?? null,
    supervisorId: user.supervisorId ?? null,
    isActive: user.isActive,
    trustScore: user.trustScore ?? 1.0,
    department: user.department ?? null,
    ward: user.ward ?? null,
    contractor: user.contractor ?? null,
  };
}

function signAccessToken(user: AuthUserDTO): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      wardId: user.wardId,
      departmentId: user.departmentId,
      contractorId: user.contractorId,
      type: 'access',
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

async function issueRefreshToken(
  userId: string,
  meta?: { userAgent?: string; ipAddress?: string },
): Promise<string> {
  const raw = generateRandomToken(48);
  const tokenHash = sha256Hex(raw);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      userAgent: meta?.userAgent?.slice(0, 255),
      ipAddress: meta?.ipAddress?.slice(0, 64),
    },
  });
  return raw;
}

export async function registerCitizen(input: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  preferredLanguage?: string;
}) {
  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email: input.email.toLowerCase() }, ...(input.phone ? [{ phone: input.phone }] : [])],
    },
  });
  if (existing) {
    throw Errors.conflict('An account with this email or phone already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const user = await prisma.user.create({
    data: {
      name: input.name.trim(),
      email: input.email.toLowerCase().trim(),
      phone: input.phone?.trim() || null,
      passwordHash,
      role: Role.CITIZEN, // Public registration creates CITIZEN only (rules.md §4.4)
      preferredLanguage: input.preferredLanguage ?? 'en',
    },
    include: USER_DTO_INCLUDE,
  });

  await writeAuditLog({
    actorId: user.id,
    action: 'CITIZEN_REGISTERED',
    meta: { email: user.email },
  });

  const dto = toAuthUserDTO(user);
  const accessToken = signAccessToken(dto);
  const refreshToken = await issueRefreshToken(user.id);
  return { user: dto, accessToken, refreshToken };
}

export async function loginWithPassword(
  input: { identifier: string; password: string; portal: Portal },
  meta?: { userAgent?: string; ipAddress?: string },
) {
  const identifier = input.identifier.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: { OR: [{ email: identifier }, { phone: input.identifier.trim() }] },
    include: USER_DTO_INCLUDE,
  });

  if (!user || !user.isActive) {
    await writeAuditLog({
      action: 'LOGIN_FAILED',
      meta: { identifier, portal: input.portal, reason: 'USER_NOT_FOUND_OR_INACTIVE' },
    });
    throw Errors.unauthorized('Invalid credentials for this portal');
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw Errors.tooManyRequests(
      `Account temporarily locked due to repeated failed attempts. Try again after ${user.lockedUntil.toISOString()}`,
    );
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    const lockedUntil =
      attempts >= env.ACCOUNT_LOCKOUT_MAX_ATTEMPTS
        ? new Date(Date.now() + env.ACCOUNT_LOCKOUT_MINUTES * 60 * 1000)
        : null;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: attempts, lockedUntil },
    });
    await writeAuditLog({
      actorId: user.id,
      action: 'LOGIN_FAILED',
      meta: { identifier, portal: input.portal, reason: 'INVALID_PASSWORD', attempts },
    });
    throw Errors.unauthorized('Invalid credentials for this portal');
  }

  // Verify user's actual role matches the requested portal (rules.md §4.3)
  const allowedRoles = PORTAL_ROLE_MAP[input.portal];
  if (!allowedRoles || !allowedRoles.includes(user.role as Role)) {
    await writeAuditLog({
      actorId: user.id,
      action: 'PORTAL_MISMATCH',
      meta: { role: user.role, requestedPortal: input.portal },
    });
    throw Errors.forbidden('Invalid credentials for this portal');
  }

  if (user.failedLoginAttempts > 0 || user.lockedUntil) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });
  }

  await writeAuditLog({
    actorId: user.id,
    action: 'LOGIN_SUCCESS',
    meta: { role: user.role, portal: input.portal },
  });

  const dto = toAuthUserDTO(user);
  const accessToken = signAccessToken(dto);
  const refreshToken = await issueRefreshToken(user.id, meta);
  return { user: dto, accessToken, refreshToken };
}

export async function requestOtp(identifierRaw: string): Promise<{ sent: boolean; devCode?: string }> {
  const identifier = identifierRaw.trim().toLowerCase();
  const code = env.MOCK_OTP ? '123456' : generateOtpCode();
  const codeHash = sha256Hex(code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await prisma.otpCode.create({
    data: { identifier, codeHash, expiresAt },
  });
  await otpProvider.sendOtp(identifier, code);

  return {
    sent: true,
    ...(env.MOCK_OTP && env.NODE_ENV !== 'production' ? { devCode: code } : {}),
  };
}

export async function verifyOtp(input: { identifier: string; code: string; portal: Portal }) {
  const identifier = input.identifier.trim().toLowerCase();
  const codeHash = sha256Hex(input.code);
  const otp = await prisma.otpCode.findFirst({
    where: {
      identifier,
      codeHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!otp) {
    throw Errors.unauthorized('Invalid or expired OTP code');
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ email: identifier }, { phone: input.identifier.trim() }] },
    include: USER_DTO_INCLUDE,
  });

  if (!user || !user.isActive) {
    throw Errors.unauthorized('No active account found for this identifier');
  }

  const allowedRoles = PORTAL_ROLE_MAP[input.portal];
  if (!allowedRoles || !allowedRoles.includes(user.role as Role)) {
    throw Errors.forbidden('Invalid credentials for this portal');
  }

  await prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });

  const dto = toAuthUserDTO(user);
  const accessToken = signAccessToken(dto);
  const refreshToken = await issueRefreshToken(user.id);
  return { user: dto, accessToken, refreshToken };
}

export async function rotateRefreshToken(rawToken: string | undefined) {
  if (!rawToken) {
    throw Errors.unauthorized('Missing refresh token');
  }
  const tokenHash = sha256Hex(rawToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { include: USER_DTO_INCLUDE } },
  });

  if (!stored || stored.revokedAt || stored.expiresAt.getTime() < Date.now() || !stored.user.isActive) {
    throw Errors.unauthorized('Invalid or expired refresh token');
  }

  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });

  const dto = toAuthUserDTO(stored.user);
  const accessToken = signAccessToken(dto);
  const newRefreshToken = await issueRefreshToken(stored.userId);
  return { user: dto, accessToken, refreshToken: newRefreshToken };
}

export async function revokeRefreshToken(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getMe(userId: string): Promise<AuthUserDTO> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: USER_DTO_INCLUDE,
  });
  if (!user) throw Errors.notFound('User not found');
  return toAuthUserDTO(user);
}
