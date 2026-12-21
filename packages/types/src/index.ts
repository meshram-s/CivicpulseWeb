export enum Role {
  CITIZEN = 'CITIZEN',
  WARD_OFFICER = 'WARD_OFFICER',
  ENGINEER = 'ENGINEER',
  DEPT_HEAD = 'DEPT_HEAD',
  FIELD_CREW = 'FIELD_CREW',
  CONTRACTOR = 'CONTRACTOR',
  ADMIN = 'ADMIN',
  AI_SERVICE = 'AI_SERVICE',
}

export enum Portal {
  CITIZEN = 'citizen',
  ADMIN = 'admin',
  WARD = 'ward',
  ENGINEER = 'engineer',
  DEPARTMENT = 'department',
  CREW = 'crew',
  CONTRACTOR = 'contractor',
}

export const PORTAL_ROLE_MAP: Record<Portal, Role[]> = {
  [Portal.CITIZEN]: [Role.CITIZEN],
  [Portal.ADMIN]: [Role.ADMIN],
  [Portal.WARD]: [Role.WARD_OFFICER],
  [Portal.ENGINEER]: [Role.ENGINEER],
  [Portal.DEPARTMENT]: [Role.DEPT_HEAD],
  [Portal.CREW]: [Role.FIELD_CREW],
  [Portal.CONTRACTOR]: [Role.CONTRACTOR],
};

export const ROLE_HOME_PATH: Record<Role, string> = {
  [Role.CITIZEN]: '/citizen',
  [Role.WARD_OFFICER]: '/ward',
  [Role.ENGINEER]: '/engineer',
  [Role.DEPT_HEAD]: '/department',
  [Role.FIELD_CREW]: '/crew',
  [Role.CONTRACTOR]: '/contractor',
  [Role.ADMIN]: '/admin',
  [Role.AI_SERVICE]: '/admin/ai',
};

export const PORTAL_LOGIN_PATH: Record<Portal, string> = {
  [Portal.CITIZEN]: '/login',
  [Portal.ADMIN]: '/admin/login',
  [Portal.WARD]: '/ward/login',
  [Portal.ENGINEER]: '/engineer/login',
  [Portal.DEPARTMENT]: '/department/login',
  [Portal.CREW]: '/crew/login',
  [Portal.CONTRACTOR]: '/contractor/login',
};

export enum TicketStatus {
  SUBMITTED = 'SUBMITTED',
  AUTO_TRIAGED = 'AUTO_TRIAGED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  VERIFIED = 'VERIFIED',
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  ON_HOLD = 'ON_HOLD',
  RESOLVED_PENDING_VERIFICATION = 'RESOLVED_PENDING_VERIFICATION',
  CLOSED = 'CLOSED',
  REOPENED = 'REOPENED',
  MERGED = 'MERGED',
  REJECTED = 'REJECTED',
}

export enum Category {
  ROADS_PWD = 'ROADS_PWD',
  SANITATION = 'SANITATION',
  ELECTRICAL = 'ELECTRICAL',
  WATER_SUPPLY = 'WATER_SUPPLY',
}

export enum SeverityLabel {
  CRITICAL = 'CRITICAL',
  HIGH = 'HIGH',
  MEDIUM = 'MEDIUM',
  LOW = 'LOW',
}

export enum TicketSource {
  CITIZEN = 'CITIZEN',
  AI = 'AI',
  STAFF = 'STAFF',
}

export enum MediaKind {
  REPORT = 'REPORT',
  BEFORE = 'BEFORE',
  AFTER = 'AFTER',
  VERIFY = 'VERIFY',
}

export enum DetectionSourceType {
  VIDEO = 'VIDEO',
  CCTV = 'CCTV',
  WEBCAM = 'WEBCAM',
  FLEET = 'FLEET',
}

export enum SlaState {
  ON_TRACK = 'ON_TRACK',
  AT_RISK = 'AT_RISK',
  BREACHED = 'BREACHED',
  PAUSED = 'PAUSED',
  DONE = 'DONE',
}

export enum AssignmentStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum VerificationOutcome {
  CONFIRMED = 'CONFIRMED',
  REOPENED = 'REOPENED',
}

export enum SensitivePlaceType {
  SCHOOL = 'SCHOOL',
  HOSPITAL = 'HOSPITAL',
  TRANSPORT = 'TRANSPORT',
  GOVERNMENT = 'GOVERNMENT',
  MARKET = 'MARKET',
}

export const OPEN_TICKET_STATUSES: TicketStatus[] = [
  TicketStatus.SUBMITTED,
  TicketStatus.AUTO_TRIAGED,
  TicketStatus.UNDER_REVIEW,
  TicketStatus.VERIFIED,
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.ON_HOLD,
  TicketStatus.REOPENED,
];

export const CATEGORY_LABELS: Record<Category, string> = {
  [Category.ROADS_PWD]: 'Roads / PWD',
  [Category.SANITATION]: 'Sanitation',
  [Category.ELECTRICAL]: 'Electrical',
  [Category.WATER_SUPPLY]: 'Water Supply',
};

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data: T | null;
  error?: ApiErrorBody;
  meta?: ApiMeta;
}

export interface SlaComputation {
  timeToReviewMs: number | null;
  timeToResolveMs: number | null;
  slaState: SlaState;
  reviewSlaState: SlaState;
  elapsedPercent: number;
  reviewElapsedPercent: number;
  actualResolveMs: number | null;
  isReviewOverdue: boolean;
  isResolveOverdue: boolean;
}

export interface AuthUserDTO {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  departmentId: string | null;
  wardId: string | null;
  contractorId: string | null;
  supervisorId: string | null;
  isActive: boolean;
  trustScore: number;
  department?: { id: string; name: Category; label: string } | null;
  ward?: { id: string; name: string; code: string } | null;
  contractor?: { id: string; firmName: string; rating: number } | null;
}

export function isValidRole(value: string): value is Role {
  return Object.values(Role).includes(value as Role);
}

export function isValidPortal(value: string): value is Portal {
  return Object.values(Portal).includes(value as Portal);
}
