import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardCheck, Layers, Map as MapIcon, UserPlus, XCircle } from 'lucide-react';
import { Category, CATEGORY_LABELS } from '@civicpulse/types';
import { apiFetch, ApiError } from '../lib/api';
import { TicketDTO } from '../types/ticket';
import { PortalLayout, NavItem } from '../components/PortalLayout';
import { Button, EmptyState, Skeleton, StatCard } from '../components/ui';
import { TicketCard } from '../components/TicketCard';
import { MapView } from '../components/MapView';
import { TicketDetailModal } from './TicketDetailModal';
import { useAuthStore } from '../stores/authStore';

export const WardOfficerPortal: React.FC = () => {
  const { user, pushToast } = useAuthStore();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'triage' | 'map' | 'all'>('triage');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [heatmap, setHeatmap] = useState(true);
  const [assignTicket, setAssignTicket] = useState<TicketDTO | null>(null);
  const [assigneeId, setAssigneeId] = useState('');
  const [contractorId, setContractorId] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [recatId, setRecatId] = useState<string | null>(null);
  const [recatValue, setRecatValue] = useState<Category>(Category.ROADS_PWD);

  const { data: tickets, isLoading } = useQuery({
    queryKey: ['tickets', 'ward', tab],
    queryFn: async () =>
      (await apiFetch<TicketDTO[]>(`/tickets?limit=60${tab === 'triage' ? '&unreviewed=true' : ''}`)).data,
  });

  const { data: overview } = useQuery({
    queryKey: ['analytics', 'ward'],
    queryFn: async () =>
      (await apiFetch<{ openTickets: number; breachedOpen: number; avgTimeToReviewHours: number; avgTimeToResolveHours: number }>('/analytics/overview')).data,
  });

  const { data: directory } = useQuery({
    queryKey: ['staff-directory'],
    queryFn: async () =>
      (
        await apiFetch<{
          crew: Array<{ id: string; name: string; role: string }>;
          contractors: Array<{ id: string; firmName: string; rating: number }>;
        }>('/admin/staff-directory')
      ).data,
  });

  const reviewMut = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'APPROVE' | 'REJECT'; reason?: string }) =>
      apiFetch(`/tickets/${id}/review`, { method: 'PATCH', body: JSON.stringify({ action, reason }) }),
    onSuccess: () => {
      pushToast('Ticket review updated', 'success');
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Review failed', 'error'),
  });

  const recatMut = useMutation({
    mutationFn: ({ id, category }: { id: string; category: Category }) =>
      apiFetch(`/tickets/${id}/category`, { method: 'PATCH', body: JSON.stringify({ category, reason: 'Ward officer recategorized' }) }),
    onSuccess: () => {
      pushToast('Category updated', 'success');
      setRecatId(null);
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
  });

  const assignMut = useMutation({
    mutationFn: () =>
      apiFetch(`/tickets/${assignTicket!.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assigneeId: assigneeId || undefined,
          contractorId: contractorId || undefined,
          note: assignNote || undefined,
        }),
      }),
    onSuccess: () => {
      pushToast('Ticket assigned successfully', 'success');
      setAssignTicket(null);
      setAssigneeId('');
      setContractorId('');
      setAssignNote('');
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Assignment failed', 'error'),
  });

  const nav: NavItem[] = [
    { id: 'triage', label: 'Triage Queue', icon: <ClipboardCheck className="h-4 w-4" />, active: tab === 'triage', onClick: () => setTab('triage') },
    { id: 'map', label: 'Ward Map & Heat', icon: <MapIcon className="h-4 w-4" />, active: tab === 'map', onClick: () => setTab('map') },
    { id: 'all', label: 'All Ward Tickets', icon: <Layers className="h-4 w-4" />, active: tab === 'all', onClick: () => setTab('all') },
  ];

  return (
    <PortalLayout
      title="Ward Officer Dashboard"
      subtitle={user?.ward ? user.ward.name : 'Assigned Ward Scope'}
      navItems={nav}
      accentColor="bg-indigo-700"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Open in Ward" value={overview?.openTickets ?? '—'} accent="blue" />
          <StatCard label="Breached SLA" value={overview?.breachedOpen ?? '—'} accent="red" />
          <StatCard label="Avg Review Time" value={overview ? `${overview.avgTimeToReviewHours}h` : '—'} accent="amber" />
          <StatCard label="Avg Resolve Time" value={overview ? `${overview.avgTimeToResolveHours}h` : '—'} accent="green" />
        </div>

        {tab === 'map' && (
          <MapView
            height="480px"
            showHeatmap={heatmap}
            onToggleHeatmap={() => setHeatmap((h) => !h)}
            markers={(tickets || []).map((t) => ({
              id: t.id,
              ticketNo: t.ticketNo,
              title: t.title,
              lat: t.lat,
              lng: t.lng,
              severityLabel: t.severityLabel,
              reportCount: t.reportCount,
              isSuspectedLeak: t.isSuspectedLeak,
            }))}
            onMarkerClick={(id) => setSelectedId(id)}
          />
        )}

        {tab !== 'map' && (
          <>
            {isLoading && <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-44" /><Skeleton className="h-44" /></div>}
            {!isLoading && (!tickets || tickets.length === 0) && (
              <EmptyState title="Queue is clear!" description="No tickets match this view right now." />
            )}
            <div className="grid gap-3 lg:grid-cols-2">
              {tickets?.map((t) => (
                <TicketCard
                  key={t.id}
                  ticket={t}
                  onClick={() => setSelectedId(t.id)}
                  actions={
                    <>
                      {!t.reviewedAt && (
                        <>
                          <Button size="sm" variant="success" onClick={() => reviewMut.mutate({ id: t.id, action: 'APPROVE' })}>
                            <Check className="h-3.5 w-3.5" /> Verify
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              const reason = window.prompt('Rejection reason (required):');
                              if (reason) reviewMut.mutate({ id: t.id, action: 'REJECT', reason });
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </Button>
                        </>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => { setRecatId(t.id); setRecatValue(t.category); }}>
                        Recategorize
                      </Button>
                      <Button size="sm" onClick={() => setAssignTicket(t)}>
                        <UserPlus className="h-3.5 w-3.5" /> Assign
                      </Button>
                    </>
                  }
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Assign Modal */}
      {assignTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setAssignTicket(null)}>
          <div className="w-full max-w-md rounded-card bg-white p-5 shadow-xl dark:bg-slate-800 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold">Assign {assignTicket.ticketNo}</h3>
            <div>
              <label className="mb-1 block text-xs font-medium">Field Crew / Engineer</label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full rounded-control border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
              >
                <option value="">— Optional —</option>
                {directory?.crew.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.role.replace(/_/g, ' ')})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">External Contractor</label>
              <select
                value={contractorId}
                onChange={(e) => setContractorId(e.target.value)}
                className="w-full rounded-control border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
              >
                <option value="">— Optional —</option>
                {directory?.contractors.map((c) => (
                  <option key={c.id} value={c.id}>{c.firmName} (★ {c.rating})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Dispatch Note</label>
              <textarea
                rows={2}
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAssignTicket(null)}>Cancel</Button>
              <Button loading={assignMut.isPending} onClick={() => assignMut.mutate()}>Confirm Assignment</Button>
            </div>
          </div>
        </div>
      )}

      {/* Recategorize Modal */}
      {recatId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setRecatId(null)}>
          <div className="w-full max-w-sm rounded-card bg-white p-5 shadow-xl dark:bg-slate-800 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold">Recategorize Ticket</h3>
            <select
              value={recatValue}
              onChange={(e) => setRecatValue(e.target.value as Category)}
              className="w-full rounded-control border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-slate-900"
            >
              {Object.values(Category).map((c) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRecatId(null)}>Cancel</Button>
              <Button loading={recatMut.isPending} onClick={() => recatMut.mutate({ id: recatId, category: recatValue })}>Save</Button>
            </div>
          </div>
        </div>
      )}

      <TicketDetailModal ticketId={selectedId} onClose={() => setSelectedId(null)} />
    </PortalLayout>
  );
};
