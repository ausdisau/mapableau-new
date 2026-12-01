import {
  isEvolutionSyntheticAllowed,
  isEvolutionTelemetryLiveAllowed,
} from "@/lib/config/evolution";

import { ingestEvolutionTelemetry } from "./ingest";

export type SearchTelemetrySignal = {
  routeTemplate: string;
  interactionCategory:
    | "view"
    | "input"
    | "submit"
    | "navigate"
    | "error"
    | "performance"
    | "workflow"
    | "a11y_feedback";
  errorCategory?:
    | "client_validation"
    | "server_error"
    | "timeout"
    | "unavailable"
    | "empty_result"
    | "unexpected";
  errorCode?: string;
  performanceMs?: number;
  workflowOutcome?: "completed" | "abandoned" | "failed";
  a11yFeedbackCode?: string;
  organisationId?: string;
  tenantKey?: string;
  consentPresent?: boolean;
  payload?: Record<string, string | number | boolean | null>;
};

function deploymentId(): string {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    "local-dev"
  );
}

function appVersion(): string {
  return process.env.npm_package_version || "1.0.1";
}

/**
 * Emit Search experience telemetry. Live mode only when explicitly enabled;
 * otherwise no-ops unless forceSynthetic is set (tests/seeds).
 */
export async function emitSearchEvolutionTelemetry(
  signal: SearchTelemetrySignal,
  opts?: { forceSynthetic?: boolean },
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const live = isEvolutionTelemetryLiveAllowed();
  const synthetic =
    opts?.forceSynthetic || (!live && isEvolutionSyntheticAllowed());

  if (!live && !synthetic) {
    return { ok: false, error: "TELEMETRY_DISABLED" };
  }

  if (!live && !opts?.forceSynthetic) {
    // Production default: do not auto-emit from live request paths.
    return { ok: false, error: "LIVE_EMIT_SUPPRESSED" };
  }

  const result = await ingestEvolutionTelemetry({
    module: "search",
    routeTemplate: signal.routeTemplate,
    interactionCategory: signal.interactionCategory,
    errorCategory: signal.errorCategory,
    errorCode: signal.errorCode,
    performanceMs: signal.performanceMs,
    workflowOutcome: signal.workflowOutcome,
    a11yFeedbackCode: signal.a11yFeedbackCode,
    appVersion: appVersion(),
    deploymentId: deploymentId(),
    organisationId: signal.organisationId,
    tenantKey: signal.tenantKey ?? "default",
    purpose: "experience_analytics",
    consentPresent: signal.consentPresent ?? false,
    source: live && !opts?.forceSynthetic ? "live" : "synthetic",
    occurredAt: new Date(),
    payload: signal.payload ?? {},
  });

  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return { ok: true, id: result.id };
}
