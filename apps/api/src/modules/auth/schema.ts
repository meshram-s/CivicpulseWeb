import { z } from 'zod';
import { Portal } from '@civicpulse/types';

export const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email().max(150),
  phone: z.string().min(8).max(20).optional(),
  password: z.string().min(8).max(128),
  preferredLanguage: z.enum(['en', 'hi', 'mr']).optional(),
});

export const loginSchema = z.object({
  identifier: z.string().min(3).max(150),
  password: z.string().min(1).max(128),
  portal: z.nativeEnum(Portal).default(Portal.CITIZEN),
});

export const otpRequestSchema = z.object({
  identifier: z.string().min(3).max(150),
});

export const otpVerifySchema = z.object({
  identifier: z.string().min(3).max(150),
  code: z.string().length(6),
  portal: z.nativeEnum(Portal).default(Portal.CITIZEN),
});
