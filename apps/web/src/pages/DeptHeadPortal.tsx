import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, LayoutDashboard, PauseCircle, ShieldAlert } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { TicketDTO } from '../types/ticket';
import { PortalLayout, NavItem } from '../components/PortalLayout';
import { Button, ChartCard, EmptyState, Skeleton, StatCard } from '../components/ui';
import { TicketCard } from '../components/TicketCard';
import { TicketDetailModal } from './TicketDetailModal';
import { useAuthStore } from '../stores/authStore';

export const DeptHeadPortal: React.FC = () => {
  const { user, pushToast } = useAuthStore();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'overview' | 'escalations'>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data: overview } = useQuery({
    queryKey: ['analytics', 'dept-overview'],
    queryFn: async () =>
      (
        await apiFetch<{
          totalTickets: number;
          openTickets: number;
          breachedOpen: number;
          escalatedCount: number;
          slaCompliancePct: number;
          bySeverity: Array<{ label: string; count: number }>;
        }>('/analytics/overview')
      ).data,
  });

  const { data: tickets, isLoading } = useQuery({
    queryKey: ['tickets', 'dept', tab],
    queryFn: async () =>
      (await apiFetch<TicketDTO[]>(`/tickets?limit=60${tab === 'escalations' ? '&escalated=true' : ''}`)).data,
  });

  const holdMut = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'HOLD' | 'RESUME'; reason?: string }) =>
      apiFetch(`/tickets/${id}/hold`, { method: 'POST', body: JSON.stringify({ action, reason }) }),
    onSuccess: () => {
      pushToast('SLA hold status updated', 'success');
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Action failed', 'error'),
  });

  const nav: NavItem[] = [
    { id: 'overview', label: 'Department Overview', icon: <LayoutDashboard className="h-4 w-4" />, active: tab === 'overview', onClick: () => setTab('overview') },
    { id: 'escalations', label: 'Escalations Inbox', icon: <ShieldAlert className="h-4 w-4" />, active: tab === 'escalations', onClick: () => setTab('escalations') },
  ];

  return (
    <PortalLayout
      title="Department Head Portal"
      subtitle={user?.department ? user.department.label : 'Department Scope'}
      navItems={nav}
      accentColor="bg-sky-700"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Department Open" value={overview?.openTickets ?? '—'} accent="blue" />
          <StatCard label="SLA Compliance" value={overview ? `${overview.slaCompliancePct}%` : '—'} accent="green" />
          <StatCard label="Breached SLA" value={overview?.breachedOpen ?? '—'} accent="red" icon={<AlertTriangle className="h-4 w-4" />} />
          <StatCard label="Escalated Tickets" value={overview?.escalatedCount ?? '—'} accent="amber" icon={<ShieldAlert className="h-4 w-4" />} />
        </div>

        {tab === 'overview' && overview?.bySeverity && (
          <ChartCard title="Open Volume by Severity">
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overview.bySeverity}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="label" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0284C7" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {isLoading && <Skeleton className="h-48" />}
        {!isLoading && (!tickets || tickets.length === 0) && (
          <EmptyState title="No tickets in this inbox" description="Escalations and department tickets appear here." />
        )}
        <div className="grid gap-3 lg:grid-cols-2">
          {tickets?.map((t) => (
            <TicketCard
              key={t.id}
              ticket={t}
              onClick={() => setSelectedId(t.id)}
              actions={
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (t.status === 'ON_HOLD') {
                        holdMut.mutate({ id: t.id, action: 'RESUME' });
                      } else {
                        const reason = window.prompt('Mandatory ON_HOLD reason (pauses SLA):');
                        if (reason) holdMut.mutate({ id: t.id, action: 'HOLD', reason });
                      }
                    }}
                  >
                    <PauseCircle className="h-3.5 w-3.5" /> {t.status === 'ON_HOLD' ? 'Resume SLA' : 'Hold SLA'}
                  </Button>
                </>
              }
            />
          ))}
        </div>
      </div>

      <TicketDetailModal ticketId={selectedId} onClose={() => setSelectedId(null)} />
    </PortalLayout>
  );
};
