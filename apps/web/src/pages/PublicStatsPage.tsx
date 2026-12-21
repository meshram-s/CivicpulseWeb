import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ChartCard, Skeleton, StatCard } from '../components/ui';

const CAT_COLORS = ['#7C3AED', '#059669', '#D97706', '#0284C7'];

export const PublicStatsPage: React.FC = () => {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['public-stats'],
    queryFn: async () =>
      (
        await apiFetch<{
          totalTickets: number;
          openTickets: number;
          resolvedTickets: number;
          slaCompliancePct: number;
          avgResolveHours: number;
          byCategory: Array<{ category: string; count: number }>;
          wardLeaderboard: Array<{ id: string; code: string; name: string; totalTickets: number; resolvedTickets: number; slaCompliancePct: number }>;
        }>('/public/stats')
      ).data,
  });

  return (
    <div className="min-h-screen bg-bg dark:bg-slate-900">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div className="flex items-center justify-between">
          <div>
            <Link to="/" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to CivicPulse
            </Link>
            <h1 className="mt-1 text-2xl font-bold">Public Transparency Dashboard</h1>
            <p className="text-sm text-slate-500">Anonymised live city metrics — no personal citizen data shown.</p>
          </div>
          <Link to="/citizen/report" className="rounded-control bg-primary px-4 py-2 text-sm font-semibold text-white">
            Report Issue
          </Link>
        </div>

        {isLoading && <Skeleton className="h-48 w-full" />}
        {isError && (
          <div className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Could not load public statistics. Verify the API server is running.
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <StatCard label="Total Issues" value={data.totalTickets} accent="blue" />
              <StatCard label="Open" value={data.openTickets} accent="amber" />
              <StatCard label="Resolved" value={data.resolvedTickets} accent="green" />
              <StatCard label="SLA Compliance" value={`${data.slaCompliancePct}%`} hint={`Avg ${data.avgResolveHours}h`} accent="green" />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <ChartCard title="Issues by Category">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data.byCategory} dataKey="count" nameKey="category" outerRadius={90} label>
                        {data.byCategory.map((_, i) => (
                          <Cell key={i} fill={CAT_COLORS[i % CAT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard title="Ward SLA Compliance (%)">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.wardLeaderboard}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="code" />
                      <YAxis domain={[0, 100]} />
                      <Tooltip />
                      <Bar dataKey="slaCompliancePct" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
