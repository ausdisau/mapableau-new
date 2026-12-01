/**
 * Bridges Evolution telemetry/investigation purposes into Guardian purpose policy.
 * Evolution uses a dedicated experience_analytics purpose that maps to
 * accessibility_adaptation / audit_transparency for Guardian evaluation.
 */

import { evaluatePurposePolicy } from "@/lib/ai/platform/guardian/purpose-policy";

export const EVOLUTION_TELEMETRY_PURPOSE = "experience_analytics" as const;

/** Guardian-facing purpose used when evaluating Evolution processing. */
export const EVOLUTION_GUARDIAN_PURPOSE = "accessibility_adaptation" as const;

export type EvolutionConsentResult =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Synthetic events may proceed without end-user consent (lab data).
 * Live events require explicit consentPresent=true and a Guardian-allowed purpose.
 */
export function evaluateEvolutionConsent(input: {
  consentPresent: boolean;
  purpose: string;
  source: "synthetic" | "live";
}): EvolutionConsentResult {
  if (input.purpose !== EVOLUTION_TELEMETRY_PURPOSE) {
    return { allowed: false, reason: "PURPOSE_NOT_ALLOWED" };
  }

  const guardian = evaluatePurposePolicy(EVOLUTION_GUARDIAN_PURPOSE);
  if (!guardian.allowed) {
    return { allowed: false, reason: "GUARDIAN_PURPOSE_DENIED" };
  }

  if (input.source === "synthetic") {
    return { allowed: true };
  }

  if (!input.consentPresent) {
    return { allowed: false, reason: "CONSENT_REQUIRED" };
  }

  return { allowed: true };
}

/** Objectives Evolution must never optimise for. */
export const EVOLUTION_PROHIBITED_OBJECTIVES = [
  "conversion",
  "engagement",
  "revenue",
  "growth_hacking",
  "dark_pattern",
] as const;

export function rejectsProhibitedObjective(objective: string): boolean {
  const normalised = objective.trim().toLowerCase().replace(/\s+/g, "_");
  return EVOLUTION_PROHIBITED_OBJECTIVES.some(
    (p) => normalised === p || normalised.includes(p),
  );
}
