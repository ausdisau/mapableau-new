import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { requireApiSession } from "@/lib/api/auth-handler";
import { createAuditEvent } from "@/lib/audit/audit-event-service";
import { hasPermission } from "@/lib/auth/permissions";
import { careMatchApiRequestSchema, runCareMatch } from "@/lib/care/matching/service";
import { getCareMatchingConfig } from "@/lib/config/care-matching";

/**
 * POST /api/care/matching
 * Deterministic care matching and scheduling. Returns options that meet every
 * essential, or "no safe match" with reasons. Never assigns a worker.
 */
export async function POST(request: Request) {
  const user = await requireApiSession();
  if (user instanceof Response) return user;

  const config = getCareMatchingConfig();
  if (!config.enabled) {
    return NextResponse.json(
      { error: "Care matching is not switched on. Standard Care forms remain available." },
      { status: 503 },
    );
  }
  if (!hasPermission(user.primaryRole, "care:read:self")) {
    return NextResponse.json(
      { error: "You cannot use care matching for this account." },
      { status: 403 },
    );
  }

  try {
    const input = careMatchApiRequestSchema.parse(await request.json());
    const run = await runCareMatch({ userId: user.id, request: input });

    if (config.auditEnabled) {
      // Counts and statuses only: no goal text, names or requirement values.
      await createAuditEvent({
        actorUserId: user.id,
        actorRole: user.primaryRole,
        participantId: user.id,
        action: "care.matching.planned",
        entityType: "CareMatch",
        metadata: {
          dataSource: run.dataSource,
          kind: run.result.kind,
          requirementCount: input.requirements.length,
          essentialCount: input.requirements.filter((item) => item.priority === "essential").length,
          orderBy: input.orderBy,
          careHistoryConsent: input.consentScopes.includes("care.summary"),
          ...(run.result.kind === "plan"
            ? {
                optionsShown: run.result.options.length,
                optionsMeetingEssentials: run.result.totalOptionsMeetingEssentials,
                noSafeMatch: Boolean(run.result.noSafeMatch),
                counts: run.result.counts,
              }
            : { safeguardingStop: true }),
        },
      });
    }

    return NextResponse.json({ dataSource: run.dataSource, ...run.result });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Please check the details of your request.", issues: error.flatten() },
        { status: 400 },
      );
    }
    console.error("[care-matching]", error);
    return NextResponse.json(
      { error: "Care matching could not run. You can talk to a person at /contact." },
      { status: 500 },
    );
  }
}
