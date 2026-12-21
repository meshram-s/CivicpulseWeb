import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Check, Truck, UserPlus, X } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import { PortalLayout, NavItem } from '../components/PortalLayout';
import { Button, EmptyState, Skeleton, StatCard } from '../components/ui';
import { SlaTimer } from '../components/SlaTimer';
import { ReviewStateBanner } from '../components/ReviewStateBanner';
import { SlaState } from '@civicpulse/types';

interface AssignmentItem {
  id: string;
  status: string;
  dueAt: string | null;
  assignee?: { id: string; name: string } | null;
  ticket: {
    id: string;
    ticketNo: string;
    title: string;
    address: string;
    severityLabel: string;
    status: string;
    createdAt: string;
    reviewedAt: string | null;
    reviewDueAt: string;
    resolveDueAt: string;
  };
}

export const ContractorPortal: React.FC = () => {
  const { user, pushToast } = useAuthStore();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'orders' | 'crew' | 'scorecard'>('orders');
  const [crewName, setCrewName] = useState('');
  const [crewEmail, setCrewEmail] = useState('');
  const [crewPass, setCrewPass] = useState('CivicPulse@2026');

  const { data: assignments, isLoading } = useQuery({
    queryKey: ['assignments-mine'],
    queryFn: async () => (await apiFetch<AssignmentItem[]>('/assignments/mine')).data,
  });

  const { data: directory } = useQuery({
    queryKey: ['staff-directory'],
    queryFn: async () =>
      (await apiFetch<{ crew: Array<{ id: string; name: string }> }>('/admin/staff-directory')).data,
  });

  const { data: scorecards } = useQuery({
    queryKey: ['analytics', 'contractors'],
    queryFn: async () =>
      (
        await apiFetch<
          Array<{
            id: string;
            firmName: string;
            rating: number;
            totalAssigned: number;
            completed: number;
            slaBreaches: number;
            penaltyAmount: number;
            slaCompliancePct: number;
          }>
        >('/analytics/contractors')
      ).data,
  });

  const acceptMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/assignments/${id}/accept`, { method: 'POST' }),
    onSuccess: () => {
      pushToast('Work order accepted', 'success');
      qc.invalidateQueries({ queryKey: ['assignments-mine'] });
    },
  });

  const declineMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/assignments/${id}/decline`, { method: 'POST', body: JSON.stringify({ reason }) }),
    onSuccess: () => {
      pushToast('Work order declined', 'warning');
      qc.invalidateQueries({ queryKey: ['assignments-mine'] });
    },
  });

  const delegateMut = useMutation({
    mutationFn: ({ id, assigneeId }: { id: string; assigneeId: string }) =>
      apiFetch(`/assignments/${id}/assign-crew`, { method: 'POST', body: JSON.stringify({ assigneeId }) }),
    onSuccess: () => {
      pushToast('Delegated to crew member', 'success');
      qc.invalidateQueries({ queryKey: ['assignments-mine'] });
    },
  });

  const addCrewMut = useMutation({
    mutationFn: () =>
      apiFetch('/admin/contractor/crew', {
        method: 'POST',
        body: JSON.stringify({ name: crewName, email: crewEmail, password: crewPass }),
      }),
    onSuccess: () => {
      pushToast('Crew sub-user added!', 'success');
      setCrewName('');
      setCrewEmail('');
      qc.invalidateQueries({ queryKey: ['staff-directory'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Failed to add crew', 'error'),
  });

  const myCard = scorecards?.[0];
  const nav: NavItem[] = [
    { id: 'orders', label: 'Work Orders', icon: <Truck className="h-4 w-4" />, active: tab === 'orders', onClick: () => setTab('orders') },
    { id: 'crew', label: 'My Crew', icon: <UserPlus className="h-4 w-4" />, active: tab === 'crew', onClick: () => setTab('crew') },
    { id: 'scorecard', label: 'Scorecard', icon: <Award className="h-4 w-4" />, active: tab === 'scorecard', onClick: () => setTab('scorecard') },
  ];

  return (
    <PortalLayout
      title="Contractor Portal"
      subtitle={user?.contractor?.firmName || 'Work Order Management'}
      navItems={nav}
      accentColor="bg-amber-600"
    >
      <div className="space-y-5">
        {myCard && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Rating" value={`★ ${myCard.rating}`} accent="amber" />
            <StatCard label="SLA Compliance" value={`${myCard.slaCompliancePct}%`} accent="green" />
            <StatCard label="SLA Breaches" value={myCard.slaBreaches} accent="red" />
            <StatCard label="Penalties (Read-only)" value={`₹${myCard.penaltyAmount}`} accent="slate" />
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-3">
            {isLoading && <Skeleton className="h-40" />}
            {!isLoading && (!assignments || assignments.length === 0) && (
              <EmptyState title="No work orders assigned yet" description="Assigned municipal work orders will appear here." />
            )}
            {assignments?.map((a) => (
              <div key={a.id} className="rounded-card border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-bold text-primary">{a.ticket.ticketNo}</span>
                    <h3 className="text-sm font-semibold">{a.ticket.title}</h3>
                    <p className="text-xs text-slate-500">{a.ticket.address} · Status: <strong>{a.status}</strong></p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {a.status === 'PENDING' && (
                      <>
                        <Button size="sm" variant="success" onClick={() => acceptMut.mutate(a.id)}>
                          <Check className="h-3.5 w-3.5" /> Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            const reason = window.prompt('Reason for declining:');
                            if (reason) declineMut.mutate({ id: a.id, reason });
                          }}
                        >
                          <X className="h-3.5 w-3.5" /> Decline
                        </Button>
                      </>
                    )}
                    <select
                      aria-label="Delegate to crew member"
                      value={a.assignee?.id || ''}
                      onChange={(e) => e.target.value && delegateMut.mutate({ id: a.id, assigneeId: e.target.value })}
                      className="rounded-control border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:bg-slate-900"
                    >
                      <option value="">Delegate to crew…</option>
                      {directory?.crew.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <ReviewStateBanner
                  reviewedAt={a.ticket.reviewedAt}
                  reviewDueAt={a.ticket.reviewDueAt}
                  resolveDueAt={a.ticket.resolveDueAt}
                />
                <SlaTimer
                  slaState={a.ticket.status === 'CLOSED' ? SlaState.DONE : SlaState.ON_TRACK}
                  resolveDueAt={a.ticket.resolveDueAt}
                  createdAt={a.ticket.createdAt}
                  compact
                />
              </div>
            ))}
          </div>
        )}

        {tab === 'crew' && (
          <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card dark:border-slate-700 dark:bg-slate-800 space-y-4">
            <h3 className="text-sm font-bold">Add Crew Member Sub-User</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <input value={crewName} onChange={(e) => setCrewName(e.target.value)} placeholder="Full name" className="rounded-control border border-slate-300 px-3 py-2 text-sm dark:bg-slate-900" />
              <input value={crewEmail} onChange={(e) => setCrewEmail(e.target.value)} placeholder="Email" className="rounded-control border border-slate-300 px-3 py-2 text-sm dark:bg-slate-900" />
              <input value={crewPass} onChange={(e) => setCrewPass(e.target.value)} placeholder="Initial password" className="rounded-control border border-slate-300 px-3 py-2 text-sm dark:bg-slate-900" />
            </div>
            <Button loading={addCrewMut.isPending} onClick={() => addCrewMut.mutate()}>
              <UserPlus className="h-4 w-4" /> Create Crew Account
            </Button>
            <div className="border-t pt-3">
              <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">Your Firm Crew</h4>
              <ul className="space-y-1 text-sm">
                {directory?.crew.map((c) => <li key={c.id}>{c.name}</li>)}
              </ul>
            </div>
          </div>
        )}

        {tab === 'scorecard' && myCard && (
          <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card dark:border-slate-700 dark:bg-slate-800 space-y-2 text-sm">
            <h3 className="font-bold">Firm Scorecard — {myCard.firmName}</h3>
            <p>Total assigned work orders: <strong>{myCard.totalAssigned}</strong></p>
            <p>Completed: <strong>{myCard.completed}</strong></p>
            <p>On-time SLA compliance: <strong>{myCard.slaCompliancePct}%</strong></p>
            <p>Total SLA breaches: <strong className="text-danger">{myCard.slaBreaches}</strong></p>
            <p>Penalties (read-only): <strong>₹{myCard.penaltyAmount}</strong></p>
          </div>
        )}
      </div>
    </PortalLayout>
  );
};
