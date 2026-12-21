import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardList, RotateCcw, Wrench } from 'lucide-react';
import { TicketStatus } from '@civicpulse/types';
import { apiFetch, ApiError } from '../lib/api';
import { TicketDTO } from '../types/ticket';
import { PortalLayout, NavItem } from '../components/PortalLayout';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { TicketCard } from '../components/TicketCard';
import { TicketDetailModal } from './TicketDetailModal';
import { useAuthStore } from '../stores/authStore';

export const EngineerPortal: React.FC = () => {
  const { user, pushToast } = useAuthStore();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'inspect' | 'pending'>('inspect');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cost, setCost] = useState('5000');
  const [materials, setMaterials] = useState('Bitumen cold mix, gravel');
  const [hours, setHours] = useState('4');
  const [comment, setComment] = useState('');

  const { data: tickets, isLoading } = useQuery({
    queryKey: ['tickets', 'engineer', tab],
    queryFn: async () => {
      const q = tab === 'pending' ? `&status=${TicketStatus.RESOLVED_PENDING_VERIFICATION}` : '';
      return (await apiFetch<TicketDTO[]>(`/tickets?limit=60${q}`)).data;
    },
  });

  const estimateMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/tickets/${id}/estimate`, {
        method: 'POST',
        body: JSON.stringify({
          estimateCost: Number(cost),
          estimateMaterials: materials,
          estimateHours: Number(hours),
        }),
      }),
    onSuccess: () => {
      pushToast('Inspection estimate saved', 'success');
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['ticket'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Failed to save estimate', 'error'),
  });

  const approveMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/tickets/${id}/approve-work`, { method: 'POST', body: JSON.stringify({ comment }) }),
    onSuccess: () => {
      pushToast('Work approved & ticket closed', 'success');
      setSelectedId(null);
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Approval failed', 'error'),
  });

  const rejectMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/tickets/${id}/reject-work`, { method: 'POST', body: JSON.stringify({ comment: comment || 'Rework needed on photo proof' }) }),
    onSuccess: () => {
      pushToast('Sent back for contractor/crew rework', 'warning');
      setSelectedId(null);
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Send back failed', 'error'),
  });

  const nav: NavItem[] = [
    { id: 'inspect', label: 'Inspection Queue', icon: <ClipboardList className="h-4 w-4" />, active: tab === 'inspect', onClick: () => setTab('inspect') },
    { id: 'pending', label: 'Approve Proof', icon: <Wrench className="h-4 w-4" />, active: tab === 'pending', onClick: () => setTab('pending') },
  ];

  return (
    <PortalLayout
      title="Engineer Dashboard"
      subtitle={user?.department ? user.department.label : 'Department Inspections'}
      navItems={nav}
      accentColor="bg-violet-700"
    >
      <div className="space-y-4">
        {isLoading && <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-44" /><Skeleton className="h-44" /></div>}
        {!isLoading && (!tickets || tickets.length === 0) && (
          <EmptyState title="No inspections pending" description="All department items in this view are clear." />
        )}
        <div className="grid gap-3 lg:grid-cols-2">
          {tickets?.map((t) => (
            <TicketCard
              key={t.id}
              ticket={t}
              onClick={() => setSelectedId(t.id)}
              actions={
                <>
                  {t.isRepeatIssue && (
                    <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                      Repeat Issue (90d)
                    </span>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setSelectedId(t.id)}>
                    Inspect / Estimate
                  </Button>
                </>
              }
            />
          ))}
        </div>
      </div>

      <TicketDetailModal
        ticketId={selectedId}
        onClose={() => setSelectedId(null)}
        footerActions={(ticket) => (
          <div className="space-y-4">
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-slate-600">Inspection Cost Estimate</h4>
              <div className="grid gap-2 sm:grid-cols-3">
                <input type="number" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Cost (INR)" className="rounded-control border border-slate-300 px-2.5 py-1.5 text-sm dark:bg-slate-900" />
                <input value={materials} onChange={(e) => setMaterials(e.target.value)} placeholder="Materials" className="rounded-control border border-slate-300 px-2.5 py-1.5 text-sm dark:bg-slate-900" />
                <input type="number" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="Est. hrs" className="rounded-control border border-slate-300 px-2.5 py-1.5 text-sm dark:bg-slate-900" />
              </div>
              <Button size="sm" variant="secondary" loading={estimateMut.isPending} onClick={() => estimateMut.mutate(ticket.id)}>
                Save Estimate
              </Button>
            </div>

            {ticket.status === TicketStatus.RESOLVED_PENDING_VERIFICATION && (
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Inspection approval / rework note..." className="w-full rounded-control border border-slate-300 px-2.5 py-1.5 text-sm dark:bg-slate-900" />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="success" loading={approveMut.isPending} onClick={() => approveMut.mutate(ticket.id)}>
                    <CheckCircle2 className="h-4 w-4" /> Approve Work
                  </Button>
                  <Button size="sm" variant="danger" loading={rejectMut.isPending} onClick={() => rejectMut.mutate(ticket.id)}>
                    <RotateCcw className="h-4 w-4" /> Send Back (Rework)
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      />
    </PortalLayout>
  );
};
