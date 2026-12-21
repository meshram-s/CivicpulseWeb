import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, ShieldCheck } from 'lucide-react';
import { LanguageSwitcher } from './LanguageSwitcher';

interface AuthLayoutProps {
  heading: string;
  subheading: string;
  accentClass?: string;
  securityNote?: string;
  children: React.ReactNode;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({
  heading,
  subheading,
  accentClass = 'from-primary to-primary-dark',
  securityNote,
  children,
}) => (
  <div className="min-h-screen flex flex-col bg-bg dark:bg-slate-900">
    <div className="flex items-center justify-between px-6 py-4">
      <Link to="/" className="inline-flex items-center gap-2 font-bold text-slate-900 dark:text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
          <MapPin className="h-4 w-4" />
        </span>
        CivicPulse
      </Link>
      <LanguageSwitcher />
    </div>

    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md overflow-hidden rounded-card border border-slate-200 bg-white shadow-card dark:border-slate-700 dark:bg-slate-800">
        <div className={`bg-gradient-to-r ${accentClass} px-6 py-6 text-white`}>
          <h1 className="text-xl font-bold">{heading}</h1>
          <p className="mt-1 text-sm text-white/85">{subheading}</p>
        </div>
        <div className="p-6 space-y-4">
          {securityNote && (
            <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{securityNote}</span>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  </div>
);
