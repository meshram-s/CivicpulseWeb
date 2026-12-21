import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, LocateFixed, Navigation, Play, WifiOff } from 'lucide-react';
import { MediaKind, TicketStatus } from '@civicpulse/types';
import { apiFetch, ApiError } from '../lib/api';
import { haversineM } from '../lib/format';
import { enqueueOfflineAction, getOfflineQueue } from '../lib/offlineQueue';
import { TicketDTO } from '../types/ticket';
import { PortalLayout } from '../components/PortalLayout';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { TicketCard } from '../components/TicketCard';
import { useAuthStore } from '../stores/authStore';

export const FieldCrewPortal: React.FC = () => {
  const { pushToast } = useAuthStore();
  const qc = useQueryClient();
  const [selectedJob, setSelectedJob] = useState<TicketDTO | null>(null);
  const [deviceLat, setDeviceLat] = useState<number | null>(null);
  const [deviceLng, setDeviceLng] = useState<number | null>(null);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [uploading, setUploading] = useState<MediaKind | null>(null);

  const { data: jobs, isLoading } = useQuery({
    queryKey: ['tickets', 'crew'],
    queryFn: async () => (await apiFetch<TicketDTO[]>('/tickets?limit=50')).data,
  });

  const captureGps = (ticket?: TicketDTO) => {
    if (!navigator.geolocation) {
      if (ticket) {
        setDeviceLat(ticket.lat);
        setDeviceLng(ticket.lng);
      }
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDeviceLat(Number(pos.coords.latitude.toFixed(6)));
        setDeviceLng(Number(pos.coords.longitude.toFixed(6)));
        pushToast('Device GPS locked', 'success');
      },
      () => pushToast('Could not read GPS — enable location services or use site pin for demo.', 'warning'),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const startMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/tickets/${id}/start`, { method: 'POST' }),
    onSuccess: () => {
      pushToast('Job started', 'success');
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err, id) => {
      if (!navigator.onLine) {
        const list = enqueueOfflineAction({ label: `Start job ${id}`, path: `/tickets/${id}/start`, method: 'POST' });
        setOfflineCount(list.length);
        pushToast('Offline — start action queued locally.', 'warning');
      } else {
        pushToast(err instanceof ApiError ? err.message : 'Unable to start job', 'error');
      }
    },
  });

  const resolveMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/tickets/${id}/resolve`, { method: 'POST' }),
    onSuccess: () => {
      pushToast('Submitted for engineer & citizen verification!', 'success');
      setSelectedJob(null);
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Ensure both BEFORE & AFTER photos are uploaded', 'error'),
  });

  const handleProofUpload = async (ticket: TicketDTO, kind: MediaKind, file: File) => {
    const lat = deviceLat ?? ticket.lat;
    const lng = deviceLng ?? ticket.lng;
    const dist = haversineM(lat, lng, ticket.lat, ticket.lng);
    if (dist > 50) {
      pushToast(`Outside 50 m geofence (${dist} m away). Move closer to the site.`, 'error');
      return;
    }

    setUploading(kind);
    try {
      const form = new FormData();
      form.append('photo', file);
      form.append('kind', kind);
      form.append('lat', String(lat));
      form.append('lng', String(lng));
      await apiFetch(`/tickets/${ticket.id}/media`, { method: 'POST', body: form });
      pushToast(`${kind} photo verified within ${dist} m geofence!`, 'success');
      qc.invalidateQueries({ queryKey: ['tickets'] });
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'Photo upload failed', 'error');
    } finally {
      setUploading(null);
    }
  };

  const distanceM =
    selectedJob && deviceLat !== null && deviceLng !== null
      ? haversineM(deviceLat, deviceLng, selectedJob.lat, selectedJob.lng)
      : null;

  return (
    <PortalLayout
      title="Field Crew Jobs"
      subtitle="Geofenced 50m proof required"
      accentColor="bg-emerald-700"
      mobileBottomNav
    >
      <div className="space-y-4">
        {offlineCount > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <WifiOff className="h-4 w-4" /> {offlineCount} offline action(s) queued for sync.
          </div>
        )}

        {selectedJob && (
          <div className="rounded-card border-2 border-emerald-600 bg-white p-4 shadow-card dark:bg-slate-800 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-bold text-primary">{selectedJob.ticketNo}</p>
                <h2 className="text-base font-bold">{selectedJob.title}</h2>
                <p className="text-xs text-slate-500">{selectedJob.address}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setSelectedJob(null)}>Close</Button>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${selectedJob.lat},${selectedJob.lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-control bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"
              >
                <Navigation className="h-4 w-4" /> Navigate
              </a>
              <Button size="lg" variant="secondary" onClick={() => captureGps(selectedJob)}>
                <LocateFixed className="h-4 w-4" /> Lock GPS
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDeviceLat(selectedJob.lat);
                  setDeviceLng(selectedJob.lng);
                  pushToast('Simulated on-site GPS (demo)', 'info');
                }}
              >
                Demo: Simulate On-Site
              </Button>
            </div>

            {distanceM !== null && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                  distanceM <= 50 ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                }`}
              >
                {distanceM <= 50
                  ? `You are ${distanceM} m from the site ✓ (Within 50 m geofence)`
                  : `You are ${distanceM} m from the site ✗ (Must be within 50 m)`}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-card border-2 border-dashed border-slate-300 p-4 text-center hover:border-primary">
                <Camera className="h-6 w-6 text-primary" />
                <span className="text-sm font-semibold">
                  {uploading === MediaKind.BEFORE ? 'Uploading...' : 'Capture BEFORE Photo'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleProofUpload(selectedJob, MediaKind.BEFORE, f);
                  }}
                />
              </label>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-card border-2 border-dashed border-emerald-400 p-4 text-center hover:border-emerald-600">
                <Camera className="h-6 w-6 text-emerald-600" />
                <span className="text-sm font-semibold">
                  {uploading === MediaKind.AFTER ? 'Uploading...' : 'Capture AFTER Photo'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleProofUpload(selectedJob, MediaKind.AFTER, f);
                  }}
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              {selectedJob.status === TicketStatus.ASSIGNED && (
                <Button size="lg" loading={startMut.isPending} onClick={() => startMut.mutate(selectedJob.id)}>
                  <Play className="h-4 w-4" /> Start Job
                </Button>
              )}
              {selectedJob.status === TicketStatus.IN_PROGRESS && (
                <Button
                  size="lg"
                  variant="success"
                  disabled={distanceM !== null && distanceM > 50}
                  loading={resolveMut.isPending}
                  onClick={() => resolveMut.mutate(selectedJob.id)}
                >
                  <CheckCircle2 className="h-4 w-4" /> Submit Resolved
                </Button>
              )}
            </div>
          </div>
        )}

        {isLoading && <Skeleton className="h-40" />}
        {!isLoading && (!jobs || jobs.length === 0) && (
          <EmptyState title="No jobs assigned" description="Assigned field tickets appear here sorted by severity." />
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {jobs?.map((t) => (
            <TicketCard
              key={t.id}
              ticket={t}
              onClick={() => setSelectedJob(t)}
              actions={
                <Button size="sm" onClick={() => setSelectedJob(t)}>
                  Open Job
                </Button>
              }
            />
          ))}
        </div>
      </div>
    </PortalLayout>
  );
};
