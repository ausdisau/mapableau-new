/**
 * Read-only remediation report for Care allocation constraints.
 * Detects overlapping commitments, duplicate occurrences, and ambiguous
 * worker identities. Does NOT delete history or fabricate approvals.
 *
 * Usage:
 *   DATABASE_URL=... pnpm exec tsx scripts/care/remediate-allocation-overlaps.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type Finding = {
  kind: string;
  severity: "high" | "medium" | "low";
  detail: Record<string, unknown>;
};

async function main() {
  const findings: Finding[] = [];

  const shifts = await prisma.careShift.findMany({
    where: {
      status: { notIn: ["cancelled", "completed"] },
      workerProfileId: { not: null },
    },
    select: {
      id: true,
      workerProfileId: true,
      startAt: true,
      endAt: true,
      organisationId: true,
      status: true,
      recurringScheduleId: true,
      occurrenceDate: true,
    },
  });

  const byWorker = new Map<string, typeof shifts>();
  for (const shift of shifts) {
    const key = shift.workerProfileId!;
    const list = byWorker.get(key) ?? [];
    list.push(shift);
    byWorker.set(key, list);
  }

  for (const [workerProfileId, list] of byWorker) {
    const sorted = [...list].sort(
      (a, b) => a.startAt.getTime() - b.startAt.getTime(),
    );
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const a = sorted[i]!;
        const b = sorted[j]!;
        if (a.endAt <= b.startAt) break;
        if (a.startAt < b.endAt && b.startAt < a.endAt) {
          findings.push({
            kind: "overlapping_care_shift_worker_profile",
            severity: "high",
            detail: {
              workerProfileId,
              shiftA: a.id,
              shiftB: b.id,
              note: "Review before enabling exclusion constraint in shared environments",
            },
          });
        }
      }
    }
  }

  const profiles = await prisma.workerProfile.findMany({
    where: { active: true },
    select: { id: true, userId: true, organisationId: true, displayName: true },
  });
  const byUser = new Map<string, typeof profiles>();
  for (const profile of profiles) {
    if (!profile.userId) {
      findings.push({
        kind: "unlinked_placeholder_worker_profile",
        severity: "medium",
        detail: {
          workerProfileId: profile.id,
          organisationId: profile.organisationId,
          policy: "resource key worker_profile:<id>; never merge by name",
        },
      });
      continue;
    }
    const list = byUser.get(profile.userId) ?? [];
    list.push(profile);
    byUser.set(profile.userId, list);
  }
  for (const [userId, list] of byUser) {
    if (list.length > 1) {
      findings.push({
        kind: "multi_org_linked_worker_profiles",
        severity: "medium",
        detail: {
          userId,
          profileIds: list.map((p) => p.id),
          policy: "resource key user:<userId> for overlap enforcement",
        },
      });
    }
  }

  const occurrenceBuckets = new Map<string, string[]>();
  for (const shift of shifts) {
    if (!shift.recurringScheduleId || !shift.occurrenceDate) continue;
    const key = `${shift.recurringScheduleId}|${shift.occurrenceDate.toISOString().slice(0, 10)}`;
    const list = occurrenceBuckets.get(key) ?? [];
    list.push(shift.id);
    occurrenceBuckets.set(key, list);
  }
  for (const [key, ids] of occurrenceBuckets) {
    if (ids.length > 1) {
      findings.push({
        kind: "duplicate_recurring_occurrence",
        severity: "high",
        detail: { key, shiftIds: ids },
      });
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    findingCount: findings.length,
    findings,
    guidance: [
      "Do not delete history automatically.",
      "Do not manufacture participant consent, worker acceptance, or provider confirmation.",
      "Mark missing evidence as requires_review during backfill.",
      "Resolve high findings before applying exclusion constraints to shared data.",
    ],
  };

  // eslint-disable-next-line no-console
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
