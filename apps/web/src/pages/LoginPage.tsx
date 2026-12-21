import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AuthUserDTO, Portal, ROLE_HOME_PATH } from '@civicpulse/types';
import { apiFetch, ApiError } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/ui';

const loginFormSchema = z.object({
  identifier: z.string().min(3, 'Enter your email or phone number'),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginFormSchema>;

const PORTAL_META: Record<
  Portal,
  { heading: string; subheading: string; accent: string; securityNote?: string; demoEmail: string }
> = {
  [Portal.CITIZEN]: {
    heading: 'Citizen Portal',
    subheading: 'Report civic issues and track live resolution timers.',
    accent: 'from-primary to-blue-700',
    demoEmail: 'citizen1@civicpulse.test',
  },
  [Portal.ADMIN]: {
    heading: 'Commissioner & Admin Portal',
    subheading: 'City-wide analytics, SLA policy editor, AI console & audit logs.',
    accent: 'from-slate-800 to-slate-900',
    securityNote: 'Privileged portal. All sign-ins, policy updates, and denials are audit-logged.',
    demoEmail: 'admin@civicpulse.test',
  },
  [Portal.WARD]: {
    heading: 'Ward Officer Portal',
    subheading: 'Triage ward tickets, monitor heatmaps, and assign field teams.',
    accent: 'from-indigo-700 to-blue-900',
    demoEmail: 'ward1@civicpulse.test',
  },
  [Portal.ENGINEER]: {
    heading: 'Engineer Portal',
    subheading: 'Inspect issues, submit cost estimates, and approve completed work.',
    accent: 'from-violet-700 to-indigo-900',
    demoEmail: 'engineer.roads@civicpulse.test',
  },
  [Portal.DEPARTMENT]: {
    heading: 'Department Head Portal',
    subheading: 'Monitor department SLA compliance, escalations & workload.',
    accent: 'from-sky-700 to-blue-900',
    demoEmail: 'head.water@civicpulse.test',
  },
  [Portal.CREW]: {
    heading: 'Field Crew Portal',
    subheading: 'Mobile job queue with geofenced BEFORE / AFTER photo uploads.',
    accent: 'from-emerald-700 to-teal-900',
    demoEmail: 'crew1@civicpulse.test',
  },
  [Portal.CONTRACTOR]: {
    heading: 'Contractor Portal',
    subheading: 'Manage assigned work orders, delegate crew & track scorecard.',
    accent: 'from-amber-600 to-orange-800',
    demoEmail: 'contractor1@civicpulse.test',
  },
};

export const LoginPage: React.FC<{ portal: Portal }> = ({ portal }) => {
  const meta = PORTAL_META[portal];
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const { setSession, pushToast } = useAuthStore();
  const [serverError, setServerError] = useState<string | null>(null);
  const [otpMode, setOtpMode] = useState(false);
  const [otpIdentifier, setOtpIdentifier] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpDevHint, setOtpDevHint] = useState<string | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const res = await apiFetch<{ user: AuthUserDTO; accessToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ ...values, portal }),
      });
      setSession(res.data.user, res.data.accessToken);
      pushToast(`Welcome back, ${res.data.user.name}`, 'success');
      navigate(from?.startsWith('/citizen') && res.data.user.role === 'CITIZEN' ? from : ROLE_HOME_PATH[res.data.user.role] || '/', { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in. Please retry.');
    }
  };

  const handleRequestOtp = async () => {
    setServerError(null);
    setOtpLoading(true);
    try {
      const res = await apiFetch<{ sent: boolean; devCode?: string }>('/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ identifier: otpIdentifier }),
      });
      if (res.data.devCode) setOtpDevHint(res.data.devCode);
      pushToast('OTP sent (dev mock active)', 'info');
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Failed to request OTP');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setServerError(null);
    setOtpLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUserDTO; accessToken: string }>('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ identifier: otpIdentifier, code: otpCode, portal }),
      });
      setSession(res.data.user, res.data.accessToken);
      navigate(from?.startsWith('/citizen') && res.data.user.role === 'CITIZEN' ? from : ROLE_HOME_PATH[res.data.user.role] || '/', { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Invalid OTP code');
    } finally {
      setOtpLoading(false);
    }
  };

  return (
    <AuthLayout
      heading={meta.heading}
      subheading={meta.subheading}
      accentClass={meta.accent}
      securityNote={meta.securityNote}
    >
      {serverError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
          {serverError}
        </div>
      )}

      {!otpMode ? (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label htmlFor="identifier" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Email or phone
            </label>
            <input
              id="identifier"
              type="text"
              autoComplete="username"
              {...register('identifier')}
              placeholder={meta.demoEmail}
              className="w-full rounded-control border border-slate-300 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-slate-600 dark:bg-slate-900"
            />
            {errors.identifier && <p className="mt-1 text-xs text-danger">{errors.identifier.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              {...register('password')}
              placeholder="••••••••"
              className="w-full rounded-control border border-slate-300 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 dark:border-slate-600 dark:bg-slate-900"
            />
            {errors.password && <p className="mt-1 text-xs text-danger">{errors.password.message}</p>}
          </div>

          <Button
            type="submit"
            loading={isSubmitting}
            size={portal === Portal.CREW ? 'lg' : 'md'}
            className="w-full"
          >
            Sign in to {meta.heading.replace(' Portal', '')}
          </Button>
        </form>
      ) : (
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">Registered email or phone</label>
            <input
              value={otpIdentifier}
              onChange={(e) => setOtpIdentifier(e.target.value)}
              placeholder={meta.demoEmail}
              className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
            />
          </div>
          <Button variant="secondary" className="w-full" loading={otpLoading} onClick={handleRequestOtp}>
            Send Mock OTP
          </Button>
          {otpDevHint && (
            <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
              Dev mock OTP: <strong>{otpDevHint}</strong>
            </p>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium">6-digit OTP</label>
            <input
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              placeholder="123456"
              maxLength={6}
              className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm tracking-widest dark:border-slate-600 dark:bg-slate-900"
            />
          </div>
          <Button className="w-full" loading={otpLoading} onClick={handleVerifyOtp}>
            Verify &amp; Sign In
          </Button>
        </div>
      )}

      {portal === Portal.CITIZEN && (
        <div className="flex items-center justify-between text-xs pt-1">
          <button
            type="button"
            onClick={() => setOtpMode((m) => !m)}
            className="font-medium text-primary hover:underline"
          >
            {otpMode ? 'Use password instead' : 'Sign in with OTP (mock)'}
          </button>
          <Link to="/register" state={{ from }} className="font-medium text-primary hover:underline">
            Create citizen account
          </Link>
        </div>
      )}

      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-[11px] text-slate-600 dark:border-slate-600 dark:bg-slate-900/50 dark:text-slate-300">
        <div className="flex items-center justify-between">
          <span>Demo seed account: <strong>{meta.demoEmail}</strong></span>
          <button
            type="button"
            onClick={() => {
              setValue('identifier', meta.demoEmail);
              setValue('password', 'CivicPulse@2026');
            }}
            className="font-semibold text-primary hover:underline"
          >
            Fill
          </button>
        </div>
      </div>
    </AuthLayout>
  );
};