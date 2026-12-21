import { prisma } from '../lib/prisma';
import { logger } from '../utils/logger';
import { emitToUser } from '../sockets';

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  message: string;
  payload?: Record<string, unknown>;
}

/**
 * Pluggable email/SMS mock interfaces (rules.md §1.4).
 */
export interface IEmailProvider {
  send(to: string, subject: string, body: string): Promise<void>;
}

export interface ISmsProvider {
  send(to: string, message: string): Promise<void>;
}

export class MockEmailProvider implements IEmailProvider {
  async send(to: string, subject: string, body: string): Promise<void> {
    logger.info({ channel: 'MOCK_EMAIL', to, subject, preview: body.slice(0, 120) }, 'Mock email dispatched');
  }
}

export class MockSmsProvider implements ISmsProvider {
  async send(to: string, message: string): Promise<void> {
    logger.info({ channel: 'MOCK_SMS', to, preview: message.slice(0, 120) }, 'Mock SMS dispatched');
  }
}

export class MockOtpProvider {
  async sendOtp(identifier: string, code: string): Promise<void> {
    logger.info({ channel: 'MOCK_OTP', identifier, code }, 'Mock OTP generated (dev mode)');
  }
}

export const emailProvider: IEmailProvider = new MockEmailProvider();
export const smsProvider: ISmsProvider = new MockSmsProvider();
export const otpProvider = new MockOtpProvider();

export async function notifyUser(input: NotificationInput): Promise<void> {
  try {
    const notification = await prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        payload: (input.payload ?? {}) as object,
      },
    });
    emitToUser(input.userId, 'notification.new', notification);

    const user = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { email: true, phone: true },
    });
    if (user?.email) {
      await emailProvider.send(user.email, input.title, input.message);
    }
  } catch (err) {
    logger.warn({ err, userId: input.userId, type: input.type }, 'Failed to dispatch notification');
  }
}

export async function notifyMany(
  userIds: string[],
  input: Omit<NotificationInput, 'userId'>,
): Promise<void> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  await Promise.all(unique.map((userId) => notifyUser({ ...input, userId })));
}
