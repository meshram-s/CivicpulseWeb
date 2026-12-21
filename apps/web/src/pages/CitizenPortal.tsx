import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardList,
  Home,
  LocateFixed,
  RotateCcw,
  ThumbsUp,
} from 'lucide-react';
import { Category, CATEGORY_LABELS, TicketStatus, VerificationOutcome } from '@civicpulse/types';
import { apiFetch, ApiError, resolveMediaUrl } from '../lib/api';
import { AuditLogDTO, TicketDTO } from '../types/ticket';
import { PortalLayout, NavItem } from '../components/PortalLayout';
import { Button, CategoryChip, EmptyState, SeverityBadge, Skeleton, StatusBadge } from '../components/ui';
import { TicketCard } from '../components/TicketCard';
import { ReviewStateBanner } from '../components/ReviewStateBanner';
import { SlaTimer } from '../components/SlaTimer';
import { Timeline } from '../components/Timeline';
import { MapView } from '../components/MapView';
import { PhotoUploader } from '../components/PhotoUploader';
import { BeforeAfterSlider } from '../components/BeforeAfterSlider';
import { useAuthStore } from '../stores/authStore';

export const CitizenHomePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState<string>('');

  const { data: reports, isLoading, isError, refetch } = useQuery({
    queryKey: ['my-reports', statusFilter],
    queryFn: async () =>
      (await apiFetch<TicketDTO[]>(`/reports/mine${statusFilter ? `?status=${statusFilter}` : ''}`)).data,
  });

  const [here, setHere] = useState<[number, number]>([19.088, 72.841]); // fallback if GPS is unavailable
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition((pos) => setHere([pos.coords.latitude, pos.coords.longitude]));
  }, []);

  const { data: nearby } = useQuery({
    queryKey: ['geo-nearby-home', here],
    queryFn: async () =>
      (await apiFetch<Array<{ id: string; ticketNo: string; title: string; lat: number; lng: number; severityLabel: string; reportCount: number }>>(`/geo/nearby?lat=${here[0]}&lng=${here[1]}&radiusM=1500`)).data,
  });

  const nav: NavItem[] = [
    { id: 'home', label: 'Home', icon: <Home className="h-4 w-4" />, active: true, to: '/citizen' },
    { id: 'report', label: t('reportIssue'), icon: <Camera className="h-4 w-4" />, to: '/citizen/report' },
  ];

  return (
    <PortalLayout title="CivicPulse Citizen" subtitle="Report & track civic issues" navItems={nav} mobileBottomNav>
      <div className="space-y-5">
        <div className="rounded-card bg-gradient-to-r from-primary to-blue-700 p-5 text-white shadow-card">
          <h2 className="text-lg font-bold">Spot a pothole, leak, or outage?</h2>
          <p className="mt-1 text-xs text-blue-100">Submit in 3 quick steps with photo + auto GPS.</p>
          <Button
            variant="secondary"
            size="lg"
            className="mt-4 w-full sm:w-auto font-bold text-primary"
            onClick={() => navigate('/citizen/report')}
          >
            <Camera className="h-5 w-5" /> {t('reportIssue')}
          </Button>
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-bold">{t('nearbyIssues')}</h3>
          <MapView key={here.join()} center={here} height="240px" markers={nearby || []} onMarkerClick={(id) => navigate(`/citizen/tickets/${id}`)} />
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <ClipboardList className="h-4 w-4 text-primary" /> {t('myReports')}
            </h3>
            <select
              aria-label="Filter reports by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
            >
              <option value="">All statuses</option>
              {Object.values(TicketStatus).map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>

          {isLoading && <div className="space-y-3"><Skeleton className="h-32" /><Skeleton className="h-32" /></div>}
          {isError && (
            <EmptyState
              title="Unable to load your reports"
              description="Check your connection and try again."
              action={<Button size="sm" onClick={() => refetch()}>Retry</Button>}
            />
          )}
          {!isLoading && !isError && (!reports || reports.length === 0) && (
            <EmptyState
              title={t('noIssuesYet')}
              description="When you report or support an issue, you can track its live SLA timer here."
              action={<Button onClick={() => navigate('/citizen/report')}>{t('reportIssue')}</Button>}
            />
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {reports?.map((ticket) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                onClick={() => navigate(`/citizen/tickets/${ticket.id}`)}
              />
            ))}
          </div>
        </section>
      </div>
    </PortalLayout>
  );
};

export const CitizenReportFlow: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pushToast } = useAuthStore();
  const qc = useQueryClient();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [photos, setPhotos] = useState<File[]>([]);
  const [lat, setLat] = useState(19.0885);
  const [lng, setLng] = useState(72.841);
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Category>(Category.ROADS_PWD);
  const [suggestedNote, setSuggestedNote] = useState<string | null>(null);
  const [rainfallFlag, setRainfallFlag] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [pinSet, setPinSet] = useState(false);
  const movedByHand = useRef(false);

  const captureGps = (auto = false) => {
    if (!navigator.geolocation) {
      pushToast('GPS not supported on this device; drag the map pin manually.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // A slow automatic fix must not override a pin the user already placed
        if (auto && movedByHand.current) return;
        setPinSet(true);
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        pushToast('GPS coordinates captured', 'success');
      },
      () => pushToast('Location permission denied — drag the pin to adjust.', 'warning'),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  useEffect(() => {
    if (step === 2 && !pinSet) captureGps(true);
  }, [step]);

  const requirePin = () => {
    if (pinSet) return true;
    pushToast('Set the location first: tap the map or use GPS.', 'warning');
    setStep(2);
    return false;
  };

  // Auto-suggest category from EN/HI/MR text
  useEffect(() => {
    if (description.trim().length < 5) return;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ category: Category; subType: string; confidence: number }>('/geo/suggest-category', {
          method: 'POST',
          body: JSON.stringify({ description }),
        });
        if (res.data.confidence >= 0.6) {
          setCategory(res.data.category);
          setSuggestedNote(`Auto-suggested: ${CATEGORY_LABELS[res.data.category]} (${Math.round(res.data.confidence * 100)}%)`);
        }
      } catch {
        // Optional suggestion
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [description]);

  // Duplicate suggestion check
  const { data: nearbyDuplicates } = useQuery({
    queryKey: ['nearby-dup', lat, lng, category],
    queryFn: async () =>
      (
        await apiFetch<
          Array<{ id: string; ticketNo: string; title: string; distanceM: number; reportCount: number }>
        >(`/geo/nearby?lat=${lat}&lng=${lng}&radiusM=120&category=${category}`)
      ).data,
    enabled: step >= 2 && pinSet,
  });

  const supportMutation = useMutation({
    mutationFn: (ticketId: string) =>
      apiFetch(`/reports/${ticketId}/support`, {
        method: 'POST',
        body: JSON.stringify({ comment: description || 'I am facing this same issue.' }),
      }),
    onSuccess: (_res, ticketId) => {
      pushToast('Supported existing issue! Its priority has been boosted.', 'success');
      qc.invalidateQueries({ queryKey: ['my-reports'] });
      navigate(`/citizen/tickets/${ticketId}`);
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Could not support issue', 'error'),
  });

  const handleSubmit = async () => {
    if (!requirePin()) return;
    if (description.trim().length < 5) {
      pushToast('Please describe the issue (at least 5 characters).', 'warning');
      setStep(2);
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData();
      photos.forEach((f) => form.append('photos', f));
      form.append('description', description.trim());
      form.append('category', category);
      form.append('lat', String(lat));
      form.append('lng', String(lng));
      // The API needs at least 3 characters, so fall back to the coordinates
      form.append('address', address.trim().length >= 3 ? address.trim() : `Pinned location (${lat}, ${lng})`);
      form.append('rainfallFlag', String(rainfallFlag));

      const res = await apiFetch<{ ticketId: string; ticketNo: string; merged: boolean }>('/reports', {
        method: 'POST',
        body: form,
      });
      qc.invalidateQueries({ queryKey: ['my-reports'] });
      pushToast(
        res.data.merged
          ? `Merged with existing ticket ${res.data.ticketNo} — priority boosted!`
          : `Report submitted: ${res.data.ticketNo}`,
        'success',
      );
      navigate(`/citizen/tickets/${res.data.ticketId}`);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'Submission failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const nav: NavItem[] = [
    { id: 'home', label: 'Home', icon: <Home className="h-4 w-4" />, to: '/citizen' },
    { id: 'report', label: t('reportIssue'), icon: <Camera className="h-4 w-4" />, active: true, to: '/citizen/report' },
  ];

  return (
    <PortalLayout title="Report Civic Issue" subtitle={`Step ${step} of 3`} navItems={nav} mobileBottomNav>
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center gap-2 text-xs font-semibold">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setStep(n as 1 | 2 | 3)}
              className={`flex-1 rounded-full py-2 text-center transition ${
                step === n ? 'bg-primary text-white' : step > n ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {n}. {n === 1 ? t('stepPhotos') : n === 2 ? t('stepDetails') : t('stepReview')}
            </button>
          ))}
        </div>

        <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card dark:border-slate-700 dark:bg-slate-800 space-y-4">
          {step === 1 && (
            <>
              <h2 className="text-base font-bold">Capture or upload photos (up to 5)</h2>
              <p className="text-xs text-slate-500">Images are automatically compressed client-side and checked server-side.</p>
              <PhotoUploader files={photos} onChange={setPhotos} maxFiles={5} />
              <div className="flex justify-end pt-2">
                <Button size="lg" onClick={() => setStep(2)}>Next: Location &amp; Details</Button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Pin exact location</h2>
                <Button variant="secondary" size="sm" onClick={() => { movedByHand.current = false; captureGps(); }}>
                  <LocateFixed className="h-4 w-4" /> Use GPS
                </Button>
              </div>
              <MapView
                height="260px"
                draggablePin={[lat, lng]}
                onPinChange={(newLat, newLng) => {
                  movedByHand.current = true;
                  setPinSet(true);
                  setLat(newLat);
                  setLng(newLng);
                }}
              />
              <p className="text-[11px] text-slate-500">{pinSet ? `Lat ${lat}, Lng ${lng}. Drag the pin or tap the map to adjust.` : 'Location not set. Use GPS or tap the map where the issue is.'}</p>

              <div>
                <label className="mb-1 block text-xs font-medium">Address / Landmark</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <label className="text-xs font-medium">Description (EN / HI / MR)</label>
                  <span className="text-[11px] text-slate-500">{description.length}/300</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the issue (e.g. Deep pothole near school gate / सड़क पर गड्ढा)..."
                  className="w-full rounded-control border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
                />
                {suggestedNote && <p className="mt-1 text-xs font-medium text-primary">{suggestedNote}</p>}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Category)}
                    className="w-full rounded-control border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
                  >
                    {Object.values(Category).map((c) => (
                      <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                    ))}
                  </select>
                </div>
                {category === Category.WATER_SUPPLY && (
                  <label className="flex items-center gap-2 pt-5 text-xs">
                    <input type="checkbox" checked={rainfallFlag} onChange={(e) => setRainfallFlag(e.target.checked)} />
                    Active rainfall / recent storm
                  </label>
                )}
              </div>

              {nearbyDuplicates && nearbyDuplicates.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 dark:bg-amber-950/30">
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Similar issue already reported nearby! Support it instead?
                  </p>
                  {nearbyDuplicates.slice(0, 2).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 rounded bg-white p-2 text-xs shadow-sm dark:bg-slate-800">
                      <div>
                        <span className="font-mono font-semibold text-primary">{d.ticketNo}</span> · {d.distanceM} m away
                        <p className="text-slate-600 dark:text-slate-300">{d.title} ({d.reportCount} reports)</p>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => supportMutation.mutate(d.id)}>
                        <ThumbsUp className="h-3.5 w-3.5" /> Support
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between pt-2">
                <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
                <Button size="lg" onClick={() => requirePin() && setStep(3)}>Next: Review</Button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="text-base font-bold">Review &amp; Submit</h2>
              <div className="space-y-2 rounded-lg bg-slate-50 p-4 text-sm dark:bg-slate-900/60">
                <p><strong>Category:</strong> {CATEGORY_LABELS[category]}</p>
                <p><strong>Location:</strong> {address || 'No landmark'} {pinSet ? `(${lat}, ${lng})` : '(location not set)'}</p>
                <p><strong>Description:</strong> {description || '—'}</p>
                <p><strong>Photos attached:</strong> {photos.length}</p>
              </div>
              <div className="flex justify-between pt-2">
                <Button variant="secondary" onClick={() => setStep(2)}>Back</Button>
                <Button size="lg" loading={submitting} onClick={handleSubmit}>
                  {t('submitReport')}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </PortalLayout>
  );
};

export const CitizenTicketDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { pushToast } = useAuthStore();
  const [comment, setComment] = useState('');

  const { data: ticket, isLoading, isError } = useQuery({
    queryKey: ['ticket', id],
    queryFn: async () => (await apiFetch<TicketDTO>(`/tickets/${id}`)).data,
    enabled: Boolean(id),
  });

  const { data: timeline } = useQuery({
    queryKey: ['timeline', id],
    queryFn: async () => (await apiFetch<AuditLogDTO[]>(`/tickets/${id}/timeline`)).data,
    enabled: Boolean(id),
  });

  const verifyMutation = useMutation({
    mutationFn: (outcome: VerificationOutcome) =>
      apiFetch(`/tickets/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ outcome, comment }),
      }),
    onSuccess: (_res, outcome) => {
      pushToast(outcome === VerificationOutcome.CONFIRMED ? 'Fix verified — thank you!' : 'Ticket re-opened for inspection.', 'success');
      qc.invalidateQueries({ queryKey: ['ticket', id] });
      qc.invalidateQueries({ queryKey: ['timeline', id] });
      qc.invalidateQueries({ queryKey: ['my-reports'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Action failed', 'error'),
  });

  const beforeImg = ticket?.media?.find((m) => m.kind === 'BEFORE')?.url;
  const afterImg = ticket?.media?.find((m) => m.kind === 'AFTER')?.url;

  return (
    <PortalLayout title="Ticket Tracking" subtitle={ticket?.ticketNo} mobileBottomNav>
      <div className="mx-auto max-w-3xl space-y-5">
        <button type="button" onClick={() => navigate('/citizen')} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Reports
        </button>

        {isLoading && <Skeleton className="h-64" />}
        {isError && <EmptyState title="Ticket not found or access denied" />}

        {ticket && (
          <div className="space-y-4">
            <div className="rounded-card border border-slate-200 bg-white p-5 shadow-card dark:border-slate-700 dark:bg-slate-800 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-primary">{ticket.ticketNo}</span>
                <CategoryChip category={ticket.category} />
                <SeverityBadge label={ticket.severityLabel} score={ticket.severityScore} />
                <StatusBadge status={ticket.status} />
              </div>
              <h2 className="text-lg font-bold">{ticket.title}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">{ticket.description}</p>
              <p className="text-xs text-slate-500">
                {ticket.address} · <strong>{ticket.reportCount}</strong> {ticket.reportCount === 1 ? 'person' : 'people'} reported this
              </p>

              <ReviewStateBanner
                reviewedAt={ticket.reviewedAt}
                reviewedByName={ticket.reviewedBy?.name}
                reviewDueAt={ticket.reviewDueAt}
                resolveDueAt={ticket.resolveDueAt}
                slaPausedTotalMs={ticket.slaPausedTotalMs}
              />
              <SlaTimer
                slaState={ticket.slaState}
                resolveDueAt={ticket.resolveDueAt}
                createdAt={ticket.createdAt}
                slaPausedTotalMs={ticket.slaPausedTotalMs}
                actualResolveMs={ticket.actualResolveMs}
                elapsedPercent={ticket.elapsedPercent}
                isResolveOverdue={ticket.isResolveOverdue}
                estimatedResolveHours={ticket.estimatedResolveHours}
              />

              {ticket.status === TicketStatus.RESOLVED_PENDING_VERIFICATION && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 p-4 space-y-3 dark:bg-teal-950/30">
                  <p className="text-sm font-semibold text-teal-900 dark:text-teal-200">
                    Work marked resolved — please verify the repair
                  </p>
                  <input
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Optional feedback comment..."
                    className="w-full rounded-control border border-teal-300 bg-white px-3 py-2 text-sm dark:bg-slate-900"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button variant="success" loading={verifyMutation.isPending} onClick={() => verifyMutation.mutate(VerificationOutcome.CONFIRMED)}>
                      <CheckCircle2 className="h-4 w-4" /> Verify Fix
                    </Button>
                    <Button variant="danger" loading={verifyMutation.isPending} onClick={() => verifyMutation.mutate(VerificationOutcome.REOPENED)}>
                      <RotateCcw className="h-4 w-4" /> Re-open Issue
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {beforeImg && afterImg && (
              <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
                <BeforeAfterSlider beforeUrl={beforeImg} afterUrl={afterImg} />
              </div>
            )}

            {ticket.media && ticket.media.filter((m) => m.kind === 'REPORT').length > 0 && (
              <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
                <h3 className="mb-2 text-sm font-semibold">Submitted Photos</h3>
                <div className="flex flex-wrap gap-2">
                  {ticket.media.filter((m) => m.kind === 'REPORT').map((m) => (
                    <img key={m.id} src={resolveMediaUrl(m.url)} alt="Report evidence" className="h-24 w-24 rounded-lg object-cover border" />
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
              <h3 className="mb-3 text-sm font-semibold">Complaint Location</h3>
              <MapView
                height="240px"
                center={[ticket.lat, ticket.lng]}
                zoom={15}
                markers={[{ id: ticket.id, ticketNo: ticket.ticketNo, title: ticket.title, lat: ticket.lat, lng: ticket.lng, severityLabel: ticket.severityLabel }]}
              />
            </div>

            <div className="rounded-card border border-slate-200 bg-white p-4 shadow-card dark:border-slate-700 dark:bg-slate-800">
              <h3 className="mb-3 text-sm font-semibold">Tracking Timeline</h3>
              <Timeline events={timeline || []} />
            </div>
          </div>
        )}
      </div>
    </PortalLayout>
  );
};