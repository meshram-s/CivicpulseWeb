import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Camera,
  Clock,
  HardHat,
  MapPin,
  Shield,
  Truck,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { StatCard } from '../components/ui';

interface PublicStats {
  totalTickets: number;
  openTickets: number;
  resolvedTickets: number;
  slaCompliancePct: number;
  avgResolveHours: number;
  wardLeaderboard: Array<{
    id: string;
    code: string;
    name: string;
    totalTickets: number;
    resolvedTickets: number;
    slaCompliancePct: number;
  }>;
}

const PORTALS = [
  { to: '/login', label: 'Citizen Portal', icon: <Users className="h-4 w-4" />, desc: 'Report & track issues' },
  { to: '/ward/login', label: 'Ward Officer', icon: <MapPin className="h-4 w-4" />, desc: 'Triage, heatmap & assign' },
  { to: '/engineer/login', label: 'Engineer', icon: <Wrench className="h-4 w-4" />, desc: 'Inspect & approve work' },
  { to: '/department/login', label: 'Department Head', icon: <UserCheck className="h-4 w-4" />, desc: 'SLA & escalations' },
  { to: '/crew/login', label: 'Field Crew', icon: <HardHat className="h-4 w-4" />, desc: 'Mobile geofenced jobs' },
  { to: '/contractor/login', label: 'Contractor', icon: <Truck className="h-4 w-4" />, desc: 'Work orders & proof' },
  { to: '/admin/login', label: 'Admin / Commissioner', icon: <Shield className="h-4 w-4" />, desc: 'City analytics & AI' },
];

export const LandingPage: React.FC = () => {
  const { t } = useTranslation();
  const { data: stats } = useQuery({
    queryKey: ['public-stats'],
    queryFn: async () => (await apiFetch<PublicStats>('/public/stats')).data,
  });

  return (
    <div className="min-h-screen bg-bg dark:bg-slate-900">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">
              <MapPin className="h-5 w-5" />
            </span>
            <span>{t('appName')}</span>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/stats" className="hidden sm:inline text-sm font-medium text-slate-600 hover:text-primary">
              {t('publicStats')}
            </Link>
            <LanguageSwitcher />
            <Link
              to="/login"
              className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
            >
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <section className="bg-gradient-to-br from-primary via-blue-700 to-primary-dark text-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:py-20">
          <div className="max-w-2xl space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
              <Bot className="h-3.5 w-3.5" /> PS04 · Smart Cities &amp; Public Infrastructure
            </span>
            <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
              Report civic issues in under 60 seconds. Track every SLA live.
            </h1>
            <p className="text-base text-blue-100">
              AI-powered pothole, garbage, streetlight, and water-leak detection unified with
              duplicate clustering, severity prioritization, geofenced proof of repair, and
              automatic escalation.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/citizen/report"
                className="inline-flex items-center gap-2 rounded-control bg-white px-5 py-3 text-sm font-bold text-primary shadow hover:bg-blue-50"
              >
                <Camera className="h-4 w-4" /> {t('reportIssue')}
              </Link>
              <Link
                to="/stats"
                className="inline-flex items-center gap-2 rounded-control border border-white/40 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
              >
                <BarChart3 className="h-4 w-4" /> Live Transparency Stats
              </Link>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-10 px-4 py-10">
        <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard label="Total Issues" value={stats?.totalTickets ?? '—'} accent="blue" icon={<MapPin className="h-5 w-5" />} />
          <StatCard label="Open Now" value={stats?.openTickets ?? '—'} accent="amber" icon={<Clock className="h-5 w-5" />} />
          <StatCard label="SLA Compliance" value={stats ? `${stats.slaCompliancePct}%` : '—'} accent="green" icon={<UserCheck className="h-5 w-5" />} />
          <StatCard label="Avg Resolve Time" value={stats ? `${stats.avgResolveHours}h` : '—'} accent="slate" icon={<BarChart3 className="h-5 w-5" />} />
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t('staffPortals')}</h2>
            <span className="text-xs text-slate-500">Role-verified access per portal</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PORTALS.map((p) => (
              <Link
                key={p.to}
                to={p.to}
                className="group flex items-center justify-between rounded-card border border-slate-200 bg-white p-4 shadow-card transition hover:border-primary dark:border-slate-700 dark:bg-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-light text-primary dark:bg-primary/20">
                    {p.icon}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{p.label}</p>
                    <p className="text-xs text-slate-500">{p.desc}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-1 group-hover:text-primary" />
              </Link>
            ))}
          </div>
        </section>

        {stats?.wardLeaderboard && stats.wardLeaderboard.length > 0 && (
          <section className="rounded-card border border-slate-200 bg-white p-5 shadow-card dark:border-slate-700 dark:bg-slate-800">
            <h2 className="mb-3 text-base font-bold">Ward SLA Leaderboard</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                    <th className="py-2 pr-4">Ward</th>
                    <th className="py-2 pr-4">Total Issues</th>
                    <th className="py-2 pr-4">Resolved</th>
                    <th className="py-2">SLA Compliance</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.wardLeaderboard.map((w) => (
                    <tr key={w.id} className="border-b border-slate-100 last:border-0 dark:border-slate-700">
                      <td className="py-2.5 pr-4 font-medium">{w.name}</td>
                      <td className="py-2.5 pr-4">{w.totalTickets}</td>
                      <td className="py-2.5 pr-4">{w.resolvedTickets}</td>
                      <td className="py-2.5 font-semibold text-success">{w.slaCompliancePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
