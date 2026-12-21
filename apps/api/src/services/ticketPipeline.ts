import {
  Category,
  MediaKind,
  Role,
  SeverityLabel,
  TicketSource,
  TicketStatus,
} from '@civicpulse/types';
import { prisma } from '../lib/prisma';
import { DEFAULT_SLA_POLICIES } from '../config/sla.config';
import { DEFAULT_SEVERITY_WEIGHTS, SeverityWeights } from '../config/severity.config';
import { defaultCategorizer } from './categorizer';
import {
  findDuplicateMasterTicket,
  findNearestPipelineAssetDistanceM,
  findNearestSensitivePlace,
  resolveWardForPoint,
} from './clustering';
import { computeSeverity, scoreToLabel } from './severity';
import { computeEtaHours, recalculateDueAt } from './sla';
import { evaluateWaterHybridRules } from './waterHybrid';
import { getSetting } from './settings';
import { writeAuditLog } from './audit';
import { notifyMany } from './notifier';
import { escalateTicket } from './escalation';
import { emitTicketCreated, emitTicketUpdated } from '../sockets';
import { formatTicketNo, sha256Hex } from '../utils/crypto';
import { REPEAT_ISSUE_WINDOW_DAYS } from '../config/sla.config';
import { haversineDistanceMeters } from '../utils/geo';

export interface IngestTicketInput {
  reporterId?: string | null;
  deviceToken?: string | null;
  source: TicketSource;
  title?: string;
  description: string;
  selectedCategory?: Category;
  imageClasses?: string[];
  lat: number;
  lng: number;
  address: string;
  photos?: Array<{ url: string; sha256: string; exif?: Record<string, unknown> }>;
  aiConfidence?: number | null;
  rainfallFlag?: boolean;
  subTypeHint?: string;
  allowMerge?: boolean;
}

export interface IngestTicketResult {
  ticketId: string;
  ticketNo: string;
  merged: boolean;
  category: Category;
  severityLabel: SeverityLabel;
  severityScore: number;
  isSuspectedLeak: boolean;
  hybridReasons: string[];
}

export async function getSlaPolicyFor(
  category: Category,
  severityLabel: SeverityLabel,
): Promise<{ reviewMinutes: number; resolveMinutes: number }> {
  const dbPolicy = await prisma.slaPolicy.findUnique({
    where: { category_severityLabel: { category, severityLabel } },
  });
  if (dbPolicy) {
    return { reviewMinutes: dbPolicy.reviewMinutes, resolveMinutes: dbPolicy.resolveMinutes };
  }
  const fallback = DEFAULT_SLA_POLICIES.find(
    (p) => p.category === category && p.severityLabel === severityLabel,
  );
  return fallback
    ? { reviewMinutes: fallback.reviewMinutes, resolveMinutes: fallback.resolveMinutes }
    : { reviewMinutes: 8 * 60, resolveMinutes: 72 * 60 };
}

async function computeHistoricalEta(
  category: Category,
  wardId: string | null,
  severity: SeverityLabel,
  policyResolveMinutes: number,
): Promise<number> {
  const recent = await prisma.ticket.findMany({
    where: {
      category,
      ...(wardId ? { wardId } : {}),
      resolvedAt: { not: null },
    },
    select: { createdAt: true, resolvedAt: true, slaPausedTotalMs: true },
    orderBy: { resolvedAt: 'desc' },
    take: 50,
  });

  const hours = recent
    .filter((t) => t.resolvedAt)
    .map((t) => {
      const ms = t.resolvedAt!.getTime() - t.createdAt.getTime() - (t.slaPausedTotalMs ?? 0);
      return Math.max(0.25, ms / (1000 * 60 * 60));
    });

  return computeEtaHours(policyResolveMinutes, hours, severity);
}

async function nextTicketNo(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const count = await prisma.ticket.count();
  return formatTicketNo(year, count + 1 + Math.floor(Math.random() * 5));
}

export async function generateUniqueTicketNo(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const count = await prisma.ticket.count();
  for (let i = 1; i <= 50; i++) {
    const candidate = formatTicketNo(year, count + i);
    const exists = await prisma.ticket.findUnique({
      where: { ticketNo: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  return nextTicketNo();
}

export async function setTicketPointGeometry(
  table: 'tickets' | 'reports' | 'detections' | 'media',
  id: string,
  lat: number,
  lng: number,
): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(
      `UPDATE ${table} SET location = ST_SetSRID(ST_MakePoint($1, $2), 4326) WHERE id = $3`,
      lng,
      lat,
      id,
    );
  } catch {
    // Allow running cleanly even if PostGIS column isn't initialized yet
  }
}

export async function ingestTicketReport(input: IngestTicketInput): Promise<IngestTicketResult> {
  const now = new Date();
  const weights = await getSetting<SeverityWeights>('severityWeights', DEFAULT_SEVERITY_WEIGHTS);

  // 1. Categorize
  const catResult = await defaultCategorizer.categorize({
    description: input.description,
    title: input.title,
    imageClasses: input.imageClasses,
    selectedCategory: input.selectedCategory,
  });

  const subType = input.subTypeHint ?? catResult.subType;
  const category = catResult.category;

  // 2. Resolve ward & nearest sensitive place
  const [wardId, nearestSensitive] = await Promise.all([
    resolveWardForPoint(input.lat, input.lng),
    findNearestSensitivePlace(input.lat, input.lng),
  ]);

  // 3. Hybrid water-pipeline rules
  let isSuspectedLeak = false;
  let hybridEscalate = false;
  let hybridSubType = subType;
  let hybridReasons: string[] = [];

  if (category === Category.WATER_SUPPLY) {
    const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const recentLeaks = await prisma.ticket.findMany({
      where: {
        category: Category.WATER_SUPPLY,
        subType: { in: ['PIPE_LEAK', 'PIPE_BURST', 'SUSPECTED_LEAK'] },
        createdAt: { gte: since24h },
      },
      select: { id: true, lat: true, lng: true },
      take: 100,
    });
    const pipelineDistM = await findNearestPipelineAssetDistanceM(input.lat, input.lng);

    const decision = evaluateWaterHybridRules({
      subType,
      isAiDetection: input.source === TicketSource.AI,
      location: { lat: input.lat, lng: input.lng },
      rainfallFlag: input.rainfallFlag,
      recentLeakReports: recentLeaks,
      pipelineAssetsNearM: pipelineDistM,
    });
    isSuspectedLeak = decision.isSuspectedLeak;
    hybridEscalate = decision.escalateToCritical;
    hybridSubType = decision.subType;
    hybridReasons = decision.reasons;
  }

  // 4. Duplicate clustering (same category, open, within configured radius)
  const allowMerge = input.allowMerge !== false;
  const existingMaster = allowMerge
    ? await findDuplicateMasterTicket(category, input.lat, input.lng)
    : null;

  if (existingMaster) {
    const master = await prisma.ticket.findUnique({ where: { id: existingMaster.id } });
    if (master) {
      const newReportCount = master.reportCount + 1;
      const sev = computeSeverity({
        subType: hybridSubType || master.subType,
        reportCount: newReportCount,
        nearestSensitiveDistM: master.nearestSensitiveDistM ?? nearestSensitive?.distanceM,
        aiConfidence: input.aiConfidence ?? master.aiConfidence,
        ageHours: Math.max(0, (now.getTime() - master.createdAt.getTime()) / 3_600_000),
        isSuspectedLeak: master.isSuspectedLeak || isSuspectedLeak,
        rainfallFlag: master.rainfallFlag || input.rainfallFlag,
        weights,
      });

      const finalScore = hybridEscalate ? Math.max(sev.score, weights.thresholds.critical) : sev.score;
      const finalLabel = hybridEscalate ? SeverityLabel.CRITICAL : scoreToLabel(finalScore, weights.thresholds);
      const policy = await getSlaPolicyFor(category, finalLabel);
      const newResolveDueAt = recalculateDueAt(
        master.createdAt,
        master.resolveDueAt,
        policy.resolveMinutes,
        master.slaPausedTotalMs,
        now,
      );
      const newReviewDueAt = recalculateDueAt(
        master.createdAt,
        master.reviewDueAt,
        policy.reviewMinutes,
        master.slaPausedTotalMs,
        now,
      );

      const report = await prisma.$transaction(async (tx) => {
        const createdReport = await tx.report.create({
          data: {
            ticketId: master.id,
            reporterId: input.reporterId ?? null,
            deviceToken: input.deviceToken ?? null,
            description: input.description,
            lat: input.lat,
            lng: input.lng,
            address: input.address,
            photos: (input.photos ?? []).map((p) => p.url),
          },
        });

        for (const photo of input.photos ?? []) {
          await tx.media.create({
            data: {
              ticketId: master.id,
              uploadedById: input.reporterId ?? null,
              kind: MediaKind.REPORT,
              url: photo.url,
              sha256: photo.sha256 || sha256Hex(photo.url),
              exif: (photo.exif ?? {}) as object,
              lat: input.lat,
              lng: input.lng,
            },
          });
        }

        await tx.ticket.update({
          where: { id: master.id },
          data: {
            reportCount: newReportCount,
            severityScore: finalScore,
            severityLabel: finalLabel,
            isSuspectedLeak: master.isSuspectedLeak || isSuspectedLeak,
            subType: hybridEscalate ? hybridSubType : master.subType,
            reviewDueAt: newReviewDueAt,
            resolveDueAt: newResolveDueAt,
          },
        });

        return createdReport;
      });

      await setTicketPointGeometry('reports', report.id, input.lat, input.lng);

      await writeAuditLog({
        ticketId: master.id,
        actorId: input.reporterId ?? null,
        action: 'DUPLICATE_MERGED',
        fromStatus: master.status as TicketStatus,
        toStatus: master.status as TicketStatus,
        meta: {
          reportId: report.id,
          newReportCount,
          severityScore: finalScore,
          severityLabel: finalLabel,
          source: input.source,
          hybridReasons,
        },
      });

      if (hybridEscalate && !master.isSuspectedLeak) {
        await escalateTicket({
          ticketId: master.id,
          kind: 'WATER_HYBRID',
          reason: hybridReasons.join('; '),
          actorId: input.reporterId ?? null,
        });
      }

      emitTicketUpdated({
        id: master.id,
        ticketNo: master.ticketNo,
        status: master.status,
        wardId: master.wardId,
        departmentId: master.departmentId,
        reportCount: newReportCount,
        severityLabel: finalLabel,
        severityScore: finalScore,
      });

      return {
        ticketId: master.id,
        ticketNo: master.ticketNo,
        merged: true,
        category,
        severityLabel: finalLabel,
        severityScore: finalScore,
        isSuspectedLeak: master.isSuspectedLeak || isSuspectedLeak,
        hybridReasons,
      };
    }
  }

  // 5. Repeat-issue detection (same category closed within 90 days & 50m)
  const since90d = new Date(now.getTime() - REPEAT_ISSUE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const recentClosed = await prisma.ticket.findMany({
    where: {
      category,
      status: TicketStatus.CLOSED,
      closedAt: { gte: since90d },
      lat: { gte: input.lat - 0.002, lte: input.lat + 0.002 },
      lng: { gte: input.lng - 0.002, lte: input.lng + 0.002 },
    },
    select: { id: true, lat: true, lng: true },
    take: 10,
  });
  const repeatTicket = recentClosed.find(
    (c) => haversineDistanceMeters({ lat: input.lat, lng: input.lng }, { lat: c.lat, lng: c.lng }) <= 50,
  );

  // 6. Compute initial severity
  const sev = computeSeverity({
    subType: hybridSubType,
    reportCount: 1,
    nearestSensitiveDistM: nearestSensitive?.distanceM,
    aiConfidence: input.aiConfidence,
    isSuspectedLeak,
    rainfallFlag: input.rainfallFlag,
    weights,
  });
  const finalScore = hybridEscalate ? Math.max(sev.score, weights.thresholds.critical) : sev.score;
  const finalLabel = hybridEscalate ? SeverityLabel.CRITICAL : scoreToLabel(finalScore, weights.thresholds);

  // 7. Department, SLA policy & historical ETA
  const department = await prisma.department.findUnique({ where: { name: category } });
  const policy = await getSlaPolicyFor(category, finalLabel);
  const reviewDueAt = new Date(now.getTime() + policy.reviewMinutes * 60 * 1000);
  const resolveDueAt = new Date(now.getTime() + policy.resolveMinutes * 60 * 1000);
  const estimatedResolveHours = await computeHistoricalEta(
    category,
    wardId,
    finalLabel,
    policy.resolveMinutes,
  );

  const ticketNo = await generateUniqueTicketNo();
  const title =
    input.title?.trim() ||
    `${hybridSubType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} — ${input.address.slice(0, 48)}`;

  const created = await prisma.$transaction(async (tx) => {
    const ticket = await tx.ticket.create({
      data: {
        ticketNo,
        category,
        subType: hybridSubType,
        categoryConfidence: catResult.confidence,
        needsManualCategory: catResult.needsManualCategory,
        title,
        description: input.description,
        status: TicketStatus.AUTO_TRIAGED,
        severityScore: finalScore,
        severityLabel: finalLabel,
        lat: input.lat,
        lng: input.lng,
        address: input.address,
        wardId,
        departmentId: department?.id ?? null,
        reportCount: 1,
        source: input.source,
        isSuspectedLeak,
        rainfallFlag: Boolean(input.rainfallFlag),
        isRepeatIssue: Boolean(repeatTicket),
        repeatOfTicketId: repeatTicket?.id ?? null,
        nearestSensitiveName: nearestSensitive?.name ?? null,
        nearestSensitiveType: nearestSensitive?.type ?? null,
        nearestSensitiveDistM: nearestSensitive?.distanceM ?? null,
        reviewDueAt,
        resolveDueAt,
        estimatedResolveHours,
        aiConfidence: input.aiConfidence ?? null,
      },
    });

    const report = await tx.report.create({
      data: {
        ticketId: ticket.id,
        reporterId: input.reporterId ?? null,
        deviceToken: input.deviceToken ?? null,
        description: input.description,
        lat: input.lat,
        lng: input.lng,
        address: input.address,
        photos: (input.photos ?? []).map((p) => p.url),
      },
    });

    for (const photo of input.photos ?? []) {
      await tx.media.create({
        data: {
          ticketId: ticket.id,
          uploadedById: input.reporterId ?? null,
          kind: MediaKind.REPORT,
          url: photo.url,
          sha256: photo.sha256 || sha256Hex(photo.url),
          exif: (photo.exif ?? {}) as object,
          lat: input.lat,
          lng: input.lng,
        },
      });
    }

    return { ticket, report };
  });

  await Promise.all([
    setTicketPointGeometry('tickets', created.ticket.id, input.lat, input.lng),
    setTicketPointGeometry('reports', created.report.id, input.lat, input.lng),
  ]);

  await writeAuditLog({
    ticketId: created.ticket.id,
    actorId: input.reporterId ?? null,
    action: 'TICKET_CREATED',
    fromStatus: TicketStatus.SUBMITTED,
    toStatus: TicketStatus.AUTO_TRIAGED,
    meta: {
      source: input.source,
      category,
      subType: hybridSubType,
      severityScore: finalScore,
      severityLabel: finalLabel,
      matchedKeywords: catResult.matchedKeywords,
      isSuspectedLeak,
      hybridReasons,
      isRepeatIssue: Boolean(repeatTicket),
    },
  });

  if (hybridEscalate) {
    await escalateTicket({
      ticketId: created.ticket.id,
      kind: 'WATER_HYBRID',
      reason: hybridReasons.join('; '),
      actorId: input.reporterId ?? null,
    });
  }

  // Notify ward officers & department head for Critical issues
  const wardOfficers = wardId
    ? await prisma.user.findMany({
        where: { role: Role.WARD_OFFICER, wardId, isActive: true },
        select: { id: true },
      })
    : [];
  const deptHeads =
    finalLabel === SeverityLabel.CRITICAL && department?.id
      ? await prisma.user.findMany({
          where: { role: Role.DEPT_HEAD, departmentId: department.id, isActive: true },
          select: { id: true },
        })
      : [];

  await notifyMany(
    [...wardOfficers.map((u) => u.id), ...deptHeads.map((u) => u.id)],
    {
      type: 'TICKET_CREATED',
      title: `[${finalLabel}] New ticket ${ticketNo}`,
      message: `${title} (${input.source})`,
      payload: { ticketId: created.ticket.id, ticketNo, category, severityLabel: finalLabel },
    },
  );

  emitTicketCreated({
    id: created.ticket.id,
    ticketNo,
    wardId,
    departmentId: department?.id ?? null,
    category,
    severityLabel: finalLabel,
  });

  return {
    ticketId: created.ticket.id,
    ticketNo,
    merged: false,
    category,
    severityLabel: finalLabel,
    severityScore: finalScore,
    isSuspectedLeak,
    hybridReasons,
  };
}
