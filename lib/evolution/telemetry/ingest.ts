import { Prisma } from "@prisma/client";

import {
  evolutionConfig,
  isEvolutionSyntheticAllowed,
  isEvolutionTelemetryLiveAllowed,
} from "@/lib/config/evolution";
import { prisma } from "@/lib/prisma";

import { evaluateEvolutionConsent } from "../guardian/consent-bridge";
import { isEvolutionPaused } from "../jobs/control-state";

import {
  EvolutionTelemetryEventSchema,
  assertNoForbiddenPayloadKeys,
  type EvolutionTelemetryEventInput,
} from "./schema";

export type IngestResult =
  | { ok: true; id: string }
  | { ok: false; error: string; status: number };

function retentionExpiry(from: Date): Date {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() + evolutionConfig.retentionDays);
  return d;
}

export async function ingestEvolutionTelemetry(
  raw: unknown,
): Promise<IngestResult> {
  if (!evolutionConfig.enabled) {
    return { ok: false, error: "EVOLUTION_DISABLED", status: 503 };
  }
  if (await isEvolutionPaused()) {
    return { ok: false, error: "EVOLUTION_PAUSED", status: 503 };
  }

  const parsed = EvolutionTelemetryEventSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "INVALID_EVENT_SCHEMA", status: 400 };
  }

  const event = parsed.data;
  const forbidden = assertNoForbiddenPayloadKeys(event.payload);
  if (forbidden.length > 0) {
    return { ok: false, error: "FORBIDDEN_PAYLOAD_KEYS", status: 400 };
  }

  if (event.source === "live" && !isEvolutionTelemetryLiveAllowed()) {
    return { ok: false, error: "LIVE_TELEMETRY_DISABLED", status: 403 };
  }
  if (event.source === "synthetic" && !isEvolutionSyntheticAllowed()) {
    return { ok: false, error: "SYNTHETIC_TELEMETRY_DISABLED", status: 403 };
  }

  const consent = evaluateEvolutionConsent({
    consentPresent: event.consentPresent,
    purpose: event.purpose,
    source: event.source,
  });
  if (!consent.allowed) {
    return { ok: false, error: consent.reason, status: 403 };
  }

  // Tenant isolation: organisationId must not be inferred from participant records.
  const created = await prisma.evolutionTelemetryEvent.create({
    data: {
      source: event.source,
      module: event.module,
      routeTemplate: event.routeTemplate,
      interactionCategory: event.interactionCategory,
      errorCategory: event.errorCategory,
      errorCode: event.errorCode,
      performanceMs: event.performanceMs,
      workflowOutcome: event.workflowOutcome,
      a11yFeedbackCode: event.a11yFeedbackCode,
      appVersion: event.appVersion,
      deploymentId: event.deploymentId,
      organisationId: event.organisationId,
      tenantKey: event.tenantKey,
      purpose: event.purpose,
      consentPresent: event.consentPresent,
      payloadJson: event.payload as Prisma.InputJsonValue,
      retentionExpiresAt: retentionExpiry(event.occurredAt),
      occurredAt: event.occurredAt,
    },
    select: { id: true },
  });

  return { ok: true, id: created.id };
}

export async function purgeExpiredEvolutionTelemetry(now = new Date()) {
  const result = await prisma.evolutionTelemetryEvent.deleteMany({
    where: { retentionExpiresAt: { lt: now } },
  });
  return { deleted: result.count };
}

export type { EvolutionTelemetryEventInput };
