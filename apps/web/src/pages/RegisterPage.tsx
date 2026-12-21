import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AuthUserDTO } from '@civicpulse/types';
import { apiFetch, ApiError } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/ui';

const schema = z.object({
  name: z.string().min(2, 'Enter your full name'),
  email: z.string().email('Enter a valid email'),
  phone: z.string().min(8).optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type Values = z.infer<typeof schema>;

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const { setSession, pushToast } = useAuthStore();
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: Values) => {
    setError(null);
    try {
      const res = await apiFetch<{ user: AuthUserDTO; accessToken: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: values.name,
          email: values.email,
          phone: values.phone || undefined,
          password: values.password,
        }),
      });
      setSession(res.data.user, res.data.accessToken);
      pushToast('Account created! Welcome to CivicPulse.', 'success');
      navigate('/citizen', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed');
    }
  };

  return (
    <AuthLayout
      heading="Create Citizen Account"
      subheading="Staff accounts are issued exclusively by city administrators."
    >
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium">Full name</label>
          <input {...register('name')} className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900" />
          {errors.name && <p className="mt-1 text-xs text-danger">{errors.name.message}</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium">Email</label>
          <input type="email" {...register('email')} className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900" />
          {errors.email && <p className="mt-1 text-xs text-danger">{errors.email.message}</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium">Phone (optional)</label>
          <input {...register('phone')} className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium">Password (8+ chars)</label>
          <input type="password" {...register('password')} className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900" />
          {errors.password && <p className="mt-1 text-xs text-danger">{errors.password.message}</p>}
        </div>
        <Button type="submit" loading={isSubmitting} className="w-full">
          Register as Citizen
        </Button>
      </form>
      <p className="text-center text-xs text-slate-600 dark:text-slate-400">
        Already registered?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};
