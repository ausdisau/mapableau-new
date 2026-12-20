import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import type { CommunityParkingReport, CommunityParkingState } from "./inventory";

const REPORT_TTL_MS = 15 * 60 * 1000;
const SAME_SITE_COOLDOWN_MS = 60 * 1000;
const MAX_ACTIVE_LOCATIONS_PER_USER = 8;

export function communityReportsEnabled(): boolean {
  return process.env.MAPABLE_PARKING_COMMUNITY_REPORTS === "true";
}

export class CommunityReportRateLimitError extends Error {}

type ReportRow = {
  state: CommunityParkingState;
  observedAt: Date;
  expiresAt: Date;
};

export function publishCommunityReport(row: ReportRow): CommunityParkingReport {
  return {
    state: row.state,
    observedAt: row.observedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function listCommunityReports(
  siteIds: readonly string[],
): Promise<Map<string, CommunityParkingReport>> {
  const reports = new Map<string, CommunityParkingReport>();
  if (!siteIds.length) return reports;

  // DISTINCT ON runs in Postgres so multiple reports do not transfer account data
  // or unbounded per-site history to the web runtime.
  const now = new Date();
  const rows = await prisma.$queryRaw<Array<ReportRow & { siteId: string }>>`
    SELECT DISTINCT ON ("site_id") "site_id" AS "siteId", "state",
      "observed_at" AS "observedAt", "expires_at" AS "expiresAt"
    FROM "access_parking_community_reports"
    WHERE "site_id" IN (${Prisma.join(siteIds)}) AND "observed_at" <= ${now} AND "expires_at" > ${now}
    ORDER BY "site_id", "observed_at" DESC, "reporter_id" ASC
  `;
  for (const row of rows) reports.set(row.siteId, publishCommunityReport(row));
  return reports;
}

export async function recordCommunityReport(
  siteId: string,
  reporterId: string,
  state: CommunityParkingState,
): Promise<CommunityParkingReport> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + REPORT_TTL_MS);
  return prisma.$transaction(async (db) => {
    const own = await db.accessParkingCommunityReport.findUnique({
      where: { siteId_reporterId: { siteId, reporterId } },
      select: { observedAt: true },
    });
    if (own && now.getTime() - own.observedAt.getTime() < SAME_SITE_COOLDOWN_MS) {
      throw new CommunityReportRateLimitError();
    }
    const numberOfActiveReports = await db.accessParkingCommunityReport.count({
      where: { reporterId, expiresAt: { gt: now } },
    });
    if (numberOfActiveReports >= MAX_ACTIVE_LOCATIONS_PER_USER && (
      !own || now.getTime() - own.observedAt.getTime() >= REPORT_TTL_MS
    )) throw new CommunityReportRateLimitError();

    await db.accessParkingCommunityReport.deleteMany({
      where: { reporterId, expiresAt: { lte: now } },
    });
    const report = await db.accessParkingCommunityReport.upsert({
      where: { siteId_reporterId: { siteId, reporterId } },
      create: { siteId, reporterId, state, observedAt: now, expiresAt },
      update: { state, observedAt: now, expiresAt },
      select: { state: true, observedAt: true, expiresAt: true },
    });
    return publishCommunityReport(report);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
