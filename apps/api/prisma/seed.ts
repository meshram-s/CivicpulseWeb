import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import {
  AssignmentStatus,
  Category,
  DetectionSourceType,
  MediaKind,
  Role,
  SensitivePlaceType,
  SeverityLabel,
  TicketSource,
  TicketStatus,
} from '@civicpulse/types';
import { DEFAULT_SLA_POLICIES } from '../src/config/sla.config';
import { DEFAULT_DEDUPE_RADII_M, DEFAULT_SEVERITY_WEIGHTS } from '../src/config/severity.config';
import { formatTicketNo, sha256Hex } from '../src/utils/crypto';
import { toWktPoint, toWktPolygon } from '../src/utils/geo';

const prisma = new PrismaClient();
const DEMO_PASSWORD = process.env.SEED_PASSWORD || 'CivicPulse@2026';

async function safeExecGeo(sql: string, ...params: unknown[]) {
  try {
    await prisma.$executeRawUnsafe(sql, ...params);
  } catch {
    // Non-fatal if PostGIS extension isn't active during dry runs
  }
}

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  // 1. Departments
  const deptDefs: Array<{ name: Category; label: string; description: string }> = [
    { name: Category.ROADS_PWD, label: 'Roads & PWD', description: 'Potholes, footpaths, open manholes' },
    { name: Category.SANITATION, label: 'Sanitation & SWM', description: 'Garbage collection, overflowing bins' },
    { name: Category.ELECTRICAL, label: 'Electrical', description: 'Streetlights, poles, loose cables' },
    { name: Category.WATER_SUPPLY, label: 'Water Supply', description: 'Pipe leaks, bursts, waterlogging' },
  ];
  const depts = new Map<Category, string>();
  for (const d of deptDefs) {
    const row = await prisma.department.upsert({
      where: { name: d.name },
      update: { label: d.label, description: d.description },
      create: d,
    });
    depts.set(d.name, row.id);
  }

  // 2. Wards (Mumbai Demo City polygons)
  const ward12 = await prisma.ward.upsert({
    where: { code: 'W-12' },
    update: { name: 'Ward 12 — Andheri West' },
    create: { code: 'W-12', name: 'Ward 12 — Andheri West' },
  });
  await safeExecGeo(
    `UPDATE wards SET boundary = ST_GeomFromText($1, 4326) WHERE id = $2`,
    toWktPolygon([
      [19.065, 72.82],
      [19.065, 72.86],
      [19.12, 72.86],
      [19.12, 72.82],
      [19.065, 72.82],
    ]),
    ward12.id,
  );

  const ward07 = await prisma.ward.upsert({
    where: { code: 'W-07' },
    update: { name: 'Ward 07 — Bandra East' },
    create: { code: 'W-07', name: 'Ward 07 — Bandra East' },
  });
  await safeExecGeo(
    `UPDATE wards SET boundary = ST_GeomFromText($1, 4326) WHERE id = $2`,
    toWktPolygon([
      [19.04, 72.86],
      [19.04, 72.905],
      [19.095, 72.905],
      [19.095, 72.86],
      [19.04, 72.86],
    ]),
    ward07.id,
  );

  // 3. Contractors
  const existingContractors = await prisma.contractor.findMany();
  const contractor1 =
    existingContractors.find((c) => c.firmName === 'Metro Roads Infra Pvt Ltd') ??
    (await prisma.contractor.create({
      data: {
        firmName: 'Metro Roads Infra Pvt Ltd',
        departmentIds: [depts.get(Category.ROADS_PWD)!, depts.get(Category.WATER_SUPPLY)!],
        rating: 4.3,
        contactEmail: 'dispatch@metroroads.test',
        contactPhone: '+91-9820011101',
        address: 'MIDC Andheri East, Mumbai',
        slaBreaches: 2,
        penaltyAmount: 5000,
      },
    }));

  const contractor2 =
    existingContractors.find((c) => c.firmName === 'CleanCity Civic Services LLP') ??
    (await prisma.contractor.create({
      data: {
        firmName: 'CleanCity Civic Services LLP',
        departmentIds: [depts.get(Category.SANITATION)!, depts.get(Category.ELECTRICAL)!],
        rating: 4.7,
        contactEmail: 'ops@cleancity.test',
        contactPhone: '+91-9820011102',
        address: 'BKC Annexe, Bandra East, Mumbai',
        slaBreaches: 1,
        penaltyAmount: 2500,
      },
    }));

  // 4. Users (all roles)
  const upsertUser = async (data: {
    name: string;
    email: string;
    phone?: string;
    role: Role;
    wardId?: string | null;
    departmentId?: string | null;
    contractorId?: string | null;
  }) => {
    return prisma.user.upsert({
      where: { email: data.email },
      update: {
        name: data.name,
        role: data.role,
        wardId: data.wardId ?? null,
        departmentId: data.departmentId ?? null,
        contractorId: data.contractorId ?? null,
      },
      create: {
        name: data.name,
        email: data.email,
        phone: data.phone ?? null,
        passwordHash,
        role: data.role,
        wardId: data.wardId ?? null,
        departmentId: data.departmentId ?? null,
        contractorId: data.contractorId ?? null,
      },
    });
  };

  const admin = await upsertUser({
    name: 'Commissioner Asha Deshmukh',
    email: 'admin@civicpulse.test',
    phone: '+91-9800000001',
    role: Role.ADMIN,
  });
  const wardOfficer1 = await upsertUser({
    name: 'Rajesh Patil',
    email: 'ward1@civicpulse.test',
    phone: '+91-9800000011',
    role: Role.WARD_OFFICER,
    wardId: ward12.id,
  });
  await upsertUser({
    name: 'Sneha Kulkarni',
    email: 'ward2@civicpulse.test',
    phone: '+91-9800000012',
    role: Role.WARD_OFFICER,
    wardId: ward07.id,
  });
  await prisma.ward.update({ where: { id: ward12.id }, data: { wardOfficerId: wardOfficer1.id } });

  const engRoads = await upsertUser({
    name: 'Er. Vikram Sawant',
    email: 'engineer.roads@civicpulse.test',
    phone: '+91-9800000021',
    role: Role.ENGINEER,
    departmentId: depts.get(Category.ROADS_PWD),
    wardId: ward12.id,
  });
  await upsertUser({
    name: 'Er. Meera Nair',
    email: 'engineer.water@civicpulse.test',
    phone: '+91-9800000022',
    role: Role.ENGINEER,
    departmentId: depts.get(Category.WATER_SUPPLY),
  });
  await upsertUser({
    name: 'Er. Rohan Joshi',
    email: 'engineer.sanitation@civicpulse.test',
    phone: '+91-9800000023',
    role: Role.ENGINEER,
    departmentId: depts.get(Category.SANITATION),
  });
  await upsertUser({
    name: 'Er. Pooja Iyer',
    email: 'engineer.electrical@civicpulse.test',
    phone: '+91-9800000024',
    role: Role.ENGINEER,
    departmentId: depts.get(Category.ELECTRICAL),
  });

  await upsertUser({
    name: 'HOD Sanjay Verma',
    email: 'head.roads@civicpulse.test',
    phone: '+91-9800000031',
    role: Role.DEPT_HEAD,
    departmentId: depts.get(Category.ROADS_PWD),
  });
  await upsertUser({
    name: 'HOD Kavita Rao',
    email: 'head.water@civicpulse.test',
    phone: '+91-9800000032',
    role: Role.DEPT_HEAD,
    departmentId: depts.get(Category.WATER_SUPPLY),
  });
  await upsertUser({
    name: 'HOD Amit More',
    email: 'head.sanitation@civicpulse.test',
    phone: '+91-9800000033',
    role: Role.DEPT_HEAD,
    departmentId: depts.get(Category.SANITATION),
  });
  await upsertUser({
    name: 'HOD Neha Shah',
    email: 'head.electrical@civicpulse.test',
    phone: '+91-9800000034',
    role: Role.DEPT_HEAD,
    departmentId: depts.get(Category.ELECTRICAL),
  });

  const crew1 = await upsertUser({
    name: 'Mahesh Shinde',
    email: 'crew1@civicpulse.test',
    phone: '+91-9800000041',
    role: Role.FIELD_CREW,
    wardId: ward12.id,
    departmentId: depts.get(Category.ROADS_PWD),
  });
  const crew2 = await upsertUser({
    name: 'Suresh Gaikwad',
    email: 'crew2@civicpulse.test',
    phone: '+91-9800000042',
    role: Role.FIELD_CREW,
    wardId: ward12.id,
    contractorId: contractor1.id,
  });
  const crew3 = await upsertUser({
    name: 'Dinesh Yadav',
    email: 'crew3@civicpulse.test',
    phone: '+91-9800000043',
    role: Role.FIELD_CREW,
    wardId: ward07.id,
    contractorId: contractor2.id,
  });

  await upsertUser({
    name: 'Metro Roads Lead',
    email: 'contractor1@civicpulse.test',
    phone: '+91-9800000051',
    role: Role.CONTRACTOR,
    contractorId: contractor1.id,
  });
  await upsertUser({
    name: 'CleanCity Manager',
    email: 'contractor2@civicpulse.test',
    phone: '+91-9800000052',
    role: Role.CONTRACTOR,
    contractorId: contractor2.id,
  });

  const citizen1 = await upsertUser({
    name: 'Priya Menon',
    email: 'citizen1@civicpulse.test',
    phone: '+91-9800000061',
    role: Role.CITIZEN,
  });
  const citizen2 = await upsertUser({
    name: 'Arjun Kapoor',
    email: 'citizen2@civicpulse.test',
    phone: '+91-9800000062',
    role: Role.CITIZEN,
  });
  const citizen3 = await upsertUser({
    name: 'Zoya Khan',
    email: 'citizen3@civicpulse.test',
    phone: '+91-9800000063',
    role: Role.CITIZEN,
  });
  const citizens = [citizen1, citizen2, citizen3];

  // 5. SLA policies & Settings
  for (const p of DEFAULT_SLA_POLICIES) {
    await prisma.slaPolicy.upsert({
      where: { category_severityLabel: { category: p.category, severityLabel: p.severityLabel } },
      update: {},
      create: p,
    });
  }

  await prisma.setting.upsert({
    where: { key: 'severityWeights' },
    update: {},
    create: { key: 'severityWeights', value: DEFAULT_SEVERITY_WEIGHTS as object },
  });
  await prisma.setting.upsert({
    where: { key: 'dedupeRadii' },
    update: {},
    create: { key: 'dedupeRadii', value: DEFAULT_DEDUPE_RADII_M as object },
  });
  await prisma.setting.upsert({
    where: { key: 'geofenceRadiusM' },
    update: {},
    create: { key: 'geofenceRadiusM', value: 50 },
  });

  // 6. Sensitive places (schools, hospitals, transport hubs)
  const existingPlaces = await prisma.sensitivePlace.count();
  if (existingPlaces === 0) {
    const places = [
      { type: SensitivePlaceType.SCHOOL, name: 'St. Xavier Public School', lat: 19.0885, lng: 72.8395 },
      { type: SensitivePlaceType.HOSPITAL, name: 'City Care General Hospital', lat: 19.092, lng: 72.848 },
      { type: SensitivePlaceType.TRANSPORT, name: 'Andheri Metro Station', lat: 19.101, lng: 72.846 },
      { type: SensitivePlaceType.SCHOOL, name: 'Bandra Vidyalaya High School', lat: 19.062, lng: 72.878 },
      { type: SensitivePlaceType.HOSPITAL, name: 'Lifeline Municipal Hospital', lat: 19.071, lng: 72.885 },
      { type: SensitivePlaceType.TRANSPORT, name: 'Bandra Terminus Bus Hub', lat: 19.055, lng: 72.872 },
    ];
    for (const p of places) {
      const created = await prisma.sensitivePlace.create({ data: p });
      await safeExecGeo(
        `UPDATE sensitive_places SET location = ST_GeomFromText($1, 4326) WHERE id = $2`,
        toWktPoint(p.lat, p.lng),
        created.id,
      );
    }
  }

  // 7. Pipeline assets (for water hybrid rules)
  const existingPipes = await prisma.pipelineAsset.count();
  if (existingPipes === 0) {
    const p1 = await prisma.pipelineAsset.create({
      data: { name: 'Main Feeder Pipe W12-A', type: 'TRANSMISSION_MAIN', diameter: 600 },
    });
    await safeExecGeo(
      `UPDATE pipeline_assets SET geom = ST_GeomFromText('LINESTRING(72.835 19.085, 72.852 19.095)', 4326) WHERE id = $1`,
      p1.id,
    );
    const p2 = await prisma.pipelineAsset.create({
      data: { name: 'Distribution Line W07-B', type: 'DISTRIBUTION', diameter: 300 },
    });
    await safeExecGeo(
      `UPDATE pipeline_assets SET geom = ST_GeomFromText('LINESTRING(72.870 19.060, 72.890 19.075)', 4326) WHERE id = $1`,
      p2.id,
    );
  }

  // 8. Seed >= 60 realistic tickets if not already seeded
  const existingTickets = await prisma.ticket.count();
  if (existingTickets >= 60) {
    return;
  }

  const statuses: TicketStatus[] = [
    TicketStatus.AUTO_TRIAGED,
    TicketStatus.UNDER_REVIEW,
    TicketStatus.VERIFIED,
    TicketStatus.ASSIGNED,
    TicketStatus.IN_PROGRESS,
    TicketStatus.ON_HOLD,
    TicketStatus.RESOLVED_PENDING_VERIFICATION,
    TicketStatus.CLOSED,
    TicketStatus.REOPENED,
    TicketStatus.REJECTED,
  ];

  const templates: Array<{
    category: Category;
    subType: string;
    title: string;
    description: string;
    sev: SeverityLabel;
    score: number;
  }> = [
    {
      category: Category.ROADS_PWD,
      subType: 'POTHOLE',
      title: 'Deep pothole near school gate',
      description: 'Large crater forming right outside the pedestrian crossing; bikes skidding daily.',
      sev: SeverityLabel.CRITICAL,
      score: 82,
    },
    {
      category: Category.ROADS_PWD,
      subType: 'OPEN_MANHOLE',
      title: 'Open manhole missing iron lid',
      description: 'Uncovered storm drain manhole posing severe fall hazard after sunset.',
      sev: SeverityLabel.CRITICAL,
      score: 88,
    },
    {
      category: Category.WATER_SUPPLY,
      subType: 'PIPE_LEAK',
      title: 'Underground water pipe leaking onto road',
      description: 'Continuous clean water gushing from crack near footpath for over 6 hours.',
      sev: SeverityLabel.HIGH,
      score: 68,
    },
    {
      category: Category.WATER_SUPPLY,
      subType: 'SUSPECTED_LEAK',
      title: 'AI waterlogging near main pipeline',
      description: 'Automated dashcam detection triggered hybrid leak rule near feeder main.',
      sev: SeverityLabel.CRITICAL,
      score: 91,
    },
    {
      category: Category.SANITATION,
      subType: 'GARBAGE_OVERFLOW',
      title: 'Overflowing community dustbin',
      description: 'Garbage spilling across two lanes causing foul odor and stray animals.',
      sev: SeverityLabel.MEDIUM,
      score: 42,
    },
    {
      category: Category.ELECTRICAL,
      subType: 'BROKEN_STREETLIGHT',
      title: 'Streetlights dark along 200m stretch',
      description: 'Four consecutive lamp posts out of order since last week.',
      sev: SeverityLabel.MEDIUM,
      score: 36,
    },
    {
      category: Category.ELECTRICAL,
      subType: 'SPARKING_POLE',
      title: 'Sparking junction box on corner pole',
      description: 'Loose live wire visibly sparking during evening peak traffic.',
      sev: SeverityLabel.HIGH,
      score: 72,
    },
    {
      category: Category.ROADS_PWD,
      subType: 'ROAD_DAMAGE',
      title: 'Broken footpath tiles near hospital',
      description: 'Uneven slabs making wheelchair access impossible near outpatient entry.',
      sev: SeverityLabel.LOW,
      score: 22,
    },
  ];

  const streetsW12 = [
    'SV Road, Andheri West',
    'JP Road near St. Xavier School',
    'Veera Desai Road, Andheri West',
    'Link Road Junction, Ward 12',
    'Lokhandwala Back Road',
  ];
  const streetsW07 = [
    'Kherwadi Main Road, Bandra East',
    'BKC Connector, Ward 07',
    'Government Colony Lane 4',
    'Western Express Service Rd',
    'Bandra Terminus Approach Rd',
  ];

  const now = Date.now();
  const year = new Date().getUTCFullYear();
  let createdCount = 0;

  for (let i = 1; i <= 64; i++) {
    const tpl = templates[i % templates.length];
    const isWard12 = i % 2 === 1;
    const wardId = isWard12 ? ward12.id : ward07.id;
    const latBase = isWard12 ? 19.088 : 19.064;
    const lngBase = isWard12 ? 72.841 : 72.879;
    const lat = Number((latBase + ((i * 17) % 100 - 50) * 0.00035).toFixed(6));
    const lng = Number((lngBase + ((i * 23) % 100 - 50) * 0.00035).toFixed(6));
    const address = isWard12 ? streetsW12[i % streetsW12.length] : streetsW07[i % streetsW07.length];

    // Guarantee varied states & several breached SLAs
    let status = statuses[i % statuses.length];
    if (i <= 6) status = TicketStatus.AUTO_TRIAGED; // fresh unreviewed triage items
    if (i >= 7 && i <= 10) status = TicketStatus.RESOLVED_PENDING_VERIFICATION; // ready for citizen/engineer verify

    const isBreachedDemo = i % 8 === 0 && status !== TicketStatus.CLOSED && status !== TicketStatus.REJECTED;
    const ageHours = isBreachedDemo
      ? 96 + (i % 24)
      : status === TicketStatus.CLOSED
        ? 48 + (i % 120)
        : (i * 3) % 36;
    const createdAt = new Date(now - ageHours * 3_600_000);

    const resolveTargetMin =
      tpl.sev === SeverityLabel.CRITICAL
        ? 240
        : tpl.sev === SeverityLabel.HIGH
          ? 1440
          : tpl.sev === SeverityLabel.MEDIUM
            ? 4320
            : 10080;
    const reviewTargetMin =
      tpl.sev === SeverityLabel.CRITICAL ? 30 : tpl.sev === SeverityLabel.HIGH ? 120 : 480;

    const reviewDueAt = new Date(createdAt.getTime() + reviewTargetMin * 60_000);
    const resolveDueAt = new Date(createdAt.getTime() + resolveTargetMin * 60_000);

    const isReviewed = ![TicketStatus.SUBMITTED, TicketStatus.AUTO_TRIAGED].includes(status);
    const reviewedAt = isReviewed
      ? new Date(createdAt.getTime() + Math.min(reviewTargetMin * 0.6, 90) * 60_000)
      : null;

    const isResolved =
      status === TicketStatus.CLOSED || status === TicketStatus.RESOLVED_PENDING_VERIFICATION;
    const resolvedAt = isResolved
      ? new Date(
          createdAt.getTime() +
            resolveTargetMin * (i % 5 === 0 ? 1.18 : 0.65) * 60_000,
        )
      : null;
    const closedAt = status === TicketStatus.CLOSED && resolvedAt ? new Date(resolvedAt.getTime() + 3_600_000) : null;

    const source =
      tpl.subType === 'SUSPECTED_LEAK' || i % 9 === 0 ? TicketSource.AI : TicketSource.CITIZEN;
    const reportCount = i % 5 === 0 ? 4 + (i % 7) : 1 + (i % 2);
    const assignee =
      [TicketStatus.ASSIGNED, TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED_PENDING_VERIFICATION, TicketStatus.CLOSED].includes(status)
        ? i % 3 === 0
          ? crew2.id
          : i % 3 === 1
            ? crew1.id
            : crew3.id
        : null;
    const contractorId =
      [TicketStatus.ASSIGNED, TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED_PENDING_VERIFICATION, TicketStatus.CLOSED].includes(status) &&
      i % 2 === 0
        ? tpl.category === Category.ROADS_PWD || tpl.category === Category.WATER_SUPPLY
          ? contractor1.id
          : contractor2.id
        : null;

    const ticketNo = formatTicketNo(year, i);
    const existing = await prisma.ticket.findUnique({ where: { ticketNo } });
    if (existing) continue;

    const ticket = await prisma.ticket.create({
      data: {
        ticketNo,
        category: tpl.category,
        subType: tpl.subType,
        categoryConfidence: source === TicketSource.AI ? 0.91 : 0.85,
        needsManualCategory: i % 15 === 0,
        title: `${tpl.title} (#${i})`,
        description: tpl.description,
        status,
        severityScore: Math.min(100, tpl.score + (reportCount > 3 ? 8 : 0)),
        severityLabel: tpl.sev,
        lat,
        lng,
        address,
        wardId,
        departmentId: depts.get(tpl.category),
        reportCount,
        source,
        isSuspectedLeak: tpl.subType === 'SUSPECTED_LEAK',
        isRepeatIssue: i % 11 === 0,
        nearestSensitiveName: isWard12 ? 'St. Xavier Public School' : 'Lifeline Municipal Hospital',
        nearestSensitiveType: isWard12 ? 'SCHOOL' : 'HOSPITAL',
        nearestSensitiveDistM: i % 3 === 0 ? 120 : 380,
        reviewedAt,
        reviewedById: isReviewed ? wardOfficer1.id : null,
        reviewDueAt,
        resolveDueAt,
        slaPausedAt: status === TicketStatus.ON_HOLD ? new Date(now - 2 * 3_600_000) : null,
        onHoldReason: status === TicketStatus.ON_HOLD ? 'Awaiting utility clearance and material delivery' : null,
        escalationLevel: isBreachedDemo ? 2 : status === TicketStatus.REOPENED ? 1 : 0,
        assignedToUserId: assignee,
        assignedContractorId: contractorId,
        workOrderId: contractorId ? `WO-${year}-${String(i).padStart(4, '0')}` : null,
        estimateCost: status === TicketStatus.CLOSED || status === TicketStatus.RESOLVED_PENDING_VERIFICATION ? 4500 + i * 120 : null,
        estimateMaterials: status === TicketStatus.CLOSED ? 'Bitumen cold mix, aggregates' : null,
        estimateHours: status === TicketStatus.CLOSED ? 3.5 : null,
        rejectionReason: status === TicketStatus.REJECTED ? 'Duplicate outside municipal jurisdiction' : null,
        resolvedAt,
        closedAt,
        estimatedResolveHours: Number((resolveTargetMin / 60 * 0.78).toFixed(1)),
        aiConfidence: source === TicketSource.AI ? 0.89 : null,
        createdAt,
      },
    });
    await safeExecGeo(
      `UPDATE tickets SET location = ST_GeomFromText($1, 4326) WHERE id = $2`,
      toWktPoint(lat, lng),
      ticket.id,
    );

    const reporter = citizens[i % citizens.length];
    await prisma.report.create({
      data: {
        ticketId: ticket.id,
        reporterId: reporter.id,
        description: tpl.description,
        lat,
        lng,
        address,
        photos: [],
        createdAt,
      },
    });

    if (assignee || contractorId) {
      await prisma.assignment.create({
        data: {
          ticketId: ticket.id,
          assigneeId: assignee,
          contractorId,
          assignedById: wardOfficer1.id,
          dueAt: resolveDueAt,
          status:
            status === TicketStatus.CLOSED || status === TicketStatus.RESOLVED_PENDING_VERIFICATION
              ? AssignmentStatus.COMPLETED
              : status === TicketStatus.IN_PROGRESS
                ? AssignmentStatus.IN_PROGRESS
                : AssignmentStatus.PENDING,
        },
      });
    }

    if (isBreachedDemo) {
      await prisma.escalation.create({
        data: {
          ticketId: ticket.id,
          level: 2,
          fromUserId: engRoads.id,
          toUserId: admin.id,
          reason: 'Resolution SLA breached — auto-escalated to Department Head',
          kind: 'RESOLVE_SLA',
        },
      });
    }

    if (source === TicketSource.AI) {
      await prisma.detection.create({
        data: {
          ticketId: ticket.id,
          sourceType: DetectionSourceType.VIDEO,
          sourceId: `dashcam-demo-${i}`,
          className: tpl.subType === 'SUSPECTED_LEAK' ? 'waterlogging' : 'pothole',
          confidence: 0.89,
          bbox: [120, 180, 260, 160],
          lat,
          lng,
          detectedAt: createdAt,
          processed: true,
        },
      });
    }

    // Add demo SVG evidence placeholder for resolved tickets so before/after slider works out of box
    if (isResolved) {
      await prisma.media.createMany({
        data: [
          {
            ticketId: ticket.id,
            uploadedById: crew1.id,
            kind: MediaKind.BEFORE,
            url: '/before-demo.svg',
            sha256: sha256Hex(`before-${ticket.id}`),
            lat,
            lng,
            distanceM: 14,
            geofencePass: true,
          },
          {
            ticketId: ticket.id,
            uploadedById: crew1.id,
            kind: MediaKind.AFTER,
            url: '/after-demo.svg',
            sha256: sha256Hex(`after-${ticket.id}`),
            lat,
            lng,
            distanceM: 11,
            geofencePass: true,
          },
        ],
      });
    }

    await prisma.auditLog.create({
      data: {
        ticketId: ticket.id,
        actorId: reporter.id,
        action: 'TICKET_CREATED',
        fromStatus: TicketStatus.SUBMITTED,
        toStatus: TicketStatus.AUTO_TRIAGED,
        meta: { source, seeded: true },
        createdAt,
      },
    });

    createdCount++;
  }

  // Seed welcome notifications
  await prisma.notification.createMany({
    data: [
      {
        userId: wardOfficer1.id,
        type: 'TICKET_CREATED',
        title: 'Critical pothole reported near school',
        message: 'CP-2026-000001 awaits review within 30 minutes.',
      },
      {
        userId: admin.id,
        type: 'TICKET_ESCALATED',
        title: 'SLA breach escalation summary',
        message: 'Multiple open tickets have escalated to Level 2 for Dept Head attention.',
      },
      {
        userId: citizen1.id,
        type: 'TICKET_RESOLVED',
        title: 'Resolution pending your verification',
        message: 'Please inspect the before/after proof and confirm or re-open.',
      },
    ],
  });

  // eslint-disable-next-line no-console
  console.log(`CivicPulse seed complete: created ${createdCount} new tickets (total >= 60). Demo password: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
