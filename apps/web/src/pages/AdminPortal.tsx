import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Bot,
  Download,
  FileText,
  Flame,
  LayoutDashboard,
  Printer,
  Settings,
  ShieldAlert,
  Sliders,
  Upload,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { Category, Role, SeverityLabel } from '@civicpulse/types';
import { apiFetch, ApiError } from '../lib/api';
import { downloadTextFile, formatRelativeTime } from '../lib/format';
import { AuditLogDTO, TicketDTO } from '../types/ticket';
import { PortalLayout, NavItem } from '../components/PortalLayout';
import { Button, ChartCard, Skeleton, StatCard } from '../components/ui';
import { MapView } from '../components/MapView';
import { TicketDetailModal } from './TicketDetailModal';
import { useAuthStore } from '../stores/authStore';

const CAT_COLORS = ['#7C3AED', '#059669', '#D97706', '#0284C7'];

type AdminTab = 'overview' | 'ai' | 'users' | 'sla' | 'audit';

export const AdminPortal: React.FC<{ initialTab?: AdminTab }> = ({ initialTab = 'overview' }) => {
  const { pushToast } = useAuthStore();
  const qc = useQueryClient();
  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [heatmap, setHeatmap] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  // Analytics queries
  const { data: overview, isLoading: overviewLoading } = useQuery({
    queryKey: ['analytics', 'overview'],
    queryFn: async () =>
      (
        await apiFetch<{
          totalTickets: number;
          openTickets: number;
          resolvedToday: number;
          breachedOpen: number;
          escalatedCount: number;
          repeatIssues: number;
          slaCompliancePct: number;
          avgTimeToReviewHours: number;
          avgTimeToResolveHours: number;
          byCategory: Array<{ category: string; count: number }>;
        }>('/analytics/overview')
      ).data,
  });

  const { data: trends } = useQuery({
    queryKey: ['analytics', 'trends'],
    queryFn: async () =>
      (await apiFetch<Array<{ date: string; created: number; resolved: number }>>('/analytics/trends?days=14')).data,
  });

  const { data: depts } = useQuery({
    queryKey: ['analytics', 'depts'],
    queryFn: async () =>
      (
        await apiFetch<
          Array<{ id: string; label: string; total: number; open: number; breachedOpen: number; slaCompliancePct: number }>
        >('/analytics/departments')
      ).data,
  });

  const { data: wards } = useQuery({
    queryKey: ['analytics', 'wards'],
    queryFn: async () =>
      (await apiFetch<Array<{ id: string; code: string; name: string; total: number; open: number; slaCompliancePct: number }>>('/analytics/wards')).data,
  });

  const { data: contractors } = useQuery({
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

  const { data: hotspots } = useQuery({
    queryKey: ['analytics', 'hotspots'],
    queryFn: async () =>
      (
        await apiFetch<
          Array<{ cellKey: string; address: string; wardName: string; category: string; ticketCount: number; totalReports: number; maxSeverity: number }>
        >('/analytics/hotspots')
      ).data,
  });

  const { data: mapClusters } = useQuery({
    queryKey: ['geo-clusters'],
    queryFn: async () =>
      (
        await apiFetch<
          Array<{ id: string; ticketNo: string; title: string; lat: number; lng: number; severityLabel: string; reportCount: number; isSuspectedLeak: boolean }>
        >('/geo/clusters')
      ).data,
  });

  const { data: openTickets } = useQuery({
    queryKey: ['tickets', 'admin-sample'],
    queryFn: async () => (await apiFetch<TicketDTO[]>('/tickets?limit=10')).data,
  });

  const exportCsv = async () => {
    try {
      const res = await apiFetch<string>('/analytics/export?format=csv');
      downloadTextFile('civicpulse-tickets.csv', res.data);
      pushToast('CSV export downloaded', 'success');
    } catch {
      pushToast('CSV export failed', 'error');
    }
  };

  const simulateBreach = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/tickets/${id}/simulate-breach`, { method: 'POST' }),
    onSuccess: () => {
      pushToast('Simulated SLA breach & ran slaWatcher escalation!', 'warning');
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Simulation failed', 'error'),
  });

  // AI Console State
  const videoInputRef = useRef<HTMLInputElement>(null);
  const [aiLat, setAiLat] = useState('19.0885');
  const [aiLng, setAiLng] = useState('72.8410');
  const [aiConf, setAiConf] = useState('0.5');
  const [aiRainfall, setAiRainfall] = useState(false);
  const [aiJobId, setAiJobId] = useState<string | null>(null);
  const [aiJobStatus, setAiJobStatus] = useState<string | null>(null);
  const webcamRef = useRef<HTMLVideoElement>(null);
  const [webcamOn, setWebcamOn] = useState(false);

  const { data: detections } = useQuery({
    queryKey: ['detections'],
    queryFn: async () =>
      (
        await apiFetch<
          Array<{
            id: string;
            sourceType: string;
            className: string;
            confidence: number;
            lat: number;
            lng: number;
            detectedAt: string;
            ticket?: { id: string; ticketNo: string; severityLabel: string; isSuspectedLeak: boolean } | null;
          }>
        >('/detections')
      ).data,
    enabled: tab === 'ai',
  });

  const handleVideoUpload = async (file: File) => {
    try {
      const form = new FormData();
      form.append('video', file);
      form.append('lat', aiLat);
      form.append('lng', aiLng);
      form.append('confidence', aiConf);
      form.append('rainfall', String(aiRainfall));
      const res = await apiFetch<{ jobId: string; status: string }>('/detections/analyze-video', {
        method: 'POST',
        body: form,
      });
      setAiJobId(res.data.jobId);
      setAiJobStatus(res.data.status);
      pushToast(`AI video analysis started (Job ${res.data.jobId.slice(0, 8)})`, 'success');
      window.setTimeout(async () => {
        try {
          const jr = await apiFetch<{ status: string; detectionsCount?: number }>(`/detections/jobs/${res.data.jobId}`);
          setAiJobStatus(`${jr.data.status} (${jr.data.detectionsCount ?? 0} unique)`);
          qc.invalidateQueries({ queryKey: ['detections'] });
          qc.invalidateQueries({ queryKey: ['tickets'] });
        } catch {
          // Ignore poll error
        }
      }, 2000);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'AI service unreachable', 'error');
    }
  };

  const toggleWebcam = async () => {
    if (webcamOn) {
      const stream = webcamRef.current?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
      if (webcamRef.current) webcamRef.current.srcObject = null;
      setWebcamOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (webcamRef.current) webcamRef.current.srcObject = stream;
      setWebcamOn(true);
    } catch {
      pushToast('Camera permission denied or no webcam available.', 'warning');
    }
  };

  // Admin Users
  const { data: users } = useQuery({
    queryKey: ['admin-users'],
    queryFn: async () =>
      (await apiFetch<Array<{ id: string; name: string; email: string; role: Role; isActive: boolean; ward?: { name: string } | null; department?: { label: string } | null }>>('/admin/users')).data,
    enabled: tab === 'users',
  });
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>(Role.WARD_OFFICER);
  const [newPass, setNewPass] = useState('CivicPulse@2026');

  const createUserMut = useMutation({
    mutationFn: () =>
      apiFetch('/admin/users', {
        method: 'POST',
        body: JSON.stringify({ name: newName, email: newEmail, role: newRole, password: newPass }),
      }),
    onSuccess: () => {
      pushToast('Staff user created', 'success');
      setNewName('');
      setNewEmail('');
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => pushToast(err instanceof ApiError ? err.message : 'Create user failed', 'error'),
  });

  // SLA Policies
  const { data: policies } = useQuery({
    queryKey: ['sla-policies'],
    queryFn: async () =>
      (await apiFetch<Array<{ id: string; category: Category; severityLabel: SeverityLabel; reviewMinutes: number; resolveMinutes: number }>>('/admin/sla-policies')).data,
    enabled: tab === 'sla',
  });

  const updatePolicyMut = useMutation({
    mutationFn: (p: { category: Category; severityLabel: SeverityLabel; reviewMinutes: number; resolveMinutes: number }) =>
      apiFetch('/admin/sla-policies', { method: 'PUT', body: JSON.stringify(p) }),
    onSuccess: () => {
      pushToast('SLA policy saved', 'success');
      qc.invalidateQueries({ queryKey: ['sla-policies'] });
    },
  });

  // Audit logs
  const { data: auditLogs } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: async () => (await apiFetch<AuditLogDTO[]>('/admin/audit?limit=50')).data,
    enabled: tab === 'audit',
  });

  const nav: NavItem[] = [
    { id: 'overview', label: 'City Analytics', icon: <LayoutDashboard className="h-4 w-4" />, active: tab === 'overview', onClick: () => setTab('overview') },
    { id: 'ai', label: 'AI Detection Console', icon: <Bot className="h-4 w-4" />, active: tab === 'ai', onClick: () => setTab('ai') },
    { id: 'users', label: 'Users & Roles', icon: <Users className="h-4 w-4" />, active: tab === 'users', onClick: () => setTab('users') },
    { id: 'sla', label: 'SLA & Weights', icon: <Sliders className="h-4 w-4" />, active: tab === 'sla', onClick: () => setTab('sla') },
    { id: 'audit', label: 'Audit Log', icon: <FileText className="h-4 w-4" />, active: tab === 'audit', onClick: () => setTab('audit') },
  ];

  return (
    <PortalLayout
      title="Commissioner & Admin Console"
      subtitle="City-wide SLA compliance, AI detection & governance"
      navItems={nav}
      accentColor="bg-slate-900"
    >
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <h2 className="text-lg font-bold">Executive Overview</h2>
            <div className="flex flex-wrap gap-2">
              {openTickets?.[0] && (
                <Button size="sm" variant="danger" onClick={() => simulateBreach.mutate(openTickets[0].id)}>
                  <Zap className="h-3.5 w-3.5" /> Demo: Simulate SLA Breach
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={exportCsv}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> Print Report
              </Button>
            </div>
          </div>

          {overviewLoading && <Skeleton className="h-28" />}
          {overview && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
              <StatCard label="Total" value={overview.totalTickets} accent="blue" />
              <StatCard label="Open" value={overview.openTickets} accent="amber" />
              <StatCard label="Resolved Today" value={overview.resolvedToday} accent="green" />
              <StatCard label="SLA Compliance" value={`${overview.slaCompliancePct}%`} accent="green" />
              <StatCard label="Avg Review / Fix" value={`${overview.avgTimeToReviewHours}h / ${overview.avgTimeToResolveHours}h`} accent="slate" />
              <StatCard label="Escalated / Breached" value={`${overview.escalatedCount} / ${overview.breachedOpen}`} accent="red" icon={<ShieldAlert className="h-4 w-4" />} />
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <ChartCard title="14-Day Ticket Trend" className="lg:col-span-2">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trends || []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" tickFormatter={(v) => String(v).slice(5)} />
                    <YAxis />
                    <Tooltip />
                    <Line type="monotone" dataKey="created" stroke="#1D4ED8" strokeWidth={2} name="Reported" />
                    <Line type="monotone" dataKey="resolved" stroke="#16A34A" strokeWidth={2} name="Resolved" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="By Category">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={overview?.byCategory || []} dataKey="count" nameKey="category" outerRadius={85} label>
                      {(overview?.byCategory || []).map((_, i) => (
                        <Cell key={i} fill={CAT_COLORS[i % CAT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Department Comparison">
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={depts || []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="open" fill="#F59E0B" name="Open" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="slaCompliancePct" fill="#16A34A" name="SLA %" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="City Heatmap & Hotspots">
              <MapView
                height="240px"
                markers={mapClusters || []}
                showHeatmap={heatmap}
                onToggleHeatmap={() => setHeatmap((h) => !h)}
                onMarkerClick={(id) => setSelectedTicketId(id)}
              />
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Contractor Scorecards">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b text-slate-500">
                      <th className="py-2 pr-2">Firm</th>
                      <th className="py-2 pr-2">SLA %</th>
                      <th className="py-2 pr-2">Breaches</th>
                      <th className="py-2">Penalty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contractors?.map((c) => (
                      <tr key={c.id} className="border-b last:border-0">
                        <td className="py-2 pr-2 font-medium">{c.firmName} (★ {c.rating})</td>
                        <td className="py-2 pr-2 text-success font-semibold">{c.slaCompliancePct}%</td>
                        <td className="py-2 pr-2 text-danger">{c.slaBreaches}</td>
                        <td className="py-2">₹{c.penaltyAmount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>

            <ChartCard title="Top Hotspot Locations" subtitle="Clustered density by ~110m cells">
              <div className="space-y-2">
                {hotspots?.slice(0, 6).map((h) => (
                  <div key={h.cellKey} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-900">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{h.address}</p>
                      <p className="text-slate-500">{h.wardName} · {h.category}</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-800">
                      <Flame className="h-3 w-3" /> {h.totalReports}
                    </span>
                  </div>
                ))}
              </div>
            </ChartCard>
          </div>

          {wards && wards.length > 0 && (
            <ChartCard title="Ward Leaderboard">
              <div className="grid gap-3 sm:grid-cols-2">
                {wards.map((w) => (
                  <div key={w.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                    <div>
                      <p className="font-semibold">{w.name}</p>
                      <p className="text-xs text-slate-500">{w.total} total · {w.open} open</p>
                    </div>
                    <span className="text-lg font-bold text-success">{w.slaCompliancePct}%</span>
                  </div>
                ))}
              </div>
            </ChartCard>
          )}
        </div>
      )}

      {tab === 'ai' && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Upload Dashcam / CCTV Video" subtitle="Proxied to FastAPI YOLOv8 service (MOCK_DETECTOR supported)">
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <input value={aiLat} onChange={(e) => setAiLat(e.target.value)} placeholder="Lat" className="rounded-control border px-2.5 py-1.5 text-xs dark:bg-slate-900" />
                  <input value={aiLng} onChange={(e) => setAiLng(e.target.value)} placeholder="Lng" className="rounded-control border px-2.5 py-1.5 text-xs dark:bg-slate-900" />
                  <input value={aiConf} onChange={(e) => setAiConf(e.target.value)} placeholder="Conf 0.5" className="rounded-control border px-2.5 py-1.5 text-xs dark:bg-slate-900" />
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={aiRainfall} onChange={(e) => setAiRainfall(e.target.checked)} />
                  Rainfall active (drainage vs suspected pipe leak rule)
                </label>
                <Button onClick={() => videoInputRef.current?.click()} className="w-full">
                  <Upload className="h-4 w-4" /> Upload MP4 / WebM for Detection
                </Button>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleVideoUpload(f);
                  }}
                />
                {aiJobId && (
                  <p className="rounded bg-blue-50 p-2 text-xs text-blue-900">
                    Job <code>{aiJobId.slice(0, 8)}</code>: <strong>{aiJobStatus}</strong>
                  </p>
                )}
              </div>
            </ChartCard>

            <ChartCard title="Live Webcam Feed" subtitle="Browser stream preview for live demo">
              <div className="space-y-3">
                <div className="relative h-48 overflow-hidden rounded-lg bg-slate-900 flex items-center justify-center">
                  <video ref={webcamRef} autoPlay playsInline muted className="h-full w-full object-cover" />
                  {!webcamOn && <span className="text-xs text-slate-400">Webcam inactive</span>}
                  {webcamOn && (
                    <div className="absolute left-8 top-8 h-24 w-36 rounded border-2 border-red-500">
                      <span className="bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">pothole · 0.89</span>
                    </div>
                  )}
                </div>
                <Button variant={webcamOn ? 'danger' : 'secondary'} onClick={toggleWebcam} className="w-full">
                  <Video className="h-4 w-4" /> {webcamOn ? 'Stop Live Feed' : 'Start Webcam Stream'}
                </Button>
              </div>
            </ChartCard>
          </div>

          <ChartCard title="AI Detection Log" subtitle="Auto-converted into triaged tickets through the same pipeline">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Class</th>
                    <th className="py-2 pr-3">Confidence</th>
                    <th className="py-2 pr-3">GPS</th>
                    <th className="py-2">Ticket</th>
                  </tr>
                </thead>
                <tbody>
                  {detections?.map((d) => (
                    <tr key={d.id} className="border-b last:border-0">
                      <td className="py-2 pr-3">{formatRelativeTime(d.detectedAt)}</td>
                      <td className="py-2 pr-3 font-medium">{d.className}</td>
                      <td className="py-2 pr-3">{Math.round(d.confidence * 100)}%</td>
                      <td className="py-2 pr-3 font-mono">{d.lat.toFixed(4)}, {d.lng.toFixed(4)}</td>
                      <td className="py-2">
                        {d.ticket ? (
                          <button
                            type="button"
                            onClick={() => setSelectedTicketId(d.ticket!.id)}
                            className="font-mono font-semibold text-primary hover:underline"
                          >
                            {d.ticket.ticketNo}
                            {d.ticket.isSuspectedLeak && ' (LEAK)'}
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <ChartCard title="Invite / Create Staff User" subtitle="Public registration is restricted to CITIZEN only">
            <div className="grid gap-3 sm:grid-cols-4">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name" className="rounded-control border px-3 py-2 text-sm dark:bg-slate-900" />
              <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Email" className="rounded-control border px-3 py-2 text-sm dark:bg-slate-900" />
              <select value={newRole} onChange={(e) => setNewRole(e.target.value as Role)} className="rounded-control border bg-white px-3 py-2 text-sm dark:bg-slate-900">
                {Object.values(Role).map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <Button loading={createUserMut.isPending} onClick={() => createUserMut.mutate()}>Create User</Button>
            </div>
          </ChartCard>

          <ChartCard title="Directory">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2">Scope</th>
                  </tr>
                </thead>
                <tbody>
                  {users?.map((u) => (
                    <tr key={u.id} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{u.name}</td>
                      <td className="py-2 pr-3">{u.email}</td>
                      <td className="py-2 pr-3"><span className="rounded bg-slate-100 px-2 py-0.5 font-semibold dark:bg-slate-700">{u.role}</span></td>
                      <td className="py-2 text-slate-500">{u.ward?.name || u.department?.label || 'Global'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </div>
      )}

      {tab === 'sla' && (
        <ChartCard title="SLA Policy Editor" subtitle="Review & resolution SLA targets in minutes (changes apply to new/recomputed tickets)">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Severity</th>
                  <th className="py-2 pr-3">Review (min)</th>
                  <th className="py-2 pr-3">Resolve (min)</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {policies?.map((p) => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-medium">{p.category}</td>
                    <td className="py-2 pr-3">{p.severityLabel}</td>
                    <td className="py-2 pr-3">{p.reviewMinutes}m</td>
                    <td className="py-2 pr-3">{Math.round(p.resolveMinutes / 60)}h ({p.resolveMinutes}m)</td>
                    <td className="py-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const next = window.prompt(`New resolve minutes for ${p.category} ${p.severityLabel}:`, String(p.resolveMinutes));
                          if (next && Number(next) >= 15) {
                            updatePolicyMut.mutate({ ...p, resolveMinutes: Number(next) });
                          }
                        }}
                      >
                        <Settings className="h-3.5 w-3.5" /> Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}

      {tab === 'audit' && (
        <ChartCard title="System Audit Log" subtitle="Immutable trail of transitions, assignments, overrides & security events">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Ticket</th>
                  <th className="py-2">Transition</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs?.map((l) => (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 whitespace-nowrap">{formatRelativeTime(l.createdAt)}</td>
                    <td className="py-2 pr-3 font-semibold">{l.action}</td>
                    <td className="py-2 pr-3">{l.actor?.name || 'System'}</td>
                    <td className="py-2 pr-3 font-mono">{l.ticket?.ticketNo || '—'}</td>
                    <td className="py-2">{l.fromStatus && l.toStatus ? `${l.fromStatus} → ${l.toStatus}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}

      <TicketDetailModal ticketId={selectedTicketId} onClose={() => setSelectedTicketId(null)} />
    </PortalLayout>
  );
};
