import { Router, Request, Response } from 'express';
import { env } from '../../config/env';
import { authenticate } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/async-handler';
import { sendSuccess } from '../../utils/response';
import {
  loginSchema,
  otpRequestSchema,
  otpVerifySchema,
  registerSchema,
} from './schema';
import {
  getMe,
  loginWithPassword,
  registerCitizen,
  requestOtp,
  revokeRefreshToken,
  rotateRefreshToken,
  verifyOtp,
} from './service';

const REFRESH_COOKIE = 'cp_refresh_token';

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await registerCitizen(req.body);
    setRefreshCookie(res, result.refreshToken);
    sendSuccess(res, { user: result.user, accessToken: result.accessToken }, 201);
  }),
);

authRouter.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await loginWithPassword(req.body, {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });
    setRefreshCookie(res, result.refreshToken);
    sendSuccess(res, { user: result.user, accessToken: result.accessToken });
  }),
);

authRouter.post(
  '/otp/request',
  authRateLimiter,
  validate({ body: otpRequestSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await requestOtp(req.body.identifier);
    sendSuccess(res, result);
  }),
);

authRouter.post(
  '/otp/verify',
  authRateLimiter,
  validate({ body: otpVerifySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await verifyOtp(req.body);
    setRefreshCookie(res, result.refreshToken);
    sendSuccess(res, { user: result.user, accessToken: result.accessToken });
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req: Request, res: Response) => {
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    const result = await rotateRefreshToken(raw);
    setRefreshCookie(res, result.refreshToken);
    sendSuccess(res, { user: result.user, accessToken: result.accessToken });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req: Request, res: Response) => {
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    await revokeRefreshToken(raw);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
    sendSuccess(res, { loggedOut: true });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req: Request, res: Response) => {
    const user = await getMe(req.auth!.userId);
    sendSuccess(res, user);
  }),
);
