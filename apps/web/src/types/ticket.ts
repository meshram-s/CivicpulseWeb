import {
  Category,
  MediaKind,
  Role,
  SeverityLabel,
  SlaState,
  TicketSource,
  TicketStatus,
} from '@civicpulse/types';

export interface TicketMediaDTO {
  id: string;
  kind: MediaKind;
  url: string;
  lat: number | null;
  lng: number | null;
  distanceM: number | null;
  geofencePass: boolean | null;
  createdAt: string;
}

export interface TicketDTO {
  id: string;
  ticketNo: string;
  category: Category;
  subType: string | null;
  needsManualCategory?: boolean;
  title: string;
  description: string;
  status: TicketStatus;
  severityScore: number;
  severityLabel: SeverityLabel;
  lat: number;
  lng: number;
  address: string;
  reportCount: number;
  source: TicketSource;
  isSuspectedLeak: boolean;
  isRepeatIssue?: boolean;
  nearestSensitiveName?: string | null;
  nearestSensitiveType?: string | null;
  nearestSensitiveDistM?: number | null;
  reviewedAt: string | null;
  reviewDueAt: string;
  resolveDueAt: string;
  slaPausedAt: string | null;
  slaPausedTotalMs: number;
  onHoldReason?: string | null;
  escalationLevel: number;
  workOrderId?: string | null;
  estimateCost?: number | null;
  estimateMaterials?: string | null;
  estimateHours?: number | null;
  rejectionReason?: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  estimatedResolveHours: number;
  createdAt: string;
  updatedAt: string;
  // Server-computed SLA metrics
  timeToReviewMs: number | null;
  timeToResolveMs: number | null;
  slaState: SlaState;
  reviewSlaState: SlaState;
  elapsedPercent: number;
  reviewElapsedPercent: number;
  actualResolveMs: number | null;
  isReviewOverdue: boolean;
  isResolveOverdue: boolean;
  // Relations
  ward?: { id: string; code: string; name: string } | null;
  department?: { id: string; name: Category; label: string } | null;
  reviewedBy?: { id: string; name: string; role: Role } | null;
  assignedTo?: { id: string; name: string; role: Role } | null;
  assignedContractor?: { id: string; firmName: string; rating: number } | null;
  media?: TicketMediaDTO[];
  assignments?: Array<{
    id: string;
    status: string;
    note: string | null;
    dueAt: string | null;
    assignee?: { id: string; name: string; role: Role } | null;
    contractor?: { id: string; firmName: string; rating: number } | null;
  }>;
  escalations?: Array<{
    id: string;
    level: number;
    reason: string;
    kind: string;
    createdAt: string;
    toUser?: { id: string; name: string; role: Role } | null;
  }>;
  verifications?: Array<{
    id: string;
    outcome: string;
    comment: string | null;
    createdAt: string;
    citizen?: { id: string; name: string } | null;
  }>;
}

export interface AuditLogDTO {
  id: string;
  ticketId: string | null;
  action: string;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
  actor?: { id: string; name: string; role: Role; email?: string } | null;
  ticket?: { id: string; ticketNo: string } | null;
}
